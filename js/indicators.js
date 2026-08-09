/* ═══════════════════════════════════════════════════
   TECHNICAL INDICATORS
   VWAP, MACD, RSI, PCR — pure calculation functions
   ═══════════════════════════════════════════════════ */

const Indicators = (() => {

  // ── VWAP (Volume Weighted Average Price) ──
  // Resets at market open each day
  function calculateVWAP(candles) {
    if (!candles || candles.length === 0) return [];

    let cumulativeTPV = 0; // typical price * volume
    let cumulativeVolume = 0;
    const vwapData = [];
    let sumSquaredDev = 0;

    candles.forEach((c, i) => {
      const typicalPrice = (c.high + c.low + c.close) / 3;
      const vol = c.volume || 1;

      cumulativeTPV += typicalPrice * vol;
      cumulativeVolume += vol;

      const vwap = cumulativeTPV / cumulativeVolume;

      // Standard deviation for bands
      sumSquaredDev += vol * Math.pow(typicalPrice - vwap, 2);
      const stdDev = Math.sqrt(sumSquaredDev / cumulativeVolume);

      vwapData.push({
        time: c.time,
        vwap: Math.round(vwap * 100) / 100,
        upperBand1: Math.round((vwap + stdDev) * 100) / 100,
        lowerBand1: Math.round((vwap - stdDev) * 100) / 100,
        upperBand2: Math.round((vwap + 2 * stdDev) * 100) / 100,
        lowerBand2: Math.round((vwap - 2 * stdDev) * 100) / 100
      });
    });

    return vwapData;
  }

  // Get latest VWAP value
  function getLatestVWAP(candles) {
    const vwapData = calculateVWAP(candles);
    return vwapData.length > 0 ? vwapData[vwapData.length - 1] : null;
  }

  // ── EMA (Exponential Moving Average) ──
  function calculateEMA(values, period) {
    if (values.length < period) return [];

    const multiplier = 2 / (period + 1);
    const emaValues = [];

    // SMA for first value
    let sum = 0;
    for (let i = 0; i < period; i++) {
      sum += values[i];
    }
    emaValues.push(sum / period);

    // EMA for remaining
    for (let i = period; i < values.length; i++) {
      const ema = (values[i] - emaValues[emaValues.length - 1]) * multiplier + emaValues[emaValues.length - 1];
      emaValues.push(ema);
    }

    return emaValues;
  }

  // ── MACD (Moving Average Convergence Divergence) ──
  // Default: fast=12, slow=26, signal=9
  function calculateMACD(candles, fastPeriod = 12, slowPeriod = 26, signalPeriod = 9) {
    if (!candles || candles.length < slowPeriod + signalPeriod) return [];

    const closes = candles.map(c => c.close);
    const fastEMA = calculateEMA(closes, fastPeriod);
    const slowEMA = calculateEMA(closes, slowPeriod);

    // MACD line = Fast EMA - Slow EMA
    // Align arrays (slow EMA starts later)
    const offset = slowPeriod - fastPeriod;
    const macdLine = [];
    for (let i = 0; i < slowEMA.length; i++) {
      macdLine.push(fastEMA[i + offset] - slowEMA[i]);
    }

    // Signal line = EMA of MACD line
    const signalLine = calculateEMA(macdLine, signalPeriod);

    // Build result aligned to candle times
    const result = [];
    const startIdx = slowPeriod - 1 + signalPeriod - 1;

    for (let i = 0; i < signalLine.length; i++) {
      const candleIdx = startIdx + i;
      if (candleIdx >= candles.length) break;

      const macdIdx = i + signalPeriod - 1;
      const macd = macdLine[macdIdx];
      const signal = signalLine[i];
      const histogram = macd - signal;

      result.push({
        time: candles[candleIdx].time,
        macd: Math.round(macd * 100) / 100,
        signal: Math.round(signal * 100) / 100,
        histogram: Math.round(histogram * 100) / 100,
        bullish: macd > signal,
        crossover: i > 0 ? (macd > signal) !== (macdLine[macdIdx - 1] > signalLine[i - 1]) : false
      });
    }

    return result;
  }

  // Get latest MACD
  function getLatestMACD(candles, fast, slow, sig) {
    const macdData = calculateMACD(candles, fast, slow, sig);
    return macdData.length > 0 ? macdData[macdData.length - 1] : null;
  }

  // ── RSI (Relative Strength Index) ──
  function calculateRSI(candles, period = 14) {
    if (!candles || candles.length < period + 1) return [];

    const closes = candles.map(c => c.close);
    const rsiData = [];

    // Calculate initial avg gain/loss
    let avgGain = 0;
    let avgLoss = 0;

    for (let i = 1; i <= period; i++) {
      const change = closes[i] - closes[i - 1];
      if (change > 0) avgGain += change;
      else avgLoss += Math.abs(change);
    }

    avgGain /= period;
    avgLoss /= period;

    // RSI for first point
    let rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    let rsi = 100 - (100 / (1 + rs));

    rsiData.push({
      time: candles[period].time,
      value: Math.round(rsi * 100) / 100,
      overbought: rsi > 70,
      oversold: rsi < 30
    });

    // Smooth RSI for remaining
    for (let i = period + 1; i < closes.length; i++) {
      const change = closes[i] - closes[i - 1];
      const gain = change > 0 ? change : 0;
      const loss = change < 0 ? Math.abs(change) : 0;

      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;

      rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
      rsi = 100 - (100 / (1 + rs));

      rsiData.push({
        time: candles[i].time,
        value: Math.round(rsi * 100) / 100,
        overbought: rsi > 70,
        oversold: rsi < 30
      });
    }

    return rsiData;
  }

  // Get latest RSI
  function getLatestRSI(candles, period) {
    const rsiData = calculateRSI(candles, period);
    return rsiData.length > 0 ? rsiData[rsiData.length - 1] : null;
  }

  // ── PCR (Put-Call Ratio) from Option Chain ──
  function calculatePCR(optionChain) {
    if (!optionChain || !optionChain.strikes) return null;

    let totalCallOI = 0;
    let totalPutOI = 0;
    let totalCallVolume = 0;
    let totalPutVolume = 0;

    optionChain.strikes.forEach(s => {
      totalCallOI += s.ce.oi;
      totalPutOI += s.pe.oi;
      totalCallVolume += s.ce.volume;
      totalPutVolume += s.pe.volume;
    });

    const pcrOI = totalCallOI > 0 ? Math.round((totalPutOI / totalCallOI) * 100) / 100 : 0;
    const pcrVolume = totalCallVolume > 0 ? Math.round((totalPutVolume / totalCallVolume) * 100) / 100 : 0;

    return {
      pcrOI,
      pcrVolume,
      totalCallOI,
      totalPutOI,
      totalCallVolume,
      totalPutVolume,
      bullish: pcrOI > 1, // More puts = bullish (put writers confident)
      // Green above Red = bullish (call/put ratio favors calls)
      greenAboveRed: pcrOI > 1 // This maps to "Green line above Red" in the strategy
    };
  }

  // ── Max Pain Calculation ──
  function calculateMaxPain(optionChain) {
    if (!optionChain || !optionChain.strikes || optionChain.strikes.length === 0) return null;

    let minPain = Infinity;
    let maxPainStrike = 0;

    optionChain.strikes.forEach(targetStrike => {
      let totalPain = 0;

      optionChain.strikes.forEach(s => {
        // Call pain: if spot closes above strike, call writers pay
        const callIntrinsic = Math.max(0, targetStrike.strike - s.strike);
        totalPain += callIntrinsic * s.ce.oi;

        // Put pain: if spot closes below strike, put writers pay
        const putIntrinsic = Math.max(0, s.strike - targetStrike.strike);
        totalPain += putIntrinsic * s.pe.oi;
      });

      if (totalPain < minPain) {
        minPain = totalPain;
        maxPainStrike = targetStrike.strike;
      }
    });

    return {
      strike: maxPainStrike,
      spotDiff: optionChain.spot - maxPainStrike,
      spotDiffPercent: Math.round((optionChain.spot - maxPainStrike) / optionChain.spot * 10000) / 100
    };
  }

  // ── Support & Resistance Detection ──
  function detectSupportResistance(candles, lookback = 20) {
    if (!candles || candles.length < lookback) return { support: [], resistance: [] };

    const recent = candles.slice(-lookback);
    const highs = recent.map(c => c.high);
    const lows = recent.map(c => c.low);

    // Simple pivot point detection
    const resistance = [];
    const support = [];

    for (let i = 2; i < recent.length - 2; i++) {
      // Swing high
      if (highs[i] > highs[i - 1] && highs[i] > highs[i - 2] &&
          highs[i] > highs[i + 1] && highs[i] > highs[i + 2]) {
        resistance.push({ price: highs[i], time: recent[i].time });
      }
      // Swing low
      if (lows[i] < lows[i - 1] && lows[i] < lows[i - 2] &&
          lows[i] < lows[i + 1] && lows[i] < lows[i + 2]) {
        support.push({ price: lows[i], time: recent[i].time });
      }
    }

    return { support, resistance };
  }

  // ── Day High / Low ──
  function getDayHighLow(candles) {
    if (!candles || candles.length === 0) return { high: 0, low: 0 };

    // Get today's candles (approximate by taking recent candles)
    const todayCandles = candles.slice(-26); // ~26 fifteen-min candles in a trading day
    const high = Math.max(...todayCandles.map(c => c.high));
    const low = Math.min(...todayCandles.map(c => c.low));

    return { high, low };
  }

  return {
    calculateVWAP, getLatestVWAP,
    calculateEMA,
    calculateMACD, getLatestMACD,
    calculateRSI, getLatestRSI,
    calculatePCR, calculateMaxPain,
    detectSupportResistance, getDayHighLow
  };
})();
