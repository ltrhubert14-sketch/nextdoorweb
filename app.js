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
    load: async () => {
      const raw = localStorage.getItem(KEY);
      try { return JSON.parse(raw || 'null') || seed(); } catch { localStorage.setItem(KEY + '-defekt', raw); return seed(); } // Sync holt alles zurück
    },
    save: async (d) => { localStorage.setItem(KEY, JSON.stringify(d)); return true; },
    copy: async (t) => { await navigator.clipboard.writeText(t); return true; },
    listDemos: async () => ({
      folder: 'Auf diesem Gerät gespeichert (offline verfügbar)', exists: true,
      demos: Object.entries(demoMeta()).filter(([id]) => id !== 'index').map(([id, m]) => ({
        id, name: m.name, url: `demo/${id}/index.html`, modified: m.modified, size: m.size, category: m.category || null,
        pages: (m.pages || []).map((p) => ({ name: p.name, url: `demo/${id}/${p.path}`, modified: m.modified, size: 0 }))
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
  saveTimer = setTimeout(saveNow, 150);
  scheduleSync();
}
function saveNow() {
  clearTimeout(saveTimer); saveTimer = null;
  return API.save(D).catch((e) => toast('⚠ Speichern ging nicht: ' + (e.message || e)));
}
// App wird geschlossen oder weggewischt: letzte Änderung noch sichern
window.addEventListener('pagehide', () => { if (saveTimer) saveNow(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) saveNow(); });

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

// Bewusst gelöschte Einträge merken – nur die darf der Sync auch online löschen
function forget(kind, id) {
  D._sync = D._sync || {};
  D._sync.deleted = D._sync.deleted || {};
  D._sync.deleted[kind + ':' + id] = new Date().toISOString();
}

// Löschen mit „Rückgängig“ statt vorher nachzufragen
let undoTimer = null, undoFn = null;
function undoable(text, apply, revert, rerender) {
  apply(); persist(); rerender && rerender();
  undoFn = () => { revert(); persist(); rerender && rerender(); };
  $('#undo-text').textContent = text;
  $('#undo').hidden = false;
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => { $('#undo').hidden = true; undoFn = null; }, 7000);
}
document.addEventListener('click', (e) => {
  if (e.target.id !== 'undo-btn' || !undoFn) return;
  const f = undoFn; undoFn = null; $('#undo').hidden = true; clearTimeout(undoTimer); f();
  toast('Wiederhergestellt');
});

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
  if (page === 'saves') renderSaves();
  if (page === 'home') requestAnimationFrame(drawChart);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-page],[data-go]');
  if (b) go(b.dataset.page || b.dataset.go);
});

/* ================= HOME ================= */
// EÜR (Zuflussprinzip): Geld zählt erst, wenn es da ist. „offen“ = Rechnung/Abo noch nicht bezahlt.
const isPaid = (e) => e.status !== 'offen';
const bookDate = (e) => (isPaid(e) ? (e.paidDate || e.date) : e.date);
function sortedIncome() {
  return D.income.filter(isPaid).sort((a, b) => bookDate(a).localeCompare(bookDate(b)));
}
function balance() {
  return Math.round(D.income.filter(isPaid).reduce((s, e) => s + e.amount, 0) * 100) / 100;
}
// Pro Tag ein Punkt: vom Tag vor dem ersten Eintrag (Start bei 0 €) bis heute
function dailySeries() {
  const inc = sortedIncome();
  if (!inc.length) return [];
  const byDay = {};
  inc.forEach((e) => (byDay[bookDate(e)] = byDay[bookDate(e)] || []).push(e));
  const start = parseDay(bookDate(inc[0])); start.setDate(start.getDate() - 1);
  const lastEntry = parseDay(bookDate(inc[inc.length - 1]));
  const today = parseDay(todayIso());
  const end = lastEntry > today ? lastEntry : today;
  const out = [];
  let bal = 0;
  for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const iso = isoDay(d);
    const list = byDay[iso] || [];
    const open = bal;
    list.forEach((e) => { bal = Math.round((bal + e.amount) * 100) / 100; });
    out.push({ date: iso, open, close: bal, entries: list });
  }
  return out;
}

function renderStats() {
  const bal = balance();
  const paid = D.income.filter(isPaid);
  const plus = paid.filter((e) => e.amount > 0).reduce((s, e) => s + e.amount, 0);
  const minus = paid.filter((e) => e.amount < 0).reduce((s, e) => s + e.amount, 0);
  const offen = D.income.filter((e) => !isPaid(e) && e.amount > 0);
  const offenSum = offen.reduce((s, e) => s + e.amount, 0);
  const open = D.steps.filter((s) => !s.done).length;
  $('#stats').innerHTML = `
    <div class="stat"><div class="k">Kontostand</div><div class="v ${bal >= 0 ? 'up' : 'down'}">${eur(bal)}</div><div class="s">seit Start bei 0 € · nur bezahlt</div></div>
    <div class="stat"><div class="k">Einnahmen</div><div class="v">${eur(plus)}</div><div class="s">${paid.filter((e) => e.amount > 0).length} bezahlt${offen.length ? ` · <b style="color:var(--yellow)">${eur(offenSum)} offen</b>` : ''}</div></div>
    <div class="stat"><div class="k">Ausgaben</div><div class="v">${eur(Math.abs(minus))}</div><div class="s">${paid.filter((e) => e.amount < 0).length} Posten</div></div>
    <div class="stat"><div class="k">Pipeline</div><div class="v">${D.saves.length}</div><div class="s">Saves · ${open} offene Steps</div></div>`;
}

function renderLedger() {
  // offene Posten oben, danach nach Zahlungsdatum (neueste zuerst)
  const list = [...D.income].sort((a, b) => (isPaid(a) - isPaid(b)) || bookDate(b).localeCompare(bookDate(a)));
  $('#ledger').innerHTML = list.length
    ? list.map((e) => `
      <div class="li ${editingIncome === e.id ? 'editing' : ''} ${isPaid(e) ? '' : 'offen'}" data-edit-income="${e.id}" title="${isPaid(e) ? (e.paidDate && e.paidDate !== e.date ? `bezahlt am ${fmtShort(e.paidDate)} · ` : '') + 'Klicken zum Bearbeiten' : `offen seit ${fmtShort(e.date)} – zählt erst als Einnahme, wenn bezahlt`}">
        <span class="d">${fmtShort(bookDate(e))}</span>
        ${isPaid(e) ? '' : '<span class="st offen">offen</span>'}
        <span class="n" title="${esc(e.note)}">${esc(e.note || '—')}</span>
        ${e.kat ? `<span class="kat" title="${esc(e.kat)}">${esc(e.kat)}</span>` : ''}
        ${e.beleg || e.belegCloud ? `<button class="bel" data-beleg="${e.id}" title="Beleg öffnen">📎</button>` : ''}
        <span class="a ${e.amount >= 0 ? 'up' : 'down'}">${eur(e.amount, true)}</span>
        ${isPaid(e) ? '' : `<button class="paid" data-paid="${e.id}" title="Geld ist da – als bezahlt eintragen">✓ bezahlt</button>`}
        <button class="x" data-del-income="${e.id}" title="Löschen">×</button>
      </div>`).join('')
    : '<p class="empty">Noch keine Einträge.</p>';
}
const KAT_AUS = ['Hosting & Domains', 'Software & Abos', 'Werbung & Druck', 'Büromaterial & Porto', 'Telefon & Internet', 'Geräte bis 800 € netto (GWG)', 'Geräte über 800 € netto (Abschreibung)', 'Fahrtkosten', 'Fortbildung & Fachliteratur', 'Bank & Gebühren', 'Sonstiges'];
const KAT_EIN = ['Website-Erstellung', 'Betreuung (Abo)', 'Terminbuchung', 'Mehrarbeit', 'Sonstiges'];
// Formular passend zu Einnahme/Ausgabe: Kategorie, Beleg (Ausgabe), „noch offen“ (Einnahme)
function syncIncomeForm(kat) {
  const f = $('#f-income'); if (!f.kat) return;
  const list = incomeType === 'minus' ? KAT_AUS : KAT_EIN;
  const cur = kat !== undefined ? kat : f.kat.value;
  f.kat.innerHTML = `<option value="">${incomeType === 'minus' ? '— Kategorie wählen —' : '— keine —'}</option>` + list.map((k) => `<option ${k === cur ? 'selected' : ''}>${esc(k)}</option>`).join('');
  $('#income-beleg').hidden = incomeType !== 'minus';
  $('#income-open-row').hidden = incomeType !== 'plus';
  $('#beleg-name').textContent = f.dataset.beleg ? '📎 ' + f.dataset.beleg.split('/').pop() : 'Foto oder PDF der Rechnung/Quittung';
}

let editingIncome = null;
function setIncomeType(t, kat) {
  incomeType = t;
  $$('#seg-type button').forEach((x) => x.classList.toggle('on', x.dataset.v === t));
  syncIncomeForm(kat);
}
function stopEditIncome() {
  editingIncome = null;
  const f = $('#f-income');
  f.amount.value = ''; f.note.value = ''; f.date.value = todayIso();
  if (f.offen) f.offen.checked = false;
  delete f.dataset.beleg; delete f.dataset.belegCloud;
  syncIncomeForm('');
  f.querySelector('[type=submit]').textContent = 'Eintragen';
  $('#income-cancel').hidden = true;
  renderLedger();
}
$('#ledger').addEventListener('click', (e) => {
  const editId = !e.target.closest('[data-del-income],[data-paid],[data-beleg]') && e.target.closest('[data-edit-income]')?.dataset.editIncome;
  if (editId) {
    const it = D.income.find((x) => x.id === editId);
    const f = $('#f-income');
    editingIncome = it.id;
    if (it.beleg) f.dataset.beleg = it.beleg; else delete f.dataset.beleg;
    if (it.belegCloud) f.dataset.belegCloud = it.belegCloud; else delete f.dataset.belegCloud;
    if (f.offen) f.offen.checked = !isPaid(it);
    setIncomeType(it.amount >= 0 ? 'plus' : 'minus', it.kat || '');
    f.amount.value = String(Math.abs(it.amount)).replace('.', ',');
    f.note.value = it.note || '';
    f.date.value = bookDate(it);
    f.querySelector('[type=submit]').textContent = 'Änderung speichern';
    $('#income-cancel').hidden = false;
    renderLedger();
    f.amount.focus();
    return;
  }
  const id = e.target.closest('[data-del-income]')?.dataset.delIncome;
  if (!id) return;
  const item = D.income.find((x) => x.id === id);
  if (editingIncome === id) stopEditIncome();
  undoable(`„${item.note || 'Eintrag'}“ (${eur(item.amount, true)}) gelöscht`,
    () => { D.income = D.income.filter((x) => x.id !== id); forget('income', id); },
    () => { D.income.push(item); },
    () => renderHome());
});

let incomeType = 'plus';
$('#seg-type').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  incomeType = b.dataset.v;
  $$('#seg-type button').forEach((x) => x.classList.toggle('on', x === b));
  syncIncomeForm('');
});
$('#f-income').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const raw = f.amount.value.replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const val = Math.abs(parseFloat(raw));
  if (!isFinite(val) || val === 0) { toast('Bitte einen gültigen Betrag eingeben'); f.amount.focus(); return; }
  const amount = incomeType === 'plus' ? val : -val;
  const date = f.date.value || todayIso();
  const offen = incomeType === 'plus' && f.offen && f.offen.checked;
  const extra = { kat: (f.kat && f.kat.value) || undefined, beleg: incomeType === 'minus' ? (f.dataset.beleg || undefined) : undefined, belegCloud: incomeType === 'minus' ? (f.dataset.belegCloud || undefined) : undefined };
  if (incomeType === 'minus' && !extra.kat) { toast('Bitte eine Kategorie wählen (für die EÜR)'); f.kat.focus(); return; }
  if (editingIncome) {
    const it = D.income.find((x) => x.id === editingIncome);
    if (it) {
      Object.assign(it, { amount, note: f.note.value.trim() }, extra);
      if (offen) { it.status = 'offen'; it.date = date; delete it.paidDate; }
      else if (!isPaid(it)) { it.status = 'bezahlt'; it.paidDate = date; }
      else if (it.paidDate) it.paidDate = date; else it.date = date;
    }
    persist(); stopEditIncome(); renderHome();
    toast('Eintrag geändert');
    return;
  }
  D.income.push({ id: uid(), date, amount, note: f.note.value.trim(), status: offen ? 'offen' : 'bezahlt', paidDate: offen ? undefined : date, ...extra });
  persist();
  f.amount.value = ''; f.note.value = '';
  if (f.offen) f.offen.checked = false;
  delete f.dataset.beleg; delete f.dataset.belegCloud; syncIncomeForm('');
  renderHome();
  toast(offen ? `${eur(amount)} als offen eingetragen – zählt, sobald bezahlt` : amount > 0 ? `${eur(amount, true)} eingetragen – es geht nach oben!` : `${eur(amount)} als Ausgabe eingetragen`);
});

/* --- Einkommens-Skala: eine Linie, pro Tag ein Stück --- */
let chartPts = [];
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
  const FLAT = 'rgba(238,247,238,.55)';

  const days = dailySeries();
  const padL = 8, padR = 74, padT = 16, padB = 30;
  const pw = W - padL - padR, ph = H - padT - padB;
  chartPts = [];

  // Wertebereich (immer mit 0)
  let lo = 0, hi = 0;
  days.forEach((d) => { lo = Math.min(lo, d.close); hi = Math.max(hi, d.close); });
  if (hi === lo) { hi += 10; lo -= 10; }
  const span = hi - lo; hi += span * 0.15; lo -= span * 0.15;
  const step = niceStep((hi - lo) / 5);
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  const y = (v) => padT + (hi - v) / (hi - lo) * ph;

  // Gitter + Achse rechts
  g.font = '12px Inter, sans-serif'; g.textBaseline = 'middle';
  for (let v = lo; v <= hi + 1e-9; v += step) {
    const yy = Math.round(y(v)) + .5;
    g.strokeStyle = LINE; g.lineWidth = 1; g.setLineDash([]);
    g.beginPath(); g.moveTo(padL, yy); g.lineTo(padL + pw, yy); g.stroke();
    g.fillStyle = SOFT; g.textAlign = 'left';
    g.fillText(eur(Math.round(v * 100) / 100), padL + pw + 10, yy);
  }
  const y0 = Math.round(y(0)) + .5;
  g.strokeStyle = 'rgba(238,247,238,.3)'; g.setLineDash([4, 4]);
  g.beginPath(); g.moveTo(padL, y0); g.lineTo(padL + pw, y0); g.stroke(); g.setLineDash([]);

  if (!days.length) {
    g.fillStyle = SOFT; g.textAlign = 'center';
    g.fillText(pw < 420 ? 'Noch keine Einträge' : 'Noch keine Einträge – trag deinen ersten Gewinn oder Verlust ein.', padL + pw / 2, padT + ph / 2 - 20);
    return;
  }

  const n = days.length;
  const x = (i) => padL + 6 + (n === 1 ? pw / 2 : i * (pw - 12) / (n - 1));
  days.forEach((d, i) => chartPts.push({ x: x(i), y: y(d.close), d }));

  // Fläche unter der Linie (leicht grün über 0, rot unter 0)
  const grad = g.createLinearGradient(0, padT, 0, padT + ph);
  const zero = Math.min(1, Math.max(0, (y0 - padT) / ph));
  grad.addColorStop(0, 'rgba(57,255,106,.16)');
  grad.addColorStop(zero, 'rgba(57,255,106,.02)');
  grad.addColorStop(zero, 'rgba(255,59,92,.02)');
  grad.addColorStop(1, 'rgba(255,59,92,.16)');
  g.beginPath(); g.moveTo(chartPts[0].x, y0);
  chartPts.forEach((p) => g.lineTo(p.x, p.y));
  g.lineTo(chartPts[n - 1].x, y0); g.closePath();
  g.fillStyle = grad; g.fill();

  // Linie: jedes Tages-Stück einzeln eingefärbt
  g.lineWidth = 2.5; g.lineCap = 'round'; g.lineJoin = 'round';
  for (let i = 1; i < n; i++) {
    const a = chartPts[i - 1], b = chartPts[i];
    const col = b.d.close > a.d.close ? NEON : b.d.close < a.d.close ? RED : FLAT;
    g.strokeStyle = col;
    g.shadowColor = col === FLAT ? 'transparent' : col; g.shadowBlur = col === FLAT ? 0 : 10;
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
  }
  g.shadowBlur = 0;

  // Punkte an Tagen mit Einträgen
  chartPts.forEach((p) => {
    if (!p.d.entries.length) return;
    const col = p.d.close >= p.d.open ? NEON : RED;
    g.fillStyle = '#050605'; g.strokeStyle = col; g.lineWidth = 2;
    g.beginPath(); g.arc(p.x, p.y, 4, 0, Math.PI * 2); g.fill(); g.stroke();
  });

  // Datum unten (so viele, wie Platz ist)
  const every = Math.max(1, Math.ceil(54 / ((pw - 12) / Math.max(1, n - 1))));
  g.fillStyle = SOFT; g.font = '12px Inter, sans-serif'; g.textAlign = 'center';
  chartPts.forEach((p, i) => {
    if (i === n - 1 || (i % every === 0 && n - 1 - i >= every * 0.6)) g.fillText(p.d.date === todayIso() ? 'Heute' : fmtShort(p.d.date), p.x, H - padB / 2 + 2);
  });

  // Aktueller Stand als Schild rechts
  const last = chartPts[n - 1];
  const col = last.d.close >= 0 ? NEON : RED;
  g.strokeStyle = col; g.setLineDash([2, 3]); g.lineWidth = 1;
  g.beginPath(); g.moveTo(last.x + 6, last.y); g.lineTo(padL + pw, last.y); g.stroke(); g.setLineDash([]);
  g.fillStyle = col;
  roundRect(g, padL + pw + 4, last.y - 11, padR - 8, 22, 6); g.fill();
  g.fillStyle = '#031006'; g.font = '700 12px Inter, sans-serif'; g.textAlign = 'center';
  g.fillText(eur(last.d.close), padL + pw + 4 + (padR - 8) / 2, last.y + 1);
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
function chartHover(clientX) {
  const r = $('#chart').getBoundingClientRect();
  const mx = clientX - r.left;
  const tip = $('#tip');
  if (!chartPts.length) { tip.style.opacity = 0; return; }
  const p = chartPts.reduce((a, b) => (Math.abs(b.x - mx) < Math.abs(a.x - mx) ? b : a));
  const d = p.d;
  const diff = Math.round((d.close - d.open) * 100) / 100;
  tip.innerHTML = `<b>${fmtLong(d.date)}</b><br>` +
    (d.entries.length
      ? d.entries.map((e) => `${esc(e.note || 'Eintrag')}: <span style="color:${e.amount >= 0 ? 'var(--neon)' : 'var(--red)'};font-weight:700">${eur(e.amount, true)}</span>`).join('<br>')
      : '<span style="color:var(--soft)">Keine Einträge – Linie bleibt gerade</span>') +
    `<br>Stand: <b>${eur(d.close)}</b>${diff ? ` (${eur(diff, true)})` : ''}`;
  tip.style.opacity = 1;
  const tw = tip.offsetWidth;
  tip.style.left = Math.min(Math.max(p.x - tw / 2, 0), r.width - tw) + 'px';
  tip.style.top = Math.max(p.y - tip.offsetHeight - 16, 0) + 'px';
}
$('#chart').addEventListener('mousemove', (e) => chartHover(e.clientX));
$('#chart').addEventListener('touchstart', (e) => chartHover(e.touches[0].clientX), { passive: true });
$('#chart').addEventListener('mouseleave', () => { $('#tip').style.opacity = 0; });
new ResizeObserver(() => drawChart()).observe($('.chart-wrap'));

/* --- Next Steps: offene oben, max. 3 erledigte bleiben stehen --- */
const MAX_DONE = 3;
function renderSteps() {
  const open = D.steps.filter((s) => !s.done).sort((a, b) => String(a.created).localeCompare(String(b.created)));
  const done = D.steps.filter((s) => s.done).sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || '')));
  const item = (s) => `<li class="${s.done ? 'done' : ''}" data-id="${s.id}">
      <button class="check" data-toggle title="${s.done ? 'Wieder öffnen' : 'Als erledigt markieren'}"></button><span>${esc(s.text)}</span>
      ${s.done && s.doneAt ? `<em class="muted">${relDay(s.doneAt.slice(0, 10))}</em>` : ''}
      <button class="x" data-del title="Löschen">×</button></li>`;
  $('#steps').innerHTML = (open.length || done.length)
    ? open.map(item).join('') + done.map(item).join('')
    : '<li class="empty" style="background:none;border:0">Noch keine Steps – schreib oben rein, was als Nächstes ansteht.</li>';
  $('#steps-left').textContent = open.length ? `${open.length} offen` : (done.length ? 'alles erledigt 💪' : '');
}
function trimDone() {
  const done = D.steps.filter((s) => s.done).sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || '')));
  const drop = new Set(done.slice(MAX_DONE).map((s) => s.id));
  if (drop.size) { D.steps = D.steps.filter((s) => !drop.has(s.id)); drop.forEach((id) => forget('step', id)); }
}
$('#f-step').addEventListener('submit', (e) => {
  e.preventDefault();
  const inp = e.target.text;
  const v = inp.value.trim();
  if (!v) { inp.focus(); inp.classList.add('shake'); setTimeout(() => inp.classList.remove('shake'), 400); toast('Schreib zuerst rein, was der nächste Schritt ist'); return; }
  D.steps.push({ id: uid(), text: v, done: false, created: new Date().toISOString() });
  inp.value = '';
  persist(); renderSteps(); renderStats();
});
$('#steps').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-id]'); if (!li) return;
  const s = D.steps.find((x) => x.id === li.dataset.id);
  if (e.target.closest('[data-toggle]')) {
    s.done = !s.done;
    if (s.done) s.doneAt = new Date().toISOString(); else delete s.doneAt;
    trimDone();
  } else if (e.target.closest('[data-del]')) {
    undoable(`Step „${s.text}“ gelöscht`,
      () => { D.steps = D.steps.filter((x) => x !== s); forget('step', s.id); },
      () => { D.steps.push(s); },
      () => { renderSteps(); renderStats(); });
    return;
  } else return;
  persist(); renderSteps(); renderStats();
});

/* --- Termine --- */
function relDay(iso) {
  const diff = Math.round((parseDay(iso) - parseDay(todayIso())) / 864e5);
  if (diff === 0) return 'Heute';
  if (diff === 1) return 'Morgen';
  if (diff === -1) return 'Gestern';
  if (diff > 1 && diff < 7) return parseDay(iso).toLocaleDateString('de-DE', { weekday: 'long' });
  return parseDay(iso).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
}
function evItem(ev, showDate = true) {
  return `<li class="p${ev.prio}" data-ev="${ev.id}">
    <div class="when">${showDate ? `<b>${fmtShort(ev.date)}</b>` : ''}${ev.time || 'ganztägig'}</div>
    <div class="what"><b>${esc(ev.name)}</b>${ev.desc ? `<p>${esc(ev.desc)}</p>` : ''}</div>
    <span class="tag p${ev.prio}">${PRIO[ev.prio]}</span></li>`;
}
function evCard(ev) {
  return `<li class="evcard p${ev.prio}" data-ev="${ev.id}">
    <div class="evday">${relDay(ev.date)}${ev.time ? ` · ${ev.time} Uhr` : ''}</div>
    <b>${esc(ev.name)}</b>
    ${ev.desc ? `<p>${esc(ev.desc)}</p>` : ''}
    <span class="tag p${ev.prio}">${PRIO[ev.prio]}</span></li>`;
}
const sortEv = (a, b) => (a.date + (a.time || '00:00')).localeCompare(b.date + (b.time || '00:00'));
function upcoming() { const t = todayIso(); return D.events.filter((e) => e.date >= t).sort(sortEv); }

function renderHome() {
  $('#today').textContent = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  renderStats(); renderLedger(); renderSteps(); drawChart();
  const up = upcoming().slice(0, 4);
  $('#home-events').innerHTML = up.length ? up.map(evCard).join('') : '<li class="empty">Keine Termine geplant – trag mit „+ Termin“ euren nächsten ein.</li>';
  $('#cnt-saves').textContent = D.saves.length || '';
}
$('#home-add-event').onclick = () => openEvent(null, todayIso());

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
// Schnellsuche: Branchen in der Nähe des Start-Orts
const CATS = ['Friseure', 'Barbershops', 'Cafés', 'Restaurants', 'Bäckereien', 'Kosmetikstudios', 'Nagelstudios', 'Autowerkstätten', 'Handwerker', 'Fitnessstudios', 'Physiotherapie', 'Blumenläden'];
$('#cats').innerHTML = CATS.map((c) => `<button class="chip" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
$('#cats').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-cat]');
  if (!chip || !wv || wv === 'none') return;
  // nochmal auf die aktive Branche klicken = Filter aus, wieder alles zeigen
  if (chip.classList.contains('on')) {
    chip.classList.remove('on');
    wv.loadURL(startUrl());
    return;
  }
  const c = chip.dataset.cat;
  $$('#cats .chip').forEach((b) => b.classList.toggle('on', b === chip));
  wv.loadURL('https://www.google.com/maps/search/' + encodeURIComponent(`${c} in ${D.settings.startPlace || 'Merzenich'}`) + '?hl=de');
});
const placeKey = (u) => (/\/maps\/place\/([^/@?]+)/.exec(u || '') || [])[1] || u;
function findSave(p) { return p && D.saves.find((x) => placeKey(x.url) === placeKey(p.url) || x.name === p.name); }
function updatePlaceBadge() {
  const b = $('#place-badge');
  const s = findSave(current);
  if (!s) { b.hidden = true; return; }
  b.hidden = false;
  b.className = 'placebadge ' + s.status;
  b.textContent = (s.status === 'neu' ? '★ In Pipeline' : '● ' + (STATUS[s.status] || 'In der Pipeline')) + ' · Akte öffnen';
  b.dataset.id = s.id;
}
$('#place-badge').addEventListener('click', (e) => { e.stopPropagation(); const id = e.currentTarget.dataset.id; if (id) openAkte(id); });

function onMapUrl(url, title) {
  current = placeFromUrl(url, title);
  $('#place-name').textContent = current ? current.name : 'Kein Laden ausgewählt';
  $('#place-url').textContent = current ? current.url : 'Klick auf der Karte auf ein Unternehmen – dann erscheint hier sein Link.';
  updatePlaceBadge();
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
$('#btn-dots').onclick = (e) => {
  e.stopPropagation();
  // Menü passend zum Laden: gespeichert -> „Akte öffnen“, sonst -> „In Pipeline aufnehmen“
  const saved = !!findSave(current);
  $('#dots-menu [data-act="akte"]').hidden = !saved;
  $('#dots-menu [data-act="save"]').hidden = saved;
  $('#dots-menu').classList.toggle('open');
};
document.addEventListener('click', (e) => { if (!e.target.closest('.menuwrap')) $('#dots-menu').classList.remove('open'); });
$('#dots-menu').addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act || !current) return;
  $('#dots-menu').classList.remove('open');
  const existing = findSave(current);
  // Nur „In Pipeline aufnehmen“ speichert den Laden – alles andere geht auch ohne
  if (act === 'save') { savePlace(current, true); updatePlaceBadge(); return; }
  if (act === 'akte') { if (existing) fillFromMaps(existing).then(() => openAkte(existing.id)); return; }
  const s = existing || { id: null, name: current.name, url: current.url, status: null, transient: true };
  if (act === 'demo') requestDemo(s);
  if (act === 'mail') openMail(s, true);
});

// Branche, Website und Telefon aus der offenen Google-Maps-Seite übernehmen (nur leere Felder füllen)
async function fillFromMaps(s) {
  if (!wv || wv === 'none') return;
  try {
    const r = await wv.executeJavaScript(`({
      cat: (document.querySelector('button[jsaction*="category"]') || {}).textContent || '',
      web: (document.querySelector('a[data-item-id="authority"]') || {}).href || '',
      tel: ((document.querySelector('[data-item-id^="phone:tel:"]') || {}).dataset || {}).itemId || '',
      addr: (document.querySelector('button[data-item-id="address"]') || {}).textContent || ''
    })`);
    if (r.addr && !s.address) s.address = r.addr.replace(/[-]/g, '').trim();
    if (r.cat && !s.mapsCategory) s.mapsCategory = r.cat.trim();
    if (r.web && !s.website) s.website = r.web;
    if (r.tel && !s.phone) s.phone = r.tel.replace('phone:tel:', '');
    persist(); renderSaves();
  } catch {}
}

function fillMissing(s, m) {
  if (m.adresse && !s.address) s.address = m.adresse;
  if (m.kategorie && !s.mapsCategory) s.mapsCategory = m.kategorie.trim();
  if (m.website && !s.website) s.website = m.website;
  if (m.telefon && !s.phone) s.phone = m.telefon;
  persist();
}

function savePlace(p, announce) {
  const key = (u) => (/\/maps\/place\/([^/@?]+)/.exec(u) || [])[1] || u;
  let s = D.saves.find((x) => key(x.url) === key(p.url));
  if (s) { if (announce) toast(`„${s.name}“ ist schon gespeichert`); return s; }
  s = { id: uid(), name: p.name, url: p.url, created: new Date().toISOString(), status: 'neu' };
  D.saves.unshift(s);
  fillFromMaps(s);
  persist(); renderSaves(); renderStats();
  $('#cnt-saves').textContent = D.saves.length;
  if (announce) toast(`„${s.name}“ gespeichert`);
  return s;
}

// Alles aus dem Google-Maps-Profil lesen (Text, Bewertungen, Fotos). Öffnet dafür kurz den Laden in der Karte.
const MAPS_READ = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const q = (sel) => document.querySelector(sel);
  const main = q('div[role="main"]') || document.body;
  const o = {
    kategorie: (q('button[jsaction*="category"]') || {}).textContent || '',
    website: (q('a[data-item-id="authority"]') || {}).href || '',
    telefon: (((q('[data-item-id^="phone:tel:"]') || {}).dataset || {}).itemId || '').replace('phone:tel:', ''),
    adresse: ((q('button[data-item-id="address"]') || {}).textContent || '').replace(/[-]/g, '').trim(),
    bewertung: ((q('div.F7nice span[aria-hidden="true"]') || {}).textContent || '').trim(),
    anzahl: (((q('div.F7nice span[aria-label]') || {}).getAttribute || (() => ''))
      .call(q('div.F7nice span[aria-label]'), 'aria-label') || '').replace(/\\D/g, ''),
    oeffnungszeiten: (((q('[aria-label*="Öffnungszeiten"][aria-label*="Uhr"]') || q('table.eK4R0e')) || {}).getAttribute
      ? (q('[aria-label*="Öffnungszeiten"][aria-label*="Uhr"]') || {getAttribute: () => ''}).getAttribute('aria-label') : '') ||
      [...document.querySelectorAll('table.eK4R0e tr')].map((tr) => tr.innerText.replace(/\\s+/g, ' ').trim()).join('; '),
    text: (main.innerText || '').replace(/[-]/g, '').replace(/\\n{2,}/g, '\\n').slice(0, 6000),
    fotos: [], rezensionen: []
  };
  const addFotos = () => {
    for (const el of document.querySelectorAll('img, [style*="googleusercontent"]')) {
      const u = el.src || ((el.getAttribute('style') || '').match(/url\\(["']?(https:[^"')]+)/) || [])[1] || '';
      if (/googleusercontent\\.com\\/(p\\/|gps-cs|geougc)/.test(u) && !/\\/a-?\\//.test(u)) o.fotos.push(u);
    }
  };
  addFotos();
  // Rezensionen-Tab öffnen, ein paar Mal scrollen, Texte einsammeln, zurück zur Übersicht
  const tab = [...document.querySelectorAll('button[role="tab"]')].find((b) => /Rezension|Bewertung/i.test(b.getAttribute('aria-label') || b.textContent));
  if (tab) {
    tab.click(); await sleep(1800);
    for (let i = 0; i < 4; i++) {
      const box = [...document.querySelectorAll('div[tabindex="-1"]')].find((d) => d.scrollHeight > d.clientHeight + 50 && d.querySelector('.jftiEf'));
      for (const m of document.querySelectorAll('button.w8nwRe')) m.click(); // „Mehr“ aufklappen
      if (box) { box.scrollTop = box.scrollHeight; await sleep(1200); }
    }
    for (const r of document.querySelectorAll('.jftiEf')) {
      const t = (r.querySelector('.wiI7pd') || {}).textContent || '';
      if (t.trim().length < 25) continue;
      o.rezensionen.push({ autor: ((r.querySelector('.d4r55') || {}).textContent || '').trim(),
        sterne: ((r.querySelector('[role="img"][aria-label*="Stern"]') || {getAttribute: () => ''}).getAttribute('aria-label') || '').replace(/\\D.*$/, ''),
        text: t.trim().replace(/\\s+/g, ' ').slice(0, 600) });
    }
    addFotos();
    const back = [...document.querySelectorAll('button[role="tab"]')].find((b) => /Übersicht/i.test(b.getAttribute('aria-label') || b.textContent));
    if (back) back.click();
  }
  o.fotos = [...new Set(o.fotos.map((u) => u.replace(/=[^=\\/]*$/, '')))].slice(0, 20);
  o.rezensionen = o.rezensionen.filter((r) => !r.sterne || +r.sterne >= 4).slice(0, 12);
  return o;
})()`;
async function readMaps(s) {
  if (!API.isDesktop) return null;
  ensureMap();
  if (!wv || wv === 'none') return null;
  if (placeKey(wv.getURL ? wv.getURL() : '') !== placeKey(s.url)) {
    await new Promise((res) => { const done = () => { wv.removeEventListener('did-stop-loading', done); res(); }; wv.addEventListener('did-stop-loading', done); wv.loadURL(s.url); setTimeout(done, 15000); });
    await new Promise((r) => setTimeout(r, 3500));
  }
  try { return await wv.executeJavaScript(MAPS_READ); } catch (e) { console.warn('Maps lesen:', e); return null; }
}

// Namen der vorhandenen Demos, damit Claude sie NICHT als Vorlage nimmt
async function otherDemoNames() {
  try { const r = await API.listDemos(D.settings.demosFolder); return ((r && r.demos) || []).map((d) => d.name).filter(Boolean).slice(0, 30); } catch { return []; }
}

const PROMPT_HEAD = (s) => 'Auftrag aus der NextDoorWeb-App.\n\n' +
  'Schritt 1 (zuerst, bevor du mit der Demo anfängst): Lade per ToolSearch die Tools ' +
  'mcp__ccd_sidebar__list_groups, mcp__ccd_sidebar__create_group, mcp__ccd_sidebar__move_sessions und mcp__ccd_session_mgmt__set_session_title. ' +
  'Suche mit list_groups die Seitenleisten-Gruppe „HIGH TICKETTTT“ (gibt es sie nicht, lege sie mit create_group an) ' +
  'und verschiebe diesen Chat mit move_sessions (session_ids: ["self"], group_id: die id der Gruppe) dorthin. ' +
  'Benenne den Chat mit set_session_title (session_id: "self") in „Demo: ' + s.name.slice(0, 40) + '“ um.\n\n';

function buildPrompt(s, r, andere) {
  // Mit Recherche stehen die langen Regeln in auftrag.md im Demo-Ordner (der Start-Link darf nicht zu lang werden)
  if (r && r.auftrag) return PROMPT_HEAD(s) + 'Schritt 2: Demo-Website für „' + s.name + '“ bauen. Lies dazu zuerst die Datei „' + r.auftrag + '“ komplett und arbeite sie Schritt für Schritt ab. Die Regeln darin gelten immer.';
  return PROMPT_HEAD(s) + buildRules(s, r, andere || []);
}

function buildRules(s, r, andere) {
  const task = (D.settings.promptTemplate || '')
    .replaceAll('{name}', s.name).replaceAll('{link}', s.url).replaceAll('{folder}', D.settings.demosFolder)
    .replace(/Speichere sie als einzelne HTML-Datei[^.]*\./, '').trim();
  const ziel = r && r.dir ? r.dir : D.settings.demosFolder;
  return (
    'Schritt 2 – Skills laden: Rufe mit dem Skill-Tool nacheinander „frontend-design“ und „ui-ux-pro-max“ auf ' +
    '(bei ui-ux-pro-max mit der Branche suchen: passende Stile, Farbpaletten, Schriftpaare, GSAP-Presets). Folge deren Anleitungen.\n\n' +
    'Schritt 3 – Recherche lesen: ' + (r && r.file
      ? 'Die App hat schon alles gesammelt: Lies „' + r.file + '“ komplett (Google-Maps-Profil, echte Bewertungen, alte Website mit Inhaber, Team, Leistungen, Preisen, Farben) ' +
        'und schau dir die Fotos im Ordner „' + ziel + '\\bilder“ an. Fehlt etwas Wichtiges, öffne zusätzlich den Maps-Link und die alte Website selbst.'
      : 'Öffne den Google-Maps-Link und, falls vorhanden, die bestehende Website des Ladens und sammle alle Fakten (Inhaber, Team, Leistungen, Preise, Öffnungszeiten, echte Bewertungen, Fotos).') + '\n\n' +
    'Schritt 4 – Demo bauen: ' + task + '\n' +
    'Speichere die Demo als index.html im Ordner „' + ziel + '“ (Bilder in den Unterordner „bilder“, alles relativ verlinkt, damit es auch auf dem iPad läuft). ' +
    'Diese Regeln gelten immer:\n' +
    '- Eigener Aufbau, eigener Look, eigene Ideen passend zur Branche. Nie das Standard-Schema (Logo links, Menü, Knopf rechts, großer Text links im Hero). ' +
      (andere.length ? 'Diese Demos gibt es schon, nimm sie NICHT als Vorlage und kopiere weder Aufbau noch Farben noch Schriften: ' + andere.join(', ') + '. ' : '') + '\n' +
    '- Nur echte Fotos: zuerst die Fotos des Ladens (Ordner bilder: Google Maps, alte Website). Fehlt etwas, echte Fotos aus freien Bilddatenbanken (Unsplash, Pexels) passend zum Laden ' +
      '(z. B. Bau: echte Häuser, Dächer, Baustellen; Team: echte Menschen, die zum Namen und zur Branche passen). Keine Cartoons, keine Illustrationen, keine Icons statt Fotos, nichts, was nach KI aussieht. ' +
      'Heruntergeladene Bilder in „bilder“ speichern, nicht verlinken.\n' +
    '- Fakten aus der Recherche übernehmen, nichts erfinden (Name, Adresse, Telefon, Öffnungszeiten, Preise, Leistungen). Echte Bewertungen wörtlich zitieren; nur wenn es keine gibt, Beispiele, die als „Beispiel“ markiert sind.\n' +
    '- Verkaufsstark: klarer Aufruf zum Handeln (Anrufen, WhatsApp, Termin), Vertrauen (Bewertungen, Jahre, Team), schnell erfassbar. Muss auf Handy und iPad perfekt aussehen.\n' +
    '- Im Head <meta name="robots" content="noindex">. Unten im Footer klein: „Konzept-Entwurf von NextDoorWeb“, und falls Beispielbilder/-texte drin sind, dass es Beispiele sind.\n' +
    '- Zum Schluss mit dem Skill „web-design-guidelines“ die Seite prüfen und gefundene Fehler beheben. Danach die Seite im Browser auf Handy- und Desktop-Breite ansehen.\n\n' +
    'Schritt 5 – NOCH NICHT hochladen, erst fragen: Die Demo ist bis zur Freigabe nur auf diesem PC (die App zeigt sie noch nicht). ' +
    'Wenn die erste Version fertig ist, schreib kurz, was du gebaut hast, gib den Pfad zur index.html als Link zum Ansehen und frag: ' +
    '„Erste Demo ist fertig. Soll ich sie in die App hochladen, oder willst du noch etwas ändern?“ Dann warten. ' +
    'Rufe add_demo NICHT auf, bevor der Nutzer ausdrücklich Ja/hochladen sagt. Will er Änderungen, setze sie um und frag danach wieder.\n\n' +
    'Schritt 6 – Nach dem Ja: Melde die Demo mit dem Tool add_demo vom MCP-Server „nextdoorweb“ an ' +
    '(file_path: Pfad zur fertigen index.html' + (s.id ? ', save_id: "' + s.id + '"' : '') + '). ' +
    'Ändert ihr danach noch etwas an der Demo, rufe add_demo nach jeder Änderung nochmal mit denselben Angaben auf, damit die App und der andere PC die neue Version bekommen.'
  );
}
let demoBusy = false;
async function requestDemo(s) {
  if (demoBusy) { toast('Claude wird gerade schon gestartet …'); return; }
  let research = null;
  if (API.prepareDemo) {
    demoBusy = true;
    toast(`Sammle Infos zu „${s.name}“: Google Maps, alte Website, Fotos … (dauert ca. 30 Sek.)`);
    const maps = await readMaps(s);
    if (maps) fillMissing(s, maps);
    const andere = await otherDemoNames();
    const slug = s.name.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'demo';
    const dir = D.settings.demosFolder + '\\' + slug;
    const auftrag = '# Auftrag: Demo-Website für ' + s.name + '\n\nGoogle-Maps-Link: ' + s.url + '\n\n' +
      buildRules(s, { dir, file: dir + '\\recherche.md' }, andere.filter((n) => n !== slug)).replace(/\n/g, '\n\n');
    const res = await API.prepareDemo({ name: s.name, mapsUrl: s.url, folder: D.settings.demosFolder, maps: maps || { website: s.website }, auftrag });
    demoBusy = false;
    if (res && res.ok) { research = res.data; toast(`Recherche fertig: ${research.fotos} Fotos${research.website ? ', alte Website ausgelesen' : ''}`); }
    else console.warn('Recherche:', res && res.error);
  }
  const prompt = buildPrompt(s, research, research ? [] : await otherDemoNames());
  if (!API.startClaude) {
    await API.copy(prompt);
    toast('Prompt kopiert – in Claude einfügen');
    return;
  }
  demoBusy = true;
  toast(`Claude wird für „${s.name}“ gestartet … bitte kurz nichts anklicken`);
  const res = await API.startClaude(prompt, D.settings.claudeFolder || D.settings.demosFolder);
  demoBusy = false;
  if (res.ok) {
    if (s.status === 'neu') setStatus(s, 'angefragt');
    persist(); renderSaves();
    toast(`Neuer Claude-Chat baut jetzt die Demo für „${s.name}“`);
  } else {
    await API.copy(prompt);
    toast('Auto-Start hat nicht geklappt – Prompt ist kopiert, einfach in Claude einfügen');
    console.warn('Klick-Helfer:', res.error);
  }
}

/* ================= PIPELINE (früher „Saves“) ================= */
const STAGES = [
  ['neu', 'Gefunden', 'Laden gespeichert'],
  ['angefragt', 'Demo in Arbeit', 'Claude baut die Demo'],
  ['fertig', 'Demo fertig', 'bereit zum Zeigen'],
  ['kontakt', 'Besucht / Angerufen', 'Demo gezeigt'],
  ['angebot', 'Angebot raus', 'wartet auf Antwort'],
  ['kunde', 'Kunde ✔', 'zahlt'],
  ['verloren', 'Kein Interesse', 'abgehakt']
];
const STATUS = Object.fromEntries(STAGES.map(([k, l]) => [k, l]));
const STAGE_ORDER = Object.fromEntries(STAGES.map(([k], i) => [k, i]));
const PACKAGES = { basis: ['Basis', 20], standard: ['Standard', 30], premium: ['Premium', 50], individuell: ['Individuell', null] };

function setStatus(s, st) {
  if (!s || s.status === st) return;
  const from = s.status;
  s.status = st;
  s.history = [...(s.history || []), { t: new Date().toISOString(), from, to: st }];
  persist(); renderSaves(); renderStats();
  if (typeof onStatusChanged === 'function') onStatusChanged(s, from, st);
}
function nextEventFor(s) {
  const t = todayIso();
  return D.events.filter((e) => e.saveId === s.id && e.date >= t).sort(sortEv)[0] || null;
}
function saveCard(s) {
  const ev = nextEventFor(s);
  const pk = PACKAGES[s.package];
  const cat = s.mapsCategory || (CAT_LABEL[guessCat(s.name)] || '');
  return `<div class="pcard" data-id="${s.id}" draggable="${API.isDesktop}">
    <div class="pc-top"><b>${esc(s.name)}</b></div>
    ${cat ? `<div class="pc-cat">${esc(cat)}</div>` : ''}
    <div class="pc-tags">
      ${demoIdOf(s) ? '<span class="tg ok">Demo ✔</span>' : ''}
      ${s.email || s.mailDraftAt ? '<span class="tg">✉ Mail</span>' : ''}
      ${ev ? `<span class="tg warn">📅 ${relDay(ev.date)}${ev.time ? ' ' + ev.time : ''}</span>` : ''}
      ${pk ? `<span class="tg">${pk[0]}${pk[1] ? ' · ' + pk[1] + ' €' : ''}</span>` : ''}
      ${s.notes ? '<span class="tg">📝</span>' : ''}
    </div>
  </div>`;
}
function renderSaves() {
  updatePlaceBadge();
  $('#cnt-saves').textContent = D.saves.filter((s) => !['kunde', 'verloren'].includes(s.status)).length || '';
  const q = $('#saves-search').value.trim().toLowerCase();
  const showLost = $('#show-lost').checked;
  const list = D.saves.filter((s) => !q || s.name.toLowerCase().includes(q) || (s.notes || '').toLowerCase().includes(q));
  if (!D.saves.length) {
    $('#saves').innerHTML = `<div class="bigempty">Noch keine Läden in der Pipeline.<br><br>
      ${API.isDesktop ? '<button class="btn" data-go="work">Zu Work Time – Läden finden</button>' : 'Speichert am PC in Work Time Läden – sie erscheinen dann hier.'}</div>`;
    return;
  }
  $('#saves').innerHTML = STAGES.filter(([k]) => showLost || k !== 'verloren').map(([k, label, sub]) => {
    const items = list.filter((s) => (s.status || 'neu') === k);
    return `<div class="col" data-stage="${k}">
      <div class="col-h"><b>${label}</b><span>${items.length}</span></div>
      <div class="col-sub muted">${sub}</div>
      <div class="col-b">${items.map(saveCard).join('') || '<div class="col-empty">–</div>'}</div>
    </div>`;
  }).join('');
}
$('#saves-search').addEventListener('input', renderSaves);
$('#show-lost').addEventListener('change', renderSaves);
$('#saves').addEventListener('click', (e) => {
  const c = e.target.closest('.pcard'); if (!c) return;
  if (typeof openAkte === 'function') openAkte(c.dataset.id);
});
// Ziehen & Ablegen (PC)
let dragId = null;
$('#saves').addEventListener('dragstart', (e) => {
  const c = e.target.closest('.pcard'); if (!c) return;
  dragId = c.dataset.id; c.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
});
$('#saves').addEventListener('dragend', (e) => { e.target.closest('.pcard')?.classList.remove('dragging'); $$('.col.over').forEach((x) => x.classList.remove('over')); });
$('#saves').addEventListener('dragover', (e) => {
  const col = e.target.closest('.col'); if (!col || !dragId) return;
  e.preventDefault();
  $$('.col.over').forEach((x) => x !== col && x.classList.remove('over'));
  col.classList.add('over');
});
$('#saves').addEventListener('drop', (e) => {
  const col = e.target.closest('.col'); if (!col || !dragId) return;
  e.preventDefault();
  const s = D.saves.find((x) => x.id === dragId);
  dragId = null;
  setStatus(s, col.dataset.stage);
});

/* ================= DEMOS ================= */
/* --- Kategorien (Branchen) --- */
const DEMO_CATS = [
  ['barbershops', 'Barbershops', /barber/],
  ['friseure', 'Friseure', /fris(eu|ö|oe)r|hair|coiffeur|haar|salon/],
  ['restaurants', 'Restaurants', /restaurant|pizz|grill|kebab|d(ö|oe)ner|sushi|bistro|imbiss|trattoria|ristorante|burger|steak|asia|gastst(ä|ae)tte|brauhaus/],
  ['cafes', 'Cafés & Bars', /caf(e|é)|kaffee|coffee|r(oe|ö)st|\bbar\b|bar$|lounge|shisha(?!.*(shop|laden|tabak))|eis(diele|caf)/],
  ['baeckereien', 'Bäckereien', /b(ä|ae)cker|bakery|konditor/],
  ['kosmetik', 'Kosmetik & Nägel', /kosmetik|beauty|nagel|n(ä|ae)gel|nail|wax|lash|massage|spa\b|tattoo/],
  ['werkstaetten', 'Werkstätten & Fahrrad', /werkstatt|kfz|autohaus|\bauto|reifen|fahrrad|\brad|bike/],
  ['handwerk', 'Handwerk', /handwerk|maler|elektr|sanit(ä|ae)r|dach|tischler|schreiner|fliesen|garten|heizung|bau/],
  ['fitness', 'Fitness & Gesundheit', /fitness|gym|physio|yoga|praxis|therap|zahn|arzt|apothek|pflege|ergo|logop/],
  ['lebensmittel', 'Metzger & Lebensmittel', /metzger|fleisch|obst|gem(ü|ue)se|feinkost|getr(ä|ae)nke|supermarkt|hofladen|bioladen|wein/],
  ['hotels', 'Hotels & Ferienwohnungen', /hotel|pension|ferienwohnung|g(ä|ae)stehaus|unterkunft|apartment|camping/],
  ['beratung', 'Beratung, Kanzlei & Finanzen', /kanzlei|anwalt|steuer|versicherung|berat|finanz|notar|buchhalt/],
  ['immobilien', 'Immobilien', /immobil|makler|hausverwaltung/],
  ['bildung', 'Schulen & Kurse', /schule|nachhilfe|kurs|akademie|fahrschule|musik|tanz|kita/],
  ['events', 'Events & Fotografie', /event|foto|hochzeit|\bdj\b|catering|party|deko/],
  ['reinigung', 'Reinigung & Service', /reinigung|clean|w(ä|ae)sche|textil|hausmeister|umzug|entr(ü|ue)mpel/],
  ['tiere', 'Tiere', /hund|katze|tier|pferd|reit|zoo/],
  ['mode', 'Mode & Schuhe', /mode|fashion|bekleidung|schuh|boutique/],
  ['handel', 'Läden & Handel', /laden|shop|blumen|florist|kiosk|markt|optik|juwel|handy|elektronik|tabak|vape|smoke/],
  ['sonstige', 'Sonstige', null]
];
// Zusatz-Seiten (Kalender, Buchung …) gehören zur Haupt-Website desselben Ladens
const CARD_PAGE = /kalender|termin|buchung|booking|reserv|bestell|inhaber|personal|mitarbeiter|admin|dashboard|team-?ansicht/;
const EXTRA_PAGE = /kalender|termin|buchung|booking|reserv|bestell|shop-|menu|speisekarte|preise/;
const GENERIC_WORD = /^(cafe|caf|restaurant|friseur|salon|bar|pizza|pizzeria|hair|barber|barbershop|studio|praxis|kosmetik|demo|test|the|der|die|das|zum|zur|haus|bistro|imbiss|baeckerei|baecker|auto|fahrrad|kfz|mein|dein|neu|website|seite)$/;
function groupKeyOf(d) {
  if (d.groupKey) return d.groupKey;
  const first = NDWSync.slug(d.name).split('-')[0];
  return first.length >= 3 && !GENERIC_WORD.test(first) ? first : null;
}
const CAT_LABEL = Object.fromEntries(DEMO_CATS.map(([k, l]) => [k, l]));
function guessCat(text) {
  const t = String(text || '').toLowerCase();
  for (const [k, , re] of DEMO_CATS) if (re && re.test(t)) return k;
  return null;
}
function demoCat(d) {
  const id = d.id || NDWSync.slug(d.name);
  if (API.isDesktop && D.demoCats && D.demoCats[id] && D.demoCats[id] !== 'sonstige') return D.demoCats[id];
  if (d.category && CAT_LABEL[d.category] && d.category !== 'sonstige') return d.category;
  const save = D.saves.find((s) => demoIdOf(s) === id);
  return (save && (guessCat(save.mapsCategory) || guessCat(save.name))) || guessCat(d.name) || 'sonstige';
}
let demoCatFilter = 'alle';
async function setDemoCat(d, cat) {
  const id = d.id || NDWSync.slug(d.name);
  if (API.isDesktop) {
    D.demoCats = { ...(D.demoCats || {}), [id]: cat };
    D.demoCatsDirty = [...new Set([...(D.demoCatsDirty || []), id])];
    await API.save(D);
    scheduleSync(800);
  } else {
    const meta = JSON.parse(localStorage.getItem(DEMO_META_KEY) || '{}');
    if (meta[id]) { meta[id].category = cat; localStorage.setItem(DEMO_META_KEY, JSON.stringify(meta)); }
    if (SYNC?.configured && await SYNC.user()) SYNC.setDemoCategory(id, cat).catch((e) => toast('Kategorie nicht gespeichert: ' + e.message));
  }
  renderDemos();
}

let demoList = [];
async function renderDemos() {
  const res = await API.listDemos(D.settings.demosFolder);
  demoList = [];
  for (const d of res.demos) {
    const main = { ...d, cat: demoCat(d), extra: EXTRA_PAGE.test(NDWSync.slug(d.name)) };
    demoList.push(main);
    // Weitere Seiten im selben Demo-Ordner (z. B. Reservierung) als eigene Karten neben der Hauptseite
    // Impressum, Datenschutz, Sortiment usw. sind Teil der Website, keine eigene Karte
    const cards = (d.pages || []).filter((pg) => CARD_PAGE.test(NDWSync.slug(pg.name)));
    if (cards.length) {
      const id = d.id || NDWSync.slug(d.name);
      main.groupKey = groupKeyOf(d) || 'dir:' + id;
      main.groupTitle = d.name;
      for (const pg of cards) demoList.push({ ...pg, id, parentName: d.name, sub: true, extra: true, cat: main.cat, groupKey: main.groupKey, pages: undefined });
    }
  }
  // Seiten desselben Ladens (z. B. dindar-barbershop + dindar-kalender) zu einer Gruppe zusammenfassen
  const byKey = {};
  demoList.forEach((d) => { const k = groupKeyOf(d); if (k) (byKey[k] = byKey[k] || []).push(d); });
  for (const [k, members] of Object.entries(byKey)) {
    if (members.length < 2) continue;
    members.sort((a, b) => a.extra - b.extra || a.name.localeCompare(b.name));
    // Kategorie der Gruppe: selbst gewählte zuerst, sonst die der Haupt-Website
    const chosen = members.find((m) => API.isDesktop ? D.demoCats && D.demoCats[m.id || NDWSync.slug(m.name)] : m.category);
    const main = members.find((m) => m.cat !== 'sonstige' && !m.extra) || members.find((m) => m.cat !== 'sonstige') || members[0];
    const cat = (chosen || main).cat;
    members.forEach((m) => { m.cat = cat; m.group = k; });
  }
  $('#demos-path').textContent = '📁 ' + res.folder + (res.exists ? '' : '  (Ordner gibt es noch nicht)');
  $('#cnt-demos').textContent = demoList.length || '';

  // Kategorie-Knöpfe mit Anzahl
  const counts = {};
  demoList.forEach((d) => (counts[d.cat] = (counts[d.cat] || 0) + 1));
  // alle Kategorien zeigen – leere etwas blasser, damit man sieht, was es gibt
  $('#demo-cats').innerHTML =
    `<button class="chip ${demoCatFilter === 'alle' ? 'on' : ''}" data-dcat="alle">Alle (${demoList.length})</button>` +
    DEMO_CATS.map(([k, l]) => `<button class="chip ${demoCatFilter === k ? 'on' : ''} ${counts[k] ? '' : 'empty'}" data-dcat="${k}">${esc(l)} (${counts[k] || 0})</button>`).join('');

  const fileUrl = (p) => 'file:///' + encodeURI(p.replace(/\\/g, '/')).replace(/#/g, '%23');
  const card = (d) => {
    const i = demoList.indexOf(d);
    // Handy/iPad: Vorschau wird gleich aus dem Offline-Speicher gefüllt (srcdoc) – sonst zeigt Safari „404“
    const frame = API.isDesktop
      ? `<iframe src="${esc(fileUrl(d.file))}" loading="lazy" sandbox="allow-same-origin" tabindex="-1"></iframe>`
      : `<iframe data-cache="${esc(d.url)}" sandbox="allow-same-origin" tabindex="-1"></iframe>`;
    return `<div class="item" data-i="${i}">
        <div class="thumb">${frame}</div>
        <h3>${esc(prettyName(d.name))}</h3>
        <div class="meta">${d.modified ? new Date(d.modified).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) + ' · ' : ''}${Math.max(1, Math.round((d.size || 0) / 1024))} KB</div>
        <label class="catsel">Kategorie <select data-setcat>${DEMO_CATS.map(([k, l]) => `<option value="${k}" ${k === d.cat ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <div class="acts"><button class="btn sm" data-present>▶ Vor Kunde zeigen</button><button class="btn sm ghost" data-open>Öffnen</button><button class="btn sm ghost pc-only" data-show>Ordner</button>
          <div class="grow"></div>${d.sub ? '' : '<button class="x pc-only" data-deldemo title="Demo überall löschen">×</button>'}</div>
      </div>`;
  };
  if (!demoList.length) {
    $('#demos').innerHTML = `<div class="bigempty">${API.isDesktop ? `Im Demo-Ordner wurden keine Demos gefunden:<br><code>${esc(D.settings.demosFolder)}</code><br><br>Die App erwartet dort <b>.html-Dateien</b> oder <b>Ordner mit HTML-Seiten</b> (z. B. mit Schriften-Ordner).<br>Falsch ausgewählt? Unter <b>Einstellungen → Demo-Ordner</b> den richtigen Ordner wählen.<br><br><button class="btn sm ghost" id="demos-folder2">Ordner öffnen</button>` : 'Noch keine Demos auf diesem Gerät. Melde dich unter <b>Einstellungen</b> an – dann werden alle Demos geladen und sind danach auch offline da.'}</div>`;
  } else {
    // Gruppen (mehrere Seiten eines Ladens) nebeneinander in einer Box, einzelne Demos normal
    const block = (list) => {
      const done = new Set();
      return list.map((d) => {
        if (done.has(d)) return '';
        if (!d.group) return card(d);
        const members = list.filter((x) => x.group === d.group).sort((a, b) => a.extra - b.extra || a.name.localeCompare(b.name));
        members.forEach((x) => done.add(x));
        const titled = members.find((x) => x.groupTitle);
        const title = prettyName(String(d.group).startsWith('dir:') && titled ? titled.groupTitle : members[0].name.split(/[-_ ]/)[0]);
        return `<div class="dgroup"><div class="dgroup-h"><b>${esc(title)}</b><span class="muted">${members.length} Seiten · gehören zusammen</span></div>
          <div class="dgroup-b">${members.map((m) => card(m).replace('<div class="item"', `<div class="item"${m.extra ? ' data-extra' : ''}`)).join('')}</div></div>`;
      }).join('');
    };
    $('#demos').innerHTML = demoCatFilter === 'alle'
      ? DEMO_CATS.filter(([k]) => counts[k]).map(([k, l]) =>
          `<h2 class="catgroup">${esc(l)} <span class="muted">${counts[k]}</span></h2>` + block(demoList.filter((d) => d.cat === k))).join('')
      : (counts[demoCatFilter]
        ? block(demoList.filter((d) => d.cat === demoCatFilter))
        : `<div class="bigempty">Noch keine Demos in „${esc(CAT_LABEL[demoCatFilter])}“.${API.isDesktop ? '<br><br><button class="btn sm" data-go="work">Läden in Work Time finden</button>' : ''}</div>`);
  }
  if (!API.isDesktop) fillThumbsFromCache();
}
// Vorschau-HTML mit eingebetteten Styles und Bildern (Blob-Adressen) – srcdoc kennt keine relativen Pfade
const thumbBlobs = new Map();
async function cachedUrl(cache, abs) {
  if (thumbBlobs.has(abs)) return thumbBlobs.get(abs);
  const r = await cache.match(abs);
  const u = r ? URL.createObjectURL(await r.blob()) : abs;
  thumbBlobs.set(abs, u);
  return u;
}
async function replaceAsync(str, re, fn) {
  const parts = []; let last = 0;
  for (const m of str.matchAll(re)) { parts.push(str.slice(last, m.index), await fn(...m)); last = m.index + m[0].length; }
  return parts.join('') + str.slice(last);
}
async function thumbHtml(cache, page, html) {
  const local = (u) => !/^(data:|blob:|https?:|\/\/|#|mailto:|tel:)/i.test(u);
  const fixCss = (css, baseUrl) => replaceAsync(css, /url\((['"]?)([^'")]+)\1\)/g, async (m, q, u) =>
    local(u) ? `url("${await cachedUrl(cache, new URL(u, baseUrl).href)}")` : m);
  try {
    html = await replaceAsync(html, /<link\b[^>]*rel=["']?stylesheet["']?[^>]*>/gi, async (tag) => {
      const href = (tag.match(/href=["']([^"']+)["']/i) || [])[1];
      if (!href || !local(href)) return tag;
      const abs = new URL(href, page).href;
      const r = await cache.match(abs);
      return r ? `<style>${await fixCss(await r.text(), abs)}</style>` : tag;
    });
    html = await replaceAsync(html, /(<(?:img|source)\b[^>]*?\s)(src|srcset|poster)=["']([^"']+)["']/gi, async (m, pre, attr, u) => {
      const first = u.trim().split(/[\s,]+/)[0];
      return local(first) ? `${pre}${attr}="${await cachedUrl(cache, new URL(first, page).href)}"` : m;
    });
  } catch (e) { console.warn('Vorschau', e); }
  return html;
}
async function fillThumbsFromCache() {
  if (!('caches' in window)) return;
  const cache = await caches.open('ndw-demos');
  for (const f of $$('#demos iframe[data-cache]')) {
    const page = new URL(f.dataset.cache, location.href);
    const res = await cache.match(page.href);
    if (res) f.srcdoc = await thumbHtml(cache, page, await res.text());
  }
}
$('#demo-cats').addEventListener('click', (e) => {
  const c = e.target.closest('[data-dcat]')?.dataset.dcat;
  if (!c) return;
  demoCatFilter = c; renderDemos();
});
$('#demos').addEventListener('change', (e) => {
  const sel = e.target.closest('[data-setcat]'); if (!sel) return;
  const d = demoList[sel.closest('.item').dataset.i];
  // bei zusammengehörenden Seiten die Kategorie für alle setzen
  const members = d.group ? demoList.filter((x) => x.group === d.group) : [d];
  (async () => { for (const m of members) await setDemoCat(m, sel.value); })();
  toast(`${members.length > 1 ? prettyName(d.group) + ' (alle Seiten)' : '„' + prettyName(d.name) + '“'} → ${CAT_LABEL[sel.value]}`);
});
const prettyName = (n) => n.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
$('#demos').addEventListener('click', (e) => {
  const card = e.target.closest('.item'); if (!card) return;
  const d = demoList[card.dataset.i];
  if (e.target.closest('.catsel')) return; // Kategorie-Auswahl, nicht öffnen
  if (e.target.closest('[data-deldemo]')) { deleteDemo(d); return; }
  if (e.target.closest('[data-show]')) API.showFile(d.file);
  else if (!e.target.closest('[data-open], .thumb, h3')) return;
  else if (API.isDesktop) API.openDemo(d.file);
  else openDemoOverlay(d.url);
});
// Save <-> Demo: feste Kennung (demoId), funktioniert auf allen Geräten
function demoIdOf(s) {
  if (s.demoId) return s.demoId;
  if (s.demoFile) { // ältere Saves: Kennung aus dem Dateipfad ableiten
    const parts = s.demoFile.split(/[\\/]/);
    const base = /^index\.html?$/i.test(parts[parts.length - 1]) ? parts[parts.length - 2] : parts[parts.length - 1].replace(/\.html?$/i, '');
    const id = NDWSync.slug(base);
    return id === 'index' ? NDWSync.slug(s.name) : id;
  }
  return null;
}
async function openSaveDemo(s) {
  const id = demoIdOf(s);
  const list = (await API.listDemos(D.settings.demosFolder)).demos;
  const d = list.find((x) => (x.id || NDWSync.slug(x.name)) === id);
  if (!d) { toast(API.isDesktop ? 'Demo ist auf diesem PC (noch) nicht da – kurz warten, bis der Sync sie geladen hat.' : 'Demo ist auf diesem Gerät noch nicht gespeichert – einmal mit Internet öffnen.'); return; }
  if (API.isDesktop) API.openDemo(d.file); else openDemoOverlay(d.url);
}

// Demo überall löschen: hier in den Papierkorb, online + bei Robin + auf dem iPad entfernen
async function deleteDemo(d) {
  if (!confirm(`Demo „${prettyName(d.name)}“ überall löschen?\n\nAuf diesem PC landet sie im Papierkorb (wiederherstellbar). Bei Robin und auf dem iPad wird sie beim nächsten Sync entfernt.`)) return;
  const id = NDWSync.slug(d.name);
  await API.trashDemo(d.file, D.settings.demosFolder);
  for (const s of D.saves) if (s.demoId === id || s.demoFile === d.file) { delete s.demoId; delete s.demoFile; if (s.status === 'fertig') s.status = 'angefragt'; }
  D._pendingDemoDeletes = [...new Set([...(D._pendingDemoDeletes || []), id])];
  await API.save(D);
  renderDemos(); renderSaves();
  toast(`„${prettyName(d.name)}“ gelöscht`);
  scheduleSync(300);
}

// Handy/iPad: Demo im Vollbild über der App zeigen
// Das × ist versteckt, damit der Kunde nur die Demo sieht. Zum Schließen:
// mit DREI Fingern auf die Demo tippen ODER unten links lange drücken -> × erscheint für 5 Sekunden.
let closeTimer = null;
function showDemoClose() {
  const b = $('#demo-close');
  b.classList.add('show');
  clearTimeout(closeTimer);
  closeTimer = setTimeout(() => b.classList.remove('show'), 5000);
}
function openDemoOverlay(url) {
  const ov = $('#demo-overlay');
  const fr = $('#demo-frame');
  $('#demo-close').classList.remove('show');
  fr.onload = () => {
    try {
      const doc = fr.contentDocument;
      doc.addEventListener('touchstart', (e) => { if (e.touches.length >= 3) showDemoClose(); }, { passive: true });
      doc.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDemoOverlay(); });
    } catch {}
  };
  ov.hidden = false;
  if (navigator.serviceWorker && navigator.serviceWorker.controller) { fr.removeAttribute('srcdoc'); fr.src = url; return closeHintOnce(); }
  // Offline-Modus (noch) nicht aktiv -> Demo direkt aus dem Speicher anzeigen statt „404“
  caches.open('ndw-demos').then((c) => c.match(new URL(url, location.href).href)).then(async (res) => {
    if (res) { fr.removeAttribute('src'); fr.srcdoc = await res.text(); } else fr.src = url;
  }).catch(() => { fr.src = url; });
  closeHintOnce();
}
function closeHintOnce() {
  if (!sessionStorage.getItem('ndw-close-hint')) {
    sessionStorage.setItem('ndw-close-hint', '1');
    toast('Schließen: mit 3 Fingern tippen oder unten links lange drücken');
  }
}
function closeDemoOverlay() {
  $('#demo-overlay').hidden = true; $('#demo-frame').removeAttribute('srcdoc'); $('#demo-frame').src = 'about:blank'; $('#demo-close').classList.remove('show');
}
$('#demo-close').onclick = closeDemoOverlay;
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#demo-overlay').hidden) closeDemoOverlay(); });
(() => {
  let t = null;
  const c = $('#demo-corner');
  const start = (e) => { e.preventDefault(); t = setTimeout(showDemoClose, 700); };
  const stop = () => clearTimeout(t);
  c.addEventListener('touchstart', start, { passive: false });
  c.addEventListener('mousedown', start);
  ['touchend', 'touchcancel', 'mouseup', 'mouseleave'].forEach((ev) => c.addEventListener(ev, stop));
})();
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
      <span class="n">${d.getDate()}</span>
      <span class="evtitles">${evs.slice(0, 3).map((e) => `<span class="evt p${e.prio}" title="${esc((e.time ? e.time + ' ' : '') + e.name)}">${e.time ? `<small>${e.time}</small> ` : ''}${esc(e.name)}</span>`).join('')}${evs.length > 3 ? `<span class="evmore">+${evs.length - 3} weitere</span>` : ''}</span>
      <span class="evdots">${evs.map((e) => `<i class="p${e.prio}"></i>`).join('')}</span></button>`;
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
let eventPreset = null; // z. B. { saveId, name } aus der Laden-Akte
function openEvent(ev, date, preset) {
  editing = ev || null;
  eventPreset = preset || null;
  const f = $('#f-event');
  $('#ev-title').textContent = ev ? 'Termin bearbeiten' : preset?.saveId ? `Neuer Termin · ${preset.label || ''}` : 'Neuer Termin';
  f.name.value = ev?.name || preset?.name || '';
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
  if (!editing) return;
  const ev = editing, idx = D.events.indexOf(ev);
  closeEvent();
  undoable(`Termin „${ev.name}“ gelöscht`,
    () => { D.events = D.events.filter((x) => x !== ev); forget('event', ev.id); },
    () => { D.events.splice(Math.min(idx, D.events.length), 0, ev); },
    () => { renderCal(); renderHome(); });
};
$('#f-event').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const data = { name: f.name.value.trim(), date: f.date.value, time: f.time.value, desc: f.desc.value.trim(), prio };
  if (!data.name || !data.date) return;
  if (editing) Object.assign(editing, data);
  else D.events.push({ id: uid(), ...data, ...(eventPreset?.saveId ? { saveId: eventPreset.saveId } : {}) });
  if (eventPreset?.after) eventPreset.after();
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

/* ================= E-MAIL-ENTWÜRFE (nur PC) ================= */
const MAIL_DEFAULTS = {
  subject: 'Eure neue Website – Demo für {name}',
  body:
    'Hallo {name}-Team,\n\n' +
    'vielen Dank für das nette Gespräch! Wie besprochen schicke ich euch hier die Demo-Website, ' +
    'die wir für euch gebaut haben – einfach die Datei im Anhang öffnen.\n\n' +
    'So läuft es bei uns:\n' +
    '• Ihr zahlt erst, wenn euch die Website gefällt.\n' +
    '• Danach Basis für 20 €, Standard für 30 € oder Premium für 50 € im Monat – die Domain ist immer dabei.\n' +
    '• Änderungswünsche setzen wir innerhalb von 1–3 Werktagen um.\n\n' +
    'Meldet euch gerne, wenn ihr Fragen habt oder etwas anders haben möchtet.\n\n' +
    'Viele Grüße\n{absender}\nNextDoorWeb · nextdoorweb.de'
};
let mailAccs = [];
let mailSave = null;

async function loadMailAccounts() {
  if (!API.mailAccounts) return;
  const r = await API.mailAccounts();
  mailAccs = r.ok ? r.data : [];
  renderMailAccounts();
}
function renderMailAccounts() {
  const box = $('#mail-accounts');
  if (!box) return;
  box.innerHTML = mailAccs.map((a, i) => `
    <form class="mailacc" data-i="${i}">
      <div class="two">
        <label>E-Mail-Adresse<input name="address" value="${esc(a.address)}" required></label>
        <label>Name (Absender)<input name="name" value="${esc(a.name || '')}"></label>
      </div>
      <div class="two">
        <label>Passwort ${a.hasPassword ? '<span class="ok-badge">gespeichert</span>' : '<span class="muted">(noch keins)</span>'}
          <input name="password" type="password" autocomplete="new-password" placeholder="${a.hasPassword ? 'leer lassen = behalten' : 'Passwort des Postfachs'}"></label>
        <label>Server (IMAP)<input name="host" value="${esc(a.host)}"></label>
      </div>
      <div class="row"><button class="btn sm" type="submit">Speichern &amp; testen</button><span class="muted" data-res></span></div>
    </form>`).join('');
}
$('#mail-accounts')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const old = mailAccs[f.dataset.i];
  const res = f.querySelector('[data-res]');
  res.textContent = 'Speichere …';
  const r = await API.mailSetAccount({ oldAddress: old.address, address: f.address.value, name: f.name.value, host: f.host.value, port: 993, password: f.password.value });
  if (!r.ok) { res.textContent = '❌ ' + r.error; return; }
  mailAccs = r.data;
  renderMailAccounts();
  const res2 = $(`#mail-accounts form[data-i="${f.dataset.i}"] [data-res]`);
  const acc = mailAccs[f.dataset.i];
  if (!acc.hasPassword) { res2.textContent = 'Gespeichert – Passwort fehlt noch.'; return; }
  res2.textContent = 'Teste Verbindung …';
  const t = await API.mailTest(acc.address);
  res2.textContent = t.ok ? `✅ Verbindung klappt – Entwürfe landen in „${t.data.drafts}“` : '❌ ' + t.error;
});

function renderMailTemplate() {
  const f = $('#f-mailtpl');
  if (!f) return;
  f.subject.value = D.settings.mailSubject || MAIL_DEFAULTS.subject;
  f.body.value = D.settings.mailBody || MAIL_DEFAULTS.body;
}
$('#f-mailtpl')?.addEventListener('submit', (e) => {
  e.preventDefault();
  D.settings.mailSubject = e.target.subject.value;
  D.settings.mailBody = e.target.body.value;
  persist(); toast('E-Mail-Vorlage gespeichert');
});

async function openMail(s, fromMap) {
  if (!API.mailDraft) return;
  mailSave = s;
  await loadMailAccounts();
  const f = $('#f-mail');
  $('#mail-for').textContent = s.name;
  // Absender
  const lastFrom = D.settings.mailFrom;
  $('#mail-from').innerHTML = mailAccs.map((a) => `<option value="${esc(a.address)}" ${a.address === lastFrom ? 'selected' : ''}>${esc(a.address)}${a.hasPassword ? '' : ' (kein Passwort)'}</option>`).join('');
  // Demo-Anhang: verknüpfte Demo oder passend zum Namen
  const demos = (await API.listDemos(D.settings.demosFolder)).demos;
  const slugName = NDWSync.slug(s.name);
  const guess = demos.find((d) => NDWSync.slug(d.name) === demoIdOf(s))?.file || demos.find((d) => { const ds = NDWSync.slug(d.name); return ds.includes(slugName) || slugName.includes(ds); })?.file || '';
  $('#mail-demo').innerHTML = '<option value="">Keine Demo anhängen</option>' +
    demos.map((d) => `<option value="${esc(d.file)}" ${d.file === guess ? 'selected' : ''}>${esc(prettyName(d.name))}</option>`).join('');
  // Text
  const fill = (t) => t.replaceAll('{name}', s.name).replaceAll('{absender}', (mailAccs.find((a) => a.address === $('#mail-from').value)?.name) || 'Euer NextDoorWeb-Team');
  f.subject.value = fill(D.settings.mailSubject || MAIL_DEFAULTS.subject);
  f.body.value = fill(D.settings.mailBody || MAIL_DEFAULTS.body);
  f.to.value = s.email || '';
  $('#mail-found').innerHTML = '';
  $('#mail-modal').hidden = false;

  // E-Mail-Adresse suchen: Website aus Google Maps holen, dann Website + Impressum durchsuchen
  const search = $('#mail-search');
  let website = s.website || '';
  if (!website && fromMap && wv && wv !== 'none') {
    try { website = await wv.executeJavaScript(`(document.querySelector('a[data-item-id="authority"]')||{}).href||''`); } catch {}
    if (website) { s.website = website; persist(); }
  }
  if (s.email) { search.textContent = ''; return; }
  if (!website) { search.textContent = 'Keine Website bei Google Maps eingetragen – E-Mail bitte selbst eintragen (z. B. nach dem Gespräch erfragt).'; return; }
  search.textContent = `Suche E-Mail auf ${new URL(website).hostname} …`;
  const r = await API.mailFind(website);
  if (mailSave !== s) return;
  const emails = r.ok ? r.data.emails : [];
  $('#mail-found').innerHTML = emails.map((e) => `<option value="${esc(e)}">`).join('');
  if (emails.length) {
    if (!f.to.value) f.to.value = emails[0];
    search.textContent = emails.length > 1 ? `Gefunden: ${emails.join(', ')}` : `Gefunden im Impressum/auf der Website ✔`;
  } else search.textContent = `Auf der Website keine E-Mail gefunden${r.ok ? '' : ' (' + r.error + ')'} – bitte selbst eintragen.`;
}
$('#mail-from').addEventListener('change', () => {
  const f = $('#f-mail');
  const name = mailAccs.find((a) => a.address === $('#mail-from').value)?.name;
  const others = mailAccs.map((a) => a.name).filter(Boolean);
  for (const o of others) if (o !== name) f.body.value = f.body.value.replace(new RegExp('\\n' + o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\n'), '\n' + name + '\n');
});
function closeMail() { $('#mail-modal').hidden = true; mailSave = null; }
$('#mail-cancel').onclick = closeMail;
$('#mail-modal').addEventListener('mousedown', (e) => { if (e.target.id === 'mail-modal') closeMail(); });
$('#f-mail').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, s = mailSave;
  const btn = $('#mail-save');
  btn.disabled = true; btn.textContent = 'Speichere Entwurf …';
  const r = await API.mailDraft({
    from: f.from.value, to: f.to.value.trim(), subject: f.subject.value, text: f.body.value,
    attachments: f.demo.value ? [f.demo.value] : []
  });
  btn.disabled = false; btn.textContent = 'Als Entwurf speichern';
  if (!r.ok) { toast('Entwurf ging nicht: ' + r.error); return; }
  D.settings.mailFrom = f.from.value;
  if (s) { if (f.to.value.trim()) s.email = f.to.value.trim(); s.mailDraftAt = new Date().toISOString(); }
  persist(); renderSaves(); closeMail();
  toast(`Entwurf liegt in ${f.from.value} → „${r.data.folder}“. Jetzt dort prüfen und selbst abschicken.`);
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
  let up = 0, down = 0, removed = 0, catsChanged = false;
  const failed = [];
  // offline gelöschte Demos jetzt auch online löschen
  for (const id of [...(D._pendingDemoDeletes || [])]) {
    await SYNC.deleteDemo(id);
    const r = byId.get(id); if (r) { r.deleted = true; r.updated_at = new Date().toISOString(); }
    D._pendingDemoDeletes = D._pendingDemoDeletes.filter((x) => x !== id);
    await API.save(D);
  }
  for (const d of local) {
    const id = NDWSync.slug(d.name);
    const r = byId.get(id);
    if (r && r.deleted) {
      // woanders gelöscht -> hier in den Papierkorb (außer die Datei wurde danach neu erstellt)
      if (new Date(d.modified) <= new Date(r.updated_at)) { await API.trashDemo(d.file, D.settings.demosFolder); removed++; continue; }
    }
    const newer = !r || r.deleted || new Date(d.modified) - new Date(r.modified || 0) > 2000;
    if (!newer) {
      // online neuer (z. B. Robin hat nachträglich etwas geändert) -> neue Version hier übernehmen
      if (r && new Date(r.modified || 0) - new Date(d.modified) > 2000) {
        setSyncStatus('busy', `Lade neue Version: ${prettyName(d.name)} …`);
        try {
          const files = [];
          for (const p of r.files) files.push({ path: p, data: new Uint8Array(await (await SYNC.downloadFile(r.id, p)).arrayBuffer()) });
          await API.writeDemo(D.settings.demosFolder, r.name, files, r.modified, d.file);
          down++;
        } catch (err) { failed.push(`${prettyName(d.name)}: ${err.message || err}`); }
      }
      continue;
    }
    setSyncStatus('busy', `Lade Demo hoch: ${prettyName(d.name)} …`);
    try {
      const files = await API.readDemoFiles(d.file, D.settings.demosFolder);
      await SYNC.uploadDemo(id, d.name, files, d.modified, d.size);
      up++;
    } catch (err) {
      // eine kaputte Demo hält die anderen nicht mehr auf
      failed.push(`${prettyName(d.name)}: ${err.message || err}`);
      console.warn('Demo-Upload fehlgeschlagen', d.name, err);
    }
  }
  if (failed.length) toast('Demo-Upload fehlgeschlagen – ' + failed[0]);
  // Kategorien abgleichen: hier geänderte hochladen, sonst die von online übernehmen
  D.demoCats = D.demoCats || {};
  for (const r of remote) {
    if (r.deleted) continue;
    const mine = D.demoCats[r.id];
    if ((D.demoCatsDirty || []).includes(r.id) || (mine && mine !== 'sonstige' && !r.category)) {
      try { await SYNC.setDemoCategory(r.id, D.demoCats[r.id]); } catch (e) { if (/category/.test(e.message)) throw new Error('In Supabase fehlt die Spalte „category“ – bitte das SQL aus supabase/setup.sql nochmal ausführen.'); throw e; }
      D.demoCatsDirty = D.demoCatsDirty.filter((x) => x !== r.id);
    } else if (r.category && r.category !== D.demoCats[r.id]) {
      D.demoCats[r.id] = r.category;
      catsChanged = true;
    }
  }
  await API.save(D);
  const localIds = new Set(local.map((d) => NDWSync.slug(d.name)));
  for (const r of remote) {
    if (r.deleted || localIds.has(r.id) || r.id === 'index') continue; // "index" = alte Doppel-Kopie
    setSyncStatus('busy', `Lade Demo herunter: ${prettyName(r.name)} …`);
    const files = [];
    for (const p of r.files) files.push({ path: p, data: new Uint8Array(await (await SYNC.downloadFile(r.id, p)).arrayBuffer()) });
    await API.writeDemo(D.settings.demosFolder, r.name, files, r.modified);
    down++;
  }
  if (down || removed || catsChanged) renderDemos();
  if (failed.length) throw new Error(`${failed.length} Demo(s) nicht hochgeladen – ${failed.join(' · ')}`);
  return [up && `${up} Demo(s) hochgeladen`, down && `${down} Demo(s) geladen`, removed && `${removed} Demo(s) entfernt`].filter(Boolean).join(', ');
}

// Weitere Seiten eines Demo-Ordners (z. B. Reservierung) – ohne index.html und ohne Kopien davon
async function devicePages(cache, id, files) {
  const html = (files || []).filter((p) => !p.includes('/') && /\.html?$/i.test(p));
  if (html.length < 2) return [];
  const text = async (p) => { const r = await cache.match(new URL(`demo/${id}/${p}`, location.href).href); return r ? r.text() : null; };
  const main = await text('index.html');
  const pages = [];
  for (const p of html) {
    if (p === 'index.html') continue;
    if (main != null && (await text(p)) === main) continue;
    pages.push({ name: p.replace(/\.html?$/i, ''), path: p });
  }
  return pages.sort((a, b) => a.name.localeCompare(b.name));
}

// Handy/iPad: Demos in den Offline-Speicher laden
async function syncDemosDevice() {
  if (!('caches' in window)) return '';
  const cache = await caches.open('ndw-demos');
  const meta = JSON.parse(localStorage.getItem(DEMO_META_KEY) || '{}');
  const remote = (await SYNC.remoteDemos()).filter((r) => !r.deleted && r.id !== 'index');
  const fresh = [];
  for (const r of remote) {
    const m = meta[r.id];
    if (m && m.updated === r.updated_at) continue;
    if (m && m.modified === r.modified && JSON.stringify(m.files) === JSON.stringify(r.files)) {
      // nur Name/Kategorie geändert -> Dateien nicht neu laden
      Object.assign(m, { name: r.name, category: r.category || null, updated: r.updated_at });
      localStorage.setItem(DEMO_META_KEY, JSON.stringify(meta));
      continue;
    }
    setSyncStatus('busy', `Lade Demo: ${prettyName(r.name)} …`);
    for (const p of r.files) {
      const blob = await SYNC.downloadFile(r.id, p);
      await cache.put(new URL(`demo/${r.id}/${p}`, location.href).href,
        new Response(blob, { headers: { 'Content-Type': NDWSync.mime(p) } }));
    }
    meta[r.id] = { name: r.name, files: r.files, size: r.size, modified: r.modified, updated: r.updated_at, category: r.category || null };
    meta[r.id].pages = await devicePages(cache, r.id, r.files);
    localStorage.setItem(DEMO_META_KEY, JSON.stringify(meta));
    fresh.push(r.id);
  }
  // ältere Offline-Demos: Unterseiten einmal nachträglich ermitteln
  for (const [id, m] of Object.entries(meta)) {
    if (m.pages) continue;
    m.pages = await devicePages(cache, id, m.files || []);
    localStorage.setItem(DEMO_META_KEY, JSON.stringify(meta));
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
  if (API.isDesktop) { renderSettings(); renderMailTemplate(); loadMailAccounts(); }
  renderDemos();
  renderLogin();
  // Änderungen vom MCP-Server (Claude meldet fertige Demo) live übernehmen
  // Nur die Felder übernehmen, die Claude (MCP) ändert – nie die ganzen Daten ersetzen
  let mergeAgain = false;
  async function mergeFromFile() {
    if (syncing) { mergeAgain = true; setTimeout(mergeFromFile, 1500); return; }
    mergeAgain = false;
    const file = await API.load();
    let changed = 0;
    for (const fs of file.saves || []) {
      const s = D.saves.find((x) => x.id === fs.id);
      if (!s) continue;
      for (const k of ['demoFile', 'demoId', 'demoDone']) if (fs[k] && fs[k] !== s[k]) { s[k] = fs[k]; changed++; }
      if (fs.status && STAGE_ORDER[fs.status] > STAGE_ORDER[s.status || 'neu'] && fs.status === 'fertig') {
        s.status = fs.status; s.history = fs.history || s.history; changed++;
      }
    }
    if (changed) { persist(); rerenderAll(); toast('Neue Demo von Claude übernommen'); scheduleSync(); }
  }
  API.onDataChanged?.(() => mergeFromFile());
  // Claude (MCP) fragt über die App-Brücke: Läden lesen, Demo-Ordner, Demo als fertig melden
  API.onMcp?.(async ({ id, tool, args }) => {
    try {
      let result;
      if (tool === 'app_info') result = { demosFolder: D.settings.demosFolder };
      else if (tool === 'list_saves') result = D.saves.map((s) => ({ id: s.id, name: s.name, url: s.url, status: s.status }));
      else if (tool === 'demo_done') {
        const s = D.saves.find((x) => x.id === args.save_id);
        if (!s) throw new Error('Kein Save mit id ' + args.save_id + ' gefunden (siehe list_saves).');
        // nur hochstufen, nie zurück (z. B. nicht von „Kunde“ auf „Demo fertig“)
        if (!s.status || s.status === 'neu' || s.status === 'angefragt') {
          s.history = [...(s.history || []), { t: new Date().toISOString(), from: s.status, to: 'fertig' }];
          s.status = 'fertig';
        }
        if (args.demoFile) s.demoFile = args.demoFile;
        if (args.demoId) s.demoId = args.demoId;
        s.demoDone = new Date().toISOString();
        persist(); rerenderAll(); scheduleSync();
        toast(`Neue Demo von Claude: ${s.name}`);
        result = { save: s.name, status: s.status };
      } else throw new Error('Unbekannte Anfrage: ' + tool);
      API.mcpReply(id, { ok: true, result });
    } catch (e) { API.mcpReply(id, { ok: false, error: e.message || String(e) }); }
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
    // Neue Version automatisch übernehmen: beim Öffnen nachsehen, bei einem Update einmal neu laden
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return; // allererster Start: nichts neu laden
      reloading = true;
      toast('Neue Version – wird geladen …');
      setTimeout(() => location.reload(), 600);
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      const check = () => { if (navigator.onLine) reg.update().catch(() => {}); };
      check();
      document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    }).catch((e) => console.warn('Service Worker:', e));
  }
})();
$('#income-cancel').onclick = stopEditIncome;

/* ================= ERINNERUNGEN (PC) =================
   Alarm-Termine: Windows-Benachrichtigung 60 und 15 Minuten vorher
   (ganztägige Alarm-Termine: am Morgen um 8 Uhr). */
const NOTIFIED_KEY = 'ndw-notified';
function checkReminders() {
  if (!API.notify || !D) return;
  const done = new Set(JSON.parse(localStorage.getItem(NOTIFIED_KEY) || '[]'));
  const now = Date.now();
  for (const ev of D.events) {
    if (Number(ev.prio) !== 3) continue;
    const [h, m] = (ev.time || '08:00').split(':').map(Number);
    const start = parseDay(ev.date); start.setHours(h, m, 0, 0);
    const marks = ev.time ? [60, 15] : [0];
    if (now > start.getTime() + 30 * 60000) continue;
    const passed = marks.filter((b) => now >= start.getTime() - b * 60000);
    if (!passed.length) continue;
    const keys = passed.map((b) => `${ev.id}|${ev.date}|${ev.time}|${b}`);
    const latest = keys[keys.length - 1];
    if (done.has(latest)) continue;
    keys.forEach((k) => done.add(k));
    const mins = Math.round((start.getTime() - now) / 60000);
    const when = !ev.time ? 'heute' : mins > 0 ? `in ${mins} Minuten (${ev.time} Uhr)` : `jetzt (${ev.time} Uhr)`;
    API.notify(`⚠ ${ev.name}`, `Alarm-Termin ${when}${ev.desc ? '\n' + ev.desc : ''}`, 'cal');
  }
  localStorage.setItem(NOTIFIED_KEY, JSON.stringify([...done].slice(-300)));
}
if (API.notify) {
  setInterval(checkReminders, 30000);
  setTimeout(checkReminders, 3000);
  API.onGo?.((page) => go(page));
}
document.addEventListener('click', (e) => { if (e.target.id === 'demos-folder2') API.openFolder(D.settings.demosFolder); });
