import { formatCurrency } from './money.js';

function drawRoundedTopBar(ctx, x, y, w, h, r) {
  if (h <= 0 || w <= 0) return;
  const radius = Math.min(r, w / 2, h);
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fill();
}

export function renderBarChart(canvas, { series = [], selectedIndex = -1, masked = false, onSelect } = {}) {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const width = rect.width || canvas.clientWidth || 320;
  const height = rect.height || canvas.clientHeight || 190;
  if (!width || !height) return;

  const dpr = Math.min(window.devicePixelRatio || 2, 3);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);

  if (!series.length) return;

  const padTop = 26;
  const padBottom = 28;
  const padLeft = 8;
  const padRight = 8;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const baseY = padTop + plotH;

  const maxVal = series.reduce((m, item) => Math.max(m, Number(item.totalCents) || 0), 0);
  const niceMax = maxVal > 0 ? maxVal * 1.18 : 10000;

  // Gridlines
  ctx.strokeStyle = '#ECE9E1';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 2; i++) {
    const gy = padTop + (plotH * i) / 2;
    ctx.beginPath();
    ctx.moveTo(padLeft, gy);
    ctx.lineTo(width - padRight, gy);
    ctx.stroke();
  }

  if (!masked && maxVal > 0) {
    ctx.font = '10px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillStyle = '#8A948E';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(formatCurrency(maxVal, { compact: true, showDecimals: false }), padLeft, padTop - 7);
  }

  const slotW = plotW / series.length;
  const barW = Math.min(20, Math.max(8, slotW * 0.56));

  series.forEach((item, idx) => {
    const val = Math.max(0, Number(item.totalCents) || 0);
    const cx = padLeft + slotW * idx + slotW / 2;
    const x = cx - barW / 2;
    const h = val > 0 ? Math.max(4, (val / niceMax) * plotH) : 2;
    const y = baseY - h;
    const isSel = idx === selectedIndex;

    if (isSel) {
      ctx.fillStyle = 'rgba(200, 155, 60, 0.13)';
      ctx.fillRect(padLeft + slotW * idx + 2, padTop, slotW - 4, plotH);
      ctx.fillStyle = '#C89B3C';
    } else if (val > 0) {
      const grad = ctx.createLinearGradient(0, y, 0, baseY);
      grad.addColorStop(0, '#2B6E59');
      grad.addColorStop(1, '#1B4D3E');
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = '#E4E0D5';
    }

    drawRoundedTopBar(ctx, x, y, barW, h, 4);

    if (isSel && val > 0 && !masked) {
      ctx.font = 'bold 10px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillStyle = '#9A721E';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(formatCurrency(val, { compact: true, showSymbol: false, showDecimals: false }), cx, Math.max(12, y - 5));
    }

    ctx.font = `${isSel ? 'bold ' : ''}10px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillStyle = isSel ? '#1B4D3E' : '#8A948E';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(item.label || '', cx, baseY + 8);
  });

  if (typeof onSelect === 'function') {
    canvas.onclick = (e) => {
      const b = canvas.getBoundingClientRect();
      const tapX = e.clientX - b.left - padLeft;
      const idx = Math.max(0, Math.min(series.length - 1, Math.floor((tapX / plotW) * series.length)));
      onSelect(idx);
    };
  }
}

export function renderDonutChart(canvas, { items = [] } = {}) {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const width = rect.width || canvas.clientWidth || 176;
  const height = rect.height || canvas.clientHeight || 176;
  if (!width || !height) return;

  const dpr = Math.min(window.devicePixelRatio || 2, 3);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height / 2;
  const lineWidth = Math.min(width, height) * 0.145;
  const radius = Math.min(width, height) / 2 - lineWidth / 2 - 3;

  const positive = items.filter((i) => Number(i.amountCents) > 0);
  const total = positive.reduce((s, i) => s + Number(i.amountCents), 0);

  if (!positive.length || total <= 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = '#ECE9E1';
    ctx.lineWidth = lineWidth;
    ctx.stroke();
    return;
  }

  let startAngle = -Math.PI / 2;
  const gap = positive.length > 1 ? 0.035 : 0;

  positive.forEach((item) => {
    const slice = (Number(item.amountCents) / total) * Math.PI * 2;
    const endAngle = startAngle + slice;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle + gap / 2, Math.max(startAngle + gap / 2 + 0.01, endAngle - gap / 2));
    ctx.strokeStyle = item.color || '#1B4D3E';
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'butt';
    ctx.stroke();
    startAngle = endAngle;
  });
}
