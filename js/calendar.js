import {
  todayStr,
  buildCalendarMonth,
  parseYearMonth,
  shiftMonthKey,
  pad2,
} from './date.js';

const MONTH_GRID = Array.from({ length: 12 }, (_, idx) => ({
  month: idx + 1,
  label: `${idx + 1}月`,
  key: pad2(idx + 1),
}));

function buildQuickYears(centerYear) {
  const y = Number(centerYear) || new Date().getFullYear();
  return [y - 3, y - 2, y - 1, y, y + 1];
}

/**
 * Open a standalone DOM calendar modal with day view AND quick year/month picker.
 */
export function openCalendarModal({ value, onSelect } = {}) {
  const today = todayStr();
  const todayMonthKey = today.slice(0, 7);
  const selectedDate = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : today;
  const initYm = parseYearMonth(selectedDate.slice(0, 7)) || {
    year: new Date().getFullYear(),
    month: new Date().getMonth() + 1,
  };

  let viewMode = 'day';
  let curYear = initYm.year;
  let curMonth = initYm.month;

  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  mask.style.zIndex = '400';

  const box = document.createElement('div');
  box.className = 'modal-box';
  box.addEventListener('click', (e) => e.stopPropagation());
  mask.appendChild(box);

  function close() {
    mask.remove();
  }

  function pick(dateStr) {
    close();
    if (typeof onSelect === 'function') onSelect(dateStr);
  }

  function render() {
    const cal = buildCalendarMonth(curYear, curMonth);
    if (viewMode === 'day') {
      box.innerHTML = `
        <div class="cal-header">
          <div class="cal-nav-group">
            <button type="button" class="cal-nav-btn" data-shift="-12">«</button>
            <button type="button" class="cal-nav-btn" data-shift="-1">‹</button>
          </div>
          <button type="button" class="cal-title-btn num-tabular" data-action="toggle-mode">
            <span>${cal.label}</span>
            <span style="font-size:11px;color:var(--primary)">▾</span>
          </button>
          <div class="cal-nav-group">
            <button type="button" class="cal-nav-btn" data-shift="1">›</button>
            <button type="button" class="cal-nav-btn" data-shift="12">»</button>
          </div>
        </div>
        <div class="cal-weekdays">
          <span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span>
        </div>
        <div class="cal-grid">
          ${cal.cells.map((c) => {
            const cls = [
              'cal-cell',
              c.inMonth ? '' : 'cal-cell-muted',
              c.dateStr === selectedDate ? 'cal-cell-selected' : '',
              c.dateStr === today && c.dateStr !== selectedDate ? 'cal-cell-today' : '',
            ].filter(Boolean).join(' ');
            return `<button type="button" class="${cls}" data-day="${c.dateStr}"><span class="cal-day-num num-tabular">${c.day}</span></button>`;
          }).join('')}
        </div>
        <div class="cal-footer">
          <button type="button" data-action="today" style="color:var(--primary);font-weight:700">回到今天</button>
          <button type="button" data-action="close" style="color:var(--text-sub)">取消</button>
        </div>
      `;
    } else {
      const years = buildQuickYears(curYear);
      box.innerHTML = `
        <div class="cal-header">
          <button type="button" class="cal-nav-btn" data-yshift="-1">‹</button>
          <button type="button" class="cal-title-btn num-tabular" data-action="toggle-mode">
            <span>${curYear}年</span>
            <span style="font-size:11px;color:var(--primary)">▴</span>
          </button>
          <button type="button" class="cal-nav-btn" data-yshift="1">›</button>
        </div>
        <div class="cal-quick-years">
          ${years.map((y) => `<button type="button" class="cal-year-pill num-tabular ${y === curYear ? 'cal-year-pill-active' : ''}" data-year="${y}">${y}</button>`).join('')}
        </div>
        <div class="cal-month-grid">
          ${MONTH_GRID.map((m) => {
            const isActive = m.month === curMonth;
            const isToday = `${curYear}-${m.key}` === todayMonthKey && !isActive;
            const cls = [
              'cal-month-cell num-tabular',
              isActive ? 'cal-month-cell-active' : '',
              isToday ? 'cal-month-cell-today' : '',
            ].filter(Boolean).join(' ');
            return `<button type="button" class="${cls}" data-month="${m.month}">${m.label}</button>`;
          }).join('')}
        </div>
        <div class="cal-footer">
          <button type="button" data-action="today" style="color:var(--primary);font-weight:700">回到今天</button>
          <button type="button" data-action="close" style="color:var(--text-sub)">取消</button>
        </div>
      `;
    }

    box.querySelectorAll('[data-shift]').forEach((btn) => {
      btn.onclick = () => {
        const next = parseYearMonth(shiftMonthKey(`${curYear}-${pad2(curMonth)}`, Number(btn.dataset.shift)));
        if (next) { curYear = next.year; curMonth = next.month; render(); }
      };
    });
    box.querySelectorAll('[data-yshift]').forEach((btn) => {
      btn.onclick = () => {
        curYear = Math.max(1970, Math.min(2100, curYear + Number(btn.dataset.yshift)));
        render();
      };
    });
    box.querySelectorAll('[data-year]').forEach((btn) => {
      btn.onclick = () => { curYear = Number(btn.dataset.year); render(); };
    });
    box.querySelectorAll('[data-month]').forEach((btn) => {
      btn.onclick = () => { curMonth = Number(btn.dataset.month); viewMode = 'day'; render(); };
    });
    box.querySelectorAll('[data-day]').forEach((btn) => {
      btn.onclick = () => pick(btn.dataset.day);
    });
    const toggleBtn = box.querySelector('[data-action="toggle-mode"]');
    if (toggleBtn) toggleBtn.onclick = () => { viewMode = viewMode === 'day' ? 'month' : 'day'; render(); };
    const todayBtn = box.querySelector('[data-action="today"]');
    if (todayBtn) todayBtn.onclick = () => pick(today);
    const closeBtn = box.querySelector('[data-action="close"]');
    if (closeBtn) closeBtn.onclick = close;
  }

  mask.addEventListener('click', close);
  render();
  document.body.appendChild(mask);
}
