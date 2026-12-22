/* Mes passes WCS — stockage sur l'appareil.
   Remplace le stockage de Claude : même interface (window.claude.use('db' | 'assets' | 'user' | 'downloads')),
   mais la liste vit dans IndexedDB et les vidéos dans le cache du navigateur, sur ce téléphone.
   Chaque fiche garde une date de modification et un drapeau « à synchroniser » pour une synchro future. */
(function () {
  'use strict';
  window.WCS_LOCAL = true;
  const VCN = 'wcs-videos-v1';
  const clone = v => v == null ? v : (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
  const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
  const docId = () => { const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', r = crypto.getRandomValues(new Uint8Array(20)); let s = ''; for (const x of r) s += a[x % 62]; return s; };
  const err = (code, message) => Object.assign(new Error(message), { code });

  /* ---------- IndexedDB ---------- */
  let dbp = null;
  function idb() {
    if (!dbp) dbp = new Promise((res, rej) => {
      const r = indexedDB.open('wcs', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('docs')) d.createObjectStore('docs', { keyPath: 'k' });
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'k' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(err('blocked', 'Base locale bloquée : ferme les autres onglets de l’appli.'));
    });
    return dbp;
  }
  const req2p = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  async function all(store) { const d = await idb(); return req2p(d.transaction(store).objectStore(store).getAll()); }
  async function putMany(store, recs) {
    const d = await idb();
    return new Promise((res, rej) => {
      const t = d.transaction(store, 'readwrite'), s = t.objectStore(store);
      recs.forEach(r => s.put(r));
      t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || err('aborted', 'Écriture annulée'));
    });
  }
  async function getMeta(k) { const d = await idb(); const r = await req2p(d.transaction('meta').objectStore('meta').get(k)); return r ? r.v : undefined; }
  function setMeta(k, v) { return putMany('meta', [{ k, v }]); }

  /* ---------- copie en mémoire + écouteurs ---------- */
  const M = {};                       // col -> Map(id -> {k,col,id,data,ts,dirty})
  const colL = {}, docL = {};
  const ready = all('docs').then(rs => { for (const r of rs) (M[r.col] || (M[r.col] = new Map())).set(r.id, r); }).catch(e => { console.error(e); });
  const colMap = c => M[c] || (M[c] = new Map());
  function snapCol(c) {
    const docs = [];
    for (const r of colMap(c).values()) if (r.data) { const d = r.data; docs.push({ id: r.id, exists: true, data: () => clone(d) }); }
    return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false, hasPendingWrites: false } };
  }
  function snapDoc(c, id) { const r = colMap(c).get(id), d = r && r.data; return { id, exists: !!d, data: () => d ? clone(d) : undefined, metadata: { fromCache: false } }; }
  const safe = (f, s) => { try { f(s); } catch (e) { console.error(e); } };
  const pend = new Set(); let queued = false;
  function emit(c, id) {
    pend.add(c + '\u0000' + id);
    if (queued) return; queued = true;
    queueMicrotask(() => {
      queued = false; const p = [...pend]; pend.clear(); const cols = new Set();
      for (const k of p) { const [cc, ii] = k.split('\u0000'); cols.add(cc); (docL[cc + '/' + ii] || []).forEach(f => safe(f, snapDoc(cc, ii))); }
      for (const cc of cols) (colL[cc] || []).forEach(f => safe(f, snapCol(cc)));
    });
  }
  async function writeMany(items) { // [{c,id,data,ts?}]
    await ready;
    const recs = items.map(({ c, id, data, ts }) => ({ k: c + '/' + id, col: c, id, data: data == null ? null : clone(data), ts: ts || Date.now(), dirty: 1 }));
    recs.forEach(r => colMap(r.col).set(r.id, r));
    recs.forEach(r => emit(r.col, r.id));
    try { await putMany('docs', recs); }
    catch (e) { throw err('write_failed', 'Impossible d’enregistrer sur cet appareil (' + (e && e.name || 'erreur') + ').'); }
  }
  const write = (c, id, data) => writeMany([{ c, id, data }]);
  function listen(map, key, fn, snap) {
    (map[key] || (map[key] = [])).push(fn);
    ready.then(() => setTimeout(() => { if ((map[key] || []).includes(fn)) safe(fn, snap()); }, 0));
    return () => { map[key] = (map[key] || []).filter(f => f !== fn); };
  }

  const db = {
    collection(c) {
      return {
        doc(id) {
          id = id || docId();
          return {
            id,
            async set(d) { await write(c, id, d); },
            async update(d) { await ready; const r = colMap(c).get(id); if (!r || !r.data) throw err('not-found', 'Fiche introuvable'); await write(c, id, Object.assign(clone(r.data), clone(d))); },
            async delete() { await write(c, id, null); },
            async get() { await ready; return snapDoc(c, id); },
            onSnapshot(next) { return listen(docL, c + '/' + id, next, () => snapDoc(c, id)); }
          };
        },
        async get() { await ready; return snapCol(c); },
        onSnapshot(next) { return listen(colL, c, next, () => snapCol(c)); }
      };
    }
  };

  /* ---------- vidéos ---------- */
  const vkey = id => '/_blob/' + id;
  const cacheP = () => caches.open(VCN);
  const assets = {
    async upload(blob, opts) {
      const type = (opts && opts.type) || blob.type || 'video/mp4', id = hex(16);
      try { const c = await cacheP(); await c.put(vkey(id), new Response(blob, { headers: { 'Content-Type': type } })); }
      catch (e) { throw err(e && e.name === 'QuotaExceededError' ? 'quota_exceeded' : 'store_failed', e && e.name === 'QuotaExceededError' ? 'Plus assez de place sur l’iPhone pour cette vidéo.' : 'Impossible d’enregistrer la vidéo sur cet appareil.'); }
      try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { }
      return { id, url: vkey(id), sizeBytes: blob.size, contentType: type };
    },
    async delete(id) { try { const c = await cacheP(); await c.delete(vkey(id)); } catch (e) { } return { deleted: true }; },
    async list() { const c = await cacheP(); const ks = await c.keys(); return { assets: ks.map(r => new URL(r.url).pathname).filter(p => p.startsWith('/_blob/')).map(p => ({ id: p.slice(7), url: p })), usage: null }; }
  };

  /* ---------- utilisateur, téléchargements ---------- */
  const user = { async can() { return true; }, async canEdit() { return true; }, async isOwner() { return true; }, async id() { return 'local'; }, async me() { return { id: 'local', name: '' }; } };
  function mimeOf(name) { const e = (name.split('.').pop() || '').toLowerCase(); return { csv: 'text/csv', json: 'application/json', zip: 'application/zip', txt: 'text/plain' }[e] || 'application/octet-stream'; }
  async function saveFile(blob, filename) {
    const file = new File([blob], filename, { type: blob.type || mimeOf(filename) });
    if (navigator.canShare && navigator.share) {
      try { if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return { status: 'saved' }; } }
      catch (e) { if (e && e.name === 'AbortError') throw err('declined', 'Annulé'); }
    }
    const u = URL.createObjectURL(file), a = document.createElement('a');
    a.href = u; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 60000);
    return { status: 'saved' };
  }
  const downloads = {
    async save({ filename, data }) {
      const b = data instanceof Blob ? data : new Blob([data], { type: mimeOf(filename) });
      return saveFile(b, filename);
    }
  };

  window.claude = { use: async n => ({ db, assets, user, downloads })[n] || null };

  /* ---------- sauvegardes ---------- */
  const extOf = t => /quicktime/.test(t) ? 'mov' : /webm/.test(t) ? 'webm' : 'mp4';
  function videoIds() {
    const s = new Set();
    for (const r of colMap('inbox').values()) if (r.data) s.add(r.id);
    for (const r of colMap('passes').values()) if (r.data) (r.data.videos || []).forEach(v => v && v.id && s.add(v.id));
    return [...s].filter(id => /^[A-Za-z0-9_-]{8,64}$/.test(id));
  }
  // Sauvegarde en un seul fichier. Au-delà de `max` octets (limite de l'iPhone trouvée à l'usage, 2 Go au plus),
  // elle est découpée : chaque fichier contient alors toute la liste et une partie des vidéos.
  const HARDMAX = 2 * 1073741824;
  async function exportBackup(onp, max) {
    max = Math.min(HARDMAX, max > 0 ? max : HARDMAX);
    await ready;
    const cols = {};
    for (const [c, m] of Object.entries(M)) { const o = {}; for (const r of m.values()) if (r.data) o[r.id] = r.data; if (Object.keys(o).length) cols[c] = o; }
    const c = await cacheP(), vids = []; let missing = 0;
    for (const id of videoIds()) {
      const r = await c.match(vkey(id)); if (!r) { missing++; continue; }
      const b = await r.blob(), type = r.headers.get('Content-Type') || b.type || 'video/mp4';
      vids.push({ id, blob: b, type, name: `videos/${id}.${extOf(type)}` });
    }
    const groups = []; let g = null;
    for (const v of vids) { if (!g || (g.size + v.blob.size > max && g.vids.length)) { g = { vids: [], size: 0 }; groups.push(g); } g.vids.push(v); g.size += v.blob.size; }
    if (!groups.length) groups.push({ vids: [], size: 0 });
    const stamp = new Date().toISOString(), n = groups.length, total = vids.reduce((a, v) => a + v.blob.size, 0) || 1, parts = [];
    let before = 0;
    for (const [k, gr] of groups.entries()) {
      const videos = {}; gr.vids.forEach(v => { videos[v.id] = { file: v.name, type: v.type, size: v.blob.size }; });
      const json = { app: 'mes-passes-wcs', v: 1, exportedAt: stamp, part: n > 1 ? { n: k + 1, of: n } : undefined, cols, videos };
      const zip = await WCSZip.make([{ name: 'mes-passes.json', blob: new Blob([JSON.stringify(json)], { type: 'application/json' }) }, ...gr.vids.map(v => ({ name: v.name, blob: v.blob }))], f => onp && onp((before + f * gr.size) / total));
      before += gr.size; parts.push({ blob: zip, n: k + 1, of: n });
    }
    return { parts, size: parts.reduce((a, p) => a + p.blob.size, 0), passes: Object.keys(cols.passes || {}).length, videos: vids.length, missing };
  }
  async function importBackup(file, onp) {
    const entries = await WCSZip.read(file);
    const je = entries.find(e => e.name === 'mes-passes.json');
    if (!je) throw err('bad_backup', 'Ce fichier n’est pas une sauvegarde de Mes passes WCS.');
    if (entries.some(e => e.method !== 0)) throw err('compressed', 'Ce .zip a été recompressé : utilise le fichier d’origine.');
    let json; try { json = JSON.parse(await je.blob.text()); } catch (e) { throw err('bad_backup', 'Sauvegarde illisible.'); }
    if (!json || json.app !== 'mes-passes-wcs' || !json.cols) throw err('bad_backup', 'Ce fichier n’est pas une sauvegarde de Mes passes WCS.');
    await ready;
    const byName = new Map(entries.map(e => [e.name, e])), vids = Object.entries(json.videos || {});
    const total = vids.reduce((a, [, v]) => a + (v.size || 0), 0) || 1; let done = 0, nv = 0;
    const c = await cacheP();
    for (const [id, v] of vids) {
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) continue;
      const e = byName.get(v.file); if (!e) continue;
      if (!(await c.match(vkey(id)))) {
        try { await c.put(vkey(id), new Response(e.blob, { headers: { 'Content-Type': v.type || 'video/mp4' } })); }
        catch (x) { throw err(x && x.name === 'QuotaExceededError' ? 'quota_exceeded' : 'store_failed', x && x.name === 'QuotaExceededError' ? 'Plus assez de place sur l’iPhone pour importer toutes les vidéos.' : 'Impossible d’enregistrer les vidéos sur cet appareil.'); }
      }
      nv++; done += e.size; if (onp) onp(done / total);
    }
    const items = []; let np = 0, kept = 0;
    for (const [col, docs] of Object.entries(json.cols)) {
      if (!/^[a-z]{1,30}$/.test(col) || !docs || typeof docs !== 'object') continue;
      for (const [id, data] of Object.entries(docs)) {
        if (!data || typeof data !== 'object' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) continue;
        const cur = colMap(col).get(id);
        const ln = cur && cur.data && +cur.data.updatedAt || 0, bn = +data.updatedAt || 0;
        if (cur && cur.data && ln > bn) { kept++; continue; }   // la version de l'appareil est plus récente
        items.push({ c: col, id, data }); if (col === 'passes') np++;
      }
    }
    if (items.length) await writeMany(items);
    try { navigator.storage && navigator.storage.persist && await navigator.storage.persist(); } catch (e) { }
    const part = json.part && +json.part.of > 1 ? { n: +json.part.n, of: +json.part.of, stamp: String(json.exportedAt || '') } : null;
    return { passes: np, videos: nv, kept, part };
  }
  async function storageInfo() {
    const o = { usage: null, quota: null, persisted: null };
    try { const e = await navigator.storage.estimate(); o.usage = e.usage; o.quota = e.quota; } catch (e) { }
    try { o.persisted = await navigator.storage.persisted(); } catch (e) { }
    return o;
  }
  async function askPersist() { try { return await navigator.storage.persist(); } catch (e) { return false; } }
  async function counts() { await ready; let p = 0; for (const r of colMap('passes').values()) if (r.data) p++; const ids = videoIds(); let have = 0; try { const c = await cacheP(); for (const id of ids) if (await c.match(vkey(id))) have++; } catch (e) { } return { passes: p, videos: ids.length, have }; }

  window.WCSStore = { ready, exportBackup, importBackup, storageInfo, askPersist, counts, getMeta, setMeta, saveFile };
})();
