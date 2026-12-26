/* Mes passes WCS — stockage sur l'appareil.
   Remplace le stockage de Claude : même interface (window.claude.use('db' | 'assets' | 'user' | 'downloads')),
   mais la liste vit dans IndexedDB et les vidéos dans le cache du navigateur, sur ce téléphone.
   Chaque fiche garde une date de modification et un drapeau « à synchroniser », utilisés par sync.js. */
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
    writeL.forEach(f => safe(f));
  }

  /* ---------- synchro : ce dont sync.js a besoin ---------- */
  const uploadL = [];
  const writeL = [], recs0 = () => Object.values(M).flatMap(m => [...m.values()]);
  const okRec = r => /^[a-z]{1,30}$/.test(r.col) && /^[A-Za-z0-9_-]{1,64}$/.test(r.id);
  const dirtyDocs = () => recs0().filter(r => r.dirty && okRec(r));
  const allDocs = () => recs0().map(r => ({ col: r.col, id: r.id, data: r.data, ts: r.ts }));
  async function putRecs(recs) { if (!recs.length) return; recs.forEach(r => colMap(r.col).set(r.id, r)); try { await putMany('docs', recs); } catch (e) { throw err('write_failed', 'Impossible d’enregistrer sur cet appareil.'); } }
  // Une fiche modifiée pendant l'envoi garde son drapeau : elle repartira au tour suivant.
  const markClean = l => putRecs(l.map(x => [x, colMap(x.col).get(x.id)]).filter(([x, r]) => r && r.ts === x.ts).map(([, r]) => ({ ...r, dirty: 0 })));
  const markAllDirty = () => putRecs(recs0().map(r => ({ ...r, dirty: 1 })));
  // rows : fiches venues du serveur. join : première liaison de cet appareil, on compare alors les dates inscrites dans les fiches.
  async function applyRemote(rows, join) {
    await ready; const by = new Map();
    for (const r of rows) {
      if (!r || !okRec(r)) continue;
      const cur = colMap(r.col).get(r.id), k = r.col + '/' + r.id;
      if (cur && join) {
        const mine = cur.data ? +cur.data.updatedAt || 0 : 0, his = r.data ? +r.data.updatedAt || 0 : r.ts;
        if (cur.data && mine > his) { by.set(k, { ...cur, ts: Math.max(cur.ts, r.ts + 1), dirty: 1 }); continue; }
      } else if (cur && cur.dirty ? cur.ts > r.ts : cur && cur.ts === r.ts) continue;   // la mienne est plus récente, ou c'est l'écho de mon envoi
      by.set(k, { k, col: r.col, id: r.id, data: r.data || null, ts: r.ts, dirty: 0 });
    }
    const recs = [...by.values()]; await putRecs(recs); recs.forEach(r => emit(r.col, r.id)); return recs.length;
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
  // Présence d'une vidéo : par les clés. match() chargerait la vidéo entière en mémoire (Safari).
  const hasVid = async (c, id) => (await c.keys(vkey(id))).length > 0;
  const assets = {
    async upload(blob, opts) {
      const type = (opts && opts.type) || blob.type || 'video/mp4', id = hex(16);
      try { const c = await cacheP(); await c.put(vkey(id), new Response(blob, { headers: { 'Content-Type': type } })); }
      catch (e) { throw err(e && e.name === 'QuotaExceededError' ? 'quota_exceeded' : 'store_failed', e && e.name === 'QuotaExceededError' ? 'Plus assez de place sur l’iPhone pour cette vidéo.' : 'Impossible d’enregistrer la vidéo sur cet appareil.'); }
      try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { }
      uploadL.forEach(f => { try { f(id); } catch (e) { } });
      return { id, url: vkey(id), sizeBytes: blob.size, contentType: type };
    },
    async delete(id) { try { const c = await cacheP(); await c.delete(vkey(id)); await setLight(id, false); } catch (e) { } return { deleted: true }; },
    async list() { const c = await cacheP(); const ks = await c.keys(); return { assets: ks.map(r => new URL(r.url).pathname).filter(p => p.startsWith('/_blob/')).map(p => ({ id: p.slice(7), url: p })), usage: null }; }
  };

  /* Copies allégées reçues par la synchro : notées à part, pour ne jamais les confondre avec un original. */
  let lights = null;
  const lightMap = async () => lights || (lights = await getMeta('legeres') || {});
  async function setLight(id, on) { const l = await lightMap(); if (!!l[id] === !!on) return; if (on) { l[id] = on; if (on > 1) small[id] = on; } else delete l[id]; await setMeta('legeres', l); }
  const lightIds = async () => Object.keys(await lightMap());
  async function localVideos() { const l = await assets.list(); return new Set(l.assets.map(a => a.id)); }
  async function getVideo(id) { const r = await (await cacheP()).match(vkey(id)); if (!r) return null; const b = await r.blob(); return b.size ? { blob: b, type: r.headers.get('Content-Type') || b.type || 'video/mp4' } : null; }
  async function putLight(id, blob, type) {           // n'écrase jamais une vidéo déjà présente
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) return false;
    const c = await cacheP(); if (await hasVid(c, id)) return false;
    await setLight(id, blob.size || 1);
    try { await c.put(vkey(id), new Response(blob, { headers: { 'Content-Type': type } })); return true; }
    catch (e) { await setLight(id, false); throw err(e && e.name === 'QuotaExceededError' ? 'quota_exceeded' : 'store_failed', 'Vidéo non enregistrée'); }
  }
  /* Remplace une vidéo par sa version allégée. L'ancienne reste en mémoire jusqu'à la relecture de la nouvelle. */
  const small = {};
  getMeta('legeres').then(d => { for (const [id, n] of Object.entries(d || {})) if (n > 1) small[id] = n; }).catch(() => { });   // taille réelle des vidéos reçues
  getMeta('allegees').then(d => { for (const [id, x] of Object.entries(d || {})) if (x && x.size) small[id] = x.size; }).catch(() => { });
  async function replaceVideo(id, blob, type) {
    const old = await getVideo(id); if (!old || !blob.size) throw err('store_failed', 'Vidéo introuvable');
    const c = await cacheP(), put = (b, t) => c.put(vkey(id), new Response(b, { headers: { 'Content-Type': t } }));
    try { await put(blob, type); const n = await getVideo(id); if (!n || n.blob.size !== blob.size) throw err('store_failed', 'Relecture impossible'); small[id] = blob.size; }
    catch (e) { const n = await getVideo(id).catch(() => null); if (!n || n.blob.size !== old.blob.size) await put(old.blob, old.type); throw err('store_failed', 'Vidéo non remplacée'); }
  }
  async function dropLight(id) {
    if (!(await lightMap())[id]) return; const c = await cacheP(); await c.delete(vkey(id));
    for (const r of await c.keys()) if (new URL(r.url).pathname.startsWith('/_thumb/' + id + '@')) await c.delete(r);
    await setLight(id, false);
  }

  /* ---------- utilisateur, téléchargements ---------- */
  const user = { async can() { return true; }, async canEdit() { return true; }, async isOwner() { return true; }, async id() { return 'local'; }, async me() { return { id: 'local', name: '' }; } };
  function mimeOf(name) { const e = (name.split('.').pop() || '').toLowerCase(); return { csv: 'text/csv', json: 'application/json', zip: 'application/zip', txt: 'text/plain' }[e] || 'application/octet-stream'; }
  // Téléphone et tablette : feuille de partage (« Enregistrer dans Fichiers »). Ordinateur : téléchargement direct.
  const touch = () => navigator.maxTouchPoints > 0;
  const asFile = (blob, filename) => new File([blob], filename, { type: blob.type || mimeOf(filename) });
  async function saveFile(blob, filename) {
    const file = asFile(blob, filename);
    if (touch() && navigator.canShare && navigator.share) {
      try { if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return { status: 'saved' }; } }
      catch (e) { if (e && e.name === 'AbortError') throw err('declined', 'Annulé'); }
    }
    const u = URL.createObjectURL(file), a = document.createElement('a');
    a.href = u; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 600000);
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
  /* Sauvegarde fichier par fichier : chaque fichier contient toute la liste et quelques vidéos.
     Une seule partie est en mémoire à la fois, sinon l'iPhone ferme l'appli. */
  function knownSizes() {                            // tailles notées dans les fiches, pour ne pas charger les vidéos
    const m = new Map();
    for (const r of colMap('inbox').values()) if (r.data && r.data.size) m.set(r.id, +r.data.size);
    for (const r of colMap('passes').values()) if (r.data) (r.data.videos || []).forEach(v => { if (v && v.id && v.size) m.set(v.id, +v.size); });
    for (const id of Object.keys(small)) m.set(id, small[id]);
    return m;
  }
  function videoInfo(id) {                           // taille et durée notées dans les fiches
    const o = { size: 0, dur: 0, zoom: 1 }, take = v => { if (v) { o.size = o.size || +v.size || 0; o.dur = o.dur || +v.dur || 0; if (v.crop) o.zoom = Math.max(o.zoom, +v.crop.z || 1); } };
    const i = colMap('inbox').get(id); take(i && i.data);
    for (const r of colMap('passes').values()) if (r.data) (r.data.videos || []).forEach(v => { if (v && v.id === id) take(v); });
    if (small[id]) o.size = small[id];
    return o;
  }
  /* ---------- ménage ---------- */
  async function delMeta(keys) { if (!keys.length) return; const d = await idb(); return new Promise((res, rej) => { const t = d.transaction('meta', 'readwrite'), s = t.objectStore('meta'); keys.forEach(k => s.delete(k)); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); }
  // Restes d'anciennes versions, et vignettes de vidéos qui ne sont plus nulle part. Sans risque : tout se recrée au besoin.
  async function tidy() {
    await ready; const ks = (await all('meta')).map(r => r.k), old = ks.filter(k => ['classement', 'bkLotNon', 'copies'].includes(k) || k.startsWith('parts:'));
    if (ks.includes('avant-synchro') && ks.includes('synchro') && !dirtyDocs().length) old.push('avant-synchro');   // copie de sécurité d'avant la première synchro
    await delMeta(old);
    const used = new Set(videoIds()), c = await cacheP(); if (!used.size) return;
    for (const r of await c.keys()) { const m = new URL(r.url).pathname.match(/^\/_thumb\/([^@]+)@/); if (m && !used.has(m[1])) await c.delete(r); }
  }
  // Vidéos présentes sur l'appareil mais dans aucune passe ni dans la galerie : supprimées seulement à la demande.
  async function orphans() { await ready; const used = new Set(videoIds()); return used.size ? [...await localVideos()].filter(id => !used.has(id)) : []; }
  async function dropOrphans(list) { const now = new Set(await orphans()); let n = 0; for (const id of list) if (now.has(id)) { await assets.delete(id); n++; } return n; }
  async function weight() { const l = await localVideos(); return videoIds().filter(id => l.has(id)).reduce((n, id) => n + videoInfo(id).size, 0); }
  const GUESS = 25 * 1048576;                        // taille supposée quand elle n'est pas notée
  async function backupPlan(done) {
    await ready; const have = await localVideos(), sz = knownSizes(), lm = await lightMap(), ids = videoIds(), here = ids.filter(id => have.has(id));
    const todo = here.filter(id => !(done && done[id])); let passes = 0; for (const r of colMap('passes').values()) if (r.data) passes++;
    return { ids: todo, size: todo.reduce((n, id) => n + (sz.get(id) || GUESS), 0), passes, videos: here.length, missing: ids.length - here.length, light: here.filter(id => lm[id]).length };
  }
  async function backupPart(ids, max, onp) {
    await ready;
    const cols = {}, c = await cacheP(), sz = knownSizes(), vids = [], seen = []; let size = 0;
    for (const [k, m] of Object.entries(M)) { const o = {}; for (const r of m.values()) if (r.data) o[r.id] = r.data; if (Object.keys(o).length) cols[k] = o; }
    for (const id of ids) {
      if (vids.length && size + (sz.get(id) || GUESS) > max) break;
      const r = await c.match(vkey(id)); seen.push(id); if (!r) continue;
      const b = await r.blob(), type = r.headers.get('Content-Type') || b.type || 'video/mp4';
      vids.push({ id, blob: b, type, name: `videos/${id}.${extOf(type)}` }); size += b.size; if (onp) onp(0);   // onp peut lever une erreur pour arrêter
    }
    const videos = {}; vids.forEach(v => { videos[v.id] = { file: v.name, type: v.type, size: v.blob.size }; });
    const json = { app: 'mes-passes-wcs', v: 1, exportedAt: new Date().toISOString(), cols, videos };
    const blob = await WCSZip.make([{ name: 'mes-passes.json', blob: new Blob([JSON.stringify(json)], { type: 'application/json' }) }, ...vids.map(v => ({ name: v.name, blob: v.blob }))], onp);
    return { blob, ids: seen };
  }
  // Plusieurs fichiers d'une même sauvegarde : seule la liste la plus récente compte, les autres n'apportent que leurs vidéos.
  async function backupDate(file) { try { const e = (await WCSZip.read(file)).find(x => x.name === 'mes-passes.json'); return Date.parse(JSON.parse(await e.blob.text()).exportedAt) || 0; } catch (e) { return 0; } }
  async function importBackup(file, onp, videosOnly) {
    const entries = await WCSZip.read(file);
    const je = entries.find(e => e.name === 'mes-passes.json');
    if (!je) throw err('bad_backup', 'Ce fichier n’est pas une sauvegarde de Mes passes WCS.');
    if (entries.some(e => e.method !== 0)) throw err('compressed', 'Ce .zip a été recompressé : utilise le fichier d’origine.');
    let json; try { json = JSON.parse(await je.blob.text()); } catch (e) { throw err('bad_backup', 'Sauvegarde illisible.'); }
    if (!json || json.app !== 'mes-passes-wcs' || !json.cols) throw err('bad_backup', 'Ce fichier n’est pas une sauvegarde de Mes passes WCS.');
    await ready;
    const need = videosOnly ? new Set(videoIds()) : null, byName = new Map(entries.map(e => [e.name, e])), vids = Object.entries(json.videos || {}).filter(([id]) => !need || need.has(id));
    const total = vids.reduce((a, [, v]) => a + (v.size || 0), 0) || 1; let done = 0, nv = 0;
    const c = await cacheP();
    for (const [id, v] of vids) {
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) continue;
      const e = byName.get(v.file); if (!e) continue;
      const old = await hasVid(c, id), better = old && (await lightMap())[id] && e.size > (await (await c.match(vkey(id))).blob()).size;   // l'original remplace sa copie allégée
      if (!old || better) {
        try { await c.put(vkey(id), new Response(e.blob, { headers: { 'Content-Type': v.type || 'video/mp4' } })); if (better) await setLight(id, false); }
        catch (x) { throw err(x && x.name === 'QuotaExceededError' ? 'quota_exceeded' : 'store_failed', x && x.name === 'QuotaExceededError' ? 'Plus assez de place sur l’iPhone pour importer toutes les vidéos.' : 'Impossible d’enregistrer les vidéos sur cet appareil.'); }
      }
      nv++; done += e.size; if (onp) onp(done / total);
    }
    const items = [], linked = !!(await getMeta('synchro')); let np = 0, kept = 0;
    for (const [col, docs] of videosOnly ? [] : Object.entries(json.cols)) {
      if (!/^[a-z]{1,30}$/.test(col) || !docs || typeof docs !== 'object') continue;
      for (const [id, data] of Object.entries(docs)) {
        if (!data || typeof data !== 'object' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) continue;
        const cur = colMap(col).get(id);
        const ln = cur && cur.data && +cur.data.updatedAt || 0, bn = +data.updatedAt || 0;
        if (cur && cur.data && ln > bn) { kept++; continue; }   // la version de l'appareil est plus récente
        if (linked && cur && cur.data && ln === bn) { if (col === 'passes') np++; continue; }   // même version : rien à renvoyer aux autres appareils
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
  async function counts() { await ready; let p = 0; for (const r of colMap('passes').values()) if (r.data) p++; const ids = videoIds(); let have = 0; try { const l = await localVideos(); have = ids.filter(id => l.has(id)).length; } catch (e) { } return { passes: p, videos: ids.length, have }; }

  window.WCSStore = { ready, backupPlan, backupPart, backupDate, videoInfo, importBackup, storageInfo, askPersist, counts, getMeta, setMeta, saveFile, touch,
    videoIds, dirtyDocs, allDocs, markClean, markAllDirty, applyRemote, onWrite: f => writeL.push(f), onUpload: f => uploadL.push(f), localVideos, getVideo, putLight, lightIds, dropLight, replaceVideo, tidy, orphans, dropOrphans, weight };
})();
