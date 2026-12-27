// ── RECOVERY PANEL ────────────────────────────────────────
// Private: nothing health-related is requested or drawn until the owner signs in.
// The database enforces that too (Row Level Security), so this file holds no secrets.
(function () {
  // Both values are public by design. NEVER put a secret or service_role key here.
  // local-config.js can set window.SLEDDAWG_SUPABASE to point at a test project.
  const CONFIG = window.SLEDDAWG_SUPABASE || {
    url: '',             // https://<project-ref>.supabase.co
    publishableKey: '',  // sb_publishable_...
  };
  const SESSION_KEY = 'sleddawg_health_session';
  const METRICS = [
    { key: 'sleep_hours', label: 'Sleep',              unit: 'h',   decimals: 1, higherIsBetter: true  },
    { key: 'resting_hr',  label: 'Resting heart rate', unit: 'bpm', decimals: 0, higherIsBetter: false },
    { key: 'hrv_ms',      label: 'HRV',                unit: 'ms',  decimals: 0, higherIsBetter: true  },
  ];

  const panelRoot = document.getElementById('recovery-root');
  const loginRoot = document.getElementById('recovery-login');
  if (!CONFIG.url || !CONFIG.publishableKey || !panelRoot || !loginRoot) return;

  // ── SESSION ─────────────────────────────────────────────
  function getSession() {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY)); } catch { return null; }
  }
  function saveSession(s) {
    localStorage.setItem(SESSION_KEY, JSON.stringify({
      access_token: s.access_token,
      refresh_token: s.refresh_token,
      expires_at: Math.floor(Date.now() / 1000) + s.expires_in,
    }));
  }

  function authRequest(path, body, token) {
    const headers = { apikey: CONFIG.publishableKey, 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    return fetch(`${CONFIG.url}/auth/v1/${path}`, { method: 'POST', headers, body: JSON.stringify(body || {}) });
  }

  // Returns a usable access token, or null when a new sign-in is needed.
  async function getAccessToken() {
    const s = getSession();
    if (!s) return null;
    if (s.expires_at > Date.now() / 1000 + 60) return s.access_token;
    const r = await authRequest('token?grant_type=refresh_token', { refresh_token: s.refresh_token });
    if (r.status >= 400 && r.status < 500 && r.status !== 429) { localStorage.removeItem(SESSION_KEY); return null; }
    if (!r.ok) throw new Error(`sign-in service error ${r.status}`);
    const fresh = await r.json();
    saveSession(fresh);
    return fresh.access_token;
  }

  // ── DATES (local time, so "today" matches the phone) ────
  function localISO(daysAgo) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - daysAgo);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  const niceDate = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  async function fetchReadings(token) {
    const q = `select=date,sleep_hours,resting_hr,hrv_ms&date=gte.${localISO(29)}&date=lte.${localISO(0)}&order=date.asc`;
    const r = await fetch(`${CONFIG.url}/rest/v1/daily_health?${q}`, {
      headers: { apikey: CONFIG.publishableKey, Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (r.status === 401) { localStorage.removeItem(SESSION_KEY); return null; }
    if (!r.ok) throw new Error(`database error ${r.status}`);
    return r.json();
  }

  // ── DRAWING ─────────────────────────────────────────────
  const mean = xs => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;

  function chart(m, days, avg30) {
    const W = 320, H = 96, L = 8, R = 8, T = 12, B = 12;
    const known = days.filter(d => d.value !== null).map(d => d.value).concat(avg30);
    let lo = Math.min(...known), hi = Math.max(...known);
    const pad = (hi - lo) * 0.15 || 1;
    lo -= pad; hi += pad;
    const x = i => L + i * (W - L - R) / (days.length - 1);
    const y = v => T + (hi - v) * (H - T - B) / (hi - lo);

    // A missing day breaks the line instead of being drawn through.
    let path = '', pen = false;
    days.forEach((d, i) => {
      if (d.value === null) { pen = false; return; }
      path += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(d.value).toFixed(1)}`;
      pen = true;
    });
    const slot = (W - L - R) / (days.length - 1);
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${m.label}, last 14 days. Values are in the table below.">
      <line x1="0" x2="${W}" y1="${y(avg30)}" y2="${y(avg30)}" stroke="var(--text2)" stroke-width="1.5" stroke-dasharray="6 4"/>
      <path d="${path}" fill="none" stroke="var(--accent3)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${days.map((d, i) => d.value === null ? '' : `<circle cx="${x(i)}" cy="${y(d.value)}" r="4" fill="var(--accent3)" stroke="var(--surface)" stroke-width="2"/>`).join('')}
      ${days.map((d, i) => `<rect data-day="${i}" x="${x(i) - slot / 2}" y="0" width="${slot}" height="${H}" fill="transparent"/>`).join('')}
    </svg>`;
  }

  function card(m, rows) {
    const byDate = new Map(rows.map(r => [r.date, r[m.key]]));
    const fmt = v => v === null ? 'no reading' : `${v.toFixed(m.decimals)} ${m.unit}`;
    const days = Array.from({ length: 14 }, (_, i) => {
      const date = localISO(13 - i);
      return { date, value: byDate.get(date) ?? null };
    });
    const recent = days.map(d => d.value).filter(v => v !== null);
    const month = rows.map(r => r[m.key]).filter(v => v !== null);
    const avg14 = mean(recent), avg30 = mean(month);

    const el = document.createElement('div');
    el.className = 'rec-card';
    if (avg14 === null) {
      el.innerHTML = `<div class="sb-label">${m.label}</div><div class="rec-note">No readings in the last 14 days.</div>`;
      return el;
    }

    const diff = avg14 - avg30;
    let status = 'neutral', text = `Level with 30-day average`;
    if (Math.abs(diff) / avg30 >= 0.02) {
      const better = diff > 0 === m.higherIsBetter;
      const size = Math.abs(diff).toFixed(1);
      status = better ? 'better' : 'worse';
      text = `${diff > 0 ? '▲' : '▼'} ${size} ${m.unit} ${diff > 0 ? 'above' : 'below'} 30-day average · ${status}`;
    }
    const idle = `<span>${niceDate(days[0].date)} – today</span><span>- - 30-day average</span>`;
    el.innerHTML = `
      <div class="sb-label">${m.label} · 14-day average</div>
      <div class="sb-value">${avg14.toFixed(m.decimals)} <small>${m.unit}</small></div>
      <div class="rec-delta ${status}">${text}</div>
      <div class="rec-note">30-day average ${avg30.toFixed(1)} ${m.unit} · ${recent.length} of 14 days recorded</div>
      ${chart(m, days, avg30)}
      <div class="rec-readout">${idle}</div>`;

    const readout = el.querySelector('.rec-readout');
    const svg = el.querySelector('svg');
    svg.addEventListener('pointermove', e => {
      const i = e.target.dataset.day;
      if (i !== undefined) readout.innerHTML = `<span>${niceDate(days[i].date)}</span><span>${fmt(days[i].value)}</span>`;
    });
    svg.addEventListener('pointerleave', () => { readout.innerHTML = idle; });
    return el;
  }

  function table(rows) {
    const byDate = new Map(rows.map(r => [r.date, r]));
    const body = Array.from({ length: 14 }, (_, i) => {
      const date = localISO(i), r = byDate.get(date) || {};
      return `<tr><th scope="row">${niceDate(date)}</th>${METRICS.map(m =>
        `<td>${r[m.key] == null ? '—' : r[m.key].toFixed(m.decimals)}</td>`).join('')}</tr>`;
    }).join('');
    return `<details class="rec-table"><summary>Show the numbers</summary><table>
      <thead><tr><th scope="col">Day</th>${METRICS.map(m => `<th scope="col">${m.label} (${m.unit})</th>`).join('')}</tr></thead>
      <tbody>${body}</tbody></table></details>`;
  }

  function renderPanel(rows, error) {
    panelRoot.innerHTML = `<div class="panel">
      <div class="panel-header">
        <span class="panel-title">Recovery</span>
        <span><span class="panel-badge">Last 14 days vs 30-day average</span>
        <button class="rec-link" id="rec-signout">Sign out</button></span>
      </div>
      <div class="rec-grid"></div></div>`;
    const grid = panelRoot.querySelector('.rec-grid');
    if (error) {
      grid.outerHTML = '<div class="rec-note" role="alert"></div>';
      panelRoot.querySelector('[role=alert]').textContent = `Could not load recovery data: ${error}`;
    } else if (!rows.length) {
      grid.outerHTML = '<div class="rec-note">No readings in the last 30 days.</div>';
    } else {
      METRICS.forEach(m => grid.append(card(m, rows)));
      grid.insertAdjacentHTML('afterend', table(rows));
    }
    document.getElementById('rec-signout').addEventListener('click', signOut);
    loginRoot.innerHTML = '';
  }

  // ── SIGN IN / OUT ───────────────────────────────────────
  function renderSignedOut() {
    panelRoot.innerHTML = '';
    loginRoot.innerHTML = '<button class="rec-link">Owner sign in</button>';
    loginRoot.firstChild.addEventListener('click', renderForm);
  }

  function renderForm() {
    loginRoot.innerHTML = `<form class="rec-form">
      <input type="email" name="email" autocomplete="username" aria-label="Email" placeholder="Email" required>
      <input type="password" name="password" autocomplete="current-password" aria-label="Password" placeholder="Password" required>
      <button type="submit">Sign in</button>
      <span class="rec-note" role="alert"></span></form>`;
    const form = loginRoot.firstChild;
    form.elements.email.focus();
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const msg = form.querySelector('[role=alert]');
      const button = form.querySelector('button');
      button.disabled = true;
      msg.textContent = '';
      try {
        const r = await authRequest('token?grant_type=password', {
          email: form.elements.email.value, password: form.elements.password.value,
        });
        if (r.ok) { saveSession(await r.json()); await load(); return; }
        msg.textContent = r.status === 400 ? 'Wrong email or password.' : `Sign-in failed (${r.status}). Try again later.`;
      } catch { msg.textContent = 'Could not reach the sign-in service.'; }
      button.disabled = false;
    });
  }

  async function signOut() {
    const s = getSession();
    localStorage.removeItem(SESSION_KEY);
    renderSignedOut();
    if (s) { try { await authRequest('logout?scope=local', {}, s.access_token); } catch { /* already signed out here */ } }
  }

  async function load() {
    try {
      const token = await getAccessToken();
      const rows = token && await fetchReadings(token);
      if (!rows) return renderSignedOut();
      renderPanel(rows);
    } catch (e) { renderPanel([], e.message); }
  }

  load();
})();
