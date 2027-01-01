export const CURRENCY_SYMBOLS = {
  CNY: '¥',
  USD: '$',
  HKD: 'HK$',
  EUR: '€',
  JPY: 'JP¥',
};

export function getCurrencySymbol(currency = 'CNY') {
  return CURRENCY_SYMBOLS[currency] || `${currency} `;
}

export function yuanToCents(input, options = {}) {
  const { allowZero = false, allowNegative = false } = options;
  if (input === null || input === undefined) return null;
  const cleaned = String(input).trim().replace(/,/g, '').replace(/¥/g, '');
  if (!cleaned) return null;
  if (!/^-?\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  const cents = Math.round(num * 100);
  if (!allowNegative && cents < 0) return null;
  if (!allowZero && cents === 0) return null;
  return cents;
}

export function centsToYuanInput(cents) {
  if (cents === null || cents === undefined || !Number.isFinite(Number(cents))) {
    return '';
  }
  const rounded = Math.round(Number(cents));
  if (rounded % 100 === 0) return String(rounded / 100);
  return (rounded / 100).toFixed(2).replace(/0$/, '');
}

function addThousandsSeparator(intStr) {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatCurrency(cents, options = {}) {
  const {
    currency = 'CNY',
    masked = false,
    compact = false,
    showSymbol = true,
    showDecimals = true,
    showSign = false,
  } = options;

  const symbol = showSymbol ? getCurrencySymbol(currency) : '';
  if (masked) return `${symbol}****`;

  const safeCents = Number.isFinite(Number(cents)) ? Math.round(Number(cents)) : 0;
  const negative = safeCents < 0;
  const absCents = Math.abs(safeCents);
  const absYuan = absCents / 100;
  const sign = negative ? '-' : showSign && safeCents > 0 ? '+' : '';

  if (compact) {
    if (absYuan >= 100000000) {
      const val = (absYuan / 100000000).toFixed(absYuan >= 1000000000 ? 1 : 2).replace(/\.0+$/, '');
      return `${sign}${symbol}${val}亿`;
    }
    if (absYuan >= 10000) {
      const val = (absYuan / 10000).toFixed(absYuan >= 100000 ? 1 : 2).replace(/\.?0+$/, '');
      return `${sign}${symbol}${val}万`;
    }
    if (absYuan >= 1000 && absCents % 100 === 0) {
      return `${sign}${symbol}${addThousandsSeparator(String(Math.round(absYuan)))}`;
    }
  }

  if (showDecimals) {
    const fixed = (absCents / 100).toFixed(2);
    const parts = fixed.split('.');
    return `${sign}${symbol}${addThousandsSeparator(parts[0])}.${parts[1]}`;
  }

  return `${sign}${symbol}${addThousandsSeparator(String(Math.round(absCents / 100)))}`;
}

export function formatPercent(ratio, options = {}) {
  const { decimals = 1, showSign = false, masked = false } = options;
  if (masked) return '***%';
  const num = Number(ratio);
  if (!Number.isFinite(num)) return `0.${'0'.repeat(decimals)}%`.replace(/\.$/, '%');
  const pct = num * 100;
  const sign = showSign && pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(decimals)}%`;
}

export function formatDays(days, options = {}) {
  const { masked = false } = options;
  if (masked) return '*** 天';
  const num = Number(days);
  if (!Number.isFinite(num) || num <= 0) return '0 天';
  if (num >= 100) return `${Math.round(num)} 天`;
  const rounded = Math.round(num * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} 天`;
}
