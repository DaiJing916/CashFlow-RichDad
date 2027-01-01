import * as repo from './repository.js';
import { CATEGORY_PALETTE, ASSET_TYPES, HOLDING_TYPES } from './schema.js';
import {
  computeFreedomSummary,
  computeSourceMetrics,
  computeMonthlyTrend,
  computeBreakdown,
  computeYearlyReview,
  computeMilestones,
} from './analytics.js';
import {
  getAssetTypeMeta,
  formatShares,
  formatPerShare,
  parsePerShareYuan,
  parseShares,
  getSharesAsOfDate,
  findMatchingSourceForEvent,
  matchPendingDividends,
  matchZeroSharePendingDividends,
  matchChangedConfirmedDividends,
} from './dividend-engine.js';
import {
  yuanToCents,
  centsToYuanInput,
  formatCurrency,
  formatPercent,
  formatDays,
} from './money.js';
import {
  todayStr,
  addDays,
  lastDayOfPrevMonth,
  getMonthKey,
  getYear,
  formatShortDate,
  formatMonthLabel,
} from './date.js';
import { renderBarChart, renderDonutChart } from './charts.js';
import { openCalendarModal } from './calendar.js';

const APP_VERSION = 'v5';
const SHORT_TIER = { basic: '基础生存', comfort: '舒适生活', ideal: '理想自由' };
const HOLDING_LABELS = { buy: '买入/加仓', reinvest: '红利再投', sell: '卖出/减仓' };

const ui = {
  tab: 'dashboard', // 'dashboard' | 'sources' | 'stats' | 'settings'
  subView: null, // null | { name: 'source-detail', id, tab } | { name: 'records' } | { name: 'dividend-center', sourceId? }
  srcStatus: 'all',
  srcCat: 'all',
  recYear: 'all',
  recCat: 'all',
  recSource: 'all',
  statsBarIdx: 11,
  statsBdMode: 'category',
  statsBdScope: 'all',
  statsYear: new Date().getFullYear(),
  divManualSourceId: '',
  divManualRecordDate: todayStr(),
  divManualPayDate: todayStr(),
  divManualBasis: 'per1',
  divManualRate: '',
  divPendingEdits: {},
  divRecalcEdits: {},
  showZeroShareDivs: false,
  showDivHistory: false,
  isSyncing: false,
};

function getDividendActionCount(state, sourceId = null) {
  const pending = matchPendingDividends(state);
  const changed = matchChangedConfirmedDividends(state);
  if (!sourceId) return { pending: pending.length, changed: changed.length, total: pending.length + changed.length };
  const p = pending.filter((m) => m.source.id === sourceId).length;
  const c = changed.filter((m) => m.source.id === sourceId).length;
  return { pending: p, changed: c, total: p + c };
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const appEl = document.getElementById('app');
const modalRoot = document.getElementById('modal-root');
const toastEl = document.getElementById('toast');
const fileImporter = document.getElementById('file-importer');

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
}

function isStandaloneMode() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function pickJsonFile(onText) {
  fileImporter.value = '';
  fileImporter.onchange = () => {
    const file = fileImporter.files && fileImporter.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => onText(String(reader.result || ''));
    reader.onerror = () => showToast('读取文件失败');
    reader.readAsText(file, 'utf-8');
  };
  fileImporter.click();
}

function downloadJsonFile(filename, content) {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(text, successMsg) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast(successMsg);
  } catch {
    showToast('复制失败，请使用导出文件');
  }
}

function closeModal() {
  modalRoot.innerHTML = '';
}

function openModal(html, { sheet = false, onMount } = {}) {
  modalRoot.innerHTML = `
    <div class="modal-mask ${sheet ? 'modal-mask-sheet' : ''}" id="active-modal-mask">
      <div class="modal-box ${sheet ? 'modal-sheet' : ''}" id="active-modal-box">
        ${html}
      </div>
    </div>
  `;
  const mask = document.getElementById('active-modal-mask');
  const box = document.getElementById('active-modal-box');
  mask.addEventListener('click', (e) => { if (e.target === mask) closeModal(); });
  box.addEventListener('click', (e) => e.stopPropagation());
  if (typeof onMount === 'function') onMount(box);
}

function openAddCategoryModal(onCreated) {
  const state = repo.getState();
  let color = CATEGORY_PALETTE[state.categories.length % CATEGORY_PALETTE.length];
  openModal(`
    <div class="modal-header">
      <div class="modal-title">新增自定义分类</div>
      <button type="button" class="modal-close" data-close>×</button>
    </div>
    <form id="add-cat-form">
      <input class="form-input" name="name" maxlength="12" placeholder="分类名称（如：版权授权）" />
      <div class="palette-row">
        ${CATEGORY_PALETTE.map((c) => `<button type="button" class="palette-dot ${c === color ? 'palette-dot-active' : ''}" data-color="${c}" style="background:${c}"></button>`).join('')}
      </div>
      <div class="modal-actions">
        <button type="button" class="btn-secondary flex-1" data-close>取消</button>
        <button type="submit" class="btn-primary flex-1">添加</button>
      </div>
    </form>
  `, {
    onMount(box) {
      box.querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeModal));
      box.querySelectorAll('[data-color]').forEach((dot) => {
        dot.onclick = () => {
          color = dot.dataset.color;
          box.querySelectorAll('[data-color]').forEach((d) => d.classList.toggle('palette-dot-active', d.dataset.color === color));
        };
      });
      box.querySelector('#add-cat-form').onsubmit = (e) => {
        e.preventDefault();
        try {
          const cat = repo.addCategory({ name: e.target.name.value, color });
          closeModal();
          showToast('已添加分类');
          if (onCreated) onCreated(cat); else render();
        } catch (err) {
          showToast(err.message || '添加失败');
        }
      };
    },
  });
}

function openPasteModal({ title, tip, placeholder, confirmText, onSubmit }) {
  openModal(`
    <div class="modal-header">
      <div class="modal-title">${esc(title)}</div>
      <button type="button" class="modal-close" data-close>×</button>
    </div>
    <p class="form-hint" style="margin:0 0 10px">${esc(tip)}</p>
    <form id="paste-form">
      <textarea class="form-textarea" name="json" style="height:150px" placeholder="${esc(placeholder)}"></textarea>
      <div class="modal-actions">
        <button type="button" class="btn-secondary flex-1" data-close>取消</button>
        <button type="submit" class="btn-primary flex-1">${esc(confirmText)}</button>
      </div>
    </form>
  `, {
    onMount(box) {
      box.querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeModal));
      box.querySelector('#paste-form').onsubmit = (e) => {
        e.preventDefault();
        try {
          onSubmit(e.target.json.value);
          closeModal();
          render();
        } catch (err) {
          showToast(err.message || '导入失败');
        }
      };
    },
  });
}

function openSourceForm({ id = null, onSaved } = {}) {
  const state = repo.getState();
  const existing = id ? repo.getSourceById(id) : null;
  let categoryId = existing ? existing.categoryId : 'dividend';
  let assetType = existing ? existing.assetType || 'none' : 'none';
  let status = existing ? existing.status : 'active';
  let name = existing ? existing.name : '';
  let assetCode = existing ? existing.assetCode || '' : '';
  let principal = existing && existing.principalCents ? centsToYuanInput(existing.principalCents) : '';
  let initialShares = '';
  let initialBuyDate = todayStr();
  let note = existing ? existing.note || '' : '';

  const renderForm = () => {
    const cats = repo.listCategories();
    const hasHoldings = existing ? repo.listHoldings(existing.id).length > 0 : false;
    const typeUnit = getAssetTypeMeta(assetType).unit;
    openModal(`
      <div class="modal-header">
        <div class="modal-title">${existing ? '编辑收入来源' : '新增收入来源'}</div>
        <button type="button" class="modal-close" data-close>×</button>
      </div>
      <form id="source-form">
        <div class="form-group">
          <div class="form-label">来源名称 *</div>
          <input class="form-input" name="name" maxlength="40" placeholder="例如：沪深红利 ETF、车位出租" value="${esc(name)}" />
        </div>
        <div class="form-group">
          <div class="form-label">
            <span>所属分类</span>
            <button type="button" id="sf-add-cat" style="color:var(--primary);font-size:12px;font-weight:600">+ 自定义分类</button>
          </div>
          <div class="quick-chips">
            ${cats.map((c) => `<button type="button" class="quick-chip ${c.id === categoryId ? 'quick-chip-active' : ''}" data-cat="${c.id}"><span class="color-dot" style="background:${c.color};display:inline-block;margin-right:4px"></span>${esc(c.name)}</button>`).join('')}
          </div>
        </div>
        <div class="form-group">
          <div class="form-label">标的类型（选填，用于分红核算）</div>
          <div class="quick-chips">
            ${ASSET_TYPES.map((t) => `<button type="button" class="quick-chip ${t.id === assetType ? 'quick-chip-active' : ''}" data-atype="${t.id}">${t.name}</button>`).join('')}
          </div>
        </div>
        ${assetType !== 'none' ? `
          <div class="form-group">
            <div class="form-label"><span>证券/基金代码（选填）</span><span style="font-weight:400;color:var(--text-muted);font-size:11px">510880 / 110022 / 600036</span></div>
            <input class="form-input num-tabular" name="assetCode" maxlength="12" placeholder="绑定代码后可批量匹配分红公告" value="${esc(assetCode)}" />
            ${existing ? `<div class="form-hint">买入/加仓日期与份额请在「来源详情 → 持仓变动」中管理。</div>` : ''}
          </div>
          ${!existing ? `
            <div class="grid-2 form-group">
              <div>
                <div class="form-label">初始持有${typeUnit}数（选填）</div>
                <input class="form-input num-tabular" type="number" step="0.0001" inputmode="decimal" name="initialShares" placeholder="例如：1000" value="${esc(initialShares)}" />
              </div>
              <div>
                <div class="form-label">购买确认日期</div>
                <button type="button" class="picker-field num-tabular" id="sf-buy-date" style="height:42px;font-size:13.5px">
                  <span>${esc(initialBuyDate)}</span>
                  <span style="font-size:12px;color:var(--primary)">▾</span>
                </button>
              </div>
            </div>
            <div class="form-hint" style="margin:-8px 0 12px">分红按「权益登记日当天持有份额 × 每份派现」计算；后续加仓可在来源详情页继续记。</div>
          ` : ''}
        ` : ''}
        <div class="form-group">
          <div class="form-label"><span>投入本金（选填）</span><span style="font-weight:400;color:var(--text-muted);font-size:11px">${hasHoldings ? '已有持仓流水优先按流水汇总' : '人民币 ¥'}</span></div>
          <input class="form-input num-tabular" type="number" step="0.01" inputmode="decimal" name="principal" placeholder="不填则仅统计现金流" value="${esc(principal)}" />
        </div>
        <div class="form-group row-between">
          <div>
            <div style="font-size:13px;font-weight:600;color:var(--text-sub)">启用状态</div>
            <div class="form-hint" style="margin-top:1px">${status === 'active' ? '记账选择器中优先展示' : '已停用，保留历史统计'}</div>
          </div>
          <label class="switch-label">
            <input type="checkbox" id="sf-status" ${status === 'active' ? 'checked' : ''} />
            <span class="switch-slider"></span>
          </label>
        </div>
        <div class="form-group form-group-last">
          <div class="form-label">备注（选填）</div>
          <textarea class="form-textarea" name="note" maxlength="200" placeholder="分红周期、租户约定等...">${esc(note)}</textarea>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn-secondary flex-1" data-close>取消</button>
          <button type="submit" class="btn-primary flex-1">${existing ? '保存修改' : '添加来源'}</button>
        </div>
      </form>
    `, {
      sheet: true,
      onMount(box) {
        const form = box.querySelector('#source-form');
        const capture = () => {
          name = form.name.value;
          principal = form.principal.value;
          note = form.note.value;
          if (form.assetCode) assetCode = form.assetCode.value;
          if (form.initialShares) initialShares = form.initialShares.value;
          status = box.querySelector('#sf-status').checked ? 'active' : 'archived';
        };
        box.querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeModal));
        box.querySelectorAll('[data-cat]').forEach((b) => {
          b.onclick = () => { capture(); categoryId = b.dataset.cat; renderForm(); };
        });
        box.querySelectorAll('[data-atype]').forEach((b) => {
          b.onclick = () => { capture(); assetType = b.dataset.atype; renderForm(); };
        });
        const buyDateBtn = box.querySelector('#sf-buy-date');
        if (buyDateBtn) {
          buyDateBtn.onclick = () => {
            capture();
            openCalendarModal({ value: initialBuyDate, onSelect: (d) => { initialBuyDate = d; renderForm(); } });
          };
        }
        box.querySelector('#sf-add-cat').onclick = () => {
          capture();
          openAddCategoryModal((cat) => { categoryId = cat.id; renderForm(); });
        };
        form.onsubmit = (e) => {
          e.preventDefault();
          capture();
          if (!name.trim()) return showToast('请输入来源名称');
          let principalCents = null;
          if (principal.trim()) {
            principalCents = yuanToCents(principal, { allowZero: false });
            if (principalCents === null) return showToast('请输入有效本金金额');
          }
          let parsedInitialShares = 0;
          if (!existing && assetType !== 'none' && initialShares.trim()) {
            parsedInitialShares = parseShares(initialShares);
            if (!parsedInitialShares) return showToast('请输入大于 0 的初始份额/股数');
          }
          try {
            const saved = repo.saveSource({
              id: existing ? existing.id : undefined,
              name,
              categoryId,
              assetType,
              assetCode: assetType === 'none' ? '' : assetCode,
              principalCents,
              status,
              note,
            });
            if (!existing && parsedInitialShares > 0) {
              repo.saveHolding({
                sourceId: saved.id,
                type: 'buy',
                shares: parsedInitialShares,
                costCents: principalCents,
                date: initialBuyDate,
                note: '建仓/初始持仓',
              });
            }
            closeModal();
            showToast(existing ? '已保存' : parsedInitialShares > 0 ? '已添加来源并记录初始持仓' : '已添加来源');
            if (onSaved) onSaved(saved); else render();
          } catch (err) {
            showToast(err.message || '保存失败');
          }
        };
      },
    });
  };
  renderForm();
}

function openRecordForm({ id = null, sourceId = '' } = {}) {
  const existing = id ? repo.getRecordById(id) : null;
  const today = todayStr();
  const yesterday = addDays(today, -1);
  const prevEnd = lastDayOfPrevMonth(today);
  let amount = existing ? centsToYuanInput(existing.amountCents) : '';
  let pickedSourceId = existing ? existing.sourceId : sourceId;
  let date = existing ? existing.date : today;
  let note = existing ? existing.note || '' : '';

  const renderForm = () => {
    const sources = [...repo.listSources()].sort((a, b) => (a.status === b.status ? 0 : a.status === 'active' ? -1 : 1));
    if (!pickedSourceId && sources.length > 0) pickedSourceId = sources[0].id;
    openModal(`
      <div class="modal-header">
        <div class="modal-title">${existing ? '编辑到账记录' : '记一笔被动收入'}</div>
        <button type="button" class="modal-close" data-close>×</button>
      </div>
      <form id="record-form">
        <div class="amount-hero">
          <div class="amount-hero-label">到账金额（人民币）</div>
          <div class="amount-hero-row">
            <span class="amount-prefix">¥</span>
            <input class="amount-input num-tabular" type="number" step="0.01" inputmode="decimal" name="amount" placeholder="0.00" value="${esc(amount)}" />
          </div>
        </div>
        <div class="form-group">
          <div class="form-label">
            <span>收入来源 *</span>
            <button type="button" id="rf-new-src" style="color:var(--primary);font-size:12px;font-weight:600">+ 新建来源</button>
          </div>
          ${sources.length > 0 ? `
            <div class="quick-chips">
              ${sources.map((s) => `<button type="button" class="quick-chip ${s.id === pickedSourceId ? 'quick-chip-active' : ''}" data-src="${s.id}">${esc(s.name)}</button>`).join('')}
            </div>
          ` : `<div class="preview-box" style="margin-bottom:0">还没有收入来源，先点右上角「+ 新建来源」创建一个。</div>`}
        </div>
        <div class="form-group">
          <div class="form-label">到账日期</div>
          <button type="button" class="picker-field" id="rf-date-btn">
            <span class="num-tabular">📅 ${esc(date)}</span>
            <span style="font-size:12.5px;color:var(--primary)">选择 ›</span>
          </button>
          <div class="quick-chips">
            <button type="button" class="quick-chip ${date === today ? 'quick-chip-active' : ''}" data-qdate="${today}">今天</button>
            <button type="button" class="quick-chip ${date === yesterday ? 'quick-chip-active' : ''}" data-qdate="${yesterday}">昨天</button>
            <button type="button" class="quick-chip ${date === prevEnd ? 'quick-chip-active' : ''}" data-qdate="${prevEnd}">上月末</button>
          </div>
        </div>
        <div class="form-group form-group-last">
          <div class="form-label">备注（选填）</div>
          <textarea class="form-textarea" name="note" maxlength="200" placeholder="例如：Q4 分红、2 月份租金...">${esc(note)}</textarea>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn-secondary flex-1" data-close>取消</button>
          <button type="submit" class="btn-primary flex-1">${existing ? '保存修改' : '确认记一笔'}</button>
        </div>
        ${existing ? `<button type="button" class="btn-danger-soft" id="rf-delete" style="margin-top:10px">删除此条记录</button>` : ''}
      </form>
    `, {
      sheet: true,
      onMount(box) {
        const form = box.querySelector('#record-form');
        const capture = () => { amount = form.amount.value; note = form.note.value; };
        box.querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeModal));
        box.querySelectorAll('[data-src]').forEach((b) => {
          b.onclick = () => { capture(); pickedSourceId = b.dataset.src; renderForm(); };
        });
        box.querySelectorAll('[data-qdate]').forEach((b) => {
          b.onclick = () => { capture(); date = b.dataset.qdate; renderForm(); };
        });
        box.querySelector('#rf-date-btn').onclick = () => {
          capture();
          openCalendarModal({ value: date, onSelect: (d) => { date = d; renderForm(); } });
        };
        box.querySelector('#rf-new-src').onclick = () => {
          capture();
          openSourceForm({ onSaved: (s) => { pickedSourceId = s.id; renderForm(); } });
        };
        const delBtn = box.querySelector('#rf-delete');
        if (delBtn) {
          delBtn.onclick = () => {
            if (!window.confirm('确定删除这笔被动收入记录吗？')) return;
            repo.deleteRecord(existing.id);
            closeModal();
            showToast('已删除');
            render();
          };
        }
        form.onsubmit = (e) => {
          e.preventDefault();
          capture();
          const cents = yuanToCents(amount, { allowZero: false });
          if (!cents) return showToast('请输入大于 0 的金额');
          if (!pickedSourceId) return showToast('请先选择或创建收入来源');
          try {
            repo.saveRecord({ id: existing ? existing.id : undefined, sourceId: pickedSourceId, amountCents: cents, date, note });
            closeModal();
            showToast(existing ? '已保存' : '已记账');
            render();
          } catch (err) {
            showToast(err.message || '保存失败');
          }
        };
      },
    });
  };
  renderForm();
}

function openDividendRecalcModal(driftedList, sourceId) {
  if (!driftedList || !driftedList.length) return;
  const rows = driftedList.map((m) => {
    const diffSign = m.diffAmountCents > 0 ? '+' : '';
    const diffCls = m.diffAmountCents >= 0 ? 'recalc-diff-pos' : 'recalc-diff-neg';
    const prevSharesText = m.previousShares !== null ? `${formatShares(m.previousShares)} ${m.unitLabel}` : '原记录';
    return `
      <div class="recalc-card" style="margin-bottom:8px">
        <div class="row-between" style="gap:8px">
          <strong style="font-size:13.5px">${esc(m.source.name)} · ${m.event.recordDate}</strong>
          <span style="font-size:11px;color:#9A721E;font-weight:600">${esc(m.event.displayScheme)}</span>
        </div>
        <div class="pi-calc num-tabular" style="margin-bottom:0">
          ${prevSharesText}（¥${(m.previousAmountCents / 100).toFixed(2)}）→ <strong>${formatShares(m.eligibleShares)} ${m.unitLabel}</strong>（¥${(m.estimatedAmountCents / 100).toFixed(2)}）
          ${m.eligibleShares > 0 ? `<span class="${diffCls}" style="margin-left:4px">${diffSign}¥${(m.diffAmountCents / 100).toFixed(2)}</span>` : `<span class="recalc-diff-neg" style="margin-left:4px">登记日无持仓</span>`}
        </div>
      </div>
    `;
  }).join('');

  openModal(`
    <div class="modal-header">
      <div class="modal-title">检测到已确认分红受影响</div>
      <button type="button" class="modal-close" data-close>×</button>
    </div>
    <div class="form-hint" style="margin:0 0 12px">你刚修改的持仓记录早于以下分红的权益登记日，建议同步更新对应到账金额。</div>
    <div style="margin-bottom:14px">${rows}</div>
    <button type="button" class="btn-primary" id="recalc-modal-apply" style="margin-bottom:8px">一键按最新份额更新</button>
    <div class="grid-2">
      <button type="button" class="btn-secondary btn-sm" id="recalc-modal-open">去分红中心核对</button>
      <button type="button" class="btn-outline btn-sm" data-close>稍后处理</button>
    </div>
  `, {
    onMount(box) {
      box.querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeModal));
      box.querySelector('#recalc-modal-apply').onclick = () => {
        let updated = 0;
        let reopened = 0;
        for (const item of driftedList) {
          if (item.eligibleShares > 0) {
            repo.recalculateConfirmedDividend(item.event.id);
            updated += 1;
          } else {
            repo.reopenDividendEvent(item.event.id);
            reopened += 1;
          }
        }
        ui.divRecalcEdits = {};
        ui.divPendingEdits = {};
        closeModal();
        const parts = [];
        if (updated > 0) parts.push(`更新 ${updated} 笔`);
        if (reopened > 0) parts.push(`撤销 ${reopened} 笔无持仓分红`);
        showToast(`已重算分红：${parts.join('，')}`);
        render();
      };
      box.querySelector('#recalc-modal-open').onclick = () => {
        closeModal();
        ui.subView = { name: 'dividend-center', sourceId };
        render();
        window.scrollTo(0, 0);
      };
    },
  });
}

function openHoldingForm({ id = null, sourceId = '' } = {}) {
  const existing = id ? repo.getHoldingById(id) : null;
  const today = todayStr();
  const yesterday = addDays(today, -1);
  let type = existing ? existing.type : 'buy';
  let pickedSourceId = existing ? existing.sourceId : sourceId;
  let shares = existing ? String(existing.shares) : '';
  let cost = existing && existing.costCents !== null ? centsToYuanInput(existing.costCents) : '';
  let date = existing ? existing.date : today;
  let note = existing ? existing.note || '' : '';

  const renderForm = () => {
    const sources = repo.listSources();
    if (!pickedSourceId && sources.length > 0) {
      pickedSourceId = (sources.find((s) => s.assetType !== 'none') || sources[0]).id;
    }
    const activeSrc = sources.find((s) => s.id === pickedSourceId);
    const unit = getAssetTypeMeta(activeSrc ? activeSrc.assetType : 'none').unit;
    const pShares = parseShares(shares);
    const pCost = yuanToCents(cost, { allowZero: false });
    const unitPrice = pShares && pCost ? `折合单价约 ¥${Math.round((pCost / 100 / pShares) * 1000) / 1000} / ${unit}` : '';

    openModal(`
      <div class="modal-header">
        <div class="modal-title">${existing ? '编辑持仓变动' : '记持仓变动'}</div>
        <button type="button" class="modal-close" data-close>×</button>
      </div>
      <form id="holding-form">
        <div class="form-group">
          <div class="form-label">变动类型</div>
          <div class="quick-chips" style="margin-top:0">
            ${HOLDING_TYPES.map((t) => `<button type="button" class="quick-chip flex-1 ${t.id === type ? 'quick-chip-active' : ''}" data-htype="${t.id}" style="text-align:center">${t.name}</button>`).join('')}
          </div>
        </div>
        <div class="grid-2 form-group">
          <div>
            <div class="form-label">份额/股数 (${unit}) *</div>
            <input class="form-input num-tabular" type="number" step="0.0001" inputmode="decimal" name="shares" placeholder="1000" value="${esc(shares)}" />
          </div>
          <div>
            <div class="form-label">${type === 'sell' ? '回收金额(选填)' : '成交金额(选填)'}</div>
            <input class="form-input num-tabular" type="number" step="0.01" inputmode="decimal" name="cost" placeholder="¥" value="${esc(cost)}" />
          </div>
        </div>
        ${unitPrice ? `<div class="form-hint" style="margin:-8px 0 12px">${unitPrice}</div>` : ''}
        <div class="form-group">
          <div class="form-label">确认日期（此日期 ≤ 权益登记日即计入分红）</div>
          <button type="button" class="picker-field" id="hf-date-btn">
            <span class="num-tabular">📅 ${esc(date)}</span>
            <span style="font-size:12.5px;color:var(--primary)">选择 ›</span>
          </button>
          <div class="quick-chips">
            <button type="button" class="quick-chip ${date === today ? 'quick-chip-active' : ''}" data-qdate="${today}">今天</button>
            <button type="button" class="quick-chip ${date === yesterday ? 'quick-chip-active' : ''}" data-qdate="${yesterday}">昨天</button>
          </div>
        </div>
        <div class="form-group form-group-last">
          <div class="form-label">备注（选填）</div>
          <textarea class="form-textarea" name="note" maxlength="200" placeholder="例如：定投扣款、回调加仓...">${esc(note)}</textarea>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn-secondary flex-1" data-close>取消</button>
          <button type="submit" class="btn-primary flex-1">${existing ? '保存修改' : '保存持仓'}</button>
        </div>
        ${existing ? `<button type="button" class="btn-danger-soft" id="hf-delete" style="margin-top:10px">删除此条持仓</button>` : ''}
      </form>
    `, {
      sheet: true,
      onMount(box) {
        const form = box.querySelector('#holding-form');
        const capture = () => { shares = form.shares.value; cost = form.cost.value; note = form.note.value; };
        box.querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeModal));
        box.querySelectorAll('[data-htype]').forEach((b) => {
          b.onclick = () => { capture(); type = b.dataset.htype; renderForm(); };
        });
        box.querySelectorAll('[data-qdate]').forEach((b) => {
          b.onclick = () => { capture(); date = b.dataset.qdate; renderForm(); };
        });
        box.querySelector('#hf-date-btn').onclick = () => {
          capture();
          openCalendarModal({ value: date, onSelect: (d) => { date = d; renderForm(); } });
        };
        const afterHoldingMutation = (fallbackToast) => {
          ui.divPendingEdits = {};
          ui.divRecalcEdits = {};
          const nextState = repo.getState();
          const drifted = matchChangedConfirmedDividends(nextState).filter((m) => m.source.id === pickedSourceId);
          const nextPending = matchPendingDividends(nextState).filter((m) => m.source.id === pickedSourceId).length;
          closeModal();
          render();
          if (drifted.length > 0) {
            openDividendRecalcModal(drifted, pickedSourceId);
          } else if (nextPending > prevPendingCount) {
            showToast(`已保存持仓，新匹配到 ${nextPending - prevPendingCount} 笔待确认分红`);
          } else {
            showToast(fallbackToast);
          }
        };
        const prevPendingCount = pickedSourceId
          ? matchPendingDividends(repo.getState()).filter((m) => m.source.id === pickedSourceId).length
          : 0;
        const delBtn = box.querySelector('#hf-delete');
        if (delBtn) {
          delBtn.onclick = () => {
            if (!window.confirm('确定删除此条持仓记录吗？会重新计算份额与历史分红。')) return;
            repo.deleteHolding(existing.id);
            afterHoldingMutation('已删除');
          };
        }
        form.onsubmit = (e) => {
          e.preventDefault();
          capture();
          const parsedShares = parseShares(shares);
          if (!parsedShares) return showToast('请输入大于 0 的份额/股数');
          let costCents = null;
          if (cost.trim()) {
            costCents = yuanToCents(cost, { allowZero: true });
            if (costCents === null) return showToast('成交金额格式不正确');
          }
          try {
            repo.saveHolding({ id: existing ? existing.id : undefined, sourceId: pickedSourceId, type, shares: parsedShares, costCents, date, note });
            afterHoldingMutation(existing ? '已保存' : '已记录持仓');
          } catch (err) {
            showToast(err.message || '保存失败');
          }
        };
      },
    });
  };
  renderForm();
}

// --- Tab Icons (Inline SVG) ---
const TAB_SVGS = {
  dashboard: '<svg class="tab-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M9.5 20v-6h5v6"/></svg>',
  sources: '<svg class="tab-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="7" rx="2"/><path d="M3 15h18M3 19.5h18"/></svg>',
  stats: '<svg class="tab-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16"/><rect x="5" y="12" width="3.5" height="6" rx="1"/><rect x="10.25" y="8" width="3.5" height="10" rx="1"/><rect x="15.5" y="4" width="3.5" height="14" rx="1"/></svg>',
  settings: '<svg class="tab-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>',
};

function renderTabbar() {
  const tabs = [
    { id: 'dashboard', label: '首页' },
    { id: 'sources', label: '来源' },
    { id: 'stats', label: '统计' },
    { id: 'settings', label: '我的' },
  ];
  return `
    <nav class="tabbar">
      ${tabs.map((t) => `<button type="button" class="tab-item ${ui.tab === t.id ? 'tab-item-active' : ''}" data-navtab="${t.id}">${TAB_SVGS[t.id]}<span>${t.label}</span></button>`).join('')}
    </nav>
  `;
}

function isDemoState(state) {
  return (
    state.sources.some((s) => String(s.id || '').startsWith('demo_src_')) ||
    state.records.some((r) => String(r.id || '').startsWith('demo_rec_'))
  );
}

// --- Views ---
function renderDashboard(state) {
  const { sources, records, categories, goals, settings } = state;
  const masked = Boolean(settings.privacyMode);
  const summary = computeFreedomSummary({ records, goals, activeGoalTierId: settings.activeGoalTierId, progressMode: settings.progressMode });
  const divActions = getDividendActionCount(state);
  const pendingCount = divActions.total;
  const srcMap = new Map(sources.map((s) => [s.id, s]));
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const recent = repo.listRecords({ limit: 5 });
  const isEmpty = sources.length === 0 && records.length === 0;
  const isDemo = isDemoState(state);
  const trailingLabel = summary.elapsedMonths > 0 && summary.elapsedMonths < 12 ? `近${summary.elapsedMonths}月均` : '近12月均';
  const showInstallTip = !isStandaloneMode() && !settings.hideInstallTip;

  return `
    <div class="page-content">
      <div class="page-header">
        <div>
          <div class="brand-title">睡后自由</div>
          <div class="page-sub">让资产为你工作 · ${formatMonthLabel(summary.refMonth)}</div>
        </div>
        <button type="button" class="privacy-btn" id="dash-privacy">${masked ? '🙈 已隐藏' : '👁 隐私'}</button>
      </div>

      ${isDemo ? `
        <div class="install-tip" style="background:#FBF4E4;border-color:#E3C987;color:#7D5B14">
          <span>🧪 当前正在预览示例数据</span>
          <button type="button" class="pill pill-danger" id="dash-clear-demo" style="padding:4px 10px;font-size:11.5px">一键清空</button>
        </div>
      ` : ''}

      ${showInstallTip ? `
        <div class="install-tip">
          <span>📲 点击浏览器「分享 → 添加到主屏幕」，变身独立桌面 App</span>
          <button type="button" class="install-close" id="close-install-tip">×</button>
        </div>
      ` : ''}

      ${isEmpty ? `
        <div class="card onboarding-card">
          <div class="onboarding-badge">富爸爸自由启航</div>
          <div class="onboarding-title">开始记录你的第一笔被动收入</div>
          <div class="onboarding-desc">纯本地存储，零费用、零账号、永不过期。先添加股息、利息、房租等来源，实时追踪脱离“老鼠赛跑”进度。</div>
          <div class="stack-sm">
            <button type="button" class="btn-primary" id="onboard-add-src">添加第一个收入来源</button>
            <button type="button" class="btn-secondary" id="onboard-demo">加载 18 个月示例数据预览</button>
          </div>
        </div>
      ` : ''}

      <div class="hero-card">
        <div class="hero-glow"></div>
        <div class="tier-tabs">
          ${summary.tierSummaries.map((g) => `<button type="button" class="tier-tab ${g.id === summary.activeGoal.id ? 'tier-tab-active' : ''}" data-tier="${g.id}">${SHORT_TIER[g.id] || esc(g.name)}${g.reached ? '<span class="tier-check">✓</span>' : ''}</button>`).join('')}
        </div>
        <div class="row-between hero-meta-row">
          <div class="stage-chip"><span class="stage-dot"></span><span>${summary.stageTitle}</span></div>
          <button type="button" class="mode-switch" id="dash-mode">
            <span class="${summary.progressMode === 'trailing12' ? 'mode-active' : ''}">${trailingLabel}</span>
            <span class="mode-sep">/</span>
            <span class="${summary.progressMode === 'currentMonth' ? 'mode-active' : ''}">本月</span>
          </button>
        </div>
        <div class="hero-amount-label">${summary.activeModeLabel}被动收入</div>
        <div class="hero-amount-row">
          <span class="hero-amount num-tabular">${formatCurrency(summary.activeMonthlyCents, { masked, showDecimals: true })}</span>
          <span class="hero-goal-inline num-tabular">/ ${formatCurrency(summary.goalCents, { masked, showDecimals: false })}</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${summary.coverageBarPct}%"></div></div>
        <div class="row-between hero-progress-meta num-tabular">
          <span class="hero-pct">已达成 ${formatPercent(summary.coverageRatio, { decimals: 1, masked })}</span>
          <span class="hero-days">已覆盖 ${formatDays(summary.coveredDays, { masked })}生活费</span>
        </div>
        <div class="hero-footer">
          ${summary.reached
            ? `🎉 恭喜！已跨过「${esc(summary.activeGoal.name)}」，盈余 ${formatCurrency(summary.surplusCents, { masked, showDecimals: false })}/月`
            : `距离「${esc(summary.activeGoal.name)}」还差 ${formatCurrency(summary.remainingCents, { masked, showDecimals: false })}/月`}
        </div>
      </div>

      <div class="kpi-strip">
        <div class="kpi-item"><div class="kpi-label">本月到账</div><div class="kpi-value num-tabular">${formatCurrency(summary.currentMonthCents, { masked, compact: true, showDecimals: false })}</div></div>
        <div class="kpi-divider"></div>
        <div class="kpi-item"><div class="kpi-label">今年累计</div><div class="kpi-value num-tabular">${formatCurrency(summary.currentYearCents, { masked, compact: true, showDecimals: false })}</div></div>
        <div class="kpi-divider"></div>
        <div class="kpi-item"><div class="kpi-label">历史总计</div><div class="kpi-value num-tabular">${formatCurrency(summary.totalAllTimeCents, { masked, compact: true, showDecimals: false })}</div></div>
      </div>

      ${pendingCount > 0 ? `
        <button type="button" class="pending-banner" id="dash-pending-banner">
          <div class="row-center flex-1">
            <span class="pb-icon">✨</span>
            <div class="flex-1">
              <div class="pb-title">${divActions.changed > 0 && divActions.pending > 0 ? `有 ${divActions.changed} 笔分红需重算 · ${divActions.pending} 笔待确认` : divActions.changed > 0 ? `持仓变动：${divActions.changed} 笔已确认分红待重算` : `发现 ${divActions.pending} 笔分红待确认入账`}</div>
              <div class="pb-sub">${divActions.changed > 0 ? '检测到补录或修改了历史持仓，点击核对金额' : '已按登记日持仓份额自动核算，点击确认'}</div>
            </div>
          </div>
          <span class="pb-link">${divActions.changed > 0 ? '去核对 ›' : '去确认 ›'}</span>
        </button>
      ` : ''}

      ${!isEmpty ? `
        <div class="quick-grid">
          <button type="button" class="quick-card" id="dash-go-sources">
            <span class="quick-icon">🪴</span>
            <div><div class="quick-title">资产来源</div><div class="quick-sub">${sources.filter((s) => s.status !== 'archived').length} 个启用中</div></div>
          </button>
          <button type="button" class="quick-card" id="dash-go-div">
            <span class="quick-icon">🧾</span>
            <div><div class="quick-title">分红核算</div><div class="quick-sub">${pendingCount > 0 ? `${pendingCount} 笔待确认` : '同步 / 算钱'}</div></div>
          </button>
        </div>
      ` : ''}

      <div class="card">
        <div class="section-header">
          <div>
            <div class="section-title">最近到账记录</div>
            ${records.length > 0 ? `<div class="section-subtitle">共 ${records.length} 笔被动收入</div>` : ''}
          </div>
          ${records.length > 0 ? `<button type="button" class="section-link" id="dash-all-records">查看全部 ›</button>` : ''}
        </div>
        ${recent.length > 0 ? recent.map((r) => {
          const src = srcMap.get(r.sourceId);
          const cat = src ? catMap.get(src.categoryId) : null;
          const color = cat ? cat.color : '#1B4D3E';
          return `
            <button type="button" class="record-row" data-edit-rec="${r.id}">
              <div class="row-center flex-1">
                <div class="rec-dot-wrap" style="background:${color}1A"><span class="color-dot" style="background:${color}"></span></div>
                <div class="flex-1">
                  <div class="record-title ellipsis">${esc(src ? src.name : '未知来源')}</div>
                  <div class="record-meta ellipsis">${formatShortDate(r.date)} · ${esc(cat ? cat.name : '被动收入')}${r.note ? ' · ' + esc(r.note) : ''}</div>
                </div>
              </div>
              <span class="record-amount num-tabular">+${formatCurrency(r.amountCents, { masked, showDecimals: true })}</span>
            </button>
          `;
        }).join('') : `<div class="mini-empty">还没有到账记录，点击右下角「记一笔」开始积累现金流。</div>`}
      </div>

      <button type="button" class="fab-btn" id="dash-fab"><span style="font-size:20px;line-height:1">+</span><span>记一笔</span></button>
    </div>
  `;
}

function renderSources(state) {
  const { sources, records, holdings, categories, settings } = state;
  const masked = Boolean(settings.privacyMode);
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const { items, summary } = computeSourceMetrics(sources, records, undefined, holdings);
  const pendingCount = getDividendActionCount(state).total;

  const display = items
    .filter((i) => (ui.srcStatus === 'all' || i.status === ui.srcStatus) && (ui.srcCat === 'all' || i.categoryId === ui.srcCat))
    .sort((a, b) => (a.status === b.status ? b.totalCents - a.totalCents : a.status === 'active' ? -1 : 1));

  return `
    <div class="page-content">
      <div class="page-header">
        <div>
          <div class="page-title">被动收入来源</div>
          <div class="page-sub">管理你的“生钱资产”组合</div>
        </div>
        <div class="header-actions">
          <button type="button" class="div-entry-btn" id="src-open-div">
            <span>分红核算</span>
            ${pendingCount > 0 ? `<span class="div-badge-dot">${pendingCount}</span>` : ''}
          </button>
          <button type="button" class="privacy-btn" id="src-privacy">${masked ? '🙈' : '👁'}</button>
        </div>
      </div>

      <div class="summary-hero">
        <div class="summary-grid num-tabular">
          <div><div class="summary-label">启用中来源</div><div class="summary-val">${summary.activeCount} 个</div></div>
          <div><div class="summary-label">累计产出</div><div class="summary-val">${formatCurrency(summary.totalEarnedCents, { masked, compact: true, showDecimals: false })}</div></div>
          <div><div class="summary-label">近12月产出</div><div class="summary-val">${formatCurrency(summary.totalTrailing12Cents, { masked, compact: true, showDecimals: false })}</div></div>
        </div>
        ${summary.totalPrincipalCents > 0 ? `
          <div class="row-between summary-bar-bottom num-tabular">
            <span style="opacity:.82">已记录投入本金 ${formatCurrency(summary.totalPrincipalCents, { masked, compact: true, showDecimals: false })}</span>
            <span style="color:#F2D794;font-weight:700">综合年化 ${formatPercent(summary.weightedYield || 0, { decimals: 2, masked })}</span>
          </div>
        ` : ''}
      </div>

      <div class="chip-scroll">
        <button type="button" class="filter-chip ${ui.srcStatus === 'all' ? 'filter-chip-active' : ''}" data-sstatus="all">全部 (${sources.length})</button>
        <button type="button" class="filter-chip ${ui.srcStatus === 'active' ? 'filter-chip-active' : ''}" data-sstatus="active">启用中 (${summary.activeCount})</button>
        <button type="button" class="filter-chip ${ui.srcStatus === 'archived' ? 'filter-chip-active' : ''}" data-sstatus="archived">已停用 (${summary.archivedCount})</button>
      </div>

      ${sources.length > 0 ? `
        <div class="chip-scroll">
          <button type="button" class="filter-chip cat-chip-filter ${ui.srcCat === 'all' ? 'filter-chip-active' : ''}" data-scat="all">全部分类</button>
          ${categories.map((c) => `<button type="button" class="filter-chip cat-chip-filter ${ui.srcCat === c.id ? 'filter-chip-active' : ''}" data-scat="${c.id}"><span class="color-dot" style="background:${c.color}"></span><span>${esc(c.name)}</span></button>`).join('')}
        </div>
      ` : ''}

      ${display.length > 0 ? display.map((item) => {
        const cat = catMap.get(item.categoryId);
        const typeMeta = getAssetTypeMeta(item.assetType);
        const hText = item.hasHoldings ? (masked ? '持仓 ***' : `持仓 ${formatShares(item.currentShares)} ${typeMeta.unit}`) : '';
        const subtitle = [hText, item.note].filter(Boolean).join(' · ');
        return `
          <button type="button" class="card source-card ${item.status === 'archived' ? 'source-card-archived' : ''}" data-open-src="${item.id}">
            <div class="row-between">
              <div class="row-center" style="gap:6px;flex-wrap:wrap">
                <span class="cat-badge" style="background:${(cat ? cat.color : '#6E5C8A')}1A;color:${cat ? cat.color : '#6E5C8A'}">
                  <span class="color-dot" style="background:${cat ? cat.color : '#6E5C8A'}"></span>${esc(cat ? cat.name : '其他')}
                </span>
                ${item.assetCode ? `<span class="pill pill-gold num-tabular">${typeMeta.shortName} ${esc(item.assetCode)}</span>` : ''}
                ${item.status === 'archived' ? `<span class="pill pill-muted">已停用</span>` : ''}
              </div>
              <span style="color:#B2B9B4;font-size:18px">›</span>
            </div>
            <div class="source-name">${esc(item.name)}</div>
            ${subtitle ? `<div class="source-note ellipsis">${esc(subtitle)}</div>` : ''}
            <div class="source-metrics num-tabular">
              <div><div class="metric-label">累计产出</div><div class="metric-val metric-val-primary">${formatCurrency(item.totalCents, { masked, compact: true, showDecimals: false })}</div></div>
              <div><div class="metric-label">近12个月</div><div class="metric-val">${formatCurrency(item.trailing12Cents, { masked, compact: true, showDecimals: false })}</div></div>
              <div><div class="metric-label">记录笔数</div><div class="metric-val">${item.recordCount} 笔</div></div>
            </div>
            ${item.hasPrincipal ? `
              <div class="roi-panel num-tabular">
                <div class="row-between roi-top">
                  <span style="color:#6B5C3E">本金 ${formatCurrency(item.principalCents, { masked, compact: true, showDecimals: false })}</span>
                  <span class="roi-yield">年化 ${formatPercent(item.annualizedYield || 0, { decimals: 2, masked })}</span>
                </div>
                <div class="payback-track"><div class="payback-fill" style="width:${item.paybackBarPct}%"></div></div>
                <div class="payback-label">累计回本 ${formatPercent(item.paybackRatio || 0, { decimals: 1, masked })}</div>
              </div>
            ` : ''}
          </button>
        `;
      }).join('') : `
        <div class="card empty-state">
          <div class="empty-icon">🪴</div>
          <div class="empty-title">${sources.length === 0 ? '还没有被动收入来源' : '当前筛选下无来源'}</div>
          <div class="empty-desc">${sources.length === 0 ? '把你的红利 ETF、定期存款、出租房或版税项目添加到这里。' : '试试切换上方的状态或分类筛选。'}</div>
          ${sources.length === 0 ? `<button type="button" class="btn-primary" id="src-empty-add">+ 新增收入来源</button>` : ''}
        </div>
      `}

      <button type="button" class="fab-btn" id="src-fab"><span style="font-size:20px;line-height:1">+</span><span>新增来源</span></button>
    </div>
  `;
}

function renderSourceDetail(state) {
  const masked = Boolean(state.settings.privacyMode);
  const { items } = computeSourceMetrics(state.sources, state.records, undefined, state.holdings);
  const found = items.find((i) => i.id === ui.subView.id);
  if (!found) {
    ui.subView = null;
    return renderSources(state);
  }
  const cat = state.categories.find((c) => c.id === found.categoryId);
  const typeMeta = getAssetTypeMeta(found.assetType);
  const recs = repo.listRecords({ sourceId: found.id });
  const hlds = repo.listHoldings(found.id);
  const showHoldings = found.assetType !== 'none' || found.hasHoldings;
  const activeTab = showHoldings ? ui.subView.tab || 'records' : 'records';
  const divActions = getDividendActionCount(state, found.id);
  const pendingCount = divActions.total;

  return `
    <div class="sub-topbar">
      <button type="button" class="sub-back-btn" id="sub-back">‹ 返回</button>
      <div class="sub-title">来源详情</div>
      <div class="sub-right-spacer"></div>
    </div>
    <div class="page-content-sub">
      <div class="hero-card">
        <div class="row-between">
          <div class="row-center" style="gap:6px;flex-wrap:wrap">
            <span class="pill" style="background:rgba(255,255,255,.16);color:#fff"><span class="color-dot" style="background:${cat ? cat.color : '#fff'};margin-right:5px;border:1px solid rgba(255,255,255,.6)"></span>${esc(cat ? cat.name : '其他')}</span>
            ${found.assetType !== 'none' ? `<span class="pill" style="background:rgba(200,155,60,.25);color:#F2D794">${typeMeta.shortName}${found.assetCode ? ' · ' + esc(found.assetCode) : ''}</span>` : ''}
          </div>
          <span class="pill" style="background:rgba(223,184,99,.22);color:#F2D794">${found.status === 'active' ? '启用中' : '已停用'}</span>
        </div>
        <div style="font-size:21px;font-weight:700;margin-top:12px">${esc(found.name)}</div>
        ${found.note ? `<div style="font-size:12.5px;opacity:.8;margin-top:4px">${esc(found.note)}</div>` : ''}
        <div class="summary-grid num-tabular" style="background:rgba(255,255,255,.1);border-radius:12px;padding:11px 6px;margin-top:14px">
          <div><div class="summary-label">累计产出</div><div class="summary-val">${formatCurrency(found.totalCents, { masked, showDecimals: false })}</div></div>
          <div><div class="summary-label">近12个月</div><div class="summary-val">${formatCurrency(found.trailing12Cents, { masked, showDecimals: false })}</div></div>
          <div><div class="summary-label">到账次数</div><div class="summary-val">${found.recordCount} 笔</div></div>
        </div>
        ${showHoldings ? `
          <div class="row-between num-tabular" style="margin-top:10px;padding:8px 11px;border-radius:10px;background:rgba(0,0,0,.16);font-size:12.5px">
            <span><span style="opacity:.75">当前持仓</span> <strong>${masked ? '***' : formatShares(found.currentShares)} ${typeMeta.unit}</strong></span>
            ${!masked && found.avgUnitCostYuan ? `<span style="color:#F2D794">均价 ¥${found.avgUnitCostYuan}</span>` : ''}
          </div>
        ` : ''}
        ${found.hasPrincipal ? `
          <div style="margin-top:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,.15)">
            <div class="row-between num-tabular" style="font-size:12px;margin-bottom:6px">
              <span style="opacity:.86">本金 ${formatCurrency(found.principalCents, { masked, showDecimals: false })}${found.principalFromHoldings ? '（流水汇总）' : ''}</span>
              <span style="color:#F2D794;font-weight:700">年化 ${formatPercent(found.annualizedYield || 0, { decimals: 2, masked })}</span>
            </div>
            <div class="progress-track" style="height:6px;margin-bottom:4px"><div class="progress-fill" style="width:${found.paybackBarPct}%"></div></div>
            <div class="num-tabular" style="font-size:11px;opacity:.76;text-align:right">累计回本 ${formatPercent(found.paybackRatio || 0, { decimals: 1, masked })}</div>
          </div>
        ` : ''}
      </div>

      ${divActions.changed > 0 ? `
        <button type="button" class="pending-banner" id="sd-recalc-banner">
          <div class="row-center flex-1"><span class="pb-icon">✨</span><div><div class="pb-title">持仓变动：${divActions.changed} 笔已确认分红需重算</div><div class="pb-sub">检测到历史持仓改动，点击核对并更新到账金额</div></div></div>
          <span class="pb-link">去核对 ›</span>
        </button>
      ` : pendingCount > 0 ? `
        <button type="button" class="pending-banner" id="sd-open-div">
          <div class="row-center flex-1"><span class="pb-icon">✨</span><div><div class="pb-title">有 ${pendingCount} 笔分红公告待确认</div><div class="pb-sub">已按登记日持仓份额自动估算</div></div></div>
          <span class="pb-link">去核算 ›</span>
        </button>
      ` : ''}

      <div class="stack-sm" style="margin-bottom:12px">
        <button type="button" class="btn-primary" id="sd-quick-rec">+ 为该来源记一笔</button>
        ${showHoldings ? `
          <div class="grid-2">
            <button type="button" class="btn-gold" id="sd-add-hld">+ 记加仓/减仓</button>
            <button type="button" class="btn-secondary" id="sd-go-div">分红自动核算</button>
          </div>
        ` : ''}
        <div class="grid-2">
          <button type="button" class="btn-secondary" id="sd-edit">编辑来源</button>
          <button type="button" class="btn-outline" id="sd-toggle">${found.status === 'active' ? '停用来源' : '重新启用'}</button>
        </div>
      </div>

      <div class="card">
        ${showHoldings ? `
          <div class="detail-tabs">
            <button type="button" class="detail-tab ${activeTab === 'records' ? 'detail-tab-active' : ''}" data-sdtab="records">到账流水 (${recs.length})</button>
            <button type="button" class="detail-tab ${activeTab === 'holdings' ? 'detail-tab-active' : ''}" data-sdtab="holdings">持仓变动 (${hlds.length})</button>
          </div>
        ` : `<div class="section-header"><div class="section-title">专属到账流水</div><div class="section-subtitle">${recs.length} 笔</div></div>`}

        ${activeTab === 'records' ? (
          recs.length > 0 ? recs.map((r) => `
            <button type="button" class="record-row" data-edit-rec="${r.id}">
              <div class="flex-1"><div class="record-title num-tabular">${r.date}</div>${r.note ? `<div class="record-meta ellipsis">${esc(r.note)}</div>` : ''}</div>
              <span class="record-amount num-tabular">+${formatCurrency(r.amountCents, { masked, showDecimals: true })}</span>
            </button>
          `).join('') : `<div class="mini-empty">还没有到账记录，点击上方按钮添加。</div>`
        ) : (
          hlds.length > 0 ? hlds.map((h) => `
            <button type="button" class="record-row" data-edit-hld="${h.id}">
              <div class="flex-1">
                <div class="row-center"><span class="holding-type-pill ${h.type === 'sell' ? 'h-sell' : h.type === 'reinvest' ? 'h-reinvest' : 'h-buy'}">${HOLDING_LABELS[h.type]}</span><span class="record-title num-tabular">${h.date}</span></div>
                <div class="record-meta ellipsis">${h.costCents > 0 ? '成交 ' + formatCurrency(h.costCents, { masked, showDecimals: false }) : '未填成交金额'}${h.note ? ' · ' + esc(h.note) : ''}</div>
              </div>
              <span class="num-tabular ${h.type === 'sell' ? 'shares-neg' : 'shares-pos'}">${masked ? '***' : (h.type === 'sell' ? '-' : '+') + formatShares(h.shares) + ' ' + typeMeta.unit}</span>
            </button>
          `).join('') : `<div class="mini-empty">还没有持仓变动记录，记下买入/定投份额后即可自动算分红与本金。</div>`
        )}
      </div>

      <button type="button" class="btn-danger-soft" id="sd-delete">删除此收入来源</button>
    </div>
  `;
}

function renderRecordsView(state) {
  const { sources, records, categories, settings } = state;
  const masked = Boolean(settings.privacyMode);
  const years = Array.from(new Set(records.map((r) => getYear(r.date)).filter(Boolean))).sort((a, b) => b - a);
  const filtered = repo.listRecords({ year: ui.recYear, categoryId: ui.recCat, sourceId: ui.recSource });
  const srcMap = new Map(sources.map((s) => [s.id, s]));
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const groupMap = new Map();
  let totalCents = 0;
  filtered.forEach((r) => {
    totalCents += r.amountCents;
    const mk = getMonthKey(r.date);
    if (!groupMap.has(mk)) groupMap.set(mk, { mk, label: formatMonthLabel(mk), subtotal: 0, items: [] });
    const g = groupMap.get(mk);
    g.subtotal += r.amountCents;
    g.items.push(r);
  });

  return `
    <div class="sub-topbar">
      <button type="button" class="sub-back-btn" id="sub-back">‹ 返回</button>
      <div class="sub-title">全部到账流水</div>
      <div class="sub-right-spacer"></div>
    </div>
    <div class="page-content-sub" style="padding-bottom:96px">
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px">
        <select class="form-select" id="rec-f-year" style="height:36px;font-size:12.5px">
          <option value="all">全部年份</option>
          ${years.map((y) => `<option value="${y}" ${String(ui.recYear) === String(y) ? 'selected' : ''}>${y}年</option>`).join('')}
        </select>
        <select class="form-select" id="rec-f-cat" style="height:36px;font-size:12.5px">
          <option value="all">全部分类</option>
          ${categories.map((c) => `<option value="${c.id}" ${ui.recCat === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select>
        <select class="form-select" id="rec-f-src" style="height:36px;font-size:12.5px">
          <option value="all">全部来源</option>
          ${sources.map((s) => `<option value="${s.id}" ${ui.recSource === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select>
      </div>
      <div class="row-between" style="background:var(--bg-emerald-soft);border-radius:10px;padding:10px 14px;margin-bottom:12px;font-size:13px">
        <span>筛选共 <strong>${filtered.length}</strong> 笔</span>
        <strong class="num-tabular" style="color:var(--primary)">合计 ${formatCurrency(totalCents, { masked, showDecimals: true })}</strong>
      </div>
      ${groupMap.size > 0 ? Array.from(groupMap.values()).map((g) => `
        <div class="card" style="padding:12px 14px">
          <div class="row-between" style="padding-bottom:8px;margin-bottom:6px;border-bottom:1px solid var(--border-light)">
            <strong style="font-size:14px">${g.label}</strong>
            <strong class="num-tabular" style="color:var(--gold);font-size:13px">+${formatCurrency(g.subtotal, { masked, showDecimals: true })}</strong>
          </div>
          ${g.items.map((r) => {
            const src = srcMap.get(r.sourceId);
            const cat = src ? catMap.get(src.categoryId) : null;
            const color = cat ? cat.color : '#6E5C8A';
            return `
              <button type="button" class="record-row" data-edit-rec="${r.id}">
                <div class="row-center flex-1">
                  <div class="rec-dot-wrap" style="background:${color}1A"><span class="color-dot" style="background:${color}"></span></div>
                  <div class="flex-1"><div class="record-title ellipsis">${esc(src ? src.name : '未知来源')}</div><div class="record-meta ellipsis">${formatShortDate(r.date)} · ${esc(cat ? cat.name : '')}${r.note ? ' · ' + esc(r.note) : ''}</div></div>
                </div>
                <span class="record-amount num-tabular">+${formatCurrency(r.amountCents, { masked, showDecimals: true })}</span>
              </button>
            `;
          }).join('')}
        </div>
      `).join('') : `<div class="card empty-state"><div class="empty-icon">🧾</div><div class="empty-title">暂无匹配记录</div></div>`}
      <button type="button" class="fab-btn fab-btn-sub" id="rec-fab">+ 记一笔</button>
    </div>
  `;
}

function renderDividendCenter(state) {
  const sources = [...state.sources].sort((a, b) => (a.assetType !== 'none' ? -1 : 1) - (b.assetType !== 'none' ? -1 : 1));
  if (!ui.divManualSourceId && sources.length > 0) ui.divManualSourceId = sources[0].id;
  const filterSrc = ui.subView.sourceId || '';
  const changedAll = matchChangedConfirmedDividends(state);
  const changedConfirmed = filterSrc ? changedAll.filter((m) => m.source.id === filterSrc) : changedAll;
  const matchedAll = matchPendingDividends(state);
  const matched = filterSrc ? matchedAll.filter((m) => m.source.id === filterSrc) : matchedAll;
  const zeroAll = matchZeroSharePendingDividends(state);
  const zeroSharePending = filterSrc ? zeroAll.filter((m) => m.source.id === filterSrc) : zeroAll;
  const recMap = new Map(state.records.map((r) => [r.id, r]));
  const historyEvents = state.dividendEvents
    .filter((ev) => ev && (ev.status === 'confirmed' || ev.status === 'ignored'))
    .map((ev) => ({ ev, source: findMatchingSourceForEvent(ev, state.sources), record: recMap.get(ev.confirmedRecordId) || null }))
    .filter((item) => item.source && (!filterSrc || item.source.id === filterSrc))
    .sort((a, b) => String(b.ev.payDate || b.ev.recordDate).localeCompare(String(a.ev.payDate || a.ev.recordDate)));

  const manualSrc = sources.find((s) => s.id === ui.divManualSourceId);
  const manualUnit = getAssetTypeMeta(manualSrc ? manualSrc.assetType : 'none').unit;
  const previewShares = manualSrc ? getSharesAsOfDate(state.holdings, manualSrc.id, ui.divManualRecordDate) : 0;
  const previewPerShare = parsePerShareYuan(ui.divManualRate, ui.divManualBasis);
  const previewCents = previewShares > 0 && previewPerShare ? Math.round(previewShares * previewPerShare * 100) : 0;
  const proxyUrl = state.settings.dividendProxyUrl || '';

  return `
    <div class="sub-topbar">
      <button type="button" class="sub-back-btn" id="sub-back">‹ 返回</button>
      <div class="sub-title">分红自动核算</div>
      <div class="sub-right-spacer"></div>
    </div>
    <div class="page-content-sub">
      ${changedConfirmed.length > 0 ? `
        <div class="card">
          <div class="section-header">
            <div><div class="section-title">持仓变动 · 需重算分红</div><div class="section-subtitle">补录/修改历史持仓影响了已入账分红</div></div>
            <span class="pill pill-gold num-tabular">${changedConfirmed.length} 笔</span>
          </div>
          ${changedConfirmed.map((m) => {
            const editVal = ui.divRecalcEdits[m.event.id] !== undefined
              ? ui.divRecalcEdits[m.event.id]
              : (m.estimatedAmountCents > 0 ? centsToYuanInput(m.estimatedAmountCents) : '');
            const diffSign = m.diffAmountCents > 0 ? '+' : '';
            const diffCls = m.diffAmountCents >= 0 ? 'recalc-diff-pos' : 'recalc-diff-neg';
            const prevSharesLabel = m.previousShares !== null ? `${formatShares(m.previousShares)} ${m.unitLabel}` : '原入账';
            return `
              <div class="recalc-card" data-recalccard="${m.event.id}">
                <div class="row-between" style="gap:8px">
                  <div class="row-center" style="gap:6px;min-width:0"><strong class="ellipsis" style="font-size:15px">${esc(m.source.name)}</strong>${m.source.assetCode ? `<span class="pill pill-emerald num-tabular">${esc(m.source.assetCode)}</span>` : ''}</div>
                  <span style="font-size:11.5px;color:#9A721E;font-weight:600;flex-shrink:0">${esc(m.event.displayScheme)}</span>
                </div>
                <div class="num-tabular" style="font-size:11.5px;color:var(--text-muted);margin-top:4px">登记日 ${m.event.recordDate} · 原到账 ¥${(m.previousAmountCents / 100).toFixed(2)}</div>
                <div class="pi-calc num-tabular">
                  ${prevSharesLabel} → 最新 <strong>${formatShares(m.eligibleShares)} ${m.unitLabel}</strong> × ¥${formatPerShare(m.perShareYuan)} = <strong>¥${(m.estimatedAmountCents / 100).toFixed(2)}</strong>
                  ${m.eligibleShares > 0 ? `<span class="${diffCls}" style="margin-left:4px">(${diffSign}¥${(m.diffAmountCents / 100).toFixed(2)})</span>` : `<span class="recalc-diff-neg" style="margin-left:4px">登记日持仓为 0</span>`}
                </div>
                ${m.eligibleShares > 0 ? `
                  <div style="margin-bottom:10px">
                    <div style="font-size:11px;color:var(--text-sub);margin-bottom:3px">更新后实到金额(¥)</div>
                    <input class="form-input num-tabular" style="height:36px;font-size:14px" type="number" step="0.01" data-ramt="${m.event.id}" value="${esc(editVal)}" />
                  </div>
                  <div class="grid-2">
                    <button type="button" class="btn-outline btn-sm" data-rkeep="${m.event.id}">保持原金额</button>
                    <button type="button" class="btn-primary btn-sm" data-rupdate="${m.event.id}">更新到账金额</button>
                  </div>
                ` : `
                  <div class="grid-2">
                    <button type="button" class="btn-outline btn-sm" data-rkeep="${m.event.id}">保留原记录</button>
                    <button type="button" class="btn-danger-soft btn-sm" data-rreopen="${m.event.id}">撤销该笔入账</button>
                  </div>
                `}
              </div>
            `;
          }).join('')}
        </div>
      ` : ''}

      <div class="card">
        <div class="section-header">
          <div><div class="section-title">待确认分红</div><div class="section-subtitle">仅展示登记日持有份额的公告</div></div>
          <span class="pill pill-gold num-tabular">${matched.length} 笔</span>
        </div>
        ${matched.length > 0 ? matched.map((m) => {
          const edit = ui.divPendingEdits[m.event.id] || {};
          const amtVal = edit.amount !== undefined ? edit.amount : (m.estimatedAmountCents > 0 ? centsToYuanInput(m.estimatedAmountCents) : '');
          const reinvVal = edit.reinvest !== undefined ? edit.reinvest : '';
          return `
            <div class="pending-card" data-evcard="${m.event.id}">
              <div class="row-between" style="gap:8px">
                <div class="row-center" style="gap:6px;min-width:0"><strong class="ellipsis" style="font-size:15px">${esc(m.source.name)}</strong>${m.source.assetCode ? `<span class="pill pill-emerald num-tabular">${esc(m.source.assetCode)}</span>` : ''}</div>
                <span style="font-size:11.5px;color:#9A721E;font-weight:600;flex-shrink:0">${esc(m.event.displayScheme)}</span>
              </div>
              <div class="num-tabular" style="font-size:11.5px;color:var(--text-muted);margin-top:4px">登记日 ${m.event.recordDate} · 派息日 ${m.event.payDate}</div>
              <div class="pi-calc num-tabular">登记日持仓 ${formatShares(m.eligibleShares)} ${m.unitLabel} × ¥${formatPerShare(m.perShareYuan)} = <strong>¥${(m.estimatedAmountCents / 100).toFixed(2)}</strong></div>
              ${m.taxHint ? `<div class="pi-tax">${esc(m.taxHint)}</div>` : ''}
              <div class="grid-2" style="margin-bottom:10px">
                <div><div style="font-size:11px;color:var(--text-sub);margin-bottom:3px">实到金额(¥)</div><input class="form-input num-tabular" style="height:36px;font-size:14px" type="number" step="0.01" data-pamt="${m.event.id}" value="${esc(amtVal)}" /></div>
                <div><div style="font-size:11px;color:var(--text-sub);margin-bottom:3px">再投${m.unitLabel}(选填)</div><input class="form-input num-tabular" style="height:36px;font-size:14px" type="number" step="0.0001" placeholder="0" data-preinv="${m.event.id}" value="${esc(reinvVal)}" /></div>
              </div>
              <div class="grid-2">
                <button type="button" class="btn-outline btn-sm" data-pignore="${m.event.id}">忽略</button>
                <button type="button" class="btn-primary btn-sm" data-pconfirm="${m.event.id}">确认入账</button>
              </div>
            </div>
          `;
        }).join('') : `<div class="mini-empty">暂无待确认的分红公告。可在下方录入一条公告自动算钱，或配置线上同步自动获取。</div>`}
        ${zeroSharePending.length > 0 ? `
          <div class="zero-hint-bar">
            <span>已自动隐藏 ${zeroSharePending.length} 条登记日无持仓的历史公告（补录更早持仓后会自动匹配）</span>
            <button type="button" class="zero-hint-toggle" id="div-toggle-zero">${ui.showZeroShareDivs ? '收起' : '查看'}</button>
          </div>
          ${ui.showZeroShareDivs ? `
            <div style="margin-top:8px">
              ${zeroSharePending.map((m) => `
                <div class="div-history-row">
                  <div style="min-width:0;flex:1">
                    <div class="ellipsis" style="font-size:13px;font-weight:600">${esc(m.source.name)} · <span class="num-tabular">${m.event.recordDate}</span></div>
                    <div class="ellipsis" style="font-size:11.5px;color:var(--text-muted);margin-top:2px">${esc(m.event.displayScheme)} · ${m.hasAnyHoldings ? '登记日持仓 0 ' + m.unitLabel : '尚未录入持仓'}</div>
                  </div>
                  <button type="button" class="btn-secondary btn-sm" style="width:auto;height:30px;padding:0 10px;font-size:11.5px;flex-shrink:0" data-zero-addhld="${m.source.id}">补录持仓</button>
                </div>
              `).join('')}
            </div>
          ` : ''}
        ` : ''}
      </div>

      <div class="card">
        <div class="section-header"><div><div class="section-title">录入分红公告（自动算钱）</div><div class="section-subtitle">填登记日与派现标准，自动匹配份额</div></div></div>
        ${sources.length > 0 ? `
          <form id="div-manual-form">
            <div class="form-group">
              <div class="form-label">选择来源</div>
              <div class="quick-chips" style="margin-top:0">
                ${sources.map((s) => `<button type="button" class="quick-chip ${s.id === ui.divManualSourceId ? 'quick-chip-active' : ''}" data-dmsrc="${s.id}">${esc(s.name)}${s.assetCode ? ` (${esc(s.assetCode)})` : ''}</button>`).join('')}
              </div>
            </div>
            <div class="grid-2 form-group">
              <div><div class="form-label">权益登记日</div><button type="button" class="picker-field num-tabular" id="div-rec-date" style="height:38px;font-size:13px">${ui.divManualRecordDate}<span>▾</span></button></div>
              <div><div class="form-label">派息/到账日</div><button type="button" class="picker-field num-tabular" id="div-pay-date" style="height:38px;font-size:13px">${ui.divManualPayDate}<span>▾</span></button></div>
            </div>
            <div class="form-group">
              <div class="form-label">
                <span>派现标准</span>
                <div class="seg-control">
                  <button type="button" class="seg-item ${ui.divManualBasis === 'per1' ? 'seg-item-active' : ''}" data-basis="per1" style="font-size:11px;padding:3px 9px">每份/股</button>
                  <button type="button" class="seg-item ${ui.divManualBasis === 'per10' ? 'seg-item-active' : ''}" data-basis="per10" style="font-size:11px;padding:3px 9px">每10份/股</button>
                </div>
              </div>
              <input class="form-input num-tabular" type="number" step="0.000001" name="rate" placeholder="${ui.divManualBasis === 'per10' ? '如：5.2（每10股派5.2元）' : '如：0.052（每份派0.052元）'}" value="${esc(ui.divManualRate)}" />
            </div>
            <div class="preview-box num-tabular">
              <div>登记日持仓：<strong>${formatShares(previewShares)} ${manualUnit}</strong></div>
              ${previewCents > 0 ? `<div style="margin-top:3px">预计本次分红：<strong style="font-size:16px;color:var(--primary)">${formatCurrency(previewCents, { showDecimals: true })}</strong></div>` : ''}
            </div>
            <button type="submit" class="btn-gold">加入待确认列表</button>
          </form>
        ` : `<div class="mini-empty">请先添加收入来源。</div>`}
      </div>

      <div class="card">
        <div class="section-title" style="margin-bottom:8px">线上同步与公告导入</div>
        ${proxyUrl ? `
          <div class="form-hint" style="margin:0 0 10px">已配置免费线上同步地址，可一键拉取全部绑定代码的分红公告。</div>
          <button type="button" class="btn-primary" id="div-online-sync" style="margin-bottom:10px" ${ui.isSyncing ? 'disabled' : ''}>${ui.isSyncing ? '正在同步...' : '⚡ 一键同步最新分红'}</button>
        ` : `
          <div class="form-hint" style="margin:0 0 10px">配置免费线上代理后，可在手机一键同步全部 ETF、场外基金与 A 股分红公告。</div>
          <button type="button" class="btn-primary" id="div-go-settings" style="margin-bottom:10px">去「我的」配置同步地址</button>
        `}
        <div class="grid-2">
          <button type="button" class="btn-secondary btn-sm" id="div-paste-json">粘贴公告 JSON</button>
          <button type="button" class="btn-outline btn-sm" id="div-file-json">导入 JSON 文件</button>
        </div>
      </div>

      ${historyEvents.length > 0 ? `
        <div class="card">
          <div class="row-between">
            <div class="section-title" style="margin:0">已处理分红记录 (${historyEvents.length})</div>
            <button type="button" class="zero-hint-toggle" id="div-toggle-history">${ui.showDivHistory ? '收起' : '展开'}</button>
          </div>
          ${ui.showDivHistory ? `
            <div style="margin-top:8px">
              ${historyEvents.map(({ ev, source, record }) => `
                <div class="div-history-row">
                  <div style="min-width:0;flex:1">
                    <div class="row-center" style="gap:6px;flex-wrap:wrap">
                      <strong class="ellipsis" style="font-size:13px">${esc(source.name)}</strong>
                      ${ev.status === 'confirmed'
                        ? `<span class="pill pill-emerald num-tabular" style="font-size:10.5px">已入账 ${record ? '¥' + (record.amountCents / 100).toFixed(2) : ''}</span>`
                        : `<span class="pill" style="font-size:10.5px;background:var(--bg-soft);color:var(--text-muted)">已忽略</span>`}
                    </div>
                    <div class="num-tabular" style="font-size:11.5px;color:var(--text-muted);margin-top:2px">登记日 ${ev.recordDate} · ${esc(ev.displayScheme)}</div>
                  </div>
                  <button type="button" class="btn-outline btn-sm" style="width:auto;height:30px;padding:0 10px;font-size:11.5px;flex-shrink:0" data-hreopen="${ev.id}">${ev.status === 'confirmed' ? '撤销重算' : '恢复待确认'}</button>
                </div>
              `).join('')}
            </div>
          ` : ''}
        </div>
      ` : ''}
    </div>
  `;
}

function renderStats(state) {
  const { sources, records, categories, goals, settings } = state;
  const masked = Boolean(settings.privacyMode);
  if (!records.length) {
    const hasSources = sources.length > 0;
    return `
      <div class="page-content">
        <div class="page-header"><div><div class="page-title">趋势与年度复盘</div><div class="page-sub">看见复利与现金流的每一次跃升</div></div><button type="button" class="privacy-btn" id="stats-privacy">${masked ? '🙈' : '👁'}</button></div>
        <div class="card empty-state">
          <div class="empty-icon">📊</div>
          <div class="empty-title">暂无统计数据</div>
          <div class="empty-desc">记下第一笔被动收入后，趋势柱状图、占比环图、年度同比和里程碑墙都会自动生成。</div>
          ${hasSources
            ? `<button type="button" class="btn-primary" id="stats-add-rec">+ 记第一笔被动收入</button>`
            : `<button type="button" class="btn-secondary" id="stats-demo">加载 18 个月示例数据预览</button>`}
        </div>
      </div>
    `;
  }

  const trend = computeMonthlyTrend(records, undefined, 12);
  const selIdx = Math.max(0, Math.min(trend.series.length - 1, ui.statsBarIdx));
  const selBar = trend.series[selIdx];
  const yr = computeYearlyReview(records, ui.statsYear);
  ui.statsYear = yr.selectedYear;
  const bdScopeYear = ui.statsBdScope === 'year' ? yr.selectedYear : 'all';
  const bd = computeBreakdown(records, sources, categories, { mode: ui.statsBdMode, year: bdScopeYear });
  const fs = computeFreedomSummary({ records, goals, activeGoalTierId: settings.activeGoalTierId, progressMode: settings.progressMode });
  const ms = computeMilestones({ records, sources, freedomSummary: fs });
  const yoyText = yr.yoyGrowthRatio !== null ? formatPercent(yr.yoyGrowthRatio, { decimals: 1, showSign: true }) : '去年无记录';
  const yoyCls = yr.yoyGrowthRatio === null ? 'yoy-muted' : yr.yoyGrowthRatio >= 0 ? 'yoy-up' : 'yoy-down';

  return `
    <div class="page-content">
      <div class="page-header"><div><div class="page-title">趋势与年度复盘</div><div class="page-sub">看见复利与现金流的每一次跃升</div></div><button type="button" class="privacy-btn" id="stats-privacy">${masked ? '🙈 已隐藏' : '👁 隐私'}</button></div>

      <div class="card">
        <div class="section-header">
          <div><div class="section-title">近 12 个月趋势</div><div class="section-subtitle num-tabular">合计 ${formatCurrency(trend.totalCents, { masked, showDecimals: false })}</div></div>
          <span class="pill pill-gold num-tabular">${selBar.fullLabel} · ${formatCurrency(selBar.totalCents, { masked, showDecimals: false })}</span>
        </div>
        <canvas id="bar-canvas" class="bar-canvas"></canvas>
        <div class="form-hint" style="text-align:center">点击柱子切换查看月份 · 当月共 ${selBar.count} 笔到账</div>
      </div>

      <div class="card">
        <div class="section-header">
          <div class="section-title">收入结构占比</div>
          <div class="seg-control">
            <button type="button" class="seg-item ${ui.statsBdMode === 'category' ? 'seg-item-active' : ''}" data-bdmode="category">按分类</button>
            <button type="button" class="seg-item ${ui.statsBdMode === 'source' ? 'seg-item-active' : ''}" data-bdmode="source">按来源</button>
          </div>
        </div>
        <div class="quick-chips" style="margin:0 0 12px">
          <button type="button" class="quick-chip ${ui.statsBdScope === 'all' ? 'quick-chip-active' : ''}" data-bdscope="all">历史全部</button>
          <button type="button" class="quick-chip ${ui.statsBdScope === 'year' ? 'quick-chip-active' : ''}" data-bdscope="year">${yr.selectedYear} 年</button>
        </div>
        ${bd.items.length > 0 ? `
          <div class="donut-wrap">
            <div class="donut-box">
              <canvas id="donut-canvas" class="donut-canvas"></canvas>
              <div class="donut-center">
                <span class="donut-center-label">${bdScopeYear === 'all' ? '历史合计' : `${bdScopeYear} 年`}</span>
                <span class="donut-center-value num-tabular">${formatCurrency(bd.totalCents, { masked, compact: bd.totalCents >= 10000000, showDecimals: false })}</span>
              </div>
            </div>
            <div class="legend-list">
              ${bd.items.map((it) => `
                <div class="legend-row">
                  <div class="row-center flex-1" style="gap:8px"><span class="color-dot" style="background:${it.color}"></span><span class="ellipsis">${esc(it.name)}</span></div>
                  <div class="row-center num-tabular"><span class="legend-pct">${formatPercent(it.ratio, { decimals: 1 })}</span><span class="legend-amt">${formatCurrency(it.amountCents, { masked, showDecimals: false })}</span></div>
                </div>
              `).join('')}
            </div>
          </div>
        ` : `<div class="mini-empty">该范围内暂无收入记录</div>`}
      </div>

      <div class="card">
        <div class="section-header"><div><div class="section-title">年度复盘与同比</div><div class="section-subtitle">${yr.isCurrentYear ? '按今年已过月份与去年同期对比' : '全年总额对比上一年'}</div></div></div>
        <div class="chip-scroll">
          ${yr.availableYears.map((y) => `<button type="button" class="filter-chip ${y === yr.selectedYear ? 'filter-chip-active' : ''}" data-syear="${y}">${y} 年</button>`).join('')}
        </div>
        <div class="yearly-kpi-grid num-tabular">
          <div class="yk-box"><div class="yk-label">${yr.selectedYear} 年累计</div><div class="yk-val">${formatCurrency(yr.totalCents, { masked, compact: true, showDecimals: false })}</div></div>
          <div class="yk-box"><div class="yk-label">月均水平</div><div class="yk-val">${formatCurrency(yr.monthlyAvgCents, { masked, compact: true, showDecimals: false })}</div></div>
          <div class="yk-box"><div class="yk-label">较 ${yr.prevYear} 同比</div><div class="yk-val ${yoyCls}">${yoyText}</div></div>
        </div>
        ${yr.peakMonth ? `<div class="peak-strip row-between num-tabular"><span>年度最高月份</span><strong style="color:#9A721E">${yr.peakMonth.label}（${formatCurrency(yr.peakMonth.totalCents, { masked, showDecimals: false })}）</strong></div>` : ''}
        <div class="yoy-legend">
          <span><span class="yoy-swatch" style="background:var(--primary)"></span>${yr.selectedYear} 年</span>
          <span><span class="yoy-swatch" style="background:#D6D1C4"></span>${yr.prevYear} 年</span>
        </div>
        <div class="yoy-bars">
          ${yr.bars.map((b) => `<div class="yoy-col"><div class="yoy-pair"><div class="yoy-bar-prev" style="height:${b.prevPct}%"></div><div class="yoy-bar-cur" style="height:${b.currentPct}%"></div></div><span class="yoy-month-label">${b.month}</span></div>`).join('')}
        </div>
      </div>

      <div class="card">
        <div class="section-header">
          <div><div class="section-title">财务自由里程碑</div><div class="section-subtitle">基于「${esc(fs.activeGoal.name)}」</div></div>
          <span class="pill pill-gold num-tabular">${ms.unlockedCount} / ${ms.totalCount}</span>
        </div>
        <div class="milestone-grid">
          ${ms.items.map((m) => `
            <div class="milestone-card ${m.unlocked ? 'milestone-unlocked' : 'milestone-locked'}">
              <div class="row-between"><span class="ms-icon">${m.icon}</span>${m.unlocked ? `<span class="ms-badge">已达成</span>` : `<span class="ms-pct num-tabular">${m.progressText}</span>`}</div>
              <div class="ms-title">${m.title}</div>
              <div class="ms-desc">${m.desc}</div>
              ${!m.unlocked ? `<div class="ms-track"><div class="ms-fill" style="width:${Math.round(m.progress * 100)}%"></div></div>` : ''}
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

function renderSettings(state) {
  const { goals, settings, categories, sources, records, holdings } = state;
  return `
    <div class="page-content">
      <div class="page-header"><div><div class="page-title">我的与目标设置</div><div class="page-sub">数据 100% 留在本机浏览器 · 永不上传</div></div></div>

      <div class="card">
        <div class="section-header"><div><div class="section-title">三档财务自由目标</div><div class="section-subtitle">设定每月必要支出（人民币 ¥/月）</div></div></div>
        <form id="goals-form">
          ${goals.map((g) => `
            <div class="goal-row">
              <div class="flex-1"><div style="font-weight:600;font-size:14.5px">${esc(g.name)}</div><div class="form-hint" style="margin-top:2px">${esc(g.desc)}</div></div>
              <div class="goal-input-wrap"><span style="color:var(--primary);font-weight:700;margin-right:4px">¥</span><input class="num-tabular" type="number" step="0.01" inputmode="decimal" name="goal_${g.id}" value="${centsToYuanInput(g.monthlyTargetCents)}" /></div>
            </div>
          `).join('')}
          <button type="submit" class="btn-primary" style="margin-top:12px">保存自由目标</button>
        </form>
      </div>

      <div class="card">
        <div class="section-title" style="margin-bottom:8px">显示偏好</div>
        <div class="row-between" style="padding:9px 0;border-bottom:1px solid #F1EFE8">
          <div><div style="font-weight:600">隐私模式</div><div class="form-hint" style="margin-top:1px">隐藏所有金额数字，显示为 ****</div></div>
          <label class="switch-label"><input type="checkbox" id="set-privacy" ${settings.privacyMode ? 'checked' : ''} /><span class="switch-slider"></span></label>
        </div>
        <div class="row-between" style="padding:9px 0 2px">
          <div><div style="font-weight:600">首页进度默认口径</div><div class="form-hint" style="margin-top:1px">${settings.progressMode === 'trailing12' ? '近 N 个月月均（平滑波动）' : '本月实际到账'}</div></div>
          <button type="button" class="pill pill-emerald" id="set-mode" style="padding:6px 12px;font-size:12px">${settings.progressMode === 'trailing12' ? '切换为本月' : '切换为月均'}</button>
        </div>
      </div>

      <div class="card">
        <div class="section-header"><div><div class="section-title">收入分类管理</div><div class="section-subtitle">支持新增自定义分类</div></div><button type="button" class="section-link" id="set-add-cat">+ 新增分类</button></div>
        <div class="cat-list">
          ${categories.map((c) => `<span class="cat-item"><span class="color-dot" style="background:${c.color}"></span>${esc(c.name)}${!c.builtIn ? `<button type="button" class="cat-del" data-del-cat="${c.id}" data-cname="${esc(c.name)}">×</button>` : ''}</span>`).join('')}
        </div>
      </div>

      <div class="card">
        <div class="section-title" style="margin-bottom:6px">数据备份与迁移（JSON）</div>
        <div class="form-hint" style="margin:0 0 12px">当前共有 ${sources.length} 个来源、${records.length} 笔收入、${holdings.length} 笔持仓。建议定期下载备份文件存到手机「文件」或 iCloud，换机可随时一键恢复。</div>
        <div class="grid-2">
          <button type="button" class="btn-secondary btn-sm" id="set-dl-backup">下载备份文件</button>
          <button type="button" class="btn-outline btn-sm" id="set-copy-backup">复制备份 JSON</button>
          <button type="button" class="btn-secondary btn-sm" id="set-file-restore">从文件恢复</button>
          <button type="button" class="btn-outline btn-sm" id="set-paste-restore">粘贴 JSON 恢复</button>
        </div>
      </div>

      <div class="card">
        <div class="section-title" style="margin-bottom:6px">线上分红同步（免费 · 可选）</div>
        <div class="form-hint" style="margin:0 0 10px">填入你的免费 Cloudflare Worker 地址后，即可在「分红核算」一键同步全部绑定代码的最新分红公告：</div>
        <form id="proxy-form" class="row-center" style="gap:8px">
          <input class="form-input flex-1" name="proxyUrl" placeholder="https://xxx.workers.dev" value="${esc(settings.dividendProxyUrl || '')}" style="height:38px;font-size:13px" />
          <button type="submit" class="btn-secondary btn-sm btn-auto">保存</button>
        </form>
      </div>

      <div class="card">
        <div class="section-title" style="margin-bottom:10px">示例数据与重置</div>
        <div class="stack-sm">
          <button type="button" class="btn-gold" id="set-demo">加载 18 个月示例数据</button>
          <button type="button" class="btn-danger-soft" id="set-clear">清空全部本地数据</button>
        </div>
      </div>

      <div class="app-footer">
        <div>睡后自由 PWA ${APP_VERSION} · 纯本地隐私优先 · 零成本永久可用</div>
        <button type="button" class="zero-hint-toggle" id="set-check-update" style="margin-top:6px">检查并刷新到最新版本</button>
      </div>
    </div>
  `;
}

// --- Render & Bind ---
function render() {
  const state = repo.getState();
  let html = '';

  if (ui.subView) {
    if (ui.subView.name === 'source-detail') html = renderSourceDetail(state);
    else if (ui.subView.name === 'records') html = renderRecordsView(state);
    else if (ui.subView.name === 'dividend-center') html = renderDividendCenter(state);
  } else {
    if (ui.tab === 'dashboard') html = renderDashboard(state);
    else if (ui.tab === 'sources') html = renderSources(state);
    else if (ui.tab === 'stats') html = renderStats(state);
    else html = renderSettings(state);
    html += renderTabbar();
  }

  appEl.innerHTML = html;
  bindEvents(state);
}

function bindEvents(state) {
  // TabBar
  appEl.querySelectorAll('[data-navtab]').forEach((b) => {
    b.onclick = () => { ui.subView = null; ui.tab = b.dataset.navtab; render(); window.scrollTo(0, 0); };
  });
  const backBtn = document.getElementById('sub-back');
  if (backBtn) backBtn.onclick = () => { ui.subView = null; render(); window.scrollTo(0, 0); };

  // Global record edit / holding edit shortcuts
  appEl.querySelectorAll('[data-edit-rec]').forEach((b) => {
    b.onclick = () => openRecordForm({ id: b.dataset.editRec });
  });
  appEl.querySelectorAll('[data-edit-hld]').forEach((b) => {
    b.onclick = () => openHoldingForm({ id: b.dataset.editHld });
  });

  // Dashboard
  const dp = document.getElementById('dash-privacy');
  if (dp) dp.onclick = () => { repo.updateSettings({ privacyMode: !state.settings.privacyMode }); render(); };
  const closeTip = document.getElementById('close-install-tip');
  if (closeTip) closeTip.onclick = () => { repo.updateSettings({ hideInstallTip: true }); render(); };
  const clearDemoBtn = document.getElementById('dash-clear-demo');
  if (clearDemoBtn) clearDemoBtn.onclick = () => {
    if (!window.confirm('确定清空全部示例数据，从空白账本开始吗？')) return;
    repo.clearAllData();
    showToast('已清空示例数据');
    render();
  };
  const oAdd = document.getElementById('onboard-add-src');
  if (oAdd) oAdd.onclick = () => openSourceForm();
  const oDemo = document.getElementById('onboard-demo');
  if (oDemo) oDemo.onclick = () => {
    if (!window.confirm('将载入 18 个月演示数据（含模拟来源与记录），可随时在首页顶部或「我的」一键清空。确定加载吗？')) return;
    const r = repo.loadDemoData();
    showToast(`已加载 ${r.sourceCount} 个示例来源`);
    render();
  };
  appEl.querySelectorAll('[data-tier]').forEach((b) => {
    b.onclick = () => { repo.updateSettings({ activeGoalTierId: b.dataset.tier }); render(); };
  });
  const dMode = document.getElementById('dash-mode');
  if (dMode) dMode.onclick = () => { repo.updateSettings({ progressMode: state.settings.progressMode === 'trailing12' ? 'currentMonth' : 'trailing12' }); render(); };
  const dPB = document.getElementById('dash-pending-banner');
  if (dPB) dPB.onclick = () => { ui.subView = { name: 'dividend-center' }; render(); window.scrollTo(0, 0); };
  const dGoSrc = document.getElementById('dash-go-sources');
  if (dGoSrc) dGoSrc.onclick = () => { ui.tab = 'sources'; render(); window.scrollTo(0, 0); };
  const dGoDiv = document.getElementById('dash-go-div');
  if (dGoDiv) dGoDiv.onclick = () => { ui.subView = { name: 'dividend-center' }; render(); window.scrollTo(0, 0); };
  const dAll = document.getElementById('dash-all-records');
  if (dAll) dAll.onclick = () => { ui.subView = { name: 'records' }; render(); window.scrollTo(0, 0); };
  const dFab = document.getElementById('dash-fab');
  if (dFab) dFab.onclick = () => openRecordForm();

  // Sources
  const sp = document.getElementById('src-privacy');
  if (sp) sp.onclick = () => { repo.updateSettings({ privacyMode: !state.settings.privacyMode }); render(); };
  const sDiv = document.getElementById('src-open-div');
  if (sDiv) sDiv.onclick = () => { ui.subView = { name: 'dividend-center' }; render(); window.scrollTo(0, 0); };
  appEl.querySelectorAll('[data-sstatus]').forEach((b) => {
    b.onclick = () => { ui.srcStatus = b.dataset.sstatus; render(); };
  });
  appEl.querySelectorAll('[data-scat]').forEach((b) => {
    b.onclick = () => { ui.srcCat = b.dataset.scat; render(); };
  });
  appEl.querySelectorAll('[data-open-src]').forEach((b) => {
    b.onclick = () => { ui.subView = { name: 'source-detail', id: b.dataset.openSrc, tab: 'records' }; render(); window.scrollTo(0, 0); };
  });
  const sFab = document.getElementById('src-fab');
  if (sFab) sFab.onclick = () => openSourceForm();
  const sEmptyAdd = document.getElementById('src-empty-add');
  if (sEmptyAdd) sEmptyAdd.onclick = () => openSourceForm();

  // Source Detail
  if (ui.subView && ui.subView.name === 'source-detail') {
    const sid = ui.subView.id;
    const sdQuick = document.getElementById('sd-quick-rec');
    if (sdQuick) sdQuick.onclick = () => openRecordForm({ sourceId: sid });
    const sdHld = document.getElementById('sd-add-hld');
    if (sdHld) sdHld.onclick = () => openHoldingForm({ sourceId: sid });
    const sdDiv = document.getElementById('sd-go-div');
    if (sdDiv) sdDiv.onclick = () => { ui.subView = { name: 'dividend-center', sourceId: sid }; ui.divManualSourceId = sid; render(); window.scrollTo(0, 0); };
    const sdOpenDiv = document.getElementById('sd-open-div');
    if (sdOpenDiv) sdOpenDiv.onclick = () => { ui.subView = { name: 'dividend-center', sourceId: sid }; ui.divManualSourceId = sid; render(); window.scrollTo(0, 0); };
    const sdRecalcBanner = document.getElementById('sd-recalc-banner');
    if (sdRecalcBanner) sdRecalcBanner.onclick = () => { ui.subView = { name: 'dividend-center', sourceId: sid }; ui.divManualSourceId = sid; render(); window.scrollTo(0, 0); };
    const sdEdit = document.getElementById('sd-edit');
    if (sdEdit) sdEdit.onclick = () => openSourceForm({ id: sid });
    const sdToggle = document.getElementById('sd-toggle');
    if (sdToggle) sdToggle.onclick = () => { const u = repo.toggleSourceStatus(sid); showToast(u.status === 'active' ? '已重新启用' : '已停用'); render(); };
    const sdDel = document.getElementById('sd-delete');
    if (sdDel) sdDel.onclick = () => {
      if (!window.confirm('删除此来源将同时移除关联的到账和持仓记录，确定继续吗？')) return;
      repo.deleteSource(sid, { deleteRecords: true });
      ui.subView = null;
      showToast('已删除');
      render();
    };
    appEl.querySelectorAll('[data-sdtab]').forEach((b) => {
      b.onclick = () => { ui.subView.tab = b.dataset.sdtab; render(); };
    });
  }

  // Records View
  const rYear = document.getElementById('rec-f-year');
  if (rYear) rYear.onchange = () => { ui.recYear = rYear.value; render(); };
  const rCat = document.getElementById('rec-f-cat');
  if (rCat) rCat.onchange = () => { ui.recCat = rCat.value; render(); };
  const rSrc = document.getElementById('rec-f-src');
  if (rSrc) rSrc.onchange = () => { ui.recSource = rSrc.value; render(); };
  const rFab = document.getElementById('rec-fab');
  if (rFab) rFab.onclick = () => openRecordForm();

  // Dividend Center
  if (ui.subView && ui.subView.name === 'dividend-center') {
    appEl.querySelectorAll('[data-ramt]').forEach((inp) => {
      inp.oninput = () => { ui.divRecalcEdits[inp.dataset.ramt] = inp.value; };
    });
    appEl.querySelectorAll('[data-rupdate]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.rupdate;
        const card = btn.closest('[data-recalccard]');
        const amtInput = card.querySelector('[data-ramt]');
        const cents = yuanToCents(amtInput.value, { allowZero: false });
        if (!cents) return showToast('请输入有效的更新金额');
        try {
          repo.recalculateConfirmedDividend(id, { amountCents: cents });
          delete ui.divRecalcEdits[id];
          showToast('已更新该笔分红金额');
          render();
        } catch (err) {
          showToast(err.message || '更新失败');
        }
      };
    });
    appEl.querySelectorAll('[data-rkeep]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.rkeep;
        try {
          repo.recalculateConfirmedDividend(id, { keepOriginal: true });
          delete ui.divRecalcEdits[id];
          showToast('已保留原金额');
          render();
        } catch (err) {
          showToast(err.message || '操作失败');
        }
      };
    });
    appEl.querySelectorAll('[data-rreopen]').forEach((btn) => {
      btn.onclick = () => {
        if (!window.confirm('撤销后将删除关联的到账记录（及再投份额），公告回到待确认列表。确定继续吗？')) return;
        repo.reopenDividendEvent(btn.dataset.rreopen);
        delete ui.divRecalcEdits[btn.dataset.rreopen];
        showToast('已撤销该笔入账');
        render();
      };
    });
    const toggleZero = document.getElementById('div-toggle-zero');
    if (toggleZero) toggleZero.onclick = () => { ui.showZeroShareDivs = !ui.showZeroShareDivs; render(); };
    appEl.querySelectorAll('[data-zero-addhld]').forEach((btn) => {
      btn.onclick = () => openHoldingForm({ sourceId: btn.dataset.zeroAddhld });
    });
    const toggleHistory = document.getElementById('div-toggle-history');
    if (toggleHistory) toggleHistory.onclick = () => { ui.showDivHistory = !ui.showDivHistory; render(); };
    appEl.querySelectorAll('[data-hreopen]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.hreopen;
        const ev = state.dividendEvents.find((e) => e.id === id);
        if (ev && ev.status === 'confirmed' && !window.confirm('撤销后将移除关联的到账记录，公告回到待确认列表并可重新核算。确定继续吗？')) return;
        repo.reopenDividendEvent(id);
        delete ui.divRecalcEdits[id];
        delete ui.divPendingEdits[id];
        showToast(ev && ev.status === 'confirmed' ? '已撤销，可重新确认入账' : '已恢复到待确认');
        render();
      };
    });

    appEl.querySelectorAll('[data-pamt]').forEach((inp) => {
      inp.oninput = () => {
        const id = inp.dataset.pamt;
        if (!ui.divPendingEdits[id]) ui.divPendingEdits[id] = {};
        ui.divPendingEdits[id].amount = inp.value;
      };
    });
    appEl.querySelectorAll('[data-preinv]').forEach((inp) => {
      inp.oninput = () => {
        const id = inp.dataset.preinv;
        if (!ui.divPendingEdits[id]) ui.divPendingEdits[id] = {};
        ui.divPendingEdits[id].reinvest = inp.value;
      };
    });
    appEl.querySelectorAll('[data-pconfirm]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.pconfirm;
        const card = btn.closest('[data-evcard]');
        const amtInput = card.querySelector('[data-pamt]');
        const reinvInput = card.querySelector('[data-preinv]');
        const cents = yuanToCents(amtInput.value, { allowZero: false });
        if (!cents) return showToast('请输入有效的实到金额');
        let reinvestShares = 0;
        if (reinvInput.value.trim()) {
          reinvestShares = parseShares(reinvInput.value);
          if (!reinvestShares) return showToast('再投资份额格式不正确');
        }
        const matched = matchPendingDividends({ dividendEvents: state.dividendEvents, sources: state.sources, holdings: state.holdings })
          .find((m) => m.event.id === id);
        if (!matched) return;
        repo.confirmDividendEvent(id, { sourceId: matched.source.id, amountCents: cents, payDate: matched.event.payDate, reinvestShares });
        delete ui.divPendingEdits[id];
        showToast(reinvestShares > 0 ? '已入账并记再投' : '已确认入账');
        render();
      };
    });
    appEl.querySelectorAll('[data-pignore]').forEach((btn) => {
      btn.onclick = () => {
        if (!window.confirm('忽略此条分红公告吗？')) return;
        repo.ignoreDividendEvent(btn.dataset.pignore);
        delete ui.divPendingEdits[btn.dataset.pignore];
        render();
      };
    });

    appEl.querySelectorAll('[data-dmsrc]').forEach((b) => {
      b.onclick = () => {
        ui.divManualSourceId = b.dataset.dmsrc;
        const s = state.sources.find((x) => x.id === ui.divManualSourceId);
        ui.divManualBasis = s && s.assetType === 'stock' ? 'per10' : 'per1';
        render();
      };
    });
    appEl.querySelectorAll('[data-basis]').forEach((b) => {
      b.onclick = () => { ui.divManualBasis = b.dataset.basis; render(); };
    });
    const dRecBtn = document.getElementById('div-rec-date');
    if (dRecBtn) dRecBtn.onclick = () => openCalendarModal({ value: ui.divManualRecordDate, onSelect: (d) => { ui.divManualRecordDate = d; render(); } });
    const dPayBtn = document.getElementById('div-pay-date');
    if (dPayBtn) dPayBtn.onclick = () => openCalendarModal({ value: ui.divManualPayDate, onSelect: (d) => { ui.divManualPayDate = d; render(); } });

    const manualForm = document.getElementById('div-manual-form');
    if (manualForm) {
      manualForm.rate.oninput = (e) => {
        ui.divManualRate = e.target.value;
      };
      manualForm.rate.onblur = () => render();
      manualForm.onsubmit = (e) => {
        e.preventDefault();
        ui.divManualRate = manualForm.rate.value;
        const perShareYuan = parsePerShareYuan(ui.divManualRate, ui.divManualBasis);
        if (!perShareYuan) return showToast('请输入大于 0 的派现金额');
        const src = state.sources.find((s) => s.id === ui.divManualSourceId);
        const unit = getAssetTypeMeta(src ? src.assetType : 'none').unit;
        const displayScheme = ui.divManualBasis === 'per10' ? `每10${unit}派 ¥${ui.divManualRate}` : `每${unit}派 ¥${ui.divManualRate}`;
        const res = repo.saveDividendEvent({
          sourceId: ui.divManualSourceId,
          recordDate: ui.divManualRecordDate,
          payDate: ui.divManualPayDate,
          perShareYuan,
          displayScheme,
        });
        ui.divManualRate = '';
        showToast(res.duplicated ? '公告已存在' : '已加入待确认');
        render();
      };
    }

    const formatImportToast = (prefix, res) => {
      const parts = [`新增 ${res.addedCount} 条`];
      if (res.updatedCount > 0) parts.push(`修正 ${res.updatedCount} 条`);
      parts.push(`待确认 ${res.pendingMatchedCount} 笔`);
      if (res.recalcNeededCount > 0) parts.push(`需重算 ${res.recalcNeededCount} 笔`);
      if (res.filteredZeroCount > 0) parts.push(`已隐藏无持仓 ${res.filteredZeroCount} 条`);
      return `${prefix}${parts.join('，')}`;
    };
    const pasteBtn = document.getElementById('div-paste-json');
    if (pasteBtn) pasteBtn.onclick = () => openPasteModal({
      title: '粘贴分红公告 JSON',
      tip: '会自动去重，并按你本地持仓份额核算金额。',
      placeholder: '在此粘贴分红公告 JSON...',
      confirmText: '导入并核算',
      onSubmit: (txt) => {
        const res = repo.importDividendAnnouncementsJson(txt);
        showToast(formatImportToast('', res));
      },
    });
    const goSetBtn = document.getElementById('div-go-settings');
    if (goSetBtn) goSetBtn.onclick = () => { ui.subView = null; ui.tab = 'settings'; render(); window.scrollTo(0, 0); };
    const fileBtn = document.getElementById('div-file-json');
    if (fileBtn) fileBtn.onclick = () => pickJsonFile((txt) => {
      try {
        const res = repo.importDividendAnnouncementsJson(txt);
        showToast(formatImportToast('', res));
        render();
      } catch (err) {
        showToast(err.message || '导入失败');
      }
    });

    const syncBtn = document.getElementById('div-online-sync');
    if (syncBtn) syncBtn.onclick = async () => {
      const codedSources = state.sources.filter((s) => s.assetCode && s.assetType && s.assetType !== 'none');
      const targets = codedSources.map((s) => `${s.assetType}:${s.assetCode}`);
      if (!targets.length) return showToast('请先给来源绑定基金/股票代码');
      const codedIds = new Set(codedSources.map((s) => s.id));
      const holdingDates = state.holdings
        .filter((h) => codedIds.has(h.sourceId) && h.date)
        .map((h) => h.date)
        .sort();
      const twoYearsAgo = addDays(todayStr(), -730);
      const sinceParam = holdingDates.length && holdingDates[0] < twoYearsAgo ? `&since=${encodeURIComponent(holdingDates[0])}` : '';
      const base = state.settings.dividendProxyUrl.replace(/\/+$/, '');
      ui.isSyncing = true;
      render();
      try {
        const res = await fetch(`${base}/dividends?targets=${encodeURIComponent(targets.join(','))}${sinceParam}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        const info = repo.importDividendAnnouncementsJson(text);
        showToast(formatImportToast('同步完成：', info));
      } catch (err) {
        showToast(`同步失败：${err.message}`);
      } finally {
        ui.isSyncing = false;
        render();
      }
    };
  }

  // Stats
  const stp = document.getElementById('stats-privacy');
  if (stp) stp.onclick = () => { repo.updateSettings({ privacyMode: !state.settings.privacyMode }); render(); };
  const stAddRec = document.getElementById('stats-add-rec');
  if (stAddRec) stAddRec.onclick = () => openRecordForm();
  const stDemo = document.getElementById('stats-demo');
  if (stDemo) stDemo.onclick = () => {
    if (!window.confirm('将载入 18 个月演示数据（含模拟来源与记录），可随时在「我的」一键清空。确定加载吗？')) return;
    repo.loadDemoData();
    showToast('已加载示例数据');
    render();
  };
  appEl.querySelectorAll('[data-bdmode]').forEach((b) => { b.onclick = () => { ui.statsBdMode = b.dataset.bdmode; render(); }; });
  appEl.querySelectorAll('[data-bdscope]').forEach((b) => { b.onclick = () => { ui.statsBdScope = b.dataset.bdscope; render(); }; });
  appEl.querySelectorAll('[data-syear]').forEach((b) => { b.onclick = () => { ui.statsYear = Number(b.dataset.syear); render(); }; });

  if (!ui.subView && ui.tab === 'stats' && state.records.length > 0) {
    const trend = computeMonthlyTrend(state.records, undefined, 12);
    renderBarChart(document.getElementById('bar-canvas'), {
      series: trend.series,
      selectedIndex: Math.max(0, Math.min(trend.series.length - 1, ui.statsBarIdx)),
      masked: Boolean(state.settings.privacyMode),
      onSelect: (idx) => { ui.statsBarIdx = idx; render(); },
    });
    const bdScopeYear = ui.statsBdScope === 'year' ? ui.statsYear : 'all';
    const bd = computeBreakdown(state.records, state.sources, state.categories, { mode: ui.statsBdMode, year: bdScopeYear });
    renderDonutChart(document.getElementById('donut-canvas'), { items: bd.items });
  }

  // Settings
  const gForm = document.getElementById('goals-form');
  if (gForm) gForm.onsubmit = (e) => {
    e.preventDefault();
    const next = [];
    for (const g of state.goals) {
      const c = yuanToCents(gForm[`goal_${g.id}`].value, { allowZero: false });
      if (!c) return showToast(`「${g.name}」请输入有效正数`);
      next.push({ id: g.id, monthlyTargetCents: c });
    }
    repo.updateGoals(next);
    showToast('目标已保存');
    render();
  };
  const setPriv = document.getElementById('set-privacy');
  if (setPriv) setPriv.onchange = () => { repo.updateSettings({ privacyMode: setPriv.checked }); render(); };
  const setMode = document.getElementById('set-mode');
  if (setMode) setMode.onclick = () => { repo.updateSettings({ progressMode: state.settings.progressMode === 'trailing12' ? 'currentMonth' : 'trailing12' }); render(); };
  const setAddCat = document.getElementById('set-add-cat');
  if (setAddCat) setAddCat.onclick = () => openAddCategoryModal();
  appEl.querySelectorAll('[data-del-cat]').forEach((b) => {
    b.onclick = () => {
      if (!window.confirm(`确定删除分类「${b.dataset.cname}」吗？`)) return;
      try { repo.deleteCategory(b.dataset.delCat); showToast('已删除'); render(); }
      catch (err) { showToast(err.message); }
    };
  });
  const dlBtn = document.getElementById('set-dl-backup');
  if (dlBtn) dlBtn.onclick = () => { downloadJsonFile(`睡后自由备份_${todayStr()}.json`, repo.exportBackupJson()); showToast('已触发下载备份文件'); };
  const cpBtn = document.getElementById('set-copy-backup');
  if (cpBtn) cpBtn.onclick = () => copyText(repo.exportBackupJson(), '已复制 JSON 备份');
  const fRes = document.getElementById('set-file-restore');
  if (fRes) fRes.onclick = () => pickJsonFile((txt) => {
    if (!window.confirm('从备份恢复将覆盖当前本机所有数据，确定继续吗？')) return;
    try {
      const info = repo.importBackupJson(txt);
      showToast(`已恢复 ${info.recordCount} 笔记录`);
      render();
    } catch (err) {
      showToast(err.message || '恢复失败');
    }
  });
  const pRes = document.getElementById('set-paste-restore');
  if (pRes) pRes.onclick = () => openPasteModal({
    title: '粘贴 JSON 备份恢复',
    tip: '恢复将覆盖当前本机数据，建议先下载或复制一份现有备份。',
    placeholder: '在此粘贴完整备份 JSON...',
    confirmText: '立即恢复',
    onSubmit: (txt) => {
      const info = repo.importBackupJson(txt);
      showToast(`已恢复 ${info.recordCount} 笔记录`);
    },
  });
  const pxForm = document.getElementById('proxy-form');
  if (pxForm) pxForm.onsubmit = (e) => {
    e.preventDefault();
    repo.updateSettings({ dividendProxyUrl: pxForm.proxyUrl.value.trim() });
    showToast('代理地址已保存');
    render();
  };
  const sDemo = document.getElementById('set-demo');
  if (sDemo) sDemo.onclick = () => {
    if ((state.sources.length || state.records.length) && !window.confirm('加载示例数据将覆盖当前数据，确定继续吗？')) return;
    const r = repo.loadDemoData();
    showToast(`已加载 ${r.recordCount} 笔示例`);
    render();
  };
  const sClear = document.getElementById('set-clear');
  if (sClear) sClear.onclick = () => {
    if (!window.confirm('此操作将清空本机所有数据且不可恢复，确定继续吗？')) return;
    repo.clearAllData();
    showToast('已清空');
    render();
  };
  const checkUpdateBtn = document.getElementById('set-check-update');
  if (checkUpdateBtn) checkUpdateBtn.onclick = async () => {
    showToast('正在刷新到最新版本...');
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) await reg.update();
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // Ignore cache/sw errors and still reload
    }
    window.location.reload();
  };
}

// Re-draw Canvas charts on window resize / orientation change
window.addEventListener('resize', () => {
  if (!ui.subView && ui.tab === 'stats') render();
});

// Register offline Service Worker (network-first with auto-update)
if ('serviceWorker' in navigator) {
  let swRefreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (swRefreshing) return;
    swRefreshing = true;
    window.location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then((reg) => reg.update()).catch(() => {});
  });
}

render();
