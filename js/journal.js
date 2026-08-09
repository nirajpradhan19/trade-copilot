/* ═══════════════════════════════════════════════════
   TRADING JOURNAL
   Daily journal, mistake detection, discipline score,
   data persistence via localStorage
   ═══════════════════════════════════════════════════ */

const Journal = (() => {
  const STORAGE_KEY = 'tradeCoPilot_journal';
  let entries = [];
  let todayEntry = null;

  // ── Load from localStorage ──
  function load() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        entries = JSON.parse(stored);
      }
    } catch (e) {
      console.error('[Journal] Failed to load:', e);
      entries = [];
    }
    initToday();
  }

  // ── Save to localStorage ──
  function save() {
    try {
      // Update today's entry in the entries array
      const todayKey = getTodayKey();
      const idx = entries.findIndex(e => e.date === todayKey);
      if (idx >= 0) {
        entries[idx] = todayEntry;
      } else {
        entries.push(todayEntry);
      }

      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
      MarketData.emit('journal-saved', todayEntry);
    } catch (e) {
      console.error('[Journal] Failed to save:', e);
    }
  }

  // ── Today's Key ──
  function getTodayKey() {
    return new Date().toISOString().split('T')[0];
  }

  // ── Initialize Today's Entry ──
  function initToday() {
    const todayKey = getTodayKey();
    const existing = entries.find(e => e.date === todayKey);

    if (existing) {
      todayEntry = existing;
    } else {
      todayEntry = {
        date: todayKey,
        day: new Date().toLocaleDateString('en-IN', { weekday: 'long' }),
        pnl: 0,
        trades: 0,
        winRate: 0,
        wins: 0,
        losses: 0,
        signalCompliance: 0,
        disciplineScore: 10,
        violations: [],
        mistakes: {
          overtrade: false,
          maxLoss: false,
          noSignal: false,
          averaging: false,
          postTarget: false,
          heroZero: false
        },
        notes: '',
        isExpiryDay: Discipline.getState().isExpiryDay,
        savedAt: null
      };
    }

    renderToday();
  }

  // ── Update Today's Stats ──
  function updateToday() {
    if (!todayEntry) return;

    const disciplineState = Discipline.getState();
    const score = Discipline.calculateScore();

    todayEntry.pnl = disciplineState.dayPnL;
    todayEntry.trades = disciplineState.tradeCount;
    todayEntry.disciplineScore = score.score;
    todayEntry.violations = disciplineState.violations;

    // Update mistakes
    todayEntry.mistakes = {
      overtrade: disciplineState.tradeCount > 200,
      maxLoss: disciplineState.maxLossHit,
      noSignal: disciplineState.violations.some(v => v.type === 'no-signal'),
      averaging: disciplineState.violations.some(v => v.type === 'averaging'),
      postTarget: disciplineState.violations.some(v => v.type === 'post-target-trade'),
      heroZero: disciplineState.heroZeroDetected
    };

    renderToday();
  }

  // ── Render Today's Journal ──
  function renderToday() {
    if (!todayEntry) return;

    // Date
    const elDate = document.getElementById('journal-today-date');
    const elDateBadge = document.getElementById('journal-date');
    if (elDate) elDate.textContent = `${todayEntry.day}, ${todayEntry.date}`;
    if (elDateBadge) elDateBadge.textContent = todayEntry.date;

    // Score
    const elScore = document.getElementById('journal-today-score');
    if (elScore) {
      const score = todayEntry.disciplineScore;
      elScore.textContent = `${score}/10`;
      elScore.className = `journal-entry__score ${score >= 8 ? 'high' : score >= 5 ? 'medium' : 'low'}`;
    }

    // Stats
    const elPnL = document.getElementById('journal-pnl');
    if (elPnL) {
      elPnL.textContent = `₹${todayEntry.pnl}`;
      elPnL.className = `stat-card__value ${todayEntry.pnl >= 0 ? 'positive' : 'negative'}`;
    }

    const elTrades = document.getElementById('journal-trades');
    if (elTrades) elTrades.textContent = todayEntry.trades;

    const elWinRate = document.getElementById('journal-winrate');
    if (elWinRate) elWinRate.textContent = todayEntry.trades > 0 ? `${todayEntry.winRate}%` : '—';

    // Mistake checklist
    renderMistakeChecklist();

    // Notes
    const elNotes = document.getElementById('journal-notes');
    if (elNotes && !elNotes._initialized) {
      elNotes.value = todayEntry.notes || '';
      elNotes._initialized = true;
      elNotes.addEventListener('input', () => {
        todayEntry.notes = elNotes.value;
      });
    }
  }

  // ── Render Mistake Checklist ──
  function renderMistakeChecklist() {
    if (!todayEntry) return;

    const mistakes = todayEntry.mistakes;
    const items = [
      { id: 'mc-overtrade', ok: !mistakes.overtrade },
      { id: 'mc-maxloss', ok: !mistakes.maxLoss },
      { id: 'mc-signal', ok: !mistakes.noSignal },
      { id: 'mc-averaging', ok: !mistakes.averaging },
      { id: 'mc-target', ok: !mistakes.postTarget },
      { id: 'mc-herozero', ok: !mistakes.heroZero }
    ];

    items.forEach(item => {
      const el = document.getElementById(item.id);
      if (el) {
        el.textContent = item.ok ? '✓' : '✗';
        el.className = `discipline-checklist__status ${item.ok ? 'ok' : 'danger'}`;
      }
    });
  }

  // ── Render Past Entries ──
  function renderPastEntries() {
    const container = document.getElementById('journal-past-entries');
    if (!container) return;

    const pastEntries = entries
      .filter(e => e.date !== getTodayKey())
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 20);

    if (pastEntries.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state__icon">📓</div>
          <div class="empty-state__title">No past journal entries</div>
          <p class="text-muted">Save today's journal to start building your history.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = pastEntries.map(entry => {
      const score = entry.disciplineScore || 0;
      const scoreClass = score >= 8 ? 'high' : score >= 5 ? 'medium' : 'low';
      const pnlClass = entry.pnl >= 0 ? 'text-bullish' : 'text-bearish';

      return `
        <div class="journal-entry" style="margin-bottom: 12px;">
          <div class="journal-entry__header">
            <span class="journal-entry__date">${entry.day || ''}, ${entry.date}</span>
            <span class="journal-entry__score ${scoreClass}">${score}/10</span>
          </div>
          <div style="display: flex; gap: 24px; font-size: 12px; margin-bottom: 8px;">
            <span>P&L: <strong class="${pnlClass}">₹${entry.pnl}</strong></span>
            <span>Trades: <strong>${entry.trades}</strong></span>
            ${entry.isExpiryDay ? '<span class="badge badge--warning">Expiry Day</span>' : ''}
          </div>
          ${entry.notes ? `<p style="font-size: 12px; color: var(--text-secondary); margin: 0; white-space: pre-wrap;">${entry.notes}</p>` : ''}
        </div>
      `;
    }).join('');
  }

  // ── Export to JSON ──
  function exportJSON() {
    const blob = new Blob([JSON.stringify(entries, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `trade-journal-${getTodayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ── Full Render ──
  function render() {
    updateToday();
    renderPastEntries();
  }

  // ── Getters ──
  function getTodayEntry() { return todayEntry; }
  function getAllEntries() { return entries; }

  return {
    load, save, render,
    updateToday, initToday,
    getTodayEntry, getAllEntries,
    exportJSON
  };
})();
