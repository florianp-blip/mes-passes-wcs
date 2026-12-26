/* Mes passes WCS — synchronisation entre appareils (Supabase).
   Fiches : chaque appareil garde tout sur place et échange ses modifications ; la plus récente gagne.
   Vidéos : les vidéos légères sont mises en ligne telles quelles ; les autres attendent d'être allégées (alleger.js).
   La clé ci-dessous est publique par nature : l'accès est protégé par le compte et les règles de la base. */
(function () {
  'use strict';
  const API = 'https://knnfxffuxjeshymwzqxz.supabase.co', KEY = 'sb_publishable_E-WRkmbq3BnREzjUwvVn_w_8NUxvmxx';
  const FILE_MAX = 48e6, TOTAL_MAX = 950e6;             // offre gratuite : 50 Mo par fichier, 1 Go en tout
  const $ = s => document.querySelector(s), ST = window.WCSStore;
  const wait = ms => new Promise(r => setTimeout(r, ms)), pl = (n, s, p) => n + ' ' + (n > 1 ? (p || s + 's') : s);
  const mo = b => b >= 1e9 ? (b / 1e9).toFixed(2).replace('.', ',') + ' Go' : Math.round(b / 1e6) + ' Mo';
  const oops = (code, message) => Object.assign(new Error(message || code), { code });

  let acc = null, st = null;                            // compte {at,rt,exp,uid,email} ; état {uid,cursor}
  let last = 0, errMsg = '', running = null, again = false;
  let remote = null, remoteAt = 0, plan = {}, vbusy = false, vAgain = false, vMsg = '', have = new Set(), full = false;
  let send = false, ask = 0;                          // send : l'utilisateur a demandé d'envoyer les vidéos de cet appareil
  const wanted = [], skip = new Set();

  /* ---------- compte ---------- */
  async function authCall(path, body) {
    let r; try { r = await fetch(API + '/auth/v1/' + path, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
    catch (e) { throw oops('net'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw oops(r.status === 540 ? 'paused' : r.status >= 500 ? 'server' : (j.error_code || j.code || j.error || 'auth'), j.msg || j.error_description);
    return { at: j.access_token, rt: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, uid: j.user && j.user.id, email: j.user && j.user.email };
  }
  const lock = fn => navigator.locks && navigator.locks.request ? navigator.locks.request('wcs-compte', fn) : fn();
  let refreshing = null;
  function refresh(stale) {
    return refreshing || (refreshing = lock(async () => {
      const saved = await ST.getMeta('compte');         // un autre onglet a pu renouveler l'accès entre-temps
      if (!saved) { acc = null; throw oops('signed_out'); }
      if (saved.at !== stale && saved.exp - 60000 > Date.now()) { acc = saved; return acc.at; }
      try { const n = await authCall('token?grant_type=refresh_token', { refresh_token: saved.rt }); acc = { ...saved, ...n, uid: n.uid || saved.uid, email: n.email || saved.email }; }
      catch (e) { if (['net', 'server', 'paused'].includes(e.code)) throw e; await ST.setMeta('compte', { ...saved, dead: true }); acc = { ...saved, dead: true }; throw oops('expired'); }
      await ST.setMeta('compte', acc); return acc.at;
    }).finally(() => { refreshing = null; }));
  }
  async function api(path, o) {
    o = o || {}; if (!acc || acc.dead) throw oops(acc ? 'expired' : 'signed_out');
    for (let k = 0; ; k++) {
      const at = acc.exp - 60000 > Date.now() && !(k && o._old === acc.at) ? acc.at : await refresh(acc.at);
      let r; try { r = await fetch(API + path, { method: o.method || 'GET', cache: 'no-store', headers: { apikey: KEY, Authorization: 'Bearer ' + at, ...(o.headers || {}) }, body: o.body }); }
      catch (e) { throw oops('net'); }
      if (r.ok) return r;
      const t = await r.text().catch(() => ''); let j = {}; try { j = JSON.parse(t); } catch (e) { }
      if (!k && (r.status === 401 || /jwt|"?exp"? claim/i.test(t))) { o._old = at; continue; }
      throw Object.assign(oops(r.status === 540 ? 'paused' : r.status >= 500 ? 'server' : 'http', j.message || t.slice(0, 200)), { status: r.status, body: j });
    }
  }
  const post = (path, body) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const said = e => ({
    net: 'Pas de connexion : la synchro reprendra toute seule.', server: 'Supabase ne répond pas pour le moment. Nouvel essai bientôt.',
    paused: 'Ton projet Supabase est en pause. Réactive-le sur supabase.com, rien n’est perdu.', expired: 'Ta connexion a expiré : reconnecte-toi.',
    invalid_credentials: 'Adresse ou mot de passe incorrect.', invalid_grant: 'Adresse ou mot de passe incorrect.', email_not_confirmed: 'Ce compte n’est pas encore confirmé dans Supabase.',
    over_request_rate_limit: 'Trop d’essais : attends quelques minutes.', write_failed: 'Impossible d’enregistrer sur cet appareil.'
  })[e && e.code] || 'La synchro a échoué. Nouvel essai bientôt.' + (e && e.status ? ` (code ${e.status})` : '');

  /* ---------- fiches ---------- */
  const saveSt = () => ST.setMeta('synchro', st);
  async function pull(join) {
    const rows = []; let c = st.cursor || 0;
    for (; ;) {
      const page = await (await api(`/rest/v1/fiches?select=col,id,data,ts,seq&seq=gt.${c}&order=seq.asc&limit=500`)).json();
      rows.push(...page); if (page.length) c = page[page.length - 1].seq; if (page.length < 500) break;
    }
    if (rows.length) await ST.applyRemote(rows, join);  // d'un bloc : l'écran ne voit jamais un état intermédiaire
    st.cursor = c;
  }
  async function push() {
    for (; ;) {
      const l = ST.dirtyDocs().slice(0, 200); if (!l.length) return;
      await post('/rest/v1/rpc/fiches_envoyer', { items: l.map(r => ({ col: r.col, id: r.id, data: r.data, ts: r.ts })) });
      await ST.markClean(l);
    }
  }
  async function cycle() {
    await ST.ready;
    if (!st || st.uid !== acc.uid) {                    // premier contact avec ce compte
      if (st) await ST.markAllDirty();
      await ST.setMeta('avant-synchro', { at: Date.now(), docs: ST.allDocs() });   // copie de sécurité des fiches
      st = { uid: acc.uid, cursor: 0 }; await pull(true); await saveSt();
    }
    await push(); const c = st.cursor; await pull(false); if (st.cursor !== c) await saveSt();
    last = Date.now(); errMsg = '';
  }
  function sync() {
    if (!acc || acc.dead) return Promise.resolve();
    if (running) { again = true; return running; }
    draw();
    running = cycle().then(() => { videos(); }, e => { errMsg = said(e); if (!['net', 'server', 'paused', 'expired'].includes(e && e.code)) console.error('synchro', e); })
      .finally(() => { running = null; draw(); if (again) { again = false; sync(); } });
    return running;
  }
  let deb = 0; const soon = ms => { clearTimeout(deb); deb = setTimeout(sync, ms); };

  /* ---------- vidéos ---------- */
  const refs = () => ST.videoIds(), vpath = id => `/storage/v1/object/videos/${acc.uid}/${id}`;
  const total = () => { let n = 0; if (remote) for (const v of remote.values()) n += v.taille || 0; return n; };
  async function list() {
    const l = await (await post('/rest/v1/rpc/videos_liste', {})).json();
    remote = new Map(l.map(v => [v.id, v])); remoteAt = Date.now();
  }
  async function clean() {                              // seulement des copies : jamais un original
    if (ST.dirtyDocs().length) return;
    const used = new Set(refs()), now = Date.now(), seen = await ST.getMeta('orphelines') || {}, next = {}, mine = await ST.lightIds();
    for (const id of new Set([...remote.keys(), ...mine])) if (!used.has(id)) next[id] = seen[id] || now;
    if (JSON.stringify(seen) !== JSON.stringify(next)) await ST.setMeta('orphelines', next);
    const due = id => next[id] && now - next[id] > 864e5, gone = [...remote.keys()].filter(due);
    if (gone.length) { await api('/storage/v1/object/videos', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: gone.slice(0, 500).map(id => `${acc.uid}/${id}`) }) }); gone.forEach(id => remote.delete(id)); full = false; }
    for (const id of mine) if (due(id)) await ST.dropLight(id);
  }
  async function down(id) {
    const r = await api(`/storage/v1/object/authenticated/videos/${acc.uid}/${id}`), b = await r.blob(), v = remote.get(id);
    if (!b.size || (v && v.taille && b.size !== v.taille)) throw oops('net');
    if (await ST.putLight(id, b, r.headers.get('Content-Type') || b.type || 'video/mp4')) { have.add(id); window.WCSVid && WCSVid.got(id); }
  }
  async function up(id, blob, type) {
    if (blob.size > FILE_MAX) { plan[id] = { p: 'gros' }; savePlan(); return false; }
    if (total() + blob.size > TOTAL_MAX) { full = true; return false; }
    for (let k = 0; ; k++) {
      try { await api(vpath(id), { method: 'POST', headers: { 'Content-Type': type || 'video/mp4', 'x-upsert': 'false', 'Cache-Control': 'max-age=31536000' }, body: blob }); break; }
      catch (e) {
        if (e.status === 409 || e.body && (String(e.body.statusCode) === '409' || /duplicate|already exists/i.test(e.body.error + ' ' + e.body.message))) break;   // déjà en ligne
        if (k >= 2 || !['net', 'server'].includes(e.code)) throw e; await wait(2000 * (k + 1));
      }
    }
    remote.set(id, { id, taille: blob.size, le: Date.now() }); return true;
  }
  const savePlan = () => ST.setMeta('tropGros', plan).catch(() => { });
  // 'lourde' : attend d'être allégée ; 'gros' : dépasse la limite par fichier ; sinon elle peut partir.
  function state(id) {
    if (window.WCSAlleger && WCSAlleger.needs(id)) return 'lourde';
    return plan[id] || ST.videoInfo(id).size > FILE_MAX ? 'gros' : 'prete';
  }
  const waiting = k => refs().filter(id => have.has(id) && !(remote && remote.has(id)) && state(id) === k);
  const saving = () => !!(window.WCSBackup && WCSBackup.busy || window.WCSAlleger && WCSAlleger.busy);   // une sauvegarde ou un allègement occupe déjà la mémoire
  async function videos() {
    if (!acc || acc.dead || document.hidden || saving()) return;
    if (vbusy) { vAgain = true; return; }
    vbusy = true;
    try {
      have = await ST.localVideos();
      if (!remote || Date.now() - remoteAt > 60000 || refs().some(id => !have.has(id) && !remote.has(id))) await list();
      await clean();
      const miss = refs().filter(id => !have.has(id) && remote.has(id)); let k = 0; const n = miss.length;
      while (miss.length && !document.hidden && !saving()) {
        const w = wanted.findIndex(id => miss.includes(id)), id = w >= 0 ? wanted.splice(w, 1)[0] : miss[0]; miss.splice(miss.indexOf(id), 1);
        vMsg = `Téléchargement des vidéos : ${++k} sur ${n}`; draw(); await down(id);
      }
      vMsg = '';
      for (const id of refs()) {
        if (!send || document.hidden || full || saving()) break;
        if (remote.has(id) || !have.has(id) || skip.has(id)) continue;
        if (state(id) !== 'prete') continue;
        const v = await ST.getVideo(id); if (!v) continue;
        vMsg = `Envoi des vidéos : encore ${waiting('prete').length}…`; draw(); await up(id, v.blob, v.type);
      }
      vMsg = '';
    } catch (e) { vMsg = e && e.code === 'quota_exceeded' ? 'Plus assez de place sur cet appareil pour toutes les vidéos.' : e && e.code === 'net' ? '' : said(e); if (e && !['net', 'server', 'paused', 'expired'].includes(e.code)) console.error('vidéos', e); }
    finally { vbusy = false; draw(); if (vAgain) { vAgain = false; videos(); } }
  }
  // Vidéos en ligne qu'on peut retirer sans rien perdre : seulement celles que cet appareil possède.
  const removable = () => remote ? [...remote.keys()].filter(id => have.has(id)) : [];
  async function clear() {
    const b = $('#sy-del'); b.disabled = true;
    try {
      have = await ST.localVideos(); const l = removable();
      for (let k = 0; k < l.length; k += 50) {
        const p = l.slice(k, k + 50); vMsg = `Suppression en ligne : ${k} sur ${l.length}…`; draw();
        await api('/storage/v1/object/videos', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: p.map(id => `${acc.uid}/${id}`) }) });
      }
      await list(); full = false; const left = removable().length;
      vMsg = left ? `${pl(left, 'vidéo n’a', 'vidéos n’ont')} pas pu être supprimée${left > 1 ? 's' : ''} : réessaie.` : 'Les vidéos en ligne sont supprimées.';
    } catch (e) { vMsg = said(e); }
    b.disabled = false; ask = 0; draw();
  }

  /* ---------- écran ---------- */
  const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  const set = (s, t) => { const e = $(s); if (e && e.textContent !== t) e.textContent = t; }, show = (s, on) => { const e = $(s); if (e && e.hidden === !!on) e.hidden = !on; };
  function draw() {
    const on = !!acc && !acc.dead; show('#sy-off', !on); show('#sy-on', on);
    if (!on) { if (acc && acc.dead) { say(said({ code: 'expired' }), true); if (!$('#sy-mail').value) $('#sy-mail').value = acc.email || ''; } return; }
    const nd = ST.dirtyDocs().length, r = refs(), nr = remote ? r.filter(id => remote.has(id)).length : 0, nh = r.filter(id => have.has(id)).length, p = waiting('lourde'), big = waiting('gros').length, del = removable();
    set('#sy-acc', acc.email || 'connecté');
    set('#sy-doc', running ? 'Synchronisation…' : errMsg ? errMsg : nd ? pl(nd, 'modification') + ' à envoyer' : last ? `À jour, ${ago(last)}` : 'En attente');
    set('#sy-net', remote ? (send || nr ? `${nr} sur ${r.length} (${mo(total())} sur 1 Go)` : 'Aucune') : '…'); set('#sy-loc', `${nh} sur ${r.length}`);
    const m = [vMsg, send && p.length ? `${pl(p.length, 'vidéo est à alléger', 'vidéos sont à alléger')} avant l’envoi : ça se passe plus bas, le reste suivra tout seul.` : '', full ? 'L’espace gratuit d’1 Go est plein : les vidéos restantes ne seront pas copiées.' : '', big ? `${pl(big, 'vidéo est trop longue', 'vidéos sont trop longues')} pour être copiée${big > 1 ? 's' : ''} en ligne.` : '', ''].filter(Boolean).join(' ');
    set('#sy-vid', m); show('#sy-vid', !!m);
    show('#sy-del', !send && del.length > 0); set('#sy-del', ask ? `Confirmer : supprimer ${pl(del.length, 'vidéo')} en ligne` : `Supprimer ${pl(del.length, 'vidéo')} en ligne (${mo(del.reduce((n, id) => n + (remote.get(id).taille || 0), 0))})`);
    show('#sy-delh', !send && del.length > 0); set('#sy-delh', ask ? 'Touche encore une fois pour confirmer. Elles restent sur cet appareil.' : 'Elles restent toutes sur cet appareil. Tu pourras les renvoyer plus tard.');
  }
  function say(t, bad) { const m = $('#sy-msg'); m.hidden = !t; m.textContent = t || ''; m.classList.toggle('bad', !!bad); }
  $('#sy-form').addEventListener('submit', async e => {
    e.preventDefault(); const mail = $('#sy-mail').value.trim(), pw = $('#sy-pw').value, b = $('#sy-go');
    if (!mail || !pw) { say('Entre ton adresse et ton mot de passe.', true); return; }
    b.disabled = true; say('Connexion…');
    try { acc = await authCall('token?grant_type=password', { email: mail, password: pw }); await ST.setMeta('compte', acc); $('#sy-pw').value = ''; say(''); errMsg = ''; remote = null; skip.clear(); ST.askPersist(); sync(); }
    catch (x) { say(said(x), true); }
    b.disabled = false; draw();
  });
  $('#sy-send').addEventListener('change', async e => { send = e.target.checked; ask = 0; vMsg = ''; await ST.setMeta('envoiVideos', send); draw(); if (send) videos(); });
  $('#sy-del').addEventListener('click', () => { if (!ask) { ask = 1; draw(); setTimeout(() => { if (ask === 1) { ask = 0; draw(); } }, 8000); return; } ask = 2; clear(); });
  $('#sy-now').addEventListener('click', () => { skip.clear(); remoteAt = 0; sync(); });
  $('#sy-out').addEventListener('click', async () => {
    const a = acc; acc = null; await ST.setMeta('compte', null); draw(); say('Déconnecté. Tes passes restent sur cet appareil.');
    if (a) fetch(API + '/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + a.at } }).catch(() => { });
  });

  // Une vidéo vient d'être allégée : on remplace sa version en ligne.
  async function changed(id) {
    delete plan[id]; savePlan(); if (!acc || acc.dead) return;
    try { if (remote && remote.has(id)) { await api('/storage/v1/object/videos', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: [`${acc.uid}/${id}`] }) }); remote.delete(id); full = false; } } catch (e) { }
    soon(1500);
  }
  window.WCSSync = { changed, get on() { return !!acc && !acc.dead; }, sync, want(id) { if (!acc || acc.dead || have.has(id)) return; if (!wanted.includes(id)) wanted.unshift(id); videos(); } };
  ST.onWrite(() => { if (acc) { draw(); soon(1200); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(300); });
  addEventListener('online', () => soon(300));
  setInterval(() => { if (!document.hidden && acc && !acc.dead) sync(); }, 45000);
  Promise.all([ST.ready, ST.getMeta('compte'), ST.getMeta('synchro'), ST.getMeta('tropGros'), ST.getMeta('envoiVideos')]).then(([, a, s, c, e]) => { send = !!e; $('#sy-send').checked = send; acc = a || null; st = s || null; plan = c || {}; draw(); if (acc) sync(); }).catch(() => { });
})();
