/* ═══════════════════════════════════════════════════
   ORDER BOOK MODULE
   UI Renderer for order history and live order updates
   ═══════════════════════════════════════════════════ */

const OrderBook = (() => {
  'use strict';

  function renderTable() {
    const tbody = document.getElementById('orders-body');
    if (!tbody) return;

    const orders = TradeEngine.getOrders();
    if (!orders || orders.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" class="text-center text-muted" style="padding:40px">No orders placed today</td></tr>';
      return;
    }

    tbody.innerHTML = orders.map(order => {
      const isBuy = order.transaction === 'BUY';
      const txnClass = isBuy ? 'text-bullish' : 'text-bearish';
      const statusClass = 
        order.status === 'COMPLETE' ? 'badge--success' :
        order.status === 'OPEN' ? 'badge--info' :
        order.status === 'REJECTED' ? 'badge--danger' : 'badge--warning';

      const canCancel = order.status === 'OPEN';

      return `
        <tr>
          <td class="mono text-muted">${order.time}</td>
          <td class="mono text-bold">${order.symbol}</td>
          <td><span class="${txnClass} text-bold">${order.transaction}</span></td>
          <td class="mono">${order.lots} (${order.qty})</td>
          <td><span class="badge badge--ghost">${order.product}</span></td>
          <td><span class="badge badge--ghost">${order.orderType}</span></td>
          <td class="mono">₹${order.orderType === 'LIMIT' ? order.price.toFixed(2) : (order.avgPrice ? order.avgPrice.toFixed(2) : 'MKT')}</td>
          <td class="mono">₹${order.avgPrice ? order.avgPrice.toFixed(2) : '—'}</td>
          <td><span class="badge ${statusClass}">${order.status}</span></td>
          <td class="text-right">
            ${canCancel ? `<button class="btn btn--sm btn--danger" onclick="OrderBook.cancel('${order.id}')">Cancel</button>` : '—'}
          </td>
        </tr>
      `;
    }).join('');

    renderStats();
  }

  function renderStats() {
    const stats = TradeEngine.getTodayStats();
    const openCount = TradeEngine.getOpenOrders().length;

    const elTotal = document.getElementById('ob-total-orders');
    const elOpen  = document.getElementById('ob-open-orders');
    const elBuys  = document.getElementById('ob-buy-orders');
    const elSells = document.getElementById('ob-sell-orders');

    if (elTotal) elTotal.textContent = stats.totalOrders;
    if (elOpen)  elOpen.textContent  = openCount;
    if (elBuys)  elBuys.textContent  = stats.buyOrders;
    if (elSells) elSells.textContent = stats.sellOrders;
  }

  function cancel(orderId) {
    TradeEngine.cancelOrder(orderId).then(success => {
      if (success) {
        renderTable();
      }
    });
  }

  function init() {
    MarketData.on('order-created', renderTable);
    MarketData.on('order-update', renderTable);
    MarketData.on('order-filled', renderTable);
  }

  return { init, renderTable, cancel };
})();
