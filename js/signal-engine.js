/* ═══════════════════════════════════════════════════
   SIGNAL ENGINE
   6-Scenario Decision Matrix from VWAP + MACD Strategy
   ═══════════════════════════════════════════════════ */

const SignalEngine = (() => {

  // ── State ──
  let currentSignal = null;
  let signalHistory = [];
  let previousPCRDirection = null; // Track PCR changes for scenarios 5 & 6
  let previousVWAPPosition = null; // Track VWAP crossovers

  // ── Settings (defaults, overridable) ──
  let settings = {
    macdFast: 12,
    macdSlow: 26,
    macdSignal: 9,
    rsiPeriod: 14,
    minSignalScore: 4
  };

  function updateSettings(newSettings) {
    Object.assign(settings, newSettings);
  }

  // ── Evaluate All 5 Factors ──
  function evaluateFactors(candles, optionChain) {
    if (!candles || candles.length < 30) {
      return {
        factors: getEmptyFactors(),
        score: 0,
        direction: 'NEUTRAL',
        scenario: null,
        message: 'Insufficient data — need at least 30 candles'
      };
    }

    const lastCandle = candles[candles.length - 1];
    const vwapData = Indicators.getLatestVWAP(candles);
    const macdData = Indicators.getLatestMACD(candles, settings.macdFast, settings.macdSlow, settings.macdSignal);
    const dayHL = Indicators.getDayHighLow(candles);
    const pcr = optionChain ? Indicators.calculatePCR(optionChain) : null;
    const rsi = Indicators.getLatestRSI(candles, settings.rsiPeriod);

    // ── Factor 1: 15-Min Candle Color ──
    const candleGreen = lastCandle.close > lastCandle.open;
    const candleColor = candleGreen ? 'GREEN' : 'RED';

    // ── Factor 2: Price vs VWAP ──
    const vwapValue = vwapData ? vwapData.vwap : null;
    let priceAboveVWAP = null;
    let vwapCrossover = false;
    if (vwapValue) {
      priceAboveVWAP = lastCandle.close > vwapValue;
      // Detect VWAP crossover (for scenarios 5 & 6)
      if (previousVWAPPosition !== null && previousVWAPPosition !== priceAboveVWAP) {
        vwapCrossover = true;
      }
      previousVWAPPosition = priceAboveVWAP;
    }

    // ── Factor 3: MACD vs Signal Line ──
    let macdBullish = null;
    let macdCrossover = false;
    if (macdData) {
      macdBullish = macdData.bullish;
      macdCrossover = macdData.crossover;
    }

    // ── Factor 4: Day High/Low Breakout ──
    let crossedDayHigh = false;
    let crossedDayLow = false;
    if (dayHL.high && dayHL.low) {
      // Check if current candle crosses day extremes
      crossedDayHigh = lastCandle.close >= dayHL.high * 0.999; // within 0.1% of day high
      crossedDayLow = lastCandle.close <= dayHL.low * 1.001;
    }

    // ── Factor 5: PCR Direction (Green vs Red) ──
    let pcrBullish = null; // greenAboveRed = bullish
    let pcrChanged = false;
    if (pcr) {
      pcrBullish = pcr.greenAboveRed;
      if (previousPCRDirection !== null && previousPCRDirection !== pcrBullish) {
        pcrChanged = true;
      }
      previousPCRDirection = pcrBullish;
    }

    // ── Build Factors Object ──
    const factors = {
      candle: {
        value: candleColor,
        bullish: candleGreen,
        label: candleGreen ? 'Green (Bullish)' : 'Red (Bearish)'
      },
      vwap: {
        value: vwapValue ? vwapValue.toFixed(2) : '—',
        bullish: priceAboveVWAP,
        crossover: vwapCrossover,
        label: priceAboveVWAP === null ? '—' :
               vwapCrossover ? (priceAboveVWAP ? 'Crossed Above VWAP ↑' : 'Crossed Below VWAP ↓') :
               (priceAboveVWAP ? 'Above VWAP' : 'Below VWAP')
      },
      macd: {
        value: macdData ? `${macdData.macd.toFixed(2)}` : '—',
        bullish: macdBullish,
        crossover: macdCrossover,
        label: macdBullish === null ? '—' :
               macdBullish ? 'MACD > Signal (Green bars)' : 'MACD < Signal (Red bars)'
      },
      dayHL: {
        high: dayHL.high ? dayHL.high.toFixed(2) : '—',
        low: dayHL.low ? dayHL.low.toFixed(2) : '—',
        crossedHigh: crossedDayHigh,
        crossedLow: crossedDayLow,
        bullish: crossedDayHigh,
        bearish: crossedDayLow,
        label: crossedDayHigh ? 'Crossed Day High ↑' :
               crossedDayLow ? 'Crossed Day Low ↓' : 'Within Range'
      },
      pcr: {
        value: pcr ? pcr.pcrOI.toFixed(2) : '—',
        bullish: pcrBullish,
        changed: pcrChanged,
        label: pcrBullish === null ? '—' :
               pcrChanged ? (pcrBullish ? 'Changed: Now Green > Red ↑' : 'Changed: Now Red > Green ↓') :
               (pcrBullish ? 'Green > Red (Bullish)' : 'Red > Green (Bearish)')
      },
      rsi: rsi ? { value: rsi.value, overbought: rsi.overbought, oversold: rsi.oversold } : null
    };

    // ── Match Scenarios (from VWAP+MACD Strategy Excel) ──
    const result = matchScenario(factors);

    return {
      factors,
      score: result.score,
      direction: result.direction,
      scenario: result.scenario,
      message: result.message,
      timestamp: Date.now()
    };
  }

  // ── 6-Scenario Matcher ──
  function matchScenario(f) {
    // Count confirmations for long/short
    let longScore = 0;
    let shortScore = 0;

    // Factor scoring for LONG
    if (f.candle.bullish) longScore++;
    if (f.vwap.bullish === true) longScore++;
    if (f.macd.bullish === true) longScore++;
    if (f.dayHL.crossedHigh) longScore++;
    if (f.pcr.bullish === true) longScore++;

    // Factor scoring for SHORT
    if (!f.candle.bullish) shortScore++;
    if (f.vwap.bullish === false) shortScore++;
    if (f.macd.bullish === false) shortScore++;
    if (f.dayHL.crossedLow) shortScore++;
    if (f.pcr.bullish === false) shortScore++;

    // ── Scenario Detection ──
    let scenario = null;
    let direction = 'NEUTRAL';
    let score = 0;
    let message = '';

    // Scenario 1: Classic Short
    // Red + Below VWAP + MACD bearish + Crossed Day Low + PCR Red>Green
    if (!f.candle.bullish && f.vwap.bullish === false && f.macd.bullish === false &&
        f.dayHL.crossedLow && f.pcr.bullish === false) {
      scenario = 1;
      direction = 'SHORT';
      score = 5;
      message = 'Scenario 1: Classic Short — All 5 confirmations met (Red + Below VWAP + MACD bearish + Day Low + PCR Red>Green)';
    }
    // Scenario 2: Classic Long
    // Green + Above VWAP + MACD bullish + Crossed Day High + PCR Green>Red
    else if (f.candle.bullish && f.vwap.bullish === true && f.macd.bullish === true &&
             f.dayHL.crossedHigh && f.pcr.bullish === true) {
      scenario = 2;
      direction = 'LONG';
      score = 5;
      message = 'Scenario 2: Classic Long — All 5 confirmations met (Green + Above VWAP + MACD bullish + Day High + PCR Green>Red)';
    }
    // Scenario 3: Long despite Red candle (VWAP overrides)
    // Red + Above VWAP + MACD bullish + Crossed Day High + PCR Green>Red
    else if (!f.candle.bullish && f.vwap.bullish === true && f.macd.bullish === true &&
             f.dayHL.crossedHigh && f.pcr.bullish === true) {
      scenario = 3;
      direction = 'LONG';
      score = 4;
      message = 'Scenario 3: LONG despite Red candle — VWAP + MACD + PCR override candle color';
    }
    // Scenario 4: Short despite Green candle (VWAP overrides)
    // Green + Below VWAP + MACD bearish + Crossed Day Low + PCR Red>Green
    else if (f.candle.bullish && f.vwap.bullish === false && f.macd.bullish === false &&
             f.dayHL.crossedLow && f.pcr.bullish === false) {
      scenario = 4;
      direction = 'SHORT';
      score = 4;
      message = 'Scenario 4: SHORT despite Green candle — VWAP + MACD + PCR override candle color';
    }
    // Scenario 5: Reversal Long (VWAP crossover + PCR flip)
    // Red + VWAP crossed from below to above + MACD still bearish + Day High + PCR changed to Green>Red
    else if (!f.candle.bullish && f.vwap.crossover && f.vwap.bullish === true && f.pcr.changed && f.pcr.bullish === true) {
      scenario = 5;
      direction = 'LONG';
      score = 4;
      message = 'Scenario 5: REVERSAL LONG — VWAP crossover ↑ + PCR flipped to Green>Red';
    }
    // Scenario 6: Reversal Short (VWAP crossover + PCR flip)
    // Green + VWAP crossed from above to below + MACD still bullish + Day Low + PCR changed to Red>Green
    else if (f.candle.bullish && f.vwap.crossover && f.vwap.bullish === false && f.pcr.changed && f.pcr.bullish === false) {
      scenario = 6;
      direction = 'SHORT';
      score = 4;
      message = 'Scenario 6: REVERSAL SHORT — VWAP crossover ↓ + PCR flipped to Red>Green';
    }
    // No exact scenario match — use score-based
    else {
      if (longScore > shortScore && longScore >= 3) {
        direction = 'LONG';
        score = longScore;
        message = `${longScore}/5 Long confirmations — ${longScore >= 4 ? 'Moderate signal' : 'Weak signal, proceed with caution'}`;
      } else if (shortScore > longScore && shortScore >= 3) {
        direction = 'SHORT';
        score = shortScore;
        message = `${shortScore}/5 Short confirmations — ${shortScore >= 4 ? 'Moderate signal' : 'Weak signal, proceed with caution'}`;
      } else {
        direction = 'NEUTRAL';
        score = Math.max(longScore, shortScore);
        message = `Insufficient confirmations (Long: ${longScore}/5, Short: ${shortScore}/5) — NO TRADE`;
      }
    }

    return { scenario, direction, score, message };
  }

  // ── Validate a Trade Against Current Signal ──
  function validateTrade(tradeDirection) {
    if (!currentSignal) {
      return {
        valid: false,
        score: 0,
        message: '⚠️ No signal data available — cannot validate trade'
      };
    }

    const alignsWithSignal = tradeDirection.toUpperCase() === currentSignal.direction;
    const score = currentSignal.score;

    if (!alignsWithSignal) {
      return {
        valid: false,
        score,
        message: `🔴 TRADE AGAINST SIGNAL — You're going ${tradeDirection} but signal says ${currentSignal.direction} (${score}/5)`
      };
    }

    if (score < settings.minSignalScore) {
      return {
        valid: false,
        score,
        message: `🟡 WEAK SIGNAL — Only ${score}/5 confirmations (minimum ${settings.minSignalScore} required)`
      };
    }

    return {
      valid: true,
      score,
      message: `✅ Trade aligns with signal — ${currentSignal.direction} (${score}/5) — ${currentSignal.message}`
    };
  }

  // ── Get Signal Strength Level ──
  function getSignalLevel(score) {
    if (score >= 5) return { level: 'STRONG', color: 'var(--signal-strong)', emoji: '🟢' };
    if (score >= 4) return { level: 'MODERATE', color: 'var(--signal-moderate)', emoji: '🟡' };
    if (score >= 3) return { level: 'WEAK', color: 'var(--signal-weak)', emoji: '🟠' };
    return { level: 'NO TRADE', color: 'var(--signal-none)', emoji: '🔴' };
  }

  // ── Update Signal (called periodically) ──
  function update(candles, optionChain) {
    const result = evaluateFactors(candles, optionChain);

    // Check if signal changed
    const signalChanged = !currentSignal ||
      currentSignal.direction !== result.direction ||
      currentSignal.score !== result.score;

    currentSignal = result;

    if (signalChanged && result.score >= 3) {
      signalHistory.push({
        ...result,
        id: signalHistory.length + 1
      });

      // Keep last 50 signals
      if (signalHistory.length > 50) signalHistory.shift();

      MarketData.emit('signal-change', result);
    }

    MarketData.emit('signal-update', result);
    return result;
  }

  // ── Getters ──
  function getCurrentSignal() { return currentSignal; }
  function getSignalHistory() { return signalHistory; }

  function getEmptyFactors() {
    return {
      candle: { value: '—', bullish: null, label: '—' },
      vwap: { value: '—', bullish: null, crossover: false, label: '—' },
      macd: { value: '—', bullish: null, crossover: false, label: '—' },
      dayHL: { high: '—', low: '—', crossedHigh: false, crossedLow: false, bullish: false, bearish: false, label: '—' },
      pcr: { value: '—', bullish: null, changed: false, label: '—' }
    };
  }

  return {
    update, evaluateFactors, validateTrade,
    getCurrentSignal, getSignalHistory, getSignalLevel,
    updateSettings
  };
})();
