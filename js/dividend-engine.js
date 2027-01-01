import { ASSET_TYPES } from './schema.js';

export function roundShares(val) {
  const num = Number(val);
  return Number.isFinite(num) ? Math.round(num * 10000) / 10000 : 0;
}

export function roundPerShare(val) {
  const num = Number(val);
  return Number.isFinite(num) ? Math.round(num * 1000000) / 1000000 : 0;
}

export function getAssetTypeMeta(assetType) {
  return ASSET_TYPES.find((t) => t.id === assetType) || ASSET_TYPES[0];
}

export function formatShares(shares) {
  const rounded = roundShares(shares);
  if (rounded <= 0) return '0';
  const fixed = rounded.toFixed(4).replace(/\.?0+$/, '');
  const parts = fixed.split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return parts.join('.');
}

export function formatPerShare(val) {
  const rounded = roundPerShare(val);
  return rounded <= 0 ? '0' : rounded.toFixed(6).replace(/\.?0+$/, '');
}

export function parsePerShareYuan(input, basis = 'per1') {
  if (input === null || input === undefined) return null;
  const cleaned = String(input).trim().replace(/,/g, '').replace(/¥/g, '');
  if (!cleaned || !/^\d+(\.\d{0,6})?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  const rounded = roundPerShare(basis === 'per10' ? num / 10 : num);
  return rounded > 0 ? rounded : null;
}

export function parseShares(input) {
  if (input === null || input === undefined) return null;
  const cleaned = String(input).trim().replace(/,/g, '');
  if (!cleaned || !/^\d+(\.\d{0,4})?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  const rounded = roundShares(num);
  return rounded > 0 ? rounded : null;
}

export function getSharesAsOfDate(holdings = [], sourceId, recordDate, excludeDividendEventId = null) {
  if (!sourceId || !recordDate) return 0;
  let total = 0;
  for (const h of holdings) {
    if (!h || h.sourceId !== sourceId || h.date > recordDate) continue;
    if (excludeDividendEventId && h.dividendEventId === excludeDividendEventId) continue;
    const shares = Number(h.shares) || 0;
    total += h.type === 'sell' ? -shares : shares;
  }
  return Math.max(0, roundShares(total));
}

export function computeHoldingSummary(holdings = [], sourceId) {
  let currentShares = 0;
  let buyCostCents = 0;
  let sellProceedsCents = 0;
  let totalTransactions = 0;
  let buyCount = 0;
  let sellCount = 0;
  let reinvestCount = 0;

  for (const h of holdings) {
    if (!h || h.sourceId !== sourceId) continue;
    const shares = Number(h.shares) || 0;
    const cost = h.costCents !== null && h.costCents !== undefined ? Math.round(Number(h.costCents) || 0) : 0;
    totalTransactions += 1;
    if (h.type === 'sell') {
      currentShares -= shares;
      sellCount += 1;
      sellProceedsCents += cost;
    } else if (h.type === 'reinvest') {
      currentShares += shares;
      reinvestCount += 1;
      buyCostCents += cost;
    } else {
      currentShares += shares;
      buyCount += 1;
      buyCostCents += cost;
    }
  }

  const safeShares = Math.max(0, roundShares(currentShares));
  const netCostCents = Math.max(0, buyCostCents - sellProceedsCents);
  const avgUnitCostYuan =
    safeShares > 0 && netCostCents > 0
      ? Math.round((netCostCents / 100 / safeShares) * 1000) / 1000
      : null;

  return {
    currentShares: safeShares,
    netCostCents,
    buyCostCents,
    sellProceedsCents,
    hasHoldings: totalTransactions > 0,
    totalTransactions,
    buyCount,
    sellCount,
    reinvestCount,
    avgUnitCostYuan,
  };
}

export function computeDividendPreview(event, source, holdings = []) {
  const sourceId = (source && source.id) || (event && event.sourceId) || '';
  const assetType = (source && source.assetType && source.assetType !== 'none'
    ? source.assetType
    : event && event.assetType) || 'none';
  const meta = getAssetTypeMeta(assetType);
  const eligibleShares = sourceId
    ? getSharesAsOfDate(holdings, sourceId, event.recordDate, event && event.id ? event.id : null)
    : 0;
  const perShareYuan = roundPerShare(event.perShareYuan || 0);
  const estimatedAmountCents = Math.round(eligibleShares * perShareYuan * 100);

  let taxHint = '';
  if (assetType === 'stock') {
    taxHint = 'A股红利派息当日按全额到账，卖出时按持股期限补扣差异化红利税';
  } else if (assetType === 'etf' || assetType === 'fund') {
    taxHint = '公募基金/ETF 个人分红免征个人所得税';
  }

  return { eligibleShares, perShareYuan, estimatedAmountCents, unitLabel: meta.unit, assetType, taxHint };
}

export function findMatchingSourceForEvent(event, sources = []) {
  if (event.sourceId) {
    const byId = sources.find((s) => s.id === event.sourceId);
    if (byId) return byId;
  }
  const code = String(event.assetCode || '').trim().toUpperCase();
  if (!code) return null;
  if (event.assetType && event.assetType !== 'none') {
    const exact = sources.find(
      (s) => String(s.assetCode || '').toUpperCase() === code && s.assetType === event.assetType
    );
    if (exact) return exact;
  }
  return sources.find((s) => String(s.assetCode || '').toUpperCase() === code) || null;
}

function sortDividendMatchesDesc(list) {
  return list.sort((a, b) => {
    const pa = a.event.payDate || a.event.recordDate;
    const pb = b.event.payDate || b.event.recordDate;
    return pa !== pb ? pb.localeCompare(pa) : String(b.event.recordDate).localeCompare(String(a.event.recordDate));
  });
}

export function matchPendingDividends({ dividendEvents = [], sources = [], holdings = [], includeZeroShares = false } = {}) {
  const results = [];
  for (const ev of dividendEvents) {
    if (!ev || ev.status !== 'pending') continue;
    const source = findMatchingSourceForEvent(ev, sources);
    if (!source) continue;
    const preview = computeDividendPreview(ev, source, holdings);
    if (!includeZeroShares && preview.eligibleShares <= 0) continue;
    results.push({ event: ev, source, ...preview });
  }
  return sortDividendMatchesDesc(results);
}

export function matchZeroSharePendingDividends({ dividendEvents = [], sources = [], holdings = [] } = {}) {
  const results = [];
  for (const ev of dividendEvents) {
    if (!ev || ev.status !== 'pending') continue;
    const source = findMatchingSourceForEvent(ev, sources);
    if (!source) continue;
    const preview = computeDividendPreview(ev, source, holdings);
    if (preview.eligibleShares > 0) continue;
    results.push({
      event: ev,
      source,
      ...preview,
      hasAnyHoldings: holdings.some((h) => h && h.sourceId === source.id),
    });
  }
  return sortDividendMatchesDesc(results);
}

export function matchChangedConfirmedDividends({ dividendEvents = [], sources = [], holdings = [], records = [] } = {}) {
  const results = [];
  for (const ev of dividendEvents) {
    if (!ev || ev.status !== 'confirmed') continue;
    const source = findMatchingSourceForEvent(ev, sources);
    if (!source) continue;
    const record = records.find((r) => r && (r.id === ev.confirmedRecordId || r.dividendEventId === ev.id));
    if (!record) continue;
    const preview = computeDividendPreview(ev, source, holdings);
    const hasSnapshot = ev.confirmedShares !== null && ev.confirmedShares !== undefined;
    const drifted = hasSnapshot
      ? roundShares(ev.confirmedShares) !== roundShares(preview.eligibleShares)
      : Math.abs(preview.estimatedAmountCents - record.amountCents) >= 1;
    if (!drifted) continue;
    results.push({
      event: ev,
      source,
      record,
      ...preview,
      previousShares: hasSnapshot ? roundShares(ev.confirmedShares) : null,
      previousAmountCents: record.amountCents,
      diffAmountCents: preview.estimatedAmountCents - record.amountCents,
    });
  }
  return sortDividendMatchesDesc(results);
}
