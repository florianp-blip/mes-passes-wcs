/* Mes passes WCS — alléger les vidéos de l'appli : chaque vidéo est réenregistrée plus petite, puis remplacée sur place.
   C'est définitif, donc : essai sur une vidéo d'abord, et chaque copie est comparée à la vidéo d'origine avant de la remplacer.
   L'identifiant ne change pas : A–B, repères, recadrages, sauvegardes déjà faites et synchro restent valables. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s), ST = window.WCSStore, Mo = 1048576;
  // total : débit visé son compris (méthode rapide) ; v et a servent aux estimations ; lent : débit image quand il faut rejouer la vidéo
  const Q = { c: { nom: '480p compact', long: 854, v: 400000, a: 100000, total: 500000, hevc: true, lent: 600000 }, 480: { nom: '480p', long: 854, v: 750000, a: 100000 }, 720: { nom: '720p', long: 1280, v: 1900000, a: 100000 } };
  const size = n => n >= 1073741824 ? (n / 1073741824).toFixed(1).replace('.', ',') + ' Go' : (n / Mo).toFixed(n < 10 * Mo ? 1 : 0).replace('.', ',') + ' Mo';
  const nv = n => `${n} vidéo${n > 1 ? 's' : ''}`, NOTE = 'wcs-alleger-essai';
  const ls = { get: () => { try { return localStorage.getItem(NOTE); } catch (e) { return null; } }, set: v => { try { v ? localStorage.setItem(NOTE, v) : localStorage.removeItem(NOTE); } catch (e) { } } };
  /* Journal technique (sans nom de passe), gardé même si l'appli se ferme : bouton « Copier le diagnostic ». */
  const JK = 'wcs-alleger-journal'; let jr = []; try { jr = JSON.parse(localStorage.getItem(JK)) || []; } catch (e) { }
  const log = t => { jr.push(new Date().toTimeString().slice(0, 8) + ' ' + t); jr = jr.slice(-80); try { localStorage.setItem(JK, JSON.stringify(jr)); } catch (e) { } };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  let step = () => { };
  let cfg = { q: 'c', v: 2, ok: false, vague: false }, done = {}, have = new Set(), light = new Set(), run = false, trial = null, url = '', left = new Set();
  let fresh = {}, autoOff = false;                    // fresh : vidéos importées ici, à alléger d'office

  // Une vidéo recadrée est agrandie à l'écran : on lui garde plus de détails.
  function target(i) { const q = Q[cfg.q] || Q.c, k = Math.min(1280 / q.long, Math.max(1, i.zoom || 1)); return { long: Math.round(q.long * k), max: Math.round(q.v * k * k), min: 350000, a: q.a, cap: 95e6, ...(q.total ? { total: Math.round(q.total * k * k), hevc: true, lent: Math.round(q.lent * k * k) } : {}) }; }
  function need(id, any) {                            // any : sans vérifier qu'elle est déjà recensée sur l'appareil
    const d = done[id]; if (!any && !have.has(id) || light.has(id) || left.has(id) || d && (d.size || d.skip === 'plantage' || d.skip === 'echec' || d.q === cfg.q)) return false;   // jamais deux fois la même vidéo ; « déjà légère » ne vaut que pour la qualité d'alors
    const i = ST.videoInfo(id), t = target(i);
    return !i.size || i.size > 2 * Mo && (!i.dur || i.size * 8 / i.dur > (t.max + t.a) * 1.5);
  }
  const todo = () => ST.videoIds().filter(id => need(id));
  const secs = i => i.dur || Math.max(10, i.size / Mo);   // sans durée notée : environ 60 Mo par minute
  const pace = () => cfg.pace || (WCSVid.fast() ? 3 : 0.9);   // secondes de vidéo traitées par seconde, mesuré ensuite
  function sums(l) { let was = 0, will = 0, s = 0; for (const id of l) { const i = ST.videoInfo(id), t = target(i), d = secs(i); was += i.size || 0; will += Math.min(i.size || Infinity, d * (t.max + t.a) / 8); s += d; } return { was, will, min: Math.max(1, Math.round((s / pace() + 4 * l.length) / 60)) }; }
  async function load() { have = await ST.localVideos(); light = new Set(await ST.lightIds()); }

  /* ---------- une vidéo ---------- */
  async function shrink(id) {                           // -> { blob, type, was } ou null s'il vaut mieux garder l'originale
    step('lecture'); const v = await ST.getVideo(id); if (!v) return null;
    const i = ST.videoInfo(id), t = target(i), dur = i.dur || await WCSVid.probe(v.blob);   // vérifié sur le vrai fichier : ne jamais réenregistrer une vidéo déjà légère
    if (v.blob.size <= 2 * Mo || dur > 0 && v.blob.size * 8 / dur <= (t.max + t.a) * 1.5) return { keep: true };
    log(`compression ${size(v.blob.size)} ${Math.round(dur)} s ${v.type}`); step('compression');
    const t0 = Date.now(), r = await WCSVid.light(v.blob, id, { ...t, fastOnly: quiet, note: log, wait: (c, why) => { log(`pause : ${c} ${why || ''}`); say('En pause. Touche « Reprendre » pour continuer.', true); $('#al-res2').hidden = false; }, go: () => step('compression') });
    const x = r.dur / Math.max(0.1, (Date.now() - t0) / 1000); if (r.dur > 3) { cfg.pace = cfg.pace ? cfg.pace * 0.6 + x * 0.4 : x; save(); }
    log(`obtenu ${size(r.blob.size)} ${r.type} ${Math.round(r.secs)}/${Math.round(r.dur)} s, ${r.fast ? 'rapide ' + (r.codec || '') : 'lecture'} ×${x.toFixed(1)}${r.capped ? ' incomplet' : ''}`);
    if (!r.blob.size || r.capped) throw Object.assign(new Error('copie incomplète'), { code: 'rec', why: r.blob.size ? 'incomplet' : 'vide' });
    step('vérification');
    if (r.blob.size > v.blob.size * 0.85) return { keep: true };
    const d = await WCSVid.probe(r.blob); if (d > 0 && Math.abs(d - r.dur) > Math.max(1, r.dur * 0.04)) throw Object.assign(new Error('durée différente'), { code: 'rec', why: `durée ${d.toFixed(1)} au lieu de ${r.dur.toFixed(1)} s` });   // décalerait les A–B
    const same = await WCSVid.same(v.blob, r.blob, r.dur);   // 'oui', 'non', ou '?' si l'appareil ne sait pas comparer
    log('comparaison ' + same);
    return { blob: r.blob, type: r.type, was: v.blob.size, same, fast: !!r.fast, codec: r.codec || '' };
  }
  async function keep(id, info) { done[id] = info; await ST.setMeta('allegees', done); }
  async function replace(id, r) {
    await ST.replaceVideo(id, r.blob, r.type);
    await keep(id, { size: r.blob.size, was: r.was, at: Date.now() });
    WCSVid.renew(id); if (window.WCSSync) WCSSync.changed(id);
  }

  /* ---------- écran ---------- */
  const say = (t, bad) => { const m = $('#al-msg'); m.hidden = !t; m.textContent = t || ''; m.classList.toggle('bad', !!bad); };
  function draw() {
    const l = todo(), n = l.length, s = sums(l), kept = Object.values(done).filter(x => x.size), won = kept.reduce((a, x) => a + x.was - x.size, 0);
    $('#al').hidden = !n && !run && !trial && $('#al-msg').hidden;   // rien à alléger : la section disparaît
    document.querySelectorAll('#al-q button').forEach(b => { const on = b.dataset.q === String(cfg.q); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.disabled = run || !!trial; });
    $('#al-q').hidden = !n && !trial;
    const here = ST.videoIds().filter(id => have.has(id)), all = here.reduce((a, id) => a + ST.videoInfo(id).size, 0);
    $('#al-info').textContent = (n ? `Tes ${nv(here.length)} prennent ${size(all)}. Il en reste ${n} à alléger : environ ${size(Math.max(0, all - s.was + s.will))} en tout à la fin. Compte ${s.min} min, appli ouverte.` : `Toutes tes vidéos sont légères : ${size(all)} pour ${nv(here.length)}.`) + (kept.length ? ` Déjà gagné : ${size(Math.max(0, won))} sur ${nv(kept.length)}.` : '');
    const go = $('#al-go'); go.hidden = !n || run || !!trial; go.textContent = cfg.ok ? `Alléger ${nv(n)}` : cfg.redo ? 'Essayer le réglage compact' : 'Essayer sur une vidéo';
    $('#al-trial').hidden = !trial; $('#al-log').hidden = !jr.length;
    const c = $('#g-sync'), show = n > 0 && cfg.ok && !run && !trial && (autoOff || !WCSVid.fast()); c.hidden = !show; $('#g-synct').textContent = `${nv(n)} à alléger`; $('#g-syncs').textContent = `Environ ${size(s.will)} au lieu de ${size(s.was)}, ${s.min} min.`;
  }
  const refresh = () => load().then(draw).catch(() => { });

  async function start(all, auto) {
    if (run || trial) return;
    if (window.WCSBackup && WCSBackup.busy) { say('Termine d’abord la sauvegarde en cours.', true); return; }
    if (!WCSVid.can()) { say('Cet appareil ne sait pas alléger les vidéos.', true); return; }
    if (auto) quiet = true; else { quiet = false; WCSVid.prime(); }
    run = true; say('Préparation…'); await load(); log(`--- ${all ? 'tout' : 'essai'} ${(Q[cfg.q] || Q.c).nom}, ${todo().length} à faire${cfg.vague ? ', sans comparaison' : ''}${auto ? ', automatique' : ''}`);
    const crash = ls.get(); if (crash) { ls.set(null); log('interrompu la fois précédente'); const t = cfg.tries || (cfg.tries = {}); t[crash] = (t[crash] || 0) + 1; save(); if (t[crash] >= 2 && have.has(crash) && !done[crash]) await keep(crash, { skip: 'plantage' }); }   // interrompue deux fois : on la laisse telle quelle
    let l = auto ? autoList() : todo(), k = 0, ok = 0, odd = 0, err = ''; const n = l.length;
    if (!all) l = l.sort((a, b) => ST.videoInfo(b).size - ST.videoInfo(a).size);
    draw();
    for (const id of l) {
      if (auto) while (watching() && !yielding) await wait(1500);
      if (yielding) break;
      k++; step = x => { $('#al-res2').hidden = true; say(`${all ? `Vidéo ${k} sur ${n}` : 'Essai'} : ${x}. Garde l’appli ouverte.${all ? ' Tu peux arrêter avec la croix et reprendre plus tard.' : ''}`); };
      try {
        cur = id; ls.set(id); let r;
        try { r = await shrink(id); }
        catch (e) { if (e && (e.code === 'cancel' || e.code === 'store_failed')) throw e; log(`échec ${e && (e.code || e.name)} ${e && (e.why || e.message) || ''}, nouvel essai`); step('nouvel essai'); await wait(2500); r = await shrink(id); }
        ls.set(null);
        if (!r) continue;
        if (r.keep) { await keep(id, { skip: 'deja', q: cfg.q }); continue; }
        if (!all) { trial = r.same === 'non' ? null : { id, r }; if (!trial) err = 'L’essai n’est pas fidèle à la vidéo d’origine : rien n’a été remplacé.'; break; }
        if (r.same === 'non' || r.same === '?' && (!cfg.vague || r.fast && !cfg.fastOK)) {   // sans comparaison, seulement par une méthode déjà validée à l'œil
          odd++; await failed(id); continue; }
        step('remplacement'); await replace(id, r); ok++; log('remplacée'); draw(); await wait(700);   // laisse iOS libérer la mémoire et l'encodeur
      } catch (e) {
        ls.set(null); log(`abandon ${e && (e.code || e.name)} ${e && (e.why || e.message) || ''}`); if (e && e.code === 'cancel') { err = 'stop'; break; }
        odd++; await failed(id); console.error('alléger', id, e); if (e && e.code === 'store_failed') { err = 'Plus assez de place pour écrire la vidéo allégée. L’originale est intacte.'; break; }
      }
    }
    run = false; cur = null; if (err === 'stop' && !yielding) autoOff = true; $('#al-res2').hidden = true; log(`fin : ${ok} allégées, ${odd} gardées`); await load();
    if (auto) { say(''); draw(); if (!autoOff && autoList().length) soon(1500); return; }
    if (trial) { const i = trial.r; url = URL.createObjectURL(i.blob); $('#al-v').src = url + '#t=0.1'; $('#al-res').textContent = `« ${WCSVid.name(trial.id) || 'Vidéo'} » : ${size(i.was)} → ${size(i.blob.size)}. Regarde-la et écoute-la, surtout les mains et les pieds.${i.codec === 'avc' && (Q[cfg.q] || Q.c).hevc ? ' (Ton iPhone n’a pas accepté le HEVC, elle est en H.264.)' : ''} Rien n’est encore remplacé.`; say(''); }
    else if (err === 'stop') say(all ? `Arrêté${ok ? ` après ${nv(ok)}` : ''}. Tu peux reprendre quand tu veux.` : 'Arrêté : rien n’a été remplacé.');
    else if (err) say(err, true);
    else if (all) say(`${nv(ok)} allégée${ok > 1 ? 's' : ''}.${odd ? ` ${nv(odd)} gardée${odd > 1 ? 's' : ''} telle${odd > 1 ? 's' : ''} quelle${odd > 1 ? 's' : ''}, car la copie n’était pas sûre. Nouvel essai à la prochaine ouverture.` : ''}`);
    else if (odd) say('L’essai n’a pas abouti, rien n’a été remplacé. Touche « Copier le diagnostic » et envoie-le-moi.', true);
    else say('Toutes tes vidéos sont déjà légères.');
    draw();
  }
  let quiet = false, timer = 0, cur = null, yielding = false;
  // Une sauvegarde démarre : l'allègement automatique s'interrompt et reprendra après. false si c'est l'utilisateur qui l'a lancé.
  async function pause() { if (!run) return !trial; if (!quiet) return false; yielding = true; WCSVid.stopLight(); while (run) await wait(100); yielding = false; return true; }
  // Une vidéo qui échoue lors de deux ouvertures est laissée telle quelle, et partira ainsi en ligne.
  async function failed(id) { left.add(id); const t = cfg.fails || (cfg.fails = {}); t[id] = (t[id] || 0) + 1; save(); if (t[id] >= 2) await keep(id, { skip: 'echec', q: cfg.q }); }
  /* Automatique : dès qu'une vidéo est importée, sans rejouer la vidéo ni demander quoi que ce soit. */
  const autoList = () => todo().filter(id => cfg.ok || fresh[id]);
  const watching = () => [...document.querySelectorAll('video')].some(v => !v.paused && !v.ended);   // ne pas gêner une lecture en cours
  const occupied = () => document.hidden || watching() || run || !!trial || !!(window.WCSBackup && WCSBackup.busy) || document.body.classList.contains('hasjobs') || (!$('#g-imp').hidden && $('#gi-x').hidden);
  const soon = ms => { clearTimeout(timer); timer = setTimeout(auto, ms); };
  async function auto() {
    if (autoOff || !WCSVid.fast()) return; await load(); for (const id of Object.keys(fresh)) if (!have.has(id)) delete fresh[id]; const n = autoList().length; draw(); if (!n) return;
    if (occupied()) { soon(3000); return; }
    start(true, true);
  }
  function endTrial() { const t = trial; trial = null; $('#al-v').pause(); $('#al-v').removeAttribute('src'); $('#al-v').load(); if (url) URL.revokeObjectURL(url); url = ''; return t; }
  const save = () => ST.setMeta('alleger', cfg).catch(() => { });

  $('#al-res2').addEventListener('click', () => { $('#al-res2').hidden = true; step('compression'); log('reprise'); WCSVid.resume(); });
  $('#al-log').addEventListener('click', async () => {
    const n = navigator, t = `Diagnostic allègement, ${($('#maj-v').textContent.match(/\d+/) || ['?'])[0]}\n${n.userAgent}\n${jr.join('\n')}`;
    try { await n.clipboard.writeText(t); $('#al-log').textContent = 'Diagnostic copié : colle-le dans la conversation'; } catch (e) { say(t); }
    setTimeout(() => { $('#al-log').textContent = 'Copier le diagnostic'; }, 6000);
  });
  $('#al-go').addEventListener('click', () => { autoOff = false; start(cfg.ok); }); $('#g-syncgo').addEventListener('click', () => { autoOff = false; start(true); });
  $('#al-yes').addEventListener('click', async () => {
    WCSVid.prime(); const t = endTrial(); if (!t) return; cfg.ok = true; cfg.vague = t.r.same === '?'; if (t.r.fast) cfg.fastOK = true; cfg.seen = t.r.fast || !WCSVid.fast(); save();
    try { await replace(t.id, t.r); } catch (e) { say('Impossible d’enregistrer la vidéo allégée. L’originale est intacte.', true); draw(); return; }
    await load(); if (todo().length) start(true); else { say('1 vidéo allégée.'); draw(); }
  });
  $('#al-no').addEventListener('click', () => { endTrial(); say('Rien n’a été remplacé. Choisis une meilleure qualité si tu veux refaire un essai.'); draw(); });
  $('#al-q').addEventListener('click', e => { const b = e.target.closest('[data-q]'); if (!b || run || trial) return; cfg = { q: b.dataset.q, v: 2, ok: false, vague: false, tries: cfg.tries, pace: cfg.pace, fastOK: cfg.fastOK }; save(); say(''); draw(); });
  $('#b-bk').addEventListener('click', () => { if (!run && !trial) say(''); refresh(); });
  document.querySelectorAll('.tabs a').forEach(a => a.addEventListener('click', () => setTimeout(refresh, 300)));
  window.WCSAlleger = { pause, get busy() { return run || !!trial; }, needs: id => WCSVid.can() && (need(id, true) || left.has(id) && !done[id]), setting: () => target({ zoom: 1 }) };
  ST.onUpload(id => { fresh[id] = 1; ST.setMeta('nouvelles', fresh).catch(() => { }); });
  // Quitter l'appli en cours de route n'est pas un plantage : la note est retirée tant qu'elle est en arrière-plan.
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (run) ls.set(null); return; } if (run && cur) ls.set(cur); soon(1500); });
  Promise.all([ST.ready, ST.getMeta('alleger'), ST.getMeta('allegees'), ST.getMeta('nouvelles')]).then(([, c, d, f]) => { fresh = Object.assign(f || {}, fresh); soon(4000); if (c) cfg = c.v === 2 ? Object.assign(cfg, c) : { ...cfg, tries: c.tries, pace: c.pace, redo: true }; done = d || {}; if (cfg.ok && !cfg.seen && !cfg.fastOK && WCSVid.fast()) { cfg.ok = false; cfg.redo = true; cfg.pace = 0; }   // méthode plus rapide, à valider une fois
    ST.onWrite(() => { if (!run) draw(); soon(1200); }); return refresh(); }).then(() => { if (!todo().length && !run) { jr = []; try { localStorage.removeItem(JK); } catch (e) { } } }).catch(() => { });
})();
