/* ═══════════════════════════════════════════════════
   MARKET DATA ENGINE
   SSE client, instrument manager, candle builder, demo data
   ═══════════════════════════════════════════════════ */

const MarketData = (() => {
  // ── State ──
  let isDemo = true;
  let sseSource = null;
  const subscribers = {};
  const quoteCache = {};
  let candles = { NIFTY: [], SENSEX: [] };
  let currentIndex = 'NIFTY';
  let tickInterval = null;
  let candleInterval = null;

  // ── Demo Data Config ──
  const DEMO_CONFIG = {
    NIFTY: { base: 24850, volatility: 0.0008, drift: 0.00002 },
    SENSEX: { base: 81200, volatility: 0.0006, drift: 0.00001 }
  };

  let demoState = {
    NIFTY: { price: 24850, open: 24850, dayHigh: 24850, dayLow: 24850, prevClose: 24780, volume: 0 },
    SENSEX: { price: 81200, open: 81200, dayHigh: 81200, dayLow: 81200, prevClose: 81050, volume: 0 }
  };

  // ── Event Bus ──
  function on(event, callback) {
    if (!subscribers[event]) subscribers[event] = [];
    subscribers[event].push(callback);
  }

  function emit(event, data) {
    (subscribers[event] || []).forEach(cb => {
      try { cb(data); } catch (e) { console.error(`Event handler error [${event}]:`, e); }
    });
  }

  function off(event, callback) {
    if (subscribers[event]) {
      subscribers[event] = subscribers[event].filter(cb => cb !== callback);
    }
  }

  // ── Generate Historical Candles ──
  function generateHistoricalCandles(index, count = 80, intervalMin = 15) {
    const config = DEMO_CONFIG[index];
    const result = [];
    const now = new Date();
    // Start from market open (9:15 AM IST)
    const marketOpen = new Date(now);
    marketOpen.setHours(9, 15, 0, 0);

    let price = config.base * (1 + (Math.random() - 0.5) * 0.01);
    const startTime = new Date(marketOpen.getTime() - count * intervalMin * 60000);

    for (let i = 0; i < count; i++) {
      const time = new Date(startTime.getTime() + i * intervalMin * 60000);
      const daySeconds = Math.floor(time.getTime() / 1000);

      // Random walk with mean reversion
      const change = price * config.volatility * (Math.random() - 0.48 + config.drift);
      const open = price;
      const close = price + change;

      const wick1 = Math.abs(change) * (0.3 + Math.random() * 0.7);
      const wick2 = Math.abs(change) * (0.3 + Math.random() * 0.7);

      const high = Math.max(open, close) + wick1;
      const low = Math.min(open, close) - wick2;
      const volume = Math.floor(50000 + Math.random() * 200000);

      result.push({
        time: daySeconds,
        open: Math.round(open * 100) / 100,
        high: Math.round(high * 100) / 100,
        low: Math.round(low * 100) / 100,
        close: Math.round(close * 100) / 100,
        volume
      });

      price = close;
    }

    return result;
  }

  // ── Generate Live Tick ──
  function generateTick(index) {
    const state = demoState[index];
    const config = DEMO_CONFIG[index];

    // Simulate realistic price movement
    const momentum = (Math.random() - 0.48) * config.volatility * state.price;
    const noise = (Math.random() - 0.5) * config.volatility * state.price * 0.3;
    const meanReversion = (config.base - state.price) * 0.001;

    state.price += momentum + noise + meanReversion;
    state.price = Math.round(state.price * 100) / 100;

    // Update day high/low
    if (state.price > state.dayHigh) state.dayHigh = state.price;
    if (state.price < state.dayLow) state.dayLow = state.price;

    state.volume += Math.floor(Math.random() * 5000);

    return {
      index,
      ltp: state.price,
      open: state.open,
      high: state.dayHigh,
      low: state.dayLow,
      close: state.price,
      prevClose: state.prevClose,
      volume: state.volume,
      change: state.price - state.prevClose,
      changePercent: ((state.price - state.prevClose) / state.prevClose * 100).toFixed(2),
      timestamp: Date.now()
    };
  }

  // ── Build Candle from Ticks ──
  let currentCandle = { NIFTY: null, SENSEX: null };
  let candleStartTime = { NIFTY: 0, SENSEX: 0 };

  function processTick(tick, intervalMin = 15) {
    const idx = tick.index;
    const intervalMs = intervalMin * 60 * 1000;
    const now = Date.now();
    const candleTime = Math.floor(now / intervalMs) * intervalMs;
    const candleTimeSec = Math.floor(candleTime / 1000);

    if (!currentCandle[idx] || candleStartTime[idx] !== candleTime) {
      // New candle
      if (currentCandle[idx]) {
        // Push completed candle
        candles[idx].push({ ...currentCandle[idx] });
        emit('candle-close', { index: idx, candle: currentCandle[idx] });
      }
      currentCandle[idx] = {
        time: candleTimeSec,
        open: tick.ltp,
        high: tick.ltp,
        low: tick.ltp,
        close: tick.ltp,
        volume: 0
      };
      candleStartTime[idx] = candleTime;
    } else {
      // Update existing candle
      currentCandle[idx].high = Math.max(currentCandle[idx].high, tick.ltp);
      currentCandle[idx].low = Math.min(currentCandle[idx].low, tick.ltp);
      currentCandle[idx].close = tick.ltp;
      currentCandle[idx].volume += Math.floor(Math.random() * 1000);
    }

    emit('candle-update', { index: idx, candle: { ...currentCandle[idx] } });
  }

  // ── Demo Mode Start ──
  function startDemo() {
    isDemo = true;
    console.log('[MarketData] Starting demo mode...');

    // Generate historical candles
    candles.NIFTY = generateHistoricalCandles('NIFTY', 80, 15);
    candles.SENSEX = generateHistoricalCandles('SENSEX', 80, 15);

    // Set initial prices from last candle
    const lastNifty = candles.NIFTY[candles.NIFTY.length - 1];
    const lastSensex = candles.SENSEX[candles.SENSEX.length - 1];
    demoState.NIFTY.price = lastNifty.close;
    demoState.NIFTY.open = lastNifty.open;
    demoState.NIFTY.dayHigh = Math.max(...candles.NIFTY.slice(-26).map(c => c.high));
    demoState.NIFTY.dayLow = Math.min(...candles.NIFTY.slice(-26).map(c => c.low));

    demoState.SENSEX.price = lastSensex.close;
    demoState.SENSEX.open = lastSensex.open;
    demoState.SENSEX.dayHigh = Math.max(...candles.SENSEX.slice(-26).map(c => c.high));
    demoState.SENSEX.dayLow = Math.min(...candles.SENSEX.slice(-26).map(c => c.low));

    emit('historical-data', { index: 'NIFTY', candles: candles.NIFTY });
    emit('historical-data', { index: 'SENSEX', candles: candles.SENSEX });

    // Start ticking
    tickInterval = setInterval(() => {
      const niftyTick = generateTick('NIFTY');
      const sensexTick = generateTick('SENSEX');

      quoteCache.NIFTY = niftyTick;
      quoteCache.SENSEX = sensexTick;

      emit('tick', niftyTick);
      emit('tick', sensexTick);

      processTick(niftyTick);
      processTick(sensexTick);
    }, 1000);

    emit('connected', { mode: 'demo' });
  }

  // ── Live Mode (Kite API) ──
  function startLive(apiKey, accessToken) {
    isDemo = false;
    console.log('[MarketData] Starting live mode...');

    // SSE connection to our proxy server
    sseSource = new EventSource('/api/stream');

    sseSource.onopen = () => {
      emit('connected', { mode: 'live' });
    };

    sseSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'tick') {
          quoteCache[data.index] = data;
          emit('tick', data);
          processTick(data);
        }
      } catch (e) {
        console.error('[MarketData] SSE parse error:', e);
      }
    };

    sseSource.onerror = () => {
      emit('disconnected', {});
      // Auto-reconnect after 5s
      setTimeout(() => {
        if (!isDemo) startLive(apiKey, accessToken);
      }, 5000);
    };
  }

  // ── Stop ──
  function stop() {
    if (tickInterval) clearInterval(tickInterval);
    if (candleInterval) clearInterval(candleInterval);
    if (sseSource) sseSource.close();
    tickInterval = null;
    candleInterval = null;
    sseSource = null;
  }

  // ── Getters ──
  function getCandles(index) {
    return candles[index] || [];
  }

  function getQuote(index) {
    return quoteCache[index] || null;
  }

  function getCurrentCandle(index) {
    return currentCandle[index] || null;
  }

  function getDayData(index) {
    return demoState[index] || null;
  }

  function setCurrentIndex(index) {
    currentIndex = index;
    emit('index-changed', { index });
  }

  function getCurrentIndex() {
    return currentIndex;
  }

  function isLive() {
    return !isDemo;
  }

  // ── Generate Demo Option Chain ──
  function generateOptionChain(index) {
    const spot = demoState[index].price;
    const strikes = [];
    const step = index === 'NIFTY' ? 50 : 100;
    const atmStrike = Math.round(spot / step) * step;

    for (let i = -10; i <= 10; i++) {
      const strike = atmStrike + i * step;
      const moneyness = (spot - strike) / spot;

      // Simulate OI and Greeks
      const ceOI = Math.floor((50000 + Math.random() * 200000) * (1 - Math.abs(moneyness) * 3));
      const peOI = Math.floor((50000 + Math.random() * 200000) * (1 + Math.abs(moneyness) * 3));
      const ceVolume = Math.floor(ceOI * (0.1 + Math.random() * 0.3));
      const peVolume = Math.floor(peOI * (0.1 + Math.random() * 0.3));

      // Simulated LTP (intrinsic + time value)
      const daysToExpiry = 3;
      const iv = 0.15 + Math.abs(moneyness) * 0.5 + Math.random() * 0.05;
      const ceIntrinsic = Math.max(0, spot - strike);
      const peIntrinsic = Math.max(0, strike - spot);
      const timeValue = spot * iv * Math.sqrt(daysToExpiry / 365) * 0.4;

      const ceLTP = Math.round((ceIntrinsic + timeValue * (1 - moneyness * 2)) * 100) / 100;
      const peLTP = Math.round((peIntrinsic + timeValue * (1 + moneyness * 2)) * 100) / 100;

      strikes.push({
        strike,
        isATM: i === 0,
        ce: {
          oi: Math.max(0, ceOI),
          oiChange: Math.floor((Math.random() - 0.4) * ceOI * 0.1),
          volume: Math.max(0, ceVolume),
          iv: Math.round(iv * 10000) / 100,
          ltp: Math.max(0.05, ceLTP),
          delta: Math.round((0.5 + moneyness * 5) * 100) / 100,
          gamma: Math.round(Math.random() * 0.005 * 1000) / 1000,
          theta: -Math.round(Math.random() * 5 * 100) / 100,
          vega: Math.round(Math.random() * 10 * 100) / 100
        },
        pe: {
          oi: Math.max(0, peOI),
          oiChange: Math.floor((Math.random() - 0.4) * peOI * 0.1),
          volume: Math.max(0, peVolume),
          iv: Math.round((iv + 0.02) * 10000) / 100,
          ltp: Math.max(0.05, peLTP),
          delta: -Math.round((0.5 - moneyness * 5) * 100) / 100,
          gamma: Math.round(Math.random() * 0.005 * 1000) / 1000,
          theta: -Math.round(Math.random() * 5 * 100) / 100,
          vega: Math.round(Math.random() * 10 * 100) / 100
        }
      });
    }

    return { index, spot, strikes, atmStrike };
  }

  // ── Generate Demo Positions ──
  function generateDemoPositions() {
    const spot = demoState.NIFTY.price;
    const step = 50;
    const atm = Math.round(spot / step) * step;

    return [
      {
        symbol: `NIFTY ${atm} CE`,
        qty: 75,
        avgPrice: Math.round((spot - atm + 50 + Math.random() * 30) * 100) / 100,
        ltp: Math.round((spot - atm + 55 + Math.random() * 20) * 100) / 100,
        type: 'buy',
        signalScore: 4
      },
      {
        symbol: `NIFTY ${atm - 50} PE`,
        qty: -50,
        avgPrice: Math.round((atm - 50 - spot + 60 + Math.random() * 20) * 100) / 100,
        ltp: Math.round((atm - 50 - spot + 55 + Math.random() * 15) * 100) / 100,
        type: 'sell',
        signalScore: 3
      }
    ];
  }

  return {
    on, off, emit,
    startDemo, startLive, stop,
    getCandles, getQuote, getCurrentCandle, getDayData,
    setCurrentIndex, getCurrentIndex, isLive,
    generateOptionChain, generateDemoPositions
  };
})();
