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

  async function due() {
    const [c, last] = await Promise.all([WCSStore.counts(), WCSStore.getMeta('lastBackup')]).catch(() => [{ passes: 0 }, 0]);
    $('#b-bk').classList.toggle('due', c.passes > 0 && (!last || Date.now() - last > 30 * 864e5));
  }
  async function refresh() {
    $('#bk-install').hidden = standalone();
    const [c, s, last] = await Promise.all([WCSStore.counts(), WCSStore.storageInfo(), WCSStore.getMeta('lastBackup')]);
    const row = (k, v) => `<div class="row"><dt>${k}</dt><dd>${v}</dd></div>`;
    $('#bk-info').innerHTML =
      row('Passes', String(c.passes)) +
      row('Vidéos', c.have === c.videos ? String(c.videos) : `${c.have} sur ${c.videos} <span class="mute">(${c.videos - c.have} absente${c.videos - c.have > 1 ? 's' : ''} de cet appareil)</span>`) +
      row('Place utilisée', size(s.usage)) +
      row('Conservation', s.persisted ? 'Protégée : l’iPhone ne l’effacera pas de lui-même' : standalone() ? 'Standard : l’iPhone pourrait effacer les données s’il manque de place' : 'Dans Safari, les données peuvent être effacées : installe l’appli sur l’écran d’accueil');
    $('#bk-last').textContent = last ? `Dernière sauvegarde : ${when(last)}.` : 'Aucune sauvegarde pour l’instant.';
    due();
  }
  function open() { $('#bk').hidden = false; $('#bk').scrollTop = 0; refresh().catch(() => { }); WCSStore.askPersist().then(() => refresh()).catch(() => { }); }
  function close() { if (busy) return; $('#bk').hidden = true; }

  async function make() {
    if (busy) return; busy = true; made = null;
    $('#bk-make').disabled = true; $('#bk-save').hidden = true; msg($('#bk-msg'), 'Préparation de la sauvegarde…'); bar($('#bk-prog'), 0);
    try {
      const r = await WCSStore.exportBackup(f => bar($('#bk-prog'), f));
      made = { blob: r.blob, name: `mes-passes-wcs-${dayStamp()}.zip` };
      msg($('#bk-msg'), `Sauvegarde prête : ${r.passes} passe${r.passes > 1 ? 's' : ''}, ${r.videos} vidéo${r.videos > 1 ? 's' : ''} (${size(r.blob.size)}).${r.missing ? ` ${r.missing} vidéo${r.missing > 1 ? 's absentes' : ' absente'} de cet appareil n’y ${r.missing > 1 ? 'sont' : 'est'} pas.` : ''} Touche « Enregistrer le fichier », puis « Enregistrer dans Fichiers ».`);
      $('#bk-save').hidden = false;
    } catch (e) { msg($('#bk-msg'), (e && e.message) || 'Sauvegarde impossible.', true); }
    bar($('#bk-prog'), null); $('#bk-make').disabled = false; busy = false;
  }
  async function save() {
    if (!made) return;
    try {
      await WCSStore.saveFile(made.blob, made.name);
      await WCSStore.setMeta('lastBackup', Date.now());
      msg($('#bk-msg'), `Fichier « ${made.name} » envoyé. Range-le dans Fichiers ou iCloud Drive pour pouvoir le réimporter.`);
      refresh();
    } catch (e) { if (!(e && e.code === 'declined')) msg($('#bk-msg'), 'Enregistrement impossible : réessaie.', true); }
  }
  async function imp(file) {
    if (!file || busy) return; busy = true;
    msg($('#bk-imsg'), `Import de « ${file.name} »…`); bar($('#bk-iprog'), 0);
    try {
      const r = await WCSStore.importBackup(file, f => bar($('#bk-iprog'), f));
      msg($('#bk-imsg'), `Importé : ${r.passes} passe${r.passes > 1 ? 's' : ''} et ${r.videos} vidéo${r.videos > 1 ? 's' : ''}.${r.kept ? ` ${r.kept} fiche${r.kept > 1 ? 's' : ''} plus récente${r.kept > 1 ? 's' : ''} sur ce téléphone ${r.kept > 1 ? 'ont' : 'a'} été gardée${r.kept > 1 ? 's' : ''}.` : ''}`);
    } catch (e) { msg($('#bk-imsg'), (e && e.message) || 'Import impossible.', true); }
    bar($('#bk-iprog'), null); busy = false; $('#bk-file').value = ''; refresh().catch(() => { });
  }

  $('#b-bk').addEventListener('click', open);
  $('#bk-back').addEventListener('click', close);
  $('#bk-make').addEventListener('click', make);
  $('#bk-save').addEventListener('click', save);
  $('#bk-file').addEventListener('change', e => imp(e.target.files && e.target.files[0]));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#bk').hidden) close(); });
  WCSStore.ready.then(due);

  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { }));
})();
