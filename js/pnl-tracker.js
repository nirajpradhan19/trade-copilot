/* ═══════════════════════════════════════════════════
   P&L TRACKER
   Position tracking, real-time P&L, equity curve
   ═══════════════════════════════════════════════════ */

const PnLTracker = (() => {
  let positions = [];
  let closedTrades = [];
  let equityCurve = [];
  let totalRealized = 0;
  let totalUnrealized = 0;

  // ── Initialize with Demo Positions ──
  function initDemo() {
    positions = MarketData.generateDemoPositions();
    updatePnL();
    startEquityCurveTracking();
  }

  // ── Update P&L from Live Quotes ──
  function updatePnL() {
    totalUnrealized = 0;
    positions.forEach(pos => {
      const pnl = (pos.ltp - pos.avgPrice) * pos.qty;
      pos.pnl = Math.round(pnl * 100) / 100;
      pos.pnlPercent = Math.round((pos.ltp - pos.avgPrice) / pos.avgPrice * 10000) / 100;
      totalUnrealized += pos.pnl;
    });

    const totalPnL = totalRealized + totalUnrealized;
    Discipline.updatePnL(totalPnL);
  }

  // ── Simulate Price Updates (Demo) ──
  function simulatePriceUpdates() {
    positions.forEach(pos => {
      const change = pos.ltp * (Math.random() - 0.48) * 0.003;
      pos.ltp = Math.round((pos.ltp + change) * 100) / 100;
    });
    updatePnL();
  }

  // ── Equity Curve ──
  let equityInterval = null;
  function startEquityCurveTracking() {
    equityInterval = setInterval(() => {
      const now = Math.floor(Date.now() / 1000);
      const totalPnL = totalRealized + totalUnrealized;
      equityCurve.push({ time: now, value: Math.round(totalPnL) });

      // Keep last 500 points
      if (equityCurve.length > 500) equityCurve.shift();
    }, 5000);
  }

  // ── Add Filled Order ──
  function addFilledOrder(order) {
    const existingIndex = positions.findIndex(p => p.symbol === order.symbol);
    const orderQty = order.transaction === 'BUY' ? order.qty : -order.qty;

    if (existingIndex >= 0) {
      const pos = positions[existingIndex];
      const newQty = pos.qty + orderQty;

      if (newQty === 0) {
        // Position fully closed
        const realized = (order.avgPrice - pos.avgPrice) * Math.abs(pos.qty) * (pos.qty > 0 ? 1 : -1);
        totalRealized += Math.round(realized * 100) / 100;
        closedTrades.push({ symbol: pos.symbol, pnl: Math.round(realized * 100) / 100, closedAt: Date.now() });
        positions.splice(existingIndex, 1);
      } else if ((pos.qty > 0 && newQty > 0) || (pos.qty < 0 && newQty < 0)) {
        // Adding to existing position (average price calculation)
        const totalCost = (pos.avgPrice * Math.abs(pos.qty)) + (order.avgPrice * Math.abs(orderQty));
        pos.qty = newQty;
        pos.avgPrice = Math.round((totalCost / Math.abs(newQty)) * 100) / 100;
      } else {
        // Reversing position
        pos.qty = newQty;
        pos.avgPrice = order.avgPrice;
      }
    } else {
      // New position
      positions.push({
        symbol: order.symbol,
        index: order.index,
        strike: order.strike,
        optionType: order.optionType,
        qty: orderQty,
        avgPrice: order.avgPrice,
        ltp: order.avgPrice,
        pnl: 0,
        pnlPercent: 0,
        signalScore: order.signalScore || 4,
        product: order.product
      });
    }

    updatePnL();
    render();
  }

  // ── Render Positions Table ──
  function renderPositionsTable() {
    const tbody = document.getElementById('positions-body');
    if (!tbody) return;

    if (positions.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="text-center text-muted" style="padding:40px">No open positions</td></tr>';
      return;
    }

    tbody.innerHTML = positions.map((pos, idx) => {
      const pnlClass = pos.pnl >= 0 ? 'pnl-positive' : 'pnl-negative';
      const signalLevel = typeof SignalEngine !== 'undefined' ? SignalEngine.getSignalLevel(pos.signalScore || 0) : { emoji: '🎯' };
      return `
        <tr>
          <td class="text-bold">${pos.symbol}</td>
          <td class="mono">${pos.qty > 0 ? '+' : ''}${pos.qty}</td>
          <td class="mono">₹${pos.avgPrice ? pos.avgPrice.toFixed(2) : '0.00'}</td>
          <td class="mono">₹${pos.ltp ? pos.ltp.toFixed(2) : '0.00'}</td>
          <td class="mono ${pnlClass}">₹${(pos.pnl || 0).toFixed(0)}</td>
          <td class="mono ${pnlClass}">${(pos.pnlPercent || 0) > 0 ? '+' : ''}${(pos.pnlPercent || 0)}%</td>
          <td><span class="badge ${pos.signalScore >= 4 ? 'badge--bullish' : pos.signalScore >= 3 ? 'badge--warning' : 'badge--bearish'}">${signalLevel.emoji} ${pos.signalScore || '?'}/5</span></td>
          <td class="text-right">
            <button class="btn btn--sm btn--danger" onclick="TradeEngine.exitPosition(PnLTracker.getPositions()[${idx}])">Exit</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  // ── Render Summary Stats ──
  function renderSummary() {
    const totalPnL = totalRealized + totalUnrealized;

    const elRealized = document.getElementById('pos-realized');
    const elUnrealized = document.getElementById('pos-unrealized');
    const elTotal = document.getElementById('pos-total');
    const elCount = document.getElementById('pos-count');

    if (elRealized) {
      elRealized.textContent = `₹${totalRealized.toFixed(0)}`;
      elRealized.className = `stat-card__value ${totalRealized >= 0 ? 'positive' : 'negative'}`;
    }
    if (elUnrealized) {
      elUnrealized.textContent = `₹${totalUnrealized.toFixed(0)}`;
      elUnrealized.className = `stat-card__value ${totalUnrealized >= 0 ? 'positive' : 'negative'}`;
    }
    if (elTotal) {
      elTotal.textContent = `₹${totalPnL.toFixed(0)}`;
      elTotal.className = `stat-card__value ${totalPnL >= 0 ? 'positive' : 'negative'}`;
    }
    if (elCount) {
      elCount.textContent = positions.length;
    }
  }

  // ── Render Equity Curve ──
  let equityChart = null;
  function renderEquityCurve() {
    const container = document.getElementById('equity-chart');
    if (!container || typeof LightweightCharts === 'undefined' || equityCurve.length < 2) return;

    if (!equityChart) {
      container.innerHTML = '';
      equityChart = LightweightCharts.createChart(container, {
        width: container.clientWidth,
        height: container.clientHeight,
        layout: {
          background: { type: 'solid', color: '#FFFFFF' },
          textColor: '#5A6178',
          fontFamily: "'Inter', sans-serif",
          fontSize: 11
        },
        grid: {
          vertLines: { color: '#F0F2F7' },
          horzLines: { color: '#F0F2F7' }
        },
        rightPriceScale: { borderColor: '#E8EBF2' },
        timeScale: { borderColor: '#E8EBF2', timeVisible: true }
      });

      const series = equityChart.addAreaSeries({
        lineColor: '#4F6AFF',
        topColor: 'rgba(79, 106, 255, 0.2)',
        bottomColor: 'rgba(79, 106, 255, 0.02)',
        lineWidth: 2
      });

      series.setData(equityCurve);

      const resizeObserver = new ResizeObserver(entries => {
        for (const entry of entries) {
          equityChart.applyOptions({ width: entry.contentRect.width, height: entry.contentRect.height });
        }
      });
      resizeObserver.observe(container);
    }
  }

  // ── Full Render ──
  function render() {
    simulatePriceUpdates();
    renderPositionsTable();
    renderSummary();
  }

  // ── Getters ──
  function getPositions() { return positions; }
  function getTotalPnL() { return totalRealized + totalUnrealized; }
  function getTradeCount() { return Discipline.getState().tradeCount; }
  function getEquityCurve() { return equityCurve; }

  return {
    initDemo, render,
    addFilledOrder,
    updatePnL, simulatePriceUpdates,
    renderPositionsTable, renderSummary, renderEquityCurve,
    getPositions, getTotalPnL, getTradeCount, getEquityCurve
  };
})();
