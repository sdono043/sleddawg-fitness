// ── SHARED NAV ────────────────────────────────────────────
function renderNav(activePage) {
  const pages = [
    { id: 'dashboard', label: 'Dashboard', href: 'index.html' },
    { id: 'planner',   label: 'Planner',   href: 'planner.html' },
    { id: 'scorecard', label: 'Scorecard', href: 'scorecard.html' },
    { id: 'hiit',      label: 'HIIT',      href: 'hiit.html' },
    { id: 'swim',      label: 'Swim',      href: 'swim.html' },
  ];

  const token = localStorage.getItem('strava_access_token');
  const statusHtml = token
    ? `<div class="connected-badge"><div class="dot"></div><span>Strava connected</span></div>`
    : `<span style="font-family:'DM Mono',monospace;font-size:0.7rem;color:var(--text3)">Not connected</span>`;

  document.getElementById('nav-placeholder').innerHTML = `
    <nav>
      <a href="index.html" class="logo"><img src="logo.png" alt="Sleddawg Fitness" style="height:2.2rem;width:auto;vertical-align:middle;display:block;"></a>
      <div class="nav-links">
        ${pages.map(p => `
          <a href="${p.href}" class="nav-link${activePage === p.id ? ' active' : ''}">${p.label}</a>
        `).join('')}
      </div>
      <div id="nav-status">${statusHtml}</div>
    </nav>`;
}

// ── SHARED UTILS ──────────────────────────────────────────
function metersToMiles(m) { return m * 0.000621371; }
function metersToFeet(m)  { return Math.round(m * 3.28084); }
function secsToPace(secs, meters) {
  if (!meters || meters < 10) return '—';
  let secsPerMile = secs / metersToMiles(meters);
  let mins = Math.floor(secsPerMile / 60);
  let s = Math.round(secsPerMile % 60);
  if (s === 60) { mins++; s = 0; }
  return `${mins}:${s.toString().padStart(2, '0')}`;
}
function formatDuration(secs) {
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}
function getWeekStart(date) {
  const d = new Date(date);
  d.setDate(d.getDate() - d.getDay());
  d.setHours(0,0,0,0);
  return d;
}
function isoDate(d) { return d.toISOString().split('T')[0]; }

// ── STRAVA TOKEN AUTO-REFRESH ─────────────────────────────
// Silently refreshes the access token if it has expired or is about to.
// Requires strava_client_id, strava_client_secret, strava_refresh_token
// to be set in localStorage (via local-config.js or the connect screen).
async function ensureStravaToken() {
  const expiresAt  = parseInt(localStorage.getItem('strava_expires_at') || '0');
  const refreshTok = localStorage.getItem('strava_refresh_token');
  const clientId   = localStorage.getItem('strava_client_id');
  const clientSec  = localStorage.getItem('strava_client_secret');

  if (!refreshTok || !clientId || !clientSec) return; // no refresh creds, skip
  const nowSecs = Math.floor(Date.now() / 1000);
  if (expiresAt > nowSecs + 300) return; // still valid for 5+ min

  try {
    const resp = await fetch('https://www.strava.com/api/v3/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSec,
        refresh_token: refreshTok,
        grant_type: 'refresh_token',
      })
    });
    if (!resp.ok) return;
    const data = await resp.json();
    localStorage.setItem('strava_access_token',  data.access_token);
    localStorage.setItem('strava_refresh_token', data.refresh_token);
    localStorage.setItem('strava_expires_at',    data.expires_at);
  } catch(e) { /* fail silently — stale token will surface as API error */ }
}

// ── STRAVA FETCH ──────────────────────────────────────────
async function fetchActivities(token, perPage = 80) {
  await ensureStravaToken();
  const t = localStorage.getItem('strava_access_token') || token;
  const r = await fetch(
    `https://www.strava.com/api/v3/athlete/activities?per_page=${perPage}&page=1`,
    { headers: { Authorization: `Bearer ${t}` } }
  );
  if (!r.ok) throw new Error('Strava API error ' + r.status);
  return r.json();
}

// ── PLANNED WORKOUTS (localStorage) ──────────────────────
function getPlannedWorkouts() {
  try { return JSON.parse(localStorage.getItem('planned_workouts') || '{}'); }
  catch { return {}; }
}
function savePlannedWorkouts(obj) {
  localStorage.setItem('planned_workouts', JSON.stringify(obj));
}
function getWeeklyGoal() {
  return parseFloat(localStorage.getItem('weekly_goal_miles') || '20');
}
function saveWeeklyGoal(miles) {
  localStorage.setItem('weekly_goal_miles', miles);
}

// ── TRAINING PLAN ─────────────────────────────────────────
// 15-week plan, Week 1 = Dec 27 2026, Race = James River 50, Apr 10 2027
// Single source of truth: planner.html and scorecard.html both read this.
const TRAINING_PLAN_START = new Date('2026-12-27T00:00:00');
const TRAINING_PLAN = [
  {phase:'base', miles:15, key:'Restart: Monday night long run', workouts:{Sun:'Rest',Mon:'LSD 8',Tue:'Easy 3',Wed:'Rest',Thu:'Rest',Fri:'Rest',Sat:'Easy 4', focus:'Settle into the rhythm. Long run Monday night at 8pm, short easy run Tuesday, hilly trails on Saturday.'}},
  {phase:'base', miles:18, key:'Long run 10', workouts:{Sun:'Rest',Mon:'LSD 10',Tue:'Easy 3',Wed:'Rest',Thu:'Rest',Fri:'Rest',Sat:'Easy 5', focus:'All easy, fully conversational. Skip Tuesday if you slept badly after the late finish.'}},
  {phase:'base', miles:22, key:'Long run 12', workouts:{Sun:'Rest',Mon:'LSD 12',Tue:'Easy 4',Wed:'Rest',Thu:'Rest',Fri:'Rest',Sat:'Easy 6', focus:'Start practicing fuel. Aim for 50–70g of carbs an hour on every run over 90 minutes.'}},
  {phase:'base', miles:26, key:'Long run 14', workouts:{Sun:'Rest',Mon:'LSD 14',Tue:'Easy 5',Wed:'Rest',Thu:'Easy 3',Fri:'Rest',Sat:'Easy 4', focus:'Hike the climbs from the start. Race day will need it.'}},
  {phase:'base', miles:20, key:'Easy week', workouts:{Sun:'Rest',Mon:'LSD 10',Tue:'Easy 4',Wed:'Rest',Thu:'Rest',Fri:'Rest',Sat:'Easy 6', focus:'Recovery week. Do not make up missed miles.'}},
  {phase:'build', miles:29, key:'Long run 16', workouts:{Sun:'Rest',Mon:'LSD 16',Tue:'Easy 6',Wed:'Rest',Thu:'Easy 3',Fri:'Rest',Sat:'Easy 4', focus:'Back to your spring 2026 long-run range. Keep it easy and keep eating.'}},
  {phase:'build', miles:33, key:'Long run 18', workouts:{Sun:'Rest',Mon:'LSD 18',Tue:'Easy 6',Wed:'Rest',Thu:'Easy 4',Fri:'Rest',Sat:'Easy 5', focus:'Matches your biggest recorded week of 2026. Protect sleep.'}},
  {phase:'build', miles:35, key:'Long run 20: 7pm start', workouts:{Sun:'Rest',Mon:'LSD 20',Tue:'Easy 6',Wed:'Rest',Thu:'Easy 4',Fri:'Rest',Sat:'Easy 5', focus:'Start by 7pm. Expect about 4 hours, so carry full nutrition and a headlamp.'}},
  {phase:'build', miles:32, key:'Long run 22: 7pm start, before India', workouts:{Sun:'Rest',Mon:'LSD 22',Tue:'Easy 6',Wed:'Rest',Thu:'Easy 4',Fri:'Rest',Sat:'Rest', focus:'Longest run before the India trip. Start by 7pm. You leave Saturday, Feb 27.'}},
  {phase:'build', miles:12, key:'India: easy week', workouts:{Sun:'Rest',Mon:'Rest',Tue:'Easy 4',Wed:'Rest',Thu:'Easy 4',Fri:'Rest',Sat:'Easy 4', focus:'India week. Run 3–5 easy miles when you can and do not make up what you miss.'}},
  {phase:'build', miles:23, key:'Home from India, long run 16 on SATURDAY', workouts:{Sun:'Rest',Mon:'Rest',Tue:'Rest',Wed:'Easy 4',Thu:'Easy 3',Fri:'Rest',Sat:'LSD 16', focus:'Land Monday and rest. Shake off the jet lag, then run 16 in daylight on Saturday.'}},
  {phase:'peak', miles:36, key:'CHECKPOINT: 28 on SATURDAY, in daylight', workouts:{Sun:'Rest',Mon:'Easy 8',Tue:'Rest',Wed:'Rest',Thu:'Rest',Fri:'Rest',Sat:'LSD 28', focus:'Checkpoint and dress rehearsal on Saturday. Use hilly trails, a morning start, race shoes and race food. If it goes badly, run the 50K on April 10.'}},
  {phase:'taper', miles:26, key:'Easy week', workouts:{Sun:'Easy 6',Mon:'Rest',Tue:'Easy 5',Wed:'Rest',Thu:'Easy 5',Fri:'Rest',Sat:'Easy 10', focus:'Recover from the 28. No Monday long run this week.'}},
  {phase:'taper', miles:28, key:'Last long run 16', workouts:{Sun:'Rest',Mon:'LSD 16',Tue:'Easy 4',Wed:'Rest',Thu:'Rest',Fri:'Rest',Sat:'Easy 8', focus:'Last long run. Finalize shoes, food and drop bag.'}},
  {phase:'race', miles:54, key:'JAMES RIVER 50', workouts:{Sun:'Rest',Mon:'Easy 4',Tue:'Rest',Wed:'Rest',Thu:'Rest',Fri:'Rest',Sat:'RACE 50', focus:'Race day April 10, 8am at James River State Park. Five 10-mile loops, 16-hour cutoff, hike every climb.'}},
];

// Rounded because a daylight-saving change makes a week an hour short or long
function planWeekIndex(weekStart) {
  const days = Math.round((weekStart.getTime() - TRAINING_PLAN_START.getTime()) / (24 * 3600 * 1000));
  return Math.floor(days / 7);
}

function getPlanWeekForDate(weekStart) {
  const weekIdx = planWeekIndex(weekStart);
  if (weekIdx < 0 || weekIdx >= TRAINING_PLAN.length) return null;
  return { weekNum: weekIdx + 1, weekIdx, ...TRAINING_PLAN[weekIdx] };
}

// Clear stale planned_workouts whenever the plan changes — runs on every page
const _PLAN_VERSION = '2026-12-27-v2';
if (localStorage.getItem('plan_version') !== _PLAN_VERSION) {
  localStorage.removeItem('planned_workouts');
  localStorage.setItem('plan_version', _PLAN_VERSION);
}
