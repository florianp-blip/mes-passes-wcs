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
    await WCSStore.setMeta('bkMax', Math.max(BIG, Math.ceil(from * 0.55)));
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
    if (t) $('#bk-retryt').textContent = `L’enregistrement d’un fichier de ${size(t.size)} n’est pas allé au bout, ou n’a pas été confirmé. Si tu ne trouves pas « ${t.name} » dans Fichiers, il était sans doute trop gros pour la mémoire de l’iPhone.`;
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
  async function make() {
    if (busy) return; busy = true; made = null;
    $('#bk-make').disabled = true; $('#bk-parts').innerHTML = ''; $('#bk-split').hidden = true; msg($('#bk-msg'), 'Préparation de la sauvegarde…'); bar($('#bk-prog'), 0);
    try {
      const r = await WCSStore.exportBackup(f => bar($('#bk-prog'), f), await WCSStore.getMeta('bkMax')), day = dayStamp();
      made = r.parts.map(p => ({ blob: p.blob, name: p.of > 1 ? `mes-passes-wcs-${day}-partie-${p.n}-sur-${p.of}.zip` : `mes-passes-wcs-${day}.zip`, done: false }));
      const many = made.length > 1;
      $('#bk-parts').innerHTML = made.map((p, k) => `<button class="btn wide" data-part="${k}">${many ? `Enregistrer la partie ${k + 1} sur ${made.length} (${size(p.blob.size)})` : `Enregistrer le fichier (${size(p.blob.size)})`}</button>`).join('');
      msg($('#bk-msg'), `Sauvegarde prête : ${r.passes} passe${r.passes > 1 ? 's' : ''}, ${r.videos} vidéo${r.videos > 1 ? 's' : ''}${many ? `, en ${made.length} fichiers` : ''}.${r.missing ? ` ${r.missing} vidéo${r.missing > 1 ? 's absentes' : ' absente'} de cet appareil n’y ${r.missing > 1 ? 'sont' : 'est'} pas.` : ''} Touche ${many ? 'chaque partie' : 'le bouton'}, puis « Enregistrer dans Fichiers ».`);
      $('#bk-split').hidden = !(biggest() > BIG);
    } catch (e) { msg($('#bk-msg'), (e && e.message) || 'Sauvegarde impossible.', true); }
    bar($('#bk-prog'), null); $('#bk-make').disabled = false; busy = false;
  }
  async function save(k, btn) {
    const p = made && made[k]; if (!p) return;
    btn.disabled = true;
    const big = p.blob.size > BIG;
    if (big) trySet({ size: p.blob.size, name: p.name, single: made.length === 1 });
    try {
      await WCSStore.saveFile(p.blob, p.name);
      p.done = true; btn.classList.add('done'); btn.textContent = made.length > 1 ? `✓ Partie ${k + 1} sur ${made.length} enregistrée` : '✓ Fichier enregistré';
      const left = made.filter(x => !x.done).length;
      trySet(null);
      if (!left) { $('#bk-split').hidden = true; await WCSStore.setMeta('lastBackup', Date.now()); msg($('#bk-msg'), made.length > 1 ? 'Sauvegarde enregistrée. Garde tous les fichiers ensemble : il les faut tous pour tout réimporter.' : 'Sauvegarde enregistrée. Ce seul fichier suffit pour tout réimporter.'); refresh(); }
      else msg($('#bk-msg'), `Plus que ${left} partie${left > 1 ? 's' : ''} à enregistrer.`);
    } catch (e) {
      trySet(null);   // iOS répond « annulé » aussi bien pour une annulation que pour un fichier qu'il n'a pas pu charger
      if (!(e && e.code === 'declined')) msg($('#bk-msg'), 'Enregistrement impossible : réessaie.', true);
      else if (big) msg($('#bk-msg'), 'Enregistrement interrompu. Si tu ne l’as pas annulé toi-même, le fichier est trop gros pour l’iPhone : découpe-le ci-dessous.', true);
    }
    btn.disabled = false;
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
  $('#bk-parts').addEventListener('click', e => { const b = e.target.closest('[data-part]'); if (b) save(+b.dataset.part, b); });
  $('#bk-split').addEventListener('click', () => split(biggest()));
  $('#bk-resplit').addEventListener('click', () => { const t = tryGet(); if (t) split(t.size); });
  $('#bk-ok').addEventListener('click', async () => { const t = tryGet(); trySet(null); $('#bk-retry').hidden = true; if (t && t.single) await WCSStore.setMeta('lastBackup', Date.now()); refresh(); });
  $('#bk-file').addEventListener('change', e => imp(e.target.files));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#bk').hidden) close(); });
  WCSStore.ready.then(() => { due(); if (tryGet()) open(); });
})();
