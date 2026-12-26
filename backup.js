/* Mes passes WCS — écran « Sauvegarde et stockage » : état de l'appareil, sauvegarde .zip, restauration. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const size = n => n == null ? '—' : n >= 1073741824 ? (n / 1073741824).toFixed(1).replace('.', ',') + ' Go' : Math.max(1, Math.round(n / 1048576)) + ' Mo';
  const when = t => new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const msg = (el, t, bad) => { el.hidden = !t; el.textContent = t || ''; el.classList.toggle('bad', !!bad); };
  const bar = (el, f) => { el.hidden = f == null; if (f != null) el.firstElementChild.style.width = Math.round(f * 100) + '%'; };
  const dayStamp = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  let cur = null, busy = false;           // cur : le fichier prêt à enregistrer (téléphone)

  /* Pour partager un fichier, iOS le charge en entier en mémoire, et ferme l'appli s'il est trop gros.
     On note donc l'essai (localStorage, car synchrone : le toucher reste valable pour le partage).
     Si la note est encore là au démarrage suivant, on demande où en est le fichier et on réduit la taille des suivants. */
  const Mo = 1048576, PART = 120 * Mo, PART_MIN = 40 * Mo, PART_PC = 500 * Mo, TRY = 'wcs-bk-essai';
  const tryGet = () => { try { const t = JSON.parse(localStorage.getItem(TRY)); return t && t.phase ? t : null; } catch (e) { return null; } };   // sans phase : note d'une ancienne version, ignorée
  const trySet = v => { try { v ? localStorage.setItem(TRY, JSON.stringify(v)) : localStorage.removeItem(TRY); } catch (e) { } };
  const partMax = async () => Math.max(PART_MIN, Math.min(PART, await WCSStore.getMeta('bkMax') || PART));
  const smaller = async from => WCSStore.setMeta('bkMax', Math.max(PART_MIN, Math.min(await partMax(), Math.ceil((from || PART) * 0.55))));
  const saved = async () => (await WCSStore.getMeta('bkFait')) || { ids: {}, num: 0, from: 0 };   // vidéos déjà dans un fichier, numéro du dernier, et du dernier avant « tout resauvegarder »
  async function mark(ids, num) { const f = await saved(); ids.forEach(id => { f.ids[id] = 1; }); f.num = Math.max(f.num, num); await WCSStore.setMeta('bkFait', f); }
  const nv = (n, w) => `${n} vidéo${n > 1 ? 's' : ''}${w || ''}`;

  async function due() {
    const [c, last] = await Promise.all([WCSStore.counts(), WCSStore.getMeta('lastBackup')]).catch(() => [{ passes: 0 }, 0]);
    $('#b-bk').classList.toggle('due', c.passes > 0 && (!last || Date.now() - last > 30 * 864e5));
  }
  /* Vidéos oubliées : sur l'appareil, mais dans aucune passe ni dans la galerie. */
  let unused = [], sure = false;
  function drawUnused() {
    const n = unused.length, b = $('#bk-orph'); b.hidden = !n; $('#bk-orpht').hidden = !n;
    b.textContent = sure ? `Confirmer : supprimer ${nv(n)}` : `Supprimer ${nv(n)} inutilisée${n > 1 ? 's' : ''}`;
    $('#bk-orpht').textContent = sure ? 'C’est définitif. Touche encore une fois pour confirmer.' : `${nv(n)} ${n > 1 ? 'occupent' : 'occupe'} de la place sans être dans une passe ni dans l’onglet Vidéos.`;
  }
  async function dropUnused() {
    if (document.body.classList.contains('hasjobs')) return;
    if (!sure) { sure = true; drawUnused(); setTimeout(() => { sure = false; drawUnused(); }, 8000); return; }
    sure = false; const b = $('#bk-orph'); b.disabled = true; await WCSStore.dropOrphans(unused); b.disabled = false; await refresh();
  }
  async function refresh() {
    $('#bk-install').hidden = standalone();
    if (!navigator.maxTouchPoints) { $('#bk-install b').textContent = 'Installe l’appli sur ton Mac'; $('#bk-install span').textContent = 'Dans Safari : menu Fichier, puis « Ajouter au Dock ». Dans Chrome : l’icône d’installation, à droite de la barre d’adresse. Ouvre ensuite l’appli depuis son icône et connecte-toi là : dans un simple onglet, le navigateur peut effacer la copie locale.'; }
    const t = tryGet(); $('#bk-retry').hidden = !t || busy || !!cur;
    if (t) {
      const share = t.phase !== 'prep';
      $('#bk-retry b').textContent = share ? 'As-tu bien le fichier ?' : 'La sauvegarde s’est interrompue';
      $('#bk-retryt').textContent = share ? `L’enregistrement de « ${t.name} » (${size(t.size)}) n’a pas été confirmé. Regarde s’il est dans Fichiers.` : 'L’iPhone a sans doute manqué de mémoire pendant la préparation. Tes passes et tes vidéos ne sont pas touchées.';
      $('#bk-ok').hidden = !share; $('#bk-resplit').textContent = share ? 'Non : continuer en fichiers plus petits' : 'Continuer en fichiers plus petits'; $('#bk-ok').textContent = 'Oui, je l’ai';
    }
    const [c, s, last, w, orph] = await Promise.all([WCSStore.counts(), WCSStore.storageInfo(), WCSStore.getMeta('lastBackup'), WCSStore.weight(), WCSStore.orphans()]);
    const row = (k, v) => `<div class="row"><dt>${k}</dt><dd>${v}</dd></div>`;
    $('#bk-info').innerHTML =
      row('Passes', String(c.passes)) +
      row('Vidéos', c.have === c.videos ? String(c.videos) : `${c.have} sur ${c.videos} <span class="mute">(${c.videos - c.have} absente${c.videos - c.have > 1 ? 's' : ''} de cet appareil)</span>`) +
      row('Poids des vidéos', size(w)) +   // pas navigator.storage.estimate : Safari compte encore les vidéos remplacées ou supprimées
      row('Conservation', s.persisted ? 'Protégée : l’appareil ne l’effacera pas de lui-même' : standalone() ? 'Standard : l’appareil pourrait effacer les données s’il manque de place' : 'Dans le navigateur, les données peuvent être effacées : installe l’appli');
    unused = orph; drawUnused();
    $('#bk-last').textContent = last ? `Dernière sauvegarde : ${when(last)}.` : 'Aucune sauvegarde pour l’instant.';
    if (WCSStore.touch() && !busy && !cur) {
      const f = await saved(), p = await WCSStore.backupPlan(f.ids), n = f.num - f.from, old = n > 0;
      $('#bk-make').textContent = !old ? 'Créer une sauvegarde' : p.ids.length ? `Sauvegarder ${nv(p.ids.length, p.ids.length > 1 ? ' restantes' : ' restante')}` : 'Sauvegarder les changements';
      msg($('#bk-todo'), old ? (p.ids.length ? `${p.videos - p.ids.length} vidéo${p.videos - p.ids.length > 1 ? 's' : ''} sur ${p.videos} déjà dans tes fichiers de sauvegarde.` : `Toutes tes vidéos sont dans ${n > 1 ? `tes ${n} fichiers` : 'ton fichier'} de sauvegarde. Seule la liste de tes passes est à refaire de temps en temps : un tout petit fichier.`) : '');
      $('#bk-reset').hidden = !old;
    }
    due();
  }
  function open() { $('#bk').hidden = false; $('#bk').scrollTop = 0; refresh().catch(() => { }); WCSStore.askPersist().then(() => refresh()).catch(() => { }); }
  function close() { if (busy) return; $('#bk').hidden = true; }

  const tick = () => new Promise(r => setTimeout(r, 60));
  /* Arrêt demandé : on s'arrête à la prochaine étape, sans toucher aux fichiers déjà enregistrés. */
  let halt = false;
  const check = () => { if (halt) throw Object.assign(new Error('stop'), { code: 'stop' }); }, prog = f => { check(); bar($('#bk-prog'), f); };
  const stopBtn = on => { const b = $('#bk-stop'); b.hidden = !on; b.disabled = false; b.textContent = 'Arrêter la sauvegarde'; };
  async function stopped() {
    cur = null; trySet(null); $('#bk-parts').innerHTML = ''; $('#bk-split').hidden = true; $('#bk-make').disabled = false; stopBtn(false); const f = await saved(), n = f.num - f.from;
    msg($('#bk-msg'), n ? `Sauvegarde arrêtée. ${n > 1 ? `Tes ${n} fichiers déjà enregistrés restent valables, garde-les` : 'Ton fichier déjà enregistré reste valable, garde-le'} : tu reprendras là où tu en étais avec le bouton ci-dessus.` : 'Sauvegarde arrêtée. Rien n’a été enregistré.'); await refresh();
  }
  function lockUI(on) { stopBtn(on); busy = on; $('#bk-make').disabled = on; if (on) { $('#bk-parts').innerHTML = ''; $('#bk-split').hidden = true; $('#bk-retry').hidden = true; } else bar($('#bk-prog'), null); }
  const notes = p => (p.missing ? ` ${nv(p.missing, p.missing > 1 ? ' absentes' : ' absente')} de cet appareil n’y ${p.missing > 1 ? 'sont' : 'est'} pas.` : '');
  const make = async () => {
    if (busy) return; halt = false;
    if (window.WCSAlleger && WCSAlleger.busy) { msg($('#bk-msg'), 'Préparation…'); if (!await WCSAlleger.pause()) return msg($('#bk-msg'), 'Termine d’abord l’allègement des vidéos.', true); }   // l'allègement automatique, lui, laisse la place et reprend après
    return WCSStore.touch() ? next() : onComputer();
  };

  /* ---------- téléphone : un fichier, un toucher, puis le suivant se prépare tout seul ---------- */
  async function next() {
    if (busy) return; cur = null; lockUI(true); await tick();   // laisse partir le fichier précédent de la mémoire
    let end = false;
    try {
      check();
      const f = await saved(), p = await WCSStore.backupPlan(f.ids), max = await partMax(), num = f.num + 1, about = Math.max(1, Math.ceil(p.size / max));
      msg($('#bk-msg'), p.ids.length ? `Préparation du fichier ${num}…` : 'Préparation…'); bar($('#bk-prog'), 0);
      trySet({ phase: 'prep', size: max });
      const r = await WCSStore.backupPart(p.ids, max, prog); check(); trySet(null);
      const left = p.ids.length - r.ids.length;
      cur = { blob: r.blob, ids: r.ids, num, left, name: `mes-passes-wcs-${String(num).padStart(3, '0')}-${dayStamp()}.zip`, notes: notes(p) };
      $('#bk-parts').innerHTML = `<button class="btn wide" data-save>Enregistrer le fichier ${num} (${size(r.blob.size)})</button>`;
      msg($('#bk-msg'), `Fichier ${num} prêt : ${r.ids.length ? nv(r.ids.length) + ' et ' : ''}la liste de tes passes. Touche le bouton, puis « Enregistrer dans Fichiers ».${left ? ` Il restera ${nv(left)}, environ ${about - 1 || 1} fichier${about - 1 > 1 ? 's' : ''}.` : ''}`);
    } catch (e) { trySet(null); end = e && e.code === 'stop'; if (!end) msg($('#bk-msg'), (e && e.message) || 'Sauvegarde impossible.', true); }
    lockUI2(); if (end) await stopped();
  }
  function lockUI2() { busy = false; bar($('#bk-prog'), null); $('#bk-make').disabled = !!cur; stopBtn(!!cur); }
  async function save(btn) {
    const p = cur; if (!p) return; btn.disabled = true;
    trySet({ phase: 'share', size: p.blob.size, name: p.name, ids: p.ids, num: p.num, left: p.left });
    try { await WCSStore.saveFile(p.blob, p.name); }
    catch (e) {
      trySet(null); btn.disabled = false;               // iOS répond « annulé » aussi bien pour une annulation que pour un fichier qu'il n'a pas pu charger
      msg($('#bk-msg'), 'Enregistrement interrompu. Si tu ne l’as pas annulé toi-même, le fichier est trop gros pour l’iPhone.', true); $('#bk-split').hidden = p.blob.size <= PART_MIN; return;
    }
    trySet(null); cur = null; $('#bk-parts').innerHTML = ''; await mark(p.ids, p.num); stopBtn(false); if (halt && p.left) return stopped(); await after(p.left, p.notes);
  }
  async function after(left, more) {
    if (left) return next();
    await WCSStore.setMeta('lastBackup', Date.now()); $('#bk-make').disabled = false; const f = await saved(), n = f.num - f.from;
    msg($('#bk-msg'), `Sauvegarde complète. ${n > 1 ? `Garde tes ${n} fichiers dans le même dossier : il les faut tous pour tout récupérer. ` : ''}La prochaine fois, seules les nouvelles vidéos seront ajoutées.${more || ''}`); await refresh();
  }

  /* ---------- ordinateur : tout part sans autre clic, dans le dossier choisi ou dans Téléchargements ---------- */
  async function onComputer() {
    let dir = null;
    if (window.showDirectoryPicker) {                   // Chrome : on choisit le dossier tout de suite (il faut un clic)
      try { dir = await showDirectoryPicker({ id: 'wcs-sauvegardes', mode: 'readwrite', startIn: 'documents' }); }
      catch (e) { if (e && e.name === 'AbortError') { msg($('#bk-msg'), 'Aucun dossier choisi : la sauvegarde n’a pas été lancée.'); return; } }
    }
    lockUI(true); let k = 0, wrote = 0, d = null, name = '';
    try {
      const p = await WCSStore.backupPlan(), day = dayStamp(); let ids = p.ids;
      name = `Mes passes WCS ${day}`; d = dir && await dir.getDirectoryHandle(name, { create: true });
      do {
        k++; msg($('#bk-msg'), `Enregistrement du fichier ${k}…`); const before = p.ids.length - ids.length;
        const r = await WCSStore.backupPart(ids, PART_PC, v => prog((before + v * Math.min(ids.length, 1)) / (p.ids.length || 1))), file = `mes-passes-wcs-${day}-${String(k).padStart(2, '0')}.zip`;
        if (d) {
          check(); const f = await d.getFileHandle(file, { create: true }), w = await f.createWritable();
          try { await w.write(r.blob); check(); await w.close(); } catch (e) { try { await w.abort(); } catch (x) { } try { await d.removeEntry(file); } catch (x) { } if (e && e.code === 'stop') throw e; throw new Error('Impossible d’écrire dans ce dossier : vérifie la place disponible, puis réessaie.'); }
          if ((await f.getFile()).size !== r.blob.size) throw new Error(`Le fichier « ${file} » est incomplet : réessaie.`);
        } else { if (k > 1) await new Promise(z => setTimeout(z, 1500)); check(); await WCSStore.saveFile(r.blob, file); }
        wrote++;
        ids = ids.slice(r.ids.length);
      } while (ids.length);
      await WCSStore.setMeta('lastBackup', Date.now());
      msg($('#bk-msg'), (d ? `Sauvegarde enregistrée dans « ${dir.name ? dir.name + ' › ' : ''}${name} » : ` : 'Sauvegarde envoyée dans ton dossier Téléchargements : ') + `${p.passes} passe${p.passes > 1 ? 's' : ''}, ${nv(p.videos)}${k > 1 ? `, en ${k} fichiers à garder ensemble` : ''}.`
        + (!d && k > 1 ? ` Si le navigateur demande d’autoriser plusieurs téléchargements, accepte, puis vérifie que les ${k} fichiers y sont.` : '') + notes(p));
    } catch (e) {
      if (e && e.code === 'stop') {
        if (d && !wrote) try { await dir.removeEntry(name); } catch (x) { }   // seulement s'il est vide
        msg($('#bk-msg'), wrote ? `Sauvegarde arrêtée avant la fin : ${wrote > 1 ? `les ${wrote} fichiers déjà enregistrés ne contiennent` : 'le fichier déjà enregistré ne contient'} qu’une partie de tes vidéos. Tu peux ${wrote > 1 ? 'les' : 'le'} supprimer.` : 'Sauvegarde arrêtée. Rien n’a été enregistré.');
      } else msg($('#bk-msg'), (e && e.message) || 'Sauvegarde impossible.', true);
    }
    lockUI(false); refresh().catch(() => { });
  }
  async function imp(files) {
    files = [...(files || [])].filter(Boolean);
    if (!files.length || busy) return; busy = true;
    const parts = new Map(); let np = 0, nvi = 0, kept = 0, fails = [];
    const total = files.reduce((a, f) => a + f.size, 0) || 1; let before = 0;
    if (files.length > 1) { msg($('#bk-imsg'), 'Lecture des fichiers…'); const l = []; for (const f of files) l.push([await WCSStore.backupDate(f), f]); files = l.sort((x, y) => y[0] - x[0]).map(x => x[1]); }
    for (const [i, file] of files.entries()) {
      msg($('#bk-imsg'), files.length > 1 ? `Import du fichier ${i + 1} sur ${files.length}…` : `Import de « ${file.name} »…`);
      try {
        const r = await WCSStore.importBackup(file, f => bar($('#bk-iprog'), (before + f * file.size) / total), i > 0);
        np = Math.max(np, r.passes); nvi += r.videos; kept = Math.max(kept, r.kept);
        if (r.part) { const k = r.part.stamp + '|' + r.part.of; if (!parts.has(k)) parts.set(k, { of: r.part.of, got: new Set(await WCSStore.getMeta('parts:' + k) || []) }); const e = parts.get(k); e.got.add(r.part.n); await WCSStore.setMeta('parts:' + k, [...e.got]); }
      } catch (e) { fails.push(`« ${file.name} » : ${(e && e.message) || 'import impossible'}`); }
      before += file.size;
    }
    let t = np || nvi ? `Importé : ${np} passe${np > 1 ? 's' : ''} et ${nv(nvi)}.` : '';
    if (kept) t += ` ${kept} fiche${kept > 1 ? 's' : ''} plus récente${kept > 1 ? 's' : ''} sur ce téléphone ${kept > 1 ? 'ont' : 'a'} été gardée${kept > 1 ? 's' : ''}.`;
    for (const e of parts.values()) {
      const miss = []; for (let n = 1; n <= e.of; n++) if (!e.got.has(n)) miss.push(n);
      t += miss.length ? ` Parties importées : ${e.got.size} sur ${e.of}. Il manque la partie${miss.length > 1 ? 's' : ''} ${miss.join(', ')}.` : ` Les ${e.of} parties sont importées.`;
    }
    const lack = await WCSStore.counts().then(c => c.videos - c.have, () => 0);
    if (lack && (np || nvi)) t += ` Il manque encore ${nv(lack)} : importe aussi les autres fichiers de ta sauvegarde.`;
    if (fails.length) t += ' ' + fails.join(' ');
    msg($('#bk-imsg'), t.trim() || 'Rien à importer.', !!fails.length && !np && !nvi);
    bar($('#bk-iprog'), null); busy = false; $('#bk-file').value = ''; refresh().catch(() => { });
  }
  window.WCSBackup = { get busy() { return busy || !!cur; } };
  $('#b-bk').addEventListener('click', open);
  $('#bk-back').addEventListener('click', close);
  $('#bk-orph').addEventListener('click', () => dropUnused().catch(() => refresh()));
  $('#bk-make').addEventListener('click', make);
  $('#bk-parts').addEventListener('click', e => { const b = e.target.closest('[data-save]'); if (b) save(b); });
  $('#bk-split').addEventListener('click', async () => { if (!cur) return; halt = false; await smaller(cur.blob.size); cur = null; next(); });
  $('#bk-stop').addEventListener('click', () => { halt = true; if (!busy) { stopped(); return; } const b = $('#bk-stop'); b.disabled = true; b.textContent = 'Arrêt en cours…'; });
  $('#bk-resplit').addEventListener('click', async () => { const t = tryGet(); trySet(null); halt = false; await smaller(t && t.size); next(); });
  $('#bk-ok').addEventListener('click', async () => { const t = tryGet(); trySet(null); halt = false; $('#bk-retry').hidden = true; if (t && t.ids) { await mark(t.ids, t.num); await after(t.left); } else refresh(); });
  $('#bk-reset').addEventListener('click', async () => { if (busy) return; const f = await saved(); cur = null; $('#bk-parts').innerHTML = ''; await WCSStore.setMeta('bkFait', { ids: {}, num: f.num, from: f.num }); msg($('#bk-msg'), 'Toutes les vidéos seront de nouveau sauvegardées. Tu pourras supprimer les anciens fichiers une fois la nouvelle sauvegarde complète.'); $('#bk-make').disabled = false; refresh(); });
  $('#bk-file').addEventListener('change', e => imp(e.target.files));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#bk').hidden) close(); });
  WCSStore.ready.then(() => { setTimeout(() => WCSStore.tidy().catch(() => { }), 6000); due(); if (tryGet()) open(); });
})();
