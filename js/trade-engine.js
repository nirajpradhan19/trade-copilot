/* ═══════════════════════════════════════════════════
   TRADE ENGINE
   Order placement, order book management, demo simulation,
   Kite Connect API integration
   ═══════════════════════════════════════════════════ */

const TradeEngine = (() => {
  'use strict';

  // ── State ──
  let orders = [];
  let orderIdCounter = 1;
  let isDemo = true;

  // ── Constants ──
  const NIFTY_LOT  = 75;
  const SENSEX_LOT = 20;
  const DEFAULT_LOTS = 10;

  // ── Order Statuses ──
  const STATUS = {
    OPEN:      'OPEN',
    COMPLETE:  'COMPLETE',
    REJECTED:  'REJECTED',
    CANCELLED: 'CANCELLED',
    PENDING:   'PENDING'
  };

  // ── Exchange / Product ──
  const EXCHANGE = { NFO: 'NFO', BFO: 'BFO', NSE: 'NSE' };
  const PRODUCT  = { NRML: 'NRML', MIS: 'MIS' };
  const ORDER_TYPE = { MARKET: 'MARKET', LIMIT: 'LIMIT', SL: 'SL', SLM: 'SL-M' };
  const TRANSACTION = { BUY: 'BUY', SELL: 'SELL' };

  // ── Get lot size for an index ──
  function getLotSize(index) {
    if (typeof Settings !== 'undefined') {
      if (index === 'SENSEX') return Settings.getValue('sensexLotSize') || 20;
      return Settings.getValue('niftyLotSize') || 75;
    }
    return index === 'SENSEX' ? SENSEX_LOT : NIFTY_LOT;
  }

  // ── Build a symbol like NIFTY2581524900CE ──
  function buildOptionSymbol(index, strike, optionType) {
    const now = new Date();
    const yr  = String(now.getFullYear()).slice(2);
    const mo  = String(now.getMonth() + 1).padStart(2, '0');
    const dy  = String(now.getDate()).padStart(2, '0');
    return `${index}${yr}${mo}${dy}${strike}${optionType}`;
  }

  // ── Suggest ATM strike from current price ──
  function getATMStrike(index) {
    const quote = MarketData.getQuote(index);
    const price = quote ? quote.ltp : (MarketData.getDayData(index)?.price ?? (index === 'NIFTY' ? 24850 : 81200));
    const step  = index === 'NIFTY' ? 50 : 100;
    return Math.round(price / step) * step;
  }

  // ── Get current LTP for an option (demo: simulated) ──
  function getOptionLTP(index, strike, optionType) {
    const quote = MarketData.getQuote(index);
    const spot  = quote ? quote.ltp : (MarketData.getDayData(index)?.price ?? 24850);
    const moneyness = (spot - strike) / spot;
    const iv = 0.15 + Math.abs(moneyness) * 0.5;
    const daysToExpiry = 3;
    const intrinsic = optionType === 'CE' ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
    const timeValue = spot * iv * Math.sqrt(daysToExpiry / 365) * 0.4;
    return Math.max(0.05, Math.round((intrinsic + timeValue) * 100) / 100);
  }

  // ══════════════════════════════════════════════
  // PLACE ORDER
  // ══════════════════════════════════════════════
  async function placeOrder(orderParams) {
    /*
      orderParams = {
        symbol:      'NIFTY2581524900CE',
        index:       'NIFTY',
        strike:      24900,
        optionType:  'CE',            // CE | PE | null (for index)
        transaction: 'BUY'|'SELL',
        lots:        10,
        orderType:   'MARKET'|'LIMIT',
        product:     'NRML'|'MIS',
        price:       0,               // 0 for MARKET
        stopLoss:    null,            // points
        target:      null             // points
      }
    */
    const lotSize = getLotSize(orderParams.index);
    const qty     = orderParams.lots * lotSize;
    const ltp     = orderParams.price || getOptionLTP(orderParams.index, orderParams.strike, orderParams.optionType);

    const order = {
      id:          `ORD-${String(orderIdCounter++).padStart(4, '0')}`,
      symbol:      orderParams.symbol,
      index:       orderParams.index,
      strike:      orderParams.strike,
      optionType:  orderParams.optionType,
      transaction: orderParams.transaction,
      lots:        orderParams.lots,
      qty,
      lotSize,
      orderType:   orderParams.orderType || ORDER_TYPE.MARKET,
      product:     orderParams.product   || PRODUCT.NRML,
      price:       orderParams.orderType === ORDER_TYPE.LIMIT ? orderParams.price : ltp,
      avgPrice:    null,
      stopLoss:    orderParams.stopLoss || null,
      target:      orderParams.target   || null,
      status:      STATUS.PENDING,
      timestamp:   Date.now(),
      time:        new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      kiteOrderId: null,
      signalScore: SignalEngine.getCurrentSignal()?.score ?? null,
      fills:       []
    };

    orders.unshift(order);
    MarketData.emit('order-created', order);

    if (isDemo) {
      return _simulateFill(order, ltp);
    } else {
      return _placeKiteOrder(order);
    }
  }

  // ── Demo: Simulate order fill ──
  async function _simulateFill(order, ltp) {
    order.status = STATUS.OPEN;
    MarketData.emit('order-update', order);

    // Simulate small latency
    await _sleep(200 + Math.random() * 300);

    // Market orders fill immediately with slippage
    if (order.orderType === ORDER_TYPE.MARKET) {
      const slippage = ltp * 0.001 * (Math.random() > 0.5 ? 1 : -1);
      order.avgPrice = Math.round((ltp + slippage) * 100) / 100;
      order.status   = STATUS.COMPLETE;
      order.fills.push({ qty: order.qty, price: order.avgPrice, time: order.time });

      _onOrderFilled(order);
    } else {
      // Limit orders stay open
      order.avgPrice = null;
      order.status   = STATUS.OPEN;

      // Try to fill limit after 3 seconds if price reaches it
      setTimeout(() => _tryFillLimit(order), 3000);
    }

    MarketData.emit('order-update', order);
    return order;
  }

  function _tryFillLimit(order) {
    if (order.status !== STATUS.OPEN) return;
    const currentLTP = getOptionLTP(order.index, order.strike, order.optionType);
    const canFill = order.transaction === TRANSACTION.BUY
      ? currentLTP <= order.price
      : currentLTP >= order.price;

    if (canFill) {
      order.avgPrice = order.price;
      order.status   = STATUS.COMPLETE;
      order.fills.push({ qty: order.qty, price: order.avgPrice, time: new Date().toLocaleTimeString() });
      _onOrderFilled(order);
      MarketData.emit('order-update', order);
    } else {
      setTimeout(() => _tryFillLimit(order), 5000);
    }
  }

  // ── Live: Place order via Kite API ──
  async function _placeKiteOrder(order) {
    try {
      const resp = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exchange:         'NFO',
          tradingsymbol:    order.symbol,
          transaction_type: order.transaction,
          quantity:         order.qty,
          order_type:       order.orderType,
          product:          order.product,
          price:            order.orderType === ORDER_TYPE.LIMIT ? order.price : 0,
          trigger_price:    0,
          validity:         'DAY',
          tag:              'TradeCoPilot'
        })
      });

      if (!resp.ok) {
        const err = await resp.json();
        order.status = STATUS.REJECTED;
        order.rejectReason = err.error || 'API error';
        MarketData.emit('order-update', order);
        throw new Error(order.rejectReason);
      }

      const data = await resp.json();
      order.kiteOrderId = data.order_id;
      order.status = STATUS.OPEN;
      MarketData.emit('order-update', order);

      // Start polling for status
      _pollOrderStatus(order);
      return order;
    } catch (err) {
      order.status = STATUS.REJECTED;
      order.rejectReason = err.message;
      MarketData.emit('order-update', order);
      throw err;
    }
  }

  async function _pollOrderStatus(order) {
    if (order.status === STATUS.COMPLETE || order.status === STATUS.CANCELLED || order.status === STATUS.REJECTED) return;

    try {
      const resp = await fetch(`/api/orders/${order.kiteOrderId}`);
      if (resp.ok) {
        const data = await resp.json();
        order.status   = data.status;
        order.avgPrice = data.average_price;
        if (order.status === STATUS.COMPLETE) _onOrderFilled(order);
        MarketData.emit('order-update', order);
      }
    } catch (_) {}

    if (order.status === STATUS.OPEN) {
      setTimeout(() => _pollOrderStatus(order), 2000);
    }
  }

  // ── When an order fills → update PnLTracker ──
  function _onOrderFilled(order) {
    PnLTracker.addFilledOrder(order);
    Discipline.recordTrade({
      direction: order.transaction === TRANSACTION.BUY ? 'LONG' : 'SHORT',
      quantity:  order.qty,
      executions: 1,
      symbol:    order.symbol
    });
    MarketData.emit('order-filled', order);

    // Place SL order if configured
    if (order.stopLoss && order.avgPrice) {
      const slPrice = order.transaction === TRANSACTION.BUY
        ? Math.round((order.avgPrice - order.stopLoss) * 100) / 100
        : Math.round((order.avgPrice + order.stopLoss) * 100) / 100;
      const slTxn = order.transaction === TRANSACTION.BUY ? TRANSACTION.SELL : TRANSACTION.BUY;

      placeOrder({
        symbol:      order.symbol,
        index:       order.index,
        strike:      order.strike,
        optionType:  order.optionType,
        transaction: slTxn,
        lots:        order.lots,
        orderType:   ORDER_TYPE.SLM,
        product:     order.product,
        price:       slPrice,
        _isSLOrder:  true,
        _parentId:   order.id
      });
    }
  }

  // ══════════════════════════════════════════════
  // CANCEL ORDER
  // ══════════════════════════════════════════════
  async function cancelOrder(orderId) {
    const order = orders.find(o => o.id === orderId);
    if (!order || order.status !== STATUS.OPEN) return false;

    if (isDemo) {
      order.status = STATUS.CANCELLED;
      MarketData.emit('order-update', order);
      return true;
    }

    try {
      const resp = await fetch(`/api/orders/${order.kiteOrderId}`, { method: 'DELETE' });
      if (resp.ok) {
        order.status = STATUS.CANCELLED;
        MarketData.emit('order-update', order);
        return true;
      }
    } catch (_) {}
    return false;
  }

  // ══════════════════════════════════════════════
  // MODIFY ORDER
  // ══════════════════════════════════════════════
  async function modifyOrder(orderId, newPrice, newQty) {
    const order = orders.find(o => o.id === orderId);
    if (!order || order.status !== STATUS.OPEN) return false;

    if (isDemo) {
      if (newPrice) order.price = newPrice;
      if (newQty)   order.qty   = newQty;
      MarketData.emit('order-update', order);
      return true;
    }

    try {
      const resp = await fetch(`/api/orders/${order.kiteOrderId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ price: newPrice, quantity: newQty })
      });
      if (resp.ok) {
        if (newPrice) order.price = newPrice;
        MarketData.emit('order-update', order);
        return true;
      }
    } catch (_) {}
    return false;
  }

  // ══════════════════════════════════════════════
  // EXIT POSITION
  // ══════════════════════════════════════════════
  async function exitPosition(position) {
    const exitTxn = position.qty > 0 ? TRANSACTION.SELL : TRANSACTION.BUY;
    const lots    = Math.abs(position.qty) / getLotSize(position.index || 'NIFTY');

    return placeOrder({
      symbol:      position.symbol,
      index:       position.index || 'NIFTY',
      strike:      position.strike,
      optionType:  position.optionType,
      transaction: exitTxn,
      lots,
      orderType:   ORDER_TYPE.MARKET,
      product:     position.product || PRODUCT.NRML,
      price:       0,
      _isExitOrder: true
    });
  }

  // ── Square all positions ──
  async function squareAll() {
    const positions = PnLTracker.getPositions().filter(p => p.qty !== 0);
    const results = await Promise.allSettled(positions.map(p => exitPosition(p)));
    return results;
  }

  // ══════════════════════════════════════════════
  // FETCH LIVE ORDERS (Kite)
  // ══════════════════════════════════════════════
  async function fetchLiveOrders() {
    if (isDemo) return orders;
    try {
      const resp = await fetch('/api/orders');
      if (resp.ok) {
        const data = await resp.json();
        // Merge with local orders
        return data.orders || [];
      }
    } catch (_) {}
    return orders;
  }

  // ══════════════════════════════════════════════
  // GETTERS
  // ══════════════════════════════════════════════
  function getOrders() { return orders; }

  function getOpenOrders() {
    return orders.filter(o => o.status === STATUS.OPEN || o.status === STATUS.PENDING);
  }

  function getOrderById(id) {
    return orders.find(o => o.id === id);
  }

  function getTodayStats() {
    const complete = orders.filter(o => o.status === STATUS.COMPLETE && !o._isSLOrder && !o._isExitOrder);
    return {
      totalOrders:    complete.length,
      buyOrders:      complete.filter(o => o.transaction === TRANSACTION.BUY).length,
      sellOrders:     complete.filter(o => o.transaction === TRANSACTION.SELL).length,
      totalTurnover:  complete.reduce((sum, o) => sum + (o.avgPrice || 0) * o.qty, 0)
    };
  }

  // ══════════════════════════════════════════════
  // INIT
  // ══════════════════════════════════════════════
  function init(demoMode = true) {
    isDemo = demoMode;
  }

  // ── Helpers ──
  function _sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

  return {
    init,
    placeOrder, cancelOrder, modifyOrder,
    exitPosition, squareAll,
    fetchLiveOrders,
    getOrders, getOpenOrders, getOrderById, getTodayStats,
    getLotSize, getATMStrike, getOptionLTP, buildOptionSymbol,
    TRANSACTION, ORDER_TYPE, PRODUCT, STATUS,
    NIFTY_LOT, SENSEX_LOT, DEFAULT_LOTS
  };
})();
