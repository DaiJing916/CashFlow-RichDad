import {
  currentMonthKey,
  getMonthKey,
  getYear,
  getLastNMonthKeys,
  monthsSpanInclusive,
  formatMonthLabel,
  pad2,
} from './date.js';
import { computeHoldingSummary } from './dividend-engine.js';

function getReferenceMonthKey(referenceDate) {
  if (typeof referenceDate === 'string' && /^\d{4}-\d{2}/.test(referenceDate)) return referenceDate.slice(0, 7);
  if (referenceDate instanceof Date) return currentMonthKey(referenceDate);
  return currentMonthKey(new Date());
}

export function computeFreedomSummary({
  records = [],
  goals = [],
  activeGoalTierId = 'basic',
  progressMode = 'trailing12',
  referenceDate,
} = {}) {
  const refMonth = getReferenceMonthKey(referenceDate);
  const refYear = getYear(refMonth);
  const trailingSet = new Set(getLastNMonthKeys(refMonth, 12));

  let currentMonthCents = 0;
  let currentYearCents = 0;
  let totalAllTimeCents = 0;
  let trailing12TotalCents = 0;
  let earliestMonth = null;

  for (const r of records) {
    const cents = Math.round(Number(r.amountCents) || 0);
    const mk = getMonthKey(r.date);
    totalAllTimeCents += cents;
    if (mk === refMonth) currentMonthCents += cents;
    if (getYear(mk) === refYear) currentYearCents += cents;
    if (trailingSet.has(mk)) trailing12TotalCents += cents;
    if (mk && (!earliestMonth || mk < earliestMonth)) earliestMonth = mk;
  }

  let elapsedMonths = 0;
  if (earliestMonth) {
    const span = monthsSpanInclusive(earliestMonth, refMonth);
    elapsedMonths = span > 0 ? Math.min(12, span) : 1;
  }

  const trailingMonthlyAvgCents = elapsedMonths > 0 ? Math.round(trailing12TotalCents / elapsedMonths) : 0;
  const mode = progressMode === 'currentMonth' ? 'currentMonth' : 'trailing12';
  const activeMonthlyCents = mode === 'currentMonth' ? currentMonthCents : trailingMonthlyAvgCents;
  const activeModeLabel =
    mode === 'currentMonth'
      ? '本月实际'
      : elapsedMonths > 0 && elapsedMonths < 12
        ? `近${elapsedMonths}个月月均`
        : '近12个月月均';

  const activeGoal =
    goals.find((g) => g.id === activeGoalTierId) ||
    goals[0] || { id: 'basic', name: '基础生存线', monthlyTargetCents: 300000 };
  const goalCents = Math.max(1, Math.round(Number(activeGoal.monthlyTargetCents) || 300000));
  const coverageRatio = activeMonthlyCents / goalCents;

  let stageTitle = '种子萌芽期';
  if (coverageRatio >= 1) stageTitle = '脱离老鼠赛跑';
  else if (coverageRatio >= 0.75) stageTitle = '自由临门期';
  else if (coverageRatio >= 0.5) stageTitle = '复利加速期';
  else if (coverageRatio >= 0.25) stageTitle = '资产成长期';
  else if (coverageRatio >= 0.1) stageTitle = '破冰起步期';

  const tierSummaries = goals.map((g) => {
    const target = Math.max(1, Math.round(Number(g.monthlyTargetCents) || 1));
    const ratio = activeMonthlyCents / target;
    return { ...g, ratio, reached: ratio >= 1 };
  });

  return {
    refMonth,
    refYear,
    progressMode: mode,
    activeModeLabel,
    elapsedMonths,
    currentMonthCents,
    currentYearCents,
    totalAllTimeCents,
    trailing12TotalCents,
    trailingMonthlyAvgCents,
    activeMonthlyCents,
    activeGoal,
    goalCents,
    coverageRatio,
    coverageBarPct: Math.max(0, Math.min(100, coverageRatio * 100)),
    coveredDays: coverageRatio * 30,
    remainingCents: Math.max(0, goalCents - activeMonthlyCents),
    surplusCents: Math.max(0, activeMonthlyCents - goalCents),
    reached: coverageRatio >= 1,
    stageTitle,
    tierSummaries,
  };
}

export function computeSourceMetrics(sources = [], records = [], referenceDate, holdings = []) {
  const refMonth = getReferenceMonthKey(referenceDate);
  const trailingSet = new Set(getLastNMonthKeys(refMonth, 12));
  const map = new Map();

  for (const r of records) {
    if (!map.has(r.sourceId)) {
      map.set(r.sourceId, { totalCents: 0, trailing12Cents: 0, currentMonthCents: 0, recordCount: 0, lastDate: '' });
    }
    const stat = map.get(r.sourceId);
    const cents = Math.round(Number(r.amountCents) || 0);
    const mk = getMonthKey(r.date);
    stat.totalCents += cents;
    if (trailingSet.has(mk)) stat.trailing12Cents += cents;
    if (mk === refMonth) stat.currentMonthCents += cents;
    stat.recordCount += 1;
    if (!stat.lastDate || r.date > stat.lastDate) stat.lastDate = r.date;
  }

  let totalPrincipalCents = 0;
  let totalWithPrincipalTrailing12Cents = 0;
  let totalEarnedCents = 0;
  let totalTrailing12Cents = 0;

  const items = sources.map((source) => {
    const stat = map.get(source.id) || { totalCents: 0, trailing12Cents: 0, currentMonthCents: 0, recordCount: 0, lastDate: '' };
    const holdingSummary = computeHoldingSummary(holdings, source.id);
    const principalFromHoldings = holdingSummary.netCostCents > 0;
    const manualPrincipal =
      source.principalCents !== null && source.principalCents !== undefined && Number(source.principalCents) > 0
        ? Math.round(Number(source.principalCents))
        : null;
    const effectivePrincipal = principalFromHoldings ? holdingSummary.netCostCents : manualPrincipal;
    const hasPrincipal = effectivePrincipal !== null && effectivePrincipal > 0;
    const principalCents = hasPrincipal ? effectivePrincipal : null;
    const annualizedYield = hasPrincipal ? stat.trailing12Cents / principalCents : null;
    const paybackRatio = hasPrincipal ? stat.totalCents / principalCents : null;

    totalEarnedCents += stat.totalCents;
    totalTrailing12Cents += stat.trailing12Cents;
    if (hasPrincipal && source.status !== 'archived') {
      totalPrincipalCents += principalCents;
      totalWithPrincipalTrailing12Cents += stat.trailing12Cents;
    }

    return {
      ...source,
      ...stat,
      assetCode: source.assetCode || '',
      assetType: source.assetType || 'none',
      hasHoldings: holdingSummary.hasHoldings,
      currentShares: holdingSummary.currentShares,
      avgUnitCostYuan: holdingSummary.avgUnitCostYuan,
      holdingCount: holdingSummary.totalTransactions,
      principalFromHoldings,
      hasPrincipal,
      principalCents,
      annualizedYield,
      paybackRatio,
      paybackBarPct: paybackRatio !== null ? Math.max(0, Math.min(100, paybackRatio * 100)) : 0,
    };
  });

  return {
    items,
    summary: {
      activeCount: sources.filter((s) => s.status !== 'archived').length,
      archivedCount: sources.filter((s) => s.status === 'archived').length,
      totalCount: sources.length,
      totalEarnedCents,
      totalTrailing12Cents,
      totalPrincipalCents,
      weightedYield: totalPrincipalCents > 0 ? totalWithPrincipalTrailing12Cents / totalPrincipalCents : null,
    },
  };
}

export function computeMonthlyTrend(records = [], referenceDate, months = 12) {
  const refMonth = getReferenceMonthKey(referenceDate);
  const keys = getLastNMonthKeys(refMonth, months);
  const buckets = new Map();
  keys.forEach((mk) => {
    buckets.set(mk, { monthKey: mk, label: formatMonthLabel(mk, { short: true }), fullLabel: formatMonthLabel(mk), totalCents: 0, count: 0 });
  });
  for (const r of records) {
    const mk = getMonthKey(r.date);
    if (buckets.has(mk)) {
      const b = buckets.get(mk);
      b.totalCents += Math.round(Number(r.amountCents) || 0);
      b.count += 1;
    }
  }
  const series = keys.map((mk) => buckets.get(mk));
  return {
    series,
    totalCents: series.reduce((sum, item) => sum + item.totalCents, 0),
    maxCents: series.reduce((m, item) => Math.max(m, item.totalCents), 0),
  };
}

const FALLBACK_COLORS = ['#1B4D3E', '#C89B3C', '#2F7A63', '#5A7D8C', '#9C6644', '#6E5C8A', '#B85D43', '#7D8F69'];

export function computeBreakdown(records = [], sources = [], categories = [], options = {}) {
  const { mode = 'category', year = 'all' } = options;
  const sourceMap = new Map(sources.map((s) => [s.id, s]));
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const agg = new Map();
  let totalCents = 0;

  for (const r of records) {
    if (year !== 'all' && String(getYear(r.date)) !== String(year)) continue;
    const cents = Math.round(Number(r.amountCents) || 0);
    totalCents += cents;
    const src = sourceMap.get(r.sourceId);
    if (mode === 'source') {
      const key = r.sourceId;
      const cat = src ? catMap.get(src.categoryId) : null;
      if (!agg.has(key)) agg.set(key, { id: key, name: src ? src.name : '未知来源', color: cat ? cat.color : '#1B4D3E', amountCents: 0, count: 0 });
      agg.get(key).amountCents += cents;
      agg.get(key).count += 1;
    } else {
      const catId = src ? src.categoryId : 'other';
      const cat = catMap.get(catId);
      if (!agg.has(catId)) agg.set(catId, { id: catId, name: cat ? cat.name : '其他被动收入', color: cat ? cat.color : '#6E5C8A', amountCents: 0, count: 0 });
      agg.get(catId).amountCents += cents;
      agg.get(catId).count += 1;
    }
  }

  const items = Array.from(agg.values())
    .sort((a, b) => b.amountCents - a.amountCents)
    .map((item, idx) => ({
      ...item,
      color: item.color || FALLBACK_COLORS[idx % FALLBACK_COLORS.length],
      ratio: totalCents > 0 ? item.amountCents / totalCents : 0,
    }));

  if (mode === 'source' && items.length > 6) {
    const top = items.slice(0, 5);
    const rest = items.slice(5);
    const otherCents = rest.reduce((s, x) => s + x.amountCents, 0);
    top.push({
      id: '__other__',
      name: `其余 ${rest.length} 个来源`,
      color: '#B5BAAF',
      amountCents: otherCents,
      count: rest.reduce((s, x) => s + x.count, 0),
      ratio: totalCents > 0 ? otherCents / totalCents : 0,
    });
    return { mode, year, totalCents, items: top };
  }

  return { mode, year, totalCents, items };
}

export function computeYearlyReview(records = [], selectedYear, referenceDate) {
  const refMonth = getReferenceMonthKey(referenceDate);
  const currentYear = getYear(refMonth);
  const currentMonthNum = Number(refMonth.slice(5, 7)) || 12;

  const yearSet = new Set([currentYear]);
  for (const r of records) {
    const y = getYear(r.date);
    if (y > 0) yearSet.add(y);
  }
  const availableYears = Array.from(yearSet).sort((a, b) => b - a);
  const targetYear = availableYears.includes(Number(selectedYear)) ? Number(selectedYear) : availableYears[0];
  const prevYear = targetYear - 1;

  const monthlyTotals = Array.from({ length: 12 }, (_, idx) => ({
    month: idx + 1,
    monthKey: `${targetYear}-${pad2(idx + 1)}`,
    label: `${idx + 1}月`,
    totalCents: 0,
    prevYearCents: 0,
    count: 0,
  }));

  let totalCents = 0;
  let prevYearTotalCents = 0;
  let prevYearSamePeriodCents = 0;
  let recordCount = 0;

  for (const r of records) {
    const y = getYear(r.date);
    const m = Number(r.date.slice(5, 7));
    if (m < 1 || m > 12) continue;
    const cents = Math.round(Number(r.amountCents) || 0);
    if (y === targetYear) {
      totalCents += cents;
      recordCount += 1;
      monthlyTotals[m - 1].totalCents += cents;
      monthlyTotals[m - 1].count += 1;
    } else if (y === prevYear) {
      prevYearTotalCents += cents;
      monthlyTotals[m - 1].prevYearCents += cents;
      if (targetYear < currentYear || m <= currentMonthNum) prevYearSamePeriodCents += cents;
    }
  }

  let peakMonth = null;
  let maxBarCents = 0;
  monthlyTotals.forEach((item) => {
    if (item.totalCents > maxBarCents) maxBarCents = item.totalCents;
    if (item.prevYearCents > maxBarCents) maxBarCents = item.prevYearCents;
    if (!peakMonth || item.totalCents > peakMonth.totalCents) peakMonth = item;
  });

  const monthlyDivisor = targetYear === currentYear ? currentMonthNum : 12;
  const yoyBaseCents = targetYear === currentYear ? prevYearSamePeriodCents : prevYearTotalCents;

  return {
    availableYears,
    selectedYear: targetYear,
    prevYear,
    isCurrentYear: targetYear === currentYear,
    totalCents,
    prevYearTotalCents,
    yoyBaseCents,
    yoyGrowthRatio: yoyBaseCents > 0 ? (totalCents - yoyBaseCents) / yoyBaseCents : null,
    monthlyAvgCents: monthlyDivisor > 0 ? Math.round(totalCents / monthlyDivisor) : 0,
    monthlyDivisor,
    recordCount,
    peakMonth: peakMonth && peakMonth.totalCents > 0 ? peakMonth : null,
    bars: monthlyTotals.map((item) => ({
      ...item,
      currentPct: maxBarCents > 0 ? Math.round((item.totalCents / maxBarCents) * 100) : 0,
      prevPct: maxBarCents > 0 ? Math.round((item.prevYearCents / maxBarCents) * 100) : 0,
    })),
  };
}

export function computeMilestones({ records = [], sources = [], freedomSummary }) {
  const summary = freedomSummary || computeFreedomSummary({ records });
  const totalAllTimeCents = summary.totalAllTimeCents || 0;
  const coverageRatio = summary.coverageRatio || 0;
  const activeSourceCount = sources.filter((s) => s.status !== 'archived').length;
  const recordCount = records.length;

  const items = [
    { id: 'first_income', icon: '🌱', title: '第一桶睡后金', desc: '记录第 1 笔被动收入', unlocked: recordCount >= 1, progress: Math.min(1, recordCount), progressText: `${Math.min(recordCount, 1)} / 1 笔` },
    { id: 'diversify_3', icon: '🪴', title: '多元现金流', desc: '拥有 3 个启用中来源', unlocked: activeSourceCount >= 3, progress: Math.min(1, activeSourceCount / 3), progressText: `${Math.min(activeSourceCount, 3)} / 3 个` },
    { id: 'total_10k', icon: '💰', title: '累计破万', desc: '历史被动收入满 ¥10,000', unlocked: totalAllTimeCents >= 1000000, progress: Math.min(1, totalAllTimeCents / 1000000), progressText: `${Math.min(100, Math.round((totalAllTimeCents / 1000000) * 100))}%` },
    { id: 'total_100k', icon: '🏛', title: '累计破十万', desc: '历史被动收入满 ¥100,000', unlocked: totalAllTimeCents >= 10000000, progress: Math.min(1, totalAllTimeCents / 10000000), progressText: `${Math.min(100, Math.round((totalAllTimeCents / 10000000) * 100))}%` },
    { id: 'cov_10', icon: '✨', title: '自由 10%', desc: '覆盖当前档位 10%（3天生活费）', unlocked: coverageRatio >= 0.1, progress: Math.min(1, coverageRatio / 0.1), progressText: `${Math.min(100, Math.round((coverageRatio / 0.1) * 100))}%` },
    { id: 'cov_25', icon: '🧭', title: '自由 25%', desc: '覆盖当前档位 25%（一周自由）', unlocked: coverageRatio >= 0.25, progress: Math.min(1, coverageRatio / 0.25), progressText: `${Math.min(100, Math.round((coverageRatio / 0.25) * 100))}%` },
    { id: 'cov_50', icon: '🔥', title: '自由半程 50%', desc: '一半开销由资产买单', unlocked: coverageRatio >= 0.5, progress: Math.min(1, coverageRatio / 0.5), progressText: `${Math.min(100, Math.round((coverageRatio / 0.5) * 100))}%` },
    { id: 'cov_100', icon: '👑', title: '逃离老鼠赛跑', desc: '当前目标达成 100% 财务自由', unlocked: coverageRatio >= 1, progress: Math.min(1, coverageRatio), progressText: `${Math.min(100, Math.round(coverageRatio * 100))}%` },
  ];

  return { items, unlockedCount: items.filter((d) => d.unlocked).length, totalCount: items.length };
}
