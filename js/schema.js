export const SCHEMA_VERSION = 2;
export const STORAGE_KEY = 'sleep_freedom_state_v1';

export const CATEGORY_PALETTE = [
  '#1B4D3E',
  '#C89B3C',
  '#2F7A63',
  '#5A7D8C',
  '#9C6644',
  '#6E5C8A',
  '#B85D43',
  '#4A6E5C',
  '#7D8F69',
  '#8C6D46',
];

export const ASSET_TYPES = [
  { id: 'none', name: '普通来源', shortName: '普通', unit: '份' },
  { id: 'etf', name: '场内 ETF', shortName: 'ETF', unit: '份' },
  { id: 'fund', name: '场外基金', shortName: '场外', unit: '份' },
  { id: 'stock', name: 'A股个股', shortName: 'A股', unit: '股' },
];

export const HOLDING_TYPES = [
  { id: 'buy', name: '买入/加仓', sign: 1 },
  { id: 'reinvest', name: '红利再投资', sign: 1 },
  { id: 'sell', name: '卖出/减仓', sign: -1 },
];

const VALID_ASSET_TYPES = new Set(ASSET_TYPES.map((t) => t.id));
const VALID_HOLDING_TYPES = new Set(HOLDING_TYPES.map((t) => t.id));

export const DEFAULT_CATEGORIES = [
  { id: 'dividend', name: '股息分红', color: '#1B4D3E', builtIn: true },
  { id: 'interest', name: '理财利息', color: '#C89B3C', builtIn: true },
  { id: 'rent', name: '房租收益', color: '#2F7A63', builtIn: true },
  { id: 'royalty', name: '内容版税', color: '#5A7D8C', builtIn: true },
  { id: 'business', name: '自动化副业', color: '#9C6644', builtIn: true },
  { id: 'other', name: '其他被动收入', color: '#6E5C8A', builtIn: true },
];

export const DEFAULT_GOALS = [
  { id: 'basic', name: '基础生存线', monthlyTargetCents: 300000, desc: '覆盖房租、水电与基础饮食' },
  { id: 'comfort', name: '舒适生活线', monthlyTargetCents: 800000, desc: '从容生活、休闲与日常储备' },
  { id: 'ideal', name: '理想自由线', monthlyTargetCents: 2000000, desc: '旅行、学习与完全时间自由' },
];

export const DEFAULT_SETTINGS = {
  privacyMode: false,
  activeGoalTierId: 'basic',
  progressMode: 'trailing12',
  baseCurrency: 'CNY',
  dividendProxyUrl: '',
  hideInstallTip: false,
};

let idSeq = 0;

export function createId(prefix = 'id') {
  idSeq = (idSeq + 1) % 100000;
  return `${prefix}_${Date.now().toString(36)}_${idSeq.toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function roundTo(val, decimals) {
  const f = Math.pow(10, decimals);
  return Math.round(Number(val) * f) / f;
}

export function normalizeAssetCode(raw) {
  return typeof raw === 'string' ? raw.trim().toUpperCase().replace(/\s+/g, '').slice(0, 12) : '';
}

export function normalizeAssetType(raw) {
  const v = String(raw || 'none').trim().toLowerCase();
  return VALID_ASSET_TYPES.has(v) ? v : 'none';
}

export function createInitialState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    sources: [],
    records: [],
    holdings: [],
    dividendEvents: [],
    goals: DEFAULT_GOALS.map((g) => ({ ...g })),
    settings: { ...DEFAULT_SETTINGS },
    updatedAt: new Date().toISOString(),
  };
}

function normalizeCategory(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  const name = String(raw.name || '').trim();
  if (!id || !name) return null;
  return {
    id,
    name: name.slice(0, 12),
    color: typeof raw.color === 'string' && raw.color.startsWith('#') ? raw.color : '#1B4D3E',
    builtIn: Boolean(raw.builtIn),
  };
}

function normalizeSource(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  const name = String(raw.name || '').trim();
  if (!id || !name) return null;
  const pRaw = raw.principalCents;
  const principalCents =
    pRaw !== null && pRaw !== undefined && Number.isFinite(Number(pRaw)) && Number(pRaw) > 0
      ? Math.round(Number(pRaw))
      : null;

  return {
    id,
    name: name.slice(0, 40),
    categoryId: String(raw.categoryId || 'other'),
    principalCents,
    assetCode: normalizeAssetCode(raw.assetCode),
    assetType: normalizeAssetType(raw.assetType),
    currency: String(raw.currency || 'CNY'),
    status: raw.status === 'archived' ? 'archived' : 'active',
    note: typeof raw.note === 'string' ? raw.note.slice(0, 200) : '',
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function normalizeRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  const sourceId = String(raw.sourceId || '').trim();
  const amountCents = Number(raw.amountCents);
  const date = typeof raw.date === 'string' ? raw.date.trim() : '';
  if (!id || !sourceId || !Number.isFinite(amountCents) || amountCents <= 0) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const roundedAmount = Math.round(amountCents);
  return {
    id,
    sourceId,
    amountCents: roundedAmount,
    currency: String(raw.currency || 'CNY'),
    originalAmountCents: Number.isFinite(Number(raw.originalAmountCents))
      ? Math.round(Number(raw.originalAmountCents))
      : roundedAmount,
    exchangeRate:
      Number.isFinite(Number(raw.exchangeRate)) && Number(raw.exchangeRate) > 0
        ? Number(raw.exchangeRate)
        : 1,
    date,
    dividendEventId:
      raw.dividendEventId && String(raw.dividendEventId).trim()
        ? String(raw.dividendEventId).trim()
        : null,
    note: typeof raw.note === 'string' ? raw.note.slice(0, 200) : '',
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function normalizeHolding(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  const sourceId = String(raw.sourceId || '').trim();
  const type = VALID_HOLDING_TYPES.has(raw.type) ? raw.type : 'buy';
  const date = typeof raw.date === 'string' ? raw.date.trim() : '';
  const sharesRaw = Number(raw.shares);
  if (!id || !sourceId || !Number.isFinite(sharesRaw) || sharesRaw <= 0) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const shares = roundTo(sharesRaw, 4);
  if (shares <= 0) return null;
  const costRaw = raw.costCents;
  const costCents =
    costRaw !== null && costRaw !== undefined && Number.isFinite(Number(costRaw)) && Number(costRaw) >= 0
      ? Math.round(Number(costRaw))
      : null;

  return {
    id,
    sourceId,
    type,
    date,
    shares,
    costCents,
    dividendEventId:
      raw.dividendEventId && String(raw.dividendEventId).trim()
        ? String(raw.dividendEventId).trim()
        : null,
    note: typeof raw.note === 'string' ? raw.note.slice(0, 200) : '',
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function normalizeDividendEvent(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  const recordDate = typeof raw.recordDate === 'string' ? raw.recordDate.trim() : '';
  const payDateRaw = typeof raw.payDate === 'string' ? raw.payDate.trim() : '';
  const payDate = /^\d{4}-\d{2}-\d{2}$/.test(payDateRaw) ? payDateRaw : recordDate;
  const perShareRaw = Number(raw.perShareYuan);
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(recordDate) || !Number.isFinite(perShareRaw) || perShareRaw <= 0) {
    return null;
  }

  const assetCode = normalizeAssetCode(raw.assetCode);
  const assetType = normalizeAssetType(raw.assetType);
  const sourceId = raw.sourceId && String(raw.sourceId).trim() ? String(raw.sourceId).trim() : null;
  if (!assetCode && !sourceId) return null;

  const perShareYuan = roundTo(perShareRaw, 6);
  const status = raw.status === 'confirmed' || raw.status === 'ignored' ? raw.status : 'pending';
  const confirmedSharesRaw = raw.confirmedShares;
  const confirmedShares =
    confirmedSharesRaw !== null &&
    confirmedSharesRaw !== undefined &&
    confirmedSharesRaw !== '' &&
    Number.isFinite(Number(confirmedSharesRaw)) &&
    Number(confirmedSharesRaw) >= 0
      ? roundTo(Number(confirmedSharesRaw), 4)
      : null;
  return {
    id,
    assetCode,
    assetType,
    assetName: typeof raw.assetName === 'string' ? raw.assetName.trim().slice(0, 40) : '',
    sourceId,
    recordDate,
    payDate,
    perShareYuan,
    displayScheme:
      typeof raw.displayScheme === 'string' && raw.displayScheme.trim()
        ? raw.displayScheme.trim().slice(0, 80)
        : `每份派 ¥${perShareYuan}`,
    status,
    confirmedRecordId:
      raw.confirmedRecordId && String(raw.confirmedRecordId).trim()
        ? String(raw.confirmedRecordId).trim()
        : null,
    confirmedShares,
    createdAt: raw.createdAt || new Date().toISOString(),
  };
}

function normalizeGoals(rawGoals) {
  const fallback = DEFAULT_GOALS.map((g) => ({ ...g }));
  if (!Array.isArray(rawGoals)) return fallback;
  return fallback.map((def) => {
    const found = rawGoals.find((g) => g && g.id === def.id);
    if (!found) return def;
    const target = Number(found.monthlyTargetCents);
    return {
      id: def.id,
      name: typeof found.name === 'string' && found.name.trim() ? found.name.trim() : def.name,
      monthlyTargetCents: Number.isFinite(target) && target > 0 ? Math.round(target) : def.monthlyTargetCents,
      desc: typeof found.desc === 'string' ? found.desc : def.desc,
    };
  });
}

export function normalizeState(raw) {
  const base = createInitialState();
  if (!raw || typeof raw !== 'object') return base;

  const catMap = new Map();
  DEFAULT_CATEGORIES.forEach((c) => catMap.set(c.id, { ...c }));
  if (Array.isArray(raw.categories)) {
    raw.categories.forEach((item) => {
      const normalized = normalizeCategory(item);
      if (normalized && !catMap.has(normalized.id)) catMap.set(normalized.id, normalized);
    });
  }
  const categories = Array.from(catMap.values());

  const sources = Array.isArray(raw.sources) ? raw.sources.map(normalizeSource).filter(Boolean) : [];
  const validSourceIds = new Set(sources.map((s) => s.id));
  const records = Array.isArray(raw.records)
    ? raw.records.map(normalizeRecord).filter((r) => r && validSourceIds.has(r.sourceId))
    : [];
  const holdings = Array.isArray(raw.holdings)
    ? raw.holdings.map(normalizeHolding).filter((h) => h && validSourceIds.has(h.sourceId))
    : [];
  const dividendEvents = Array.isArray(raw.dividendEvents)
    ? raw.dividendEvents
        .map(normalizeDividendEvent)
        .filter((ev) => ev && (!ev.sourceId || validSourceIds.has(ev.sourceId) || ev.assetCode))
    : [];

  const catIds = new Set(categories.map((c) => c.id));
  sources.forEach((s) => {
    if (!catIds.has(s.categoryId)) s.categoryId = 'other';
  });

  const goals = normalizeGoals(raw.goals);
  const rawSettings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const validGoalIds = new Set(goals.map((g) => g.id));
  const settings = {
    privacyMode: Boolean(rawSettings.privacyMode),
    activeGoalTierId: validGoalIds.has(rawSettings.activeGoalTierId)
      ? rawSettings.activeGoalTierId
      : DEFAULT_SETTINGS.activeGoalTierId,
    progressMode: rawSettings.progressMode === 'currentMonth' ? 'currentMonth' : 'trailing12',
    baseCurrency: String(rawSettings.baseCurrency || 'CNY'),
    dividendProxyUrl: typeof rawSettings.dividendProxyUrl === 'string' ? rawSettings.dividendProxyUrl.trim() : '',
    hideInstallTip: Boolean(rawSettings.hideInstallTip),
  };

  return {
    schemaVersion: SCHEMA_VERSION,
    categories,
    sources,
    records,
    holdings,
    dividendEvents,
    goals,
    settings,
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}
