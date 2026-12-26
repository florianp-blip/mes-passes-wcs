/* Mes passes WCS — mises à jour : repère une nouvelle version et l'affiche sans avoir à fermer l'appli.
   Au lancement, l'appli s'actualise toute seule tant qu'on n'a rien touché. Ensuite, elle affiche un bandeau « Actualiser ». */
(function () {
  'use strict';
  const $ = s => document.querySelector(s), sw = navigator.serviceWorker, DONE = 'wcs-maj-faite';
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const had = !!(sw && sw.controller), t0 = Date.now();
  let reg = null, pending = false, asked = false, touched = false, hideT = 0, lastCheck = Date.now(), version = '';
  const ss = { get: k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch (e) { } } };

  // Travaux qu'un rechargement interromprait : compression ou enregistrement de vidéos, import, sauvegarde.
  const busy = () => document.body.classList.contains('hasjobs') || !!(window.WCSAlleger && WCSAlleger.busy) || !$('#xp').hidden || (!$('#g-imp').hidden && $('#gi-x').hidden) || !$('#bk-prog').hidden || !$('#bk-iprog').hidden;
  const sheetOpen = () => !!document.querySelector('.sheet:not([hidden])');
  const say = (t, bad) => { const m = $('#maj-msg'); m.hidden = !t; m.textContent = t || ''; m.classList.toggle('bad', !!bad); };
  function banner(t, act, ms) { clearTimeout(hideT); $('#maj-t').textContent = t; $('#maj-go').hidden = !act; $('#maj').hidden = false; if (ms) hideT = setTimeout(() => { $('#maj').hidden = true; }, ms); }
  function reload() { ss.set(DONE, String(Date.now())); location.reload(); }
  function go() {
    if (busy()) { const t = 'Une vidéo ou une sauvegarde est en cours : actualise quand c’est terminé.'; banner(t, true); say(t); return; }
    reload();
  }
  function onNew() {
    if (!had) return;                       // toute première installation : la page est déjà à jour
    pending = true;
    if (asked) { asked = false; banner('Nouvelle version disponible', true); go(); return; }
    const again = Date.now() - (+ss.get(DONE) || 0) < 15000;
    if (!touched && !again && !sheetOpen() && !busy() && Date.now() - t0 < 20000) reload();
    else banner('Nouvelle version disponible', true);
  }
  async function check() {                  // bouton « Rechercher une mise à jour »
    if (pending) { go(); return; }
    if (!reg) { say('Mise à jour impossible ici : ouvre l’appli depuis son icône.', true); return; }
    const b = $('#maj-check'); b.disabled = true; say('Recherche…'); asked = true;
    let nw = null; const found = () => { nw = reg.installing; };
    reg.addEventListener('updatefound', found);
    try {
      await reg.update(); await wait(400);
      nw = nw || reg.installing || reg.waiting;
      if (nw) {
        say('Nouvelle version trouvée, installation…');
        for (let i = 0; i < 120 && nw.state !== 'activated' && nw.state !== 'redundant'; i++) await wait(500);
        if (nw.state !== 'activated') { asked = false; say('L’installation n’a pas abouti. Réessaie avec une meilleure connexion.', true); }
      } else if (!pending) { asked = false; say(`Tu as la dernière version${version ? ` (${version})` : ''}.`); }
    } catch (e) { asked = false; say('Impossible de vérifier : pas de connexion.', true); }
    reg.removeEventListener('updatefound', found); b.disabled = false;
  }

  $('#maj-go').addEventListener('click', go);
  $('#maj-check').addEventListener('click', check);
  ['pointerdown', 'keydown'].forEach(n => addEventListener(n, () => { touched = true; }, { capture: true, passive: true }));
  if (Date.now() - (+ss.get(DONE) || 0) < 15000) banner('Appli actualisée', false, 2500);
  // Version affichée : la plus ancienne copie présente est celle qui tourne, la suivante est en cours d'installation.
  if (window.caches) caches.keys().then(ks => { const v = ks.map(k => (/^wcs-shell-v(\d+)$/.exec(k) || [])[1]).filter(Boolean).map(Number).sort((a, b) => a - b)[0]; if (v) { version = 'v' + v; $('#maj-v').textContent = `Tu utilises la version ${v}. `; } }).catch(() => { });

  if (!sw) return;
  sw.addEventListener('controllerchange', onNew);
  sw.register('sw.js', { updateViaCache: 'none' }).then(r => { reg = r; }).catch(() => { });
  // iOS garde l'appli ouverte en arrière-plan : on revérifie quand elle revient à l'écran.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !reg || pending || Date.now() - lastCheck < 60000) return;
    lastCheck = Date.now(); reg.update().catch(() => { });
  });
})();
