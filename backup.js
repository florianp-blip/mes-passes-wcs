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
  let made = null, busy = false;

  /* Pour partager un fichier, iOS le charge en entier en mémoire : un très gros fichier peut fermer l'appli.
     On note donc l'essai avant de partager (localStorage, car synchrone : le toucher reste valable pour le partage).
     Si la note est encore là au démarrage suivant, on propose de découper, et la limite trouvée est retenue. */
  const BIG = 100 * 1048576, TRY = 'wcs-bk-essai';
  const tryGet = () => { try { return JSON.parse(localStorage.getItem(TRY)); } catch (e) { return null; } };
  const trySet = v => { try { v ? localStorage.setItem(TRY, JSON.stringify(v)) : localStorage.removeItem(TRY); } catch (e) { } };
  async function split(from) {
    if (busy) return;
    trySet(null); $('#bk-retry').hidden = true;
    await WCSStore.setMeta('bkMax', Math.min(await WCSStore.getMeta('bkMax') || Infinity, Math.max(BIG, Math.ceil(from * 0.55))));
    make();
  }

  async function due() {
    const [c, last] = await Promise.all([WCSStore.counts(), WCSStore.getMeta('lastBackup')]).catch(() => [{ passes: 0 }, 0]);
    $('#b-bk').classList.toggle('due', c.passes > 0 && (!last || Date.now() - last > 30 * 864e5));
  }
  async function refresh() {
    $('#bk-install').hidden = standalone();
    if (!navigator.maxTouchPoints) { $('#bk-install b').textContent = 'Installe l’appli sur ton Mac'; $('#bk-install span').textContent = 'Dans Safari : menu Fichier, puis « Ajouter au Dock ». Dans Chrome : l’icône d’installation, à droite de la barre d’adresse. Ouvre ensuite l’appli depuis son icône et connecte-toi là : dans un simple onglet, le navigateur peut effacer la copie locale.'; }
    const t = tryGet(); $('#bk-retry').hidden = !t || busy;
    $('#bk-resplit').textContent = t && t.lot ? 'Les enregistrer un par un' : 'Recommencer en fichiers plus petits'; $('#bk-ok').textContent = t && t.lot ? 'Je les ai bien dans Fichiers' : 'Je l’ai bien dans Fichiers'; $('#bk-retry b').textContent = t && t.lot ? 'As-tu bien les fichiers ?' : 'As-tu bien le fichier ?';
    if (t && t.lot) $('#bk-retryt').textContent = `L’enregistrement des ${t.lot} fichiers d’un coup (${size(t.size)}) n’a pas été confirmé. Si tu ne les trouves pas tous dans Fichiers, c’était sans doute trop lourd pour la mémoire de l’iPhone.`;
    else if (t) $('#bk-retryt').textContent = `L’enregistrement d’un fichier de ${size(t.size)} n’est pas allé au bout, ou n’a pas été confirmé. Si tu ne trouves pas « ${t.name} » dans Fichiers, il était sans doute trop gros pour la mémoire de l’iPhone.`;
    const [c, s, last] = await Promise.all([WCSStore.counts(), WCSStore.storageInfo(), WCSStore.getMeta('lastBackup')]);
    const row = (k, v) => `<div class="row"><dt>${k}</dt><dd>${v}</dd></div>`;
    $('#bk-info').innerHTML =
      row('Passes', String(c.passes)) +
      row('Vidéos', c.have === c.videos ? String(c.videos) : `${c.have} sur ${c.videos} <span class="mute">(${c.videos - c.have} absente${c.videos - c.have > 1 ? 's' : ''} de cet appareil)</span>`) +
      row('Place utilisée', size(s.usage)) +
      row('Conservation', s.persisted ? 'Protégée : l’appareil ne l’effacera pas de lui-même' : standalone() ? 'Standard : l’appareil pourrait effacer les données s’il manque de place' : 'Dans le navigateur, les données peuvent être effacées : installe l’appli');
    $('#bk-last').textContent = last ? `Dernière sauvegarde : ${when(last)}.` : 'Aucune sauvegarde pour l’instant.';
    due();
  }
  function open() { $('#bk').hidden = false; $('#bk').scrollTop = 0; refresh().catch(() => { }); WCSStore.askPersist().then(() => refresh()).catch(() => { }); }
  function close() { if (busy) return; $('#bk').hidden = true; }

  const biggest = () => Math.max(0, ...(made || []).map(p => p.blob.size));
  const total = () => (made || []).reduce((a, p) => a + p.blob.size, 0), wait = ms => new Promise(r => setTimeout(r, ms));
  let lot = false;                                    // téléphone : proposer tous les fichiers en un seul partage
  async function make() {
    if (busy) return; busy = true; made = null;
    let dir = null;
    // Chrome sur ordinateur : on choisit le dossier tout de suite (il faut un toucher), le reste se fait seul.
    if (!WCSStore.touch() && window.showDirectoryPicker) {
      try { dir = await showDirectoryPicker({ id: 'wcs-sauvegardes', mode: 'readwrite', startIn: 'documents' }); }
      catch (e) { if (e && e.name === 'AbortError') { busy = false; msg($('#bk-msg'), 'Aucun dossier choisi : la sauvegarde n’a pas été lancée.'); return; } }
    }
    $('#bk-make').disabled = true; $('#bk-parts').innerHTML = ''; $('#bk-split').hidden = true; $('#bk-one').hidden = true; msg($('#bk-msg'), 'Préparation de la sauvegarde…'); bar($('#bk-prog'), 0);
    try {
      const r = await WCSStore.exportBackup(f => bar($('#bk-prog'), f), await WCSStore.getMeta('bkMax')), day = dayStamp();
      made = r.parts.map(p => ({ blob: p.blob, name: p.of > 1 ? `mes-passes-wcs-${day}-partie-${p.n}-sur-${p.of}.zip` : `mes-passes-wcs-${day}.zip`, done: false }));
      const many = made.length > 1;
      const sum = `${r.passes} passe${r.passes > 1 ? 's' : ''}, ${r.videos} vidéo${r.videos > 1 ? 's' : ''}${many ? `, en ${made.length} fichiers` : ''} (${size(total())}).`
        + (r.missing ? ` ${r.missing} vidéo${r.missing > 1 ? 's absentes' : ' absente'} de cet appareil n’y ${r.missing > 1 ? 'sont' : 'est'} pas.` : '')
        + (r.light ? ` ${r.light} vidéo${r.light > 1 ? 's sont des copies allégées' : ' est une copie allégée'} : ${r.light > 1 ? 'leurs originaux sont' : 'son original est'} sur un autre appareil.` : '');
      if (!WCSStore.touch()) await saveAuto(dir, day, sum);
      else {
        const no = await WCSStore.getMeta('bkLotNon');  // taille totale déjà refusée par cet appareil
        lot = many && total() < 150 * 1048576 && !(no && total() >= no) && WCSStore.canShareAll(made);
        drawParts();
        msg($('#bk-msg'), `Sauvegarde prête : ${sum} ${many && !lot ? 'Enregistre les fichiers l’un après l’autre : le bouton passe tout seul au suivant.' : `Touche le bouton, puis « Enregistrer dans Fichiers »${many ? ' : tous les fichiers iront dans le même dossier' : ''}.`}`);
        $('#bk-split').hidden = lot || !(biggest() > BIG);
      }
    } catch (e) { msg($('#bk-msg'), (e && e.message) || 'Sauvegarde impossible.', true); }
    bar($('#bk-prog'), null); $('#bk-make').disabled = false; busy = false; refresh().catch(() => { });
  }
  // Ordinateur : tout part sans autre toucher, dans le dossier choisi ou dans Téléchargements.
  async function saveAuto(dir, day, sum) {
    const n = made.length, all = total() || 1; let done = 0, sub = '';
    if (dir) {
      sub = `Mes passes WCS ${day}`; const d = await dir.getDirectoryHandle(sub, { create: true });
      for (const [k, p] of made.entries()) {
        msg($('#bk-msg'), n > 1 ? `Enregistrement du fichier ${k + 1} sur ${n}…` : 'Enregistrement…'); bar($('#bk-prog'), done / all);
        const f = await d.getFileHandle(p.name, { create: true }), w = await f.createWritable();
        try { await w.write(p.blob); await w.close(); }
        catch (e) { try { await w.abort(); } catch (x) { } throw new Error('Impossible d’écrire dans ce dossier : vérifie la place disponible, puis réessaie.'); }
        if ((await f.getFile()).size !== p.blob.size) throw new Error(`Le fichier « ${p.name} » est incomplet : réessaie.`);
        done += p.blob.size;
      }
    } else for (const [k, p] of made.entries()) {
      msg($('#bk-msg'), n > 1 ? `Téléchargement du fichier ${k + 1} sur ${n}…` : 'Téléchargement…');
      await WCSStore.saveFile(p.blob, p.name); if (k < n - 1) await wait(1500);
    }
    made = null; await WCSStore.setMeta('lastBackup', Date.now());
    msg($('#bk-msg'), (dir ? `Sauvegarde enregistrée dans « ${dir.name} › ${sub} » : ` : `Sauvegarde envoyée dans ton dossier Téléchargements : `) + sum
      + (!dir && n > 1 ? ` Si le navigateur demande d’autoriser plusieurs téléchargements, accepte, puis vérifie que les ${n} fichiers y sont.` : '')
      + (n > 1 ? ' Garde tous les fichiers ensemble.' : ''));
  }
  // Téléphone : un seul bouton. Soit tout d'un coup, soit la partie suivante, toujours au même endroit.
  function drawParts() {
    const n = made.length, k = made.findIndex(p => !p.done), ok = made.filter(p => p.done).length;
    $('#bk-one').hidden = !lot;
    $('#bk-parts').innerHTML = k < 0 ? `<button class="btn wide done" disabled>✓ ${n > 1 ? `Les ${n} fichiers sont enregistrés` : 'Fichier enregistré'}</button>`
      : lot ? `<button class="btn wide" data-lot>Tout enregistrer (${n} fichiers, ${size(total())})</button>`
        : `<button class="btn wide" data-part="${k}">${n > 1 ? `Enregistrer la partie ${k + 1} sur ${n} (${size(made[k].blob.size)})` : `Enregistrer le fichier (${size(made[k].blob.size)})`}</button>${ok ? `<p class="hint">✓ ${ok} sur ${n} enregistrée${ok > 1 ? 's' : ''}</p>` : ''}`;
  }
  async function finish() {
    trySet(null); $('#bk-split').hidden = true; $('#bk-one').hidden = true; await WCSStore.setMeta('lastBackup', Date.now());
    msg($('#bk-msg'), made.length > 1 ? 'Sauvegarde enregistrée. Garde tous les fichiers ensemble : il les faut tous pour tout réimporter.' : 'Sauvegarde enregistrée. Ce seul fichier suffit pour tout réimporter.'); refresh();
  }
  async function saveLot(btn) {
    if (!made) return; btn.disabled = true;
    trySet({ size: total(), name: made[0].name, lot: made.length });
    try { await WCSStore.shareAll(made); made.forEach(p => { p.done = true; }); drawParts(); await finish(); }
    catch (e) { trySet(null); btn.disabled = false; msg($('#bk-msg'), 'Enregistrement interrompu. Si tu ne l’as pas annulé toi-même, c’est trop lourd d’un coup pour l’iPhone : enregistre les fichiers un par un.', true); }
  }
  function oneByOne() { if (!made) return; WCSStore.setMeta('bkLotNon', total()).catch(() => { }); lot = false; drawParts(); $('#bk-split').hidden = !(biggest() > BIG); msg($('#bk-msg'), 'Enregistre les fichiers l’un après l’autre : le bouton passe tout seul au suivant.'); }
  async function save(k, btn) {
    const p = made && made[k]; if (!p) return;
    btn.disabled = true;
    const big = p.blob.size > BIG;
    if (big) trySet({ size: p.blob.size, name: p.name, single: made.length === 1 });
    try {
      await WCSStore.saveFile(p.blob, p.name);
      p.done = true; trySet(null); drawParts();
      const left = made.filter(x => !x.done).length;
      if (!left) await finish(); else msg($('#bk-msg'), `Plus que ${left} partie${left > 1 ? 's' : ''} à enregistrer.`);
    } catch (e) {
      trySet(null);   // iOS répond « annulé » aussi bien pour une annulation que pour un fichier qu'il n'a pas pu charger
      if (!(e && e.code === 'declined')) msg($('#bk-msg'), 'Enregistrement impossible : réessaie.', true);
      else if (big) msg($('#bk-msg'), 'Enregistrement interrompu. Si tu ne l’as pas annulé toi-même, le fichier est trop gros pour l’iPhone : découpe-le ci-dessous.', true);
      btn.disabled = false;
    }
  }
  async function imp(files) {
    files = [...(files || [])].filter(Boolean);
    if (!files.length || busy) return; busy = true;
    const parts = new Map(); let np = 0, nv = 0, kept = 0, fails = [];
    const total = files.reduce((a, f) => a + f.size, 0) || 1; let before = 0;
    for (const [i, file] of files.entries()) {
      msg($('#bk-imsg'), files.length > 1 ? `Import du fichier ${i + 1} sur ${files.length}…` : `Import de « ${file.name} »…`);
      try {
        const r = await WCSStore.importBackup(file, f => bar($('#bk-iprog'), (before + f * file.size) / total));
        np = Math.max(np, r.passes); nv += r.videos; kept = Math.max(kept, r.kept);
        if (r.part) { const k = r.part.stamp + '|' + r.part.of; if (!parts.has(k)) parts.set(k, { of: r.part.of, got: new Set(await WCSStore.getMeta('parts:' + k) || []) }); const e = parts.get(k); e.got.add(r.part.n); await WCSStore.setMeta('parts:' + k, [...e.got]); }
      } catch (e) { fails.push(`« ${file.name} » : ${(e && e.message) || 'import impossible'}`); }
      before += file.size;
    }
    let t = np || nv ? `Importé : ${np} passe${np > 1 ? 's' : ''} et ${nv} vidéo${nv > 1 ? 's' : ''}.` : '';
    if (kept) t += ` ${kept} fiche${kept > 1 ? 's' : ''} plus récente${kept > 1 ? 's' : ''} sur ce téléphone ${kept > 1 ? 'ont' : 'a'} été gardée${kept > 1 ? 's' : ''}.`;
    for (const e of parts.values()) {
      const miss = []; for (let n = 1; n <= e.of; n++) if (!e.got.has(n)) miss.push(n);
      t += miss.length ? ` Parties importées : ${e.got.size} sur ${e.of}. Il manque la partie${miss.length > 1 ? 's' : ''} ${miss.join(', ')}.` : ` Les ${e.of} parties sont importées.`;
    }
    if (fails.length) t += ' ' + fails.join(' ');
    msg($('#bk-imsg'), t.trim() || 'Rien à importer.', !!fails.length && !np && !nv);
    bar($('#bk-iprog'), null); busy = false; $('#bk-file').value = ''; refresh().catch(() => { });
  }
  $('#b-bk').addEventListener('click', open);
  $('#bk-back').addEventListener('click', close);
  $('#bk-make').addEventListener('click', make);
  $('#bk-parts').addEventListener('click', e => { const b = e.target.closest('[data-part]'); if (b) save(+b.dataset.part, b); const l = e.target.closest('[data-lot]'); if (l) saveLot(l); });
  $('#bk-one').addEventListener('click', oneByOne);
  $('#bk-split').addEventListener('click', () => split(biggest()));
  $('#bk-resplit').addEventListener('click', () => { const t = tryGet(); if (!t) return; if (!t.lot) { split(t.size); return; } trySet(null); $('#bk-retry').hidden = true; WCSStore.setMeta('bkLotNon', t.size).then(make); });
  $('#bk-ok').addEventListener('click', async () => { const t = tryGet(); trySet(null); $('#bk-retry').hidden = true; if (t && (t.single || t.lot)) await WCSStore.setMeta('lastBackup', Date.now()); refresh(); });
  $('#bk-file').addEventListener('change', e => imp(e.target.files));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#bk').hidden) close(); });
  WCSStore.ready.then(() => { due(); if (tryGet()) open(); });
})();
