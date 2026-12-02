/* NextDoorWeb App – Oberfläche */
'use strict';

/* ---------- Speicher: PC-App (Electron) oder Handy/iPad-App (Browser, offline) ---------- */
const DEMO_META_KEY = 'ndw-demos-meta';
const API = window.api || (() => {
  const KEY = 'ndw-data';
  const seed = () => ({ version: 1, steps: [], income: [], saves: [], events: [], settings: {} });
  const demoMeta = () => JSON.parse(localStorage.getItem(DEMO_META_KEY) || '{}');
  return {
    isDesktop: false,
    load: async () => JSON.parse(localStorage.getItem(KEY) || 'null') || seed(),
    save: async (d) => { localStorage.setItem(KEY, JSON.stringify(d)); return true; },
    copy: async (t) => { await navigator.clipboard.writeText(t); return true; },
    listDemos: async () => ({
      folder: 'Auf diesem Gerät gespeichert (offline verfügbar)', exists: true,
      demos: Object.entries(demoMeta()).map(([id, m]) => ({
        id, name: m.name, url: `demo/${id}/index.html`, modified: m.modified, size: m.size
      })).sort((a, b) => String(b.modified).localeCompare(String(a.modified)))
    }),
    openDemo: async () => false, showFile: async () => false, openFolder: async () => false,
    openExternal: async (u) => window.open(u, '_blank'), pickFolder: async () => null
  };
})();
if (!API.isDesktop) document.body.classList.add('pwa');

let D = null;            // alle Daten
let saveTimer = null;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => API.save(D), 150);
  scheduleSync();
}

/* ---------- Helfer ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayIso = () => isoDay(new Date());
const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const eur = (n, sign = false) => (sign && n > 0 ? '+' : '') + n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR', minimumFractionDigits: Number.isInteger(n) ? 0 : 2 });
const fmtShort = (s) => parseDay(s).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
const fmtLong = (s) => parseDay(s).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
const PRIO = { 1: 'Chill', 2: 'Fokus', 3: 'Alarm' };

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ---------- Navigation ---------- */
function go(page) {
  $$('.page').forEach((p) => p.classList.toggle('act', p.id === 'page-' + page));
  $$('#nav button').forEach((b) => b.classList.toggle('act', b.dataset.page === page));
  if (page === 'work') ensureMap();
  if (page === 'demos') renderDemos();
  if (page === 'home') requestAnimationFrame(drawChart);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-page],[data-go]');
  if (b) go(b.dataset.page || b.dataset.go);
});

/* ================= HOME ================= */
function sortedIncome() {
  return [...D.income].sort((a, b) => a.date.localeCompare(b.date));
}
function candles() {
  let bal = 0;
  return sortedIncome().map((e) => {
    const open = bal;
    bal = Math.round((bal + e.amount) * 100) / 100;
    return { ...e, open, close: bal };
  });
}

function renderStats() {
  const c = candles();
  const bal = c.length ? c[c.length - 1].close : 0;
  const plus = D.income.filter((e) => e.amount > 0).reduce((s, e) => s + e.amount, 0);
  const minus = D.income.filter((e) => e.amount < 0).reduce((s, e) => s + e.amount, 0);
  const open = D.steps.filter((s) => !s.done).length;
  $('#stats').innerHTML = `
    <div class="stat"><div class="k">Kontostand</div><div class="v ${bal >= 0 ? 'up' : 'down'}">${eur(bal)}</div><div class="s">seit Start bei 0 €</div></div>
    <div class="stat"><div class="k">Einnahmen</div><div class="v">${eur(plus)}</div><div class="s">${D.income.filter((e) => e.amount > 0).length} Kunden-Käufe</div></div>
    <div class="stat"><div class="k">Ausgaben</div><div class="v">${eur(Math.abs(minus))}</div><div class="s">${D.income.filter((e) => e.amount < 0).length} Posten</div></div>
    <div class="stat"><div class="k">Pipeline</div><div class="v">${D.saves.length}</div><div class="s">Saves · ${open} offene Steps</div></div>`;
}

function renderLedger() {
  const list = sortedIncome().reverse();
  $('#ledger').innerHTML = list.length
    ? list.map((e) => `
      <div class="li">
        <span class="d">${fmtShort(e.date)}</span>
        <span class="n" title="${esc(e.note)}">${esc(e.note || '—')}</span>
        <span class="a ${e.amount >= 0 ? 'up' : 'down'}">${eur(e.amount, true)}</span>
        <button class="x" data-del-income="${e.id}" title="Löschen">×</button>
      </div>`).join('')
    : '<p class="empty">Noch keine Einträge.</p>';
}

$('#ledger').addEventListener('click', (e) => {
  const id = e.target.closest('[data-del-income]')?.dataset.delIncome;
  if (!id) return;
  const item = D.income.find((x) => x.id === id);
  if (!confirm(`Eintrag „${item.note || ''}“ (${eur(item.amount, true)}) löschen?`)) return;
  D.income = D.income.filter((x) => x.id !== id);
  persist(); renderHome();
});

let incomeType = 'plus';
$('#seg-type').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  incomeType = b.dataset.v;
  $$('#seg-type button').forEach((x) => x.classList.toggle('on', x === b));
});
$('#f-income').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const raw = f.amount.value.replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const val = Math.abs(parseFloat(raw));
  if (!isFinite(val) || val === 0) { toast('Bitte einen gültigen Betrag eingeben'); f.amount.focus(); return; }
  const amount = incomeType === 'plus' ? val : -val;
  D.income.push({ id: uid(), date: f.date.value || todayIso(), amount, note: f.note.value.trim() });
  persist();
  f.amount.value = ''; f.note.value = '';
  renderHome();
  toast(amount > 0 ? `${eur(amount, true)} eingetragen – es geht nach oben!` : `${eur(amount)} als Ausgabe eingetragen`);
});

/* --- Kerzen-Chart --- */
let chartBoxes = [];
function drawChart() {
  const cv = $('#chart');
  const box = cv.parentElement.getBoundingClientRect();
  if (!box.width) return;
  const dpr = window.devicePixelRatio || 1;
  cv.width = box.width * dpr; cv.height = box.height * dpr;
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = box.width, H = box.height;
  g.clearRect(0, 0, W, H);

  const css = getComputedStyle(document.documentElement);
  const NEON = css.getPropertyValue('--neon').trim();
  const RED = css.getPropertyValue('--red').trim();
  const LINE = css.getPropertyValue('--line').trim();
  const SOFT = css.getPropertyValue('--soft').trim();

  const c = candles();
  const padL = 8, padR = 74, padT = 14, padB = 30;
  const pw = W - padL - padR, ph = H - padT - padB;
  chartBoxes = [];

  // Wertebereich (immer mit 0)
  let lo = 0, hi = 0;
  c.forEach((k) => { lo = Math.min(lo, k.open, k.close); hi = Math.max(hi, k.open, k.close); });
  if (hi === lo) { hi += 10; lo -= 10; }
  const span = hi - lo; hi += span * 0.12; lo -= span * 0.12;
  const step = niceStep((hi - lo) / 5);
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  const y = (v) => padT + (hi - v) / (hi - lo) * ph;

  // Gitter + Achse
  g.font = '12px Inter, sans-serif'; g.textBaseline = 'middle';
  for (let v = lo; v <= hi + 1e-9; v += step) {
    const yy = Math.round(y(v)) + .5;
    g.strokeStyle = LINE; g.lineWidth = 1; g.setLineDash([]);
    g.beginPath(); g.moveTo(padL, yy); g.lineTo(padL + pw, yy); g.stroke();
    g.fillStyle = SOFT; g.textAlign = 'left';
    g.fillText(eur(Math.round(v * 100) / 100), padL + pw + 10, yy);
  }
  // Null-Linie
  const y0 = Math.round(y(0)) + .5;
  g.strokeStyle = 'rgba(238,247,238,.35)'; g.setLineDash([4, 4]);
  g.beginPath(); g.moveTo(padL, y0); g.lineTo(padL + pw, y0); g.stroke(); g.setLineDash([]);

  if (!c.length) {
    g.fillStyle = SOFT; g.textAlign = 'center';
    g.fillText(pw < 420 ? 'Noch keine Einträge' : 'Noch keine Einträge – trag deinen ersten Gewinn oder Verlust ein.', padL + pw / 2, padT + ph / 2 - 20);
    return;
  }

  // Kerzen
  const slots = Math.max(c.length + 1, 8);
  const sw = pw / slots;
  const cw = Math.max(6, Math.min(34, sw * 0.58));
  const xs = (i) => padL + sw * (i + 0.5);

  // Verlaufslinie der Schlusskurse
  g.strokeStyle = 'rgba(238,247,238,.18)'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(padL, y(0));
  c.forEach((k, i) => g.lineTo(xs(i), y(k.close)));
  g.stroke();

  const labelEvery = Math.max(1, Math.ceil(50 / sw));
  c.forEach((k, i) => {
    const up = k.close >= k.open;
    const col = up ? NEON : RED;
    const x = xs(i);
    const top = y(Math.max(k.open, k.close)), bot = y(Math.min(k.open, k.close));
    const h = Math.max(2, bot - top);
    // Docht
    g.strokeStyle = col; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(x, top - 6); g.lineTo(x, top + h + 6); g.stroke();
    // Körper mit Glow
    g.shadowColor = col; g.shadowBlur = 14;
    g.fillStyle = col;
    roundRect(g, x - cw / 2, top, cw, h, 3); g.fill();
    g.shadowBlur = 0;
    chartBoxes.push({ x0: x - sw / 2, x1: x + sw / 2, k, x, top });
    if (i % labelEvery === 0 || i === c.length - 1) {
      g.fillStyle = SOFT; g.textAlign = 'center';
      g.fillText(fmtShort(k.date), x, H - padB / 2 + 2);
    }
  });

  // Aktueller Stand als Preisschild rechts
  const last = c[c.length - 1];
  const ly = y(last.close);
  const col = last.close >= 0 ? NEON : RED;
  g.strokeStyle = col; g.setLineDash([2, 3]); g.lineWidth = 1;
  g.beginPath(); g.moveTo(xs(c.length - 1) + cw / 2 + 4, ly); g.lineTo(padL + pw, ly); g.stroke(); g.setLineDash([]);
  g.fillStyle = col;
  roundRect(g, padL + pw + 4, ly - 11, padR - 8, 22, 6); g.fill();
  g.fillStyle = '#031006'; g.font = '700 12px Inter, sans-serif'; g.textAlign = 'center';
  g.fillText(eur(last.close), padL + pw + 4 + (padR - 8) / 2, ly + 1);
}
function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
function roundRect(g, x, y, w, h, r) {
  r = Math.min(r, h / 2, w / 2);
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
$('#chart').addEventListener('mousemove', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  const mx = e.clientX - r.left;
  const hit = chartBoxes.find((b) => mx >= b.x0 && mx <= b.x1);
  const tip = $('#tip');
  if (!hit) { tip.style.opacity = 0; return; }
  const k = hit.k;
  tip.innerHTML = `<b>${esc(k.note || 'Eintrag')}</b><br>${fmtLong(k.date)}<br>
    <span style="color:${k.amount >= 0 ? 'var(--neon)' : 'var(--red)'};font-weight:700">${eur(k.amount, true)}</span> · Stand ${eur(k.close)}`;
  tip.style.opacity = 1;
  const tw = tip.offsetWidth;
  tip.style.left = Math.min(Math.max(hit.x - tw / 2, 0), r.width - tw) + 'px';
  tip.style.top = Math.max(hit.top - tip.offsetHeight - 14, 0) + 'px';
});
$('#chart').addEventListener('mouseleave', () => { $('#tip').style.opacity = 0; });
new ResizeObserver(() => drawChart()).observe($('.chart-wrap'));

/* --- Next Steps --- */
function renderSteps() {
  const list = [...D.steps].sort((a, b) => a.done - b.done);
  $('#steps').innerHTML = list.length
    ? list.map((s) => `<li class="${s.done ? 'done' : ''}" data-id="${s.id}">
        <button class="check" data-toggle title="Erledigt"></button><span>${esc(s.text)}</span>
        <button class="x" data-del title="Löschen">×</button></li>`).join('')
    : '<li class="empty" style="background:none;border:0">Alles erledigt. Stark!</li>';
  const left = D.steps.filter((s) => !s.done).length;
  $('#steps-left').textContent = left ? `${left} offen` : '';
}
$('#f-step').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = e.target.text.value.trim(); if (!v) return;
  D.steps.push({ id: uid(), text: v, done: false, created: new Date().toISOString() });
  e.target.text.value = '';
  persist(); renderSteps(); renderStats();
});
$('#steps').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-id]'); if (!li) return;
  const s = D.steps.find((x) => x.id === li.dataset.id);
  if (e.target.closest('[data-toggle]')) s.done = !s.done;
  else if (e.target.closest('[data-del]')) D.steps = D.steps.filter((x) => x !== s);
  else return;
  persist(); renderSteps(); renderStats();
});

function evItem(ev, showDate = true) {
  return `<li class="p${ev.prio}" data-ev="${ev.id}">
    <div class="when">${showDate ? `<b>${fmtShort(ev.date)}</b>` : ''}${ev.time || 'ganztägig'}</div>
    <div class="what"><b>${esc(ev.name)}</b>${ev.desc ? `<p>${esc(ev.desc)}</p>` : ''}</div>
    <span class="tag p${ev.prio}">${PRIO[ev.prio]}</span></li>`;
}
const sortEv = (a, b) => (a.date + (a.time || '00:00')).localeCompare(b.date + (b.time || '00:00'));
function upcoming() { const t = todayIso(); return D.events.filter((e) => e.date >= t).sort(sortEv); }

function renderHome() {
  $('#today').textContent = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  renderStats(); renderLedger(); renderSteps(); drawChart();
  const up = upcoming().slice(0, 4);
  $('#home-events').innerHTML = up.length ? up.map((e) => evItem(e)).join('') : '<li class="empty" style="background:none;border:0;cursor:default">Keine Termine geplant.</li>';
  $('#cnt-saves').textContent = D.saves.length || '';
}

/* ================= WORK TIME ================= */
let wv = null;
let current = null; // { name, url }
function startUrl() {
  return 'https://www.google.com/maps/search/' + encodeURIComponent(D.settings.startPlace || 'Merzenich') + '?hl=de';
}
function ensureMap() {
  if (wv) return;
  const holder = $('#mapholder');
  if (!API.isDesktop) {
    holder.innerHTML = '<div class="nomap">Google Maps läuft nur in der PC-App.</div>';
    wv = 'none';
    return;
  }
  wv = document.createElement('webview');
  wv.setAttribute('partition', 'persist:maps');
  wv.setAttribute('allowpopups', '');
  wv.src = startUrl();
  holder.appendChild(wv);
  const update = () => onMapUrl(wv.getURL(), wv.getTitle());
  wv.addEventListener('did-navigate', update);
  wv.addEventListener('did-navigate-in-page', update);
  wv.addEventListener('page-title-updated', update);
  wv.addEventListener('dom-ready', update);
}
function placeFromUrl(url, title) {
  const m = /\/maps\/place\/([^/@?]+)/.exec(url || '');
  if (!m) return null;
  let name = decodeURIComponent(m[1].replace(/\+/g, ' '));
  if (title && / - Google Maps$/.test(title)) name = title.replace(/ - Google Maps$/, '');
  return { name, url };
}
function onMapUrl(url, title) {
  current = placeFromUrl(url, title);
  $('#place-name').textContent = current ? current.name : 'Kein Laden ausgewählt';
  $('#place-url').textContent = current ? current.url : 'Klick auf der Karte auf ein Unternehmen – dann erscheint hier sein Link.';
  $('#linkbar').classList.toggle('has', !!current);
  $('#btn-copy').disabled = !current;
  $('#btn-dots').disabled = !current;
  if (!current) $('#dots-menu').classList.remove('open');
}
$('#wv-back').onclick = () => wv?.canGoBack?.() && wv.goBack();
$('#wv-fwd').onclick = () => wv?.canGoForward?.() && wv.goForward();
$('#wv-reload').onclick = () => wv?.reload?.();
$('#wv-home').onclick = () => wv?.loadURL?.(startUrl());
$('#btn-copy').onclick = async () => { if (!current) return; await API.copy(current.url); toast('Link kopiert'); };
$('#btn-dots').onclick = (e) => { e.stopPropagation(); $('#dots-menu').classList.toggle('open'); };
document.addEventListener('click', (e) => { if (!e.target.closest('.menuwrap')) $('#dots-menu').classList.remove('open'); });
$('#dots-menu').addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act || !current) return;
  $('#dots-menu').classList.remove('open');
  const s = savePlace(current, act === 'save');
  if (act === 'demo') requestDemo(s);
});

function savePlace(p, announce) {
  const key = (u) => (/\/maps\/place\/([^/@?]+)/.exec(u) || [])[1] || u;
  let s = D.saves.find((x) => key(x.url) === key(p.url));
  if (s) { if (announce) toast(`„${s.name}“ ist schon gespeichert`); return s; }
  s = { id: uid(), name: p.name, url: p.url, created: new Date().toISOString(), status: 'neu' };
  D.saves.unshift(s);
  persist(); renderSaves(); renderStats();
  $('#cnt-saves').textContent = D.saves.length;
  if (announce) toast(`„${s.name}“ gespeichert`);
  return s;
}

function buildPrompt(s) {
  const task = (D.settings.promptTemplate || '')
    .replaceAll('{name}', s.name).replaceAll('{link}', s.url).replaceAll('{folder}', D.settings.demosFolder);
  return (
    'Auftrag aus der NextDoorWeb-App.\n\n' +
    'Schritt 1: Suche mit list_groups die Seitenleisten-Gruppe „HIGH TICKETTTT“ (gibt es sie nicht, lege sie mit create_group an) ' +
    'und verschiebe diesen Chat mit move_sessions (session_ids: ["self"]) dorthin. Benenne den Chat mit set_session_title in „Demo: ' + s.name + '“ um.\n\n' +
    'Schritt 2: ' + task + '\n\n' +
    'Schritt 3: Wenn die Demo fertig ist, melde sie mit dem Tool add_demo vom MCP-Server „nextdoorweb“ an ' +
    '(file_path: Pfad zur fertigen HTML-Datei, save_id: "' + s.id + '").'
  );
}
let demoBusy = false;
async function requestDemo(s) {
  const prompt = buildPrompt(s);
  if (!API.startClaude) {
    await API.copy(prompt);
    toast('Prompt kopiert – in Claude einfügen');
    return;
  }
  if (demoBusy) { toast('Claude wird gerade schon gestartet …'); return; }
  demoBusy = true;
  toast(`Claude wird für „${s.name}“ gestartet … bitte kurz nichts anklicken`);
  const res = await API.startClaude(prompt, D.settings.claudeFolder || D.settings.demosFolder);
  demoBusy = false;
  if (res.ok) {
    if (s.status === 'neu') s.status = 'angefragt';
    persist(); renderSaves();
    toast(`Neuer Claude-Chat baut jetzt die Demo für „${s.name}“`);
  } else {
    await API.copy(prompt);
    toast('Auto-Start hat nicht geklappt – Prompt ist kopiert, einfach in Claude einfügen');
    console.warn('Klick-Helfer:', res.error);
  }
}

/* ================= SAVES ================= */
const STATUS = { neu: 'Neu', angefragt: 'Demo angefragt', fertig: 'Demo fertig' };
function renderSaves() {
  const q = $('#saves-search').value.trim().toLowerCase();
  const list = D.saves.filter((s) => !q || s.name.toLowerCase().includes(q));
  $('#saves').innerHTML = list.length
    ? list.map((s) => `<div class="item" data-id="${s.id}">
        <div class="meta"><button class="status ${s.status}" data-status title="Status ändern">${STATUS[s.status]}</button>
          <span>gespeichert am ${new Date(s.created).toLocaleDateString('de-DE')}</span></div>
        <h3>${esc(s.name)}</h3>
        <div class="url" title="${esc(s.url)}">${esc(s.url)}</div>
        <div class="acts">
          <button class="btn sm ghost pc-only" data-open>In Work Time öffnen</button>
          <button class="btn sm ghost" data-copy>Link kopieren</button>
          ${s.demoFile ? '<button class="btn sm pc-only" data-showdemo>Demo öffnen</button>' : '<button class="btn sm pc-only" data-demo>Demo bauen</button>'}
          <div class="grow"></div>
          <button class="x" data-del title="Löschen">×</button>
        </div></div>`).join('')
    : `<div class="bigempty">${q ? 'Nichts gefunden.' : 'Noch keine Saves. Geh auf <b>Work Time</b>, klick einen Laden an und wähle im ⋮-Menü „Speichern“.'}</div>`;
}
$('#saves-search').addEventListener('input', renderSaves);
$('#saves').addEventListener('click', async (e) => {
  const card = e.target.closest('.item'); if (!card) return;
  const s = D.saves.find((x) => x.id === card.dataset.id);
  if (e.target.closest('[data-open]')) { go('work'); if (wv && wv !== 'none') wv.loadURL(s.url); }
  else if (e.target.closest('[data-copy]')) { await API.copy(s.url); toast('Link kopiert'); }
  else if (e.target.closest('[data-demo]')) requestDemo(s);
  else if (e.target.closest('[data-showdemo]')) API.openDemo(s.demoFile);
  else if (e.target.closest('[data-status]')) {
    const keys = Object.keys(STATUS); s.status = keys[(keys.indexOf(s.status) + 1) % keys.length];
    persist(); renderSaves();
  } else if (e.target.closest('[data-del]')) {
    if (!confirm(`„${s.name}“ aus den Saves löschen?`)) return;
    D.saves = D.saves.filter((x) => x !== s); persist(); renderSaves(); renderStats();
    $('#cnt-saves').textContent = D.saves.length || '';
  }
});

/* ================= DEMOS ================= */
let demoList = [];
async function renderDemos() {
  const res = await API.listDemos(D.settings.demosFolder);
  demoList = res.demos;
  $('#demos-path').textContent = '📁 ' + res.folder + (res.exists ? '' : '  (Ordner gibt es noch nicht)');
  $('#cnt-demos').textContent = demoList.length || '';
  const fileUrl = (p) => 'file:///' + encodeURI(p.replace(/\\/g, '/')).replace(/#/g, '%23');
  $('#demos').innerHTML = demoList.length
    ? demoList.map((d, i) => `<div class="item" data-i="${i}">
        <div class="thumb"><iframe src="${esc(d.url || fileUrl(d.file))}" loading="lazy" sandbox="allow-same-origin" tabindex="-1"></iframe></div>
        <h3>${esc(prettyName(d.name))}</h3>
        <div class="meta">${d.modified ? new Date(d.modified).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) + ' · ' : ''}${Math.max(1, Math.round((d.size || 0) / 1024))} KB</div>
        <div class="acts"><button class="btn sm" data-open>Öffnen</button><button class="btn sm ghost pc-only" data-show>Im Ordner zeigen</button></div>
      </div>`).join('')
    : `<div class="bigempty">${API.isDesktop ? 'Noch keine Demos im Ordner.' : 'Noch keine Demos auf diesem Gerät. Melde dich unter <b>Einstellungen</b> an – dann werden alle Demos geladen und sind danach auch offline da.'}</div>`;
}
const prettyName = (n) => n.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
$('#demos').addEventListener('click', (e) => {
  const card = e.target.closest('.item'); if (!card) return;
  const d = demoList[card.dataset.i];
  if (e.target.closest('[data-show]')) API.showFile(d.file);
  else if (API.isDesktop) API.openDemo(d.file);
  else openDemoOverlay(d.url);
});
// Handy/iPad: Demo im Vollbild über der App zeigen
function openDemoOverlay(url) {
  const ov = $('#demo-overlay');
  $('#demo-frame').src = url;
  ov.hidden = false;
}
$('#demo-close').onclick = () => { $('#demo-overlay').hidden = true; $('#demo-frame').src = 'about:blank'; };
$('#demos-refresh').onclick = async () => {
  if (SYNC?.configured && await SYNC.user()) { await runSync(true); }
  renderDemos(); toast('Demos aktualisiert');
};
$('#demos-folder').onclick = () => API.openFolder(D.settings.demosFolder);

/* ================= KALENDER ================= */
let calMonth = new Date(); calMonth.setDate(1);
let selDay = todayIso();
let showAll = false;

function renderCal() {
  const y = calMonth.getFullYear(), m = calMonth.getMonth();
  $('#cal-title').textContent = calMonth.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  const first = new Date(y, m, 1);
  const start = new Date(y, m, 1 - ((first.getDay() + 6) % 7));
  const t = todayIso();
  let html = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const iso = isoDay(d);
    const evs = D.events.filter((e) => e.date === iso).sort(sortEv);
    html += `<button class="day ${d.getMonth() !== m ? 'other' : ''} ${iso === t ? 'today' : ''} ${iso === selDay && !showAll ? 'sel' : ''}" data-day="${iso}">
      <span class="n">${d.getDate()}</span><span class="evdots">${evs.map((e) => `<i class="p${e.prio}"></i>`).join('')}</span></button>`;
  }
  $('#days').innerHTML = html;
  $('#cal-all').classList.toggle('on', showAll);
  $('#cal-all').textContent = showAll ? 'Tag anzeigen' : 'Termine anzeigen';

  if (showAll) {
    const up = upcoming();
    $('#day-title').textContent = 'Alle kommenden Termine';
    $('#day-events').innerHTML = up.length ? up.map((e) => evItem(e)).join('') : '<li class="empty" style="background:none;border:0;cursor:default">Keine kommenden Termine.</li>';
  } else {
    const evs = D.events.filter((e) => e.date === selDay).sort(sortEv);
    $('#day-title').textContent = fmtLong(selDay);
    $('#day-events').innerHTML = evs.length ? evs.map((e) => evItem(e, false)).join('') : '<li class="empty" style="background:none;border:0;cursor:default">Keine Termine an diesem Tag.</li>';
  }
}
$('#days').addEventListener('click', (e) => {
  const b = e.target.closest('[data-day]'); if (!b) return;
  if (selDay === b.dataset.day && !showAll) { openEvent(null, selDay); return; }
  selDay = b.dataset.day; showAll = false;
  const d = parseDay(selDay);
  if (d.getMonth() !== calMonth.getMonth()) calMonth = new Date(d.getFullYear(), d.getMonth(), 1);
  renderCal();
});
$('#cal-prev').onclick = () => { calMonth.setMonth(calMonth.getMonth() - 1); renderCal(); };
$('#cal-next').onclick = () => { calMonth.setMonth(calMonth.getMonth() + 1); renderCal(); };
$('#cal-today').onclick = () => { calMonth = new Date(); calMonth.setDate(1); selDay = todayIso(); showAll = false; renderCal(); };
$('#cal-all').onclick = () => { showAll = !showAll; renderCal(); };
$('#cal-add').onclick = () => openEvent(null, showAll ? todayIso() : selDay);
document.addEventListener('click', (e) => {
  const li = e.target.closest('[data-ev]'); if (!li) return;
  openEvent(D.events.find((x) => x.id === li.dataset.ev));
});

/* --- Termin-Fenster --- */
let editing = null, prio = 1;
function setPrio(p) { prio = p; $$('#seg-prio button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === p)); }
function openEvent(ev, date) {
  editing = ev || null;
  const f = $('#f-event');
  $('#ev-title').textContent = ev ? 'Termin bearbeiten' : 'Neuer Termin';
  f.name.value = ev?.name || '';
  f.date.value = ev?.date || date || todayIso();
  f.time.value = ev?.time || '';
  f.desc.value = ev?.desc || '';
  setPrio(ev?.prio || 1);
  $('#ev-del').style.display = ev ? '' : 'none';
  $('#modal').hidden = false;
  setTimeout(() => f.name.focus(), 30);
}
function closeEvent() { $('#modal').hidden = true; editing = null; }
$('#seg-prio').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setPrio(Number(b.dataset.v)); });
$('#ev-cancel').onclick = closeEvent;
$('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') closeEvent(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) closeEvent(); });
$('#ev-del').onclick = () => {
  if (!editing || !confirm(`Termin „${editing.name}“ löschen?`)) return;
  D.events = D.events.filter((x) => x !== editing);
  persist(); closeEvent(); renderCal(); renderHome();
};
$('#f-event').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const data = { name: f.name.value.trim(), date: f.date.value, time: f.time.value, desc: f.desc.value.trim(), prio };
  if (!data.name || !data.date) return;
  if (editing) Object.assign(editing, data);
  else D.events.push({ id: uid(), ...data });
  selDay = data.date;
  const d = parseDay(data.date); calMonth = new Date(d.getFullYear(), d.getMonth(), 1);
  persist(); closeEvent(); renderCal(); renderHome();
  toast('Termin gespeichert');
});

/* ================= EINSTELLUNGEN ================= */
function renderSettings() {
  const f = $('#f-settings');
  f.demosFolder.value = D.settings.demosFolder;
  f.claudeFolder.value = D.settings.claudeFolder || D.settings.demosFolder;
  f.startPlace.value = D.settings.startPlace;
  f.promptTemplate.value = D.settings.promptTemplate;
}
$('#pick-folder').onclick = async () => {
  const p = await API.pickFolder(D.settings.demosFolder);
  if (p) $('#f-settings').demosFolder.value = p;
};
$('#pick-claude').onclick = async () => {
  const p = await API.pickFolder($('#f-settings').claudeFolder.value);
  if (p) $('#f-settings').claudeFolder.value = p;
};
$('#f-settings').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const folderChanged = D.settings.demosFolder !== f.demosFolder.value;
  D.settings.demosFolder = f.demosFolder.value;
  D.settings.claudeFolder = f.claudeFolder.value;
  if (folderChanged) { API.watchDemos?.(D.settings.demosFolder); renderDemos(); }
  D.settings.startPlace = f.startPlace.value.trim() || 'Merzenich';
  D.settings.promptTemplate = f.promptTemplate.value;
  persist(); toast('Einstellungen gespeichert');
});

/* ================= SYNC (Supabase) ================= */
const SYNC = window.NDWSync ? new NDWSync.Sync(window.NDW_CONFIG) : null;
let syncing = false, syncAgain = false, syncTimer = null;

function setSyncStatus(state, text) {
  const el = $('#sync-status');
  el.className = 'syncstat ' + state;
  el.querySelector('span').textContent = text;
  $('#sync-info').textContent = text;
}
function scheduleSync(delay = 2500) {
  if (!SYNC?.configured || !D) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => runSync(), delay);
}
function rerenderAll() { renderHome(); renderSaves(); renderCal(); }

async function runSync(withDemos = true) {
  if (!SYNC?.configured) { setSyncStatus('off', 'Sync noch nicht eingerichtet'); return; }
  if (syncing) { syncAgain = true; return; }
  if (!(await SYNC.user())) { setSyncStatus('off', 'Nicht angemeldet'); renderLogin(); return; }
  if (!navigator.onLine) { setSyncStatus('off', 'Offline – Sync später'); return; }
  syncing = true;
  setSyncStatus('busy', 'Synchronisiere …');
  try {
    const r = await SYNC.syncItems(D);
    await API.save(D);
    if (r.pulled) rerenderAll();
    let demoMsg = '';
    if (withDemos) demoMsg = API.isDesktop ? await syncDemosDesktop() : await syncDemosDevice();
    const t = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    setSyncStatus('ok', `Synchron · ${t}${demoMsg ? ' · ' + demoMsg : ''}`);
  } catch (e) {
    console.warn('Sync-Fehler', e);
    setSyncStatus('err', 'Sync-Fehler: ' + (e.message || e));
  } finally {
    syncing = false;
    if (syncAgain) { syncAgain = false; scheduleSync(500); }
  }
}

// PC: neue/geänderte Demos hochladen, fehlende Demos (z. B. von Robin) herunterladen
async function syncDemosDesktop() {
  const local = (await API.listDemos(D.settings.demosFolder)).demos;
  const remote = await SYNC.remoteDemos();
  const byId = new Map(remote.map((r) => [r.id, r]));
  let up = 0, down = 0;
  for (const d of local) {
    const id = NDWSync.slug(d.name);
    const r = byId.get(id);
    const newer = !r || r.deleted || new Date(d.modified) - new Date(r.modified || 0) > 2000;
    if (!newer) continue;
    setSyncStatus('busy', `Lade Demo hoch: ${prettyName(d.name)} …`);
    const files = await API.readDemoFiles(d.file, D.settings.demosFolder);
    await SYNC.uploadDemo(id, d.name, files, d.modified, d.size);
    up++;
  }
  const localIds = new Set(local.map((d) => NDWSync.slug(d.name)));
  for (const r of remote) {
    if (r.deleted || localIds.has(r.id)) continue;
    setSyncStatus('busy', `Lade Demo herunter: ${prettyName(r.name)} …`);
    const files = [];
    for (const p of r.files) files.push({ path: p, data: new Uint8Array(await (await SYNC.downloadFile(r.id, p)).arrayBuffer()) });
    await API.writeDemo(D.settings.demosFolder, r.name, files, r.modified);
    down++;
  }
  if (down) renderDemos();
  return [up && `${up} Demo(s) hochgeladen`, down && `${down} Demo(s) geladen`].filter(Boolean).join(', ');
}

// Handy/iPad: Demos in den Offline-Speicher laden
async function syncDemosDevice() {
  if (!('caches' in window)) return '';
  const cache = await caches.open('ndw-demos');
  const meta = JSON.parse(localStorage.getItem(DEMO_META_KEY) || '{}');
  const remote = (await SYNC.remoteDemos()).filter((r) => !r.deleted);
  const fresh = [];
  for (const r of remote) {
    const m = meta[r.id];
    if (m && m.updated === r.updated_at) continue;
    setSyncStatus('busy', `Lade Demo: ${prettyName(r.name)} …`);
    for (const p of r.files) {
      const blob = await SYNC.downloadFile(r.id, p);
      await cache.put(new URL(`demo/${r.id}/${p}`, location.href).href,
        new Response(blob, { headers: { 'Content-Type': NDWSync.mime(p) } }));
    }
    meta[r.id] = { name: r.name, files: r.files, size: r.size, modified: r.modified, updated: r.updated_at };
    localStorage.setItem(DEMO_META_KEY, JSON.stringify(meta));
    fresh.push(r.id);
  }
  // online gelöschte Demos auch hier entfernen
  const active = new Set(remote.map((r) => r.id));
  for (const id of Object.keys(meta)) {
    if (active.has(id)) continue;
    for (const p of meta[id].files || []) await cache.delete(new URL(`demo/${id}/${p}`, location.href).href);
    delete meta[id];
  }
  localStorage.setItem(DEMO_META_KEY, JSON.stringify(meta));
  renderDemos();
  if (fresh.length) warmUp(fresh);
  return fresh.length ? `${fresh.length} neue Demo(s) offline gespeichert` : '';
}
// Neue Demos einmal unsichtbar öffnen, damit auch Schriften/Bilder aus dem Netz offline gespeichert werden
async function warmUp(ids) {
  for (const id of ids) {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;width:1200px;height:800px;left:-5000px;top:0;opacity:0;pointer-events:none';
    f.src = `demo/${id}/index.html`;
    document.body.appendChild(f);
    await new Promise((r) => setTimeout(r, 8000));
    f.remove();
  }
}

/* --- Anmelden --- */
async function renderLogin() {
  const box = $('#login-box');
  if (!SYNC?.configured) {
    box.innerHTML = '<p class="muted">Der Sync ist noch nicht eingerichtet (Supabase-Zugangsdaten fehlen in <code>config.js</code>).</p>';
    return;
  }
  const u = await SYNC.user();
  box.innerHTML = u
    ? `<p>Angemeldet als <b>${esc(u.email)}</b></p>
       <div class="row"><button class="btn sm" id="sync-now">Jetzt synchronisieren</button><button class="btn sm ghost" id="logout">Abmelden</button></div>`
    : `<form id="f-login" class="form">
         <label>E-Mail<input name="email" type="email" autocomplete="username" required></label>
         <label>Passwort<input name="password" type="password" autocomplete="current-password" required></label>
         <button class="btn" type="submit">Anmelden</button>
       </form>`;
}
$('#login-box').addEventListener('submit', async (e) => {
  if (e.target.id !== 'f-login') return;
  e.preventDefault();
  const f = e.target;
  try {
    setSyncStatus('busy', 'Melde an …');
    await SYNC.signIn(f.email.value.trim(), f.password.value);
    await renderLogin();
    toast('Angemeldet – synchronisiere …');
    runSync();
  } catch (err) {
    setSyncStatus('err', 'Anmeldung fehlgeschlagen');
    toast('Anmeldung fehlgeschlagen: ' + (err.message || err));
  }
});
$('#login-box').addEventListener('click', async (e) => {
  if (e.target.id === 'sync-now') runSync();
  if (e.target.id === 'logout') { await SYNC.signOut(); renderLogin(); setSyncStatus('off', 'Nicht angemeldet'); }
});

/* ================= START ================= */
(async function init() {
  D = await API.load();
  D.settings = D.settings || {};
  $('#f-income').date.value = todayIso();
  renderHome(); renderSaves(); renderCal();
  if (API.isDesktop) renderSettings();
  renderDemos();
  renderLogin();
  // Änderungen vom MCP-Server (Claude meldet fertige Demo) live übernehmen
  API.onDataChanged?.(async () => {
    D = await API.load();
    rerenderAll();
    toast('Neue Daten von Claude übernommen');
    scheduleSync();
  });
  API.onDemosChanged?.(() => { renderDemos(); scheduleSync(4000); });

  // Sync: beim Start, alle 60 Sekunden, beim Zurückkommen in die App und wenn wieder online
  if (SYNC?.configured) {
    runSync();
    setInterval(() => runSync(), 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) runSync(); });
    window.addEventListener('online', () => runSync());
  } else setSyncStatus('off', 'Sync noch nicht eingerichtet');

  // Handy/iPad: Offline-Modus (Service Worker)
  if (!API.isDesktop && 'serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service Worker:', e));
  }
})();
