/* Mes passes WCS — alléger les vidéos de l'appli : chaque vidéo est réenregistrée plus petite, puis remplacée sur place.
   C'est définitif, donc : essai sur une vidéo d'abord, et chaque copie est comparée à la vidéo d'origine avant de la remplacer.
   L'identifiant ne change pas : A–B, repères, recadrages, sauvegardes déjà faites et synchro restent valables. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s), ST = window.WCSStore, Mo = 1048576;
  const Q = { 480: { long: 854, v: 750000, a: 64000 }, 540: { long: 960, v: 1100000, a: 64000 }, 720: { long: 1280, v: 1900000, a: 96000 } };
  const size = n => n >= 1073741824 ? (n / 1073741824).toFixed(1).replace('.', ',') + ' Go' : (n / Mo).toFixed(n < 10 * Mo ? 1 : 0).replace('.', ',') + ' Mo';
  const nv = n => `${n} vidéo${n > 1 ? 's' : ''}`, NOTE = 'wcs-alleger-essai';
  const ls = { get: () => { try { return localStorage.getItem(NOTE); } catch (e) { return null; } }, set: v => { try { v ? localStorage.setItem(NOTE, v) : localStorage.removeItem(NOTE); } catch (e) { } } };
  let cfg = { q: 480, ok: false, vague: false }, done = {}, have = new Set(), light = new Set(), run = false, trial = null, url = '', left = new Set();

  // Une vidéo recadrée est agrandie à l'écran : on lui garde plus de détails.
  function target(i) { const q = Q[cfg.q] || Q[480], k = Math.min(1280 / q.long, Math.max(1, i.zoom || 1)); return { long: Math.round(q.long * k), max: Math.round(q.v * k * k), min: 350000, a: q.a, cap: 95e6 }; }
  function need(id) {
    if (!have.has(id) || light.has(id) || done[id] || left.has(id)) return false;
    const i = ST.videoInfo(id), t = target(i);
    return !i.size || i.size > 2 * Mo && (!i.dur || i.size * 8 / i.dur > (t.max + t.a) * 1.5);
  }
  const todo = () => ST.videoIds().filter(need);
  const secs = i => i.dur || Math.max(10, i.size / Mo);   // sans durée notée : environ 60 Mo par minute
  function sums(l) { let was = 0, will = 0, s = 0; for (const id of l) { const i = ST.videoInfo(id), t = target(i), d = secs(i); was += i.size || 0; will += Math.min(i.size || Infinity, d * (t.max + t.a) / 8); s += d; } return { was, will, min: Math.max(1, Math.round(s * 1.15 / 60)) }; }
  async function load() { have = await ST.localVideos(); light = new Set(await ST.lightIds()); }

  /* ---------- une vidéo ---------- */
  async function shrink(id) {                           // -> { blob, type, was } ou null s'il vaut mieux garder l'originale
    const v = await ST.getVideo(id); if (!v) return null;
    const i = ST.videoInfo(id), t = target(i), dur = i.dur || await WCSVid.probe(v.blob);   // vérifié sur le vrai fichier : ne jamais réenregistrer une vidéo déjà légère
    if (v.blob.size <= 2 * Mo || dur > 0 && v.blob.size * 8 / dur <= (t.max + t.a) * 1.5) return { keep: true };
    const r = await WCSVid.light(v.blob, id, t);
    if (r.capped || !r.blob.size || r.blob.size > v.blob.size * 0.85) return { keep: true };
    const d = await WCSVid.probe(r.blob); if (d > 0 && Math.abs(d - r.dur) > Math.max(1, r.dur * 0.04)) return { bad: true };
    const same = await WCSVid.same(v.blob, r.blob, r.dur);   // 'oui', 'non', ou '?' si l'appareil ne sait pas comparer
    return { blob: r.blob, type: r.type, was: v.blob.size, same };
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
    $('#al').hidden = !n && !kept.length && !run && !trial;
    document.querySelectorAll('#al-q button').forEach(b => { const on = +b.dataset.q === cfg.q; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.disabled = run || !!trial; });
    $('#al-q').hidden = !n && !trial;
    $('#al-info').textContent = (n ? `${nv(n)} à alléger : ${s.was ? size(s.was) : 'taille inconnue'} aujourd’hui, environ ${size(s.will)} après. Compte ${s.min} min, appli ouverte.` : 'Toutes tes vidéos sont légères.') + (kept.length ? ` Déjà gagné : ${size(Math.max(0, won))} sur ${nv(kept.length)}.` : '');
    const go = $('#al-go'); go.hidden = !n || run || !!trial; go.textContent = cfg.ok ? `Alléger ${nv(n)}` : 'Essayer sur une vidéo';
    $('#al-trial').hidden = !trial;
    const c = $('#g-sync'), show = n > 0 && cfg.ok && !run && !trial; c.hidden = !show; $('#g-synct').textContent = `${nv(n)} à alléger`; $('#g-syncs').textContent = `Environ ${size(s.will)} au lieu de ${size(s.was)}, ${s.min} min.`;
  }
  const refresh = () => load().then(draw).catch(() => { });

  async function start(all) {
    if (run || trial) return;
    if (window.WCSBackup && WCSBackup.busy) { say('Termine d’abord la sauvegarde en cours.', true); return; }
    if (!WCSVid.can()) { say('Cet appareil ne sait pas alléger les vidéos.', true); return; }
    WCSVid.prime(); run = true; say('Préparation…'); await load();
    const crash = ls.get(); if (crash) { ls.set(null); const t = cfg.tries || (cfg.tries = {}); t[crash] = (t[crash] || 0) + 1; save(); if (t[crash] >= 2 && have.has(crash) && !done[crash]) await keep(crash, { skip: 'plantage' }); }   // interrompue deux fois : on la laisse telle quelle
    let l = todo(), k = 0, ok = 0, odd = 0, err = ''; const n = l.length;
    if (!all) l = l.sort((a, b) => ST.videoInfo(b).size - ST.videoInfo(a).size);
    draw();
    for (const id of l) {
      if (all) say(`Vidéo ${++k} sur ${n}. Garde l’appli ouverte. Tu peux arrêter avec la croix et reprendre plus tard.`); else say('Essai en cours. Garde l’appli ouverte.');
      try {
        ls.set(id); const r = await shrink(id); ls.set(null);
        if (!r) continue;
        if (r.keep) { await keep(id, { skip: 'deja' }); continue; }
        if (!all) { trial = r.bad || r.same === 'non' ? null : { id, r }; if (!trial) err = 'L’essai n’est pas fidèle à la vidéo d’origine : rien n’a été remplacé.'; break; }
        if (r.bad || r.same === 'non' || r.same === '?' && !cfg.vague) { odd++; left.add(id); continue; }
        await replace(id, r); ok++; draw();
      } catch (e) {
        ls.set(null); if (e && e.code === 'cancel') { err = 'stop'; break; }
        odd++; left.add(id); console.error('alléger', id, e); if (e && e.code === 'store_failed') { err = 'Plus assez de place pour écrire la vidéo allégée. L’originale est intacte.'; break; }
      }
    }
    run = false; await load();
    if (trial) { const i = trial.r; url = URL.createObjectURL(i.blob); $('#al-v').src = url + '#t=0.1'; $('#al-res').textContent = `« ${WCSVid.name(trial.id) || 'Vidéo'} » : ${size(i.was)} → ${size(i.blob.size)}. Regarde-la, surtout les mains et les pieds. Rien n’est encore remplacé.`; say(''); }
    else if (err === 'stop') say(all ? `Arrêté${ok ? ` après ${nv(ok)}` : ''}. Tu peux reprendre quand tu veux.` : 'Arrêté : rien n’a été remplacé.');
    else if (err) say(err, true);
    else if (all) say(`${nv(ok)} allégée${ok > 1 ? 's' : ''}.${odd ? ` ${nv(odd)} gardée${odd > 1 ? 's' : ''} telle${odd > 1 ? 's' : ''} quelle${odd > 1 ? 's' : ''}, car la copie n’était pas sûre. Nouvel essai à la prochaine ouverture.` : ''}`);
    else say('Toutes tes vidéos sont déjà légères.');
    draw();
  }
  function endTrial() { const t = trial; trial = null; $('#al-v').pause(); $('#al-v').removeAttribute('src'); $('#al-v').load(); if (url) URL.revokeObjectURL(url); url = ''; return t; }
  const save = () => ST.setMeta('alleger', cfg).catch(() => { });

  $('#al-go').addEventListener('click', () => start(cfg.ok)); $('#g-syncgo').addEventListener('click', () => start(true));
  $('#al-yes').addEventListener('click', async () => {
    WCSVid.prime(); const t = endTrial(); if (!t) return; cfg.ok = true; cfg.vague = t.r.same === '?'; save();
    try { await replace(t.id, t.r); } catch (e) { say('Impossible d’enregistrer la vidéo allégée. L’originale est intacte.', true); draw(); return; }
    await load(); if (todo().length) start(true); else { say('1 vidéo allégée.'); draw(); }
  });
  $('#al-no').addEventListener('click', () => { endTrial(); say('Rien n’a été remplacé. Choisis une meilleure qualité si tu veux refaire un essai.'); draw(); });
  $('#al-q').addEventListener('click', e => { const b = e.target.closest('[data-q]'); if (!b || run || trial) return; cfg = { q: +b.dataset.q, ok: false, vague: false, tries: cfg.tries }; save(); say(''); draw(); });
  $('#b-bk').addEventListener('click', refresh);
  document.querySelectorAll('.tabs a').forEach(a => a.addEventListener('click', () => setTimeout(refresh, 300)));
  window.WCSAlleger = { get busy() { return run || !!trial; } };
  Promise.all([ST.ready, ST.getMeta('alleger'), ST.getMeta('allegees')]).then(([, c, d]) => { if (c) cfg = Object.assign(cfg, c); done = d || {}; ST.onWrite(() => { if (!run) draw(); }); return refresh(); }).catch(() => { });
})();
