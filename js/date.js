export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function todayStr(dateObj = new Date()) {
  return `${dateObj.getFullYear()}-${pad2(dateObj.getMonth() + 1)}-${pad2(dateObj.getDate())}`;
}

export function isValidDateStr(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(y, m - 1, d);
  return check.getFullYear() === y && check.getMonth() === m - 1 && check.getDate() === d;
}

export function getMonthKey(dateStr) {
  return typeof dateStr === 'string' && dateStr.length >= 7 ? dateStr.slice(0, 7) : '';
}

export function currentMonthKey(dateObj = new Date()) {
  return `${dateObj.getFullYear()}-${pad2(dateObj.getMonth() + 1)}`;
}

export function getYear(dateOrMonthStr) {
  return typeof dateOrMonthStr === 'string' && dateOrMonthStr.length >= 4
    ? Number(dateOrMonthStr.slice(0, 4)) || 0
    : 0;
}

export function parseYearMonth(monthKey) {
  if (typeof monthKey !== 'string' || !/^\d{4}-\d{2}$/.test(monthKey)) return null;
  const [year, month] = monthKey.split('-').map(Number);
  if (month < 1 || month > 12) return null;
  return { year, month };
}

export function shiftMonthKey(monthKey, deltaMonths) {
  const parsed = parseYearMonth(monthKey);
  if (!parsed) return '';
  const total = parsed.year * 12 + (parsed.month - 1) + deltaMonths;
  return `${Math.floor(total / 12)}-${pad2((total % 12) + 1)}`;
}

export function monthsSpanInclusive(startMonthKey, endMonthKey) {
  const start = parseYearMonth(startMonthKey);
  const end = parseYearMonth(endMonthKey);
  if (!start || !end) return 0;
  const diff = (end.year - start.year) * 12 + (end.month - start.month);
  return diff < 0 ? 0 : diff + 1;
}

export function getLastNMonthKeys(endMonthKey, n = 12) {
  const count = Math.max(0, Math.floor(n));
  const result = [];
  for (let i = count - 1; i >= 0; i--) {
    result.push(shiftMonthKey(endMonthKey, -i));
  }
  return result;
}

export function formatShortDate(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '';
  return `${Number(dateStr.slice(5, 7))}月${Number(dateStr.slice(8, 10))}日`;
}

export function formatMonthLabel(monthKey, options = {}) {
  const parsed = parseYearMonth(monthKey);
  if (!parsed) return monthKey || '';
  const { short = false, includeYear = true } = options;
  if (short || !includeYear) return `${parsed.month}月`;
  return `${parsed.year}年${pad2(parsed.month)}月`;
}

function clampDayToMonth(year, month, day) {
  const maxDay = new Date(year, month, 0).getDate();
  return Math.max(1, Math.min(day, maxDay));
}

export function formatDateYMD(year, month, day) {
  return `${year}-${pad2(month)}-${pad2(clampDayToMonth(year, month, day))}`;
}

export function addDays(dateStr, deltaDays) {
  if (!isValidDateStr(dateStr)) return dateStr || '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + Math.round(deltaDays));
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

export function lastDayOfPrevMonth(dateStr) {
  if (!isValidDateStr(dateStr)) return dateStr || '';
  const [y, m] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, 0);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

export function buildCalendarMonth(year, month) {
  const y = Number(year);
  const m = Number(month);
  const startWeekday = new Date(y, m - 1, 1).getDay();
  const daysInMonth = new Date(y, m, 0).getDate();
  const prevMonthDays = new Date(y, m - 1, 0).getDate();
  const totalSlots = Math.ceil((startWeekday + daysInMonth) / 7) * 7;
  const cells = [];

  for (let i = 0; i < totalSlots; i++) {
    const dayOffset = i - startWeekday + 1;
    let cy = y;
    let cm = m;
    let cd = dayOffset;
    let inMonth = true;
    if (dayOffset <= 0) {
      inMonth = false;
      cd = prevMonthDays + dayOffset;
      if (m === 1) { cy = y - 1; cm = 12; } else { cm = m - 1; }
    } else if (dayOffset > daysInMonth) {
      inMonth = false;
      cd = dayOffset - daysInMonth;
      if (m === 12) { cy = y + 1; cm = 1; } else { cm = m + 1; }
    }
    const dateStr = `${cy}-${pad2(cm)}-${pad2(cd)}`;
    cells.push({ key: dateStr, day: cd, dateStr, inMonth });
  }

  return { year: y, month: m, label: `${y}年${pad2(m)}月`, cells };
}
