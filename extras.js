/* NextDoorWeb – Erweiterungen:
   Start-Animation · Laden-Akte · Präsentations-Modus · Cockpit · Wochen-Rückblick ·
   Suche (Strg+K) · Tastenkürzel · Konfetti · Eingabefenster */
'use strict';
(() => {
  const fileUrl = (p) => 'file:///' + encodeURI(String(p).replace(/\\/g, '/')).replace(/#/g, '%23');
  const typing = (el) => el && (el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName));
  const anyModalOpen = () => $$('.modal:not([hidden]), .drawer:not([hidden]), .present:not([hidden]), .demo-overlay:not([hidden])').length > 0;

  /* ---------- Start-Animation ---------- */
  const sp = $('#splash');
  if (sp) { setTimeout(() => sp.classList.add('out'), 750); setTimeout(() => sp.remove(), 1300); }

  /* ---------- Eingabefenster (statt prompt, das es in der App nicht gibt) ---------- */
  function ask({ title, text = '', label = '', value = '', yes = 'OK', no = 'Überspringen', inputmode = 'text' }) {
    return new Promise((resolve) => {
      const f = $('#f-ask');
      $('#ask-title').textContent = title;
      $('#ask-text').textContent = text;
      $('#ask-label span').textContent = label;
      $('#ask-label').hidden = !label;
      f.v.value = value; f.v.inputMode = inputmode;
      $('#ask-yes').textContent = yes; $('#ask-no').textContent = no;
      $('#ask').hidden = false;
      setTimeout(() => f.v.focus(), 30);
      const done = (v) => { $('#ask').hidden = true; f.onsubmit = null; $('#ask-no').onclick = null; resolve(v); };
      f.onsubmit = (e) => { e.preventDefault(); done(f.v.value); };
      $('#ask-no').onclick = () => done(null);
    });
  }

  /* ---------- Konfetti ---------- */
  function confetti() {
    const cv = $('#confetti');
    cv.style.display = 'block';
    const dpr = window.devicePixelRatio || 1;
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
    const g = cv.getContext('2d'); g.scale(dpr, dpr);
    const cols = ['#39ff6a', '#eef7ee', '#ffd23f', '#16c70c', '#ff3b5c'];
    const P = Array.from({ length: 160 }, () => ({
      x: innerWidth / 2 + (Math.random() - .5) * 200, y: innerHeight * .35,
      vx: (Math.random() - .5) * 16, vy: -Math.random() * 15 - 4,
      r: Math.random() * 6 + 3, c: cols[(Math.random() * cols.length) | 0], a: Math.random() * 6, va: (Math.random() - .5) * .4
    }));
    const t0 = performance.now();
    (function frame(t) {
      g.clearRect(0, 0, innerWidth, innerHeight);
      P.forEach((p) => {
        p.vy += .45; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.a += p.va;
        g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.fillStyle = p.c; g.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); g.restore();
      });
      if (t - t0 < 2800) requestAnimationFrame(frame);
      else { g.clearRect(0, 0, innerWidth, innerHeight); cv.style.display = 'none'; }
    })(t0);
  }
  window.confetti = confetti;
  window.ask = ask;

  /* ---------- Neuer Kunde: Konfetti + erste Einnahme eintragen ---------- */
  window.onStatusChanged = async (s, from, to) => {
    if (to !== 'kunde') return;
    if (!s.kundeSeit) { s.kundeSeit = todayIso(); persist(); }
    confetti();
    const pk = PACKAGES[s.package];
    const v = await ask({
      title: `🎉 ${s.name} ist Kunde!`,
      text: 'Soll ich die erste Zahlung als offen eintragen? Sobald das Geld da ist, hakt ihr sie auf Home als bezahlt ab – dann geht eure Skala nach oben. (Tipp: Unter „Verträge“ gibt es die fertige Rechnung, die trägt sich selbst ein.)',
      label: 'Betrag in €', value: pk && pk[1] ? String(pk[1]) : '', yes: 'Als offen eintragen', inputmode: 'decimal'
    });
    const amount = v && Math.abs(parseFloat(String(v).replace(/\s|€/g, '').replace(',', '.')));
    if (amount) {
      D.income.push({ id: uid(), date: todayIso(), amount, note: `Kunde: ${s.name}`, status: 'offen', saveId: s.id });
      persist(); renderHome();
      toast(`${eur(amount)} als offen eingetragen – Glückwunsch!`);
    }
  };

  /* =====================================================================
     LADEN-AKTE: alles zu einem Laden an einem Ort
     ===================================================================== */
  let cur = null;
  const val = (x) => esc(x || '');
  function eventsOf(s) { return D.events.filter((e) => e.saveId === s.id).sort(sortEv); }

  window.openAkte = (id) => {
    cur = D.saves.find((s) => s.id === id);
    if (!cur) return;
    renderAkte();
    $('#akte').hidden = false; $('#akte-bg').hidden = false;
    requestAnimationFrame(() => $('#akte').classList.add('in'));
  };
  function renderAkte() {
    const s = cur;
    const did = demoIdOf(s);
    const evs = eventsOf(s);
    const pk = s.package || '';
    const hist = [{ t: s.created, to: 'neu' }, ...(s.history || [])].filter((h) => h.t);
    $('#akte').innerHTML = `
      <div class="ak-h">
        <div><p class="eyebrow">Laden-Akte</p><h2>${esc(s.name)}</h2>${s.mapsCategory ? `<div class="muted">${esc(s.mapsCategory)}</div>` : ''}</div>
        <button class="x big" id="ak-close" title="Schließen (Esc)">×</button>
      </div>

      <div class="ak-stages">${STAGES.map(([k, l]) => `<button class="stg ${k === (s.status || 'neu') ? 'on' : ''} ${k}" data-stage="${k}">${l}</button>`).join('')}</div>

      <div class="ak-actions">
        ${did ? '<button class="btn sm" data-a="present">▶ Vor Kunde zeigen</button><button class="btn sm ghost" data-a="demo">Demo öffnen</button>'
              : (API.isDesktop ? '<button class="btn sm" data-a="build">Demo bauen lassen</button>' : '')}
        <button class="btn sm ghost" data-a="maps">Google Maps</button>
        ${API.isDesktop ? '<button class="btn sm ghost" data-a="mail">E-Mail-Entwurf</button>' : ''}
        <button class="btn sm ghost" data-a="event">+ Termin</button>
      </div>

      ${window.akteExtras ? window.akteExtras(s) : ''}

      <section class="ak-sec">
        <h3>Kontakt</h3>
        <div class="two">
          <label>Ansprechpartner<input data-f="contact" value="${val(s.contact)}" placeholder="z. B. Ali (Inhaber)"></label>
          <label>Telefon<input data-f="phone" value="${val(s.phone)}" placeholder="02421 …" inputmode="tel"></label>
        </div>
        <div class="two">
          <label>E-Mail<input data-f="email" value="${val(s.email)}" placeholder="info@…"></label>
          <label>Website<input data-f="website" value="${val(s.website)}" placeholder="falls vorhanden"></label>
        </div>
        <label>Adresse<input data-f="address" value="${val(s.address)}" placeholder="Straße Nr., PLZ Ort (für Verträge)"></label>
        ${s.phone ? `<a class="link" href="tel:${esc(s.phone.replace(/[^\d+]/g, ''))}">📞 ${esc(s.phone)} anrufen</a>` : ''}
      </section>

      <section class="ak-sec">
        <h3>Paket & Preis</h3>
        <div class="seg ak-pk">
          ${Object.entries(PACKAGES).map(([k, [l, p]]) => `<button type="button" data-pk="${k}" class="${pk === k ? 'on plus' : ''}">${l}${p ? ` · ${p} €/Monat` : ''}</button>`).join('')}
        </div>
        ${pk === 'individuell' ? `<label>Preis pro Monat (€)<input data-f="price" value="${val(s.price)}" inputmode="decimal"></label>` : ''}
      </section>

      <section class="ak-sec">
        <h3>Notizen</h3>
        <textarea data-f="notes" rows="5" placeholder="Was wurde besprochen? Wünsche, Einwände, nächster Schritt …">${val(s.notes)}</textarea>
      </section>

      <section class="ak-sec">
        <h3>Termine <button class="link" data-a="event">+ neu</button></h3>
        ${evs.length ? `<ul class="evlist">${evs.map((e) => evItem(e)).join('')}</ul>` : '<p class="muted">Noch keine Termine mit diesem Laden.</p>'}
      </section>

      ${API.isDesktop ? `<section class="ak-sec">
        <h3>E-Mails</h3>
        <div id="ak-mails">${s.email ? '<button class="btn sm ghost" data-a="loadmails">E-Mails mit diesem Laden anzeigen</button>' : '<p class="muted">Trag oben eine E-Mail-Adresse ein, dann siehst du hier alle Mails mit dem Laden.</p>'}</div>
      </section>` : ''}

      <section class="ak-sec">
        <h3>Verlauf</h3>
        <ul class="hist">${hist.slice().reverse().map((h) => `<li><span>${new Date(h.t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' })}</span>${esc(STATUS[h.to] || h.to)}</li>`).join('')}</ul>
      </section>

      <button class="btn sm danger" data-a="delete">Laden löschen</button>`;
  }
  const closeAkte = () => {
    $('#akte').classList.remove('in');
    $('#akte-bg').hidden = true;
    setTimeout(() => { $('#akte').hidden = true; }, 180);
    cur = null;
  };
  $('#akte-bg').onclick = closeAkte;
  let akSave = null;
  $('#akte').addEventListener('input', (e) => {
    const f = e.target.dataset.f; if (!f || !cur) return;
    cur[f] = e.target.value;
    clearTimeout(akSave); akSave = setTimeout(() => { persist(); renderSaves(); }, 400);
  });
  $('#akte').addEventListener('click', async (e) => {
    const s = cur; if (!s) return;
    if (e.target.closest('#ak-close')) return closeAkte();
    const stg = e.target.closest('[data-stage]')?.dataset.stage;
    if (stg) { setStatus(s, stg); renderAkte(); return; }
    const pk = e.target.closest('[data-pk]')?.dataset.pk;
    if (pk) { s.package = s.package === pk ? '' : pk; persist(); renderSaves(); renderAkte(); return; }
    const ev = e.target.closest('[data-ev]');
    if (ev) { closeAkte(); return; } // Termin-Klick öffnet den Termin (globaler Handler)
    const mailRow = e.target.closest('[data-mailuid]');
    if (mailRow) { closeAkte(); window.NDWMail.show(mailRow.dataset.acc, mailRow.dataset.folder, Number(mailRow.dataset.mailuid)); return; }
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    if (a === 'present') { closeAkte(); presentSave(s); }
    if (a === 'demo') openSaveDemo(s);
    if (a === 'build') requestDemo(s);
    if (a === 'maps') {
      if (!s.url) return toast('Kein Google-Maps-Link gespeichert');
      if (API.isDesktop) { closeAkte(); go('work'); setTimeout(() => wv && wv !== 'none' && wv.loadURL(s.url), 300); }
      else window.open(s.url, '_blank');
    }
    if (a === 'mail') { closeAkte(); openMail(s, false); }
    if (a === 'event') { const id = s.id; closeAkte(); openEvent(null, todayIso(), { saveId: id, name: s.name + ': ', label: s.name }); }
    if (a === 'loadmails') loadMails(s);
    if (a === 'delete') {
      closeAkte();
      const idx = D.saves.indexOf(s);
      undoable(`„${s.name}“ gelöscht`, () => { D.saves = D.saves.filter((x) => x !== s); forget('save', s.id); },
        () => { D.saves.splice(idx, 0, s); }, () => { renderSaves(); renderStats(); });
    }
  });
  async function loadMails(s) {
    const box = $('#ak-mails');
    box.innerHTML = '<div class="skel" style="height:42px"></div><div class="skel" style="height:42px;margin-top:6px"></div>';
    await loadMailAccounts();
    const accs = mailAccs.filter((a) => a.hasPassword);
    if (!accs.length) { box.innerHTML = '<p class="muted">Kein Postfach eingerichtet (Einstellungen → E-Mail-Konten).</p>'; return; }
    const all = [];
    for (const acc of accs) {
      try { (await window.NDWMail.search(acc.address, s.email)).forEach((m) => all.push({ ...m, acc: acc.address })); }
      catch (err) { box.innerHTML = `<p class="merr">${esc(err.message)}</p>`; return; }
    }
    all.sort((a, b) => b.date.localeCompare(a.date));
    box.innerHTML = all.length
      ? `<ul class="akmails">${all.map((m) => `<li data-mailuid="${m.uid}" data-folder="${esc(m.folder)}" data-acc="${esc(m.acc)}">
          <span class="dir ${m.sent ? 'out' : 'in'}">${m.sent ? '↗' : '↙'}</span>
          <span class="s">${esc(m.subject)}</span><span class="muted">${new Date(m.date).toLocaleDateString('de-DE')}</span></li>`).join('')}</ul>`
      : '<p class="muted">Noch keine E-Mails mit dieser Adresse.</p>';
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#akte').hidden) closeAkte(); });

  /* =====================================================================
     PRÄSENTATIONS-MODUS: Intro → Demo → Angebot → Interesse eintragen
     ===================================================================== */
  let P = null; // { demo, save }
  async function demoFor(s) {
    const id = demoIdOf(s);
    const list = (await API.listDemos(D.settings.demosFolder)).demos;
    return list.find((d) => (d.id || NDWSync.slug(d.name)) === id) || null;
  }
  async function presentSave(s) {
    const d = await demoFor(s);
    if (!d) return toast('Die Demo ist auf diesem Gerät noch nicht da.');
    startPresentation(d, s);
  }
  window.startPresentation = async (d, save) => {
    const id = d.id || NDWSync.slug(d.name);
    P = { demo: d, save: save || D.saves.find((s) => demoIdOf(s) === id) || null };
    const pr = $('#present');
    $('#pfor').textContent = 'für ' + (P.save ? P.save.name : prettyName(d.name));
    $('#poffer').hidden = true;
    $('#pintro').classList.remove('gone');
    pr.hidden = false;
    pr.classList.remove('demo');
    const fr = $('#pframe');
    fr.removeAttribute('srcdoc');
    if (API.isDesktop) fr.src = fileUrl(d.file);
    else if (navigator.serviceWorker && navigator.serviceWorker.controller) fr.src = d.url;
    else {
      const res = await caches.open('ndw-demos').then((c) => c.match(new URL(d.url, location.href).href));
      if (res) fr.srcdoc = await res.text(); else fr.src = d.url;
    }
    fr.onload = () => {
      try {
        const doc = fr.contentDocument;
        doc.addEventListener('touchstart', (ev) => { if (ev.touches.length >= 3) showOffer(); }, { passive: true });
        doc.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') showOffer(); });
      } catch {}
    };
    setTimeout(() => { $('#pintro').classList.add('gone'); pr.classList.add('demo'); }, 1700);
    if (!sessionStorage.getItem('ndw-present-hint')) {
      sessionStorage.setItem('ndw-present-hint', '1');
      setTimeout(() => toast(API.isDesktop ? 'Weiter zum Angebot: Esc oder Knopf unten rechts' : 'Weiter zum Angebot: mit 3 Fingern tippen oder unten links lange drücken'), 1800);
    }
  };
  function showOffer() {
    if (!P) return;
    const s = P.save;
    $('#poffer').innerHTML = `
      <div class="po-in">
        <svg class="pmark sm" viewBox="0 0 40 52"><path d="M5 49V11a7 7 0 0 1 7-7h16a7 7 0 0 1 7 7v38" fill="none" stroke="currentColor" stroke-width="4.2" stroke-linecap="round"/><rect x="13.5" y="19" width="9" height="2.8" rx="1.4" class="g"/><rect x="11" y="31" width="8" height="2.8" rx="1.4" class="g"/><circle cx="29.2" cy="33" r="2.6" class="g"/></svg>
        <h1>Eure neue Website</h1>
        <p class="po-sub">Erst zahlen, wenn sie euch gefällt.</p>
        <div class="po-cards">
          <div class="po-card"><b>Basis</b><div class="po-price">20 €<small>/Monat</small></div></div>
          <div class="po-card hi"><span class="po-rec">Empfohlen</span><b>Standard</b><div class="po-price">30 €<small>/Monat</small></div></div>
          <div class="po-card"><b>Premium</b><div class="po-price">50 €<small>/Monat</small></div><small class="muted">2 Std. statt 60 €</small></div>
        </div>
        <ul class="po-list"><li>✔ Domain immer dabei</li><li>✔ Änderungen in 1–3 Werktagen</li><li>✔ Kein Risiko – erst zahlen, wenn's passt</li></ul>
        <form id="f-lead" class="form po-form">
          <h3>Interesse? Kurz eintragen – wir melden uns.</h3>
          <div class="two">
            <label>Name<input name="contact" value="${val(s && s.contact)}" autocomplete="off"></label>
            <label>Telefon<input name="phone" value="${val(s && s.phone)}" inputmode="tel" autocomplete="off"></label>
          </div>
          <label>E-Mail<input name="email" value="${val(s && s.email)}" inputmode="email" autocomplete="off"></label>
          <div class="seg" id="lead-pk">
            <button type="button" data-v="basis">Basis</button><button type="button" data-v="standard" class="on plus">Standard</button><button type="button" data-v="premium">Premium</button><button type="button" data-v="">Noch offen</button>
          </div>
          <button class="btn" type="submit">Interesse speichern</button>
        </form>
        <div class="row po-btns"><button class="btn sm ghost" id="po-back">← Zurück zur Demo</button><button class="btn sm ghost" id="po-end">Beenden</button></div>
      </div>`;
    $('#poffer').hidden = false;
  }
  $('#poffer').addEventListener('click', (e) => {
    const b = e.target.closest('#lead-pk button');
    if (b) $$('#lead-pk button').forEach((x) => { x.classList.toggle('on', x === b); x.classList.toggle('plus', x === b); });
    if (e.target.id === 'po-back') $('#poffer').hidden = true;
    if (e.target.id === 'po-end') endPresentation();
  });
  $('#poffer').addEventListener('submit', (e) => {
    if (e.target.id !== 'f-lead') return;
    e.preventDefault();
    const f = e.target;
    const pkg = $('#lead-pk button.on')?.dataset.v || '';
    let s = P.save;
    if (!s) {
      const id = P.demo.id || NDWSync.slug(P.demo.name);
      s = { id: uid(), name: prettyName(P.demo.name), url: '', created: new Date().toISOString(), status: 'fertig', demoId: id };
      D.saves.unshift(s);
      P.save = s;
    }
    for (const k of ['contact', 'phone', 'email']) if (f[k].value.trim()) s[k] = f[k].value.trim();
    if (pkg) s.package = pkg;
    s.notes = ((s.notes ? s.notes + '\n' : '') + `${new Date().toLocaleDateString('de-DE')}: Demo vor Ort gezeigt – Interesse${pkg ? ' an ' + PACKAGES[pkg][0] : ''}.`).trim();
    if (STAGE_ORDER[s.status || 'neu'] < STAGE_ORDER.angebot) setStatus(s, 'angebot'); else { persist(); renderSaves(); }
    $('#poffer .po-form').innerHTML = '<div class="po-thanks">✔ Danke! Wir melden uns bei euch.</div>';
    confetti();
  });
  function endPresentation() {
    $('#present').hidden = true; $('#pframe').removeAttribute('srcdoc'); $('#pframe').src = 'about:blank';
    $('#poffer').hidden = true; P = null;
  }
  // Gesten: Ecke unten links lange drücken; am PC Esc oder der Knopf
  (() => {
    let t = null;
    const c = $('#pcorner');
    const start = (e) => { e.preventDefault(); t = setTimeout(showOffer, 700); };
    const stop = () => clearTimeout(t);
    c.addEventListener('touchstart', start, { passive: false });
    c.addEventListener('mousedown', start);
    ['touchend', 'touchcancel', 'mouseup', 'mouseleave'].forEach((ev) => c.addEventListener(ev, stop));
  })();
  if (API.isDesktop) {
    const nb = document.createElement('button');
    nb.className = 'pnext'; nb.textContent = 'Zum Angebot →'; nb.onclick = showOffer;
    $('#present').appendChild(nb);
  }
  document.addEventListener('keydown', (e) => {
    if ($('#present').hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); $('#poffer').hidden ? showOffer() : endPresentation(); }
  });
  // „Vor Kunde zeigen“ auf der Demos-Seite
  $('#demos').addEventListener('click', (e) => {
    const b = e.target.closest('[data-present]'); if (!b) return;
    e.stopPropagation();
    startPresentation(demoList[b.closest('.item').dataset.i]);
  }, true);

  /* =====================================================================
     COCKPIT + WOCHEN-RÜCKBLICK (Startseite)
     ===================================================================== */
  function countUp(el) {
    const end = Number(el.dataset.n) || 0;
    if (!end) { el.textContent = '0'; return; }
    const t0 = performance.now();
    (function f(t) {
      const p = Math.min(1, (t - t0) / 650);
      el.textContent = Math.round(end * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(f);
    })(t0);
  }
  function renderCockpit() {
    const t = todayIso();
    const today = D.events.filter((e) => e.date === t).sort(sortEv);
    const ready = D.saves.filter((s) => s.status === 'fertig');
    const offers = D.saves.filter((s) => s.status === 'angebot');
    const openSteps = D.steps.filter((s) => !s.done);
    const unread = Number(($('#cnt-mail') || {}).textContent) || 0;
    const parts = [];
    if (today.length) parts.push(`${today.length} Termin${today.length > 1 ? 'e' : ''} (${today.map((e) => (e.time ? e.time + ' ' : '') + e.name).join(', ')})`);
    if (ready.length) parts.push(`${ready.length} Demo${ready.length > 1 ? 's' : ''} bereit zum Zeigen`);
    if (offers.length) parts.push(`${offers.length} Angebot${offers.length > 1 ? 'e' : ''} warten auf Antwort`);
    if (unread) parts.push(`${unread} ungelesene E-Mail${unread > 1 ? 's' : ''}`);
    const tiles = [
      ['cal', today.length, 'Termine heute', '📅'],
      ['saves', ready.length, 'Demos bereit', '🖥'],
      ['saves', offers.length, 'Angebote offen', '⏳'],
      ['steps', openSteps.length, 'Offene Steps', '✅'],
      ...(API.isDesktop ? [['mail', unread, 'Ungelesene Mails', '✉']] : [])
    ];
    $('#cockpit').innerHTML = `
      <p class="ck-line">${parts.length ? '<b>Heute:</b> ' + esc(parts.join(' · ')) : '<b>Heute ist nichts Dringendes offen.</b> Zeit, neue Läden zu finden 💪'}</p>
      <div class="ck-tiles">${tiles.map(([to, n, l, i]) => `<button class="ck ${n ? 'hot' : ''}" data-ck="${to}"><span class="ck-i">${i}</span><span class="ck-n" data-n="${n}">0</span><span class="ck-l">${l}</span></button>`).join('')}</div>`;
    $$('#cockpit .ck-n').forEach(countUp);
  }
  $('#cockpit').addEventListener('click', (e) => {
    const to = e.target.closest('[data-ck]')?.dataset.ck; if (!to) return;
    if (to === 'steps') { $('#f-step').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('#f-step').text.focus(); }
    else go(to);
  });

  const weekKey = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return isoDay(x); };
  function renderRecap() {
    const thisWeek = weekKey(new Date());
    if (D.settings.recapSeen === thisWeek || !D.saves.length && !D.income.length && !D.events.length) { $('#recap').innerHTML = ''; return; }
    const start = parseDay(thisWeek); start.setDate(start.getDate() - 7);
    const end = parseDay(thisWeek);
    const inWeek = (iso) => { if (!iso) return false; const d = new Date(iso.length === 10 ? iso + 'T12:00' : iso); return d >= start && d < end; };
    const moved = (to) => D.saves.filter((s) => (s.history || []).some((h) => h.to === to && inWeek(h.t))).length;
    const stats = [
      [D.saves.filter((s) => inWeek(s.created)).length, 'Läden gespeichert'],
      [moved('fertig') || D.saves.filter((s) => inWeek(s.demoDone)).length, 'Demos fertig'],
      [moved('kontakt'), 'Läden besucht/angerufen'],
      [moved('kunde'), 'neue Kunden'],
      [D.events.filter((e) => inWeek(e.date)).length, 'Termine']
    ];
    const money = D.income.filter((e) => inWeek(e.date)).reduce((a, e) => a + e.amount, 0);
    $('#recap').innerHTML = `<div class="card recap home-block">
      <div class="cardhead"><h2>Rückblick letzte Woche</h2><button class="x" id="recap-x" title="Ausblenden">×</button></div>
      <div class="rc">${stats.map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join('')}
        <div><b class="${money >= 0 ? 'up' : 'down'}">${eur(Math.round(money * 100) / 100, true)}</b><span>Gewinn/Verlust</span></div></div>
    </div>`;
  }
  $('#recap').addEventListener('click', (e) => {
    if (e.target.id !== 'recap-x') return;
    D.settings.recapSeen = weekKey(new Date()); persist(); renderRecap();
  });

  const origRenderHome = renderHome;
  renderHome = function () { origRenderHome(); renderCockpit(); renderRecap(); };
  if (D) renderHome();
  // Zahl ungelesener Mails ändert sich -> Cockpit nachziehen
  const cm = $('#cnt-mail');
  if (cm) new MutationObserver(() => { if ($('#page-home').classList.contains('act')) renderCockpit(); }).observe(cm, { childList: true, characterData: true, subtree: true });

  /* =====================================================================
     SUCHE (Strg + K) + TASTENKÜRZEL
     ===================================================================== */
  let palItems = [], palSel = 0, demoCache = [];
  async function openPalette() {
    demoCache = (await API.listDemos(D.settings.demosFolder)).demos;
    $('#palette').hidden = false;
    $('#pal-input').value = '';
    renderPalette();
    setTimeout(() => $('#pal-input').focus(), 20);
  }
  const closePalette = () => { $('#palette').hidden = true; };
  function palSource() {
    const pages = [
      ['🏠', 'Home', 'Seite', () => go('home')], ['📊', 'Pipeline', 'Seite', () => go('saves')], ['🖥', 'Demos', 'Seite', () => go('demos')],
      ['📅', 'Kalender', 'Seite', () => go('cal')], ['⚙', 'Einstellungen', 'Seite', () => go('settings')],
      ...(API.isDesktop ? [['📍', 'Work Time', 'Seite', () => go('work')], ['✉', 'E-Mail', 'Seite', () => go('mail')], ['✏', 'Neue E-Mail schreiben', 'Aktion', () => window.NDWMail && window.NDWMail.compose()]] : []),
      ['➕', 'Neuer Termin', 'Aktion', () => openEvent(null, todayIso())],
      ['➕', 'Neuer Next Step', 'Aktion', () => { go('home'); setTimeout(() => $('#f-step').text.focus(), 100); }]
    ];
    const saves = D.saves.map((s) => ['🏪', s.name, STATUS[s.status || 'neu'], () => { go('saves'); openAkte(s.id); }, (s.notes || '') + ' ' + (s.contact || '') + ' ' + (s.mapsCategory || '')]);
    const demos = demoCache.map((d) => ['🖥', prettyName(d.name), 'Demo – vor Kunde zeigen', () => startPresentation(d)]);
    const evs = D.events.slice().sort(sortEv).reverse().map((e) => ['📅', e.name, `${relDay(e.date)}${e.time ? ' ' + e.time : ''}`, () => openEvent(e), e.desc || '']);
    const steps = D.steps.filter((s) => !s.done).map((s) => ['✅', s.text, 'Next Step', () => { go('home'); setTimeout(() => $('#steps').scrollIntoView({ behavior: 'smooth', block: 'center' }), 100); }]);
    return [...saves, ...demos, ...evs, ...steps, ...pages];
  }
  function renderPalette() {
    const q = $('#pal-input').value.trim().toLowerCase();
    const all = palSource();
    palItems = (q ? all.filter(([, t, s, , extra]) => (t + ' ' + s + ' ' + (extra || '')).toLowerCase().includes(q)) : all.filter((x) => x[2] === 'Seite' || x[2] === 'Aktion')).slice(0, 12);
    palSel = Math.min(palSel, Math.max(0, palItems.length - 1));
    $('#pal-list').innerHTML = palItems.length
      ? palItems.map(([i, t, s], k) => `<li class="${k === palSel ? 'on' : ''}" data-k="${k}"><span class="pi">${i}</span><b>${esc(t)}</b><span class="muted">${esc(s)}</span></li>`).join('')
      : '<li class="pal-none muted">Nichts gefunden.</li>';
  }
  function runPal(k) { const it = palItems[k]; if (!it) return; closePalette(); it[3](); }
  $('#pal-input').addEventListener('input', () => { palSel = 0; renderPalette(); });
  $('#pal-input').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); palSel = Math.min(palItems.length - 1, palSel + 1); renderPalette(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); palSel = Math.max(0, palSel - 1); renderPalette(); }
    if (e.key === 'Enter') { e.preventDefault(); runPal(palSel); }
    if (e.key === 'Escape') closePalette();
  });
  $('#pal-list').addEventListener('click', (e) => { const li = e.target.closest('[data-k]'); if (li) runPal(Number(li.dataset.k)); });
  $('#palette').addEventListener('mousedown', (e) => { if (e.target.id === 'palette') closePalette(); });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#palette').hidden ? openPalette() : closePalette(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || anyModalOpen()) return;
    const k = e.key.toLowerCase();
    const map = {
      '/': openPalette, h: () => go('home'), p: () => go('saves'), d: () => go('demos'), k: () => go('cal'),
      t: () => openEvent(null, todayIso()),
      ...(API.isDesktop ? { w: () => go('work'), e: () => go('mail'), n: () => window.NDWMail && window.NDWMail.compose() } : {})
    };
    if (map[k]) { e.preventDefault(); map[k](); }
  });
  // Suchknopf in der Seitenleiste
  const sb = document.createElement('button');
  sb.className = 'searchbtn';
  sb.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>Suchen<kbd>Strg K</kbd>';
  sb.onclick = openPalette;
  $('#nav').insertBefore(sb, $('#nav').firstChild);
})();
