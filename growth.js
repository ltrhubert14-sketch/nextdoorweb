/* NextDoorWeb – Wachstum & Sicherheit:
   Nachfass-Erinnerung · Abo-Einnahmen automatisch · Kunden-Checkliste · Offline-bereit (iPad) ·
   Statistik · Datensicherung & Updates (Einstellungen) */
'use strict';
(() => {
  const DAY = 864e5;
  const daysSince = (iso) => Math.floor((Date.now() - new Date(iso).getTime()) / DAY);
  const lastChange = (s) => ((s.history || []).slice(-1)[0] || {}).t || s.created;

  /* =====================================================================
     1) NACHFASSEN: „Angebot raus“ oder „Besucht“ seit 3+ Tagen ohne Termin
     ===================================================================== */
  function followupList() {
    const t = todayIso();
    return D.saves.filter((s) => ['kontakt', 'angebot'].includes(s.status)
      && daysSince(lastChange(s)) >= 3
      && !(s.snoozeUntil && s.snoozeUntil > t)
      && !D.events.some((e) => e.saveId === s.id && e.date >= t));
  }
  function renderFollowups() {
    const box = $('#followups');
    if (!box) return;
    const list = followupList();
    if (!list.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="card home-block followups">
      <div class="cardhead"><h2>🔔 Nachfassen</h2><span class="muted">die meisten Kunden kommen beim 2. Kontakt</span></div>
      <ul class="fulist">${list.map((s) => `<li data-id="${s.id}">
        <div class="fu-t"><b>${esc(s.name)}</b><span class="muted">seit ${daysSince(lastChange(s))} Tagen auf „${STATUS[s.status]}“</span></div>
        <div class="fu-a">
          ${s.phone ? `<a class="btn sm ghost" href="tel:${esc(s.phone.replace(/[^\d+]/g, ''))}">📞 Anrufen</a>` : ''}
          <button class="btn sm ghost" data-fu="step">+ Step</button>
          <button class="btn sm ghost" data-fu="event">+ Termin</button>
          <button class="btn sm ghost" data-fu="akte">Akte</button>
          <button class="link" data-fu="later">in 3 Tagen</button>
        </div></li>`).join('')}</ul></div>`;
  }
  $('#followups').addEventListener('click', (e) => {
    const b = e.target.closest('[data-fu]'); if (!b) return;
    const s = D.saves.find((x) => x.id === b.closest('[data-id]').dataset.id); if (!s) return;
    const snooze = () => { const d = new Date(); d.setDate(d.getDate() + 3); s.snoozeUntil = isoDay(d); };
    if (b.dataset.fu === 'step') { D.steps.push({ id: uid(), text: `Bei ${s.name} nachfragen`, done: false, created: new Date().toISOString() }); snooze(); toast('Next Step angelegt'); }
    if (b.dataset.fu === 'later') { snooze(); toast(`Erinnere dich in 3 Tagen an ${s.name}`); }
    if (b.dataset.fu === 'event') { snooze(); openEvent(null, todayIso(), { saveId: s.id, name: `Nachfassen: ${s.name}`, label: s.name }); }
    if (b.dataset.fu === 'akte') { openAkte(s.id); return; }
    persist(); renderHome();
  });

  /* =====================================================================
     2) ABO-EINNAHMEN: Kunden mit Paket -> jeden Monat automatisch eintragen
     ===================================================================== */
  const aboPrice = (s) => { const pk = PACKAGES[s.package]; return (pk && pk[1]) || (s.package === 'individuell' ? parseFloat(String(s.price || '').replace(',', '.')) || 0 : 0); };
  const kundeSeit = (s) => s.kundeSeit || (((s.history || []).filter((h) => h.to === 'kunde').slice(-1)[0] || {}).t || '').slice(0, 10) || null;
  const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  function addMonths(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    const last = new Date(y, m - 1 + n + 1, 0).getDate();
    return new Date(y, m - 1 + n, Math.min(d, last));
  }
  function runAbos() {
    if (!API.isDesktop || !D) return; // nur der PC trägt ein (sonst doppelt)
    let added = 0;
    const today = parseDay(todayIso());
    for (const s of D.saves) {
      if (s.status !== 'kunde') continue;
      const price = aboPrice(s), start = kundeSeit(s);
      if (!price || !start) continue;
      if (!s.kundeSeit) s.kundeSeit = start;
      // Monat 0 = erste Zahlung (wird beim „Kunde ✔“ abgefragt) -> automatisch ab Monat 1
      for (let n = 1; n < 240; n++) {
        const due = addMonths(start, n);
        if (due > today) break;
        const key = ym(due);
        if (s.aboLast && key <= s.aboLast) continue;
        const id = `abo-${s.id}-${key}`;
        // schon per Rechnung abgedeckt? (Rechnung mit Paket/Terminbuchung für diesen Monat)
        const covered = D.income.some((x) => x.saveId === s.id && (x.abo || []).includes(key));
        if (!covered && !D.income.some((x) => x.id === id) && !(D._sync && D._sync.deleted && D._sync.deleted['income:' + id])) {
          // EÜR: erst „offen“ – zählt als Einnahme, wenn ihr es als bezahlt abhakt
          D.income.push({ id, date: isoDay(due), amount: price, note: `Abo ${(PACKAGES[s.package] || ['Paket'])[0]}: ${s.name}`, auto: true, status: 'offen', saveId: s.id, kat: 'Betreuung (Abo)' });
          added++;
        }
        s.aboLast = key;
      }
    }
    if (added) { persist(); renderHome(); toast(`${added} Abo-Zahlung(en) als offen eingetragen – abhaken, sobald das Geld da ist`); }
  }

  /* =====================================================================
     3) KUNDEN-CHECKLISTE + Abo-Info in der Laden-Akte
     ===================================================================== */
  const CHECK = [
    ['domain', 'Domain registriert / umgezogen'],
    ['inhalte', 'Texte & Bilder vom Kunden bekommen'],
    ['impressum', 'Impressum- & Datenschutz-Angaben vom Kunden'],
    ['fertig', 'Website fertig & vom Kunden abgenommen'],
    ['online', 'Website hochgeladen (goneo/FTP)'],
    ['google', 'Website im Google-Unternehmensprofil eingetragen'],
    ['rechnung', 'Erste Rechnung geschickt']
  ];
  const checkDone = (s) => CHECK.filter(([k]) => s.checklist && s.checklist[k]).length;
  window.akteExtras = (s) => {
    if (s.status !== 'kunde') return '';
    const price = aboPrice(s), since = kundeSeit(s);
    return `<section class="ak-sec akkunde" data-sid="${s.id}">
      <h3>Kunden-Checkliste <span class="muted" id="ck-count">${checkDone(s)}/${CHECK.length}</span></h3>
      <ul class="checklist">${CHECK.map(([k, l]) => `<li><label><input type="checkbox" data-ck="${k}" ${s.checklist && s.checklist[k] ? 'checked' : ''}> ${l}</label></li>`).join('')}</ul>
      <p class="muted abo-info">${price ? `💶 Abo: <b>${eur(price)}/Monat</b>${since ? ` seit ${new Date(since).toLocaleDateString('de-DE')}` : ''} – wird jeden Monat als <b>offen</b> eingetragen und zählt als Einnahme, sobald ihr es auf Home als bezahlt abhakt.` : 'Wähle unten ein Paket, dann trägt die App die monatliche Zahlung automatisch als offen ein.'}</p>
    </section>`;
  };
  $('#akte').addEventListener('change', (e) => {
    const k = e.target.dataset.ck; if (!k) return;
    const sid = e.target.closest('[data-sid]')?.dataset.sid;
    const s = D.saves.find((x) => x.id === sid); if (!s) return;
    s.checklist = { ...(s.checklist || {}), [k]: e.target.checked };
    $('#ck-count').textContent = `${checkDone(s)}/${CHECK.length}`;
    persist(); renderSaves();
    if (checkDone(s) === CHECK.length) { confetti(); toast(`${s.name}: alles erledigt 🎉`); }
  });
  // Checklisten-Fortschritt auf der Pipeline-Karte
  const origCard = saveCard;
  saveCard = function (s) {
    let h = origCard(s);
    if (s.status === 'kunde') {
      const d = checkDone(s);
      h = h.replace('<div class="pc-tags">', `<div class="pc-tags"><span class="tg ${d === CHECK.length ? 'ok' : 'warn'}">☑ ${d}/${CHECK.length}</span>${aboPrice(s) ? `<span class="tg ok">${eur(aboPrice(s))}/Mon.</span>` : ''}`);
    }
    return h;
  };

  /* =====================================================================
     4) STATISTIK in der Pipeline
     ===================================================================== */
  const reached = (s, st) => STAGE_ORDER[s.status || 'neu'] >= STAGE_ORDER[st] && s.status !== 'verloren' || (s.history || []).some((h) => STAGE_ORDER[h.to] >= STAGE_ORDER[st] && h.to !== 'verloren');
  function renderStats2() {
    const box = $('#pstats'); if (!box) return;
    if (!D.saves.length) { box.innerHTML = ''; return; }
    const shown = D.saves.filter((s) => reached(s, 'kontakt'));
    const offers = D.saves.filter((s) => reached(s, 'angebot'));
    const kunden = D.saves.filter((s) => s.status === 'kunde');
    const quote = shown.length ? Math.round(kunden.length / shown.length * 100) : 0;
    const mrr = kunden.reduce((a, s) => a + aboPrice(s), 0);
    const byCat = {};
    for (const s of shown) {
      const c = CAT_LABEL[guessCat(s.mapsCategory) || guessCat(s.name) || 'sonstige'];
      byCat[c] = byCat[c] || { shown: 0, kunden: 0 };
      byCat[c].shown++; if (s.status === 'kunde') byCat[c].kunden++;
    }
    const cats = Object.entries(byCat).sort((a, b) => b[1].kunden - a[1].kunden || b[1].shown - a[1].shown);
    box.innerHTML = `<div class="pstats">
      <div><b>${D.saves.length}</b><span>Läden in der Pipeline</span></div>
      <div><b>${shown.length}</b><span>Demo gezeigt / Kontakt</span></div>
      <div><b>${offers.length}</b><span>Angebote</span></div>
      <div><b class="up">${kunden.length}</b><span>Kunden</span></div>
      <div><b>${quote} %</b><span>Abschlussquote<br><small>Kunden von gezeigten Demos</small></span></div>
      <div><b class="up">${eur(mrr)}</b><span>Abo-Einnahmen / Monat</span></div>
    </div>
    ${cats.length ? `<details class="pcats"><summary>Welche Branchen laufen am besten?</summary>
      <table><tr><th>Branche</th><th>gezeigt</th><th>Kunden</th><th>Quote</th></tr>
      ${cats.map(([c, v]) => `<tr><td>${esc(c)}</td><td>${v.shown}</td><td>${v.kunden}</td><td>${Math.round(v.kunden / v.shown * 100)} %</td></tr>`).join('')}</table></details>` : ''}`;
  }
  const origSaves = renderSaves;
  renderSaves = function () { origSaves(); renderStats2(); };

  /* =====================================================================
     5) OFFLINE-BEREIT auf Handy/iPad
     ===================================================================== */
  const origDemos = renderDemos;
  renderDemos = async function () {
    await origDemos();
    if (API.isDesktop || !('caches' in window)) return;
    const cache = await caches.open('ndw-demos');
    const meta = JSON.parse(localStorage.getItem(DEMO_META_KEY) || '{}');
    let ok = 0, total = 0;
    for (const card of $$('#demos .item')) {
      const d = demoList[card.dataset.i]; if (!d) continue;
      total++;
      const files = (meta[d.id] || {}).files || ['index.html'];
      let all = true;
      for (const p of files) if (!(await cache.match(new URL(`demo/${d.id}/${p}`, location.href).href))) { all = false; break; }
      if (all) ok++;
      card.querySelector('.meta').insertAdjacentHTML('beforeend', all ? ' <span class="offok">✔ offline bereit</span>' : ' <span class="offno">⚠ nicht vollständig – mit WLAN öffnen</span>');
    }
    const last = D._sync && D._sync.lastSync ? new Date(D._sync.lastSync).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : null;
    if (total) $('#demos-path').innerHTML = (ok === total ? `<span class="offok">✔ Alle ${total} Demos offline bereit</span>` : `<span class="offno">⚠ ${total - ok} von ${total} Demos noch nicht offline – App kurz im WLAN offen lassen</span>`) + (last ? ` · zuletzt abgeglichen ${last}` : '');
  };

  /* =====================================================================
     6) DATENSICHERUNG & UPDATES (Einstellungen, nur PC)
     ===================================================================== */
  async function renderBackup() {
    if (!API.backupInfo) return;
    const v = await API.version();
    $('#app-version').textContent = 'Version ' + v.version + (v.packaged ? '' : ' (Entwicklung)');
    const b = await API.backupInfo();
    $('#backup-box').innerHTML = b.last
      ? `✔ Automatische Sicherung jede Woche. Letzte: <b>${b.last.slice(12, 22).split('-').reverse().join('.')}</b> · ${b.files.length} von max. 8 Sicherungen in <code>${esc(b.dir)}</code>`
      : `Noch keine Sicherung. Die App sichert automatisch einmal pro Woche nach <code>${esc(b.dir)}</code>.`;
    const u = await API.updateState();
    showUpdate(u, v);
  }
  function showUpdate(u, v) {
    const t = { idle: '', checking: 'Suche nach Updates …', current: '✔ Du hast die neueste Version.', downloading: `⬇ Update ${u.version || ''} wird geladen${u.percent ? ' (' + u.percent + ' %)' : ''} …`, error: 'Update-Prüfung nicht möglich: ' + (u.error || ''), dev: 'Updates gibt es nur in der installierten App.' };
    $('#update-box').textContent = (v && !v.packaged) ? t.dev : (t[u.status] || '');
  }
  if (API.backupNow) {
    $('#backup-now').onclick = async () => { const r = await API.backupNow(); toast(r.created ? 'Gesichert: ' + r.created : 'Nichts zu sichern'); renderBackup(); };
    $('#backup-open').onclick = () => API.backupOpen();
    $('#update-check').onclick = async () => { $('#update-box').textContent = 'Suche nach Updates …'; const u = await API.updateCheck(); showUpdate(u, await API.version()); };
  }

  /* ---------- einhängen ---------- */
  const origHome = renderHome;
  renderHome = function () { origHome(); renderFollowups(); };
  const origGo2 = go;
  go = function (p) { origGo2(p); if (p === 'settings') renderBackup(); };
  function boot() {
    if (!D) return setTimeout(boot, 300);
    runAbos(); renderFollowups(); renderSaves();
    setInterval(runAbos, 6 * 3600 * 1000);
  }
  boot();
})();
