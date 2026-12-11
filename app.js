/* =========================================================
   日和手帳記帳本 · 前端核心邏輯
   支援：Google Apps Script 串接 + 本機試玩模式 + Chart.js 圖表
   ========================================================= */

(() => {
  'use strict';

  const STORAGE_KEYS = {
    GAS_URL: 'hiyori_ledger_gas_url_v1',
    DEMO_DATA: 'hiyori_ledger_demo_data_v1',
    SHEET_NAME: 'hiyori_ledger_sheet_name_v1'
  };

  const DEFAULT_CATEGORIES = [
    { type: 'expense', name: '飲食', icon: '🍜', color: '#E07A5F' },
    { type: 'expense', name: '飲料點心', icon: '🧋', color: '#E9B872' },
    { type: 'expense', name: '交通', icon: '🚇', color: '#6D9DC5' },
    { type: 'expense', name: '購物', icon: '🛍️', color: '#E58B88' },
    { type: 'expense', name: '生活日用', icon: '🧴', color: '#8FB996' },
    { type: 'expense', name: '娛樂', icon: '🎬', color: '#B388EB' },
    { type: 'expense', name: '帳單水電', icon: '💡', color: '#7FA6C9' },
    { type: 'expense', name: '醫療保健', icon: '💊', color: '#D97757' },
    { type: 'expense', name: '其他', icon: '📦', color: '#B5A397' },
    { type: 'income', name: '薪資', icon: '💰', color: '#5E8B7E' },
    { type: 'income', name: '獎金', icon: '🎁', color: '#E2A857' },
    { type: 'income', name: '投資理財', icon: '📈', color: '#6A994E' },
    { type: 'income', name: '兼職副業', icon: '✨', color: '#84A59D' },
    { type: 'income', name: '其他收入', icon: '🧧', color: '#D4A373' }
  ];

  const DEFAULT_PAYMENTS = [
    { name: '現金', icon: '💵' },
    { name: '信用卡', icon: '💳' },
    { name: 'LINE Pay', icon: '💚' },
    { name: '街口支付', icon: '🔴' },
    { name: '悠遊卡', icon: '🚇' },
    { name: '銀行轉帳', icon: '🏦' }
  ];

  const EMOJI_PRESETS = ['🍜', '🧋', '☕', '🍰', '🚇', '🛍️', '🧴', '🎬', '💡', '💊', '🐱', '✈️', '📚', '🏋️', '🎁', '💰', '📈', '🧧'];

  const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

  const state = {
    gasUrl: '',
    spreadsheetName: '',
    mode: 'demo', // 'demo' | 'gas'
    activeTab: 'entry',
    selectedYear: new Date().getFullYear(),
    selectedMonth: new Date().getMonth() + 1, // 1..12

    transactions: [],
    categories: [],
    payments: [],

    // 新增表單狀態
    entryType: 'expense',
    entryCategory: '',
    entryPayment: '',

    // 編輯彈窗狀態
    editType: 'expense',
    editCategory: '',
    editPayment: '',

    // 圖表與設定狀態
    pieType: 'expense',
    manageCatType: 'expense',
    charts: {
      pie: null,
      trend: null
    }
  };

  /* ================= 工具函式 ================= */

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toDateStr(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function getTodayStr() {
    return toDateStr(new Date());
  }

  function getYesterdayStr() {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return toDateStr(d);
  }

  function formatNT(num) {
    const absVal = Math.abs(Number(num) || 0);
    const formatted = absVal.toLocaleString('zh-TW', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    });
    return `NT$ ${formatted}`;
  }

  function formatSignedNT(num) {
    const n = Number(num) || 0;
    if (n < 0) return `-${formatNT(Math.abs(n))}`;
    return formatNT(n);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function hexToRgba(hex, alpha) {
    const clean = String(hex || '#D9725B').replace('#', '');
    if (clean.length !== 6) return `rgba(217, 114, 91, ${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function generateLocalId() {
    return `tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function getSelectedYearMonthKey() {
    return `${state.selectedYear}-${pad2(state.selectedMonth)}`;
  }

  function getMonthTransactions(year = state.selectedYear, month = state.selectedMonth) {
    const ym = `${year}-${pad2(month)}`;
    return state.transactions
      .filter((tx) => String(tx.date || '').startsWith(ym))
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      });
  }

  function findCategoryMeta(name, type) {
    const exact = state.categories.find((c) => c.name === name && (!type || c.type === type));
    if (exact) return exact;
    const byName = state.categories.find((c) => c.name === name);
    if (byName) return byName;
    return {
      type: type || 'expense',
      name: name || '其他',
      icon: type === 'income' ? '💰' : '🏷️',
      color: type === 'income' ? '#588A78' : '#D9725B'
    };
  }

  function findPaymentMeta(name) {
    return state.payments.find((p) => p.name === name) || { name: name || '現金', icon: '💳' };
  }

  function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(-6px)';
      el.style.transition = 'all 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 2800);
  }

  function setLoading(show, text = '正在同步試算表...') {
    const overlay = document.getElementById('loadingOverlay');
    const label = document.getElementById('loadingText');
    label.textContent = text;
    overlay.classList.toggle('hidden', !show);
  }

  /* ================= 試玩範例資料 ================= */

  function createSeedDemoData() {
    const now = new Date();
    const txs = [];

    const makeDate = (monthOffset, day) => {
      const d = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
      const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      const safeDay = Math.min(day, maxDay);
      return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(safeDay)}`;
    };

    // 本月細膩範例
    const todayDay = now.getDate();
    const samplesThisMonth = [
      { day: Math.max(1, todayDay), type: 'expense', category: '飲食', payment: 'LINE Pay', amount: 185, note: '午餐牛肉麵＋小菜' },
      { day: Math.max(1, todayDay), type: 'expense', category: '飲料點心', payment: '悠遊卡', amount: 65, note: '下午茶燕麥拿鐵' },
      { day: Math.max(1, todayDay - 1), type: 'expense', category: '交通', payment: '悠遊卡', amount: 120, note: '捷運通勤儲值' },
      { day: Math.max(1, todayDay - 1), type: 'expense', category: '生活日用', payment: '信用卡', amount: 430, note: '全聯採買水果與衛生紙' },
      { day: Math.max(1, todayDay - 2), type: 'expense', category: '娛樂', payment: '信用卡', amount: 520, note: '週末看電影與爆米花' },
      { day: Math.max(1, todayDay - 3), type: 'expense', category: '飲食', payment: '現金', amount: 340, note: '下班跟朋友吃拉麵' },
      { day: Math.max(1, todayDay - 4), type: 'expense', category: '購物', payment: '信用卡', amount: 1280, note: '文具手帳貼紙與新外套' },
      { day: Math.max(1, todayDay - 5), type: 'expense', category: '帳單水電', payment: '銀行轉帳', amount: 990, note: '手機電信費與網路費' },
      { day: 5, type: 'income', category: '薪資', payment: '銀行轉帳', amount: 46000, note: '本月薪資入帳' },
      { day: Math.min(10, todayDay), type: 'income', category: '投資理財', payment: '銀行轉帳', amount: 1850, note: 'ETF 季配息' }
    ];

    samplesThisMonth.forEach((item, i) => {
      txs.push({
        id: `demo_cur_${i}`,
        date: makeDate(0, item.day),
        type: item.type,
        category: item.category,
        payment: item.payment,
        amount: item.amount,
        note: item.note,
        createdAt: `${makeDate(0, item.day)} 12:${pad2(10 + i)}:00`
      });
    });

    // 過去 5 個月資料（讓近 6 個月趨勢圖立刻有感）
    const pastMonths = [
      { offset: -1, income: 48500, expenses: [ ['飲食', 6800, '信用卡'], ['交通', 1800, '悠遊卡'], ['購物', 4200, '信用卡'], ['帳單水電', 2600, '銀行轉帳'], ['娛樂', 2100, 'LINE Pay'], ['生活日用', 1950, '現金'] ] },
      { offset: -2, income: 46000, expenses: [ ['飲食', 7200, 'LINE Pay'], ['飲料點心', 1450, '現金'], ['交通', 1600, '悠遊卡'], ['購物', 3100, '信用卡'], ['帳單水電', 2400, '銀行轉帳'], ['醫療保健', 850, '現金'] ] },
      { offset: -3, income: 51000, expenses: [ ['飲食', 6400, 'LINE Pay'], ['交通', 2100, '悠遊卡'], ['購物', 5600, '信用卡'], ['娛樂', 3200, '信用卡'], ['帳單水電', 2500, '銀行轉帳'] ] },
      { offset: -4, income: 46000, expenses: [ ['飲食', 6900, '現金'], ['飲料點心', 1200, 'LINE Pay'], ['交通', 1750, '悠遊卡'], ['生活日用', 2300, '信用卡'], ['帳單水電', 2800, '銀行轉帳'] ] },
      { offset: -5, income: 47200, expenses: [ ['飲食', 6100, 'LINE Pay'], ['交通', 1500, '悠遊卡'], ['購物', 2800, '信用卡'], ['娛樂', 1900, '街口支付'], ['帳單水電', 2350, '銀行轉帳'] ] }
    ];

    pastMonths.forEach((m, mi) => {
      txs.push({
        id: `demo_past_inc_${mi}`,
        date: makeDate(m.offset, 5),
        type: 'income',
        category: '薪資',
        payment: '銀行轉帳',
        amount: m.income,
        note: '月薪入帳',
        createdAt: `${makeDate(m.offset, 5)} 09:00:00`
      });

      m.expenses.forEach(([cat, amt, pay], ei) => {
        txs.push({
          id: `demo_past_exp_${mi}_${ei}`,
          date: makeDate(m.offset, 8 + ei * 3),
          type: 'expense',
          category: cat,
          payment: pay,
          amount: amt,
          note: `${cat}月結範例支出`,
          createdAt: `${makeDate(m.offset, 8 + ei * 3)} 18:00:00`
        });
      });
    });

    return {
      transactions: txs,
      categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
      payments: DEFAULT_PAYMENTS.map((p) => ({ ...p }))
    };
  }

  function loadDemoData() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.DEMO_DATA);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.transactions)) {
          state.transactions = parsed.transactions;
          state.categories = parsed.categories?.length ? parsed.categories : DEFAULT_CATEGORIES.map((c) => ({ ...c }));
          state.payments = parsed.payments?.length ? parsed.payments : DEFAULT_PAYMENTS.map((p) => ({ ...p }));
          return;
        }
      }
    } catch (_) {
      // 忽略損壞資料，重新產生
    }

    const seed = createSeedDemoData();
    state.transactions = seed.transactions;
    state.categories = seed.categories;
    state.payments = seed.payments;
    saveDemoData();
  }

  function saveDemoData() {
    localStorage.setItem(STORAGE_KEYS.DEMO_DATA, JSON.stringify({
      transactions: state.transactions,
      categories: state.categories,
      payments: state.payments
    }));
  }

  /* ================= Google Apps Script API ================= */

  function isValidGasUrl(url) {
    return /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec(\?.*)?$/.test(String(url || '').trim());
  }

  async function gasGet(action = 'getAll', urlOverride = null) {
    const baseUrl = (urlOverride || state.gasUrl).trim();
    const sep = baseUrl.includes('?') ? '&' : '?';
    const resp = await fetch(`${baseUrl}${sep}action=${encodeURIComponent(action)}&_t=${Date.now()}`, {
      method: 'GET',
      redirect: 'follow'
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    if (!data.ok) throw new Error(data.error || '試算表回傳錯誤');
    return data;
  }

  async function gasPost(payload) {
    const resp = await fetch(state.gasUrl.trim(), {
      method: 'POST',
      redirect: 'follow',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify(payload)
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    if (!data.ok) throw new Error(data.error || '寫入試算表失敗');
    return data;
  }

  async function syncFromGas(silent = false) {
    if (!state.gasUrl) return;
    const refreshBtn = document.getElementById('refreshBtn');
    refreshBtn.classList.add('spinning');
    if (!silent) setLoading(true, '正在讀取 Google 試算表...');

    try {
      const data = await gasGet('getAll');
      state.mode = 'gas';
      state.spreadsheetName = data.spreadsheetName || 'Google 試算表';
      localStorage.setItem(STORAGE_KEYS.SHEET_NAME, state.spreadsheetName);

      state.transactions = Array.isArray(data.transactions) ? data.transactions : [];
      state.categories = data.categories?.length ? data.categories : DEFAULT_CATEGORIES.map((c) => ({ ...c }));
      state.payments = data.payments?.length ? data.payments : DEFAULT_PAYMENTS.map((p) => ({ ...p }));

      ensureValidSelections();
      renderAll();
      if (!silent) showToast(`已同步「${state.spreadsheetName}」（共 ${state.transactions.length} 筆）`, 'success');
    } catch (err) {
      console.error(err);
      showToast(`同步失敗：${err.message}`, 'error');
    } finally {
      refreshBtn.classList.remove('spinning');
      if (!silent) setLoading(false);
    }
  }

  /* ================= 狀態選取防呆 ================= */

  function ensureValidSelections() {
    const cats = state.categories.filter((c) => c.type === state.entryType);
    if (!cats.some((c) => c.name === state.entryCategory)) {
      state.entryCategory = cats[0]?.name || '';
    }
    if (!state.payments.some((p) => p.name === state.entryPayment)) {
      state.entryPayment = state.payments[0]?.name || '';
    }
  }

  /* ================= 畫面渲染 ================= */

  function renderAll() {
    renderConnectionStatus();
    renderMonthLabel();
    renderMiniSummary();
    renderEntryFormPills();
    renderRecentList();
    renderFilterDropdowns();
    renderLedger();
    renderSettingsLists();

    if (state.activeTab === 'overview') {
      renderOverview();
    }
  }

  function renderConnectionStatus() {
    const badge = document.getElementById('connectionBadge');
    const label = document.getElementById('connectionLabel');
    const demoBanner = document.getElementById('demoBanner');
    const settingsStatus = document.getElementById('settingsStatusText');
    const gasInput = document.getElementById('gasUrlInput');

    if (state.mode === 'gas' && state.gasUrl) {
      badge.className = 'status-pill status-connected';
      label.textContent = state.spreadsheetName ? `已連線 · ${state.spreadsheetName}` : '已連線試算表';
      demoBanner.classList.add('hidden');
      settingsStatus.textContent = `已連線：${state.spreadsheetName || 'Google 試算表'}`;
      settingsStatus.className = 'badge-pill connected';
      if (document.activeElement !== gasInput) gasInput.value = state.gasUrl;
    } else {
      badge.className = 'status-pill status-demo';
      label.textContent = '試玩模式';
      demoBanner.classList.remove('hidden');
      settingsStatus.textContent = '目前為本機試玩模式';
      settingsStatus.className = 'badge-pill';
    }
  }

  function renderMonthLabel() {
    const label = document.getElementById('currentMonthLabel');
    const todayBtn = document.getElementById('todayMonthBtn');
    label.textContent = `${state.selectedYear} 年 ${state.selectedMonth} 月`;

    const now = new Date();
    const isCurrentMonth = state.selectedYear === now.getFullYear() && state.selectedMonth === now.getMonth() + 1;
    todayBtn.classList.toggle('hidden', isCurrentMonth);
  }

  function renderMiniSummary() {
    const txs = getMonthTransactions();
    let expense = 0;
    let income = 0;
    txs.forEach((tx) => {
      if (tx.type === 'income') income += Number(tx.amount) || 0;
      else expense += Number(tx.amount) || 0;
    });
    const balance = income - expense;

    document.getElementById('miniExpense').textContent = formatNT(expense);
    document.getElementById('miniIncome').textContent = formatNT(income);
    document.getElementById('miniBalance').textContent = formatSignedNT(balance);
  }

  function renderEntryFormPills() {
    ensureValidSelections();

    // 收支按鈕樣式
    document.querySelectorAll('#tab-entry .type-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.type === state.entryType);
    });
    document.querySelector('#tab-entry .amount-box').classList.toggle('income-mode', state.entryType === 'income');
    const submitBtn = document.getElementById('entrySubmitBtn');
    submitBtn.classList.toggle('income-btn', state.entryType === 'income');
    submitBtn.querySelector('span').textContent = state.entryType === 'income' ? '記下一筆收入' : '記下一筆支出';

    // 分類膠囊
    const catGrid = document.getElementById('entryCategoryGrid');
    const cats = state.categories.filter((c) => c.type === state.entryType);
    catGrid.innerHTML = cats.map((cat) => {
      const active = cat.name === state.entryCategory;
      const style = active
        ? `--pill-color:${cat.color};--pill-bg:${hexToRgba(cat.color, 0.14)};`
        : '';
      return `
        <button type="button" class="choice-pill ${active ? 'active' : ''}" data-cat="${escapeHtml(cat.name)}" style="${style}">
          <span class="emoji">${escapeHtml(cat.icon)}</span>
          <span>${escapeHtml(cat.name)}</span>
        </button>
      `;
    }).join('');

    // 支付方式膠囊
    const payGrid = document.getElementById('entryPaymentGrid');
    payGrid.innerHTML = state.payments.map((pay) => {
      const active = pay.name === state.entryPayment;
      const style = active ? '--pill-color:#9D7D62;--pill-bg:#F5ECE0;' : '';
      return `
        <button type="button" class="choice-pill ${active ? 'active' : ''}" data-pay="${escapeHtml(pay.name)}" style="${style}">
          <span class="emoji">${escapeHtml(pay.icon)}</span>
          <span>${escapeHtml(pay.name)}</span>
        </button>
      `;
    }).join('');
  }

  function createTxItemHtml(tx, showDate = true) {
    const cat = findCategoryMeta(tx.category, tx.type);
    const pay = findPaymentMeta(tx.payment);
    const sign = tx.type === 'income' ? '+' : '-';
    const dateLabel = showDate ? `${tx.date.slice(5).replace('-', '/')} · ` : '';
    const noteText = tx.note ? escapeHtml(tx.note) : (tx.type === 'income' ? '收入紀錄' : '日常支出');

    return `
      <div class="tx-item" data-tx-id="${escapeHtml(tx.id)}" role="button" tabindex="0" title="點擊編輯或刪除">
        <div class="tx-left">
          <div class="tx-avatar" style="background:${hexToRgba(cat.color, 0.18)}">${escapeHtml(cat.icon)}</div>
          <div class="tx-info">
            <div class="tx-title-row">
              <span class="tx-cat">${escapeHtml(tx.category)}</span>
              <span class="tx-pay-tag">${escapeHtml(pay.icon)} ${escapeHtml(tx.payment)}</span>
            </div>
            <div class="tx-meta">${dateLabel}${noteText}</div>
          </div>
        </div>
        <div class="tx-amount ${tx.type}">${sign}${formatNT(tx.amount)}</div>
      </div>
    `;
  }

  function renderRecentList() {
    const container = document.getElementById('recentList');
    const recent = [...state.transactions]
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      })
      .slice(0, 7);

    if (!recent.length) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">🌿</div>
          <p>還沒有任何紀錄，從左邊寫下第一筆吧！</p>
        </div>
      `;
      return;
    }

    container.innerHTML = recent.map((tx) => createTxItemHtml(tx, true)).join('');
  }

  /* ================= 月度總覽與圖表 ================= */

  function renderOverview() {
    const txs = getMonthTransactions();
    let totalExpense = 0;
    let totalIncome = 0;
    let incomeCount = 0;

    txs.forEach((tx) => {
      const amt = Number(tx.amount) || 0;
      if (tx.type === 'income') {
        totalIncome += amt;
        incomeCount++;
      } else {
        totalExpense += amt;
      }
    });

    const balance = totalIncome - totalExpense;
    const now = new Date();
    const isCurrentMonth = state.selectedYear === now.getFullYear() && state.selectedMonth === now.getMonth() + 1;
    const daysElapsed = isCurrentMonth
      ? now.getDate()
      : new Date(state.selectedYear, state.selectedMonth, 0).getDate();
    const dailyAvg = daysElapsed > 0 ? totalExpense / daysElapsed : 0;

    document.getElementById('kpiExpense').textContent = formatNT(totalExpense);
    document.getElementById('kpiDailyAvg').textContent = `日均支出 ${formatNT(Math.round(dailyAvg))}`;
    document.getElementById('kpiIncome').textContent = formatNT(totalIncome);
    document.getElementById('kpiIncomeCount').textContent = `共 ${incomeCount} 筆收入`;
    document.getElementById('kpiBalance').textContent = formatSignedNT(balance);

    const savingsRateEl = document.getElementById('kpiSavingsRate');
    if (totalIncome > 0) {
      const rate = Math.round((balance / totalIncome) * 100);
      savingsRateEl.textContent = `本月儲蓄率 ${rate}%`;
    } else {
      savingsRateEl.textContent = '尚無收入基準';
    }

    renderCategoryPie(txs);
    renderPaymentBreakdown(txs);
    renderMonthlyTrend();
  }

  function renderCategoryPie(monthTxs) {
    const targetType = state.pieType;
    document.querySelectorAll('[data-pie-type]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.pieType === targetType);
    });

    const filtered = monthTxs.filter((tx) => tx.type === targetType);
    const map = new Map();
    let total = 0;

    filtered.forEach((tx) => {
      const amt = Number(tx.amount) || 0;
      total += amt;
      map.set(tx.category, (map.get(tx.category) || 0) + amt);
    });

    const sorted = [...map.entries()]
      .map(([name, amount]) => {
        const meta = findCategoryMeta(name, targetType);
        return {
          name,
          amount,
          icon: meta.icon,
          color: meta.color,
          percent: total > 0 ? (amount / total) * 100 : 0
        };
      })
      .sort((a, b) => b.amount - a.amount);

    document.getElementById('donutCenterLabel').textContent = targetType === 'income' ? '本月收入' : '本月支出';
    document.getElementById('donutCenterValue').textContent = formatNT(total);

    const listEl = document.getElementById('categoryBreakdownList');
    if (!sorted.length) {
      listEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">🫧</div>
          <p>這個月還沒有${targetType === 'income' ? '收入' : '支出'}資料</p>
        </div>
      `;
    } else {
      listEl.innerHTML = sorted.map((item) => `
        <div class="breakdown-row">
          <div class="breakdown-top">
            <span class="breakdown-name">
              <span>${escapeHtml(item.icon)}</span>
              <span>${escapeHtml(item.name)}</span>
            </span>
            <span class="breakdown-nums">
              <strong>${formatNT(item.amount)}</strong>
              <span>${item.percent.toFixed(1)}%</span>
            </span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${Math.max(item.percent, 2)}%;background:${item.color}"></div>
          </div>
        </div>
      `).join('');
    }

    // Chart.js 圓餅圖
    if (typeof Chart === 'undefined') return;
    const ctx = document.getElementById('categoryPieChart');
    if (state.charts.pie) {
      state.charts.pie.destroy();
      state.charts.pie = null;
    }

    const hasData = sorted.length > 0;
    state.charts.pie = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: hasData ? sorted.map((s) => `${s.icon} ${s.name}`) : ['尚無資料'],
        datasets: [{
          data: hasData ? sorted.map((s) => s.amount) : [1],
          backgroundColor: hasData ? sorted.map((s) => s.color) : ['#EFE7DC'],
          borderColor: '#FFFDF9',
          borderWidth: 3,
          hoverOffset: hasData ? 6 : 0
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '68%',
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: hasData,
            backgroundColor: '#463A31',
            padding: 10,
            cornerRadius: 10,
            callbacks: {
              label(context) {
                const val = context.parsed || 0;
                const pct = total > 0 ? ((val / total) * 100).toFixed(1) : '0.0';
                return ` ${formatNT(val)} (${pct}%)`;
              }
            }
          }
        }
      }
    });
  }

  function renderPaymentBreakdown(monthTxs) {
    const container = document.getElementById('paymentBreakdownList');
    const expenses = monthTxs.filter((tx) => tx.type === 'expense');
    const map = new Map();
    let total = 0;

    expenses.forEach((tx) => {
      const amt = Number(tx.amount) || 0;
      total += amt;
      map.set(tx.payment, (map.get(tx.payment) || 0) + amt);
    });

    const sorted = [...map.entries()]
      .map(([name, amount]) => {
        const meta = findPaymentMeta(name);
        return {
          name,
          icon: meta.icon,
          amount,
          percent: total > 0 ? (amount / total) * 100 : 0
        };
      })
      .sort((a, b) => b.amount - a.amount);

    if (!sorted.length) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">💳</div>
          <p>尚無本月支出支付紀錄</p>
        </div>
      `;
      return;
    }

    const palette = ['#D9725B', '#E2A857', '#588A78', '#6D9DC5', '#B388EB', '#B5A397'];
    container.innerHTML = sorted.map((item, idx) => `
      <div class="breakdown-row">
        <div class="breakdown-top">
          <span class="breakdown-name">
            <span>${escapeHtml(item.icon)}</span>
            <span>${escapeHtml(item.name)}</span>
          </span>
          <span class="breakdown-nums">
            <strong>${formatNT(item.amount)}</strong>
            <span>${item.percent.toFixed(1)}%</span>
          </span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${Math.max(item.percent, 2)}%;background:${palette[idx % palette.length]}"></div>
        </div>
      </div>
    `).join('');
  }

  function renderMonthlyTrend() {
    if (typeof Chart === 'undefined') return;
    const ctx = document.getElementById('monthlyTrendChart');
    if (state.charts.trend) {
      state.charts.trend.destroy();
      state.charts.trend = null;
    }

    const labels = [];
    const expenseSeries = [];
    const incomeSeries = [];
    const balanceSeries = [];

    for (let i = 5; i >= 0; i--) {
      const d = new Date(state.selectedYear, state.selectedMonth - 1 - i, 1);
      const y = d.getFullYear();
      const m = d.getMonth() + 1;
      const txs = getMonthTransactions(y, m);
      let exp = 0;
      let inc = 0;
      txs.forEach((tx) => {
        if (tx.type === 'income') inc += Number(tx.amount) || 0;
        else exp += Number(tx.amount) || 0;
      });
      labels.push(`${m}月`);
      expenseSeries.push(exp);
      incomeSeries.push(inc);
      balanceSeries.push(inc - exp);
    }

    state.charts.trend = new Chart(ctx, {
      data: {
        labels,
        datasets: [
          {
            type: 'bar',
            label: '收入',
            data: incomeSeries,
            backgroundColor: 'rgba(88, 138, 120, 0.78)',
            borderRadius: 8,
            maxBarThickness: 28
          },
          {
            type: 'bar',
            label: '支出',
            data: expenseSeries,
            backgroundColor: 'rgba(217, 114, 91, 0.82)',
            borderRadius: 8,
            maxBarThickness: 28
          },
          {
            type: 'line',
            label: '結餘',
            data: balanceSeries,
            borderColor: '#D99B43',
            backgroundColor: '#D99B43',
            borderWidth: 2.5,
            tension: 0.32,
            pointRadius: 4,
            pointHoverRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#463A31',
            padding: 10,
            cornerRadius: 10,
            callbacks: {
              label(context) {
                return ` ${context.dataset.label}：${formatSignedNT(context.parsed.y)}`;
              }
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: '#847568', font: { size: 12, weight: '600' } }
          },
          y: {
            grid: { color: 'rgba(217, 203, 184, 0.45)', drawBorder: false },
            ticks: {
              color: '#847568',
              font: { size: 11 },
              callback(value) {
                if (Math.abs(value) >= 10000) return `${(value / 10000).toFixed(1)}萬`;
                return value.toLocaleString('zh-TW');
              }
            }
          }
        }
      }
    });
  }

  /* ================= 明細頁篩選與列表 ================= */

  function renderFilterDropdowns() {
    const catSelect = document.getElementById('filterCategory');
    const paySelect = document.getElementById('filterPayment');
    const prevCat = catSelect.value;
    const prevPay = paySelect.value;

    const uniqueCats = [...new Set([
      ...state.categories.map((c) => c.name),
      ...state.transactions.map((t) => t.category)
    ])].filter(Boolean);

    catSelect.innerHTML = `<option value="all">全部分類</option>` + uniqueCats
      .map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`)
      .join('');
    if (uniqueCats.includes(prevCat)) catSelect.value = prevCat;

    const uniquePays = [...new Set([
      ...state.payments.map((p) => p.name),
      ...state.transactions.map((t) => t.payment)
    ])].filter(Boolean);

    paySelect.innerHTML = `<option value="all">全部支付</option>` + uniquePays
      .map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`)
      .join('');
    if (uniquePays.includes(prevPay)) paySelect.value = prevPay;
  }

  function getFilteredMonthTransactions() {
    const monthTxs = getMonthTransactions();
    const query = document.getElementById('ledgerSearch').value.trim().toLowerCase();
    const typeFilter = document.getElementById('filterType').value;
    const catFilter = document.getElementById('filterCategory').value;
    const payFilter = document.getElementById('filterPayment').value;

    return monthTxs.filter((tx) => {
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
      if (catFilter !== 'all' && tx.category !== catFilter) return false;
      if (payFilter !== 'all' && tx.payment !== payFilter) return false;
      if (query) {
        const hay = `${tx.category} ${tx.payment} ${tx.note} ${tx.amount}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }

  function renderLedger() {
    const list = getFilteredMonthTransactions();
    const strip = document.getElementById('ledgerSummaryStrip');
    const groupsEl = document.getElementById('ledgerGroups');

    let exp = 0;
    let inc = 0;
    list.forEach((tx) => {
      if (tx.type === 'income') inc += Number(tx.amount) || 0;
      else exp += Number(tx.amount) || 0;
    });

    strip.innerHTML = `
      <span>共 <strong>${list.length}</strong> 筆明細</span>
      <span>支出 <strong style="color:var(--expense-dark)">${formatNT(exp)}</strong></span>
      <span>收入 <strong style="color:var(--income-dark)">${formatNT(inc)}</strong></span>
      <span>淨額 <strong>${formatSignedNT(inc - exp)}</strong></span>
    `;

    if (!list.length) {
      groupsEl.innerHTML = `
        <div class="journal-card">
          <div class="empty-state">
            <div class="empty-state-icon">📖</div>
            <p>這個月份目前沒有符合條件的收支明細</p>
          </div>
        </div>
      `;
      return;
    }

    const byDate = new Map();
    list.forEach((tx) => {
      if (!byDate.has(tx.date)) byDate.set(tx.date, []);
      byDate.get(tx.date).push(tx);
    });

    groupsEl.innerHTML = [...byDate.entries()].map(([dateStr, items]) => {
      const [y, m, d] = dateStr.split('-').map(Number);
      const weekday = WEEKDAYS[new Date(y, m - 1, d).getDay()] || '';
      let dayExp = 0;
      let dayInc = 0;
      items.forEach((tx) => {
        if (tx.type === 'income') dayInc += Number(tx.amount) || 0;
        else dayExp += Number(tx.amount) || 0;
      });

      const subParts = [];
      if (dayExp > 0) subParts.push(`支 ${formatNT(dayExp)}`);
      if (dayInc > 0) subParts.push(`收 ${formatNT(dayInc)}`);

      return `
        <div class="day-group">
          <div class="day-header">
            <span class="day-date">${m} 月 ${d} 日（${weekday}）</span>
            <span class="day-subtotal">${subParts.join(' · ')}</span>
          </div>
          <div class="day-items">
            ${items.map((tx) => createTxItemHtml(tx, false)).join('')}
          </div>
        </div>
      `;
    }).join('');
  }

  /* ================= 設定頁：分類與支付管理 ================= */

  function renderSettingsLists() {
    document.querySelectorAll('[data-manage-cat]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.manageCat === state.manageCatType);
    });

    const catListEl = document.getElementById('manageCategoryList');
    const cats = state.categories.filter((c) => c.type === state.manageCatType);
    catListEl.innerHTML = cats.map((cat) => `
      <span class="manage-chip">
        <span class="manage-color-dot" style="background:${escapeHtml(cat.color)}"></span>
        <span>${escapeHtml(cat.icon)} ${escapeHtml(cat.name)}</span>
        <button type="button" class="chip-del-btn" data-del-cat="${escapeHtml(cat.name)}" data-del-cat-type="${cat.type}" title="移除分類">×</button>
      </span>
    `).join('');

    const payListEl = document.getElementById('managePaymentList');
    payListEl.innerHTML = state.payments.map((pay) => `
      <span class="manage-chip">
        <span>${escapeHtml(pay.icon)} ${escapeHtml(pay.name)}</span>
        <button type="button" class="chip-del-btn" data-del-pay="${escapeHtml(pay.name)}" title="移除支付方式">×</button>
      </span>
    `).join('');
  }

  /* ================= CRUD 操作 ================= */

  async function handleAddTransaction(e) {
    e.preventDefault();
    const amountInput = document.getElementById('entryAmount');
    const dateInput = document.getElementById('entryDate');
    const noteInput = document.getElementById('entryNote');

    const amount = Number(amountInput.value);
    if (!amount || amount <= 0) {
      showToast('請輸入大於 0 的金額喔！', 'error');
      amountInput.focus();
      return;
    }
    if (!state.entryCategory) {
      showToast('請選擇一個分類', 'error');
      return;
    }

    const txData = {
      id: generateLocalId(),
      date: dateInput.value || getTodayStr(),
      type: state.entryType,
      category: state.entryCategory,
      payment: state.entryPayment || '現金',
      amount: Math.round(amount * 100) / 100,
      note: noteInput.value.trim(),
      createdAt: new Date().toISOString()
    };

    const submitBtn = document.getElementById('entrySubmitBtn');
    submitBtn.disabled = true;

    try {
      if (state.mode === 'gas') {
        setLoading(true, '正在寫入 Google 試算表...');
        const res = await gasPost({ action: 'addTransaction', data: txData });
        state.transactions.push(res.transaction || txData);
      } else {
        state.transactions.push(txData);
        saveDemoData();
      }

      // 切換檢視月份至剛記帳的月份（讓小結與明細同步反映）
      const [y, m] = txData.date.split('-').map(Number);
      if (y && m) {
        state.selectedYear = y;
        state.selectedMonth = m;
      }

      amountInput.value = '';
      noteInput.value = '';
      renderAll();
      showToast(`已記下：${txData.category} ${formatNT(txData.amount)}`, 'success');
    } catch (err) {
      console.error(err);
      showToast(`儲存失敗：${err.message}`, 'error');
    } finally {
      submitBtn.disabled = false;
      setLoading(false);
    }
  }

  function openEditModal(txId) {
    const tx = state.transactions.find((t) => t.id === txId);
    if (!tx) return;

    document.getElementById('editId').value = tx.id;
    document.getElementById('editAmount').value = tx.amount;
    document.getElementById('editDate').value = tx.date;
    document.getElementById('editNote').value = tx.note || '';

    state.editType = tx.type;
    state.editCategory = tx.category;
    state.editPayment = tx.payment;

    renderEditModalPills();
    document.getElementById('editModal').classList.remove('hidden');
  }

  function closeEditModal() {
    document.getElementById('editModal').classList.add('hidden');
  }

  function renderEditModalPills() {
    document.querySelectorAll('[data-edit-type]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.editType === state.editType);
    });

    const cats = state.categories.filter((c) => c.type === state.editType);
    if (!cats.some((c) => c.name === state.editCategory) && cats.length) {
      state.editCategory = cats[0].name;
    }

    document.getElementById('editCategoryGrid').innerHTML = cats.map((cat) => {
      const active = cat.name === state.editCategory;
      const style = active ? `--pill-color:${cat.color};--pill-bg:${hexToRgba(cat.color, 0.14)};` : '';
      return `
        <button type="button" class="choice-pill ${active ? 'active' : ''}" data-edit-cat="${escapeHtml(cat.name)}" style="${style}">
          <span class="emoji">${escapeHtml(cat.icon)}</span>
          <span>${escapeHtml(cat.name)}</span>
        </button>
      `;
    }).join('');

    document.getElementById('editPaymentGrid').innerHTML = state.payments.map((pay) => {
      const active = pay.name === state.editPayment;
      const style = active ? '--pill-color:#9D7D62;--pill-bg:#F5ECE0;' : '';
      return `
        <button type="button" class="choice-pill ${active ? 'active' : ''}" data-edit-pay="${escapeHtml(pay.name)}" style="${style}">
          <span class="emoji">${escapeHtml(pay.icon)}</span>
          <span>${escapeHtml(pay.name)}</span>
        </button>
      `;
    }).join('');
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    const id = document.getElementById('editId').value;
    const amount = Number(document.getElementById('editAmount').value);
    const date = document.getElementById('editDate').value;
    const note = document.getElementById('editNote').value.trim();

    if (!amount || amount <= 0) {
      showToast('金額必須大於 0', 'error');
      return;
    }

    const updated = {
      id,
      date,
      type: state.editType,
      category: state.editCategory,
      payment: state.editPayment,
      amount: Math.round(amount * 100) / 100,
      note
    };

    try {
      if (state.mode === 'gas') {
        setLoading(true, '正在更新試算表紀錄...');
        const res = await gasPost({ action: 'updateTransaction', data: updated });
        const idx = state.transactions.findIndex((t) => t.id === id);
        if (idx !== -1) state.transactions[idx] = res.transaction || { ...state.transactions[idx], ...updated };
      } else {
        const idx = state.transactions.findIndex((t) => t.id === id);
        if (idx !== -1) state.transactions[idx] = { ...state.transactions[idx], ...updated };
        saveDemoData();
      }

      closeEditModal();
      renderAll();
      showToast('已更新這筆紀錄', 'success');
    } catch (err) {
      console.error(err);
      showToast(`更新失敗：${err.message}`, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function handleDeleteTransaction() {
    const id = document.getElementById('editId').value;
    if (!id) return;
    if (!confirm('確定要刪除這筆明細嗎？刪除後無法復原喔。')) return;

    try {
      if (state.mode === 'gas') {
        setLoading(true, '正在從試算表刪除...');
        await gasPost({ action: 'deleteTransaction', id });
      }
      state.transactions = state.transactions.filter((t) => t.id !== id);
      if (state.mode === 'demo') saveDemoData();

      closeEditModal();
      renderAll();
      showToast('已刪除該筆明細', 'success');
    } catch (err) {
      console.error(err);
      showToast(`刪除失敗：${err.message}`, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function persistCategories(nextCategories, successMsg) {
    try {
      if (state.mode === 'gas') {
        setLoading(true, '正在同步分類至試算表...');
        const res = await gasPost({ action: 'saveCategories', data: nextCategories });
        state.categories = res.categories || nextCategories;
      } else {
        state.categories = nextCategories;
        saveDemoData();
      }
      ensureValidSelections();
      renderAll();
      showToast(successMsg, 'success');
    } catch (err) {
      console.error(err);
      showToast(`分類同步失敗：${err.message}`, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function persistPayments(nextPayments, successMsg) {
    try {
      if (state.mode === 'gas') {
        setLoading(true, '正在同步支付方式至試算表...');
        const res = await gasPost({ action: 'savePayments', data: nextPayments });
        state.payments = res.payments || nextPayments;
      } else {
        state.payments = nextPayments;
        saveDemoData();
      }
      ensureValidSelections();
      renderAll();
      showToast(successMsg, 'success');
    } catch (err) {
      console.error(err);
      showToast(`支付方式同步失敗：${err.message}`, 'error');
    } finally {
      setLoading(false);
    }
  }

  /* ================= CSV 匯出 ================= */

  function exportFilteredCsv() {
    const list = getFilteredMonthTransactions();
    if (!list.length) {
      showToast('目前沒有可匯出的明細', 'error');
      return;
    }

    const headers = ['日期', '類型', '分類', '支付方式', '金額', '備註'];
    const csvEscape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = list.map((tx) => [
      tx.date,
      tx.type === 'income' ? '收入' : '支出',
      tx.category,
      tx.payment,
      tx.amount,
      tx.note || ''
    ].map(csvEscape).join(','));

    const bom = '\uFEFF';
    const blob = new Blob([bom + [headers.join(','), ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `日和手帳_${getSelectedYearMonthKey()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`已匯出 ${list.length} 筆明細`, 'success');
  }

  /* ================= 分頁切換與事件綁定 ================= */

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `tab-${tabName}`);
    });
    document.querySelectorAll('.nav-tab, .mobile-nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });

    if (tabName === 'overview') {
      renderOverview();
    } else if (tabName === 'ledger') {
      renderLedger();
    } else if (tabName === 'settings') {
      renderSettingsLists();
    }
  }

  function shiftMonth(delta) {
    const d = new Date(state.selectedYear, state.selectedMonth - 1 + delta, 1);
    state.selectedYear = d.getFullYear();
    state.selectedMonth = d.getMonth() + 1;
    renderAll();
  }

  function bindEvents() {
    // 分頁切換
    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.getElementById('connectionBadge').addEventListener('click', () => switchTab('settings'));
    document.getElementById('goConnectBtn').addEventListener('click', () => switchTab('settings'));
    document.getElementById('manageCatShortcut').addEventListener('click', () => switchTab('settings'));
    document.getElementById('viewAllLedgerBtn').addEventListener('click', () => switchTab('ledger'));

    // 重新整理按鈕
    document.getElementById('refreshBtn').addEventListener('click', () => {
      if (state.mode === 'gas' && state.gasUrl) {
        syncFromGas(false);
      } else {
        showToast('目前為試玩模式，連結試算表後可雲端同步', 'info');
      }
    });

    // 月份切換
    document.getElementById('prevMonthBtn').addEventListener('click', () => shiftMonth(-1));
    document.getElementById('nextMonthBtn').addEventListener('click', () => shiftMonth(1));
    document.getElementById('todayMonthBtn').addEventListener('click', () => {
      const now = new Date();
      state.selectedYear = now.getFullYear();
      state.selectedMonth = now.getMonth() + 1;
      renderAll();
    });

    // 新增表單：收支切換
    document.querySelectorAll('#tab-entry .type-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.entryType = btn.dataset.type;
        ensureValidSelections();
        renderEntryFormPills();
      });
    });

    // 快速金額累加與清除
    document.querySelectorAll('.quick-amounts .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = document.getElementById('entryAmount');
        const current = Number(input.value) || 0;
        input.value = current + Number(btn.dataset.add);
        input.focus();
      });
    });
    document.getElementById('clearAmountBtn').addEventListener('click', () => {
      const input = document.getElementById('entryAmount');
      input.value = '';
      input.focus();
    });

    // 日期快捷按鈕
    const dateInput = document.getElementById('entryDate');
    const todayBtn = document.getElementById('dateTodayBtn');
    const yestBtn = document.getElementById('dateYesterdayBtn');
    const syncDateQuickState = () => {
      todayBtn.classList.toggle('active', dateInput.value === getTodayStr());
      yestBtn.classList.toggle('active', dateInput.value === getYesterdayStr());
    };
    todayBtn.addEventListener('click', () => {
      dateInput.value = getTodayStr();
      syncDateQuickState();
    });
    yestBtn.addEventListener('click', () => {
      dateInput.value = getYesterdayStr();
      syncDateQuickState();
    });
    dateInput.addEventListener('change', syncDateQuickState);
    dateInput.value = getTodayStr();
    syncDateQuickState();

    // 新增表單：點選分類與支付
    document.getElementById('entryCategoryGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cat]');
      if (!btn) return;
      state.entryCategory = btn.dataset.cat;
      renderEntryFormPills();
    });

    document.getElementById('entryPaymentGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pay]');
      if (!btn) return;
      state.entryPayment = btn.dataset.pay;
      renderEntryFormPills();
    });

    // 送出記帳
    document.getElementById('entryForm').addEventListener('submit', handleAddTransaction);

    // 點擊任一筆明細開啟編輯彈窗（最近紀錄 + 收支明細頁）
    ['recentList', 'ledgerGroups'].forEach((id) => {
      document.getElementById(id).addEventListener('click', (e) => {
        const item = e.target.closest('[data-tx-id]');
        if (item) openEditModal(item.dataset.txId);
      });
    });

    // 編輯彈窗互動
    document.getElementById('closeModalBtn').addEventListener('click', closeEditModal);
    document.getElementById('editModal').addEventListener('click', (e) => {
      if (e.target.id === 'editModal') closeEditModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeEditModal();
    });

    document.querySelectorAll('[data-edit-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.editType = btn.dataset.editType;
        renderEditModalPills();
      });
    });
    document.getElementById('editCategoryGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-edit-cat]');
      if (!btn) return;
      state.editCategory = btn.dataset.editCat;
      renderEditModalPills();
    });
    document.getElementById('editPaymentGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-edit-pay]');
      if (!btn) return;
      state.editPayment = btn.dataset.editPay;
      renderEditModalPills();
    });
    document.getElementById('editForm').addEventListener('submit', handleSaveEdit);
    document.getElementById('deleteTxBtn').addEventListener('click', handleDeleteTransaction);

    // 圓餅圖支出/收入切換
    document.querySelectorAll('[data-pie-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.pieType = btn.dataset.pieType;
        renderCategoryPie(getMonthTransactions());
      });
    });

    // 明細篩選
    ['ledgerSearch', 'filterType', 'filterCategory', 'filterPayment'].forEach((id) => {
      document.getElementById(id).addEventListener('input', renderLedger);
      document.getElementById(id).addEventListener('change', renderLedger);
    });
    document.getElementById('exportCsvBtn').addEventListener('click', exportFilteredCsv);

    // 設定頁：連線 GAS
    document.getElementById('saveGasUrlBtn').addEventListener('click', async () => {
      const url = document.getElementById('gasUrlInput').value.trim();
      if (!isValidGasUrl(url)) {
        showToast('請輸入正確的 Apps Script 網址（https://script.google.com/macros/s/.../exec）', 'error');
        return;
      }

      setLoading(true, '正在測試 Google 試算表連線...');
      try {
        const res = await gasGet('ping', url);
        state.gasUrl = url;
        state.mode = 'gas';
        state.spreadsheetName = res.spreadsheetName || 'Google 試算表';
        localStorage.setItem(STORAGE_KEYS.GAS_URL, url);
        localStorage.setItem(STORAGE_KEYS.SHEET_NAME, state.spreadsheetName);
        showToast(`連線成功！試算表：${state.spreadsheetName}`, 'success');
        await syncFromGas(true);
      } catch (err) {
        console.error(err);
        showToast(`無法連線：${err.message}（請確認部署權限已設為「所有人」）`, 'error');
      } finally {
        setLoading(false);
      }
    });

    document.getElementById('syncNowBtn').addEventListener('click', () => {
      if (!state.gasUrl) {
        showToast('請先填入並儲存 Google Apps Script 網址', 'error');
        return;
      }
      syncFromGas(false);
    });

    document.getElementById('copyMagicLinkBtn').addEventListener('click', async () => {
      if (!state.gasUrl) {
        showToast('請先儲存 Google Apps Script 網址再複製連結', 'error');
        return;
      }
      const magicUrl = `${window.location.origin}${window.location.pathname}?api=${encodeURIComponent(state.gasUrl)}`;
      try {
        await navigator.clipboard.writeText(magicUrl);
        showToast('已複製快速同步連結！貼到手機瀏覽器打開即可自動連線', 'success');
      } catch (_) {
        prompt('請手動複製以下快速同步連結：', magicUrl);
      }
    });

    document.getElementById('disconnectGasBtn').addEventListener('click', () => {
      if (!state.gasUrl) {
        showToast('目前已經是試玩模式囉', 'info');
        return;
      }
      if (!confirm('確定要移除本機儲存的試算表網址並切換回試玩模式嗎？（不會刪除你試算表內的資料）')) return;
      localStorage.removeItem(STORAGE_KEYS.GAS_URL);
      localStorage.removeItem(STORAGE_KEYS.SHEET_NAME);
      state.gasUrl = '';
      state.spreadsheetName = '';
      state.mode = 'demo';
      document.getElementById('gasUrlInput').value = '';
      loadDemoData();
      ensureValidSelections();
      renderAll();
      showToast('已切換回試玩模式', 'info');
    });

    document.getElementById('resetDemoBtn').addEventListener('click', () => {
      if (state.mode === 'gas') {
        showToast('目前為試算表連線模式，如需重置試玩資料請先切回試玩模式', 'info');
        return;
      }
      const seed = createSeedDemoData();
      state.transactions = seed.transactions;
      state.categories = seed.categories;
      state.payments = seed.payments;
      saveDemoData();
      ensureValidSelections();
      renderAll();
      showToast('已重新載入試玩範例資料', 'success');
    });

    // 設定頁：管理分類
    document.querySelectorAll('[data-manage-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.manageCatType = btn.dataset.manageCat;
        renderSettingsLists();
      });
    });

    const emojiBox = document.getElementById('catEmojiSuggestions');
    emojiBox.innerHTML = EMOJI_PRESETS.map((em) => `<button type="button" class="emoji-pick" data-emoji="${em}">${em}</button>`).join('');
    emojiBox.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-emoji]');
      if (btn) document.getElementById('newCatIcon').value = btn.dataset.emoji;
    });

    document.getElementById('manageCategoryList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-del-cat]');
      if (!btn) return;
      const delName = btn.dataset.delCat;
      const delType = btn.dataset.delCatType;
      const sameType = state.categories.filter((c) => c.type === delType);
      if (sameType.length <= 1) {
        showToast('每種收支類型至少要保留 1 個分類喔！', 'error');
        return;
      }
      const next = state.categories.filter((c) => !(c.name === delName && c.type === delType));
      persistCategories(next, `已移除分類「${delName}」`);
    });

    document.getElementById('addCategoryForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const icon = document.getElementById('newCatIcon').value.trim() || '🏷️';
      const name = document.getElementById('newCatName').value.trim();
      const color = document.getElementById('newCatColor').value || '#E07A5F';
      if (!name) return;

      const exists = state.categories.some((c) => c.type === state.manageCatType && c.name === name);
      if (exists) {
        showToast(`分類「${name}」已經存在囉！`, 'error');
        return;
      }

      const next = [...state.categories, { type: state.manageCatType, name, icon, color }];
      document.getElementById('newCatName').value = '';
      persistCategories(next, `已新增分類「${icon} ${name}」`);
    });

    // 設定頁：管理支付方式
    document.getElementById('managePaymentList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-del-pay]');
      if (!btn) return;
      const delName = btn.dataset.delPay;
      if (state.payments.length <= 1) {
        showToast('至少要保留 1 種支付方式喔！', 'error');
        return;
      }
      const next = state.payments.filter((p) => p.name !== delName);
      persistPayments(next, `已移除支付方式「${delName}」`);
    });

    document.getElementById('addPaymentForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const icon = document.getElementById('newPayIcon').value.trim() || '💳';
      const name = document.getElementById('newPayName').value.trim();
      if (!name) return;

      if (state.payments.some((p) => p.name === name)) {
        showToast(`支付方式「${name}」已經存在囉！`, 'error');
        return;
      }

      const next = [...state.payments, { name, icon }];
      document.getElementById('newPayName').value = '';
      persistPayments(next, `已新增支付方式「${icon} ${name}」`);
    });
  }

  /* ================= 啟動初始化 ================= */

  async function init() {
    bindEvents();

    // 支援透過 ?api=<encoded_gas_url> 快速匯入設定（匯入後立刻清除網址列）
    const params = new URLSearchParams(window.location.search);
    const apiParam = params.get('api');
    if (apiParam && isValidGasUrl(apiParam)) {
      localStorage.setItem(STORAGE_KEYS.GAS_URL, apiParam.trim());
      window.history.replaceState({}, document.title, window.location.pathname);
      showToast('已自動套用快速同步連結！', 'success');
    }

    const savedUrl = localStorage.getItem(STORAGE_KEYS.GAS_URL) || '';
    if (savedUrl && isValidGasUrl(savedUrl)) {
      state.gasUrl = savedUrl;
      state.mode = 'gas';
      state.spreadsheetName = localStorage.getItem(STORAGE_KEYS.SHEET_NAME) || '';
      state.categories = DEFAULT_CATEGORIES.map((c) => ({ ...c }));
      state.payments = DEFAULT_PAYMENTS.map((p) => ({ ...p }));
      ensureValidSelections();
      renderAll();
      await syncFromGas(false);
    } else {
      state.mode = 'demo';
      loadDemoData();
      ensureValidSelections();
      renderAll();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
