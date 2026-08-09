/* ═══════════════════════════════════════════════════
   APP.JS — Main Orchestrator
   Navigation router, UI updater, event bus wiring,
   signal rendering, chart sync, alert rendering
   ═══════════════════════════════════════════════════ */

(function () {
  'use strict';

  // ── State ──
  let activeView = 'dashboard';
  let signalUpdateInterval = null;
  let optionChainInterval = null;

  // ══════════════════════════════════════════════
  // NAVIGATION
  // ══════════════════════════════════════════════
  function initNavigation() {
    document.querySelectorAll('.sidebar__nav-item').forEach(item => {
      item.addEventListener('click', () => {
        const view = item.getAttribute('data-view');
        if (view) switchView(view);
      });
    });
  }

  function switchView(view) {
    // Deactivate all
    document.querySelectorAll('.sidebar__nav-item').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.view-page').forEach(el => el.classList.remove('active'));

    // Activate target
    const navEl = document.querySelector(`.sidebar__nav-item[data-view="${view}"]`);
    const pageEl = document.getElementById(`view-${view}`);
    if (navEl) navEl.classList.add('active');
    if (pageEl) pageEl.classList.add('active');

    activeView = view;

    // On-enter side effects
    if (view === 'chart') {
      setTimeout(() => {
        ChartModule.initMainChart('full-chart');
        ChartModule.initMACDChart('full-macd-chart');
        const idx = MarketData.getCurrentIndex();
        ChartModule.setCandleData(MarketData.getCandles(idx));
      }, 50);
    }
    if (view === 'optionchain') {
      OptionChain.refresh();
    }
    if (view === 'positions') {
      PnLTracker.render();
    }
    if (view === 'journal') {
      Journal.updateToday();
    }
    if (view === 'orders') {
      OrderBook.renderTable();
    }
  }

  // ══════════════════════════════════════════════
  // CHART TIMEFRAME BUTTONS
  // ══════════════════════════════════════════════
  function initChartToolbars() {
    // Timeframe buttons
    document.querySelectorAll('.chart-toolbar__btn[data-tf]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tf = parseInt(btn.getAttribute('data-tf'));
        const toolbar = btn.closest('.chart-toolbar');
        toolbar.querySelectorAll('.chart-toolbar__btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        updateBottomBar({ tf: `${tf}m` });
      });
    });

    // Index switcher in full-chart view
    document.querySelectorAll('.chart-toolbar__btn[data-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = btn.getAttribute('data-idx');
        const toolbar = btn.closest('.chart-toolbar');
        toolbar.querySelectorAll('.chart-toolbar__btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        MarketData.setCurrentIndex(idx);
        const titleEl = document.getElementById('full-chart-title');
        if (titleEl) titleEl.textContent = idx === 'NIFTY' ? 'NIFTY 50' : 'SENSEX';
        const candles = MarketData.getCandles(idx);
        ChartModule.setCandleData(candles);
        updateBottomBar({ index: idx });
      });
    });
  }

  // ══════════════════════════════════════════════
  // HEADER / TICKER UPDATES
  // ══════════════════════════════════════════════
  function updateHeaderTicker(tick) {
    const isNifty = tick.index === 'NIFTY';
    const priceId  = isNifty ? 'nifty-price'  : 'sensex-price';
    const changeId = isNifty ? 'nifty-change' : 'sensex-change';

    const priceEl  = document.getElementById(priceId);
    const changeEl = document.getElementById(changeId);

    if (priceEl)  priceEl.textContent  = formatPrice(tick.ltp);
    if (changeEl) {
      const pct = parseFloat(tick.changePercent);
      changeEl.textContent = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
      changeEl.className = `header__ticker-change ${pct >= 0 ? 'positive' : 'negative'}`;
    }
  }

  function updateHeaderPnL(pnl) {
    const el = document.getElementById('header-pnl');
    if (!el) return;
    el.textContent = formatRupee(pnl);
    el.className = `header__pnl-value ${pnl > 0 ? 'positive' : pnl < 0 ? 'negative' : 'neutral'}`;
  }

  function updateHeaderTrades(count) {
    const el = document.getElementById('header-trades');
    if (el) el.textContent = count;
  }

  // ══════════════════════════════════════════════
  // CONNECTION STATUS
  // ══════════════════════════════════════════════
  function setConnectionStatus(mode) {
    const el  = document.getElementById('connection-status');
    const txt = document.getElementById('status-text');
    if (!el) return;
    el.className = `header__status ${mode}`;
    if (txt) txt.textContent = mode === 'live' ? 'LIVE' : 'DEMO';
  }

  // ══════════════════════════════════════════════
  // DASHBOARD STAT CARDS
  // ══════════════════════════════════════════════
  function updateStatCards(signal, disciplineState) {
    const pnl    = disciplineState.dayPnL;
    const trades = disciplineState.tradeCount;

    // Day P&L
    setText('stat-day-pnl', formatRupee(pnl));
    const pnlEl = document.getElementById('stat-day-pnl');
    if (pnlEl) pnlEl.className = `stat-card__value ${pnl > 0 ? 'positive' : pnl < 0 ? 'negative' : ''}`;
    setText('stat-day-pnl-sub', 'Realized + Unrealized');

    // Trades Today
    setText('stat-trades', trades);
    setText('stat-trades-sub', `Max: ${Settings.getValue('maxTrades')}`);

    // Win Rate — computed from closed trades
    const closedCount = PnLTracker.getTradeCount();
    setText('stat-winrate', closedCount > 0 ? '—' : '—');
    setText('stat-winrate-sub', "Today's trades");

    // Signal Score
    if (signal) {
      setText('stat-signal', `${signal.score}/5`);
      setText('stat-signal-sub', signal.direction);
    }
  }

  // ══════════════════════════════════════════════
  // SIGNAL PANEL
  // ══════════════════════════════════════════════
  function updateSignalPanel(signal) {
    if (!signal) return;

    const { score, direction, factors, message } = signal;
    const level = SignalEngine.getSignalLevel(score);

    // Sidebar mini card dots
    const dotsContainer = document.getElementById('signal-dots');
    if (dotsContainer) {
      dotsContainer.querySelectorAll('.sidebar__signal-dot').forEach((dot, i) => {
        dot.className = 'sidebar__signal-dot' +
          (i < score
            ? (direction === 'LONG' ? ' active bullish' : direction === 'SHORT' ? ' active bearish' : ' active')
            : '');
      });
    }
    const sidebarDir = document.getElementById('signal-direction');
    if (sidebarDir) {
      sidebarDir.textContent = direction;
      sidebarDir.className = `sidebar__signal-direction ${
        direction === 'LONG' ? 'long' : direction === 'SHORT' ? 'short' : 'neutral'
      }`;
    }

    // Hero panel
    const hero = document.getElementById('signal-hero');
    if (hero) {
      hero.className = `signal-hero ${
        direction === 'LONG' ? 'long' : direction === 'SHORT' ? 'short' : 'neutral'
      }`;
    }
    setText('signal-score-num', score);

    const heroDir = document.getElementById('signal-hero-direction');
    if (heroDir) {
      heroDir.textContent = direction === 'LONG'  ? '▲ LONG — BUY CALLS' :
                            direction === 'SHORT' ? '▼ SHORT — BUY PUTS' :
                                                    'WAIT — NO TRADE';
      heroDir.className = `signal-hero__direction ${
        direction === 'LONG' ? 'long' : direction === 'SHORT' ? 'short' : 'neutral'
      }`;
    }
    setText('signal-hero-scenario', message);

    // Badge
    const badge = document.getElementById('signal-badge');
    if (badge) {
      badge.textContent = level.level;
      badge.className = `badge badge--${score >= 4 ? 'success' : score >= 3 ? 'warning' : 'danger'}`;
    }

    // Factor checks
    if (factors) {
      updateFactor('candle', factors.candle);
      updateFactor('vwap',   factors.vwap);
      updateFactor('macd',   factors.macd);
      updateFactor('dayhl',  factors.dayHL);
      updateFactor('pcr',    factors.pcr);
    }

    // Bottom bar
    updateBottomBar({
      vwap: factors?.vwap?.value ? `₹${factors.vwap.value}` : '—',
      macd: factors?.macd?.value ? factors.macd.value : '—',
      pcr:  factors?.pcr?.value  ? factors.pcr.value  : '—',
      hl:   (factors?.dayHL?.high && factors?.dayHL?.low)
              ? `${factors.dayHL.high} / ${factors.dayHL.low}`
              : '— / —'
    });
  }

  function updateFactor(name, f) {
    if (!f) return;
    const checkEl = document.getElementById(`sf-${name}-check`);
    const valueEl = document.getElementById(`sf-${name}-value`);
    if (checkEl) {
      const isBull = f.bullish === true;
      const isBear = f.bullish === false || f.bearish === true;
      checkEl.textContent = isBull ? '✓' : isBear ? '✗' : '—';
      checkEl.className = `signal-factor__check ${isBull ? 'pass' : isBear ? 'fail' : 'neutral'}`;
    }
    if (valueEl) valueEl.textContent = f.label || f.value || '—';
  }

  // ══════════════════════════════════════════════
  // PRE-TRADE DISCIPLINE CHECKLIST (right sidebar)
  // ══════════════════════════════════════════════
  function updateDisciplineChecklist() {
    const checks = Discipline.getChecklistStatus();
    const map = {
      'dc-signal': checks.signal,
      'dc-trades': checks.trades,
      'dc-loss':   checks.loss,
      'dc-target': checks.target,
      'dc-expiry': checks.expiry
    };
    Object.entries(map).forEach(([id, check]) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = check.ok ? '✓' : '✗';
      el.className = `discipline-checklist__status ${check.status}`;
    });
  }

  // ══════════════════════════════════════════════
  // SIDEBAR DAILY TARGET PROGRESS
  // ══════════════════════════════════════════════
  function updateTargetProgress(pnl) {
    const target  = Settings.getValue('dailyTarget');
    const maxLoss = Settings.getValue('maxDailyLoss');
    const pct     = Math.max(0, Math.min(100, (pnl / target) * 100));
    const score   = Discipline.calculateScore();

    setText('target-progress-text', `${formatRupee(pnl)} / ${formatRupee(target)}`);
    setText('max-loss-display',     `₹${maxLoss}`);
    setText('discipline-score-mini', `${score.score}`);

    const bar = document.getElementById('target-progress-bar');
    if (bar) {
      bar.style.width = `${pct}%`;
      bar.className = `progress-bar__fill ${pnl >= target ? 'positive' : pnl < 0 ? 'negative' : 'positive'}`;
    }
  }

  // ══════════════════════════════════════════════
  // ALERTS PANEL (right sidebar)
  // ══════════════════════════════════════════════
  let alertCount = 0;

  function renderAlert(alert) {
    alertCount++;
    const container = document.getElementById('alerts-body');
    if (!container) return;

    const el = document.createElement('div');
    el.className = `alert-card ${
      alert.type === 'danger' ? 'danger' :
      alert.type === 'warning' ? 'warning' :
      alert.type === 'success' ? 'success' : 'info'
    }`;
    el.innerHTML = `
      <div class="alert-card__header">
        <span class="alert-card__icon">${alertIcon(alert.type)}</span>
        <span class="alert-card__title">${escHtml(alert.title)}</span>
        <span class="alert-card__time">${alert.time || 'now'}</span>
      </div>
      <div class="alert-card__message">${escHtml(alert.message)}</div>
    `;
    container.prepend(el);

    // Keep max 20 in DOM
    const all = container.querySelectorAll('.alert-card');
    if (all.length > 20) all[all.length - 1].remove();

    // Update badge
    setText('alert-count', alertCount);

    // Toast if critical
    if (alert.critical) showToast(alert.title, alert.message, alert.type);
  }

  function alertIcon(type) {
    return { danger: '🛑', warning: '⚠️', info: '💡', success: '✅' }[type] || '💡';
  }

  // ══════════════════════════════════════════════
  // TOAST NOTIFICATIONS
  // ══════════════════════════════════════════════
  function showToast(title, message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;
    toast.innerHTML = `
      <div class="toast__title">${escHtml(title)}</div>
      <div class="toast__message">${escHtml(message)}</div>
    `;
    container.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('toast--visible'));

    setTimeout(() => {
      toast.classList.remove('toast--visible');
      setTimeout(() => toast.remove(), 400);
    }, 5000);
  }

  // ══════════════════════════════════════════════
  // BOTTOM STATUS BAR
  // ══════════════════════════════════════════════
  function updateBottomBar({ index, tf, vwap, macd, pcr, hl, log } = {}) {
    if (index !== undefined) setText('bb-index',     index);
    if (tf    !== undefined) setText('bb-timeframe', tf);
    if (vwap  !== undefined) setText('bb-vwap',      vwap);
    if (macd  !== undefined) setText('bb-macd',      macd);
    if (pcr   !== undefined) setText('bb-pcr',       pcr);
    if (hl    !== undefined) setText('bb-dayhl',     hl);
    if (log   !== undefined) setText('bb-log',       log);
  }

  // ══════════════════════════════════════════════
  // SIGNAL HISTORY TABLE (Signals view)
  // ══════════════════════════════════════════════
  function renderSignalHistory() {
    const tbody = document.getElementById('signal-history-body');
    if (!tbody) return;
    const history = SignalEngine.getSignalHistory();
    if (!history || history.length === 0) return;

    tbody.innerHTML = '';
    [...history].reverse().forEach(sig => {
      const f = sig.factors || {};
      const row = document.createElement('tr');
      row.innerHTML = `
        <td>${new Date(sig.timestamp).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</td>
        <td><span class="${sig.direction === 'LONG' ? 'text-bullish' : sig.direction === 'SHORT' ? 'text-bearish' : ''}">${sig.direction}</span></td>
        <td>${sig.score}/5</td>
        <td>${factorBadge(f.candle?.bullish)}</td>
        <td>${factorBadge(f.vwap?.bullish)}</td>
        <td>${factorBadge(f.macd?.bullish)}</td>
        <td>${f.dayHL?.crossedHigh ? '🟢 High' : f.dayHL?.crossedLow ? '🔴 Low' : '—'}</td>
        <td>${factorBadge(f.pcr?.bullish)}</td>
        <td>—</td>
      `;
      tbody.appendChild(row);
    });
  }

  function factorBadge(val) {
    if (val === true)  return '<span class="text-bullish">✓</span>';
    if (val === false) return '<span class="text-bearish">✗</span>';
    return '<span class="text-muted">—</span>';
  }

  // ══════════════════════════════════════════════
  // JOURNAL SAVE BUTTON
  // ══════════════════════════════════════════════
  function initJournalSave() {
    const btn = document.getElementById('journal-save-btn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      Journal.updateToday();
      Journal.save();
      Journal.render();
      btn.textContent = '✅ Saved!';
      setTimeout(() => { btn.textContent = '💾 Save'; }, 2000);
    });
  }

  // ══════════════════════════════════════════════
  // EVENT BUS WIRING
  // ══════════════════════════════════════════════
  function wireEvents() {
    // ── Tick updates ──
    MarketData.on('tick', tick => {
      updateHeaderTicker(tick);
    });

    // ── Candle updates → chart ──
    MarketData.on('candle-update', ({ index, candle }) => {
      if (index === MarketData.getCurrentIndex()) {
        ChartModule.updateCandle(candle);
      }
    });

    // ── Historical data → set chart ──
    MarketData.on('historical-data', ({ index, candles }) => {
      if (index === MarketData.getCurrentIndex()) {
        ChartModule.setCandleData(candles);
      }
    });

    // ── Signal updates ──
    MarketData.on('signal-update', signal => {
      updateSignalPanel(signal);
      updateStatCards(signal, Discipline.getState());
      updateDisciplineChecklist();
      if (activeView === 'signals') renderSignalHistory();
    });

    // ── Signal changes (notable) ──
    MarketData.on('signal-change', signal => {
      if (signal.score >= 4) {
        const candle = MarketData.getCurrentCandle(MarketData.getCurrentIndex());
        if (candle) ChartModule.addSignalMarker(candle, signal.direction, signal.score);
        updateBottomBar({ log: `🎯 ${signal.direction} signal — ${signal.score}/5` });
      }
    });

    // ── Discipline alerts ──
    MarketData.on('discipline-alert', alert => {
      renderAlert(alert);
      updateDisciplineChecklist();
    });

    // ── P&L updates ──
    MarketData.on('pnl-update', ({ pnl }) => {
      updateHeaderPnL(pnl);
      updateTargetProgress(pnl);
      if (activeView === 'positions') PnLTracker.render();
    });

    // ── Trade recorded ──
    MarketData.on('trade-recorded', ({ tradeCount }) => {
      updateHeaderTrades(tradeCount);
      updateStatCards(SignalEngine.getCurrentSignal(), Discipline.getState());
    });

    // ── Connection status ──
    MarketData.on('connected', ({ mode }) => {
      setConnectionStatus(mode);
      updateBottomBar({ log: `Connected — ${mode === 'live' ? 'Live data active' : 'Demo mode active'}` });
    });

    MarketData.on('disconnected', () => {
      setConnectionStatus('disconnected');
      updateBottomBar({ log: 'Disconnected — attempting reconnect…' });
    });

    // ── Settings updated ──
    MarketData.on('settings-updated', () => {
      updateTargetProgress(Discipline.getState().dayPnL);
    });
  }

  // ══════════════════════════════════════════════
  // SIGNAL POLLING LOOP
  // ══════════════════════════════════════════════
  function startSignalLoop() {
    // Update signals + P&L every 2 seconds
    signalUpdateInterval = setInterval(() => {
      const idx     = MarketData.getCurrentIndex();
      const candles = MarketData.getCandles(idx);
      const oc      = MarketData.generateOptionChain(idx);
      SignalEngine.update(candles, oc);
      // Simulate position price moves in demo
      PnLTracker.simulatePriceUpdates();
    }, 2000);

    // Option chain auto-refresh every 10 s when visible
    optionChainInterval = setInterval(() => {
      if (activeView === 'optionchain') OptionChain.refresh();
    }, 10000);
  }

  // ══════════════════════════════════════════════
  // FORMATTING HELPERS
  // ══════════════════════════════════════════════
  function formatPrice(val) {
    if (val === null || val === undefined) return '—';
    return new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(val);
  }

  function formatRupee(val) {
    if (val === null || val === undefined) return '₹0';
    const abs = Math.abs(val);
    const str = new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(abs);
    return `${val < 0 ? '-' : ''}₹${str}`;
  }

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = String(text);
  }

  function escHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ══════════════════════════════════════════════
  // TRADE MODAL & QUICK BUY BUTTONS
  // ══════════════════════════════════════════════
  let pendingOrderParams = null;

  function initTradeModal() {
    const modal       = document.getElementById('order-modal');
    const btnConfirm  = document.getElementById('modal-order-confirm');
    const btnCancel   = document.getElementById('modal-order-cancel');
    const btnClose    = document.getElementById('modal-order-close');
    const btnBuyCE    = document.getElementById('btn-quick-buy-ce');
    const btnBuyPE    = document.getElementById('btn-quick-buy-pe');

    if (btnBuyCE) {
      btnBuyCE.addEventListener('click', () => prepareQuickOrder('CE'));
    }
    if (btnBuyPE) {
      btnBuyPE.addEventListener('click', () => prepareQuickOrder('PE'));
    }

    if (btnCancel) btnCancel.addEventListener('click', hideModal);
    if (btnClose)  btnClose.addEventListener('click', hideModal);

    if (btnConfirm) {
      btnConfirm.addEventListener('click', async () => {
        if (!pendingOrderParams) return;
        try {
          const order = await TradeEngine.placeOrder(pendingOrderParams);
          showToast(
            `Order Placed (${order.status})`,
            `${order.transaction} ${order.lots} Lots ${order.symbol} @ ₹${order.price.toFixed(2)}`,
            order.status === 'COMPLETE' ? 'success' : 'info'
          );
        } catch (err) {
          showToast('Order Failed', err.message, 'danger');
        } finally {
          hideModal();
        }
      });
    }

    function hideModal() {
      if (modal) modal.classList.remove('active');
      pendingOrderParams = null;
    }
  }

  function prepareQuickOrder(optionType) {
    const index   = MarketData.getCurrentIndex();
    const strike  = TradeEngine.getATMStrike(index);
    const symbol  = TradeEngine.buildOptionSymbol(index, strike, optionType);
    const price   = TradeEngine.getOptionLTP(index, strike, optionType);
    const lots    = TradeEngine.DEFAULT_LOTS; // 10 lots as chosen by user
    const qty     = lots * TradeEngine.getLotSize(index);

    pendingOrderParams = {
      symbol,
      index,
      strike,
      optionType,
      transaction: 'BUY',
      lots,
      orderType: 'MARKET',
      product: 'NRML',
      price: 0
    };

    // Pre-fill Modal details
    const summaryBox = document.getElementById('modal-order-summary');
    const titleEl    = document.getElementById('modal-order-title');
    const warnEl     = document.getElementById('modal-signal-warning');
    const scoreEl    = document.getElementById('modal-warning-score');

    if (titleEl) titleEl.textContent = `Confirm Buy ${optionType} Order`;

    function updateModalSummary(currentLots) {
      const currentLotSize = TradeEngine.getLotSize(index);
      const currentQty = currentLots * currentLotSize;
      pendingOrderParams.lots = currentLots;

      if (summaryBox) {
        summaryBox.innerHTML = `
          <div class="order-summary-row"><span>Symbol:</span><strong>${symbol}</strong></div>
          <div class="order-summary-row"><span>Action:</span><strong class="text-bullish">BUY</strong></div>
          <div class="order-summary-row" style="align-items: center;">
            <span>Lots (Qty):</span>
            <div style="display: flex; align-items: center; gap: 6px;">
              <input type="number" id="modal-input-lots" value="${currentLots}" min="1" max="100" class="settings-input" style="width: 70px; text-align: center; padding: 2px 6px;">
              <small class="text-muted">(${currentQty} Qty @ ${currentLotSize}/lot)</small>
            </div>
          </div>
          <div class="order-summary-row"><span>Order Type:</span><strong>MARKET (NRML)</strong></div>
          <div class="order-summary-row"><span>Est. Price:</span><strong>₹${price.toFixed(2)}</strong></div>
          <div class="order-summary-row"><span>Est. Margin:</span><strong id="modal-est-margin">₹${(price * currentQty).toLocaleString('en-IN', {maximumFractionDigits:0})}</strong></div>
        `;

        const lotsInput = document.getElementById('modal-input-lots');
        if (lotsInput) {
          lotsInput.addEventListener('input', (e) => {
            const newLots = Math.max(1, parseInt(e.target.value) || 1);
            updateModalSummary(newLots);
          });
        }
      }
    }

    updateModalSummary(lots);

    // Check signal compliance
    const currentSignal = SignalEngine.getCurrentSignal();
    const score = currentSignal?.score ?? 0;
    if (warnEl && scoreEl) {
      if (score < 4) {
        scoreEl.textContent = `${score}/5`;
        warnEl.classList.remove('hidden');
      } else {
        warnEl.classList.add('hidden');
      }
    }

    // Show modal
    const modal = document.getElementById('order-modal');
    if (modal) modal.classList.add('active');
  }

  // ══════════════════════════════════════════════
  // BOOT
  // ══════════════════════════════════════════════
  function init() {
    console.log('[App] TradeCoPilot v1.0 — booting…');

    // 1. Load settings
    Settings.init();

    // 2. Init discipline
    Discipline.init();

    // 3. Init charts (dashboard)
    ChartModule.initMainChart('main-chart');
    ChartModule.initMACDChart('macd-chart');

    // 4. Wire UI
    initNavigation();
    initChartToolbars();
    initJournalSave();

    // 5. Load journal
    Journal.load();

    // 6. Init TradeEngine & OrderBook
    TradeEngine.init(true);
    OrderBook.init();
    initTradeModal();

    // 7. Wire event bus
    wireEvents();

    // 7. Init P&L tracker with demo positions
    PnLTracker.initDemo();

    // 8. Start data feed
    MarketData.startDemo();

    // 9. Start signal & P&L loop
    startSignalLoop();

    // 10. Kick off first signal evaluation after a short delay
    setTimeout(() => {
      const idx     = MarketData.getCurrentIndex();
      const candles = MarketData.getCandles(idx);
      const oc      = MarketData.generateOptionChain(idx);
      SignalEngine.update(candles, oc);
    }, 500);

    // 11. Welcome toast
    setTimeout(() => {
      showToast(
        'TradeCoPilot Ready',
        'Running in Demo Mode. Connect Kite API for live trading.',
        'info'
      );
    }, 800);

    // 12. Initial bottom bar
    updateBottomBar({
      index: 'NIFTY',
      tf:    '15m',
      vwap:  '—',
      macd:  '—',
      pcr:   '—',
      hl:    '— / —',
      log:   'Demo mode active — simulated NIFTY & SENSEX data'
    });

    console.log('[App] Boot complete.');
  }

  // Run after DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
