/* NextDoorWeb – E-Mail-Seite (nur PC-App): Postfach lesen, antworten, schreiben */
'use strict';
(() => {
  if (!API.box) return; // Handy/iPad: keine E-Mail-Seite

  const M = { acc: null, folder: 'INBOX', folders: [], list: [], sel: null, msg: null, images: false, loading: 0 };
  const fmtDate = (iso) => {
    const d = new Date(iso), now = new Date();
    return d.toDateString() === now.toDateString()
      ? d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: d.getFullYear() === now.getFullYear() ? undefined : '2-digit' });
  };
  const who = (list) => (list || []).map((a) => a.name || a.address).join(', ');
  const kb = (n) => (n > 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  async function call(fn, ...args) {
    const r = await API.box(fn, ...args);
    if (!r.ok) throw new Error(r.error);
    return r.data;
  }

  /* --- Seite öffnen --- */
  const origGo = go;
  go = function (page) { origGo(page); if (page === 'mail') openMailPage(); };

  async function openMailPage() {
    await loadMailAccounts();
    const usable = mailAccs.filter((a) => a.hasPassword);
    if (!usable.length) {
      $('#mail-acc').innerHTML = '';
      $('#mfolders').innerHTML = ''; $('#mlist').innerHTML = '';
      $('#mread').innerHTML = `<div class="mempty">Noch kein Postfach eingerichtet.<br><br><button class="btn sm" data-go="settings">Zu den Einstellungen → E-Mail-Konten</button></div>`;
      return;
    }
    if (!M.acc || !usable.some((a) => a.address === M.acc)) M.acc = (usable.find((a) => a.address === D.settings.mailFrom) || usable[0]).address;
    $('#mail-acc').innerHTML = usable.map((a) => `<button type="button" data-acc="${esc(a.address)}" class="${a.address === M.acc ? 'on plus' : ''}">${esc(a.address.split('@')[0])}@</button>`).join('');
    await loadFolders();
    await loadList();
  }
  $('#mail-acc').addEventListener('click', (e) => {
    const b = e.target.closest('[data-acc]'); if (!b) return;
    M.acc = b.dataset.acc; M.folder = 'INBOX'; M.sel = null; M.msg = null;
    $('#mread').innerHTML = '<div class="mempty">Wähle links eine E-Mail aus.</div>';
    openMailPage();
  });
  $('#mail-refresh').onclick = async () => { await loadFolders(); await loadList(); toast('Postfach aktualisiert'); };

  /* --- Ordner --- */
  async function loadFolders() {
    try {
      M.folders = await call('listFolders', M.acc);
      if (!M.folders.some((f) => f.path === M.folder)) M.folder = (M.folders[0] || {}).path || 'INBOX';
      renderFolders();
      const inbox = M.folders.find((f) => f.special === '\\Inbox');
      $('#cnt-mail').textContent = inbox && inbox.unseen ? inbox.unseen : '';
    } catch (e) {
      $('#mfolders').innerHTML = `<li class="merr">${esc(e.message)}</li>`;
    }
  }
  function renderFolders() {
    const icon = { '\\Inbox': '📥', '\\Sent': '📤', '\\Drafts': '📝', '\\Trash': '🗑', '\\Junk': '⚠' };
    $('#mfolders').innerHTML = M.folders.map((f) => `<li class="${f.path === M.folder ? 'on' : ''}" data-folder="${esc(f.path)}">
      <span>${icon[f.special] || '📁'} ${esc(f.name)}</span>${f.unseen ? `<b>${f.unseen}</b>` : ''}</li>`).join('');
  }
  $('#mfolders').addEventListener('click', (e) => {
    const li = e.target.closest('[data-folder]'); if (!li) return;
    M.folder = li.dataset.folder; M.sel = null; M.msg = null;
    renderFolders();
    $('#mread').innerHTML = '<div class="mempty">Wähle links eine E-Mail aus.</div>';
    loadList();
  });

  /* --- Liste --- */
  async function loadList() {
    const token = ++M.loading;
    $('#mlist').innerHTML = Array.from({ length: 7 }, () => '<div class="mrow"><div class="skel" style="height:13px;width:60%"></div><div class="skel" style="height:11px;width:85%;margin-top:7px"></div></div>').join('');
    try {
      const r = await call('listMessages', M.acc, M.folder, 80);
      if (token !== M.loading) return;
      M.list = r.messages;
      renderList();
    } catch (e) {
      $('#mlist').innerHTML = `<div class="merr">${esc(e.message)}</div>`;
    }
  }
  const isSentFolder = () => ['\\Sent', '\\Drafts'].includes((M.folders.find((f) => f.path === M.folder) || {}).special);
  function renderList() {
    if (!M.list.length) { $('#mlist').innerHTML = '<div class="mempty">Keine E-Mails in diesem Ordner.</div>'; return; }
    $('#mlist').innerHTML = M.list.map((m) => `<div class="mrow ${m.seen ? '' : 'unread'} ${m.uid === M.sel ? 'on' : ''}" data-uid="${m.uid}">
        <div class="mrow1"><span class="mfrom">${esc(isSentFolder() ? 'An: ' + who(m.to) : who(m.from)) || '(unbekannt)'}</span><span class="mdate">${fmtDate(m.date)}</span></div>
        <div class="msubj">${m.attachment ? '📎 ' : ''}${esc(m.subject)}</div>
      </div>`).join('');
  }
  $('#mlist').addEventListener('click', (e) => {
    const row = e.target.closest('[data-uid]'); if (!row) return;
    openMessage(Number(row.dataset.uid));
  });

  /* --- Lesen --- */
  async function openMessage(uid) {
    M.sel = uid; M.images = false;
    const item = M.list.find((m) => m.uid === uid);
    if (item && !item.seen) { item.seen = true; const f = M.folders.find((x) => x.path === M.folder); if (f && f.unseen) f.unseen--; renderFolders(); updateBadge(); }
    renderList();
    $('#mread').innerHTML = '<div class="mempty">Öffne E-Mail …</div>';
    try {
      M.msg = await call('getMessage', M.acc, M.folder, uid);
      if (M.sel !== uid) return;
      renderMessage();
    } catch (e) {
      $('#mread').innerHTML = `<div class="merr">${esc(e.message)}</div>`;
    }
  }
  function updateBadge() {
    const inbox = M.folders.find((f) => f.special === '\\Inbox');
    $('#cnt-mail').textContent = inbox && inbox.unseen ? inbox.unseen : '';
  }
  function bodyDoc(m) {
    const csp = `default-src 'none'; img-src data: ${M.images ? 'https: http:' : ''}; style-src 'unsafe-inline'; font-src data:`;
    const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank">
      <style>body{font:15px/1.55 -apple-system,Segoe UI,Arial,sans-serif;color:#111;background:#fff;margin:16px;word-wrap:break-word}img{max-width:100%;height:auto}pre{white-space:pre-wrap;font:inherit}blockquote{margin:0 0 0 8px;padding-left:10px;border-left:3px solid #ccc;color:#555}</style>`;
    if (m.html) return head + m.html;
    const linked = esc(m.text).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>');
    return head + `<pre>${linked}</pre>`;
  }
  function renderMessage() {
    const m = M.msg;
    const isDraft = (M.folders.find((f) => f.path === M.folder) || {}).special === '\\Drafts';
    const remoteImgs = m.html && /<img[^>]+src=["']?https?:/i.test(m.html);
    $('#mread').innerHTML = `
      <div class="mhead">
        <h2>${esc(m.subject)}</h2>
        <div class="mmeta"><b>${esc(who(m.from))}</b> <span class="muted">&lt;${esc((m.from[0] || {}).address || '')}&gt;</span></div>
        <div class="mmeta muted">An: ${esc(who(m.to))}${m.cc.length ? ' · Cc: ' + esc(who(m.cc)) : ''} · ${new Date(m.date).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}</div>
        <div class="row mbtns">
          ${isDraft ? '<button class="btn sm" data-mact="edit">Entwurf bearbeiten</button>' : `
          <button class="btn sm" data-mact="reply">Antworten</button>
          <button class="btn sm ghost" data-mact="replyall">Allen antworten</button>
          <button class="btn sm ghost" data-mact="forward">Weiterleiten</button>`}
          <div class="grow"></div>
          <button class="btn sm danger" data-mact="delete">Löschen</button>
        </div>
        ${remoteImgs && !M.images ? '<div class="imgnote">Bilder aus dem Internet sind blockiert (Datenschutz). <button class="link" data-mact="images">Bilder anzeigen</button></div>' : ''}
        ${m.attachments.filter((a) => !a.inline).length ? `<div class="matts">${m.attachments.filter((a) => !a.inline).map((a) => `
          <span class="matt"><button class="link" data-att="${a.i}" data-mode="open">📎 ${esc(a.filename)}</button> <span class="muted">${kb(a.size)}</span>
          <button class="link" data-att="${a.i}" data-mode="save" title="Speichern unter …">⬇</button></span>`).join('')}</div>` : ''}
      </div>
      <iframe class="mbody" sandbox="allow-popups allow-popups-to-escape-sandbox" title="E-Mail-Inhalt"></iframe>`;
    $('#mread .mbody').srcdoc = bodyDoc(m);
  }
  $('#mread').addEventListener('click', async (e) => {
    const att = e.target.closest('[data-att]');
    if (att) {
      try {
        const r = await call('saveAttachment', M.acc, M.folder, M.msg.uid, Number(att.dataset.att), att.dataset.mode);
        if (r.saved) toast('Gespeichert: ' + r.saved);
        if (r.shown) toast('Zur Sicherheit nur im Ordner angezeigt – von dort öffnen, wenn du dem Absender vertraust');
      } catch (err) { toast(err.message); }
      return;
    }
    const act = e.target.closest('[data-mact]')?.dataset.mact;
    if (!act || !M.msg) return;
    if (act === 'images') { M.images = true; renderMessage(); }
    if (act === 'delete') {
      if (!confirm('Diese E-Mail in den Papierkorb verschieben?')) return;
      try {
        await call('deleteMessage', M.acc, M.folder, M.msg.uid);
        M.list = M.list.filter((x) => x.uid !== M.msg.uid); M.msg = null; M.sel = null;
        renderList(); $('#mread').innerHTML = '<div class="mempty">E-Mail gelöscht.</div>';
        loadFolders();
      } catch (err) { toast(err.message); }
    }
    if (act === 'reply' || act === 'replyall') reply(act === 'replyall');
    if (act === 'forward') forward();
    if (act === 'edit') openCompose({
      to: M.msg.to.map((a) => a.address).join(', '), cc: M.msg.cc.map((a) => a.address).join(', '),
      subject: M.msg.subject === '(kein Betreff)' ? '' : M.msg.subject, text: M.msg.text,
      draftFolder: M.folder, draftUid: M.msg.uid, title: 'Entwurf bearbeiten'
    });
  });

  function quote(m) {
    const d = new Date(m.date).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
    return `\n\n\nAm ${d} schrieb ${who(m.from)} <${(m.from[0] || {}).address || ''}>:\n` + (m.text || '').split('\n').map((l) => '> ' + l).join('\n');
  }
  function reply(all) {
    const m = M.msg;
    const me = M.acc.toLowerCase();
    const to = (m.replyTo.length ? m.replyTo : m.from).map((a) => a.address);
    const cc = all ? [...m.to, ...m.cc].map((a) => a.address).filter((a) => a && a.toLowerCase() !== me && !to.includes(a)) : [];
    openCompose({
      to: to.join(', '), cc: cc.join(', '),
      subject: /^(re|aw):/i.test(m.subject) ? m.subject : 'Re: ' + m.subject,
      text: quote(m), inReplyTo: m.messageId,
      references: [].concat(m.references || [], m.messageId || []).filter(Boolean).join(' '),
      title: all ? 'Allen antworten' : 'Antworten'
    });
  }
  async function forward() {
    const m = M.msg;
    const files = [];
    for (const a of m.attachments.filter((x) => !x.inline)) {
      try { files.push((await call('saveAttachment', M.acc, M.folder, m.uid, a.i, 'temp')).path); } catch {}
    }
    openCompose({
      to: '', subject: /^(fwd|wg):/i.test(m.subject) ? m.subject : 'Fwd: ' + m.subject,
      text: `\n\n\n---------- Weitergeleitete Nachricht ----------\nVon: ${who(m.from)} <${(m.from[0] || {}).address || ''}>\nDatum: ${new Date(m.date).toLocaleString('de-DE')}\nBetreff: ${m.subject}\nAn: ${who(m.to)}\n\n${m.text || ''}`,
      attachments: files, title: 'Weiterleiten'
    });
  }

  /* --- Schreiben --- */
  let C = null; // aktuelle Mail im Editor
  async function openCompose(o = {}) {
    await loadMailAccounts();
    const acc = mailAccs.find((a) => a.address === M.acc) || mailAccs.find((a) => a.hasPassword);
    if (!acc || !acc.hasPassword) { toast('Erst unter Einstellungen → E-Mail-Konten ein Passwort eintragen'); return; }
    if (!M.acc) M.acc = acc.address;
    C = { attachments: [], ...o };
    const f = $('#f-compose');
    $('#compose-title').textContent = o.title || 'Neue E-Mail';
    $('#compose-from').textContent = `Von: ${acc.name ? acc.name + ' ' : ''}<${acc.address}>`;
    f.to.value = o.to || ''; f.cc.value = o.cc || ''; f.subject.value = o.subject || ''; f.text.value = o.text || '';
    const demos = (await API.listDemos(D.settings.demosFolder)).demos;
    $('#compose-demo').innerHTML = '<option value="">+ Demo anhängen …</option>' + demos.map((d) => `<option value="${esc(d.file)}">${esc(prettyName(d.name))}</option>`).join('');
    renderAtts();
    $('#compose-modal').hidden = false;
    setTimeout(() => (o.to ? f.text : f.to).focus(), 30);
    if (o.to) { f.text.setSelectionRange(0, 0); f.text.scrollTop = 0; }
  }
  function renderAtts() {
    $('#compose-atts').innerHTML = C.attachments.map((p, i) => `<span class="attchip">📎 ${esc(p.split(/[\\/]/).pop())} <button type="button" class="x" data-rmatt="${i}">×</button></span>`).join('');
  }
  $('#compose-atts').addEventListener('click', (e) => {
    const i = e.target.closest('[data-rmatt]')?.dataset.rmatt; if (i === undefined) return;
    C.attachments.splice(Number(i), 1); renderAtts();
  });
  $('#compose-addfile').onclick = async () => { const files = await API.pickFiles(); C.attachments.push(...files); renderAtts(); };
  $('#compose-demo').onchange = (e) => { if (e.target.value) { C.attachments.push(e.target.value); renderAtts(); e.target.value = ''; } };
  function closeCompose() { $('#compose-modal').hidden = true; C = null; }
  $('#compose-cancel').onclick = () => {
    const f = $('#f-compose');
    if ((f.text.value.trim() || f.subject.value.trim()) && !confirm('E-Mail verwerfen?')) return;
    closeCompose();
  };
  function collect() {
    const f = $('#f-compose');
    return { to: f.to.value.trim(), cc: f.cc.value.trim(), subject: f.subject.value, text: f.text.value,
      attachments: C.attachments, inReplyTo: C.inReplyTo, references: C.references, draftFolder: C.draftFolder, draftUid: C.draftUid };
  }
  $('#compose-draft').onclick = async () => {
    const btn = $('#compose-draft'); btn.disabled = true;
    try { const r = await call('saveDraft', M.acc, collect()); closeCompose(); toast(`Entwurf gespeichert („${r.folder}“)`); loadFolders(); if (M.folder === r.folder) loadList(); }
    catch (e) { toast('Entwurf ging nicht: ' + e.message); }
    btn.disabled = false;
  };
  $('#f-compose').addEventListener('submit', async (e) => {
    e.preventDefault();
    const m = collect();
    if (!confirm(`E-Mail jetzt an ${m.to}${m.cc ? ' (Cc: ' + m.cc + ')' : ''} senden?`)) return;
    const btn = $('#compose-send'); btn.disabled = true; btn.textContent = 'Sende …';
    try {
      await call('sendMail', M.acc, m);
      closeCompose();
      toast('E-Mail gesendet ✔');
      loadFolders(); loadList();
    } catch (err) { toast('Senden fehlgeschlagen: ' + err.message); }
    btn.disabled = false; btn.textContent = 'Senden';
  });
  $('#mail-new').onclick = () => openCompose({});

  /* --- Ungelesen-Zähler in der Seitenleiste (alle 3 Minuten) --- */
  async function pollUnread() {
    try {
      await loadMailAccounts();
      const acc = M.acc || (mailAccs.find((a) => a.hasPassword && a.address === D.settings.mailFrom) || mailAccs.find((a) => a.hasPassword) || {}).address;
      if (!acc) return;
      const n = await call('unseenCount', acc);
      $('#cnt-mail').textContent = n || '';
    } catch {}
  }
  setTimeout(pollUnread, 5000);
  setInterval(pollUnread, 180000);

  // Von außen nutzbar (Laden-Akte, Suche)
  window.NDWMail = {
    async show(acc, folder, uid) {
      M.acc = acc; M.folder = folder;
      origGo('mail');
      await openMailPage();
      if (uid) openMessage(uid);
    },
    compose: (o) => openCompose(o || {}),
    search: (acc, email) => call('searchAddress', acc, email),
    current: () => M.acc
  };
})();
