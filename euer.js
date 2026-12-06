/* NextDoorWeb – EÜR-tauglich:
   · Abo-Zahlungen und Rechnungen stehen erst auf „offen“ und zählen erst als Einnahme, wenn sie bezahlt sind (mit Datum)
   · „Wer muss noch zahlen?“ auf Home, Warnung ab 2 Monatszahlungen im Rückstand (Betreuungsvertrag § 7 Nr. 4)
   · Ausgaben mit Kategorie und Beleg (PC: Dokumente\NextDoorWeb\Belege\<Jahr>, zusätzlich privat in Supabase)
   · Jahres-Export als Excel-Datei mit Summen (Dokumente\NextDoorWeb\EÜR) */
'use strict';
(() => {
  const BUCKET = 'demos';
  const signedIn = async () => !!(SYNC && SYNC.configured && await SYNC.user());
  const cloudKey = (rel) => '_belege/' + Date.now().toString(36) + '/' + String(rel).split('/').map((seg) =>
    seg.replace(/[^A-Za-z0-9._()\-]/g, (c) => '_' + c.codePointAt(0).toString(16) + '_')).join('/');
  const safe = (s) => String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 70) || 'Beleg';
  const deDate = (iso) => iso.split('-').reverse().join('.');
  function parseDe(v) {
    v = String(v || '').trim();
    if (/^heute$/i.test(v) || !v) return todayIso();
    let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); if (m) return v;
    m = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(v); if (!m) return null;
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const d = new Date(y, +m[2] - 1, +m[1]);
    return d.getMonth() === +m[2] - 1 ? isoDay(d) : null;
  }
  const aboKey = (e) => (/-(\d{4}-\d{2})$/.exec(e.id) || [])[1];
  const isMonthly = (e) => /^abo-/.test(e.id) || (e.abo && e.abo.length > 0);
  const monthsOf = (e) => (e.abo && e.abo.length ? e.abo : /^abo-/.test(e.id) && aboKey(e) ? [aboKey(e)] : []);
  // Vertrag § 7: Monatspauschale fällig bis zum 3. Werktag (ohne Sa/So und feste Feiertage) – danach Rückstand
  const FEIERTAGE = ['01-01', '05-01', '10-03', '11-01', '12-25', '12-26'];
  function dueDay(ym) {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m - 1, 1);
    for (let n = 0; ; d.setDate(d.getDate() + 1)) {
      const wd = d.getDay(), md = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      if (wd !== 0 && wd !== 6 && !FEIERTAGE.includes(md) && ++n === 3) return d;
    }
  }
  const pad = (n) => String(n).padStart(2, '0');
  const overdueMonths = (list, today) => new Set(list.flatMap(monthsOf).filter((ym) => today > dueDay(ym))).size;

  /* ---------- 1) alte automatische Abo-Einträge umstellen ---------- */
  function migrate() {
    let n = 0;
    for (const e of D.income) {
      if (e.status || !e.auto) continue;
      e.status = 'offen';
      if (!e.saveId && /^abo-/.test(e.id)) e.saveId = e.id.replace(/^abo-/, '').replace(/-\d{4}-\d{2}$/, '');
      if (!e.kat) e.kat = 'Betreuung (Abo)';
      n++;
    }
    if (n) {
      persist();
      setTimeout(() => toast(`${n} automatische Abo-Einträge stehen jetzt auf „offen“ – auf Home abhaken, was schon bezahlt ist`), 1500);
    }
  }

  /* ---------- 2) Wer muss noch zahlen? ---------- */
  function label(e) {
    const k = aboKey(e);
    if (/^abo-/.test(e.id) && k) return `${k.slice(5)}/${k.slice(0, 4)} · ${eur(e.amount)}`;
    if (e.rechnung) return `${e.rechnung} · ${eur(e.amount)}`;
    return `${fmtShort(e.date)} · ${eur(e.amount)}`;
  }
  function renderOpenPay() {
    const box = $('#openpay'); if (!box) return;
    const open = D.income.filter((e) => !isPaid(e) && e.amount > 0).sort((a, b) => a.date.localeCompare(b.date));
    if (!open.length) { box.innerHTML = ''; return; }
    const groups = new Map();
    for (const e of open) {
      const s = e.saveId && D.saves.find((x) => x.id === e.saveId);
      const key = s ? s.id : 'x:' + e.id;
      if (!groups.has(key)) groups.set(key, { s, name: s ? s.name : (e.note || 'Ohne Kunde'), list: [] });
      groups.get(key).list.push(e);
    }
    const today = parseDay(todayIso());
    const total = open.reduce((a, e) => a + e.amount, 0);
    box.innerHTML = `<div class="card home-block openpay">
      <div class="cardhead"><h2>💶 Wer muss noch zahlen?</h2><span class="muted">${eur(total)} offen · zählt erst als Einnahme, wenn ihr „✓“ drückt</span></div>
      <ul>${[...groups.values()].map((g) => {
        const sum = g.list.reduce((a, e) => a + e.amount, 0);
        const rueck = overdueMonths(g.list, today);
        const days = Math.max(0, Math.floor((today - parseDay(g.list[0].date)) / 864e5));
        const warn = rueck >= 2;
        return `<li class="${warn ? 'warn' : ''}">
          <b>${esc(g.name)}</b>
          <span class="muted">${g.list.length} offen · ${eur(sum)}${days ? ` · ältester seit ${days} Tagen` : ''}</span>
          ${warn ? `<span class="tg red" title="Betreuungsvertrag § 7 Nr. 4: Bei zwei Monatszahlungen Rückstand darf die Betreuung nach Mahnung ruhen, bis bezahlt ist. Die Website bleibt online.">⚠ ${rueck} Monatszahlungen im Rückstand → erst mahnen</span>` : ''}
          <span class="grow"></span>
          ${g.list.map((e) => `<button class="paid" data-paid="${e.id}" title="${esc(e.note || '')} – als bezahlt eintragen">✓ ${esc(label(e))}</button>`).join('')}
          ${g.s && g.s.phone ? `<a class="btn sm ghost" href="tel:${esc(g.s.phone.replace(/[^\d+]/g, ''))}" title="Anrufen">📞</a>` : ''}
          ${g.s ? `<button class="btn sm ghost" data-op-akte="${g.s.id}">Akte</button>` : ''}
        </li>`;
      }).join('')}</ul></div>`;
  }

  /* ---------- 3) als bezahlt eintragen ---------- */
  async function markPaid(id) {
    const e = D.income.find((x) => x.id === id); if (!e) return;
    const v = await window.ask({
      title: `Bezahlt: ${e.note || 'Eintrag'}`,
      text: `${eur(e.amount)} – an welchem Tag kam das Geld an? Dieser Tag zählt für die EÜR.`,
      label: 'Datum (TT.MM.JJJJ)', value: deDate(todayIso()), yes: '✓ Als bezahlt eintragen', no: 'Abbrechen'
    });
    if (v === null) return;
    const iso = parseDe(v);
    if (!iso) { toast('Bitte das Datum als TT.MM.JJJJ eingeben'); return; }
    e.status = 'bezahlt'; e.paidDate = iso;
    persist(); renderHome();
    toast(`${eur(e.amount, true)} bezahlt – zählt jetzt als Einnahme`);
  }

  /* ---------- 4) Belege ---------- */
  async function upload(rel, bytes, type) {
    const key = cloudKey(rel);
    const mime = type || NDWSync.mime(rel);
    const { error } = await SYNC.sb.storage.from(BUCKET).upload(key, new Blob([bytes], { type: mime }), { upsert: true, contentType: mime });
    if (error) throw new Error(error.message);
    return key;
  }
  async function download(key) {
    const { data, error } = await SYNC.sb.storage.from(BUCKET).download(key);
    if (error) throw new Error(error.message);
    return data; // Blob
  }
  async function pickBeleg() {
    const f = $('#f-income');
    const date = f.date.value || todayIso();
    const name = `${date} ${safe(f.note.value || 'Beleg')}`;
    if (API.belegPick) {
      const r = await API.belegPick({ year: date.slice(0, 4), name });
      if (!r.ok) { toast('Beleg: ' + r.error); return; }
      if (!r.data) return;
      f.dataset.beleg = r.data.rel; delete f.dataset.belegCloud;
      syncIncomeForm();
      if (r.data.bytes && await signedIn()) {
        try { f.dataset.belegCloud = await upload(r.data.rel, r.data.bytes); } catch (e) { toast('Beleg nur auf dem PC gespeichert: ' + e.message); return; }
      }
      toast('Beleg gespeichert – jetzt „Eintragen“ drücken');
      return;
    }
    if (!(await signedIn())) { toast('Bitte zuerst unter Einstellungen anmelden – dann kommt der Beleg auch auf den PC'); return; }
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*,application/pdf';
    inp.onchange = async () => {
      const file = inp.files[0]; if (!file) return;
      const ext = ((file.name.split('.').pop() || 'jpg').toLowerCase()).replace(/[^a-z0-9]/g, '') || 'jpg';
      const rel = `${date.slice(0, 4)}/${name}.${ext}`;
      try {
        f.dataset.belegCloud = await upload(rel, new Uint8Array(await file.arrayBuffer()), file.type);
        f.dataset.beleg = rel; syncIncomeForm();
        toast('Beleg hochgeladen – jetzt „Eintragen“ drücken');
      } catch (e) { toast('Upload ging nicht: ' + e.message); }
    };
    inp.click();
  }
  async function fetchToPc(e) {
    if (!API.belegWrite || !e.beleg || !e.belegCloud) return false;
    if (await API.docExists('Belege/' + e.beleg)) return true;
    if (!(await signedIn())) return false;
    const blob = await download(e.belegCloud);
    const r = await API.belegWrite(e.beleg, new Uint8Array(await blob.arrayBuffer()));
    return r.ok;
  }
  async function openBeleg(id) {
    const e = D.income.find((x) => x.id === id); if (!e) return;
    try {
      if (API.belegOpen) {
        if (e.beleg && !(await API.docExists('Belege/' + e.beleg))) await fetchToPc(e);
        const r = e.beleg ? await API.belegOpen(e.beleg) : { ok: false };
        if (!r.ok || !r.data) toast('Beleg ist nicht auf diesem PC');
        return;
      }
      if (!e.belegCloud || !(await signedIn())) { toast('Beleg liegt nur auf dem PC'); return; }
      const url = URL.createObjectURL(await download(e.belegCloud));
      const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) { toast('Beleg ging nicht auf: ' + err.message); }
  }

  /* ---------- 5) Jahres-Export (Excel) ---------- */
  const X = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
  const colName = (i) => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
  const serial = (iso) => { const [y, m, d] = iso.split('-').map(Number); return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5; };
  // Zelle: Text | Zahl | { v, s (Stil), f (Formel), d (Datum ISO) }  · Stile: 1 fett, 2 Datum, 3 Euro, 4 Euro fett, 5 Titel
  function cellXml(c, ref) {
    if (c == null || c === '') return '';
    if (typeof c !== 'object') c = { v: c };
    const s = c.s != null ? ` s="${c.s}"` : '';
    if (c.d) return `<c r="${ref}" s="2"><v>${serial(c.d)}</v></c>`;
    if (c.f) return `<c r="${ref}"${s}><f>${X(c.f)}</f><v>${Math.round((c.v || 0) * 100) / 100}</v></c>`;
    if (typeof c.v === 'number') return `<c r="${ref}"${s}><v>${c.v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${X(c.v)}</t></is></c>`;
  }
  function sheetXml(rows, widths, freeze) {
    const data = rows.map((r, ri) => `<row r="${ri + 1}">${(r || []).map((c, ci) => cellXml(c, colName(ci) + (ri + 1))).join('')}</row>`).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0">${freeze ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ''}</sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${data}</sheetData></worksheet>`;
  }
  const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="DD.MM.YYYY"/><numFmt numFmtId="165" formatCode="#,##0.00\\ &quot;€&quot;"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) {
    const enc = new TextEncoder(), parts = [], central = [];
    const now = new Date();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    let off = 0;
    for (const f of files) {
      const name = enc.encode(f.name), data = enc.encode(f.data), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, time, 2], [12, date, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, name.length, 2], [28, 0, 2]]
        .forEach(([o, v, n]) => (n === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true)));
      parts.push(new Uint8Array(h.buffer), name, data);
      const c = new DataView(new ArrayBuffer(46));
      [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, time, 2], [14, date, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, name.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, off, 4]]
        .forEach(([o, v, n]) => (n === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true)));
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + data.length;
    }
    const csize = central.reduce((a, b) => a + b.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
    const all = [...parts, ...central, new Uint8Array(e.buffer)];
    const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
    let p = 0; for (const a of all) { out.set(a, p); p += a.length; }
    return out;
  }
  function xlsx(sheets) {
    const ns = 'http://schemas.openxmlformats.org';
    return zip([
      { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
      { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${X(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${ns}/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${ns}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { name: 'xl/styles.xml', data: STYLES },
      ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s.rows, s.widths, s.freeze) }))
    ]);
  }
  const sum = (l) => Math.round(l.reduce((a, e) => a + Math.abs(e.amount), 0) * 100) / 100;
  function buildYear(y) {
    const inY = (e) => bookDate(e).slice(0, 4) === String(y);
    const paid = D.income.filter((e) => isPaid(e) && inY(e)).sort((a, b) => bookDate(a).localeCompare(bookDate(b)));
    const ein = paid.filter((e) => e.amount > 0), aus = paid.filter((e) => e.amount < 0);
    const offen = D.income.filter((e) => !isPaid(e) && e.amount > 0).sort((a, b) => a.date.localeCompare(b.date));
    const kunde = (e) => (e.saveId && (D.saves.find((s) => s.id === e.saveId) || {}).name) || '';
    const head = (l) => l.map((v) => ({ v, s: 1 }));
    const last = (n) => Math.max(n, 2);
    const einRows = [head(['Bezahlt am', 'Beschreibung', 'Kunde', 'Rechnung', 'Kategorie', 'Betrag']),
      ...ein.map((e) => [{ d: bookDate(e) }, e.note || '', kunde(e), e.rechnung || '', e.kat || '', { v: e.amount, s: 3 }])];
    const einSumRow = einRows.length + 2;
    einRows.push([], ['', '', '', '', { v: 'Summe', s: 1 }, { f: `SUM(F2:F${last(ein.length + 1)})`, v: sum(ein), s: 4 }]);
    const ausRows = [head(['Bezahlt am', 'Beschreibung', 'Kategorie', 'Beleg', 'Betrag']),
      ...aus.map((e) => [{ d: bookDate(e) }, e.note || '', e.kat || 'ohne Kategorie', e.beleg ? 'Belege/' + e.beleg : (e.belegCloud ? 'nur online' : 'fehlt'), { v: Math.abs(e.amount), s: 3 }])];
    const ausSumRow = ausRows.length + 2;
    ausRows.push([], ['', '', '', { v: 'Summe', s: 1 }, { f: `SUM(E2:E${last(aus.length + 1)})`, v: sum(aus), s: 4 }]);
    const kats = [...new Set([...KAT_AUS, ...aus.map((e) => e.kat || 'ohne Kategorie')])].filter((k) => aus.some((e) => (e.kat || 'ohne Kategorie') === k));
    const offRows = [head(['Fällig seit', 'Beschreibung', 'Kunde', 'Rechnung', 'Betrag']),
      ...offen.map((e) => [{ d: e.date }, e.note || '', kunde(e), e.rechnung || '', { v: e.amount, s: 3 }])];
    const gewinn = Math.round((sum(ein) - sum(aus)) * 100) / 100;
    const ue = [
      [{ v: `EÜR ${y} – NextDoorWeb (Inhaber Robin Hünewinckell)`, s: 5 }],
      ['Erstellt am', { d: todayIso() }],
      [],
      [{ v: 'Betriebseinnahmen (bezahlt)', s: 1 }, { f: `Einnahmen!F${einSumRow}`, v: sum(ein), s: 4 }],
      [{ v: 'Betriebsausgaben (bezahlt)', s: 1 }, { f: `Ausgaben!E${ausSumRow}`, v: sum(aus), s: 4 }],
      [{ v: 'Gewinn / Verlust', s: 1 }, { f: 'B4-B5', v: gewinn, s: 4 }],
      [],
      [{ v: 'Ausgaben nach Kategorie', s: 1 }],
      ...kats.map((k) => [k, { f: `SUMIF(Ausgaben!C:C,"${k}",Ausgaben!E:E)`, v: sum(aus.filter((e) => (e.kat || 'ohne Kategorie') === k)), s: 3 }]),
      [],
      [{ v: 'Offene Forderungen (noch nicht bezahlt, nicht in der EÜR)', s: 1 }, { v: sum(offen), s: 3 }],
      [],
      [{ v: 'Hinweise', s: 1 }],
      ['Kleinunternehmer nach § 19 UStG: Es wird keine Umsatzsteuer ausgewiesen, alle Beträge sind Endbeträge.'],
      ['Gezählt wird der Tag, an dem das Geld ankam bzw. bezahlt wurde (Zuflussprinzip, § 11 EStG).'],
      ['Regelmäßige Zahlungen bis 10 Tage vor/nach dem Jahreswechsel gehören in das Jahr, zu dem sie wirtschaftlich gehören (§ 11 Abs. 1 Satz 2 EStG).'],
      ['Geräte über 800 € netto nicht auf einmal absetzen, sondern über die Nutzungsdauer abschreiben.'],
      ['Werte in die Anlage EÜR bei ELSTER übertragen. Keine Steuerberatung – im Zweifel Finanzamt oder Steuerberatung fragen.']
    ];
    return xlsx([
      { name: 'Übersicht', rows: ue, widths: [58, 18] },
      { name: 'Einnahmen', rows: einRows, widths: [12, 44, 26, 15, 22, 14], freeze: true },
      { name: 'Ausgaben', rows: ausRows, widths: [12, 44, 34, 46, 14], freeze: true },
      { name: 'Offen', rows: offRows, widths: [12, 44, 26, 15, 14], freeze: true }
    ]);
  }
  async function exportYear() {
    const y = $('#euer-year').value || String(new Date().getFullYear());
    // fehlende Belege (z. B. vom Handy) vorher auf den PC holen
    if (API.belegWrite) {
      let missing = 0;
      for (const e of D.income.filter((x) => x.amount < 0 && isPaid(x) && bookDate(x).startsWith(y) && x.belegCloud)) {
        try { if (!(await fetchToPc(e))) missing++; } catch { missing++; }
      }
      if (missing) toast(`${missing} Beleg(e) konnten nicht geladen werden – bitte anmelden`);
    }
    const bytes = buildYear(y);
    const name = `EÜR ${y}.xlsx`;
    if (API.docWrite) {
      const r = await API.docWrite({ folder: ['EÜR'], name, bytes });
      if (!r.ok) { toast('Export ging nicht: ' + r.error); return; }
      API.docShow(r.data.rel);
      toast(`✔ ${name} gespeichert (Dokumente\\NextDoorWeb\\EÜR)`);
      return;
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a'); a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function renderYears() {
    const sel = $('#euer-year'); if (!sel) return;
    const ys = new Set([new Date().getFullYear()]);
    for (const e of D.income) { const y = +bookDate(e).slice(0, 4); if (y) ys.add(y); }
    const cur = sel.value || String(new Date().getFullYear());
    sel.innerHTML = [...ys].sort((a, b) => b - a).map((y) => `<option ${String(y) === cur ? 'selected' : ''}>${y}</option>`).join('');
  }
  window.NDWEuer = { buildYear, parseDe };

  /* ---------- Ereignisse ---------- */
  document.addEventListener('click', (e) => {
    const p = e.target.closest('[data-paid]');
    if (p && e.target.closest('#ledger, #openpay')) { markPaid(p.dataset.paid); return; }
    const b = e.target.closest('[data-beleg]');
    if (b && e.target.closest('#ledger')) { openBeleg(b.dataset.beleg); return; }
    const ak = e.target.closest('[data-op-akte]');
    if (ak) { go('saves'); openAkte(ak.dataset.opAkte); }
  });
  $('#beleg-add').onclick = pickBeleg;
  $('#euer-export').onclick = exportYear;

  /* ---------- einhängen ---------- */
  const origHome = renderHome;
  renderHome = function () { origHome(); renderOpenPay(); renderYears(); };
  function boot() {
    if (!D) return setTimeout(boot, 300);
    migrate(); syncIncomeForm(''); renderHome();
  }
  boot();
})();
