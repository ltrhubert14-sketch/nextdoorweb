/* NextDoorWeb – Kunden-Seite:
   alle Läden mit Status „Kunde ✔“ untereinander · Betreuungsminuten pro Monat (Einträge) ·
   Balken bis zum Paket-Limit + Mehrarbeit · To-do-Liste · Infos-Feld
   Daten hängen am Laden (D.saves[i]) und werden dadurch automatisch mit synchronisiert:
   s.betreuung = [{id, date, min, what}], s.todos = [{id, text, done}], s.kundenInfo = ''
   s.startcheck = { online: 'JJJJ-MM-TT', <punkt>: 'JJJJ-MM-TT' | 'na' }  Start-Checkliste vor/nach dem Online-Gang */
'use strict';
(() => {
  // Betreuungszeit laut Betreuungsvertrag § 3 Nr. 3 / Anlage 1
  const LIMIT = { basis: 15, standard: 60, premium: 120 };
  const MEHR_EUR = 15;          // je angefangene halbe Stunde (§ 7)
  const open = new Set();       // aufgeklappte Kunden
  let month = todayIso().slice(0, 7);
  const kdate = {};             // gewähltes Datum je Kunde (nur auf diesem Gerät)

  const kunden = () => D.saves.filter((s) => s.status === 'kunde').sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const monthLabel = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }); };
  const shiftMonth = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const entries = (s, m) => (s.betreuung || []).filter((e) => e.date.slice(0, 7) === m).sort((a, b) => b.date.localeCompare(a.date));
  const minutes = (s, m) => entries(s, m).reduce((a, e) => a + (e.min || 0), 0);
  const openTodos = (s) => (s.todos || []).filter((t) => !t.done).length;
  const fmtMin = (n) => n >= 60 ? `${Math.floor(n / 60)} Std ${n % 60 ? (n % 60) + ' Min' : ''}`.trim() : `${n} Min`;
  // Start-Checkliste: vor dem Online-Gang abarbeiten, Punkt 7 erst 2–4 Wochen danach
  const CHECK = [
    ['noindex', 'Kein „noindex“', 'Seiten, die gefunden werden sollen, dürfen nicht auf noindex stehen (Impressum/Datenschutz dürfen).'],
    ['sitemap', 'sitemap.xml + robots.txt', 'Sitemap mit allen Seiten, robots.txt mit „Sitemap: https://…/sitemap.xml“.'],
    ['console', 'Google Search Console + Bing', 'Seite bestätigen, Sitemap einreichen, bei Bing „Aus Google importieren“.'],
    ['redirect', 'Weiterleitungen von der alten Website', '301-Weiterleitung von jeder alten Adresse auf die passende neue Seite – sonst sind die Google-Treffer weg.', true],
    ['cta', 'Klarer Knopf oben', 'Gleich oben z. B. „Termin buchen“ oder „Jetzt anrufen“ – nicht nur ein großes Bild.'],
    ['trust', 'Aufbau + Vertrauen', 'Aufbau führt zur Anfrage (AIDA/PAS); Bewertungen, echte Fotos, Ansprechpartner.'],
    ['index', 'Bei Google gefunden?', 'In der Search Console unter „Indexierung“ prüfen, ob die Seiten drin sind.', false, 14]
  ];
  const sc = (s) => s.startcheck || {};
  const checkDone = (s) => CHECK.filter(([k]) => sc(s)[k]).length;
  const addDays = (iso, n) => { const d = parseDay(iso); d.setDate(d.getDate() + n); return isoDay(d); };
  function checkTag(s) {
    const n = checkDone(s);
    if (n === CHECK.length) return '<span class="tg ok">✔ Start-Check</span>';
    const due = sc(s).online && !sc(s).index && todayIso() >= addDays(sc(s).online, 14);
    return `<span class="tg ${due || !sc(s).online ? 'warn' : ''}">Start-Check ${n}/${CHECK.length}${due ? ' · Google prüfen!' : ''}</span>`;
  }
  function checkSection(s) {
    const c = sc(s);
    return `<section class="kcheck">
      <h3>Start-Check <span class="muted">${checkDone(s)}/${CHECK.length} · vor dem Online-Gang</span></h3>
      <label class="kdate muted">Online seit: <input type="date" data-k="sc-online" value="${esc(c.online || '')}"></label>
      <ul class="kchecks">${CHECK.map(([k, l, hint, na, after]) => {
        const v = c[k];
        const wait = after && !v ? (c.online ? (todayIso() >= addDays(c.online, after) ? ' <b class="kdue">jetzt fällig</b>' : ` <small class="muted">ab ${fmtShort(addDays(c.online, after))}</small>`) : ' <small class="muted">nach dem Online-Gang</small>') : '';
        return `<li data-sc="${k}" class="${v ? 'done' : ''}">
          <label><input type="checkbox" data-k="sc" ${v ? 'checked' : ''}> <span><b>${l}</b>${wait}${v === 'na' ? ' <small class="muted">· nicht nötig</small>' : v ? ` <small class="muted">· ${fmtShort(v)}</small>` : ''}<small class="muted kh">${hint}</small></span></label>
          ${na && !v ? '<button class="link" data-k="sc-na">keine alte Website</button>' : ''}
        </li>`;
      }).join('')}</ul>
    </section>`;
  }
  const findS = (el) => D.saves.find((x) => x.id === el.closest('[data-kid]')?.dataset.kid);

  function bar(s) {
    const used = minutes(s, month), lim = LIMIT[s.package];
    if (!lim) return `<div class="kbar none"><span class="kmin">${fmtMin(used)}</span><small class="muted">${s.package === 'individuell' ? 'Paket individuell' : 'kein Paket gewählt'}</small></div>`;
    const over = Math.max(0, used - lim);
    const pct = Math.min(100, Math.round(used / lim * 100));
    const cls = over ? 'over' : pct >= 80 ? 'warn' : 'ok';
    return `<div class="kbar ${cls}">
      <span class="kmin">${used} / ${lim} Min</span>
      <div class="ktrack"><i style="width:${pct}%"></i></div>
      ${over ? `<small class="kover">+${over} Min Mehrarbeit · ${eur(Math.ceil(over / 30) * MEHR_EUR)}</small>` : `<small class="muted">noch ${lim - used} Min frei</small>`}
    </div>`;
  }

  function row(s) {
    const pk = PACKAGES[s.package];
    const isOpen = open.has(s.id);
    const ents = entries(s, month);
    const todos = s.todos || [];
    const ot = openTodos(s);
    return `<div class="krow ${isOpen ? 'open' : ''}" data-kid="${s.id}">
      <div class="khead">
        <button class="kname" data-k="toggle" aria-expanded="${isOpen}">
          <span class="kchev">${isOpen ? '▾' : '▸'}</span>
          <b>${esc(s.name)}</b>
          ${pk ? `<span class="tg">${pk[0]}${pk[1] ? ' · ' + pk[1] + ' €' : ''}</span>` : ''}
          ${ot ? `<span class="tg warn">☐ ${ot} To-do${ot > 1 ? 's' : ''}</span>` : ''}
          ${s.kundenInfo ? '<span class="tg">ℹ Infos</span>' : ''}
          ${checkTag(s)}
        </button>
        ${bar(s)}
        <form class="kadd" data-k="add">
          <input name="min" type="number" min="1" max="600" step="1" inputmode="numeric" placeholder="Min" aria-label="Minuten" required>
          <input name="what" placeholder="Was gemacht? (z. B. Öffnungszeiten geändert)" aria-label="Was gemacht">
          <button class="btn sm" type="submit">+ Eintragen</button>
        </form>
      </div>
      ${isOpen ? `<div class="kbody">
        ${checkSection(s)}
        <section>
          <h3>Zeit im ${monthLabel(month)}</h3>
          ${ents.length ? `<ul class="klog">${ents.map((e) => `<li data-eid="${e.id}">
              <span class="kd">${fmtShort(e.date)}</span><b>${e.min} Min</b><span class="kw">${esc(e.what || '—')}</span>
              <button class="icon sm" data-k="del-entry" title="Eintrag löschen" aria-label="Eintrag löschen">×</button></li>`).join('')}</ul>`
            : '<p class="muted">Noch nichts eingetragen.</p>'}
          <label class="kdate muted">Datum für neue Einträge: <input type="date" data-k="date" value="${kdate[s.id] || todayIso()}"></label>
        </section>
        <section>
          <h3>To-dos <span class="muted">${ot} offen</span></h3>
          <ul class="ktodos">${todos.map((t) => `<li data-tid="${t.id}" class="${t.done ? 'done' : ''}">
              <label><input type="checkbox" data-k="todo-done" ${t.done ? 'checked' : ''}> <span>${esc(t.text)}</span></label>
              <button class="icon sm" data-k="del-todo" title="To-do löschen" aria-label="To-do löschen">×</button></li>`).join('')}</ul>
          <form class="ktodoadd" data-k="add-todo"><input name="t" placeholder="Neues To-do, z. B. neue Speisekarte hochladen" aria-label="Neues To-do" required><button class="btn sm ghost" type="submit">+</button></form>
        </section>
        <section>
          <h3>Wichtige Infos</h3>
          <textarea data-k="info" rows="6" placeholder="Ansprechpartner, Domain, Wünsche, Besonderheiten … (keine Passwörter!)">${esc(s.kundenInfo || '')}</textarea>
          <div class="row"><button class="btn sm ghost" data-k="akte">Laden-Akte öffnen</button></div>
        </section>
      </div>` : ''}
    </div>`;
  }

  function renderKunden() {
    const page = $('#page-kunden'); if (!page || !D) return;
    const list = kunden();
    const cnt = list.reduce((a, s) => a + openTodos(s), 0);
    $('#cnt-kunden').textContent = cnt || '';
    $('#k-month').textContent = monthLabel(month);
    const total = list.reduce((a, s) => a + minutes(s, month), 0);
    $('#k-sum').textContent = list.length ? `${list.length} Kunde${list.length > 1 ? 'n' : ''} · ${fmtMin(total)} im ${monthLabel(month)}` : '';
    // Eingaben nicht wegwerfen, während jemand tippt
    const act = document.activeElement;
    if (act && page.contains(act) && (act.tagName === 'TEXTAREA' || act.tagName === 'INPUT') && act.value) return;
    $('#kunden').innerHTML = list.length ? list.map(row).join('')
      : `<div class="bigempty">Noch keine Kunden.<br><br>Sobald ihr einen Laden in der Pipeline auf „Kunde ✔“ setzt, erscheint er hier.<br><br><button class="btn" data-go="saves">Zur Pipeline</button></div>`;
  }
  window.renderKunden = renderKunden;

  // bei jeder Änderung an den Läden mit aktualisieren
  const origRS = renderSaves;
  renderSaves = function () { origRS.apply(this, arguments); renderKunden(); };

  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-page="kunden"],[data-go="kunden"]')) setTimeout(renderKunden);
    const page = e.target.closest('#page-kunden'); if (!page) return;
    if (e.target.id === 'k-prev') { month = shiftMonth(month, -1); return renderKunden(); }
    if (e.target.id === 'k-next') { month = shiftMonth(month, 1); return renderKunden(); }
    if (e.target.id === 'k-now') { month = todayIso().slice(0, 7); return renderKunden(); }
    const b = e.target.closest('[data-k]'); if (!b) return;
    const s = findS(b); if (!s) return;
    const k = b.dataset.k;
    if (k === 'toggle') { open.has(s.id) ? open.delete(s.id) : open.add(s.id); return renderKunden(); }
    if (k === 'akte') { go('saves'); openAkte(s.id); return; }
    if (k === 'sc-na') { s.startcheck = { ...sc(s), [b.closest('[data-sc]').dataset.sc]: 'na' }; persist(); return renderSaves(); }
    if (k === 'del-entry') {
      const id = b.closest('[data-eid]').dataset.eid;
      const idx = (s.betreuung || []).findIndex((x) => x.id === id); if (idx < 0) return;
      const item = s.betreuung[idx];
      undoable(`${item.min} Min bei ${s.name} gelöscht`, () => s.betreuung.splice(idx, 1), () => s.betreuung.splice(idx, 0, item), renderSaves);
    }
    if (k === 'del-todo') {
      const id = b.closest('[data-tid]').dataset.tid;
      const idx = (s.todos || []).findIndex((x) => x.id === id); if (idx < 0) return;
      const item = s.todos[idx];
      undoable(`To-do „${item.text}“ gelöscht`, () => s.todos.splice(idx, 1), () => s.todos.splice(idx, 0, item), renderSaves);
    }
  });

  document.addEventListener('submit', (e) => {
    const f = e.target.closest('#page-kunden form[data-k]'); if (!f) return;
    e.preventDefault();
    const s = findS(f); if (!s) return;
    if (f.dataset.k === 'add') {
      const min = parseInt(f.min.value, 10);
      if (!(min > 0)) return toast('Bitte Minuten eingeben');
      // Datum: aus dem Feld im aufgeklappten Bereich, sonst heute bzw. im gewählten Monat der 1.
      let date = kdate[s.id] || todayIso();
      if (date.slice(0, 7) !== month) date = month === todayIso().slice(0, 7) ? todayIso() : `${month}-01`;
      s.betreuung = [...(s.betreuung || []), { id: uid(), date, min, what: f.what.value.trim() }];
      f.reset(); persist(); renderSaves();
      const lim = LIMIT[s.package], used = minutes(s, month);
      toast(lim && used > lim ? `${s.name}: Paket-Zeit überschritten (${used}/${lim} Min) – Mehrarbeit vorher absprechen` : `${min} Min bei ${s.name} eingetragen`);
    }
    if (f.dataset.k === 'add-todo') {
      const t = f.t.value.trim(); if (!t) return;
      s.todos = [...(s.todos || []), { id: uid(), text: t, done: false }];
      f.reset(); persist(); renderSaves();
      $(`#page-kunden [data-kid="${s.id}"] .ktodoadd input`)?.focus();
    }
  });

  document.addEventListener('change', (e) => {
    const el = e.target.closest('#page-kunden [data-k]'); if (!el) return;
    const s = findS(el); if (!s) return;
    if (el.dataset.k === 'todo-done') {
      const t = (s.todos || []).find((x) => x.id === el.closest('[data-tid]').dataset.tid); if (!t) return;
      t.done = el.checked; persist(); renderSaves();
    }
    if (el.dataset.k === 'sc') {
      const key = el.closest('[data-sc]').dataset.sc, c = { ...sc(s) };
      if (el.checked) c[key] = todayIso(); else delete c[key];
      s.startcheck = c; persist(); renderSaves();
    }
    if (el.dataset.k === 'sc-online') { const c = { ...sc(s) }; if (el.value) c.online = el.value; else delete c.online; s.startcheck = c; persist(); renderSaves(); }
    if (el.dataset.k === 'date') { kdate[s.id] = el.value || todayIso(); if (el.value) month = el.value.slice(0, 7); renderKunden(); }
  });

  // Infos: speichern beim Tippen (verzögert), ohne die Liste neu aufzubauen
  let infoT = null;
  document.addEventListener('input', (e) => {
    const el = e.target.closest('#page-kunden textarea[data-k="info"]'); if (!el) return;
    const s = findS(el); if (!s) return;
    clearTimeout(infoT);
    infoT = setTimeout(() => { s.kundenInfo = el.value; persist(); }, 400);
  });
  document.addEventListener('focusout', (e) => {
    if (e.target.matches?.('#page-kunden textarea[data-k="info"]')) setTimeout(renderKunden, 450);
  });

  if (D) renderKunden();
})();
