/* ═══════════════════════════════════════════════════
   DISCIPLINE & RISK MANAGEMENT
   The Guardian — prevents overtrading, revenge trading,
   hero-to-zero, and enforces your trading rules
   ═══════════════════════════════════════════════════ */

const Discipline = (() => {

  // ── Settings (loaded from Settings module) ──
  let rules = {
    maxDailyLoss: 300,
    dailyTarget: 500,
    maxTrades: 200,
    expiryLotReduction: 50,
    enable2PMCheck: true,
    enableExpiryWarning: true,
    enableSoundAlerts: true
  };

  // ── State ──
  let state = {
    dayPnL: 0,
    peakPnL: 0,
    tradeCount: 0,
    executionCount: 0,
    violations: [],
    alerts: [],
    targetHit: false,
    maxLossHit: false,
    isExpiryDay: false,
    heroZeroDetected: false,
    lastPositionSize: 0,
    sessionStart: Date.now()
  };

  // ── Historical Patterns (loaded from journal) ──
  let historicalPatterns = {
    worstDays: [],
    avgLossAfterTarget: 0,
    overtradingThreshold: 300,
    typicalRevengeTime: '14:00'
  };

  function updateRules(newRules) {
    Object.assign(rules, newRules);
  }

  // ── Check if Today is Expiry ──
  function checkExpiryDay() {
    const today = new Date();
    const day = today.getDay();
    // Tuesday = Nifty weekly expiry, Thursday = Sensex weekly expiry
    state.isExpiryDay = (day === 2 || day === 4);
    return state.isExpiryDay;
  }

  // ── Update P&L ──
  function updatePnL(pnl) {
    state.dayPnL = pnl;

    // Track peak P&L for drawdown detection
    if (pnl > state.peakPnL) {
      state.peakPnL = pnl;
    }

    // Check daily target
    if (pnl >= rules.dailyTarget && !state.targetHit) {
      state.targetHit = true;
      addAlert('warning', '🎯 TARGET REACHED',
        `You've hit your daily target of ₹${rules.dailyTarget}! Remember: overtrading after target is your #1 mistake. Your past data shows losses increase after this point.`,
        true
      );
    }

    // Check max loss
    if (pnl <= -rules.maxDailyLoss && !state.maxLossHit) {
      state.maxLossHit = true;
      addAlert('danger', '🛑 MAX LOSS REACHED',
        `Daily loss has exceeded ₹${rules.maxDailyLoss}. STOP TRADING NOW. Your data shows that continuing after max loss leads to even bigger losses. Walk away.`,
        true
      );
    }

    // Drawdown from peak alert
    const drawdown = state.peakPnL - pnl;
    if (state.peakPnL > 100 && drawdown > state.peakPnL * 0.5 && drawdown > 200) {
      addAlert('warning', '📉 DRAWDOWN ALERT',
        `You've given back ₹${Math.round(drawdown)} from today's peak profit of ₹${Math.round(state.peakPnL)}. Consider reducing position size.`
      );
    }

    MarketData.emit('pnl-update', { pnl: state.dayPnL, peak: state.peakPnL });
  }

  // ── Record Trade ──
  function recordTrade(trade) {
    state.tradeCount++;
    state.executionCount += (trade.executions || 1);

    // Check overtrading
    if (state.tradeCount > rules.maxTrades) {
      addAlert('danger', '⚠️ OVERTRADING',
        `Trade #${state.tradeCount} — You've exceeded the ${rules.maxTrades} trade limit. Your data shows: when you exceed 300 executions, you ALWAYS lose. Stop now.`,
        true
      );
      state.violations.push({ type: 'overtrade', time: Date.now(), tradeCount: state.tradeCount });
    }

    // Check if trading after target hit
    if (state.targetHit) {
      addAlert('warning', '⚠️ TRADING AFTER TARGET',
        `You already hit your daily target. Trade #${state.tradeCount} is overtrading. Remember your journal: "Was profit, then overtraded and gave it all back."`,
        true
      );
      state.violations.push({ type: 'post-target-trade', time: Date.now() });
    }

    // Hero-to-zero detection (position size spike)
    if (trade.quantity) {
      const avgPositionSize = state.lastPositionSize || trade.quantity;
      if (trade.quantity > avgPositionSize * 2 && state.isExpiryDay) {
        state.heroZeroDetected = true;
        addAlert('danger', '🔴 HERO-TO-ZERO DETECTED',
          `AGGRESSIVE POSITION on expiry day! Position size (${trade.quantity}) is ${Math.round(trade.quantity / avgPositionSize)}x your normal. Your Jul 7 loss (-₹750) was exactly this pattern.`,
          true
        );
        state.violations.push({ type: 'hero-zero', time: Date.now(), qty: trade.quantity });
      }
      state.lastPositionSize = (state.lastPositionSize * 0.8 + trade.quantity * 0.2); // EMA of position size
    }

    // Validate against signal
    if (trade.direction) {
      const validation = SignalEngine.validateTrade(trade.direction);
      if (!validation.valid) {
        addAlert('warning', '⚠️ TRADE WITHOUT SIGNAL',
          validation.message,
          true
        );
        state.violations.push({ type: 'no-signal', time: Date.now(), message: validation.message });
      }
    }

    MarketData.emit('trade-recorded', { tradeCount: state.tradeCount, trade });
  }

  // ── Check Loss Averaging ──
  function checkLossAveraging(symbol, existingPnL, action) {
    if (existingPnL < 0 && action === 'add') {
      addAlert('danger', '🔴 AVERAGING LOSER',
        `You're adding to a losing position (${symbol}, P&L: ₹${existingPnL}). Your journal says: "making more losses than overall profit, giving away all profits." DO NOT AVERAGE.`,
        true
      );
      state.violations.push({ type: 'averaging', time: Date.now(), symbol });
      return false;
    }
    return true;
  }

  // ── 2 PM Checkpoint ──
  function run2PMCheck() {
    if (!rules.enable2PMCheck) return;

    const now = new Date();
    const hour = now.getHours();
    const minute = now.getMinutes();

    if (hour === 14 && minute < 5 && state.dayPnL < 0) {
      addAlert('warning', '⏰ 2 PM CHECKPOINT',
        `It's 2 PM and your P&L is ₹${state.dayPnL}. Your trading data shows a spike in activity at 2 PM — often revenge trading. Consider stopping for the day.`,
        true
      );
    }
  }

  // ── Expiry Day Warning ──
  function checkExpiryWarning() {
    if (!rules.enableExpiryWarning || !state.isExpiryDay) return;

    const today = new Date();
    const day = today.getDay();
    const expiryType = day === 2 ? 'Nifty' : 'Sensex';

    addAlert('info', `📅 EXPIRY DAY — ${expiryType}`,
      `Today is ${expiryType} expiry. Rules: Reduce lot size by ${rules.expiryLotReduction}%. Avoid hero-to-zero trades. Your worst losses (Jul 7: -₹750, Jul 23: -₹1,560) were on expiry days.`
    );
  }

  // ── Add Alert ──
  function addAlert(type, title, message, critical = false) {
    // Deduplicate alerts (don't show same title within 60 seconds)
    const recent = state.alerts.find(a =>
      a.title === title && (Date.now() - a.timestamp) < 60000
    );
    if (recent) return;

    const alert = {
      id: Date.now() + Math.random(),
      type, // 'danger', 'warning', 'info', 'success'
      title,
      message,
      critical,
      timestamp: Date.now(),
      time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
    };

    state.alerts.unshift(alert);

    // Keep last 50 alerts
    if (state.alerts.length > 50) state.alerts.pop();

    MarketData.emit('discipline-alert', alert);

    return alert;
  }

  // ── Calculate Discipline Score (0-10) ──
  function calculateScore() {
    let score = 10;
    const deductions = [];

    // -2 for exceeding max trades
    if (state.tradeCount > rules.maxTrades) {
      score -= 2;
      deductions.push('Exceeded max trades (-2)');
    }

    // -2 for exceeding max loss
    if (state.dayPnL <= -rules.maxDailyLoss) {
      score -= 2;
      deductions.push('Exceeded max loss (-2)');
    }

    // -2 for trading without signal
    const noSignalViolations = state.violations.filter(v => v.type === 'no-signal');
    if (noSignalViolations.length > 0) {
      score -= Math.min(2, noSignalViolations.length);
      deductions.push(`Traded without signal x${noSignalViolations.length} (-${Math.min(2, noSignalViolations.length)})`);
    }

    // -2 for averaging losers
    const averagingViolations = state.violations.filter(v => v.type === 'averaging');
    if (averagingViolations.length > 0) {
      score -= 2;
      deductions.push('Averaged losing position (-2)');
    }

    // -2 for trading after target
    const postTargetViolations = state.violations.filter(v => v.type === 'post-target-trade');
    if (postTargetViolations.length > 0) {
      score -= 2;
      deductions.push(`Traded after target x${postTargetViolations.length} (-2)`);
    }

    // -2 for hero-to-zero
    if (state.heroZeroDetected) {
      score -= 2;
      deductions.push('Hero-to-zero position (-2)');
    }

    return {
      score: Math.max(0, score),
      maxScore: 10,
      deductions,
      violations: state.violations,
      grade: score >= 9 ? 'A+' : score >= 8 ? 'A' : score >= 6 ? 'B' : score >= 4 ? 'C' : 'F'
    };
  }

  // ── Get Pre-Trade Checklist Status ──
  function getChecklistStatus() {
    const signal = SignalEngine.getCurrentSignal();
    return {
      signal: {
        ok: signal && signal.score >= 4,
        label: signal ? `Signal: ${signal.score}/5 ${signal.direction}` : 'No signal',
        status: signal ? (signal.score >= 4 ? 'ok' : signal.score >= 3 ? 'warning' : 'danger') : 'danger'
      },
      trades: {
        ok: state.tradeCount < rules.maxTrades,
        label: `Trades: ${state.tradeCount}/${rules.maxTrades}`,
        status: state.tradeCount < rules.maxTrades * 0.8 ? 'ok' :
                state.tradeCount < rules.maxTrades ? 'warning' : 'danger'
      },
      loss: {
        ok: state.dayPnL > -rules.maxDailyLoss,
        label: `P&L: ₹${state.dayPnL}`,
        status: state.dayPnL > 0 ? 'ok' :
                state.dayPnL > -rules.maxDailyLoss * 0.7 ? 'warning' : 'danger'
      },
      target: {
        ok: !state.targetHit,
        label: state.targetHit ? 'Target HIT — stop' : 'Target not yet hit',
        status: state.targetHit ? 'warning' : 'ok'
      },
      expiry: {
        ok: !state.isExpiryDay || state.tradeCount < rules.maxTrades * 0.5,
        label: state.isExpiryDay ? 'EXPIRY DAY ⚠️' : 'Non-expiry day',
        status: state.isExpiryDay ? 'warning' : 'ok'
      }
    };
  }

  // ── Getters ──
  function getState() { return { ...state }; }
  function getAlerts() { return state.alerts; }
  function getViolations() { return state.violations; }

  // ── Reset for New Day ──
  function resetDay() {
    state = {
      dayPnL: 0,
      peakPnL: 0,
      tradeCount: 0,
      executionCount: 0,
      violations: [],
      alerts: [],
      targetHit: false,
      maxLossHit: false,
      isExpiryDay: false,
      heroZeroDetected: false,
      lastPositionSize: 0,
      sessionStart: Date.now()
    };
    checkExpiryDay();
  }

  // ── Initialize ──
  function init() {
    checkExpiryDay();
    checkExpiryWarning();

    // Schedule 2 PM check
    setInterval(run2PMCheck, 60000);
  }

  return {
    init, resetDay,
    updateRules, updatePnL,
    recordTrade, checkLossAveraging,
    addAlert, calculateScore,
    getChecklistStatus,
    getState, getAlerts, getViolations
  };
})();
