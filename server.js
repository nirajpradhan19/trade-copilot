/* ═══════════════════════════════════════════════════
   SERVER.JS — TradeCoPilot Express Backend
   Serves the frontend and proxies Kite Connect API
   Supports both DEMO mode (no API) and LIVE mode
   ═══════════════════════════════════════════════════ */

require('dotenv').config();

const express = require('express');
const path    = require('path');
const axios   = require('axios');

const app  = express();
const PORT = parseInt(process.env.PORT ?? '3000', 10);
const DEMO = process.env.DEMO_MODE === 'true';

// ── Serve static files ──
app.use(express.static(path.join(__dirname)));
app.use(express.json());

// ── Root → index.html ──
app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ── API: Status ──
app.get('/api/status', (_req, res) => {
  res.json({
    status: 'ok',
    mode:   DEMO ? 'demo' : 'live',
    ts:     Date.now()
  });
});

// ── Live mode setup ──
let kiteConnected  = false;
let accessToken    = null;
let kiteApiKey     = process.env.KITE_API_KEY    || '';
let kiteApiSecret  = process.env.KITE_API_SECRET || '';

// ── API: Kite Login URL ──
app.get('/api/kite/login', (_req, res) => {
  if (DEMO) return res.json({ url: null, demo: true });
  const url = `https://kite.zerodha.com/connect/login?v=3&api_key=${kiteApiKey}`;
  res.json({ url });
});

// ── API: Kite Callback (exchange request_token for access_token) ──
app.get('/api/kite/callback', async (req, res) => {
  const { request_token } = req.query;
  if (!request_token) return res.status(400).json({ error: 'Missing request_token' });

  try {
    const crypto = require('crypto');
    const checksum = crypto
      .createHash('sha256')
      .update(kiteApiKey + request_token + kiteApiSecret)
      .digest('hex');

    const response = await axios.post(
      'https://api.kite.trade/session/token',
      new URLSearchParams({ api_key: kiteApiKey, request_token, checksum }),
      { headers: { 'X-Kite-Version': '3', 'Content-Type': 'application/x-www-form-urlencoded' } }
    );

    accessToken = response.data.data.access_token;
    kiteConnected = true;

    // Redirect back to the app
    res.redirect('/?connected=true');
  } catch (err) {
    console.error('[Kite] Auth error:', err?.response?.data || err.message);
    res.status(500).json({ error: 'Authentication failed', detail: err?.response?.data });
  }
});

// ── SSE: Live market stream ──
const sseClients = new Set();

app.get('/api/stream', (req, res) => {
  res.writeHead(200, {
    'Content-Type':  'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection':    'keep-alive',
    'X-Accel-Buffering': 'no'
  });

  res.write('data: {"type":"connected"}\n\n');
  sseClients.add(res);

  req.on('close', () => {
    sseClients.delete(res);
  });

  // If in demo mode, send heartbeat only — frontend generates its own demo data
  if (DEMO) {
    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 20000);
    req.on('close', () => clearInterval(heartbeat));
  }
});

// Helper to broadcast to all SSE clients
function broadcast(data) {
  const payload = `data: ${JSON.stringify(data)}\n\n`;
  sseClients.forEach(client => {
    try { client.write(payload); } catch (_) { sseClients.delete(client); }
  });
}

// ── API: Kite Quotes (proxy) ──
app.get('/api/quotes', async (req, res) => {
  if (DEMO) return res.json({ demo: true });
  if (!kiteConnected || !accessToken) {
    return res.status(401).json({ error: 'Not authenticated with Kite' });
  }

  const { instruments } = req.query;
  try {
    const response = await axios.get(
      `https://api.kite.trade/quote?i=${instruments}`,
      { headers: { 'X-Kite-Version': '3', Authorization: `token ${kiteApiKey}:${accessToken}` } }
    );
    res.json(response.data);
  } catch (err) {
    console.error('[Kite] Quotes error:', err?.response?.data || err.message);
    res.status(500).json({ error: 'Failed to fetch quotes' });
  }
});

// ── API: Kite Historical Candles (proxy) ──
app.get('/api/historical', async (req, res) => {
  if (DEMO) return res.json({ demo: true });
  if (!kiteConnected || !accessToken) {
    return res.status(401).json({ error: 'Not authenticated with Kite' });
  }

  const { instrument_token, interval, from, to } = req.query;
  try {
    const response = await axios.get(
      `https://api.kite.trade/instruments/historical/${instrument_token}/${interval}?from=${from}&to=${to}`,
      { headers: { 'X-Kite-Version': '3', Authorization: `token ${kiteApiKey}:${accessToken}` } }
    );
    res.json(response.data);
  } catch (err) {
    console.error('[Kite] Historical error:', err?.response?.data || err.message);
    res.status(500).json({ error: 'Failed to fetch historical data' });
  }
});

// ── API: Option Chain (proxy) ──
app.get('/api/option-chain', async (req, res) => {
  if (DEMO) return res.json({ demo: true });
  if (!kiteConnected || !accessToken) {
    return res.status(401).json({ error: 'Not authenticated with Kite' });
  }

  const { index } = req.query;
  // Kite option chain is assembled from quotes for a set of strikes
  // This is a simplified stub — full implementation requires instruments list
  res.json({ message: 'Option chain proxy — implement with instruments list', index });
});

// ── API: Place Order (Kite proxy) ──
app.post('/api/orders', async (req, res) => {
  if (DEMO) return res.json({ status: 'success', data: { order_id: 'DEMO-' + Date.now() } });
  if (!kiteConnected || !accessToken) {
    return res.status(401).json({ error: 'Not authenticated with Kite' });
  }

  try {
    const { exchange, tradingsymbol, transaction_type, quantity, order_type, product, price, trigger_price, validity, tag } = req.body;
    const response = await axios.post(
      'https://api.kite.trade/orders/regular',
      new URLSearchParams({
        exchange, tradingsymbol, transaction_type, quantity: String(quantity),
        order_type, product, price: String(price || 0), trigger_price: String(trigger_price || 0),
        validity: validity || 'DAY', tag: tag || 'TradeCoPilot'
      }),
      { headers: { 'X-Kite-Version': '3', Authorization: `token ${kiteApiKey}:${accessToken}`, 'Content-Type': 'application/x-www-form-urlencoded' } }
    );
    res.json(response.data);
  } catch (err) {
    console.error('[Kite] Order placement error:', err?.response?.data || err.message);
    res.status(500).json({ error: 'Order placement failed', detail: err?.response?.data });
  }
});

// ── API: Fetch Orders (Kite proxy) ──
app.get('/api/orders', async (req, res) => {
  if (DEMO) return res.json({ demo: true, orders: [] });
  if (!kiteConnected || !accessToken) {
    return res.status(401).json({ error: 'Not authenticated with Kite' });
  }

  try {
    const response = await axios.get('https://api.kite.trade/orders', {
      headers: { 'X-Kite-Version': '3', Authorization: `token ${kiteApiKey}:${accessToken}` }
    });
    res.json(response.data);
  } catch (err) {
    console.error('[Kite] Fetch orders error:', err?.response?.data || err.message);
    res.status(500).json({ error: 'Failed to fetch orders' });
  }
});

// ── API: Cancel Order (Kite proxy) ──
app.delete('/api/orders/:order_id', async (req, res) => {
  if (DEMO) return res.json({ status: 'success' });
  if (!kiteConnected || !accessToken) {
    return res.status(401).json({ error: 'Not authenticated with Kite' });
  }

  try {
    const { order_id } = req.params;
    const response = await axios.delete(`https://api.kite.trade/orders/regular/${order_id}`, {
      headers: { 'X-Kite-Version': '3', Authorization: `token ${kiteApiKey}:${accessToken}` }
    });
    res.json(response.data);
  } catch (err) {
    console.error('[Kite] Cancel order error:', err?.response?.data || err.message);
    res.status(500).json({ error: 'Failed to cancel order' });
  }
});

// ── API: Fetch Live Positions (Kite proxy) ──
app.get('/api/positions', async (req, res) => {
  if (DEMO) return res.json({ demo: true, net: [], day: [] });
  if (!kiteConnected || !accessToken) {
    return res.status(401).json({ error: 'Not authenticated with Kite' });
  }

  try {
    const response = await axios.get('https://api.kite.trade/portfolio/positions', {
      headers: { 'X-Kite-Version': '3', Authorization: `token ${kiteApiKey}:${accessToken}` }
    });
    res.json(response.data);
  } catch (err) {
    console.error('[Kite] Fetch positions error:', err?.response?.data || err.message);
    res.status(500).json({ error: 'Failed to fetch positions' });
  }
});

// ── Start / Export ──
if (process.env.VERCEL) {
  module.exports = app;
} else {
  app.listen(PORT, () => {
    console.log(`\n╔══════════════════════════════════╗`);
    console.log(`║   TradeCoPilot Server             ║`);
    console.log(`║   http://localhost:${PORT}           ║`);
    console.log(`║   Mode: ${DEMO ? 'DEMO (no Kite API)   ' : 'LIVE (Kite API)      '}║`);
    console.log(`╚══════════════════════════════════╝\n`);
  });
}

module.exports = app;
