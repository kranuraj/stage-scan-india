/* Stage Scan India – single-page app over the JSON the pipeline writes. */
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const cache = {};
// the build number in the address lets browsers keep files for good and still get every update at once
const BUILD = $('meta[name=build]')?.content || '';
const unpack = (p) => p.c[0].map((_, i) => Object.fromEntries(p.k.map((k, j) => [k, p.c[j][i]])));
// signed in with the owner password; only decides what is shown, the server checks the real cookie
const isOwner = () => /(?:^|;\s*)ssi_role=admin(?:;|$)/.test(document.cookie);
// one quick retry, so a single dropped request doesn't break a page or the search box
const get = async (u) => { const r = await fetch(u).catch(() => null); if (r?.ok || r?.status === 404) return r; await new Promise((z) => setTimeout(z, 1200)); return fetch(u); };
const load = (f) => (cache[f] ??= get(`data/${f}${BUILD ? '?v=' + BUILD : ''}`).then(async (r) => {
  if (!r.ok) { await checkSignIn(); throw new Error(f); }
  const j = await r.json(); return f === 'stocks.json' ? unpack(j) : j;
}).catch((e) => { delete cache[f]; throw e; })); // a failed download is tried again next time
// signed out while the page was open (weekly sign-out): reload to show the sign-in page
async function checkSignIn() { const r = await fetch('./', { cache: 'no-store' }).catch(() => null); if (r?.status === 401) { location.reload(); await new Promise(() => {}); } }
// for views: if the reader has moved to another page meanwhile, the late answer is dropped
let nav = 0;
const need = (f) => { const n = nav; const live = (fn) => (x) => (n === nav ? fn(x) : new Promise(() => {})); return load(f).then(live((x) => x), live((e) => { throw e; })); };
// Apple system colours, dark and light; charts follow the phone's appearance setting
const THEMES = {
  dark: { s1: '#5E5CE6', s2: '#30D158', s3: '#FF9F0A', s4: '#FF453A', accent: '#0A84FF', ma40: '#BF5AF2', text: '#FFFFFF', muted: '#8E8E93', line: 'rgba(84,84,88,.55)', grid: 'rgba(84,84,88,.22)', tint: 0.15, bg: { 1: 'rgba(100,160,255,.10)', 2: 'rgba(48,209,88,.10)', 3: 'rgba(255,170,40,.11)', 4: 'rgba(255,69,58,.11)' } },
  light: { s1: '#5856D6', s2: '#34C759', s3: '#FF9500', s4: '#FF3B30', accent: '#007AFF', ma40: '#AF52DE', text: '#000000', muted: '#8E8E93', line: 'rgba(60,60,67,.22)', grid: 'rgba(60,60,67,.08)', tint: 0.16, bg: { 1: '#EAF1FA', 2: '#E6F5E9', 3: '#FDF2E0', 4: '#FCE8E6' } },
};
const isDark = () => document.documentElement.classList.contains('dark');
const C = { ...THEMES[isDark() ? 'dark' : 'light'] };
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
function paintThemeBtn() { const b = document.getElementById('themeb'); if (b) { b.innerHTML = isDark() ? SUN : MOON; b.title = isDark() ? 'Light theme' : 'Dark theme'; } }
document.addEventListener('DOMContentLoaded', () => {
  paintThemeBtn();
  document.getElementById('themeb')?.addEventListener('click', () => {
    const d = !isDark(); document.documentElement.classList.toggle('dark', d);
    localStorage.setItem('ssi.theme', d ? 'dark' : 'light');
    document.getElementById('themecolor').content = d ? '#000000' : '#F2F2F7';
    Object.assign(C, THEMES[d ? 'dark' : 'light']); paintThemeBtn(); route();
  });
});
const STAGE = { 0: 'n/a', 1: 'Basing', 2: 'Advancing', 3: 'Topping', 4: 'Declining' };
let charts = [];
let stockTab = (() => { try { return localStorage.getItem('ssi.stab') || 'det'; } catch { return 'det'; } })();

/* ---------- helpers ---------- */
const fmt = (x, d = 2) => (x == null ? '–' : Number(x).toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d }));
const pct = (x) => (x == null ? '–' : `<span class="${x >= 0 ? 'pos' : 'neg'}">${x >= 0 ? '+' : ''}${fmt(x, 1)}%</span>`);
const num = (x, d = 2) => (x == null ? '–' : `<span class="${x >= 0 ? 'pos' : 'neg'}">${fmt(x, d)}</span>`);
const badge = (st, sub) => `<span class="badge b${st}" title="${STAGE[st]}">${sub ?? st}</span>`;
const scoreCls = (v) => (v == null ? 'b0' : v >= 7 ? 'b2' : v >= 4 ? 'b3' : 'b4');
const scoreChip = (v) => `<span class="badge ${scoreCls(v)}">${v ?? '–'}</span>`;
const delta = (v, p) => `<small class="dl ${v > p ? 'pos' : 'neg'}">${v == null || p == null || v === p ? '' : (v > p ? '+' : '') + (v - p)}</small>`;
// volume vs 10-week average, coloured: 2x+ strong, 1.5x+ raised, under 0.7x quiet
const volChip = (v) => (v == null ? '–' : `<span class="vol ${v >= 2 ? 'vhi' : v >= 1.5 ? 'vmid' : v < 0.7 ? 'vlo' : ''}">${fmt(v, 1)}×</span>`);
// TradingView chart link for a symbol or index
const TV_IDX = { '^NSEI': 'NSE:NIFTY', '^CRSLDX': 'NSE:CNX500', '^NSEBANK': 'NSE:BANKNIFTY', '^CNXIT': 'NSE:CNXIT', '^CNXAUTO': 'NSE:CNXAUTO', '^CNXPHARMA': 'NSE:CNXPHARMA', '^CNXFMCG': 'NSE:CNXFMCG', '^CNXMETAL': 'NSE:CNXMETAL', '^CNXREALTY': 'NSE:CNXREALTY', '^CNXENERGY': 'NSE:CNXENERGY', '^CNXMEDIA': 'NSE:CNXMEDIA', '^CNXPSUBANK': 'NSE:CNXPSUBANK', '^CNXINFRA': 'NSE:CNXINFRA' };
const tvUrl = (x) => `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(TV_IDX[x.s] || (x.ex === 'BSE' ? `BSE:${x.s.replace(/[&-]/g, '_')}` : `NSE:${x.s.replace(/[&-]/g, '_')}`))}`;
const band = (v) => (v == null ? ['–', 'b0'] : v >= 60 ? ['STRONG', 'b2'] : v >= 40 ? ['NEUTRAL', 'b1'] : ['WEAK', 'b4']);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const link = (s) => `#/stock/${encodeURIComponent(s)}`;
const file = (s) => encodeURIComponent(s.replace('^', '_'));

const WL_KEY = 'ssi.watchlists', SEEN_KEY = 'ssi.seen';
const wl = {
  valid: (o) => !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length > 0 && Object.values(o).every((l) => Array.isArray(l) && l.every((x) => typeof x === 'string')),
  all() { try { const o = JSON.parse(localStorage.getItem(WL_KEY)); if (wl.valid(o)) return o; } catch {} return { Main: [] }; },
  save: (o) => localStorage.setItem(WL_KEY, JSON.stringify(o)),
  has: (s) => Object.values(wl.all()).some((l) => l.includes(s)),
  toggle(s, list = 'Main') {
    const o = wl.all(); o[list] ??= [];
    o[list] = o[list].includes(s) ? o[list].filter((x) => x !== s) : [...o[list], s];
    wl.save(o);
  },
};

function clearCharts() { charts.forEach((c) => c.remove()); charts = []; }
function mkChart(el, opts = {}) {
  const c = LightweightCharts.createChart(el, {
    autoSize: true,
    layout: { background: { color: 'transparent' }, textColor: C.muted, fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif', fontSize: 11, attributionLogo: false },
    grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
    rightPriceScale: { borderColor: C.line }, timeScale: { borderColor: C.line },
    crosshair: { mode: 0, vertLine: { style: 2, width: 1, labelVisible: true }, horzLine: { style: 2, width: 1 } },
    handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
    handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true },
    ...opts,
  });
  charts.push(c); return c;
}
const series = (t, v) => t.map((time, i) => ({ time, value: v[i] })).filter((p) => p.value != null);

/* sortable table: cols = [{k,label,fmt,cls}] */
// columns hidden on phones to keep tables readable; all show on wider screens
const HIDE_M = new Set(['n', 'ind', 'subi', 'sector', 'wk', 'rt', 'chg4', 'chg52', 'vr', 'off_hi', 'to', 'pct_above', 'pct_s4', 'top']);
const isPhone = () => matchMedia('(max-width: 760px)').matches;
const pref = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v === '1'; } catch { return d; } };
const setPref = (k, v) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch {} };
let mono = pref('ssi.mono', false);
const candleStyle = () => (mono
  ? { upColor: 'rgba(0,0,0,0)', downColor: C.text, borderVisible: true, borderUpColor: C.text, borderDownColor: C.text, wickUpColor: C.text, wickDownColor: C.text }
  : { upColor: C.s2, downColor: C.s4, borderVisible: false, wickUpColor: C.s2, wickDownColor: C.s4 });
const volColor = (up) => (mono ? rgba(C.muted, up ? 0.45 : 0.75) : rgba(up ? C.s2 : C.s4, 0.4));
const TEXT_COLS = new Set(['s', 'n', 'ind', 'subi', 'sector']);
function table(rows, cols, { sort = cols[1]?.k, desc = true, limit = 500 } = {}) {
  const id = 't' + Math.random().toString(36).slice(2, 8);
  const sortable = cols.filter((c, i) => c.label && cols.findIndex((d) => d.k === c.k) === i);
  const render = () => {
    const sel = $('#' + id + 's'); if (sel) { sel.value = sort; $('#' + id + 'd').textContent = desc ? '↓' : '↑'; }
    const sorted = [...rows].sort((a, b) => {
      const x = a[sort], y = b[sort];
      if (x == null) return 1; if (y == null) return -1;
      return (x > y ? 1 : x < y ? -1 : 0) * (desc ? -1 : 1);
    }).slice(0, limit);
    $('#' + id).innerHTML = `<table><thead><tr>${cols.map((c, ci) => `<th data-k="${c.k}" class="${(c.cls || '') + (ci && HIDE_M.has(c.k) ? ' hm' : '')}">${c.label}${c.k === sort ? (desc ? ' ↓' : ' ↑') : ''}</th>`).join('')}</tr></thead>
      <tbody>${sorted.map((r) => `<tr data-s="${esc(r.s ?? r.ind)}">${cols.map((c, ci) => `<td class="${(c.cls || 'num') + (ci && HIDE_M.has(c.k) ? ' hm' : '')}">${c.fmt ? c.fmt(r[c.k], r) : esc(r[c.k] ?? '–')}</td>`).join('')}</tr>`).join('')}</tbody></table>
      ${rows.length > limit ? `<p class="muted pad">Showing ${limit} of ${rows.length}.</p>` : ''}${rows.length ? '' : '<p class="muted pad">Nothing matches.</p>'}`;
  };
  setTimeout(() => {
    const el = $('#' + id); if (!el) return;
    el.addEventListener('click', (e) => {
      const th = e.target.closest('th');
      if (th) { const k = th.dataset.k; desc = k === sort ? !desc : !TEXT_COLS.has(k); sort = k; render(); return; }
      const tr = e.target.closest('tr[data-s]');
      const kind = tr && tr.closest('[data-kind]')?.dataset.kind;
      if (tr) location.hash = kind ? `#/${kind === 'sub' ? 'subind' : 'sector'}/${encodeURIComponent(tr.dataset.s)}` : link(tr.dataset.s);
    });
    const sel = $('#' + id + 's');
    if (sel) {
      sel.onchange = () => { sort = sel.value; desc = !TEXT_COLS.has(sort); render(); };
      $('#' + id + 'd').onclick = () => { desc = !desc; render(); };
    }
    render();
  });
  const bar = rows.length > 1 ? `<div class="tsort"><label for="${id}s">Sort by</label><select id="${id}s">${sortable.map((c) => `<option value="${c.k}">${c.label}</option>`).join('')}</select>
    <button class="btn" id="${id}d" aria-label="Reverse sort order">↓</button></div>` : '';
  return `${bar}<div class="tbl" id="${id}"></div>`;
}

const STOCK_COLS = [
  { k: 's', label: 'Symbol', cls: 'l', fmt: (v, r) => `<b>${esc(v)}</b>${r.ex === 'BSE' ? ' <span class="ex">BSE</span>' : ''}${wl.has(v) ? ' ★' : ''}` },
  { k: 'n', label: 'Name', cls: 'l muted', fmt: (v) => esc((v || '').slice(0, 28)) },
  { k: 'ind', label: 'Sector', cls: 'l muted', fmt: (v) => esc(v || '') },
  { k: 'subi', label: 'Sub-industry', cls: 'l muted', fmt: (v) => esc((v || '').slice(0, 30)) },
  { k: 'st', label: 'Stage', cls: 'c', fmt: (v, r) => badge(v, r.sub) },
  { k: 'wk', label: 'Wks', fmt: (v) => v },
  { k: 'sc', label: 'Score', cls: 'c sc', fmt: (v, r) => '<span class="scw">' + scoreChip(v) + delta(v, r.sc_prev) + '</span>' },
  { k: 'rt', label: 'Rating', fmt: (v) => fmt(v, 0) },
  { k: 'c', label: 'Close', fmt: (v) => fmt(v) },
  { k: 'chg', label: '1W', fmt: pct },
  { k: 'chg4', label: '4W', fmt: pct },
  { k: 'chg52', label: '52W', fmt: pct },
  { k: 'dma', label: 'vs 30W MA', fmt: pct },
  { k: 'mrs', label: 'Mansfield RS', fmt: (v) => num(v, 1) },
  { k: 'vr', label: 'Vol ×', fmt: volChip },
  { k: 'off_hi', label: 'Off 52W hi', fmt: pct },
  { k: 'to', label: '₹ Cr/wk', fmt: (v) => fmt(v, 1) },
];

/* ---------- views ---------- */
async function viewMarket() {
  const [b, idx] = await Promise.all([need('breadth.json'), need('indices.json')]);
  const m = b.market, L = b.t.length - 1;
  const s = (k) => b[k][L] ?? 0;
  app.innerHTML = `
  <div class="row titlerow"><div><h1>Market overview</h1><p class="sub">Stage of the Indian market from breadth across every NSE stock.</p></div><div class="spacer"></div><div class="reps"><a class="btn rep" href="#/help">How it works</a><a class="btn rep" href="#/report">Weekly report →</a></div></div>
  <div class="grid g4">
    <div class="card kpi"><div class="l">Market stage</div><div class="verdict" style="margin-top:8px">${esc(m.verdict)}</div><div class="d muted">Nifty 500: ${badge(m.bench_stage)} ${STAGE[m.bench_stage]}</div></div>
    <div class="card kpi"><div class="l">Above 30-week MA</div><div class="v">${fmt(m.pct_above, 1)}%</div><div class="d">${num(m.pct_above_4w_change, 1)} pts in 4 weeks</div></div>
    <div class="card kpi"><div class="l">Stage 2 / Stage 4</div><div class="v"><span class="pos">${fmt(m.pct_s2, 0)}%</span> / <span class="neg">${fmt(m.pct_s4, 0)}%</span></div><div class="d muted">share of stocks</div></div>
    <div class="card kpi"><div class="l">52W highs − lows</div><div class="v">${num(b.nh[L] - b.nl[L], 0)}</div><div class="d muted">${b.nh[L]} highs · ${b.nl[L]} lows this week</div></div>
  </div>
  <div class="card" style="margin-top:16px"><h2>Stocks by stage, now</h2>
    <div class="stagebar">${[1, 2, 3, 4].map((k) => `<div class="b${k}" style="width:${s('s' + k)}%">${s('s' + k) > 6 ? `S${k} ${fmt(s('s' + k), 0)}%` : ''}</div>`).join('')}</div>
  </div>
  <div class="grid g2" style="margin-top:16px">
    <div class="card"><h2>% of stocks above their 30-week MA</h2><div class="chart" id="c1"></div></div>
    <div class="card"><h2>Stage distribution over time</h2><div class="chart" id="c2"></div>
      <div class="legend">${[1, 2, 3, 4].map((k) => `<span><i style="background:${C['s' + k]}"></i>Stage ${k}</span>`).join('')}</div></div>
    <div class="card"><h2>New 52-week highs vs lows (weekly)</h2><div class="chart" id="c3"></div></div>
    <div class="card"><h2>Advance/decline line (daily, cumulative)</h2><div class="chart" id="c4"></div></div>
  </div>
  <div class="card" style="margin-top:16px"><h2>Indices</h2>${table(idx, STOCK_COLS.filter((c) => !['ind', 'to', 'vr'].includes(c.k)), { sort: 'mrs' })}</div>`;

  const c1 = mkChart($('#c1'));
  c1.addAreaSeries({ lineColor: C.accent, topColor: rgba(C.accent, 0.3), bottomColor: rgba(C.accent, 0), lineWidth: 2 }).setData(series(b.t, b.pct_above));
  const ref = c1.addLineSeries({ color: C.muted, lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false });
  ref.setData(b.t.map((time) => ({ time, value: 50 })));
  c1.timeScale().fitContent();

  const c2 = mkChart($('#c2'));
  // stacked: draw cumulative areas, top layer first
  const cum = b.t.map((_, i) => [b.s1[i] || 0, b.s2[i] || 0, b.s3[i] || 0, b.s4[i] || 0]);
  [4, 3, 2, 1].forEach((k) => {
    const v = cum.map((r) => r.slice(0, k).reduce((a, x) => a + x, 0));
    c2.addAreaSeries({ lineColor: C['s' + k], topColor: C['s' + k], bottomColor: C['s' + k], lineWidth: 1, priceLineVisible: false, lastValueVisible: false }).setData(series(b.t, v));
  });
  c2.timeScale().fitContent();

  const c3 = mkChart($('#c3'));
  c3.addHistogramSeries({ priceLineVisible: false }).setData(b.t.map((time, i) => ({ time, value: b.nh[i], color: C.s2 })));
  c3.addHistogramSeries({ priceLineVisible: false }).setData(b.t.map((time, i) => ({ time, value: -b.nl[i], color: C.s4 })));
  c3.timeScale().fitContent();

  const c4 = mkChart($('#c4'));
  c4.addLineSeries({ color: C.accent, lineWidth: 2 }).setData(series(b.ad_t, b.ad_line));
  c4.timeScale().fitContent();
}

async function viewSectors(mode) {
  const sub = mode === 'sub';
  const groups = await need(sub ? 'subindustries.json' : 'industries.json');
  app.innerHTML = `<h1>${sub ? 'Sub-industries' : 'Sectors'}</h1><p class="sub">Equal-weight index of each ${sub ? 'sub-industry (3 or more stocks)' : 'NSE sector'}, staged and ranked by relative strength against the Nifty 500.</p>
  <div class="tabs"><button class="${sub ? '' : 'on'}" data-v="">Sectors</button><button class="${sub ? 'on' : ''}" data-v="sub">Sub-industries <span class="muted">${sub ? groups.length : ''}</span></button></div>
  <div class="card" data-kind="${sub ? 'sub' : 'ind'}">${table(groups, [
    { k: 'ind', label: sub ? 'Sub-industry' : 'Sector', cls: 'l', fmt: (v) => `<b>${esc(v)}</b>` },
    ...(sub ? [{ k: 'sector', label: 'Sector', cls: 'l muted', fmt: (v) => esc(v || '') }] : []),
    { k: 'n', label: 'Stocks', fmt: (v) => v },
    { k: 'st', label: 'Stage', cls: 'c', fmt: (v) => badge(v) },
    { k: 'wk', label: 'Wks', fmt: (v) => v },
    { k: 'mrs', label: 'Mansfield RS', fmt: (v) => num(v, 1) },
    { k: 'chg4', label: '4W', fmt: pct },
    { k: 'pct_above', label: '% > 30W MA', fmt: (v) => fmt(v, 0) + '%' },
    { k: 'pct_s2', label: '% Stage 2', fmt: (v) => `<span class="pos">${fmt(v, 0)}%</span>` },
    { k: 'pct_s4', label: '% Stage 4', fmt: (v) => `<span class="neg">${fmt(v, 0)}%</span>` },
    { k: 'top', label: 'Strongest', cls: 'l chips', fmt: (v) => v.slice(0, 4).map((s) => `<a href="${link(s)}">${esc(s)}</a>`).join('') },
  ], { sort: 'mrs' })}</div>`;
  app.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => (location.hash = b.dataset.v ? '#/sectors/sub' : '#/sectors')));
}

async function viewSector(name, sub = false) {
  const [inds, stocks] = await Promise.all([need(sub ? 'subindustries.json' : 'industries.json'), need('stocks.json')]);
  const ind = inds.find((x) => x.ind === name);
  if (!ind) { app.innerHTML = '<p class="pad">Not found.</p>'; return; }
  const ch = await need(`groups/${ind.f}.json`);
  const rows = stocks.filter((x) => (sub ? x.subi : x.ind) === name);
  app.innerHTML = `<a href="${sub ? '#/sectors/sub' : '#/sectors'}" class="muted">← ${sub ? 'Sub-industries' : 'Sectors'}</a><h1>${esc(name)} ${badge(ind.st)}</h1>
  <p class="sub">${ind.n} stocks · Stage ${ind.st} (${STAGE[ind.st]}) for ${ind.wk} weeks · Mansfield RS ${fmt(ind.mrs, 1)}</p>
  <div class="card"><div class="chart" id="sc"></div><div class="chart short" id="sr"></div></div>
  <div class="card" style="margin-top:16px">${table(rows, STOCK_COLS.filter((c) => c.k !== 'ind'), { sort: 'mrs' })}</div>`;
  const a = mkChart($('#sc'));
  a.addLineSeries({ color: C.text, lineWidth: 2 }).setData(series(ch.t, ch.c));
  a.addLineSeries({ color: C.accent, lineWidth: 2 }).setData(series(ch.t, ch.ma));
  a.timeScale().fitContent();
  rsPane($('#sr'), ch.t, ch.mrs, a);
}

let resultView = localStorage.getItem('ssi.view') || 'table';
function results(rows, opts) {
  const id = 'r' + Math.random().toString(36).slice(2, 8);
  setTimeout(() => {
    const el = $('#' + id); if (!el) return;
    el.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => { resultView = b.dataset.v; localStorage.setItem('ssi.view', resultView); route(); }));
    const mb = el.querySelector('[data-mono]'); if (mb) mb.onclick = () => { mono = !mono; setPref('ssi.mono', mono); route(); };
    const csvBtn = el.querySelector('[data-csv]');
    if (csvBtn) csvBtn.onclick = () => {
      const keys = ['s', 'n', 'ind', 'sub', 'wk', 'sc', 'rt', 'c', 'chg', 'chg4', 'chg52', 'dma', 'mrs', 'vr', 'off_hi', 'to'];
      const csv = [keys.join(','), ...rows.map((r) => keys.map((k) => `"${String(r[k] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'stage-scan.csv'; a.click();
    };
    if (resultView === 'charts') gridCharts(el, rows.slice(0, 60));
  });
  return `<div id="${id}"><div class="row rbar" style="margin-bottom:10px"><span class="muted">${rows.length} stocks</span><div class="spacer"></div>
    <button class="btn ${resultView === 'table' ? 'on' : ''}" data-v="table">▤ Table</button><button class="btn ${resultView === 'charts' ? 'on' : ''}" data-v="charts">▦ Charts</button>
    ${resultView === 'charts' ? `<button class="btn ${mono ? 'on' : ''}" data-mono>B/W</button>` : ''}${isOwner() ? '<button class="btn" data-csv aria-label="Download CSV">⤓<span> CSV</span></button>' : ''}</div>
    ${resultView === 'table' ? table(rows, STOCK_COLS, opts) : `<div class="cgrid">${rows.slice(0, 60).map((r) => `<a class="card mini" href="${link(r.s)}" data-s="${esc(r.s)}">
      <div class="row"><b>${esc(r.s)}</b><span class="muted" style="font-size:12px">${esc((r.n || '').slice(0, 26))}</span><div class="spacer"></div>${badge(r.st, r.sub)}</div>
      <div class="muted" style="font-size:12px">₹${fmt(r.c)} ${pct(r.chg)} · Score ${scoreChip(r.sc)} · RS ${num(r.mrs, 1)}</div><div class="mchart"></div></a>`).join('')}</div>
      ${rows.length > 60 ? '<p class="muted">Showing the first 60 charts.</p>' : ''}`}</div>`;
}
async function gridCharts(el, rows) {
  const io = new IntersectionObserver((ents) => ents.forEach(async (e) => {
    if (!e.isIntersecting) return; io.unobserve(e.target);
    const s = e.target.dataset.s, d = await need(`stocks/${file(s)}.json`).catch(() => null); if (!d) return;
    const n = 60, t = d.t.slice(-n);
    const c = mkChart(e.target.querySelector('.mchart'), { handleScroll: false, handleScale: false, timeScale: { borderColor: C.line }, rightPriceScale: { borderColor: C.line } });
    c.addCandlestickSeries({ ...candleStyle(), priceLineVisible: false })
      .setData(t.map((time, i) => { const j = d.t.length - n + i; return { time, open: d.o[j], high: d.h[j], low: d.l[j], close: d.c[j] }; }));
    c.addLineSeries({ color: C.accent, lineWidth: 2, priceLineVisible: false, lastValueVisible: false }).setData(series(t, d.ma.slice(-n)));
    c.addLineSeries({ color: C.muted, lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false }).setData(series(t, d.ma10.slice(-n)));
    const v = c.addHistogramSeries({ priceScaleId: 'v', priceLineVisible: false, lastValueVisible: false });
    c.priceScale('v').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    v.setData(t.map((time, i) => { const j = d.t.length - n + i; return { time, value: d.v[j], color: volColor(d.c[j] >= d.o[j]) }; }));
    c.timeScale().fitContent();
  }), { rootMargin: '200px' });
  el.querySelectorAll('.mini').forEach((m) => io.observe(m));
}

const SCANS = {
  breakouts: ['Stage 2 breakouts', 'Moved from Stage 1 to Stage 2 in the last two weeks, ranked by breakout volume.'],
  early2: ['Early Stage 2', 'In Stage 2 for 8 weeks or less with positive relative strength.'],
  continuation: ['Stage 2 continuation', 'Established Stage 2 stocks pulled back to within 8% of a rising 30-week MA.'],
  near_breakout: ['Near breakout', 'Stage 1 bases trading within 5% of their 26-week resistance.'],
  rs_leaders: ['RS leaders', 'Top 100 by Mansfield relative strength.'],
  rs_turning: ['RS turning positive', 'Mansfield RS crossed above zero this week.'],
  volume_spikes: ['Volume spikes', 'Up weeks on 2.5× or more of 10-week average volume.'],
  topping: ['New Stage 3', 'Entered Stage 3 (topping) within the last four weeks.'],
  breakdowns: ['Stage 4 breakdowns', 'Moved into Stage 4 in the last two weeks, ranked by volume.'],
  rs_laggards: ['RS laggards', 'Bottom 100 by Mansfield relative strength.'],
  new_listings: ['New listings', 'Listed in the last 8 months, newest first. Too new for a 30-week MA, so no stage yet; they join the scans once they have 35 weeks of prices.'],
};
async function viewScans(which = 'breakouts') {
  const [sc, stocks] = await Promise.all([need('scans.json'), need('stocks.json')]);
  const by = Object.fromEntries(stocks.map((x) => [x.s, x]));
  let minSc = 0; try { minSc = Number(localStorage.getItem('ssi.minsc')) || 0; } catch {}
  const all = (sc[which] || []).map((s) => by[s]).filter(Boolean);
  const rows = minSc ? all.filter((x) => (x.sc ?? -1) >= minSc) : all;
  app.innerHTML = `<h1>Scans</h1><p class="sub">Liquid NSE and BSE stocks only: price ≥ ₹5 and ≥ ₹1 crore average weekly turnover.</p>
  <div class="tabs">${Object.entries(SCANS).map(([k, [n]]) => `<button class="${k === which ? 'on' : ''}" data-k="${k}">${n}<span class="cnt">${sc[k]?.length ?? 0}</span></button>`).join('')}</div>
  <div class="card"><div class="row scanhd"><div><h2>${SCANS[which][0]}</h2><p class="muted" style="margin:-6px 0 0">${SCANS[which][1]}</p></div><div class="spacer"></div>
  <div class="row minsc"><span class="mslbl">Trend Score</span><div class="seg">${[0, 5, 6, 7, 8, 9, 10].map((v) => `<button class="${v === minSc ? 'on' : ''}" data-ms="${v}">${v ? v + (v < 10 ? '+' : '') : 'Any'}</button>`).join('')}</div>
  ${minSc ? `<span class="muted">${rows.length} of ${all.length}</span>` : ''}</div></div>${results(rows, { sort: which.includes('break') || which === 'volume_spikes' ? 'vr' : 'mrs', desc: which !== 'rs_laggards' })}</div>`;
  app.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => (location.hash = `#/scans/${b.dataset.k}`)));
  app.querySelectorAll('[data-ms]').forEach((b) => (b.onclick = () => { try { localStorage.setItem('ssi.minsc', b.dataset.ms); } catch {} route(); }));
}

async function viewScreener() {
  const stocks = await need('stocks.json');
  const inds = [...new Set(stocks.map((x) => x.ind))].sort();
  const subs = [...new Set(stocks.map((x) => x.subi).filter(Boolean))].sort();
  const saved = JSON.parse(localStorage.getItem('ssi.screener') || '{}');
  app.innerHTML = `<h1>Screener</h1><p class="sub">Filter every NSE and BSE stock by stage, relative strength, trend and liquidity.</p>
  <div class="card"><details class="fbox"${innerWidth > 760 ? ' open' : ''}><summary>Filters <span id="fcount"></span></summary><form class="filters" id="f">
    <label>Stage<select name="st"><option value="">Any</option>${[1, 2, 3, 4].map((k) => `<option value="${k}">${k} – ${STAGE[k]}</option>`).join('')}</select></label>
    <label>Max weeks in stage<input name="wk" type="number" min="1"></label>
    <label>Exchange<select name="ex"><option value="">NSE + BSE</option><option value="NSE">NSE</option><option value="BSE">BSE only</option></select></label>
    <label>Sector<select name="ind"><option value="">Any</option>${inds.map((i) => `<option>${esc(i)}</option>`).join('')}</select></label>
    <label>Sub-industry<select name="subi"><option value="">Any</option>${subs.map((i) => `<option>${esc(i)}</option>`).join('')}</select></label>
    <label>Min Trend Score<input name="sc" type="number" min="0" max="10"></label>
    <label>Min Rating (1-99)<input name="rt" type="number" min="1" max="99"></label>
    <label>Min Mansfield RS<input name="mrs" type="number" step="any"></label>
    <label>Max % from 30W MA<input name="dma" type="number" step="any"></label>
    <label>Max % below 52W high<input name="off" type="number" step="any"></label>
    <label>Min volume ×<input name="vr" type="number" step="any"></label>
    <label>Min ₹ Cr/week<input name="to" type="number" step="any"></label>
    <label>Min price ₹<input name="c" type="number" step="any"></label>
  </form></details><div id="res"></div></div>`;
  const f = $('#f');
  Object.entries(saved).forEach(([k, v]) => f.elements[k] && (f.elements[k].value = v));
  const run = () => {
    const v = Object.fromEntries(new FormData(f));
    localStorage.setItem('ssi.screener', JSON.stringify(v));
    const act = Object.values(v).filter((x) => x !== '').length; $('#fcount').textContent = act ? act + ' on' : '';
    const n = (k) => (v[k] === '' ? null : Number(v[k]));
    const rows = stocks.filter((x) =>
      (!v.st || x.st == v.st) && (n('wk') == null || x.wk <= n('wk')) && (!v.ex || (x.ex || 'NSE') === v.ex) && (!v.ind || x.ind === v.ind) && (!v.subi || x.subi === v.subi) && (n('sc') == null || (x.sc ?? -1) >= n('sc')) && (n('rt') == null || (x.rt ?? 0) >= n('rt')) &&
      (n('mrs') == null || (x.mrs ?? -1e9) >= n('mrs')) && (n('dma') == null || (x.dma ?? 1e9) <= n('dma')) &&
      (n('off') == null || (x.off_hi ?? -1e9) >= -n('off')) && (n('vr') == null || (x.vr ?? 0) >= n('vr')) &&
      (n('to') == null || (x.to ?? 0) >= n('to')) && (n('c') == null || (x.c ?? 0) >= n('c')));
    clearCharts();
    $('#res').innerHTML = results(rows, { sort: 'sc' });
  };
  let tm; f.oninput = () => { clearTimeout(tm); tm = setTimeout(run, 250); }; run();
}

function rsPane(el, t, mrs, main) {
  const c = mkChart(el, { timeScale: { visible: true, borderColor: C.line } });
  (c._main = c.addBaselineSeries({ baseValue: { type: 'price', price: 0 }, topLineColor: C.s2, bottomLineColor: C.s4, topFillColor1: rgba(C.s2, 0.25), topFillColor2: rgba(C.s2, 0), bottomFillColor1: rgba(C.s4, 0), bottomFillColor2: rgba(C.s4, 0.25), lineWidth: 2 })).setData(series(t, mrs));
  c.timeScale().fitContent();
  // keep the two panes scrolled together
  let lock = false;
  const sync = (a, b) => a.timeScale().subscribeVisibleLogicalRangeChange((r) => { if (lock || !r) return; lock = true; b.timeScale().setVisibleLogicalRange(r); lock = false; });
  sync(main, c); sync(c, main);
  return c;
}

let chartMode = 'W';
let showBg = (() => { try { return localStorage.getItem('ssi.bg') !== '0'; } catch { return true; } })();
let showMa40 = (() => { try { return localStorage.getItem('ssi.ma40') === '1'; } catch { return false; } })();
async function viewStock(sym) {
  const isIdx = sym.startsWith('^');
  const [list, ch] = await Promise.all([need(isIdx ? 'indices.json' : 'stocks.json'), need(`stocks/${file(sym)}.json`).catch(() => null)]);
  const x = list.find((r) => r.s === sym);
  if (!x || !ch) { app.innerHTML = `<p class="pad">No data for ${esc(sym)}.</p>`; return; }
  const runs = [];
  ch.st.forEach((s, i) => { if (!runs.length || runs[runs.length - 1].s !== s) runs.push({ s, from: ch.t[i], n: 0 }); runs[runs.length - 1].n++; });
  const sc = x.sc, d = sc != null && x.sc_prev != null ? sc - x.sc_prev : 0;
  const range = sc == null ? '' : sc >= 7 ? 'Strong' : sc >= 4 ? 'Neutral' : 'Weak';
  const [rb, rcl] = band(x.rt), [sb, scl] = band(x.sec);
  const hist = ch.t.map((t, i) => ({ t, mrs: ch.mrs[i], sc: ch.sc[i], sub: ch.sub[i], st: ch.st[i] })).slice(-12).reverse();
  app.innerHTML = `
  <div class="row"><h1 class="sth"><span>${esc(sym.replace("^", ""))}</span><span class="ex big">${isIdx ? 'INDEX' : esc(x.ex || 'NSE')}</span> <span class="stn">${esc(x.n)}</span></h1><div class="spacer"></div>
    <a class="btn tv" href="${tvUrl(x)}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:5px"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>Open in TradingView</a>${isIdx ? '' : `<button class="btn star ${wl.has(sym) ? 'on' : ''}" id="wlb" aria-label="${wl.has(sym) ? 'Remove from watchlist' : 'Add to watchlist'}">${wl.has(sym) ? '★' : '☆'}<span> ${wl.has(sym) ? 'In watchlist' : 'Add to watchlist'}</span></button>`}</div>
  <div class="grid split">
    <div>
      <div class="card"><div class="row"><h2 style="margin:0">Trend Score</h2><div class="spacer"></div>${d ? `<span class="badge ${d > 0 ? 'b2' : 'b4'}">${d > 0 ? 'RISING +' + d : 'FALLING ' + d}</span>` : '<span class="badge b0">UNCHANGED</span>'}</div>
        <div class="scale">${[...Array(11).keys()].map((i) => `<span class="${i === sc ? 'on ' + scoreCls(i) : ''}">${i}</span>`).join('')}</div>
        <div class="grad"></div>
        <div class="tri">
          <div class="${rcl}x"><div class="muted">Rating</div><b>${x.rt ?? "–"}</b><span class="badge ${rcl}">${rb}</span></div>
          <div class="${scl}x"><div class="muted">Sector</div><b>${x.sec != null ? x.sec + '%' : '–'}</b><span class="badge ${scl}">${sb}</span></div>
          <div class="${band(x.sbp)[1]}x"><div class="muted">Sub-industry</div><b>${x.sbp != null ? x.sbp + '%' : '–'}</b><span class="badge ${band(x.sbp)[1]}">${band(x.sbp)[0]}</span></div>
        </div>
        <p style="margin:12px 0 0">${esc(sym.replace('^', ''))} has a Trend Score of <b>${sc ?? '–'} out of 10</b>${range ? `, in the ${range} range` : ''}${d ? `, ${d > 0 ? 'up' : 'down'} ${Math.abs(d)} from last week` : ', unchanged from last week'}. ${x.nw ? `Listed ${x.listed}, ${x.nw} week${x.nw === 1 ? '' : 's'} ago; a stage needs 35 weeks of prices.` : `It has been in Stage ${x.st} (${STAGE[x.st]}) for ${x.wk} week${x.wk === 1 ? '' : 's'}.`}</p>
      </div>
      <div class="card stabs" style="margin-top:12px">
        <div class="seg sseg" role="tablist">${[['det', 'Details'], ['wk', 'Weekly'], ['hist', 'Stage history']].map(([k, n]) => `<button type="button" role="tab" data-st="${k}" class="${stockTab === k ? 'on' : ''}">${n}</button>`).join('')}</div>
        <div class="stp" data-p="det"${stockTab === 'det' ? '' : ' hidden'}>${[['Stage', badge(x.st, x.sub) + ' ' + STAGE[x.st]], ['Sector', `<a href="#/sector/${encodeURIComponent(x.ind)}">${esc(x.ind)}</a>`], ['Sub-industry', x.subi && x.subi !== 'Unclassified' ? `<a href="#/subind/${encodeURIComponent(x.subi)}">${esc(x.subi)}</a>` : '–'], ['Close', '₹' + fmt(x.c) + ' ' + pct(x.chg)], ['30-week MA', fmt(x.ma) + ' ' + pct(x.dma)], ['MA slope (5 wks)', pct(x.slope)], ['Mansfield RS', num(x.mrs, 2)], ['Volume vs 10W avg', fmt(x.vr, 1) + '×'], ['Resistance / support', fmt(x.res) + ' / ' + fmt(x.sup)], ['52-week high', fmt(x.hi52) + ' ' + pct(x.off_hi)], ['Turnover ₹ Cr/wk', fmt(x.to, 1)]]
          .map(([a, b]) => `<div class="stat"><span class="muted">${a}</span><span>${b}</span></div>`).join('')}
      </div>
        <div class="stp stp-t" data-p="wk"${stockTab === 'wk' ? '' : ' hidden'}><table class="hist"><thead><tr><th class="l">Week</th><th>Mansfield RS</th><th>Score</th><th>Stage</th></tr></thead><tbody>
        ${hist.map((h) => `<tr><td class="l num">${h.t}</td><td class="num">${num(h.mrs, 2)}</td><td>${scoreChip(h.sc)}</td><td>${badge(h.st, h.sub)}</td></tr>`).join('')}</tbody></table></div>
        <div class="stp" data-p="hist"${stockTab === 'hist' ? '' : ' hidden'}>${runs.slice(-14).reverse().map((r) => `<div class="stat"><span>${badge(r.s)} <span class="muted">from ${r.from}</span></span><span>${r.n} wks</span></div>`).join('')}</div>
      </div>
    </div>
    <div class="card">
      <div class="row" style="margin-bottom:8px"><span id="ohlc"></span><div class="spacer"></div>
        <button class="btn ${showBg ? 'on' : ''}" id="bgb" title="Turn the stage background colours on or off">BG colours</button>
        <button class="btn ${mono ? 'on' : ''}" id="monob" title="Black and white candles and volume">B/W</button>
        <button class="btn ${showMa40 ? 'on' : ''}" id="ma40b" title="Slower long-term trend line; not used for stages">${chartMode === 'W' ? '40W' : '200D'} MA</button>
        <button class="btn ${chartMode === 'W' ? 'on' : ''}" data-m="W">W</button><button class="btn ${chartMode === 'D' ? 'on' : ''}" data-m="D">D</button></div>
      <div class="chart tall" id="pc"></div>
      ${chartMode === 'W' ? `<div class="muted cap">Mansfield RS vs Nifty 500 (dotted: 10-week average)</div><div class="chart short" id="rc"></div>
      <div class="muted cap">Trend Score</div><div class="chart short" id="scc"></div>` : ''}
      <div class="legend">${chartMode === 'W' ? `<span><i style="background:${C.accent}"></i>30-week MA</span><span><i style="background:${C.muted}"></i>10-week MA (dotted)</span>${showMa40 ? `<span><i style="background:${C.ma40}"></i>40-week MA</span>` : ''}${mono ? '' : '<span>Candle colour = stage</span>'}${showBg ? `<span>Background: ${[1, 2, 3, 4].map((k) => `<i style="background:${C.bg[k]};box-shadow:inset 0 0 0 1px ${rgba(C['s' + k], 0.35)};opacity:.5"></i>${k}`).join(' ')}</span>` : ''}<span>▲▼ high-volume weeks (2× avg)</span>` : `<span><i style="background:${C.accent}"></i>150-day MA</span><span><i style="background:${C.muted}"></i>50-day MA (dotted)</span>${showMa40 ? `<span><i style="background:${C.ma40}"></i>200-day MA</span>` : ''}`}<span><i style="background:${C.s4}"></i>Resistance</span><span><i style="background:${C.s2}"></i>Support</span></div>
    </div>
  </div>`;
  app.querySelectorAll('[data-st]').forEach((b) => (b.onclick = () => { stockTab = b.dataset.st; try { localStorage.setItem('ssi.stab', stockTab); } catch {} app.querySelectorAll('[data-st]').forEach((x) => x.classList.toggle('on', x === b)); app.querySelectorAll('.stp').forEach((x) => (x.hidden = x.dataset.p !== stockTab)); }));
  const wb = $('#wlb'); if (wb) wb.onclick = () => { wl.toggle(sym); route(); };
  $('#monob').onclick = () => { mono = !mono; setPref('ssi.mono', mono); route(); };
  $('#bgb').onclick = () => { showBg = !showBg; try { localStorage.setItem('ssi.bg', showBg ? '1' : '0'); } catch {} route(); };
  $('#ma40b').onclick = () => { showMa40 = !showMa40; try { localStorage.setItem('ssi.ma40', showMa40 ? '1' : '0'); } catch {} route(); };
  app.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => { chartMode = b.dataset.m; route(); }));

  const W = chartMode === 'W';
  const D = W ? { t: ch.t, o: ch.o, h: ch.h, l: ch.l, c: ch.c, v: ch.v, slow: ch.ma, fast: ch.ma10, long: ch.ma40 }
    : { t: ch.d.t, o: ch.d.open, h: ch.d.high, l: ch.d.low, c: ch.d.close, v: ch.d.volume, slow: ch.d.ma150, fast: ch.d.ma50, long: ch.d.ma200 };
  const pc = mkChart($('#pc'));
  if (showBg) {
    // stage of each bar: weekly directly; daily from the week the day falls in
    let j = 0;
    const st = W ? ch.st : D.t.map((d) => { while (j < ch.t.length - 1 && ch.t[j] < d) j++; return ch.st[j]; });
    // one solid area per run of the same stage (the library joins a series across gaps)
    const TINT = C.bg;
    const fixed = () => ({ priceRange: { minValue: 0, maxValue: 1 } });
    let from = 0;
    for (let i = 1; i <= D.t.length; i++) {
      if (i < D.t.length && st[i] === st[from]) continue;
      if (TINT[st[from]]) {
        const a = pc.addAreaSeries({ priceScaleId: 'bg', lineColor: 'rgba(0,0,0,0)', lineWidth: 1, topColor: TINT[st[from]], bottomColor: TINT[st[from]],
          priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: fixed });
        // run to the first bar of the next stage, so bands meet without a gap
        a.setData(D.t.slice(from, Math.min(i + 1, D.t.length)).map((time) => ({ time, value: 1 })));
      }
      from = i;
    }
    pc.priceScale('bg').applyOptions({ scaleMargins: { top: 0, bottom: 0 }, visible: false });
  }
  const candles = pc.addCandlestickSeries(candleStyle());
  candles.setData(D.t.map((time, i) => {
    const bar = { time, open: D.o[i], high: D.h[i], low: D.l[i], close: D.c[i] };
    if (W && !mono) { const col = C['s' + ch.st[i]] || C.muted; bar.color = col; bar.wickColor = col; }
    return bar;
  }));
  pc.addLineSeries({ color: C.accent, lineWidth: 2, priceLineVisible: false, lastValueVisible: false }).setData(series(D.t, D.slow));
  pc.addLineSeries({ color: C.muted, lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false }).setData(series(D.t, D.fast));
  if (showMa40 && D.long) pc.addLineSeries({ color: C.ma40, lineWidth: 2, priceLineVisible: false, lastValueVisible: false }).setData(series(D.t, D.long));
  if (x.res) candles.createPriceLine({ price: x.res, color: C.s4, lineStyle: 2, lineWidth: 1, title: 'R' });
  if (x.sup) candles.createPriceLine({ price: x.sup, color: C.s2, lineStyle: 2, lineWidth: 1, title: 'S' });
  if (W) candles.setMarkers(ch.t.map((time, i) => ch.hv[i] ? { time, position: ch.hv[i] > 0 ? 'belowBar' : 'aboveBar', color: ch.hv[i] > 0 ? C.s2 : C.s4, shape: ch.hv[i] > 0 ? 'arrowUp' : 'arrowDown' } : null).filter(Boolean));
  if (!isIdx) {
    const vol = pc.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false });
    pc.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    vol.setData(D.t.map((time, i) => ({ time, value: D.v[i], color: volColor(D.c[i] >= D.o[i]) })));
  }
  const last = D.t.length - 1;
  const showO = (i) => { if (i == null || i < 0) i = last; $('#ohlc').innerHTML = `${D.t[i]} O ${fmt(D.o[i])} H ${fmt(D.h[i])} L ${fmt(D.l[i])} C ${fmt(D.c[i])}${D.v[i] ? ' Vol ' + Number(D.v[i]).toLocaleString('en-IN') : ''}`; };
  pc.subscribeCrosshairMove((p) => showO(p.time ? D.t.indexOf(p.time) : null)); showO();
  if (!W) { pc.timeScale().fitContent(); return; }
  pc.timeScale().fitContent();
  const rc = rsPane($('#rc'), ch.t, ch.mrs, pc);
  rc.addLineSeries({ color: C.muted, lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false }).setData(series(ch.t, ch.mrs_ma));
  const scc = mkChart($('#scc'));
  // line takes the zone colour: green 7+ (strong), red 3 or less (weak), neutral between
  const zc = (v) => (v >= 7 ? C.s2 : v <= 3 ? C.s4 : C.text);
  const scs = scc.addLineSeries({ color: C.text, lineWidth: 2 }); scs.setData(series(ch.t, ch.sc).map((p) => ({ ...p, color: zc(p.value) })));
  const sl = scc.addLineSeries({ color: 'transparent', priceLineVisible: false, lastValueVisible: false });
  sl.setData(series(ch.t, ch.sc.map(() => 5)));
  sl.createPriceLine({ price: 7, color: C.s2, lineStyle: 2, lineWidth: 1, axisLabelVisible: false });
  sl.createPriceLine({ price: 3, color: C.s4, lineStyle: 2, lineWidth: 1, axisLabelVisible: false });
  scc.timeScale().fitContent();
  let lock = false;
  // one crosshair across price, RS and score panes, like TradingView
  const panes = [[pc, candles, ch.c], [rc, rc._main, ch.mrs], [scc, scs, ch.sc]];
  [pc, rc, scc].forEach((c) => c.applyOptions({ rightPriceScale: { minimumWidth: 64 } }));
  let xlock = false;
  panes.forEach(([a]) => a.subscribeCrosshairMove((p) => {
    if (xlock) return; xlock = true;
    const i = p.time ? ch.t.indexOf(p.time) : -1;
    panes.forEach(([b, s, v]) => { if (b === a) return; if (i < 0 || v[i] == null) b.clearCrosshairPosition(); else b.setCrosshairPosition(v[i], p.time, s); });
    if (a !== pc) showO(i);
    xlock = false;
  }));
  [pc, rc, scc].forEach((a) => a.timeScale().subscribeVisibleLogicalRangeChange((r) => { if (lock || !r) return; lock = true; [pc, rc, scc].forEach((b) => b !== a && b.timeScale().setVisibleLogicalRange(r)); lock = false; }));
}

function viewHelp() {
  const st = (k, n, how) => `<tr><td class="l">${badge(k)} <b>${n}</b></td><td class="l wrap">${how}</td></tr>`;
  const pt = (t) => `<li>${t}</li>`;
  app.innerHTML = `<h1>How it works</h1><p class="sub">The ideas behind the stages, scores and charts on this site.</p>
  <div class="help">
  <div class="card"><h2>The idea</h2>
    <p>The site follows <b>Stage Analysis</b>, the method Stan Weinstein described in <i>Secrets for Profiting in Bull and Bear Markets</i>. Every stock moves through a repeating cycle of four stages: a base, an advance, a top and a decline, then a new base. The aim is to know which stage a stock is in right now.</p>
    <p>Everything is read from the <b>weekly chart</b> and its <b>30-week moving average</b> (30W MA). Weekly bars filter out day-to-day noise; the 30W MA shows the underlying trend.</p></div>

  <div class="card"><h2>The four stages</h2><div class="tbl"><table class="htbl"><tbody>
    ${st(1, 'Basing', 'The 30W MA flattens after a decline. Price moves sideways around it, often for months, while sellers are absorbed.')}
    ${st(2, 'Advancing', 'Price is above a rising 30W MA, making higher highs and higher lows. The stage to own stocks in.')}
    ${st(3, 'Topping', 'After an advance the 30W MA flattens and price swings back and forth across it. Momentum is fading.')}
    ${st(4, 'Declining', 'Price is below a falling 30W MA, making lower highs and lower lows. The stage to avoid.')}
  </tbody></table></div>
  <h3>How the site decides</h3><ul>
    ${pt('The 30W MA is <b>rising</b> or <b>falling</b> if it moved more than 1% over the last 5 weeks; otherwise it is <b>flat</b>.')}
    ${pt('Rising MA with price above it is Stage 2; falling MA with price below it is Stage 4. A flat MA is Stage 1 after a decline and Stage 3 after an advance.')}
    ${pt('A new stage must hold for <b>2 weeks</b> before it counts, which filters out false signals.')}
  </ul>
  <h3>Substages</h3><ul>
    ${pt('<b>2A</b>: the first 6 weeks of Stage 2, the early part of an advance.')}
    ${pt('<b>2B</b>: a late Stage 2, more than 25% above the 30W MA or over 40 weeks old.')}
    ${pt('<b>4A</b>: the first 6 weeks of Stage 4. <b>4B</b>: a decline older than 30 weeks.')}
    ${pt('<b>–</b>: not enough history yet. A stage needs 35 weeks of prices (30 for the average, 5 for its slope); recent listings are in the <a href="#/scans/new_listings">New listings</a> scan.')}
  </ul></div>

  <div class="card"><h2>Mansfield Relative Strength (RS)</h2>
    <p>Shows whether a stock is doing better or worse than the market, measured against the <b>Nifty 500</b>.</p><ul>
    ${pt('The <b>RS line</b> is the stock price divided by the Nifty 500.')}
    ${pt('Mansfield RS compares the RS line with its own 52-week average: <b>above 0</b> means the stock is beating the market, <b>below 0</b> means it is lagging.')}
    ${pt('The strongest Stage 2 stocks have RS above zero and rising. The <a href="#/scans/rs_turning">RS turning positive</a> scan lists stocks that just crossed above zero.')}
  </ul></div>

  <div class="card"><h2>Trend Score (0 to 10)</h2>
    <p>A single number for how healthy the trend is. One point for each of these that is true this week:</p>
    <ol class="cols">
      ${['Price is above the 30W MA', 'The 30W MA is rising', 'Price is above the 10-week MA', 'The 10-week MA is above the 30W MA', 'Mansfield RS is above zero', 'Mansfield RS is higher than 4 weeks ago', 'The RS line is above its 13-week average', 'Price is within 25% of its 52-week high', 'More volume on up weeks than down weeks (last 10 weeks)', 'The lowest low of the last 13 weeks is higher than the 13 weeks before'].map(pt).join('')}
    </ol>
    <div class="zones"><span class="badge b2">7 to 10: strong</span><span class="badge b3">4 to 6: mixed</span><span class="badge b4">0 to 3: weak</span></div>
    <p class="muted">The small +1 or −2 next to a score is the change from last week. On the stock chart the Trend Score line turns green at 7+ and red at 3 or less.</p></div>

  <div class="card"><h2>Rating, Sector and Sub-industry</h2><ul>
    ${pt('<b>Rating (1 to 99)</b>: ranks every stock by price performance over the last 12 months, with the latest quarter weighted most (40% last 13 weeks, 20% each for 26, 39 and 52 weeks). 90 means it beat 90% of stocks.')}
    ${pt('<b>Sector %</b> and <b>Sub-industry %</b>: the average Rating of the stock’s group, ranked against all other groups. Weinstein’s point: strong stocks in strong groups do best.')}
  </ul></div>

  <div class="card"><h2>Reading the chart</h2><ul>
    ${pt('<b>Blue line</b>: 30-week MA. <b>Dotted line</b>: 10-week MA (short-term trend). <b>40W MA</b> (button): a slower long-term line, not used for stages.')}
    ${pt('<b>Background colours</b>: the stage of each week. <b>Candle colours</b>: the same stage colours (B/W switches them off).')}
    ${pt('<b>R</b> and <b>S</b>: resistance and support, the highest high and lowest low of the last 26 weeks. A close above R from a Stage 1 base is the classic breakout.')}
    ${pt('<b>▲ / ▼</b>: weeks with at least twice the 10-week average volume, on up or down weeks.')}
    ${pt('<b>Volume ×</b>: this week’s volume as a multiple of the 10-week average. Breakouts on 2× or more are more convincing.')}
  </ul></div>

  <div class="card"><h2>Market breadth</h2><ul>
    ${pt('<b>% above 30-week MA</b>: share of NSE stocks above their own 30W MA. Above 50% is a healthy market; below 30% is weak.')}
    ${pt('<b>Stage distribution</b>: how many stocks are in each stage. A market led by Stage 2 stocks is rising; one dominated by Stage 4 is falling.')}
    ${pt('<b>52-week highs vs lows</b>: more new highs than new lows is a sign of strength.')}
    ${pt('<b>Market stage</b>: the stage of the Nifty 500 itself, read together with breadth.')}
  </ul></div>

  <div class="card"><h2>Weinstein's main rules, in short</h2><ol>
    ${pt('Buy only in Stage 2, ideally on a breakout from a Stage 1 base with strong volume.')}
    ${pt('Never hold a Stage 4 stock, and never buy one because it looks cheap.')}
    ${pt('Favour stocks with positive, rising relative strength.')}
    ${pt('Favour stocks in strong sectors.')}
    ${pt('Respect the market’s own stage: in a Stage 4 market even good stocks tend to fall.')}
  </ol></div>

  <div class="card note"><b>For learning only.</b> Nothing on this site is investment advice or a recommendation to buy or sell. Data comes from NSE, BSE and Yahoo Finance and may contain errors or delays.</div>
  </div>`;
}

async function viewWatchlist() {
  const [stocks, changes] = await Promise.all([need('stocks.json'), need('changes.json')]);
  const by = Object.fromEntries(stocks.map((x) => [x.s, x]));
  const lists = wl.all();
  const names = Object.keys(lists);
  let cur = sessionStorage.getItem('ssi.curlist') || names[0];
  if (!lists[cur]) cur = names[0];
  const syms = lists[cur];
  const alerts = changes.filter((c) => Object.values(lists).flat().includes(c.s));
  localStorage.setItem(SEEN_KEY, (await need('meta.json')).asof);
  $('#alertdot').hidden = true; $('#alertdot2').hidden = true;
  app.innerHTML = `<h1>Watchlists</h1><p class="sub">Saved in this browser. Stage changes this week show as alerts.</p>
  ${alerts.length ? `<div class="alert"><b>Stage changes this week:</b> ${alerts.map((a) => `<a href="${link(a.s)}"><b>${esc(a.s)}</b></a> ${badge(a.from)} → ${badge(a.to)}`).join(' &nbsp; ')}</div>` : ''}
  <div class="row" style="margin-bottom:14px"><div class="tabs" style="margin:0">${names.map((n) => `<button class="${n === cur ? 'on' : ''}" data-n="${esc(n)}">${esc(n)} <span class="muted">${lists[n].length}</span></button>`).join('')}</div>
    <button class="btn" id="newl">+ New list</button>${names.length > 1 ? '<button class="btn" id="dell">Delete list</button>' : ''}
    <div class="spacer"></div><input id="addsym" placeholder="Add symbol…" list="symlist"><button class="btn" id="addb">Add</button>
    <button class="btn" id="cpy" title="For watchlist.txt in the repo (email alerts)">Copy symbols</button><button class="btn" id="exp">Export</button><button class="btn" id="imp">Import</button></div>
  <div class="card wlc">${syms.length ? table(syms.map((s) => by[s]).filter(Boolean), [...STOCK_COLS, { k: 's', label: '', cls: 'l', fmt: (v) => `<a href="#" data-rm="${esc(v)}" class="muted">✕</a>` }], { sort: 'mrs' }) : '<p class="muted">No stocks yet. Add one above, or use ☆ on any stock page.</p>'}</div>`;
  app.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => { sessionStorage.setItem('ssi.curlist', b.dataset.n); route(); }));
  $('#newl').onclick = () => { const n = prompt('List name'); if (n) { const o = wl.all(); o[n] ??= []; wl.save(o); sessionStorage.setItem('ssi.curlist', n); route(); } };
  const dl = $('#dell'); if (dl) dl.onclick = () => { if (confirm(`Delete "${cur}"?`)) { const o = wl.all(); delete o[cur]; wl.save(o); sessionStorage.removeItem('ssi.curlist'); route(); } };
  const add = () => { const s = $('#addsym').value.trim().toUpperCase(); if (by[s] && !syms.includes(s)) { wl.toggle(s, cur); route(); } };
  $('#addb').onclick = add; $('#addsym').onkeydown = (e) => e.key === 'Enter' && add();
  $('#cpy').onclick = () => navigator.clipboard.writeText(syms.join('\n')).then(() => alert('Symbols copied. Paste them into watchlist.txt in the repo to get email alerts.'));
  $('#exp').onclick = () => navigator.clipboard.writeText(JSON.stringify(wl.all())).then(() => alert('Watchlists copied to clipboard.'));
  $('#imp').onclick = () => { const t = prompt('Paste exported watchlists'); try { if (t) { const o = JSON.parse(t); if (!wl.valid(o)) throw 0; wl.save(o); route(); } } catch { alert('That is not a valid export.'); } };
  $('#symlist').innerHTML ||= stocks.map((x) => `<option value="${esc(x.s)}">${esc(x.n)}</option>`).join('');
  // on this view's own card, so handlers don't pile up with every visit
  $('.wlc').addEventListener('click', (e) => { const rm = e.target.closest('[data-rm]'); if (rm) { e.preventDefault(); e.stopPropagation(); wl.toggle(rm.dataset.rm, cur); route(); } }, true);
}

async function viewReport() {
  const [rep, stocks] = await Promise.all([need('report.json'), need('stocks.json')]);
  const by = Object.fromEntries(stocks.map((x) => [x.s, x]));
  const cols = STOCK_COLS.filter((c) => ['s', 'n', 'ind', 'st', 'c', 'chg', 'mrs', 'vr'].includes(c.k));
  const sec = (title, list) => `<div class="card"><h2>${title}</h2>${table(list.map((s) => by[s]).filter(Boolean), cols, { sort: 'mrs' })}</div>`;
  app.innerHTML = `<h1>Weekly report</h1><p class="sub">Week ending ${rep.asof}. Written automatically from the data.</p>
  <div class="card"><ul class="sum">${rep.summary.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></div>
  <div class="card" style="margin-top:16px"><h2>Indices</h2>${table(rep.indices, STOCK_COLS.filter((c) => ['s', 'n', 'st', 'wk', 'c', 'chg', 'chg4', 'dma', 'mrs'].includes(c.k)), { sort: 'mrs' })}</div>
  <div class="grid g2" style="margin-top:16px">${sec('New Stage 2 breakouts', rep.breakouts)}${sec('Relative-strength leaders', rep.leaders)}${sec('New Stage 4 breakdowns', rep.breakdowns)}</div>`;
}

/* ---------- router ---------- */
let lastHash = null;
async function route() {
  const n = ++nav;
  clearCharts();
  const [, page = '', arg] = location.hash.split('/');
  let a = arg; try { a = arg && decodeURIComponent(arg); } catch {}
  document.querySelectorAll('nav a').forEach((n) => n.classList.toggle('on', n.getAttribute('href') === `#/${page}` || (['sector', 'subind'].includes(page) && n.getAttribute('href') === '#/sectors')));
  try {
    await ({ '': viewMarket, sectors: () => viewSectors(a), sector: () => viewSector(a), subind: () => viewSector(a, true), scans: () => viewScans(a), screener: viewScreener,
      stock: () => viewStock(a), watchlist: viewWatchlist, report: viewReport, help: viewHelp }[page] || viewMarket)();
  } catch (e) {
    if (n !== nav) return;
    console.error(e);
    app.innerHTML = '<div class="pad"><p>This page could not load. Check your connection and try again.</p><button class="btn" id="retry">Try again</button></div>';
    $('#retry').onclick = route;
  }
  if (n === nav && location.hash !== lastHash) scrollTo(0, 0); // stay put when only an option changed
  lastHash = location.hash;
}

const day = (d) => new Date(d + 'T00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
// a tab left open picks up new data when the reader comes back to it
function watchForUpdates(built) {
  let seen = Date.now();
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || Date.now() - seen < 15 * 60e3) return;
    seen = Date.now();
    const m = await fetch('data/meta.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : checkSignIn())).catch(() => null);
    if (m && m.built !== built) location.reload();
  });
}

(async function init() {
  window.addEventListener('hashchange', route);
  route();
  ownerSync();
  try {
    const [meta, stocks, changes] = await Promise.all([load('meta.json'), load('stocks.json'), load('changes.json')]);
    $('#asof').textContent = `prices to ${day(meta.prices_to || meta.asof)} · updated ${new Date(meta.built).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })} IST · ${meta.count} stocks`;
    watchForUpdates(meta.built);
    const mine = Object.values(wl.all()).flat();
    $('#alertdot2').hidden = $('#alertdot').hidden = !(localStorage.getItem(SEEN_KEY) !== meta.asof && changes.some((c) => mine.includes(c.s)));
    initSearch(stocks);
  } catch { /* data missing – route() shows the message */ }
})();

/* ---------- search ---------- */
const PAGES = [['Market overview', '#/', 'Breadth, indices, stage distribution'], ['Sectors', '#/sectors', 'Sector stage ranking'], ['Sub-industries', '#/sectors/sub', 'Sub-industry stage ranking'], ['Scans', '#/scans', 'Breakouts, RS leaders and more'], ['Screener', '#/screener', 'Filter every stock'], ['Watchlist', '#/watchlist', 'Your saved stocks'], ['Weekly report', '#/report', 'This week in stages'], ['How it works', '#/help', 'Stages, Trend Score, RS and Rating explained']];
const SCATS = [['all', 'All'], ['stock', 'Stocks'], ['sector', 'Sectors'], ['subi', 'Sub-industries'], ['scan', 'Scans'], ['page', 'Pages']];
const RECENT_KEY = 'ssi.recent';
function initSearch(stocks) {
  const q = $('#q'), form = $('#search');
  q.removeAttribute('list'); q.setAttribute('autocomplete', 'off'); q.setAttribute('spellcheck', 'false'); q.setAttribute('enterkeyhint', 'go');
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  form.insertAdjacentHTML('beforeend', `<kbd class="qk">${isMac ? '⌘K' : 'Ctrl K'}</kbd><button type="button" class="qx" aria-label="Clear search" hidden>×</button>`);
  const qx = form.querySelector('.qx');
  const box = document.createElement('div'); box.className = 'sres'; box.hidden = true; box.setAttribute('role', 'listbox'); form.appendChild(box);
  let cat = 'all', items = [], sel = 0, sectors = [], subis = [], loaded = false;
  const ensure = async () => {
    if (loaded) return; loaded = true;
    const [a, b] = await Promise.all([load('industries.json').catch(() => []), load('subindustries.json').catch(() => [])]);
    sectors = a.map((x) => ({ n: x.ind, c: x.n, st: x.st, mrs: x.mrs })); subis = b.map((x) => ({ n: x.ind, c: x.n, st: x.st, sec: x.sector, mrs: x.mrs }));
  };
  const U = (t) => (t || '').toUpperCase();
  const words = (T) => T.split(/[^A-Z0-9]+/).filter(Boolean);
  // 0 exact, 1 prefix, 2 word prefix, 3 contains, -1 none
  const m1 = (T, k) => (T === k ? 0 : T.startsWith(k) ? 1 : words(T).some((w) => w.startsWith(k)) ? 2 : T.includes(k) ? 3 : -1);
  // every query word must hit at least one field; lower total is better
  const matchAll = (fields, toks) => { let tot = 0; for (const k of toks) { let best = 99; fields.forEach(([T, w]) => { const r = m1(T, k); if (r >= 0) best = Math.min(best, r + w); }); if (best === 99) return -1; tot += best; } return tot; };
  const hl = (text, toks) => { let h = esc(text); if (!toks.length) return h; const re = new RegExp('(' + toks.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi'); return h.replace(re, '<mark>$1</mark>'); };
  const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; } };
  const remember = (key) => localStorage.setItem(RECENT_KEY, JSON.stringify([key, ...recent().filter((x) => x !== key)].slice(0, 8)));
  const bySym = new Map(stocks.map((x) => [x.s, x]));
  const stockIdx = stocks.map((x) => [x, U(x.s), U(x.n), U(x.ind), U(x.subi)]);
  const popular = [...stocks].sort((a, b) => (b.to || 0) - (a.to || 0)).slice(0, 6);
  const stockItem = (x, toks = []) => ({ t: 'stock', key: x.s, href: link(x.s), html: `<span class="sr-ic">${badge(x.st, x.sub)}</span><span class="sr-main"><span class="sr-t"><b>${hl(x.s, toks)}</b>${x.ex === 'BSE' ? '<span class="ex">BSE</span>' : ''}<span class="sr-n">${hl(x.n, toks)}</span></span><span class="sr-sub">${esc(x.ind || '')}${x.subi && x.subi !== 'Unclassified' ? ' · ' + esc(x.subi) : ''}</span></span><span class="sr-meta"><span class="sr-px">₹${fmt(x.c)}</span>${pct(x.chg)}</span>` });
  const grpItem = (kind, toks) => (x) => ({ t: kind, href: `#/${kind}/${encodeURIComponent(x.n)}`, html: `<span class="sr-ic">${badge(x.st)}</span><span class="sr-main"><span class="sr-t"><b>${hl(x.n, toks)}</b></span><span class="sr-sub">${kind === 'subind' ? 'Sub-industry' : 'Sector'}${x.sec && x.sec !== x.n ? ' in ' + esc(x.sec) : ''} · ${x.c} stocks</span></span><span class="sr-meta">${x.mrs != null ? `<span class="muted">RS</span> ${num(x.mrs, 1)}` : ''}</span>` });
  const icon = (d) => `<span class="sr-ic sr-gl"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg></span>`;
  const scanItem = (toks) => ([k, [n, d]]) => ({ t: 'scan', href: `#/scans/${k}`, html: `${icon('<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>')}<span class="sr-main"><span class="sr-t"><b>${hl(n, toks)}</b></span><span class="sr-sub">${esc(d)}</span></span>` });
  const pageItem = (toks) => ([n, h, d]) => ({ t: 'page', href: h, html: `${icon('<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>')}<span class="sr-main"><span class="sr-t"><b>${hl(n, toks)}</b></span><span class="sr-sub">${esc(d)}</span></span>` });
  function compute(raw) {
    const toks = words(U(raw.trim()));
    const res = { stock: [], sector: [], subi: [], scan: [], page: [] };
    if (!toks.length) return [res, toks];
    for (const [x, S, N, I, B] of stockIdx) { const r = matchAll([[S, 0], [N, 1], [I, 4], [B, 4]], toks); if (r >= 0) res.stock.push([r, x]); }
    res.stock.sort((a, b) => a[0] - b[0] || (b[1].to || 0) - (a[1].to || 0));
    const rk = (arr) => arr.map((x) => [matchAll([[U(x.n), 0], [U(x.sec), 3]], toks), x]).filter((p) => p[0] >= 0).sort((a, b) => a[0] - b[0] || b[1].c - a[1].c);
    res.sector = rk(sectors); res.subi = rk(subis);
    res.scan = Object.entries(SCANS).map((e) => [matchAll([[U(e[1][0]), 0], [U(e[1][1]), 3]], toks), e]).filter((p) => p[0] >= 0).sort((a, b) => a[0] - b[0]);
    res.page = PAGES.map((e) => [matchAll([[U(e[0]), 0], [U(e[2]), 3]], toks), e]).filter((p) => p[0] >= 0).sort((a, b) => a[0] - b[0]);
    return [res, toks];
  }
  const LABEL = { stock: 'Stocks', sector: 'Sectors', subi: 'Sub-industries', scan: 'Scans', page: 'Pages' };
  function render() {
    const [res, toks] = compute(q.value); const groups = [];
    const mk = { stock: (p) => stockItem(p[1], toks), sector: (p) => grpItem('sector', toks)(p[1]), subi: (p) => grpItem('subind', toks)(p[1]), scan: (p) => scanItem(toks)(p[1]), page: (p) => pageItem(toks)(p[1]) };
    if (!toks.length) {
      const r = recent().map((s) => bySym.get(s)).filter(Boolean);
      if (cat === 'all' || cat === 'stock') groups.push([r.length ? 'Recent' : 'Most traded this week', (r.length ? r : popular).map((x) => stockItem(x)), 0, null, r.length ? 'clear' : null]);
      if (cat === 'all' || cat === 'scan') groups.push(['Scans', Object.entries(SCANS).slice(0, cat === 'scan' ? 99 : 4).map(scanItem([])), 0, cat === 'all' ? 'scan' : null]);
      if (cat === 'all' || cat === 'page') groups.push(['Pages', PAGES.map(pageItem([]))]);
      if (cat === 'sector') groups.push(['Sectors', sectors.map(grpItem('sector', []))]);
      if (cat === 'subi') groups.push(['Sub-industries', subis.map(grpItem('subind', []))]);
    } else {
      const lim = { stock: 6, sector: 3, subi: 3, scan: 3, page: 2 };
      for (const k of Object.keys(LABEL)) {
        if (cat !== 'all' && cat !== k) continue;
        const arr = res[k]; if (!arr.length) continue;
        const n = cat === 'all' ? lim[k] : 60;
        groups.push([LABEL[k], arr.slice(0, n).map(mk[k]), arr.length, arr.length > n && cat === 'all' ? k : null]);
      }
    }
    items = groups.flatMap((g) => g[1]); sel = Math.max(0, Math.min(sel, items.length - 1));
    const cnt = (k) => (toks.length ? (k === 'all' ? Object.values(res).reduce((a, b) => a + b.length, 0) : res[k].length) : null);
    let i = 0;
    box.innerHTML = `<div class="sr-cats" role="tablist">${SCATS.map(([k, n]) => { const c = cnt(k); return `<button type="button" role="tab" data-c="${k}" class="${k === cat ? 'on' : ''}${c === 0 ? ' zero' : ''}">${n}${c != null ? `<span>${c > 999 ? '999+' : c}</span>` : ''}</button>`; }).join('')}</div>
      <div class="sr-list">${groups.length ? groups.map(([h, arr, total, more, clear]) => `<div class="sr-h"><span>${h}</span>${clear ? '<button type="button" class="sr-clr">Clear</button>' : total > arr.length ? `<span>${arr.length} of ${total}</span>` : ''}</div>` + arr.map((it) => `<a class="sr-it${i === sel ? ' sel' : ''}" role="option" data-i="${i++}" href="${it.href}">${it.html}</a>`).join('') + (more ? `<button type="button" class="sr-more" data-c="${more}">Show all ${total} ${LABEL[more].toLowerCase()} →</button>` : '')).join('')
        : `<div class="sr-empty"><b>No results for “${esc(q.value.trim())}”</b><span>Try a symbol (TCS), a company name (Tata), or a sector (Pharma).</span></div>`}</div>
      <div class="sr-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>tab</kbd> category</span><span><kbd>esc</kbd> close</span></div>`;
    qx.hidden = !q.value;
  }
  const open = async () => { if (!box.hidden) return; box.hidden = false; form.classList.add('open'); render(); await ensure(); if (!box.hidden) render(); };
  const close = () => { box.hidden = true; form.classList.remove('open'); };
  const go = (it) => { if (!it) return; if (it.t === 'stock') remember(it.key); location.hash = it.href; q.value = ''; cat = 'all'; sel = 0; close(); q.blur(); };
  const moveSel = (d) => { if (!items.length) return; sel = (sel + d + items.length) % items.length; box.querySelectorAll('.sr-it').forEach((a) => a.classList.toggle('sel', +a.dataset.i === sel)); box.querySelector('.sel')?.scrollIntoView({ block: 'nearest' }); };
  q.addEventListener('focus', open);
  q.addEventListener('input', () => { sel = 0; if (box.hidden) open(); else render(); });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (box.hidden) open(); else moveSel(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveSel(-1); }
    else if (e.key === 'Escape') { if (q.value) { q.value = ''; sel = 0; render(); } else { close(); q.blur(); } }
    else if (e.key === 'Tab' && !box.hidden) { e.preventDefault(); const k = SCATS.findIndex((c) => c[0] === cat); cat = SCATS[(k + (e.shiftKey ? SCATS.length - 1 : 1)) % SCATS.length][0]; sel = 0; render(); }
  });
  form.onsubmit = (e) => { e.preventDefault(); go(items[sel]); };
  qx.onclick = () => { q.value = ''; sel = 0; render(); q.focus(); };
  box.addEventListener('mousedown', (e) => e.preventDefault());
  box.addEventListener('mousemove', (e) => { const a = e.target.closest('.sr-it'); if (a && +a.dataset.i !== sel) { sel = +a.dataset.i; box.querySelectorAll('.sr-it').forEach((x) => x.classList.toggle('sel', x === a)); } });
  box.addEventListener('click', (e) => {
    if (e.target.closest('.sr-clr')) { localStorage.removeItem(RECENT_KEY); render(); return; }
    const c = e.target.closest('[data-c]'); if (c) { cat = c.dataset.c; sel = 0; render(); box.querySelector('.sr-list').scrollTop = 0; return; }
    const a = e.target.closest('.sr-it'); if (a) { e.preventDefault(); go(items[+a.dataset.i]); }
  });
  document.addEventListener('pointerdown', (e) => { if (!box.hidden && !form.contains(e.target)) { close(); q.blur(); } }, true);
  window.addEventListener('hashchange', close);
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) { e.preventDefault(); q.focus(); q.select(); }
  });
}

/* ---------- owner sync ----------
   Signed in with the owner password, every saved setting (watchlists, chart
   options, theme, recent searches) is copied to private cloud storage and
   restored on the owner's other devices. Everyone else keeps it in this browser. */
function ownerSync() {
  if (!isOwner()) return;
  const META = 'ssi.__sync', DIRTY = 'ssi.__dirty';
  const ls = window.localStorage, raw = Storage.prototype.setItem, rawDel = Storage.prototype.removeItem;
  const mine = (k) => k.startsWith('ssi.') && !k.startsWith('ssi.__');
  const snapshot = () => { const o = {}; for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (mine(k)) o[k] = ls.getItem(k); } return o; };
  const status = (t) => { const e = document.getElementById('syncst'); if (e) e.textContent = t; };
  let timer = null, busy = false;
  async function push() {
    if (busy) { clearTimeout(timer); timer = setTimeout(push, 1000); return; }
    busy = true; status('Owner · saving…');
    try {
      const r = await fetch('api/sync', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data: snapshot() }) });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json(); raw.call(ls, META, String(j.t)); rawDel.call(ls, DIRTY); status('Owner · synced');
    } catch { status('Owner · not synced, will retry'); clearTimeout(timer); timer = setTimeout(push, 15000); }
    busy = false;
  }
  const schedule = () => { raw.call(ls, DIRTY, '1'); clearTimeout(timer); timer = setTimeout(push, 1200); };
  Storage.prototype.setItem = function (k, v) { const was = this.getItem(k); raw.call(this, k, v); if (this === ls && mine(k) && was !== String(v)) schedule(); };
  Storage.prototype.removeItem = function (k) { const had = this.getItem(k) != null; rawDel.call(this, k); if (this === ls && mine(k) && had) schedule(); };
  const foot = document.querySelector('.foot'); if (foot) foot.insertAdjacentHTML('beforeend', ' · <span id="syncst">Owner · syncing…</span>');
  (async () => {
    try {
      const r = await fetch('api/sync', { cache: 'no-store' }); if (!r.ok) throw new Error(r.status);
      const j = await r.json(); const last = Number(ls.getItem(META) || 0);
      if (j.t > last && !ls.getItem(DIRTY)) {
        Object.keys(snapshot()).forEach((k) => { if (!(k in j.data)) rawDel.call(ls, k); });
        Object.entries(j.data || {}).forEach(([k, v]) => { if (mine(k)) raw.call(ls, k, v); });
        raw.call(ls, META, String(j.t));
        location.reload(); // settings are read at start-up
      } else if (ls.getItem(DIRTY) || !j.t) push();
      else status('Owner · synced');
    } catch { status('Owner · offline'); }
  })();
}
