/* NextDoorWeb – Verträge: Vorlage wählen, Kunde wählen, Felder ausfüllen, PDF speichern.
   Die Texte kommen 1:1 aus den Word-Vorlagen (vertraege-vorlagen.js, erzeugt von scripts/vorlagen-aus-word.py).
   Gespeichert wird:
   - s.vdaten   = { feld: wert }   Kundendaten für Verträge (am Laden, wird mit Robin synchronisiert)
   - s.knr      = 'K-001'          Kundennummer (ab der ersten Rechnung)
   - s.dokumente = [{ id, vorlage, titel, datum, zeit, rel, pc, cloud, geloescht, nr, betrag }]  erstellte PDFs (Kunde)
   - D.docs      = interne Unterlagen (z. B. Vertraulichkeit), gleicher Aufbau, eigener Sync-Typ „doc“
     zeit = Zeitpunkt der Erstellung · pc = Gerät, auf dem das PDF erstellt wurde · cloud = Kopie im privaten Speicher
     geloescht = auf dem erstellenden PC aus dem Ordner gelöscht (Eintrag bleibt für immer in der Liste)
   - D.settings.firma = { fInhaber, fIban, fBic, fSteuer }  Bankdaten – nur auf diesem Gerät
   PDFs landen unter Dokumente\NextDoorWeb\Verträge\<Kunde>\ (PC). Auf Handy/iPad: Drucken / „Als PDF sichern“. */
'use strict';
(() => {
  const V = window.NDW_VORLAGEN || [];
  const T = Object.fromEntries(V.map((t) => [t.id, t]));
  const LINE = '____________________';

  /* ---------- Felder ---------- */
  const F = {
    kTyp: { l: 'Der Kunde ist …', scope: 'kunde', type: 'select', opts: [['betrieb', 'ein Betrieb (Unternehmer)'], ['privat', 'eine Privatperson (Verbraucher)']], def: 'betrieb' },
    kName: { l: 'Name des Betriebs bzw. Vor- und Nachname', scope: 'kunde' },
    kVertreter: { l: 'Inhaber/in bzw. Geschäftsführer/in', scope: 'kunde', betrieb: true },
    kAnsprech: { l: 'Ansprechpartner/in (Rechnung)', scope: 'kunde', betrieb: true, opt: true },
    kStrasse: { l: 'Straße, Hausnummer', scope: 'kunde' },
    kPlzOrt: { l: 'PLZ Ort', scope: 'kunde', ph: '52399 Merzenich' },
    kTel: { l: 'Telefon', scope: 'kunde' },
    kMail: { l: 'E-Mail', scope: 'kunde' },
    kProjekt: { l: 'Name der Website / des Projekts', scope: 'kunde' },
    kDomain: { l: 'Domain', scope: 'kunde', ph: 'wunschname.de' },
    kInsta: { l: 'Instagram-Konto des Betriebs', scope: 'kunde', ph: '@name', hand: true },
    kFacebook: { l: 'Facebook-Seite des Betriebs', scope: 'kunde', hand: true },
    datumEntwurf: { l: 'Datum des Entwurfs (§ 2)', scope: 'kunde', type: 'date' },
    datumBeginn: { l: 'Vertragsbeginn (§ 8)', scope: 'kunde', type: 'date' },
    avvHoster: { l: 'Wo läuft das Buchungssystem? (Unterauftragsverarbeiter)', scope: 'kunde', type: 'select', opts: [['netcup GmbH, Karlsruhe', 'netcup GmbH, Karlsruhe (wie in der Vorlage)'], ['goneo Internet GmbH, Minden', 'goneo Internet GmbH, Minden']], def: 'netcup GmbH, Karlsruhe' },
    fInhaber: { l: 'Kontoinhaber', scope: 'firma', def: 'Robin Hünewinckell' },
    fIban: { l: 'IBAN', scope: 'firma', hint: 'Einmal eintragen – bleibt nur auf diesem Gerät.' },
    fBic: { l: 'BIC / Bank', scope: 'firma', ph: 'z. B. NTSBDEB1XXX / N26' },
    fSteuer: { l: 'Steuernummer', scope: 'firma', opt: true, hint: 'Leer lassen, solange es keine gibt – dann fällt die Zeile weg.' },
    pAnschrift: { l: 'Anschrift von Berry (Straße, PLZ Ort)', scope: 'firma', hint: 'Einmal eintragen – bleibt nur auf diesem Gerät (steht absichtlich nicht in der Vorlage).' },
    pName: { l: 'Vor- und Nachname der Person', scope: 'dok', hand: true },
    pKontakt: { l: 'E-Mail oder Telefon für Rückfragen', scope: 'dok', hand: true },
    fotoWas: { l: 'Welche Fotos?', scope: 'dok', hand: true, ph: 'z. B. Vorher-/Nachher-Fotos meiner Frisur am …' },
    fotoWasTeam: { l: 'Welche Fotos?', scope: 'dok', hand: true, ph: 'z. B. Teamfoto, Porträt auf der Team-Seite' },
    gegen: { l: 'Gegenleistung', scope: 'dok', hand: true, ph: 'nichts / z. B. 10 % Rabatt' },
    bewText: { l: 'Text der Bewertung', scope: 'dok', type: 'textarea', hand: true },
    bewDatum: { l: 'Bewertung abgegeben am', scope: 'dok', type: 'date', hand: true },
    bewQuelle: { l: 'Wo abgegeben?', scope: 'dok', hand: true, ph: 'Google / persönlich / per E-Mail' },
    bewFoto: { l: 'Foto (beschreiben)', scope: 'dok', hand: true },
    fgName: { l: 'Fotograf/in: Vor- und Nachname', scope: 'dok', hand: true },
    fgAnschrift: { l: 'Fotograf/in: Anschrift', scope: 'dok', hand: true },
    fgMail: { l: 'Fotograf/in: E-Mail', scope: 'dok', hand: true },
    fgWas: { l: 'Welche Fotos?', scope: 'dok', hand: true, ph: 'z. B. Shooting im Laden am …, 25 Bilder' },
    fgDatum: { l: 'Übergeben am', scope: 'dok', type: 'date', hand: true },
    fgNennung: { l: 'Nennung als „Foto: …“', scope: 'dok', hand: true },
    fgBetrag: { l: 'Betrag in €', scope: 'dok', hand: true, ph: 'leer = von Hand' }
  };
  const B6 = ['kName', 'kVertreter', 'kStrasse', 'kPlzOrt', 'kMail', 'kTel'];
  // Platzhalter der Vorlage (in Reihenfolge) -> Feld
  const MAP = {
    betreuung: ['kName', 'kVertreter', 'kStrasse', 'kPlzOrt', 'kTel', 'kMail', 'kProjekt', 'datumEntwurf', 'kDomain', 'kDomain', 'fInhaber', 'fIban', 'datumBeginn'],
    avv: ['kName', 'kAnschrift', 'kVertreter'],
    rechnung: ['kName', 'kAnsprech', 'kStrasse', 'kPlzOrt', 'r.jahr', 'r.nr', 'r.datum', 'r.zeitraum', 'r.knr', 'kProjekt', 'r.paket', 'r.monat', 'r.preis', 'r.preis', 'r.monat', 'r.buch', 'r.menge', 'r.mehr', 'r.gesamt', 'fInhaber', 'fIban', 'fBic', 'fSteuer'],
    'foto-gaeste': [...B6, 'pName', 'pKontakt', 'fotoWas', 'gegen', 'kDomain', 'kInsta', 'kFacebook', ...B6],
    'foto-team': [...B6, 'pName', 'fotoWasTeam', 'kDomain', 'kInsta', 'kFacebook', ...B6],
    bewertung: [...B6, 'pName', 'pKontakt', 'bewText', 'bewDatum', 'bewQuelle', 'bewFoto', 'kDomain', ...B6],
    fotograf: ['fgName', 'fgAnschrift', 'fgMail', ...B6, 'fgWas', 'fgDatum', 'fgNennung', 'fgBetrag']
  };
  // Passt die Vorlage nicht mehr zur Zuordnung (Word-Datei geändert)? Dann jeden Platzhalter als eigenes Feld zeigen.
  for (const t of V) {
    const m = MAP[t.id];
    if (m && m.length !== t.ph.length) { console.warn('Verträge: Vorlage', t.id, 'hat sich geändert – Felder einzeln'); MAP[t.id] = null; }
    if (!MAP[t.id]) MAP[t.id] = t.ph.map((p, i) => { const k = `raw${i}`; F[`${t.id}:${k}`] = { l: p.replace(/^\[|\]$/g, ''), scope: 'dok' }; return `${t.id}:${k}`; });
  }

  /* ---------- Zustand ---------- */
  let st = null; // { t, save, dok: {}, inv: {} }
  const firma = () => (D.settings.firma = D.settings.firma || {});
  const kunden = () => D.saves.filter((s) => s.status === 'kunde');
  const de = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.split('-').reverse().join('.') : iso || '');
  const num = (n) => (Math.round(n * 100) / 100).toLocaleString('de-DE', { minimumFractionDigits: Number.isInteger(Math.round(n * 100) / 100) ? 0 : 2, maximumFractionDigits: 2 });
  const strip = (x) => String(x || '').replace(/\s*\(.*?\)\s*/g, ' ').trim();
  const host = (u) => { try { return new URL(/^https?:/i.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  function splitAddress(a) {
    const m = /^(.*?),?\s*(\d{5}\s+[^,]+?)(?:,\s*(Deutschland|Germany))?\s*$/.exec(String(a || '').trim());
    return m ? [m[1].replace(/,\s*$/, ''), m[2]] : [String(a || ''), ''];
  }
  function prefill(s, k) {
    if (k === 'kName' || k === 'kProjekt') return s.name || '';
    if (k === 'kVertreter') return /inhaber|geschäftsf|chef/i.test(s.contact || '') ? strip(s.contact) : '';
    if (k === 'kAnsprech') return strip(s.contact);
    if (k === 'kStrasse') return splitAddress(s.address)[0];
    if (k === 'kPlzOrt') return splitAddress(s.address)[1];
    if (k === 'kTel') return s.phone || '';
    if (k === 'kMail') return s.email || '';
    if (k === 'kDomain') return s.website ? host(s.website) : '';
    return F[k] && F[k].def != null ? F[k].def : '';
  }
  function raw(k) {
    if (k === 'kAnschrift') return [raw('kStrasse'), raw('kPlzOrt')].filter(Boolean).join(', ');
    const f = F[k] || {};
    if (f.scope === 'firma') { const v = firma()[k]; return v != null ? v : (f.def || ''); }
    if (f.scope === 'dok' || !st.save) return st.dok[k] != null ? st.dok[k] : (st.save ? '' : (f.def || ''));
    const vd = st.save.vdaten || {};
    return k in vd ? vd[k] : prefill(st.save, k);
  }
  const privat = () => raw('kTyp') === 'privat';
  function val(k) {
    if (k.startsWith('r.')) return invVal(k.slice(2));
    if (privat() && F[k] && F[k].betrieb) return '';
    const v = raw(k);
    return F[k] && F[k].type === 'date' ? de(v) : String(v || '').trim();
  }
  function setVal(k, v) {
    const f = F[k] || {};
    if (f.scope === 'firma') { firma()[k] = v; }
    else if (f.scope === 'dok' || !st.save) st.dok[k] = v;
    else { st.save.vdaten = { ...(st.save.vdaten || {}), [k]: v }; }
    clearTimeout(setVal.t); setVal.t = setTimeout(persist, 400);
  }

  /* ---------- Rechnung ---------- */
  const deviceId = () => D.settings.deviceId || (D.settings.deviceId = uid());
  // früher lagen interne Unterlagen nur auf diesem Gerät (D.settings.internDocs) -> jetzt D.docs, wird mit Robin synchronisiert
  function ensureDocs() {
    D.docs = D.docs || [];
    const old = D.settings.internDocs;
    if (!old) return;
    for (const d of old) if (!D.docs.some((x) => x.id === d.id)) D.docs.push({ ...d, pc: d.pc || deviceId() });
    delete D.settings.internDocs;
    persist();
  }
  const allDocs = () => { ensureDocs(); return [...D.saves.flatMap((s) => (s.dokumente || []).map((d) => ({ ...d, save: s }))), ...D.docs.map((d) => ({ ...d, save: null }))]; };
  const allRecs = () => { ensureDocs(); return [...D.saves.flatMap((s) => s.dokumente || []), ...D.docs]; };
  const findDoc = (id, sid) => { ensureDocs(); const s = sid && D.saves.find((x) => x.id === sid); return ((s ? s.dokumente : D.docs) || []).find((x) => x.id === id); };
  function nextInvoiceNr(year) {
    let max = 0;
    for (const d of allDocs()) { const m = /^ND-(\d{4})-(\d+)$/.exec(d.nr || ''); if (m && m[1] === String(year)) max = Math.max(max, +m[2]); }
    for (const e of D.income) { const m = /^ND-(\d{4})-(\d+)$/.exec(e.rechnung || ''); if (m && m[1] === String(year)) max = Math.max(max, +m[2]); }
    return String(max + 1).padStart(3, '0');
  }
  function nextKnr() {
    let max = 0;
    for (const s of D.saves) { const m = /^K-(\d+)$/.exec(s.knr || ''); if (m) max = Math.max(max, +m[1]); }
    return 'K-' + String(max + 1).padStart(3, '0');
  }
  const PK = { basis: ['Basis', 20], standard: ['Standard', 30], premium: ['Premium', 50] };
  function newInvoice(s) {
    const hadInvoice = s && (s.dokumente || []).some((d) => d.vorlage === 'rechnung');
    const pk = s && s.package;
    const d = new Date();
    return {
      datum: todayIso(), monat: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`,
      erst: !hadInvoice, paket: !!(pk && pk !== 'individuell') || pk === 'individuell',
      paketName: pk === 'individuell' ? 'Individuell' : (PK[pk] || PK.basis)[0],
      preis: pk === 'individuell' ? (parseFloat(String(s.price || '').replace(',', '.')) || 0) : (PK[pk] || PK.basis)[1],
      buch: !!(s && s.vdaten && s.vdaten.buchung), mehr: false, menge: 1, zeitraum: ''
    };
  }
  function invTotals() {
    const r = st.inv;
    const preis = r.paket ? (+r.preis || 0) : 0, buch = r.buch ? 20 : 0, mehr = r.mehr ? (Math.max(0, Math.ceil(+r.menge || 0)) * 15) : 0;
    return { erst: r.erst ? 400 : 0, preis, buch, mehr, gesamt: (r.erst ? 400 : 0) + preis + buch + mehr };
  }
  function autoZeitraum() {
    const r = st.inv;
    if (r.paket || r.buch) {
      const [y, m] = r.monat.split('-').map(Number);
      return `01.${pad(m)}.${y} – ${pad(new Date(y, m, 0).getDate())}.${pad(m)}.${y}`;
    }
    return de(r.datum);
  }
  function invVal(k) {
    const r = st.inv, t = invTotals();
    const [y, m] = (r.monat || '').split('-');
    switch (k) {
      case 'jahr': return r.datum.slice(0, 4);
      case 'nr': return r.nr || nextInvoiceNr(r.datum.slice(0, 4));
      case 'datum': return de(r.datum);
      case 'zeitraum': return r.zeitraum || autoZeitraum();
      case 'knr': return (st.save && st.save.knr) || nextKnr();
      case 'paket': return r.paketName;
      case 'monat': return `${m}/${y}`;
      case 'preis': return num(t.preis);
      case 'buch': return num(t.buch);
      case 'menge': return String(Math.ceil(+r.menge || 0));
      case 'mehr': return num(t.mehr);
      case 'gesamt': return num(t.gesamt);
    }
    return '';
  }
  // Rechnungs-Positionen: nicht gewählte Zeilen raus, Positionen neu durchzählen
  function invoiceRows(box) {
    const r = st.inv;
    const row = (i) => box.querySelector(`span.ph[data-i="${i}"]`)?.closest('tr');
    const drop = { 9: !r.erst, 10: !r.paket, 14: !r.buch, 16: !r.mehr };
    for (const [i, off] of Object.entries(drop)) if (off) row(i)?.remove();
    let n = 0;
    for (const tr of box.querySelectorAll('tr')) {
      const td = tr.querySelector('td');
      if (td && /^\d+$/.test(td.textContent.trim()) && tr.querySelector('span.ph, td + td')) td.querySelector('p').textContent = String(++n);
    }
  }

  /* ---------- Text füllen ---------- */
  function dropLine(sp) {
    const tr = sp.closest('tr');
    if (tr && tr.children.length <= 2) { tr.remove(); return; }
    const br = sp.nextSibling && sp.nextSibling.nodeName === 'BR' ? sp.nextSibling : (sp.previousSibling && sp.previousSibling.nodeName === 'BR' ? sp.previousSibling : null);
    const p = sp.parentElement;
    const prev = sp.previousSibling;
    if (!br && prev && prev.nodeType === 3 && /,\s*$/.test(prev.data)) prev.data = prev.data.replace(/,\s*$/, sp.nextSibling && /^,/.test(sp.nextSibling.textContent || '') ? '' : ' ');
    sp.remove(); br && br.remove();
    if (p && !p.textContent.trim()) p.remove();
  }
  function fill(t, mode) {
    const map = MAP[t.id] || [];
    const box = document.createElement('div');
    box.innerHTML = t.html; // eigene Vorlage (keine Skripte); Werte kommen nur als Text hinein
    if (t.id === 'rechnung') invoiceRows(box);
    const leer = new Set();
    box.querySelectorAll('span.ph').forEach((sp) => {
      const k = map[+sp.dataset.i];
      const f = F[k] || {};
      const v = k ? val(k) : '';
      const pre = sp.dataset.pre || '';
      if (!v) {
        if (pre || sp.dataset.drop || (privat() && f.betrieb)) { if (pre) sp.remove(); else dropLine(sp); return; }
        if (!f.hand && !f.opt && !k.startsWith('r.')) leer.add(k);
        if (mode === 'print') { sp.replaceWith(LINE); return; }
        sp.className = 'ph leer'; sp.dataset.f = k; return;
      }
      if (mode === 'print') { sp.replaceWith(pre + v); return; }
      sp.textContent = pre + v; sp.className = 'ph voll'; sp.dataset.f = k;
    });
    box.querySelectorAll('span.lit').forEach((sp) => {
      const v = val(sp.dataset.k) || sp.textContent;
      if (!v) { // privates Feld ohne Text in der Vorlage
        leer.add(sp.dataset.k);
        if (mode === 'print') { sp.replaceWith(LINE); return; }
        sp.textContent = '[' + ((F[sp.dataset.k] || {}).l || sp.dataset.k) + ']'; sp.className = 'ph leer'; sp.dataset.f = sp.dataset.k; return;
      }
      if (mode === 'print') sp.replaceWith(v); else { sp.textContent = v; sp.className = 'ph voll'; sp.dataset.f = sp.dataset.k; }
    });
    return { html: box.innerHTML, leer: [...leer] };
  }
  const PRINT_CSS = `
    @page{size:A4;margin:17mm 19mm 18mm}
    body{margin:0;font:10.5pt/1.42 Calibri,Carlito,"Segoe UI",Arial,sans-serif;color:#0F110F;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .brand{font-weight:700;font-size:16pt;line-height:1.2}.g{color:#0E8F06}
    .muted{color:#646B63;font-size:9pt}
    h1{font-size:21pt;font-weight:600;line-height:1.15;margin:4pt 0 4pt;letter-spacing:-.01em}
    h2{font-size:12.5pt;font-weight:700;margin:13pt 0 4pt;break-after:avoid;page-break-after:avoid}
    h2.big{font-size:17pt}
    p{margin:0 0 5pt}p.sp{height:5pt;margin:0}
    p.num{padding-left:1.7em;text-indent:-1.7em}.n{display:inline-block;width:1.7em;text-indent:0}
    .tab{display:inline-block;width:1.1em}
    ul{margin:0 0 6pt;padding-left:1.3em}li{margin:0 0 3pt}
    table.tbl{width:100%;border-collapse:collapse;table-layout:fixed;margin:3pt 0 8pt}
    .tbl td{border:.6pt solid #a7afa7;padding:3pt 5pt;vertical-align:top;font-size:9.6pt}
    .tbl td p{margin:0}.tbl.nb td{border:0;padding:0 4pt 0 0}
    tr{break-inside:avoid;page-break-inside:avoid}
    .keep{break-inside:avoid;page-break-inside:avoid}
    table.sig{width:calc(100% + 20mm);margin:28pt -10mm 0;border-collapse:separate;border-spacing:10mm 0;table-layout:fixed;break-inside:avoid;page-break-inside:avoid}
    table.sig td{border-top:.8pt solid #0F110F;padding-top:3pt;vertical-align:top}
    body.fit1{font-size:10pt;line-height:1.36}body.fit1 h2{margin:10pt 0 3pt}body.fit1 p{margin-bottom:4pt}
    body.fit2{font-size:9.6pt;line-height:1.3}body.fit2 h1{font-size:19pt}body.fit2 h2{margin:8pt 0 3pt;font-size:12pt}body.fit2 p{margin-bottom:3pt}body.fit2 li{margin-bottom:2pt}
    .pb{break-before:page;page-break-before:always}`;
  const PREVIEW_CSS = `
    html{background:#d9ddd9}body{padding:18px 0 40px}
    .doc{background:#fff;width:210mm;min-height:297mm;margin:0 auto;padding:17mm 19mm 18mm;box-shadow:0 2px 14px rgba(0,0,0,.25);box-sizing:border-box}
    .pb{border-top:2px dashed #b9c0b9;margin:14pt -19mm;position:relative}
    .pb::after{content:"neue Seite";position:absolute;right:8px;top:-9px;font-size:8pt;color:#8a938a;background:#fff;padding:0 4px}
    .ph{border-radius:3px;padding:0 2px;cursor:pointer}
    .ph.leer{background:#ffe48a;color:#5a4500}
    .ph.voll{background:#dff7e4;box-shadow:inset 0 -1px 0 #7fd08f}
    .ph:hover{outline:2px solid #39b54a}`;
  const page = (title, body, extra = '', cls = '') => `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PRINT_CSS}${extra}</style></head><body${cls ? ` class="${cls}"` : ''}>${body}</body></html>`;
  // Seiten schätzen (A4-Inhaltsbreite 172 mm, -höhe 262 mm; jeder Seitenumbruch beginnt neu)
  async function countPages(html) {
    const MM = 96 / 25.4, H = (297 - 17 - 18) * MM * 0.97;
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;left:-10000px;top:0;width:172mm;height:20000px;border:0;visibility:hidden';
    f.srcdoc = html.replace('</head>', '<style>html{overflow:hidden}</style></head>'); // ohne Scrollbalken messen
    await new Promise((r) => { f.onload = r; document.body.appendChild(f); });
    try {
      const d = f.contentDocument;
      try { await d.fonts.ready; } catch (e) { /* egal */ }
      const cuts = [...d.querySelectorAll('.pb')].map((e) => e.getBoundingClientRect().top);
      const b = [0, ...cuts, Math.ceil(d.body.getBoundingClientRect().bottom)]; // Inhaltshöhe, nicht Fensterhöhe
      let n = 0;
      for (let i = 0; i < b.length - 1; i++) n += Math.max(1, Math.ceil((b[i + 1] - b[i]) / H));
      return n;
    } finally { f.remove(); }
  }
  // Ragen nur ein paar Zeilen auf eine neue Seite, Schrift leicht verkleinern (höchstens 2 Stufen)
  async function fitPage(title, body) {
    try {
      const base = await countPages(page(title, body));
      if (base > 1) for (const cls of ['fit1', 'fit2']) if (await countPages(page(title, body, '', cls)) < base) return page(title, body, '', cls);
    } catch (e) { /* dann eben ohne Einpassen */ }
    return page(title, body);
  }

  /* ---------- Seite ---------- */
  const root = () => $('#v-root');
  function docTitle(t) {
    if (t.id === 'rechnung') return `Rechnung ND-${invVal('jahr')}-${invVal('nr')}`;
    return `${t.name.replace(/\s*\(.*\)$/, '').replace(/^Anlage \d · /, '')} ${de(todayIso())}`;
  }
  function renderList() {
    st = null;
    const all = allDocs().sort((a, b) => docTime(b) - docTime(a));
    const pages = Math.max(1, Math.ceil(all.length / PER_PAGE));
    listPage = Math.max(0, Math.min(listPage, pages - 1));
    const docs = all.slice(listPage * PER_PAGE, (listPage + 1) * PER_PAGE);
    const cnt = (id) => allDocs().filter((d) => d.vorlage === id).length;
    root().innerHTML = `
      <div class="vcards">${V.map((t) => `
        <button class="vcard ${t.art}" data-vt="${t.id}">
          <b>${esc(t.name)}</b>
          <span class="muted">${esc(t.title)}</span>
          <span class="vmeta">${t.stand ? `Stand ${esc(t.stand)}` : 'Vorlage'}${t.ph.length ? ` · ${new Set(MAP[t.id]).size} Felder` : ''}${cnt(t.id) ? ` · <span class="tg ok">${cnt(t.id)}× erstellt</span>` : ''}</span>
        </button>`).join('')}
      </div>
      <div class="card vrecent">
        <div class="cardhead"><h2>Zuletzt erstellt${all.length ? `<span class="muted">${all.length} insgesamt</span>` : ''}</h2>${API.docShow ? '<button class="btn sm ghost" id="v-folder">Ordner öffnen</button>' : ''}</div>
        ${SYNC && SYNC.docKindMissing ? '<p class="vnote">⚠ Interne Unterlagen (z. B. Vertraulichkeit) kommen erst bei Robin an, wenn in Supabase einmal das SQL aus supabase/setup.sql ausgeführt wurde.</p>' : ''}
        ${docs.length ? `<ul class="vdocs">${docs.map((d) => docItem(d, d.save)).join('')}</ul>` : '<p class="empty">Noch nichts erstellt. Oben eine Vorlage wählen.</p>'}
        ${pages > 1 ? `<div class="vpager"><button class="btn sm ghost" data-vpage="-1" ${listPage ? '' : 'disabled'}>‹ Neuere</button><span class="muted">Seite ${listPage + 1} von ${pages}</span><button class="btn sm ghost" data-vpage="1" ${listPage < pages - 1 ? '' : 'disabled'}>Ältere ›</button></div>` : ''}
      </div>`;
    checkFiles();
  }
  function docItem(d, s) {
    const canOpen = !d.geloescht && d.rel && (API.docOpen || d.cloud);
    const right = d.geloescht ? '<span class="tg red" title="Die PDF-Datei wurde aus dem Ordner gelöscht. Der Eintrag bleibt als Nachweis stehen.">Datei gelöscht</span>'
      : canOpen ? `<button class="btn sm ghost" data-doc-open>Öffnen</button>${API.docShow ? '<button class="link" data-doc-show>Ordner</button>' : ''}`
      : `<span class="muted">${d.rel ? 'PDF liegt am PC' : 'nur gedruckt, kein PDF'}</span>`;
    return `<li data-doc="${esc(d.id)}" data-sid="${s ? s.id : ''}"${d.geloescht ? ' class="gone"' : ''}>
      <span class="d">${stamp(d)}</span>
      <span class="n"><b>${esc(d.titel)}</b>${s && !s._intern ? ` · ${esc(s.name)}` : ''}${d.betrag ? ` · ${eur(d.betrag)}` : ''}</span>
      ${right}
    </li>`;
  }

  /* ---------- Liste „Zuletzt erstellt“: bleibt für immer, Uhrzeit, gelöschte Dateien, Kopie für Robin ---------- */
  const PER_PAGE = 10;
  let listPage = 0;
  const CLOUD = 'demos';
  const docTime = (d) => (d.zeit ? Date.parse(d.zeit) : parseDay(d.datum || '1970-01-01').getTime());
  const stamp = (d) => {
    if (!d.zeit) return esc(de(d.datum));
    const t = new Date(d.zeit);
    return `${esc(de(isoDay(t)))}<small>${pad(t.getHours())}:${pad(t.getMinutes())} Uhr</small>`;
  };
  const signedIn = async () => !!(SYNC && SYNC.configured && await SYNC.user());
  async function cloudUp(d, bytes) {
    if (!bytes || !(await signedIn())) return false;
    const key = '_dokumente/' + d.id + '.pdf';
    const { error } = await SYNC.sb.storage.from(CLOUD).upload(key, new Blob([bytes], { type: 'application/pdf' }), { upsert: true, contentType: 'application/pdf' });
    if (error) { console.warn('PDF-Kopie in die Cloud ging nicht:', error.message); return false; }
    d.cloud = key;
    return true;
  }
  async function cloudDown(key) {
    const { data, error } = await SYNC.sb.storage.from(CLOUD).download(key);
    if (error) throw new Error(error.message);
    return data; // Blob
  }
  // Nur der PC, auf dem ein PDF erstellt wurde, entscheidet über „Datei gelöscht“ (Robin sieht es per Sync).
  // Dabei auch fehlende Cloud-Kopien nachholen (z. B. ältere PDFs oder wenn beim Speichern kein Internet da war).
  let checking = false;
  async function checkFiles() {
    if (!API.docExists || checking) return;
    checking = true;
    let changed = false;
    try {
      const dev = deviceId();
      for (const d of allRecs()) {
        if (!d.rel) continue;
        const here = await API.docExists(d.rel);
        if (!d.pc && here) { d.pc = dev; changed = true; } // ältere Einträge: liegt die Datei hier, wurde sie hier erstellt
        if (d.pc !== dev) continue;
        if (!here && !d.geloescht) { d.geloescht = new Date().toISOString(); changed = true; }
        else if (here && d.geloescht) { delete d.geloescht; changed = true; }
        if (here && !d.cloud && API.docRead) {
          const r = await API.docRead(d.rel);
          if (r.ok && r.data && await cloudUp(d, r.data)) changed = true;
        }
      }
    } catch (e) { console.warn('Dateien prüfen:', e); }
    finally { checking = false; }
    if (changed) { persist(); if (listShown()) renderList(); }
  }
  const listShown = () => !st && !!$('#page-vertraege.act');
  async function openDoc(d, show) {
    if (d.geloescht) { toast('Die Datei wurde gelöscht'); return; }
    try {
      if (API.docOpen) {
        if (!(await API.docExists(d.rel))) {
          if (!d.cloud) { toast('Datei ist nicht auf diesem PC'); return; }
          if (!(await signedIn())) { toast('Bitte zuerst unter Einstellungen anmelden'); return; }
          const blob = await cloudDown(d.cloud);
          const w = await API.docPut(d.rel, new Uint8Array(await blob.arrayBuffer()));
          if (!w.ok) { toast('Speichern ging nicht: ' + w.error); return; }
        }
        const r = show ? await API.docShow(d.rel) : await API.docOpen(d.rel);
        if (!r.ok) toast('Datei nicht gefunden');
        return;
      }
      if (!d.cloud) { toast('PDF liegt nur am PC'); return; }
      if (!(await signedIn())) { toast('Bitte zuerst unter Einstellungen anmelden'); return; }
      const url = URL.createObjectURL(await cloudDown(d.cloud));
      const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) { toast('PDF ging nicht auf: ' + err.message); }
  }
  function fieldsFor(t) {
    const seen = [], map = MAP[t.id] || [];
    for (const k of map) if (k && !k.startsWith('r.') && k !== 'kAnschrift' && !seen.includes(k)) seen.push(k);
    if (map.includes('kAnschrift')) for (const k of ['kStrasse', 'kPlzOrt']) if (!seen.includes(k)) seen.push(k);
    for (const sp of (t.html.match(/data-k="(\w+)"/g) || [])) { const k = sp.slice(8, -1); if (!seen.includes(k)) seen.push(k); }
    if (seen.some((k) => F[k] && F[k].scope === 'kunde') && (seen.includes('kVertreter') || seen.includes('kAnsprech'))) seen.unshift('kTyp');
    return seen;
  }
  function input(k) {
    const f = F[k] || { l: k }, v = raw(k);
    const hint = f.hint || (f.hand ? 'leer = Linie zum Ausfüllen von Hand' : '');
    let el;
    if (f.type === 'select') el = `<select data-v="${k}">${f.opts.map(([o, l]) => `<option value="${esc(o)}" ${o === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    else if (f.type === 'textarea') el = `<textarea data-v="${k}" rows="4" placeholder="${esc(f.ph || '')}">${esc(v)}</textarea>`;
    else el = `<input data-v="${k}" ${f.type === 'date' ? 'type="date"' : ''} value="${esc(v)}" placeholder="${esc(f.ph || '')}" autocomplete="off">`;
    const hide = privat() && f.betrieb ? ' hidden' : '';
    return `<label class="vf" data-vf="${k}"${hide}>${esc(f.l)}${el}${hint ? `<small class="muted">${esc(hint)}</small>` : ''}</label>`;
  }
  function invForm() {
    const r = st.inv;
    return `<div class="vgroup"><h3>Rechnung</h3>
      <div class="two"><label class="vf">Rechnungsdatum<input type="date" data-inv="datum" value="${esc(r.datum)}"></label>
      <label class="vf">Nummer<input value="ND-${esc(invVal('jahr'))}-${esc(invVal('nr'))}" disabled></label></div>
      <label class="vchk"><input type="checkbox" data-inv="erst" ${r.erst ? 'checked' : ''}> Erstellung der Website (400 €)</label>
      <label class="vchk"><input type="checkbox" data-inv="paket" ${r.paket ? 'checked' : ''}> Betreuungspaket</label>
      <div class="two vsub" ${r.paket ? '' : 'hidden'}>
        <label class="vf">Paket<select data-inv="paketName">${['Basis', 'Standard', 'Premium', 'Individuell'].map((p) => `<option ${p === r.paketName ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
        <label class="vf">Preis €/Monat<input data-inv="preis" inputmode="decimal" value="${esc(String(r.preis).replace('.', ','))}" ${r.paketName === 'Individuell' ? '' : 'disabled'}></label>
      </div>
      <label class="vchk"><input type="checkbox" data-inv="buch" ${r.buch ? 'checked' : ''}> Reservierungs-/Terminbuchungssystem (20 €)</label>
      <label class="vf" ${r.paket || r.buch ? '' : 'hidden'}>Monat<input type="month" data-inv="monat" value="${esc(r.monat)}"></label>
      <label class="vchk"><input type="checkbox" data-inv="mehr" ${r.mehr ? 'checked' : ''}> Mehrarbeit (15 € je angefangene halbe Stunde)</label>
      <label class="vf vsub" ${r.mehr ? '' : 'hidden'}>Anzahl halbe Stunden<input data-inv="menge" type="number" min="1" step="1" value="${esc(r.menge)}"></label>
      <label class="vf">Leistungszeitraum / -datum<input data-inv="zeitraum" value="${esc(r.zeitraum)}" placeholder="${esc(autoZeitraum())}"></label>
      <p class="vsum">Gesamt: <b>${eur(invTotals().gesamt)}</b> <span class="muted">· wird nach dem Speichern als <b>offen</b> eingetragen</span></p>
    </div>`;
  }
  function renderEditor() {
    const t = st.t;
    const fields = fieldsFor(t);
    const groups = { kunde: [], dok: [], firma: [] };
    for (const k of fields) groups[(F[k] || {}).scope || 'dok'].push(k);
    const opts = (list) => list.map((s) => `<option value="${s.id}" ${st.save && st.save.id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
    const others = D.saves.filter((s) => s.status !== 'kunde' && s.status !== 'verloren');
    root().innerHTML = `
      <div class="vedit">
        <div class="vprev"><iframe id="v-frame" title="Vorschau" sandbox="allow-same-origin allow-modals"></iframe></div>
        <aside class="vside">
          <button class="link" id="v-back">← alle Vorlagen</button>
          <div><h2>${esc(t.name)}</h2><p class="muted">${esc(t.title)}${t.stand ? ` · Stand ${esc(t.stand)}` : ''}</p></div>
          ${t.art === 'kunde' ? `<label class="vf">Kunde<select id="v-kunde"><option value="">— Kunde wählen —</option>
            ${kunden().length ? `<optgroup label="Kunden">${opts(kunden())}</optgroup>` : ''}
            ${others.length ? `<optgroup label="Weitere Läden">${opts(others)}</optgroup>` : ''}</select></label>` : '<p class="muted">Interne Unterlage – wird unter „Verträge\\Intern“ gespeichert.</p>'}
          ${t.hints.length ? `<details class="vhints"><summary>Hinweise zur Vorlage</summary><ul>${t.hints.map((h) => `<li>${esc(h)}</li>`).join('')}</ul></details>` : ''}
          ${t.id === 'widerruf' ? '<p class="vnote">Nur für Privatkunden: VOR Vertragsschluss geben. Die zwei Kästchen kreuzt der Kunde selbst an.</p>' : ''}
          ${t.id === 'rechnung' ? invForm() : ''}
          ${groups.kunde.length ? `<div class="vgroup"><h3>Kunde <small class="muted">wird am Laden gespeichert</small></h3>${groups.kunde.map(input).join('')}</div>` : ''}
          ${groups.dok.length ? `<div class="vgroup"><h3>Dieses Dokument</h3>${groups.dok.map(input).join('')}</div>` : ''}
          ${groups.firma.length ? `<div class="vgroup"><h3>Eure Daten <small class="muted">nur auf diesem Gerät</small></h3>${groups.firma.map(input).join('')}</div>` : ''}
          <p class="vleer" id="v-leer"></p>
          <button class="btn" id="v-save">${API.pdfSave ? 'Als PDF speichern' : 'Drucken / als PDF sichern'}</button>
          ${st.save && (st.save.dokumente || []).length ? `<div class="vgroup"><h3>Schon erstellt für ${esc(st.save.name)}</h3><ul class="vdocs">${st.save.dokumente.slice().reverse().map((d) => docItem(d, st.save)).join('')}</ul></div>` : ''}
        </aside>
      </div>`;
    const fr = $('#v-frame');
    fr.onload = () => { const d = fr.contentDocument; d.addEventListener('click', onPreviewClick); refresh(); };
    fr.srcdoc = page(t.title, '<div class="doc"></div>', PREVIEW_CSS);
  }
  function refresh() {
    const fr = $('#v-frame'); if (!fr || !st) return;
    const d = fr.contentDocument; if (!d || !d.body) return;
    const box = d.querySelector('.doc'); if (!box) return;
    const y = d.scrollingElement ? d.scrollingElement.scrollTop : 0;
    const res = fill(st.t, 'preview');
    box.innerHTML = res.html;
    const w = fr.clientWidth; d.body.style.zoom = String(Math.min(1, (w - 24) / 800));
    if (d.scrollingElement) d.scrollingElement.scrollTop = y;
    const leer = res.leer.map((k) => (F[k] || {}).l || k);
    $('#v-leer').innerHTML = (st.t.art === 'kunde' && !st.save) ? '⚠ Bitte oben einen Kunden wählen.' : leer.length ? `⚠ Noch leer: ${leer.map(esc).join(', ')}` : (st.t.ph.length ? '✔ Alle Pflichtfelder ausgefüllt' : '');
    $('#v-leer').className = 'vleer ' + ((st.t.art === 'kunde' && !st.save) || leer.length ? 'warn' : 'ok');
  }
  function onPreviewClick(e) {
    const k = e.target.closest && e.target.closest('[data-f]') && e.target.closest('[data-f]').dataset.f;
    if (!k) return;
    const el = k.startsWith('r.') ? $('#v-root [data-inv]') : $(`#v-root [data-v="${k}"]`);
    if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.focus(); el.closest('label')?.classList.add('flash'); setTimeout(() => el.closest('label')?.classList.remove('flash'), 900); }
  }
  function open(id, sid) {
    const t = T[id]; if (!t) return;
    const save = sid ? D.saves.find((s) => s.id === sid) : null;
    st = { t, save, dok: {}, inv: newInvoice(save) };
    go('vertraege');
    renderEditor();
  }
  window.openVertrag = open;

  async function saveDoc() {
    const t = st.t, s = st.save;
    if (t.art === 'kunde' && !s) { toast('Bitte zuerst einen Kunden wählen'); $('#v-kunde')?.focus(); return; }
    if (t.id === 'rechnung') {
      if (!invTotals().gesamt) return toast('Die Rechnung hat keine Position');
      if (!val('fIban')) return toast('Bitte zuerst eure IBAN unten bei „Eure Daten“ eintragen');
      st.inv.nr = nextInvoiceNr(st.inv.datum.slice(0, 4)); // direkt vor dem Speichern neu ziehen
    }
    const res = fill(t, 'print');
    if (res.leer.length) {
      const ok = await window.ask({ title: 'Noch nicht alles ausgefüllt', text: `Leer: ${res.leer.map((k) => (F[k] || {}).l || k).join(', ')}. Im PDF steht dort eine Linie zum Ausfüllen von Hand.`, yes: 'Trotzdem speichern', no: 'Zurück' });
      if (ok === null) return;
    }
    const titel = docTitle(t);
    // PC: der Hauptprozess zählt die echten PDF-Seiten und passt ein; Handy/Browser: Schätzung
    const html = API.pdfSave ? page(titel, res.html) : await fitPage(titel, res.html);
    const rec = { id: uid(), vorlage: t.id, titel, datum: todayIso(), zeit: new Date().toISOString(), pc: deviceId() };
    let bytes = null;
    if (API.pdfSave) {
      $('#v-save').disabled = true;
      const r = await API.pdfSave({ html, fit: true, folder: ['Verträge', s ? s.name : 'Intern'], name: titel + (s ? ' – ' + s.name : '') });
      $('#v-save').disabled = false;
      if (!r.ok) { toast('PDF ging nicht: ' + r.error); return; }
      rec.rel = r.data.rel;
      bytes = r.data.bytes;
    } else printHtml(html);
    if (t.id === 'rechnung') bookInvoice(rec);
    if (s) { s.dokumente = [...(s.dokumente || []), rec]; persist(); renderSaves(); }
    else { ensureDocs(); D.docs.push(rec); persist(); }
    if (bytes) cloudUp(rec, bytes).then((ok) => { if (ok) persist(); });
    toast(rec.rel ? `✔ Gespeichert: ${titel}` : '✔ Druckansicht geöffnet');
    if (rec.rel) API.docOpen(rec.rel);
    renderEditor();
  }
  function bookInvoice(rec) {
    const s = st.save, r = st.inv, tot = invTotals();
    const nr = `ND-${r.datum.slice(0, 4)}-${r.nr}`;
    if (!s.knr) s.knr = invVal('knr');
    rec.nr = nr; rec.betrag = tot.gesamt;
    const abo = (r.paket || r.buch) ? [r.monat] : [];
    const kat = r.erst ? 'Website-Erstellung' : r.paket ? 'Betreuung (Abo)' : r.mehr ? 'Mehrarbeit' : 'Sonstiges';
    D.income.push({ id: 're-' + nr, date: r.datum, amount: tot.gesamt, note: `Rechnung ${nr}: ${s.name}`, status: 'offen', saveId: s.id, rechnung: nr, abo, kat });
    // automatische Abo-Forderung für denselben Monat ersetzen (sonst doppelt)
    for (const m of abo) {
      const id = `abo-${s.id}-${m}`;
      const e = D.income.find((x) => x.id === id);
      if (!e) continue;
      if (e.status === 'offen') { D.income = D.income.filter((x) => x.id !== id); forget('income', id); }
      else toast(`Achtung: Abo ${m} von ${s.name} ist schon als bezahlt eingetragen – bitte prüfen`);
    }
    renderHome && renderHome();
  }
  function printHtml(html) {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    f.srcdoc = html;
    f.onload = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { toast('Drucken ging nicht: ' + e.message); } setTimeout(() => f.remove(), 60000); };
    document.body.appendChild(f);
  }

  /* ---------- Ereignisse ---------- */
  const closeAkte = () => { if (!$('#akte').hidden) $('#akte-bg').click(); };
  document.addEventListener('click', async (e) => {
    if (!e.target.closest('#page-vertraege, #akte')) return;
    const vt = e.target.closest('[data-vt]');
    if (vt) { closeAkte(); open(vt.dataset.vt, vt.dataset.sid || null); return; }
    if (e.target.closest('#akte [data-go="vertraege"]')) { closeAkte(); st = null; renderList(); return; }
    if (e.target.closest('#v-back')) { renderList(); return; }
    if (e.target.closest('#v-save')) { saveDoc(); return; }
    if (e.target.closest('#v-folder')) { API.docShow('Verträge'); return; }
    const pg = e.target.closest('[data-vpage]');
    if (pg) { listPage += +pg.dataset.vpage; renderList(); $('#page-vertraege .vrecent')?.scrollIntoView({ block: 'nearest' }); return; }
    const li = e.target.closest('[data-doc]');
    if (li) {
      const d = findDoc(li.dataset.doc, li.dataset.sid);
      if (!d || !d.rel) return;
      if (e.target.closest('[data-doc-open]')) openDoc(d, false);
      if (e.target.closest('[data-doc-show]')) openDoc(d, true);
    }
  });
  document.addEventListener('input', (e) => {
    if (!st || !e.target.closest('#v-root')) return;
    const k = e.target.dataset.v, ik = e.target.dataset.inv;
    if (k) { setVal(k, e.target.value); refresh(); return; }
    if (ik && e.target.type !== 'checkbox') {
      st.inv[ik] = ik === 'preis' ? (parseFloat(e.target.value.replace(',', '.')) || 0) : e.target.value;
      if (ik === 'paketName') { const p = { Basis: 20, Standard: 30, Premium: 50 }[e.target.value]; if (p) st.inv.preis = p; }
      refresh();
      const sum = $('#v-root .vsum b'); if (sum) sum.textContent = eur(invTotals().gesamt);
    }
  });
  document.addEventListener('change', (e) => {
    if (!st || !e.target.closest('#v-root')) return;
    if (e.target.id === 'v-kunde') {
      st.save = D.saves.find((s) => s.id === e.target.value) || null;
      st.inv = newInvoice(st.save);
      renderEditor(); return;
    }
    const ik = e.target.dataset.inv;
    if (ik && e.target.type === 'checkbox') { st.inv[ik] = e.target.checked; if (ik === 'buch' && st.save) setVal('buchung', e.target.checked); updateInvForm(); refresh(); }
    else if (ik && ['paketName', 'monat', 'datum'].includes(ik)) updateInvForm();
    if (e.target.dataset.v === 'kTyp') { $$('#v-root [data-vf]').forEach((l) => { const f = F[l.dataset.vf]; if (f && f.betrieb) l.hidden = privat(); }); refresh(); }
  });
  F.buchung = { scope: 'kunde' };
  function updateInvForm() {
    const box = $('#v-root .vgroup'); if (!box || !st || st.t.id !== 'rechnung') return;
    const a = document.activeElement, key = a && a.dataset && a.dataset.inv, pos = a && a.selectionStart;
    box.outerHTML = invForm();
    if (key) { const el = $(`#v-root [data-inv="${key}"]`); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch {} } }
  }

  /* ---------- Laden-Akte: Verträge & Rechnungen ---------- */
  const origExtras = window.akteExtras;
  window.akteExtras = (s) => {
    const docs = (s.dokumente || []).slice().reverse();
    return (origExtras ? origExtras(s) : '') + `<section class="ak-sec">
      <h3>Verträge & Rechnungen ${s.knr ? `<span class="muted">${esc(s.knr)}</span>` : ''}</h3>
      ${docs.length ? `<ul class="vdocs">${docs.map((d) => docItem(d, s)).join('')}</ul>` : '<p class="muted">Noch keine Unterlagen erstellt.</p>'}
      <div class="row">${['betreuung', 'rechnung', 'widerruf', 'avv'].map((id) => `<button class="btn sm ghost" data-vt="${id}" data-sid="${s.id}">${esc(T[id] ? T[id].name.replace(/\s*\(.*\)$/, '') : id)}</button>`).join('')}<button class="link" data-go="vertraege">alle Vorlagen →</button></div>
    </section>`;
  };

  /* ---------- einhängen ---------- */
  const origGo = go;
  go = function (p) {
    origGo(p);
    if (p === 'vertraege' && !st) renderList();
  };
  window.addEventListener('resize', () => { if (st) refresh(); });
  // nach dem Sync (z. B. neue Unterlage von Robin) die Liste neu zeichnen
  const origRerender = rerenderAll;
  rerenderAll = function () { origRerender(); if (listShown()) renderList(); };
  if (!V.length) console.warn('Verträge: keine Vorlagen geladen');
})();
