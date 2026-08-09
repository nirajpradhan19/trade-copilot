/* ═══════════════════════════════════════════════════
   OPTION CHAIN MODULE
   Live option chain, OI analysis, Max Pain, PCR
   ═══════════════════════════════════════════════════ */

const OptionChain = (() => {
  let currentData = null;
  let refreshInterval = null;

  // ── Refresh Data ──
  function refresh() {
    const index = MarketData.getCurrentIndex();
    currentData = MarketData.generateOptionChain(index);
    render();
    return currentData;
  }

  // ── Start Auto-Refresh ──
  function startAutoRefresh(intervalMs = 3000) {
    refresh();
    refreshInterval = setInterval(refresh, intervalMs);
  }

  function stopAutoRefresh() {
    if (refreshInterval) clearInterval(refreshInterval);
  }

  // ── Render Option Chain Table ──
  function render() {
    if (!currentData) return;

    renderTable();
    renderStats();
  }

  function renderTable() {
    const tbody = document.getElementById('oc-body');
    if (!tbody || !currentData) return;

    const formatNum = (n) => {
      if (n >= 100000) return (n / 100000).toFixed(1) + 'L';
      if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
      return n.toString();
    };

    tbody.innerHTML = currentData.strikes.map(s => {
      const atmClass = s.isATM ? 'atm' : '';
      const ceOIChangeClass = s.ce.oiChange > 0 ? 'oi-change positive' : s.ce.oiChange < 0 ? 'oi-change negative' : '';
      const peOIChangeClass = s.pe.oiChange > 0 ? 'oi-change positive' : s.pe.oiChange < 0 ? 'oi-change negative' : '';

      return `
        <tr class="${atmClass}">
          <td>${formatNum(s.ce.oi)}</td>
          <td class="${ceOIChangeClass}">${s.ce.oiChange > 0 ? '+' : ''}${formatNum(s.ce.oiChange)}</td>
          <td>${formatNum(s.ce.volume)}</td>
          <td>${s.ce.iv.toFixed(1)}%</td>
          <td class="mono ${s.ce.ltp > 0 ? 'text-bullish' : ''}">${s.ce.ltp.toFixed(2)}</td>
          <td class="strike-col">${s.strike}</td>
          <td class="mono ${s.pe.ltp > 0 ? 'text-bearish' : ''}">${s.pe.ltp.toFixed(2)}</td>
          <td>${s.pe.iv.toFixed(1)}%</td>
          <td>${formatNum(s.pe.volume)}</td>
          <td class="${peOIChangeClass}">${s.pe.oiChange > 0 ? '+' : ''}${formatNum(s.pe.oiChange)}</td>
          <td>${formatNum(s.pe.oi)}</td>
        </tr>
      `;
    }).join('');
  }

  function renderStats() {
    if (!currentData) return;

    // PCR
    const pcr = Indicators.calculatePCR(currentData);
    const elPCR = document.getElementById('oc-pcr');
    const elPCRTrend = document.getElementById('oc-pcr-trend');
    if (elPCR && pcr) {
      elPCR.textContent = pcr.pcrOI.toFixed(2);
      elPCR.className = `stat-card__value ${pcr.bullish ? 'positive' : 'negative'}`;
    }
    if (elPCRTrend && pcr) {
      elPCRTrend.textContent = pcr.bullish ?
        `Bullish — Puts OI (${(pcr.totalPutOI/100000).toFixed(1)}L) > Calls OI (${(pcr.totalCallOI/100000).toFixed(1)}L)` :
        `Bearish — Calls OI (${(pcr.totalCallOI/100000).toFixed(1)}L) > Puts OI (${(pcr.totalPutOI/100000).toFixed(1)}L)`;
    }

    // Max Pain
    const maxPain = Indicators.calculateMaxPain(currentData);
    const elMaxPain = document.getElementById('oc-maxpain');
    const elMaxPainDiff = document.getElementById('oc-maxpain-diff');
    if (elMaxPain && maxPain) {
      elMaxPain.textContent = maxPain.strike.toLocaleString();
    }
    if (elMaxPainDiff && maxPain) {
      const diff = maxPain.spotDiff;
      elMaxPainDiff.textContent = `Spot is ${diff > 0 ? 'above' : 'below'} Max Pain by ${Math.abs(diff).toFixed(0)} pts (${Math.abs(maxPain.spotDiffPercent)}%)`;
    }

    // Header badges
    const elIndex = document.getElementById('oc-index');
    const elSpot = document.getElementById('oc-spot');
    if (elIndex) elIndex.textContent = currentData.index;
    if (elSpot) elSpot.textContent = `Spot: ${currentData.spot.toFixed(2)}`;
  }

  // ── Getters ──
  function getData() { return currentData; }
  function getPCR() { return currentData ? Indicators.calculatePCR(currentData) : null; }
  function getMaxPain() { return currentData ? Indicators.calculateMaxPain(currentData) : null; }

  return {
    refresh, startAutoRefresh, stopAutoRefresh,
    render, getData, getPCR, getMaxPain
  };
})();
