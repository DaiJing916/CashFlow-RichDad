/**
 * 可选 · 永久 0 元 Cloudflare Worker 分红公告代理
 *
 * 部署到 Cloudflare Workers（每天免费 100,000 次请求）后，
 * 把得到的地址（如 https://sleep-freedom.xxx.workers.dev）填进 PWA「我的 → 线上分红代理」，
 * 即可在手机上一键同步东方财富 / 天天基金的公开分红公告。
 *
 * 接口：GET /dividends?targets=etf:510880,fund:110022,stock:600036&since=2025-01-01
 */

const VALID_TYPES = new Set(['etf', 'fund', 'stock']);

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8',
};

function normalizeDateStr(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const m = raw.match(/(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

function roundPerShare(val) {
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? Math.round(num * 1000000) / 1000000 : 0;
}

function defaultSinceDate() {
  const dt = new Date();
  dt.setFullYear(dt.getFullYear() - 2);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function parseFundF10Html(html, { assetCode, assetType, since }) {
  const items = [];
  let assetName = assetCode;
  const titleMatch = html.match(/<title>([^<(（]+)/i);
  if (titleMatch) {
    assetName = titleMatch[1].replace(/基金分红.*$/i, '').replace(/分红送配.*$/i, '').trim() || assetCode;
  }
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  const tdRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
  let trMatch;
  while ((trMatch = trRegex.exec(html)) !== null) {
    const cells = [];
    let tdMatch;
    while ((tdMatch = tdRegex.exec(trMatch[1])) !== null) {
      cells.push(tdMatch[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim());
    }
    tdRegex.lastIndex = 0;
    if (cells.length < 4) continue;
    const recordDate = normalizeDateStr(cells[1]);
    if (!recordDate || (since && recordDate < since)) continue;
    const amtMatch = (cells[3] || '').match(/(\d+(?:\.\d+)?)/);
    if (!amtMatch) continue;
    const perShareYuan = roundPerShare(Number(amtMatch[1]));
    if (perShareYuan <= 0) continue;
    const payDate = normalizeDateStr(cells[4]) || normalizeDateStr(cells[2]) || recordDate;
    items.push({
      assetCode,
      assetType,
      assetName,
      recordDate,
      payDate,
      perShareYuan,
      displayScheme: (cells[3] || '').includes('每份') ? cells[3] : `每份派 ¥${perShareYuan}`,
    });
  }
  return items;
}

function parseStockJson(json, { assetCode, since }) {
  const rows = json && json.result && Array.isArray(json.result.data) ? json.result.data : [];
  const items = [];
  for (const row of rows) {
    const recordDate = normalizeDateStr(row.EQUITY_RECORD_DATE || row.EX_DIVIDEND_DATE || '');
    if (!recordDate || (since && recordDate < since)) continue;
    const pretax = Number(row.PRETAX_BONUS_RMB);
    if (!Number.isFinite(pretax) || pretax <= 0) continue;
    const perShareYuan = roundPerShare(pretax / 10);
    items.push({
      assetCode: String(row.SECURITY_CODE || assetCode).toUpperCase(),
      assetType: 'stock',
      assetName: String(row.SECURITY_NAME_ABBR || assetCode).trim(),
      recordDate,
      payDate: normalizeDateStr(row.PAY_CASH_DATE || row.EX_DIVIDEND_DATE || '') || recordDate,
      perShareYuan,
      displayScheme: row.IMPL_PLAN_PROFILE || `每10股派 ¥${pretax}`,
    });
  }
  return items;
}

async function fetchTarget(type, code, since) {
  if (type === 'stock') {
    const filter = encodeURIComponent(`(SECURITY_CODE="${code}")`);
    const url =
      `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_SHAREBONUS_DET` +
      `&columns=SECURITY_CODE,SECURITY_NAME_ABBR,EQUITY_RECORD_DATE,EX_DIVIDEND_DATE,PRETAX_BONUS_RMB,IMPL_PLAN_PROFILE` +
      `&filter=${filter}&sortColumns=EQUITY_RECORD_DATE&sortTypes=-1&pageSize=20`;
    const res = await fetch(url, { headers: { Referer: 'https://data.eastmoney.com/' } });
    if (!res.ok) return [];
    return parseStockJson(await res.json(), { assetCode: code, since });
  }
  const url = `https://fundf10.eastmoney.com/fhsp_${encodeURIComponent(code)}.html`;
  const res = await fetch(url, { headers: { Referer: 'https://fundf10.eastmoney.com/' } });
  if (!res.ok) return [];
  return parseFundF10Html(await res.text(), { assetCode: code, assetType: type, since });
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    const url = new URL(request.url);
    if (url.pathname !== '/dividends') {
      return new Response(JSON.stringify({ ok: true, usage: '/dividends?targets=etf:510880,stock:600036' }), {
        headers: CORS_HEADERS,
      });
    }

    const rawTargets = (url.searchParams.get('targets') || '').split(',').map((s) => s.trim()).filter(Boolean);
    const since = url.searchParams.get('since') || defaultSinceDate();
    const allItems = [];
    const seen = new Set();

    for (const entry of rawTargets.slice(0, 20)) {
      const [rawType, rawCode] = entry.split(':');
      const type = String(rawType || '').toLowerCase();
      const code = String(rawCode || '').toUpperCase();
      if (!VALID_TYPES.has(type) || !/^[A-Z0-9]{4,10}$/.test(code)) continue;
      try {
        const fetched = await fetchTarget(type, code, since);
        for (const item of fetched) {
          const key = `${item.assetCode}|${item.recordDate}|${item.perShareYuan}`;
          if (!seen.has(key)) {
            seen.add(key);
            allItems.push(item);
          }
        }
      } catch {
        // Skip failed target gracefully
      }
    }

    allItems.sort((a, b) => String(b.recordDate).localeCompare(String(a.recordDate)));
    return new Response(
      JSON.stringify({
        type: 'sleep-freedom-dividends',
        schemaVersion: 1,
        generatedAt: new Date().toISOString(),
        count: allItems.length,
        items: allItems,
      }),
      { headers: CORS_HEADERS }
    );
  },
};
