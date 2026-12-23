/* NextDoorWeb – Sync mit Supabase (gleich für PC-App und Handy-App)
   Prinzip: Jeder Eintrag (Step, Einnahme, Save, Termin, internes Dokument) ist eine eigene Zeile in der Tabelle "items".
   Wir merken uns pro Eintrag, wie er beim letzten Abgleich aussah ("base"). Hat sich lokal etwas
   geändert, wird es hochgeladen; hat sich nur online etwas geändert, wird es übernommen. */
'use strict';
(function () {
  const KINDS = { step: 'steps', income: 'income', save: 'saves', event: 'events', doc: 'docs' };
  const BUCKET = 'demos';

  // Objekt immer gleich in Text umwandeln (Schlüssel sortiert), damit Vergleiche stimmen
  function stable(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort()
      .map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  }
  const hash = (o) => (o == null ? null : stable(o));

  function slug(s) {
    return String(s).toLowerCase()
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'demo';
  }
  const MIME = {
    html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8',
    js: 'text/javascript; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', ico: 'image/x-icon',
    woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', pdf: 'application/pdf'
  };
  const mime = (p) => MIME[(p.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';
  // Online-Speicher erlaubt nicht alle Zeichen (z. B. Umlaute, #, %, [ ]) in Dateinamen.
  // Deshalb wird der Speicher-Name umgeschrieben – der echte Dateiname bleibt in „files“ erhalten.
  const storeKey = (p) => String(p).split('/').map((seg) =>
    seg.replace(/[^A-Za-z0-9._()\-]/g, (c) => '_' + c.codePointAt(0).toString(16) + '_')).join('/');

  async function fetchAll(query) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await query().range(from, from + 999);
      if (error) throw error;
      out.push(...data);
      if (data.length < 1000) return out;
    }
  }

  class Sync {
    constructor(cfg) {
      this.configured = !!(cfg && cfg.supabaseUrl && cfg.supabaseKey && window.supabase);
      if (this.configured) {
        this.sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
          auth: { persistSession: true, autoRefreshToken: true, storageKey: 'ndw-auth' }
        });
      }
    }

    async user() {
      if (!this.configured) return null;
      const { data } = await this.sb.auth.getSession();
      return (data && data.session && data.session.user) || null;
    }
    async signIn(email, password) {
      const { error } = await this.sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
    async signOut() { if (this.configured) await this.sb.auth.signOut(); }

    /* ---------- Einträge abgleichen ---------- */
    async syncItems(D) {
      const meta = D._sync || (D._sync = {});
      meta.base = meta.base || {};
      const firstSync = !meta.initialized; // beim allerersten Mal gewinnt, was online schon steht

      // 1) Holen
      const since = meta.lastPull ? new Date(new Date(meta.lastPull).getTime() - 5000).toISOString() : null;
      const rows = await fetchAll(() => {
        let q = this.sb.from('items').select('*').order('updated_at', { ascending: true });
        return since ? q.gt('updated_at', since) : q;
      });
      // Erst NACH dem Holen einlesen: was währenddessen gelöscht oder angelegt wurde, zählt mit
      const local = new Map();
      for (const [kind, key] of Object.entries(KINDS)) {
        D[key] = D[key] || [];
        for (const it of D[key]) local.set(kind + ':' + it.id, { kind, it });
      }
      let pulled = 0;
      let maxTs = meta.lastPull || null;
      for (const r of rows) {
        if (!maxTs || new Date(r.updated_at) > new Date(maxTs)) maxTs = r.updated_at;
        if (!KINDS[r.kind]) continue;
        const cur = local.get(r.id);
        const lh = hash(cur && cur.it);
        const bh = meta.base[r.id] ?? null;
        if (lh !== bh && !firstSync) continue; // hier lokal geändert -> lokale Version gewinnt
        const rh = r.deleted ? null : hash(r.data);
        if (rh === lh) { if (rh === null) delete meta.base[r.id]; else meta.base[r.id] = rh; continue; }
        const arr = D[KINDS[r.kind]];
        const localId = r.id.slice(r.kind.length + 1);
        const idx = arr.findIndex((x) => String(x.id) === localId);
        if (r.deleted) {
          if (idx >= 0) arr.splice(idx, 1);
          local.delete(r.id);
          delete meta.base[r.id];
        } else {
          // Eintrag an Ort und Stelle ändern: ein offenes Fenster (Akte, Kunden-Infos) schreibt sonst ins Leere
          if (idx >= 0) { const t = arr[idx]; for (const k of Object.keys(t)) delete t[k]; Object.assign(t, r.data); } else arr.push(r.data);
          local.set(r.id, { kind: r.kind, it: idx >= 0 ? arr[idx] : r.data });
          meta.base[r.id] = rh;
        }
        pulled++;
      }
      meta.lastPull = maxTs;

      // 2) Hochladen
      // Sicherung: online gelöscht wird NUR, was in der App bewusst gelöscht wurde (meta.deleted).
      // Fehlt ein Eintrag aus anderem Grund, wird er von online zurückgeholt statt gelöscht.
      meta.deleted = meta.deleted || {};
      const ups = [], lost = [];
      for (const k of new Set([...local.keys(), ...Object.keys(meta.base)])) {
        const cur = local.get(k);
        const lh = hash(cur && cur.it);
        if (lh === (meta.base[k] ?? null)) continue;
        if (!cur && !meta.deleted[k]) { lost.push(k); continue; }
        ups.push({ id: k, kind: k.split(':')[0], data: cur ? JSON.parse(JSON.stringify(cur.it)) : null, deleted: !cur }); // Kopie: Stand von jetzt
      }
      let restored = 0;
      for (let i = 0; i < lost.length; i += 200) {
        const { data, error } = await this.sb.from('items').select('*').in('id', lost.slice(i, i + 200));
        if (error) throw error;
        for (const r of data) {
          if (r.deleted || !KINDS[r.kind]) { delete meta.base[r.id]; continue; }
          D[KINDS[r.kind]].push(r.data);
          meta.base[r.id] = hash(r.data);
          restored++;
        }
      }
      if (restored) console.warn('Sync: ' + restored + ' Eintrag/Einträge wiederhergestellt statt gelöscht');
      // „doc“ (interne Dokumente) braucht einmal das SQL aus supabase/setup.sql – bis dahin den Rest trotzdem abgleichen
      const docUps = ups.filter((u) => u.kind === 'doc');
      const mainUps = ups.filter((u) => u.kind !== 'doc');
      const push = async (list) => {
        for (let i = 0; i < list.length; i += 500) {
          const chunk = list.slice(i, i + 500);
          const { error } = await this.sb.from('items').upsert(chunk);
          if (error) return error;
          for (const u of chunk) { if (u.deleted) { delete meta.base[u.id]; delete meta.deleted[u.id]; } else meta.base[u.id] = hash(u.data); }
        }
        return null;
      };
      const e1 = await push(mainUps);
      if (e1) throw e1;
      const e2 = await push(docUps);
      if (e2) {
        if (e2.code === '23514' || /kind_check|check constraint/i.test(e2.message || '')) this.docKindMissing = true;
        else throw e2;
      } else if (docUps.length) this.docKindMissing = false;
      // Lösch-Markierungen aufräumen (Eintrag wieder da, z. B. nach „Rückgängig“)
      const now = new Set(Object.entries(KINDS).flatMap(([kind, key]) => D[key].map((it) => kind + ':' + it.id)));
      for (const k of Object.keys(meta.deleted)) if (now.has(k) || !(k in meta.base)) delete meta.deleted[k];
      meta.initialized = true;
      meta.lastSync = new Date().toISOString();
      return { pulled: pulled + restored, pushed: ups.length, restored };
    }

    /* ---------- Demos ---------- */
    async remoteDemos() {
      return fetchAll(() => this.sb.from('demos').select('*').order('name'));
    }
    async uploadDemo(id, name, files, modified, size) {
      // files: [{ path: 'index.html', data: Uint8Array }]
      for (const f of files) {
        const { error } = await this.sb.storage.from(BUCKET)
          .upload(id + '/' + storeKey(f.path), new Blob([f.data], { type: mime(f.path) }), { upsert: true, contentType: mime(f.path) });
        if (error) throw new Error(`Upload ${id}/${f.path}: ${error.message}`);
      }
      const { error } = await this.sb.from('demos').upsert({
        id, name, files: files.map((f) => f.path), size, modified, deleted: false
      });
      if (error) throw error;
    }
    async setDemoCategory(id, category) {
      const { error } = await this.sb.from('demos').update({ category }).eq('id', id);
      if (error) throw new Error(error.message);
    }
    async deleteDemo(id) {
      const { data: row, error: e1 } = await this.sb.from('demos').select('files').eq('id', id).maybeSingle();
      if (e1) throw e1;
      if (!row) return; // war nie online
      const paths = (row.files || []).map((p) => id + '/' + storeKey(p));
      if (paths.length) {
        const { error } = await this.sb.storage.from(BUCKET).remove(paths);
        if (error) throw new Error('Löschen der Dateien: ' + error.message);
      }
      const { error } = await this.sb.from('demos').update({ deleted: true, files: [] }).eq('id', id);
      if (error) throw error;
    }
    async downloadFile(id, path) {
      const { data, error } = await this.sb.storage.from(BUCKET).download(id + '/' + storeKey(path));
      if (error) throw new Error(`Download ${path}: ${error.message}`);
      return data; // Blob
    }
  }

  window.NDWSync = { Sync, slug, mime, hash };
})();
