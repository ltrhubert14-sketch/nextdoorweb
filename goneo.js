/* NextDoorWeb – Seite „goneo & Website“ (nur PC-App):
   1) goneo-Kundencenter direkt in der App (Anmeldung bleibt gespeichert)
   2) Website-Dateien per FTPS: ansehen, hochladen, herunterladen, löschen, Website-Ordner hochladen */
'use strict';
(() => {
  if (!API.ftp) return;
  const KC = 'https://kundencenter.goneo.de';
  const WEBMAIL = 'https://mail.google.com/mail/u/0/#inbox'; // Gmail: dort kommen die goneo-Bestätigungscodes an
  let gwv = null, tab = 'kc', cwd = null, cfg = null;
  const kb = (n) => (n > 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(0, Math.round(n / 1024)) + ' KB');
  async function call(fn, ...a) { const r = await API.ftp(fn, ...a); if (!r.ok) throw new Error(r.error); return r.data; }

  const origGo = go;
  go = function (page) { origGo(page); if (page === 'goneo') openGoneo(); };

  function openGoneo() {
    if (tab === 'kc') ensureKc(); else openFtp();
  }
  $('#g-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    tab = b.dataset.tab;
    $$('#g-tabs button').forEach((x) => { x.classList.toggle('on', x === b); x.classList.toggle('plus', x === b); });
    $('#g-kc').hidden = tab !== 'kc'; $('#g-ftp').hidden = tab !== 'ftp';
    $('#g-kc-tools').style.visibility = tab === 'kc' ? 'visible' : 'hidden';
    openGoneo();
  });

  /* ---------- 1) Kundencenter ---------- */
  function ensureKc() {
    if (gwv) return;
    gwv = document.createElement('webview');
    gwv.setAttribute('partition', 'persist:goneo');
    gwv.src = KC;
    $('#g-kc').appendChild(gwv);
    // Landet man doch auf einer Google-Anmeldeseite: im normalen Browser öffnen (in der App blockt Google)
    const toBrowser = (e) => {
      if (/accounts\.google\.com/i.test(e.url)) {
        API.openExternal('https://mail.google.com');
        toast('Google erlaubt die Anmeldung nur im Browser – Gmail wurde dort geöffnet');
        gwv.loadURL(KC);
      }
    };
    gwv.addEventListener('did-navigate', toBrowser);
    gwv.addEventListener('did-navigate-in-page', toBrowser);
  }
  $('#g-back').onclick = () => gwv && gwv.canGoBack() && gwv.goBack();
  $('#g-reload').onclick = () => gwv && gwv.reload();
  $('#g-home').onclick = () => { ensureKc(); gwv.loadURL(KC); };
  // Google erlaubt die Anmeldung nicht in eingebetteten App-Fenstern -> Gmail im normalen Browser öffnen
  $('#g-webmail').onclick = () => { API.openExternal(WEBMAIL); toast('Gmail wird in deinem Browser geöffnet'); };

  /* ---------- 2) Website-Dateien (FTP) ---------- */
  async function openFtp() {
    cfg = await call('getConfig');
    if (!cfg.host || !cfg.user || !cfg.hasPassword) return renderSetup();
    if (!cwd) cwd = cfg.root || '/';
    loadDir(cwd);
  }
  function renderSetup(err) {
    const c = cfg || {};
    $('#g-ftp').innerHTML = `<div class="card narrow ftpsetup">
      <h2>FTP-Zugang einrichten</h2>
      <p class="muted">Die Daten findest du im goneo-Kundencenter unter <b>Webserver → FTP- &amp; SSH-Zugriff</b>. Den <b>Servernamen</b> zeigt goneo dort unter „FTP &amp; SSH“ an. goneo erlaubt nur verschlüsselte Verbindungen. Die App nutzt deshalb FTPS auf Port 21.</p>
      ${err ? `<p class="merr">${esc(err)}</p>` : ''}
      <form id="f-ftp" class="form">
        <div class="two">
          <label>Servername<input name="host" value="${esc(c.host || '')}" placeholder="aus dem Kundencenter" required></label>
          <label>FTP-Benutzer<input name="user" value="${esc(c.user || '')}" required></label>
        </div>
        <div class="two">
          <label>Passwort ${c.hasPassword ? '<span class="ok-badge">gespeichert</span>' : ''}<input name="password" type="password" autocomplete="new-password" placeholder="${c.hasPassword ? 'leer lassen = behalten' : ''}"></label>
          <label>Port<input name="port" value="${esc(c.port || 21)}" inputmode="numeric"></label>
        </div>
        <label>Startordner auf dem Server <span class="muted">(meist „/“ – bei mehreren Domains z. B. „/nextdoorweb.de“)</span><input name="root" value="${esc(c.root || '/')}"></label>
        <label>Website-Ordner auf diesem PC
          <div class="addrow"><input name="localDir" value="${esc(c.localDir || '')}" readonly><button type="button" class="btn sm ghost" id="ftp-pick">Ändern</button></div>
        </label>
        <div class="row"><button class="btn" type="submit">Speichern &amp; verbinden</button>${c.host ? '<button type="button" class="btn sm ghost" id="ftp-back">Abbrechen</button>' : ''}<span class="muted" id="ftp-res"></span></div>
      </form>
      <p class="muted">Das Passwort bleibt verschlüsselt nur auf diesem PC und wird nicht synchronisiert.</p>
    </div>`;
  }
  $('#g-ftp').addEventListener('submit', async (e) => {
    if (e.target.id !== 'f-ftp') return;
    e.preventDefault();
    const f = e.target;
    $('#ftp-res').textContent = 'Verbinde …';
    try {
      cfg = await call('setConfig', { host: f.host.value, user: f.user.value, password: f.password.value, port: f.port.value, root: f.root.value, localDir: f.localDir.value });
      await call('test');
      cwd = cfg.root || '/';
      toast('FTP verbunden ✔');
      loadDir(cwd);
    } catch (err) { renderSetup(err.message); }
  });

  async function loadDir(dir) {
    cwd = dir;
    renderBrowser(null);
    try {
      const r = await call('list', dir);
      cwd = r.dir;
      renderBrowser(r.items);
    } catch (err) {
      $('#ftp-list').innerHTML = `<div class="merr">${esc(err.message)}<br><br><button class="btn sm ghost" data-f="setup">Zugangsdaten prüfen</button></div>`;
    }
  }
  function crumbs() {
    const parts = cwd.split('/').filter(Boolean);
    let acc = '';
    return `<button class="crumb" data-dir="/">🏠 Server</button>` + parts.map((p) => { acc += '/' + p; return `<span>/</span><button class="crumb" data-dir="${esc(acc)}">${esc(p)}</button>`; }).join('');
  }
  function renderBrowser(items) {
    $('#g-ftp').innerHTML = `
      <div class="ftpbar">
        <div class="crumbs">${crumbs()}</div>
        <div class="grow"></div>
        <button class="btn sm ghost" data-f="up" ${cwd === '/' ? 'disabled' : ''}>↑ Hoch</button>
        <button class="btn sm ghost" data-f="reload">Neu laden</button>
        <button class="btn sm ghost" data-f="mkdir">+ Ordner</button>
        <button class="btn sm ghost" data-f="upload">Dateien hochladen</button>
        <button class="btn sm" data-f="sync">Website-Ordner hochladen</button>
        <button class="icon" data-f="setup" title="FTP-Zugang">⚙</button>
      </div>
      <div class="ftplist" id="ftp-list">${items === null
        ? Array.from({ length: 8 }, () => '<div class="frow"><div class="skel" style="height:14px;width:45%"></div></div>').join('')
        : items.length
          ? items.map((i) => `<div class="frow" data-name="${esc(i.name)}" data-dir="${i.isDir ? 1 : 0}">
              <span class="fi">${i.isDir ? '📁' : fileIcon(i.name)}</span>
              <span class="fn">${esc(i.name)}</span>
              <span class="fs muted">${i.isDir ? '' : kb(i.size)}</span>
              <span class="fd muted">${i.modified ? new Date(i.modified).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : ''}</span>
              <span class="fa">${i.isDir ? '' : '<button class="link" data-fa="dl" title="Herunterladen">⬇</button>'}<button class="link" data-fa="ren" title="Umbenennen">✎</button><button class="link danger-t" data-fa="del" title="Löschen">🗑</button></span>
            </div>`).join('')
          : '<div class="mempty">Ordner ist leer.</div>'}</div>
      <p class="muted ftphint">Tipp: Dateien einfach hierher ziehen, dann werden sie in diesen Ordner hochgeladen. Doppelklick auf einen Ordner öffnet ihn.</p>`;
  }
  function fileIcon(n) {
    if (/\.html?$/i.test(n)) return '🌐';
    if (/\.(png|jpe?g|gif|webp|svg|ico|avif)$/i.test(n)) return '🖼';
    if (/\.(css|js)$/i.test(n)) return '🎨';
    if (/\.(woff2?|ttf|otf)$/i.test(n)) return '🔤';
    if (/^\.htaccess$|\.(xml|txt|json)$/i.test(n)) return '📄';
    return '📦';
  }
  const full = (name) => (cwd.endsWith('/') ? cwd : cwd + '/') + name;

  $('#g-ftp').addEventListener('click', async (e) => {
    const crumb = e.target.closest('.crumb');
    if (crumb) return loadDir(crumb.dataset.dir);
    const fa = e.target.closest('[data-fa]')?.dataset.fa;
    const row = e.target.closest('.frow');
    if (fa && row) {
      const name = row.dataset.name, isDir = row.dataset.dir === '1';
      try {
        if (fa === 'dl') { const r = await call('download', full(name)); if (r.saved) toast('Gespeichert: ' + r.saved); }
        if (fa === 'ren') {
          const neu = await askText('Umbenennen', `Neuer Name für „${name}“`, name);
          if (neu && neu !== name) { await call('rename', full(name), full(neu)); toast('Umbenannt'); loadDir(cwd); }
        }
        if (fa === 'del') {
          if (!confirm(`„${name}“${isDir ? ' (Ordner mit allem Inhalt)' : ''} auf dem Server löschen?\n\nDas ist eure LIVE-Website – das lässt sich nicht rückgängig machen.`)) return;
          await call('remove', full(name), isDir); toast('Gelöscht'); loadDir(cwd);
        }
      } catch (err) { toast(err.message); }
      return;
    }
    const f = e.target.closest('[data-f]')?.dataset.f;
    if (!f) return;
    try {
      if (f === 'up') loadDir(cwd.replace(/\/[^/]+\/?$/, '') || '/');
      if (f === 'reload') loadDir(cwd);
      if (f === 'setup') renderSetup();
      if (f === 'mkdir') { const n = await askText('Neuer Ordner', `Name des Ordners in „${cwd}“`, ''); if (n) { await call('mkdir', full(n)); loadDir(cwd); } }
      if (f === 'upload') { const files = await API.pickFiles(); if (files.length) await doUpload(files); }
      if (f === 'sync') syncWebsite();
    } catch (err) { toast(err.message); }
  });
  $('#g-ftp').addEventListener('dblclick', (e) => {
    const row = e.target.closest('.frow');
    if (row && row.dataset.dir === '1') loadDir(full(row.dataset.name));
  });
  $('#g-ftp').addEventListener('click', async (e) => {
    if (e.target.id === 'ftp-pick') { const p = await call('pickLocalDir', $('#f-ftp').localDir.value); if (p) $('#f-ftp').localDir.value = p; }
    if (e.target.id === 'ftp-back') loadDir(cwd || '/');
  });
  // Dateien hineinziehen
  $('#g-ftp').addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); $('#g-ftp').classList.add('drop'); } });
  $('#g-ftp').addEventListener('dragleave', (e) => { if (e.target === $('#g-ftp')) $('#g-ftp').classList.remove('drop'); });
  $('#g-ftp').addEventListener('drop', async (e) => {
    e.preventDefault(); $('#g-ftp').classList.remove('drop');
    const paths = [...e.dataTransfer.files].map((f) => window.api.pathOf ? window.api.pathOf(f) : f.path).filter(Boolean);
    if (paths.length) await doUpload(paths);
  });
  async function doUpload(paths) {
    if (!confirm(`${paths.length} Datei(en) nach „${cwd}“ hochladen?\nGleichnamige Dateien auf dem Server werden ersetzt.`)) return;
    toast('Lade hoch …');
    try { await call('upload', paths, cwd); toast(`${paths.length} Datei(en) hochgeladen ✔`); loadDir(cwd); } catch (err) { toast(err.message); }
  }
  async function syncWebsite() {
    toast('Vergleiche Website-Ordner mit dem Server …');
    let r;
    try { r = await call('syncFolder', false); } catch (err) { return toast(err.message); }
    if (!r.plan.length) return toast('Alles aktuell – keine Änderungen zum Hochladen.');
    const list = r.plan.slice(0, 15).map((p) => `${p.isNew ? '＋' : '↻'} ${p.rel}`).join('\n') + (r.plan.length > 15 ? `\n… und ${r.plan.length - 15} weitere` : '');
    if (!confirm(`Diese ${r.plan.length} Datei(en) aus\n${r.local}\nauf den Server (${r.root}) hochladen?\n\n${list}\n\n＋ = neu   ↻ = geändert`)) return;
    toast('Lade Website hoch …');
    try { const x = await call('syncFolder', true); toast(`Website aktualisiert ✔ (${x.uploaded} Datei(en))`); loadDir(cwd); } catch (err) { toast(err.message); }
  }

  // kleines Text-Eingabefenster (nutzt das gemeinsame #ask-Fenster)
  function askText(title, text, value) {
    return new Promise((resolve) => {
      const f = $('#f-ask');
      $('#ask-title').textContent = title; $('#ask-text').textContent = text;
      $('#ask-label').hidden = false; $('#ask-label span').textContent = '';
      f.v.value = value; $('#ask-yes').textContent = 'OK'; $('#ask-no').textContent = 'Abbrechen';
      $('#ask').hidden = false; setTimeout(() => { f.v.focus(); f.v.select(); }, 30);
      const done = (v) => { $('#ask').hidden = true; f.onsubmit = null; $('#ask-no').onclick = null; resolve(v); };
      f.onsubmit = (ev) => { ev.preventDefault(); done(f.v.value.trim()); };
      $('#ask-no').onclick = () => done(null);
    });
  }
})();
