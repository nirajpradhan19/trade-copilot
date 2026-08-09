/* ═══════════════════════════════════════════════════
   CHART MODULE
   Candlestick chart with VWAP overlay and MACD sub-chart
   Uses TradingView Lightweight Charts (loaded via CDN)
   ═══════════════════════════════════════════════════ */

const ChartModule = (() => {
  let mainChart = null;
  let macdChart = null;
  let candleSeries = null;
  let vwapLine = null;
  let vwapUpper = null;
  let vwapLower = null;
  let dayHighLine = null;
  let dayLowLine = null;
  let macdLineSeries = null;
  let macdSignalSeries = null;
  let macdHistSeries = null;
  let signalMarkers = [];
  let currentTimeframe = 15;

  const CHART_COLORS = {
    background: '#FFFFFF',
    text: '#5A6178',
    grid: '#F0F2F7',
    border: '#E8EBF2',
    crosshair: '#8B90A0',
    bullish: '#00C48C',
    bearish: '#FF4757',
    vwap: '#4F6AFF',
    vwapBand: 'rgba(79, 106, 255, 0.08)',
    dayHigh: 'rgba(0, 196, 140, 0.5)',
    dayLow: 'rgba(255, 71, 87, 0.5)',
    macdLine: '#4F6AFF',
    macdSignal: '#FF8C42',
    macdHistBull: 'rgba(0, 196, 140, 0.6)',
    macdHistBear: 'rgba(255, 71, 87, 0.6)'
  };

  function createChartOptions(container) {
    return {
      width: container.clientWidth,
      height: container.clientHeight,
      layout: {
        background: { type: 'solid', color: CHART_COLORS.background },
        textColor: CHART_COLORS.text,
        fontFamily: "'Inter', sans-serif",
        fontSize: 11
      },
      grid: {
        vertLines: { color: CHART_COLORS.grid },
        horzLines: { color: CHART_COLORS.grid }
      },
      crosshair: {
        mode: LightweightCharts.CrosshairMode.Normal,
        vertLine: { color: CHART_COLORS.crosshair, width: 1, style: 2, labelBackgroundColor: '#1B2138' },
        horzLine: { color: CHART_COLORS.crosshair, width: 1, style: 2, labelBackgroundColor: '#1B2138' }
      },
      rightPriceScale: {
        borderColor: CHART_COLORS.border,
        scaleMargins: { top: 0.1, bottom: 0.1 }
      },
      timeScale: {
        borderColor: CHART_COLORS.border,
        timeVisible: true,
        secondsVisible: false
      },
      handleScroll: { vertTouchDrag: false },
      handleScale: { axisPressedMouseMove: true }
    };
  }

  // ── Initialize Main Chart ──
  function initMainChart(containerId) {
    const container = document.getElementById(containerId);
    if (!container || typeof LightweightCharts === 'undefined') {
      console.warn('[Chart] Container not found or LightweightCharts not loaded');
      return;
    }

    container.innerHTML = '';
    mainChart = LightweightCharts.createChart(container, createChartOptions(container));

    // Candlestick series
    candleSeries = mainChart.addCandlestickSeries({
      upColor: CHART_COLORS.bullish,
      downColor: CHART_COLORS.bearish,
      borderUpColor: CHART_COLORS.bullish,
      borderDownColor: CHART_COLORS.bearish,
      wickUpColor: CHART_COLORS.bullish,
      wickDownColor: CHART_COLORS.bearish
    });

    // VWAP line
    vwapLine = mainChart.addLineSeries({
      color: CHART_COLORS.vwap,
      lineWidth: 2,
      lineStyle: 0,
      title: 'VWAP',
      priceLineVisible: false
    });

    // VWAP bands
    vwapUpper = mainChart.addLineSeries({
      color: 'rgba(79, 106, 255, 0.25)',
      lineWidth: 1,
      lineStyle: 2,
      priceLineVisible: false,
      crosshairMarkerVisible: false
    });

    vwapLower = mainChart.addLineSeries({
      color: 'rgba(79, 106, 255, 0.25)',
      lineWidth: 1,
      lineStyle: 2,
      priceLineVisible: false,
      crosshairMarkerVisible: false
    });

    // Resize handler
    const resizeObserver = new ResizeObserver(entries => {
      for (const entry of entries) {
        mainChart.applyOptions({
          width: entry.contentRect.width,
          height: entry.contentRect.height
        });
      }
    });
    resizeObserver.observe(container);
  }

  // ── Initialize MACD Chart ──
  function initMACDChart(containerId) {
    const container = document.getElementById(containerId);
    if (!container || typeof LightweightCharts === 'undefined') return;

    container.innerHTML = '';
    macdChart = LightweightCharts.createChart(container, {
      ...createChartOptions(container),
      rightPriceScale: {
        borderColor: CHART_COLORS.border,
        scaleMargins: { top: 0.15, bottom: 0.15 }
      }
    });

    // MACD histogram
    macdHistSeries = macdChart.addHistogramSeries({
      priceLineVisible: false,
      priceFormat: { type: 'price', precision: 2 }
    });

    // MACD line
    macdLineSeries = macdChart.addLineSeries({
      color: CHART_COLORS.macdLine,
      lineWidth: 2,
      title: 'MACD',
      priceLineVisible: false
    });

    // Signal line
    macdSignalSeries = macdChart.addLineSeries({
      color: CHART_COLORS.macdSignal,
      lineWidth: 1,
      lineStyle: 2,
      title: 'Signal',
      priceLineVisible: false
    });

    // Zero line
    const zeroLine = macdChart.addLineSeries({
      color: 'rgba(139, 144, 160, 0.3)',
      lineWidth: 1,
      lineStyle: 2,
      priceLineVisible: false,
      crosshairMarkerVisible: false
    });

    const resizeObserver = new ResizeObserver(entries => {
      for (const entry of entries) {
        macdChart.applyOptions({
          width: entry.contentRect.width,
          height: entry.contentRect.height
        });
      }
    });
    resizeObserver.observe(container);
  }

  // ── Set Candle Data ──
  function setCandleData(candles) {
    if (!candleSeries || !candles || candles.length === 0) return;

    try {
      candleSeries.setData(candles);

      // Update VWAP
      updateVWAPOverlay(candles);

      // Update MACD
      updateMACDChart(candles);

      // Fit content
      if (mainChart) mainChart.timeScale().fitContent();
      if (macdChart) macdChart.timeScale().fitContent();
    } catch (e) {
      console.error('[Chart] Error setting data:', e);
    }
  }

  // ── Update Single Candle (live) ──
  function updateCandle(candle) {
    if (!candleSeries || !candle) return;
    try {
      candleSeries.update(candle);
    } catch (e) {
      // Ignore timing errors
    }
  }

  // ── Update VWAP Overlay ──
  function updateVWAPOverlay(candles) {
    if (!vwapLine) return;

    const vwapData = Indicators.calculateVWAP(candles);
    if (vwapData.length === 0) return;

    vwapLine.setData(vwapData.map(v => ({ time: v.time, value: v.vwap })));
    vwapUpper.setData(vwapData.map(v => ({ time: v.time, value: v.upperBand1 })));
    vwapLower.setData(vwapData.map(v => ({ time: v.time, value: v.lowerBand1 })));
  }

  // ── Update MACD Sub-Chart ──
  function updateMACDChart(candles) {
    if (!macdHistSeries || !macdLineSeries || !macdSignalSeries) return;

    const macdData = Indicators.calculateMACD(candles);
    if (macdData.length === 0) return;

    macdLineSeries.setData(macdData.map(d => ({ time: d.time, value: d.macd })));
    macdSignalSeries.setData(macdData.map(d => ({ time: d.time, value: d.signal })));
    macdHistSeries.setData(macdData.map(d => ({
      time: d.time,
      value: d.histogram,
      color: d.histogram >= 0 ? CHART_COLORS.macdHistBull : CHART_COLORS.macdHistBear
    })));

    // Sync time scales
    if (mainChart && macdChart) {
      const mainTimeScale = mainChart.timeScale();
      const macdTimeScale = macdChart.timeScale();

      mainTimeScale.subscribeVisibleLogicalRangeChange((range) => {
        if (range) macdTimeScale.setVisibleLogicalRange(range);
      });
    }
  }

  // ── Add Signal Marker ──
  function addSignalMarker(candle, direction, score) {
    if (!candleSeries) return;

    signalMarkers.push({
      time: candle.time,
      position: direction === 'LONG' ? 'belowBar' : 'aboveBar',
      color: direction === 'LONG' ? CHART_COLORS.bullish : CHART_COLORS.bearish,
      shape: direction === 'LONG' ? 'arrowUp' : 'arrowDown',
      text: `${direction} ${score}/5`
    });

    // Keep last 20 markers
    if (signalMarkers.length > 20) signalMarkers.shift();

    candleSeries.setMarkers(signalMarkers);
  }

  // ── Get Charts ──
  function getMainChart() { return mainChart; }
  function getMACDChart() { return macdChart; }

  // ── Cleanup ──
  function destroy() {
    if (mainChart) { mainChart.remove(); mainChart = null; }
    if (macdChart) { macdChart.remove(); macdChart = null; }
    signalMarkers = [];
  }

  return {
    initMainChart, initMACDChart,
    setCandleData, updateCandle,
    updateVWAPOverlay, updateMACDChart,
    addSignalMarker,
    getMainChart, getMACDChart,
    destroy
  };
})();
