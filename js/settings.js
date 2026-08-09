/* ═══════════════════════════════════════════════════
   SETTINGS MODULE
   Persist & load all user configuration via localStorage
   Broadcasts changes to Discipline, SignalEngine, etc.
   ═══════════════════════════════════════════════════ */

const Settings = (() => {
  const STORAGE_KEY = 'tradecopilot_settings';

  // ── Defaults ──
  const DEFAULTS = {
    maxDailyLoss:       300,
    dailyTarget:        500,
    maxTrades:          200,
    expiryLotReduction: 50,
    timeframe:          15,
    macdFast:           12,
    macdSlow:           26,
    macdSignal:         9,
    rsiPeriod:          14,
    niftyLotSize:       75,
    sensexLotSize:      20,
    soundAlerts:        true,
    check2PM:           true,
    expiryWarning:      true
  };

  let current = { ...DEFAULTS };

  // ── Load from localStorage ──
  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const stored = JSON.parse(raw);
        current = { ...DEFAULTS, ...stored };
      }
    } catch (e) {
      console.warn('[Settings] Could not load:', e);
      current = { ...DEFAULTS };
    }
    _applyToUI();
    _pushToModules();
    return current;
  }

  // ── Save to localStorage ──
  function save(newValues) {
    Object.assign(current, newValues);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
    } catch (e) {
      console.warn('[Settings] Could not save:', e);
    }
    _pushToModules();
    MarketData.emit('settings-updated', current);
    return current;
  }

  // ── Get all settings ──
  function get() {
    return { ...current };
  }

  // ── Get single setting ──
  function getValue(key) {
    return current[key] !== undefined ? current[key] : DEFAULTS[key];
  }

  // ── Push current settings to dependent modules ──
  function _pushToModules() {
    if (typeof Discipline !== 'undefined') {
      Discipline.updateRules({
        maxDailyLoss:       current.maxDailyLoss,
        dailyTarget:        current.dailyTarget,
        maxTrades:          current.maxTrades,
        expiryLotReduction: current.expiryLotReduction,
        enable2PMCheck:     current.check2PM,
        enableExpiryWarning:current.expiryWarning,
        enableSoundAlerts:  current.soundAlerts
      });
    }
    if (typeof SignalEngine !== 'undefined') {
      SignalEngine.updateSettings({
        macdFast:       current.macdFast,
        macdSlow:       current.macdSlow,
        macdSignal:     current.macdSignal,
        rsiPeriod:      current.rsiPeriod,
        minSignalScore: 4
      });
    }
  }

  // ── Reflect stored values into the settings form UI ──
  function _applyToUI() {
    const map = {
      'setting-max-loss':         'maxDailyLoss',
      'setting-daily-target':     'dailyTarget',
      'setting-max-trades':       'maxTrades',
      'setting-expiry-reduction': 'expiryLotReduction',
      'setting-timeframe':        'timeframe',
      'setting-macd-fast':        'macdFast',
      'setting-macd-slow':        'macdSlow',
      'setting-macd-signal':      'macdSignal',
      'setting-rsi-period':       'rsiPeriod',
      'setting-nifty-lot':        'niftyLotSize',
      'setting-sensex-lot':       'sensexLotSize'
    };
    const checkMap = {
      'setting-sound-alerts': 'soundAlerts',
      'setting-2pm-check':    'check2PM',
      'setting-expiry-warn':  'expiryWarning'
    };

    Object.entries(map).forEach(([id, key]) => {
      const el = document.getElementById(id);
      if (el) el.value = current[key];
    });
    Object.entries(checkMap).forEach(([id, key]) => {
      const el = document.getElementById(id);
      if (el) el.checked = current[key];
    });
  }

  // ── Read current values from the settings form UI ──
  function readFromUI() {
    return {
      maxDailyLoss:       Number(document.getElementById('setting-max-loss')?.value       ?? current.maxDailyLoss),
      dailyTarget:        Number(document.getElementById('setting-daily-target')?.value   ?? current.dailyTarget),
      maxTrades:          Number(document.getElementById('setting-max-trades')?.value     ?? current.maxTrades),
      expiryLotReduction: Number(document.getElementById('setting-expiry-reduction')?.value ?? current.expiryLotReduction),
      timeframe:          Number(document.getElementById('setting-timeframe')?.value      ?? current.timeframe),
      macdFast:           Number(document.getElementById('setting-macd-fast')?.value      ?? current.macdFast),
      macdSlow:           Number(document.getElementById('setting-macd-slow')?.value      ?? current.macdSlow),
      macdSignal:         Number(document.getElementById('setting-macd-signal')?.value    ?? current.macdSignal),
      rsiPeriod:          Number(document.getElementById('setting-rsi-period')?.value     ?? current.rsiPeriod),
      niftyLotSize:       Number(document.getElementById('setting-nifty-lot')?.value      ?? current.niftyLotSize),
      sensexLotSize:      Number(document.getElementById('setting-sensex-lot')?.value     ?? current.sensexLotSize),
      soundAlerts:        document.getElementById('setting-sound-alerts')?.checked  ?? current.soundAlerts,
      check2PM:           document.getElementById('setting-2pm-check')?.checked    ?? current.check2PM,
      expiryWarning:      document.getElementById('setting-expiry-warn')?.checked  ?? current.expiryWarning
    };
  }

  // ── Wire the Save button ──
  function bindSaveButton() {
    const btn = document.getElementById('settings-save-btn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const newValues = readFromUI();
      save(newValues);

      // Flash confirmation
      btn.textContent = '✅ Saved!';
      btn.style.background = 'var(--color-bullish)';
      setTimeout(() => {
        btn.textContent = '💾 Save Settings';
        btn.style.background = '';
      }, 2000);
    });
  }

  // ── Init ──
  function init() {
    load();
    bindSaveButton();
  }

  return { init, load, save, get, getValue, readFromUI };
})();
