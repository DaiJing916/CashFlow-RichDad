import {
  SCHEMA_VERSION,
  STORAGE_KEY,
  createId,
  createInitialState,
  normalizeAssetCode,
  normalizeAssetType,
  normalizeState,
} from './schema.js';
import {
  todayStr,
  currentMonthKey,
  shiftMonthKey,
  parseYearMonth,
  formatDateYMD,
  isValidDateStr,
} from './date.js';
import {
  roundShares,
  roundPerShare,
  getSharesAsOfDate,
  findMatchingSourceForEvent,
  matchPendingDividends,
  matchZeroSharePendingDividends,
  matchChangedConfirmedDividends,
} from './dividend-engine.js';

export function createLocalStorageAdapter() {
  return {
    get(key) {
      try {
        const raw = window.localStorage.getItem(key);
        return raw ? JSON.parse(raw) : undefined;
      } catch {
        return undefined;
      }
    },
    set(key, value) {
      window.localStorage.setItem(key, JSON.stringify(value));
    },
    remove(key) {
      window.localStorage.removeItem(key);
    },
  };
}

export function createMemoryStorageAdapter(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    get(key) {
      if (!store.has(key)) return undefined;
      const val = store.get(key);
      return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
    },
    set(key, value) {
      store.set(key, JSON.parse(JSON.stringify(value)));
    },
    remove(key) {
      store.delete(key);
    },
  };
}

let activeAdapter =
  typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
    ? createLocalStorageAdapter()
    : createMemoryStorageAdapter();

export function setStorageAdapter(adapter) {
  activeAdapter = adapter;
}

function sortDesc(list) {
  return [...list].sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
}

export function getState() {
  const raw = activeAdapter.get(STORAGE_KEY);
  const state = normalizeState(raw);
  if (!raw) saveState(state);
  return state;
}

export function saveState(state) {
  const next = normalizeState({
    ...state,
    schemaVersion: SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
  });
  activeAdapter.set(STORAGE_KEY, next);
  return next;
}

export function listCategories() {
  return getState().categories;
}

export function addCategory({ name, color }) {
  const trimmed = String(name || '').trim();
  if (!trimmed) throw new Error('请输入分类名称');
  const state = getState();
  if (state.categories.some((c) => c.name === trimmed)) throw new Error('该分类已存在');
  const category = {
    id: createId('cat'),
    name: trimmed.slice(0, 12),
    color: typeof color === 'string' && color.startsWith('#') ? color : '#1B4D3E',
    builtIn: false,
  };
  state.categories.push(category);
  saveState(state);
  return category;
}

export function deleteCategory(categoryId) {
  const state = getState();
  const cat = state.categories.find((c) => c.id === categoryId);
  if (!cat) throw new Error('分类不存在');
  if (cat.builtIn) throw new Error('系统预设分类不可删除');
  const usedCount = state.sources.filter((s) => s.categoryId === categoryId).length;
  if (usedCount > 0) throw new Error(`该分类下还有 ${usedCount} 个收入来源，请先调整`);
  state.categories = state.categories.filter((c) => c.id !== categoryId);
  saveState(state);
  return true;
}

export function listSources() {
  return getState().sources;
}

export function getSourceById(sourceId) {
  return getState().sources.find((s) => s.id === sourceId) || null;
}

export function saveSource(payload) {
  const name = String(payload && payload.name ? payload.name : '').trim();
  if (!name) throw new Error('请输入来源名称');
  const state = getState();
  const categoryId = state.categories.some((c) => c.id === payload.categoryId) ? payload.categoryId : 'other';
  const pRaw = payload.principalCents;
  const principalCents =
    pRaw !== null && pRaw !== undefined && Number.isFinite(Number(pRaw)) && Number(pRaw) > 0
      ? Math.round(Number(pRaw))
      : null;
  const assetType = normalizeAssetType(payload.assetType);
  const assetCode = assetType === 'none' ? '' : normalizeAssetCode(payload.assetCode);
  const status = payload.status === 'archived' ? 'archived' : 'active';
  const note = typeof payload.note === 'string' ? payload.note.trim().slice(0, 200) : '';
  const now = new Date().toISOString();

  if (payload.id) {
    const idx = state.sources.findIndex((s) => s.id === payload.id);
    if (idx === -1) throw new Error('来源不存在');
    state.sources[idx] = { ...state.sources[idx], name: name.slice(0, 40), categoryId, principalCents, assetCode, assetType, status, note, updatedAt: now };
    saveState(state);
    return state.sources[idx];
  }

  const created = {
    id: createId('src'),
    name: name.slice(0, 40),
    categoryId,
    principalCents,
    assetCode,
    assetType,
    currency: state.settings.baseCurrency || 'CNY',
    status,
    note,
    createdAt: now,
    updatedAt: now,
  };
  state.sources.push(created);
  saveState(state);
  return created;
}

export function toggleSourceStatus(sourceId) {
  const state = getState();
  const idx = state.sources.findIndex((s) => s.id === sourceId);
  if (idx === -1) throw new Error('来源不存在');
  state.sources[idx] = {
    ...state.sources[idx],
    status: state.sources[idx].status === 'active' ? 'archived' : 'active',
    updatedAt: new Date().toISOString(),
  };
  saveState(state);
  return state.sources[idx];
}

export function deleteSource(sourceId, { deleteRecords = false } = {}) {
  const state = getState();
  if (!state.sources.some((s) => s.id === sourceId)) throw new Error('来源不存在');
  const linkedCount = state.records.filter((r) => r.sourceId === sourceId).length;
  if (linkedCount > 0 && !deleteRecords) throw new Error(`该来源下还有 ${linkedCount} 笔到账记录`);
  state.sources = state.sources.filter((s) => s.id !== sourceId);
  state.holdings = state.holdings.filter((h) => h.sourceId !== sourceId);
  state.dividendEvents = state.dividendEvents.filter((ev) => ev.sourceId !== sourceId);
  if (deleteRecords) state.records = state.records.filter((r) => r.sourceId !== sourceId);
  saveState(state);
  return { deletedRecords: deleteRecords ? linkedCount : 0 };
}

export function listRecords(filter = {}) {
  const state = getState();
  const { sourceId, categoryId, year, limit } = filter;
  const srcCat = new Map(state.sources.map((s) => [s.id, s.categoryId]));
  let list = state.records.filter((r) => {
    if (sourceId && sourceId !== 'all' && r.sourceId !== sourceId) return false;
    if (categoryId && categoryId !== 'all' && srcCat.get(r.sourceId) !== categoryId) return false;
    if (year && year !== 'all' && r.date.slice(0, 4) !== String(year)) return false;
    return true;
  });
  list = sortDesc(list);
  return Number.isInteger(limit) && limit > 0 ? list.slice(0, limit) : list;
}

export function getRecordById(recordId) {
  return getState().records.find((r) => r.id === recordId) || null;
}

export function saveRecord(payload) {
  const state = getState();
  const sourceId = String(payload && payload.sourceId ? payload.sourceId : '').trim();
  if (!sourceId || !state.sources.some((s) => s.id === sourceId)) throw new Error('请选择有效的收入来源');
  const amountCents = Math.round(Number(payload.amountCents));
  if (!Number.isFinite(amountCents) || amountCents <= 0) throw new Error('请输入大于 0 的到账金额');
  const date = typeof payload.date === 'string' ? payload.date.trim() : todayStr();
  if (!isValidDateStr(date)) throw new Error('请选择有效的到账日期');
  const note = typeof payload.note === 'string' ? payload.note.trim().slice(0, 200) : '';
  const now = new Date().toISOString();

  if (payload.id) {
    const idx = state.records.findIndex((r) => r.id === payload.id);
    if (idx === -1) throw new Error('记录不存在');
    state.records[idx] = { ...state.records[idx], sourceId, amountCents, originalAmountCents: amountCents, date, note, updatedAt: now };
    saveState(state);
    return state.records[idx];
  }

  const created = {
    id: createId('rec'),
    sourceId,
    amountCents,
    currency: state.settings.baseCurrency || 'CNY',
    originalAmountCents: amountCents,
    exchangeRate: 1,
    date,
    dividendEventId: payload.dividendEventId || null,
    note,
    createdAt: now,
    updatedAt: now,
  };
  state.records.push(created);
  saveState(state);
  return created;
}

export function deleteRecord(recordId) {
  const state = getState();
  const target = state.records.find((r) => r.id === recordId);
  if (!target) throw new Error('记录不存在');
  state.records = state.records.filter((r) => r.id !== recordId);
  state.dividendEvents = state.dividendEvents.map((ev) => {
    if (ev.confirmedRecordId === recordId || (target.dividendEventId && ev.id === target.dividendEventId)) {
      return { ...ev, status: 'pending', confirmedRecordId: null, confirmedShares: null };
    }
    return ev;
  });
  saveState(state);
  return true;
}

export function listHoldings(sourceId) {
  const state = getState();
  return sortDesc(sourceId ? state.holdings.filter((h) => h.sourceId === sourceId) : state.holdings);
}

export function getHoldingById(holdingId) {
  return getState().holdings.find((h) => h.id === holdingId) || null;
}

export function saveHolding(payload) {
  const state = getState();
  const sourceId = String(payload && payload.sourceId ? payload.sourceId : '').trim();
  if (!sourceId || !state.sources.some((s) => s.id === sourceId)) throw new Error('请选择有效的收入来源');
  const type = payload.type === 'sell' || payload.type === 'reinvest' ? payload.type : 'buy';
  const shares = roundShares(payload.shares);
  if (!Number.isFinite(shares) || shares <= 0) throw new Error('请输入大于 0 的份额/股数');
  const date = typeof payload.date === 'string' ? payload.date.trim() : todayStr();
  if (!isValidDateStr(date)) throw new Error('请选择有效的确认日期');
  const cRaw = payload.costCents;
  const costCents =
    cRaw !== null && cRaw !== undefined && Number.isFinite(Number(cRaw)) && Number(cRaw) >= 0
      ? Math.round(Number(cRaw))
      : null;
  const note = typeof payload.note === 'string' ? payload.note.trim().slice(0, 200) : '';
  const now = new Date().toISOString();

  if (payload.id) {
    const idx = state.holdings.findIndex((h) => h.id === payload.id);
    if (idx === -1) throw new Error('持仓记录不存在');
    state.holdings[idx] = { ...state.holdings[idx], sourceId, type, date, shares, costCents, note, updatedAt: now };
    saveState(state);
    return state.holdings[idx];
  }

  const created = { id: createId('hld'), sourceId, type, date, shares, costCents, note, createdAt: now, updatedAt: now };
  state.holdings.push(created);
  saveState(state);
  return created;
}

export function deleteHolding(holdingId) {
  const state = getState();
  state.holdings = state.holdings.filter((h) => h.id !== holdingId);
  saveState(state);
  return true;
}

function divKey(ev) {
  const idPart = ev.assetCode ? `code:${String(ev.assetCode).toUpperCase()}` : `src:${ev.sourceId || ''}`;
  return `${idPart}|${ev.recordDate}|${roundPerShare(ev.perShareYuan)}`;
}

function divDateKey(ev) {
  const idPart = ev.assetCode ? `code:${String(ev.assetCode).toUpperCase()}` : `src:${ev.sourceId || ''}`;
  return `${idPart}|${ev.recordDate}`;
}

export function saveDividendEvent(payload) {
  const state = getState();
  const recordDate = typeof payload.recordDate === 'string' ? payload.recordDate.trim() : '';
  if (!isValidDateStr(recordDate)) throw new Error('请选择有效的权益登记日');
  const payDateRaw = typeof payload.payDate === 'string' ? payload.payDate.trim() : '';
  const payDate = isValidDateStr(payDateRaw) ? payDateRaw : recordDate;
  const perShareYuan = roundPerShare(payload.perShareYuan);
  if (!Number.isFinite(perShareYuan) || perShareYuan <= 0) throw new Error('请输入大于 0 的派现金额');

  let sourceId = payload.sourceId ? String(payload.sourceId).trim() : null;
  let assetCode = normalizeAssetCode(payload.assetCode);
  let assetType = normalizeAssetType(payload.assetType);
  let assetName = typeof payload.assetName === 'string' ? payload.assetName.trim().slice(0, 40) : '';
  if (sourceId) {
    const src = state.sources.find((s) => s.id === sourceId);
    if (!src) throw new Error('指定的收入来源不存在');
    if (!assetCode && src.assetCode) assetCode = src.assetCode;
    if (assetType === 'none' && src.assetType) assetType = src.assetType;
    if (!assetName) assetName = src.name;
  }
  if (!sourceId && !assetCode) throw new Error('请指定来源或证券代码');

  const candidate = {
    id: createId('div'),
    assetCode,
    assetType,
    assetName,
    sourceId,
    recordDate,
    payDate,
    perShareYuan,
    displayScheme:
      typeof payload.displayScheme === 'string' && payload.displayScheme.trim()
        ? payload.displayScheme.trim().slice(0, 80)
        : assetType === 'stock'
          ? `每10股派 ¥${Math.round(perShareYuan * 100000) / 10000}`
          : `每份派 ¥${perShareYuan}`,
    status: 'pending',
    confirmedRecordId: null,
    confirmedShares: null,
    createdAt: new Date().toISOString(),
  };

  const existing = state.dividendEvents.find((ev) => divKey(ev) === divKey(candidate));
  if (existing) return { event: existing, duplicated: true };
  state.dividendEvents.push(candidate);
  saveState(state);
  return { event: candidate, duplicated: false };
}

export function ignoreDividendEvent(eventId) {
  const state = getState();
  const idx = state.dividendEvents.findIndex((ev) => ev.id === eventId);
  if (idx === -1) throw new Error('分红公告不存在');
  state.dividendEvents[idx] = { ...state.dividendEvents[idx], status: 'ignored' };
  saveState(state);
  return state.dividendEvents[idx];
}

export function confirmDividendEvent(eventId, { sourceId, amountCents, payDate, note, reinvestShares = 0 } = {}) {
  const state = getState();
  const idx = state.dividendEvents.findIndex((ev) => ev.id === eventId);
  if (idx === -1) throw new Error('分红公告不存在');
  const ev = state.dividendEvents[idx];
  if (ev.status === 'confirmed') throw new Error('该公告已确认入账');

  const src = state.sources.find((s) => s.id === (sourceId || ev.sourceId));
  if (!src) throw new Error('未找到对应的收入来源');
  const roundedAmount = Math.round(Number(amountCents));
  if (!Number.isFinite(roundedAmount) || roundedAmount <= 0) throw new Error('请输入大于 0 的到账金额');
  const date = isValidDateStr(payDate) ? payDate : ev.payDate;
  const now = new Date().toISOString();

  const rec = {
    id: createId('rec'),
    sourceId: src.id,
    amountCents: roundedAmount,
    currency: state.settings.baseCurrency || 'CNY',
    originalAmountCents: roundedAmount,
    exchangeRate: 1,
    date,
    dividendEventId: ev.id,
    note: note && String(note).trim() ? String(note).trim().slice(0, 200) : `${ev.displayScheme}（登记日 ${ev.recordDate}）`,
    createdAt: now,
    updatedAt: now,
  };
  state.records.push(rec);

  const confirmedShares = getSharesAsOfDate(state.holdings, src.id, ev.recordDate, ev.id);

  let reinvestHolding = null;
  const safeReinvest = roundShares(reinvestShares);
  if (safeReinvest > 0) {
    reinvestHolding = {
      id: createId('hld'),
      sourceId: src.id,
      type: 'reinvest',
      date,
      shares: safeReinvest,
      costCents: roundedAmount,
      dividendEventId: ev.id,
      note: `分红再投资（${ev.recordDate} 登记）`,
      createdAt: now,
      updatedAt: now,
    };
    state.holdings.push(reinvestHolding);
  }

  state.dividendEvents[idx] = {
    ...ev,
    sourceId: src.id,
    status: 'confirmed',
    confirmedRecordId: rec.id,
    confirmedShares,
  };
  saveState(state);
  return { record: rec, reinvestHolding, event: state.dividendEvents[idx] };
}

export function recalculateConfirmedDividend(eventId, { amountCents, keepOriginal = false } = {}) {
  const state = getState();
  const idx = state.dividendEvents.findIndex((ev) => ev.id === eventId);
  if (idx === -1) throw new Error('分红公告不存在');
  const ev = state.dividendEvents[idx];
  if (ev.status !== 'confirmed') throw new Error('该公告尚未确认入账');

  const source = findMatchingSourceForEvent(ev, state.sources);
  if (!source) throw new Error('未找到对应的收入来源');
  const recIdx = state.records.findIndex((r) => r.id === ev.confirmedRecordId || r.dividendEventId === ev.id);
  if (recIdx === -1) throw new Error('未找到关联的到账记录');

  const currentShares = getSharesAsOfDate(state.holdings, source.id, ev.recordDate, ev.id);
  if (keepOriginal) {
    state.dividendEvents[idx] = { ...ev, confirmedShares: currentShares };
    saveState(state);
    return { record: state.records[recIdx], event: state.dividendEvents[idx] };
  }

  const nextAmountCents =
    amountCents !== undefined && amountCents !== null
      ? Math.round(Number(amountCents))
      : Math.round(currentShares * ev.perShareYuan * 100);
  if (!Number.isFinite(nextAmountCents) || nextAmountCents <= 0) {
    throw new Error('当前登记日持仓估算金额为 0，请撤销该笔入账或手动输入金额');
  }

  const now = new Date().toISOString();
  state.records[recIdx] = {
    ...state.records[recIdx],
    amountCents: nextAmountCents,
    originalAmountCents: nextAmountCents,
    updatedAt: now,
  };
  state.dividendEvents[idx] = { ...ev, sourceId: source.id, confirmedShares: currentShares };
  saveState(state);
  return { record: state.records[recIdx], event: state.dividendEvents[idx] };
}

export function reopenDividendEvent(eventId) {
  const state = getState();
  const idx = state.dividendEvents.findIndex((ev) => ev.id === eventId);
  if (idx === -1) throw new Error('分红公告不存在');
  const ev = state.dividendEvents[idx];
  if (ev.status === 'confirmed') {
    state.records = state.records.filter(
      (r) => !(r.id === ev.confirmedRecordId || r.dividendEventId === ev.id)
    );
    state.holdings = state.holdings.filter((h) => h.dividendEventId !== ev.id);
  }
  state.dividendEvents[idx] = {
    ...ev,
    status: 'pending',
    confirmedRecordId: null,
    confirmedShares: null,
  };
  saveState(state);
  return state.dividendEvents[idx];
}

export function importDividendAnnouncementsJson(jsonString) {
  if (typeof jsonString !== 'string' || !jsonString.trim()) throw new Error('公告 JSON 内容为空');
  let parsed;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    throw new Error('JSON 格式无效');
  }
  const rawItems = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.items) ? parsed.items : null;
  if (!rawItems) throw new Error('公告 JSON 缺少 items 数组');

  const state = getState();
  const existingByDateKey = new Map();
  state.dividendEvents.forEach((ev, idx) => {
    existingByDateKey.set(divDateKey(ev), idx);
  });
  const seenPayloadKeys = new Set();
  let addedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') { skippedCount += 1; continue; }
    const recordDate = typeof raw.recordDate === 'string' ? raw.recordDate.trim() : '';
    const payDate = isValidDateStr(raw.payDate) ? raw.payDate.trim() : recordDate;
    const perShareYuan = roundPerShare(raw.perShareYuan);
    const assetCode = normalizeAssetCode(raw.assetCode);
    const assetType = normalizeAssetType(raw.assetType);
    const sourceId = raw.sourceId ? String(raw.sourceId).trim() : null;
    if (!isValidDateStr(recordDate) || perShareYuan <= 0 || (!assetCode && !sourceId)) {
      skippedCount += 1;
      continue;
    }
    const displayScheme =
      typeof raw.displayScheme === 'string' && raw.displayScheme.trim()
        ? raw.displayScheme.trim().slice(0, 80)
        : `每份派 ¥${perShareYuan}`;
    const assetName = typeof raw.assetName === 'string' ? raw.assetName.trim().slice(0, 40) : '';
    const ev = {
      id: createId('div'),
      assetCode,
      assetType,
      assetName,
      sourceId,
      recordDate,
      payDate,
      perShareYuan,
      displayScheme,
      status: 'pending',
      confirmedRecordId: null,
      confirmedShares: null,
      createdAt: new Date().toISOString(),
    };
    const dateKey = divDateKey(ev);
    if (seenPayloadKeys.has(dateKey)) { skippedCount += 1; continue; }
    seenPayloadKeys.add(dateKey);

    if (existingByDateKey.has(dateKey)) {
      const existingIdx = existingByDateKey.get(dateKey);
      const existing = state.dividendEvents[existingIdx];
      if (
        roundPerShare(existing.perShareYuan) === perShareYuan &&
        existing.displayScheme === displayScheme
      ) {
        skippedCount += 1;
        continue;
      }
      state.dividendEvents[existingIdx] = {
        ...existing,
        perShareYuan,
        payDate,
        displayScheme,
        assetName: assetName || existing.assetName,
        confirmedShares: existing.status === 'confirmed' ? null : existing.confirmedShares,
      };
      updatedCount += 1;
      continue;
    }

    existingByDateKey.set(dateKey, state.dividendEvents.length);
    state.dividendEvents.push(ev);
    addedCount += 1;
  }

  const saved = saveState(state);
  const pendingMatchedCount = matchPendingDividends({
    dividendEvents: saved.dividendEvents,
    sources: saved.sources,
    holdings: saved.holdings,
  }).length;
  const filteredZeroCount = matchZeroSharePendingDividends({
    dividendEvents: saved.dividendEvents,
    sources: saved.sources,
    holdings: saved.holdings,
  }).length;
  const recalcNeededCount = matchChangedConfirmedDividends({
    dividendEvents: saved.dividendEvents,
    sources: saved.sources,
    holdings: saved.holdings,
    records: saved.records,
  }).length;
  return { addedCount, updatedCount, skippedCount, pendingMatchedCount, filteredZeroCount, recalcNeededCount };
}

export function updateGoals(nextGoals) {
  const state = getState();
  state.goals = state.goals.map((g) => {
    const found = nextGoals.find((item) => item && item.id === g.id);
    if (!found) return g;
    const target = Math.round(Number(found.monthlyTargetCents));
    if (!Number.isFinite(target) || target <= 0) throw new Error(`「${g.name}」目标必须大于 0`);
    return { ...g, monthlyTargetCents: target };
  });
  saveState(state);
  return state.goals;
}

export function updateSettings(partial) {
  const state = getState();
  state.settings = { ...state.settings, ...partial };
  return saveState(state).settings;
}

export function exportBackupJson() {
  return JSON.stringify(
    { app: '睡后自由', exportedAt: new Date().toISOString(), schemaVersion: SCHEMA_VERSION, data: getState() },
    null,
    2
  );
}

export function importBackupJson(jsonString) {
  if (typeof jsonString !== 'string' || !jsonString.trim()) throw new Error('备份内容为空');
  let parsed;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    throw new Error('JSON 格式无效，请检查备份是否完整');
  }
  const candidate = parsed && typeof parsed === 'object' && parsed.data ? parsed.data : parsed;
  if (!candidate || !Array.isArray(candidate.sources) || !Array.isArray(candidate.records)) {
    throw new Error('备份数据结构不正确，缺少来源或记录列表');
  }
  const saved = saveState(candidate);
  return { sourceCount: saved.sources.length, recordCount: saved.records.length, holdingCount: saved.holdings.length };
}

export function loadDemoData(referenceDate = new Date()) {
  const state = createInitialState();
  const nowIso = new Date().toISOString();
  const currentMonth = currentMonthKey(referenceDate);

  state.sources = [
    { id: 'demo_src_etf', name: '沪深红利 ETF 分红', categoryId: 'dividend', principalCents: 18000000, assetCode: '510880', assetType: 'etf', currency: 'CNY', status: 'active', note: '长期定投高股息指数基金，季度/年度分红', createdAt: nowIso, updatedAt: nowIso },
    { id: 'demo_src_deposit', name: '银行大额存单 & 债基', categoryId: 'interest', principalCents: 12000000, assetCode: '', assetType: 'none', currency: 'CNY', status: 'active', note: '稳健现金流底仓，按月派息', createdAt: nowIso, updatedAt: nowIso },
    { id: 'demo_src_rent', name: '地铁口车位出租', categoryId: 'rent', principalCents: 15000000, assetCode: '', assetType: 'none', currency: 'CNY', status: 'active', note: '固定租户，每月 5 号自动转入', createdAt: nowIso, updatedAt: nowIso },
    { id: 'demo_src_content', name: '理财专栏 & 电子书版税', categoryId: 'royalty', principalCents: null, assetCode: '', assetType: 'none', currency: 'CNY', status: 'active', note: '零本金轻资产，持续长尾收入', createdAt: nowIso, updatedAt: nowIso },
    { id: 'demo_src_tool', name: '模板商店自动销售', categoryId: 'business', principalCents: 300000, assetCode: '', assetType: 'none', currency: 'CNY', status: 'active', note: '自动化交付，每月小幅增长', createdAt: nowIso, updatedAt: nowIso },
  ];

  const records = [];
  let seq = 1;
  const pushRec = (sourceId, date, amountYuan, note) => {
    const c = Math.round(amountYuan * 100);
    records.push({ id: `demo_rec_${seq++}`, sourceId, amountCents: c, currency: 'CNY', originalAmountCents: c, exchangeRate: 1, date, dividendEventId: null, note, createdAt: nowIso, updatedAt: nowIso });
  };
  const contentSamples = [120, 145, 160, 130, 190, 210, 240, 220, 260, 290, 310, 280, 340, 370, 410, 450, 480, 520];
  const toolSamples = [85, 95, 110, 125, 120, 140, 155, 165, 180, 195, 210, 225, 240, 260, 285, 310, 340, 360];
  const interestSamples = [260, 265, 270, 272, 275, 280, 285, 290, 295, 300, 305, 310, 315, 320, 328, 335, 340, 350];

  for (let offset = 17; offset >= 0; offset--) {
    const idx = 17 - offset;
    const { year, month } = parseYearMonth(shiftMonthKey(currentMonth, -offset));
    pushRec('demo_src_rent', formatDateYMD(year, month, 5), idx < 8 ? 600 : 650, '月度车位租金');
    pushRec('demo_src_deposit', formatDateYMD(year, month, 12), interestSamples[idx], '存单及债基派息');
    pushRec('demo_src_content', formatDateYMD(year, month, 18), contentSamples[idx], '电子书与专栏结算');
    pushRec('demo_src_tool', formatDateYMD(year, month, 24), toolSamples[idx], '平台自动分账');
    if (month % 3 === 0 || idx === 17) {
      pushRec('demo_src_etf', formatDateYMD(year, month, 10), idx === 17 ? 1680 : month === 6 || month === 12 ? 2450 : 1280 + idx * 45, 'ETF 现金分红到账');
    }
  }
  state.records = sortDesc(records);

  const dcaOffsets = [
    { offset: 16, shares: 15000, costYuan: 45000, note: '首次建仓' },
    { offset: 12, shares: 12000, costYuan: 37200, note: '定期加仓' },
    { offset: 7, shares: 18000, costYuan: 55800, note: '回调加仓' },
    { offset: 2, shares: 13000, costYuan: 42000, note: '定期加仓' },
  ];
  state.holdings = dcaOffsets.map((lot, i) => {
    const { year, month } = parseYearMonth(shiftMonthKey(currentMonth, -lot.offset));
    return { id: `demo_hld_${i + 1}`, sourceId: 'demo_src_etf', type: 'buy', date: formatDateYMD(year, month, 15), shares: lot.shares, costCents: lot.costYuan * 100, note: lot.note, createdAt: nowIso, updatedAt: nowIso };
  });

  const { year: curY, month: curM } = parseYearMonth(currentMonth);
  state.dividendEvents = [
    {
      id: 'demo_div_pending_1',
      assetCode: '510880',
      assetType: 'etf',
      assetName: '沪深红利 ETF',
      sourceId: 'demo_src_etf',
      recordDate: formatDateYMD(curY, curM, 1),
      payDate: formatDateYMD(curY, curM, 10),
      perShareYuan: 0.032,
      displayScheme: '每份派 ¥0.032（示例待确认）',
      status: 'pending',
      confirmedRecordId: null,
      createdAt: nowIso,
    },
  ];

  const saved = saveState(state);
  return { sourceCount: saved.sources.length, recordCount: saved.records.length };
}

export function clearAllData() {
  return saveState(createInitialState());
}
