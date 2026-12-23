/* Mes passes WCS — onglet PROVISOIRE « Types » : essai d'un nouveau classement.
   Ne modifie aucune passe : les choix faits ici sont gardés à part (meta « classement »).
   Pour le retirer : supprimer ce fichier et les lignes marquées « onglet provisoire » dans index.html et sw.js. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const T = [
    ['dep', 'Départ', 'starter step, throw out', [['', 'Starter Step, Rotating Starter Step, Throwout, Slingshot Throwout, Sendout']]],
    ['push', 'Sugar push', '6 temps, retour au même bout', [['', 'Sugar Push (Push Break), Goofy Hand Sugar Push, Sunburst Sugar Push, Sugar Push Syncopation, Scoop Sugar Push, Sugar Bump']]],
    ['tuck', 'Tuck', '6 temps, élan inverse puis tour', [['', 'Sugar Tuck (Same Side Tuck), Tuck Turn (Tuck Pass), Tuck from Closed Position, Tuck and Spin, Blind Side Tuck, Shadow Tuck and Spin']]],
    ['left', 'Left side pass', '6 temps, passe à gauche', [['', 'Left Side Pass, Inside Turn, Left Spinning Side Pass, Cutoff*']]],
    ['right', 'Right side pass', '6 temps, underarm turn compris', [['', 'Right Side Pass, Underarm Turn (Underarm Pass), Right-to-Right Side Pass, Rolling Off The Back Pass*']]],
    ['whip', 'Whip', 'de base et avec tour', [['Sans tour', 'Whip, Closed Whip'], ['Tour à l’entrée', 'Inside Whip, Outside Whip, Free Spin Whip (Flip to Whip), Outside Walking Whip*'], ['Tour à la sortie', 'Whip Inside Turn, Whip Outside Turn, Whip Free Spin']]],
    ['whpos', 'Whip en position', 'tummy, hammerlock, Texas Tommy…', [['Mains croisées ou deux mains', 'Straight Whip, Head Loop Whip, Windows Whip, Matador Whip, Hammerlock Whip, Shadow Whip (Titanic), Tunnel Whip, Dishrag Whip'], ['Main dans le dos', 'Texas Tommy (Apache Whip), Whip with Hand Change Behind the Back'], ['Contact dos ou hanche', 'Tummy Whip, Side Whip, Back Whip']]],
    ['rev', 'Reverse whip', 'whip côté gauche', [['', 'Reverse Whip, Folded Reverse Whip, Reverse Whip with a Surprise Ending']]],
    ['whlong', 'Whip prolongé', 'ou interrompu', [['Prolongés', 'Extended Whip, Walkback Whip, Rock Whip, Double Tummy Whip, Spring Whip'], ['Interrompus', 'Half Whip, Surprise Whip, Whip Freeze, Catch and Return, Whip Pullback*']]],
    ['wrap', 'Enroulé', 'la follower s’enroule dans tes bras, puis repart', [['', 'Basket Whip (Cradle, Locked, Cuddle), Wrapped Whip, Wrap In – Wrap Out, Wrapping Side Pass*']]],
    ['b2b', 'Back to back', 'partenaires dos à dos', []],
    ['dip', 'Tombé', 'dips et drops', [['', 'Free Spin Dip']]],
    ['follow', 'Initiative follow', 'la follower propose ou mène', [['', 'Role-Reversed Sugar Push']]],
    ['spec', 'Figure spéciale', 'ce qui n’entre pas ailleurs', [['Le leader tourne aussi', 'Man’s Underarm Turn, Alternating Underarm Turn, Waist Drag'], ['Rotations longues', 'Rolling Turn, Barrel Roll*, Telespin*'], ['Autres', 'Lariat']]]
  ];
  const LAB = Object.fromEntries(T.map(t => [t[0], t[1]]));

  /* ---- proposition, d'après le type actuel et le nom (textes sans accents ni majuscules) ---- */
  const FAM = [
    ['whip', /\bwhips?\b|\bbasket|\bcradle|\bcuddle|\btexas|\bapache|\bhammerlock|\btummy|\bmatador|\btitanic|\bdishrag|\bwalk ?-?back|\bcatch and (return|release)/],
    ['dep', /\bstarter|\bthrow ?-?outs?\b|\bsend ?-?outs?\b|\bslingshot|^departs?\b/],
    ['tuck', /\btucks?\b/],
    ['spec', /\bbarrel|\btelespin|\brolling turn|\blariat|\bwaist drag|\bman.?s underarm|\balternating underarm/],
    ['push', /\bsugar\b|\bpush(es)?\b/],
    ['left', /\bleft side\b|\bleft pass|\bpasse?s? (a )?gauche|\bcote gauche|\bcut ?-?off|\binside turn|\btour interieur|\blsp\b|\bwrapping side/],
    ['right', /\bright side\b|\bright pass|\bpasse?s? (a )?droite|\bcote droit|\bunder ?-?arm|\bsous le bras|\brsp\b|\brolling off/]
  ];
  const B2B = /\bback ?-?(to|2) ?-?back|\bb2b\b|\bdos ?-?a ?-?dos\b/;   // prime sur le type actuel : un whip dos à dos va ici
  const INI = /\binitiative|\brole ?-?revers|\binversion des roles|\bfollow(er|euse)?s? (qui )?(initie|propose|decide|mene|guide)/;   // prime aussi
  const WRAP = /\bbasket|\bcradle|\bcuddle|\bsweetheart|\blocked whip|\bwrap|\benroul|\beventail|\bdans (les|mes|tes|ses) bras/;   // prime aussi
  const DIP = /\btombee?s?\b|\bdips?\b|\bdrops?\b/;
  // Catégories reconnues avant le type actuel, dans cet ordre
  const TOP = [['follow', INI], ['dip', DIP], ['b2b', B2B], ['wrap', WRAP]], tops = t => TOP.filter(([, r]) => r.test(t)).map(([k]) => k);
  const fams = t => FAM.filter(([, r]) => r.test(t)).map(([k]) => k);
  function whipKind(t, p) {
    if (/\breverse|\binverse|\bleft side whip|\bwhip (a )?gauche/.test(t)) return ['rev'];
    if (/\bextended|\bextension|\bprolong|\ballong|\betendu|\bwalk ?-?back|\brock\b|\bdouble tummy|\bspring|\bhalf\b|\bdemi ?-?whip|\bsurprise|\bfreeze|\bstop|\bpause|\bcatch and|\bpull ?-?back|\binterromp/.test(t)) return ['whlong'];
    if (/\btunnel|\bwindows?\b|\bhammerlock|\bmatador|\bshadow|\btitanic|\bdishrag|\btummy|\bventre|\bhanche|\btexas|\bapache|\bstraight|\bhead ?-?loop|\bside whip|\bback\b|\bdos\b|\bcrois|\bcross/.test(t)) return ['whpos'];
    if (p.beats === '10' || p.beats === '12') return ['whlong', `il est noté en ${p.beats} temps`];
    if (/crois/.test(t2(p.hold)) && /deux mains/.test(t2(p.hold))) return ['whpos', 'il part mains croisées'];
    return ['whip'];
  }
  let t2 = s => String(s || '').toLowerCase();
  function guess(p) {                       // -> { k, why } ; why = raison de vérifier
    const n = t2(p.name).trim(), t = t2(p.type).trim(), nf = fams(n), tf = fams(t)[0];
    let k = null, why = '';
    const top = tops(n + ' ' + t);
    if (top.length) {
      k = top[0];
      if (top[1]) why = `le nom évoque aussi « ${LAB[top[1]]} »`;
      const w = k === 'wrap' && (tf === 'whip' || nf.includes('whip')) && whipKind(n + ' ' + t, p)[0];
      if (w === 'rev' || w === 'whlong') why = `le nom ou la durée évoque aussi « ${LAB[w]} »`;
    }
    else if (/\b(sugar|same side) tuck/.test(n)) k = 'tuck';
    else if (tf) {
      k = tf;
      if (nf.length && !nf.includes(tf)) {
        if (tf === 'right' && /under/.test(t) && nf[0] === 'left') { k = 'left'; why = 'le nom évoque un tour côté gauche'; }
        else why = `le nom évoque plutôt « ${LAB[nf[0]]} »`;
      }
    } else if (nf.length) { k = nf[0]; if (nf.length > 1) why = `le nom évoque aussi « ${LAB[nf[1]]} »`; }
    else { const nt = t2(p.notes), xf = [...tops(nt), ...fams(nt)]; if (xf.length) { k = xf[0]; why = 'déduit de tes explications'; } }
    if (k === 'whip') { const [k2, w2] = whipKind(n + ' ' + t, p); k = k2; why = why || w2 || ''; }
    return { k, why };
  }

  /* ---- affichage ---- */
  let mine = {}, ready = false, tab = 'mes', only = false, last = null, html = '';
  if (window.WCSStore) WCSStore.ready.then(() => WCSStore.getMeta('classement')).then(v => { mine = v || {}; }).catch(() => { }).then(() => { ready = true; again(); });
  const again = () => { if (last && !$('#v-types').hidden) render(last); };
  const save = () => WCSStore.setMeta('classement', mine).catch(() => last.toast('Choix non enregistré : réessaie.'));

  function row(x) {
    const { esc } = last, p = x.p, same = x.k && t2(p.type).trim() === t2(LAB[x.k]);
    const old = p.type ? `Avant : ${esc(p.type)}${/^(spin|styling)$/.test(t2(p.type).trim()) ? ' (deviendrait une étiquette)' : ''}` : 'Avant : sans type';
    const meta = [x.mine ? 'Choisi par toi' : '', same ? 'Inchangé' : old].filter(Boolean).join(' · ');
    const chk = !x.mine && x.k && x.why ? `<span class="cm clw">À vérifier : ${esc(x.why)}</span>` : '';
    return `<div class="srow"><button class="crow" data-open="${esc(p.id)}"><span class="cb"><span class="cn">${esc(p.name)}</span><span class="cm">${meta}</span>${chk}</span></button><span class="clact">${chk ? `<button class="clb" data-clok="${esc(p.id)}" aria-label="Valider le type proposé pour ${esc(p.name)}">Valider</button>` : ''}<label class="clb">${x.k ? 'Changer' : 'Choisir'}<select data-clset="${esc(p.id)}" aria-label="Type de ${esc(p.name)}">${x.k ? '' : '<option value="" selected>Choisir un type</option>'}${T.map(t => `<option value="${t[0]}"${t[0] === x.k ? ' selected' : ''}>${esc(t[1])}</option>`).join('')}${x.mine ? '<option value="-">Revenir à la proposition</option>' : ''}</select></label></span></div>`;
  }
  function mesHTML() {
    const { passes, esc } = last;
    if (!passes.length) return '<p class="hint">Tes passes apparaîtront ici dès que tu en auras ajouté.</p>';
    const all = passes.map(p => { const m = mine[p.id]; return LAB[m] ? { p, k: m, why: '', mine: true } : { p, ...guess(p) }; }).sort((a, b) => a.p.name.localeCompare(b.p.name, 'fr', { numeric: true }));
    const todo = x => !x.k || (!x.mine && x.why), nTodo = all.filter(todo).length, chg = all.filter(x => x.k && t2(x.p.type).trim() !== t2(LAB[x.k])).length;
    if (!nTodo) only = false;
    const shown = only ? all.filter(todo) : all, by = k => shown.filter(x => x.k === k), pl = n => n > 1 ? 's' : '';
    const grp = (h, d, l) => `<h3 class="ghead"><span>${esc(h)}<small class="cld">${esc(d)}</small></span><span>${l.length}</span></h3>${l.map(row).join('')}`;
    const none = by(null), empty = T.filter(t => !all.some(x => x.k === t[0])).map(t => t[1]);
    return `<div class="resrow"><p class="rescount">${all.length} passe${pl(all.length)}, dont ${chg} qui change${chg > 1 ? 'nt' : ''} de type</p>${nTodo ? `<button class="chip sm${only ? ' on' : ''}" data-clonly aria-pressed="${only}">À vérifier <small>${nTodo}</small></button>` : ''}</div>
      <div class="list compact">${none.length ? grp('À classer', 'rien dans le nom ne permet de deviner', none) : ''}${T.map(t => { const l = by(t[0]); return l.length ? grp(t[1], t[2], l) : ''; }).join('')}</div>${empty.length && !only ? `<p class="hint">Types sans passe pour l’instant : ${empty.map(esc).join(', ')}.</p>` : ''}`;
  }
  const repHTML = () => T.map(t => `<section class="clcard"><h3>${last.esc(t[1])}</h3><p class="cld">${last.esc(t[2])}</p>${t[3].map(([g, l]) => `${g ? `<h4>${last.esc(g)}</h4>` : ''}<ul>${l.split(/, (?![^(]*\))/).map(x => `<li>${last.esc(x)}</li>`).join('')}</ul>`).join('') || '<p class="hint">Aucun nom dans les listes consultées.</p>'}</section>`).join('')
    + '<p class="hint">* Placement déduit du nom : la source ne décrit pas la passe. Noms tirés de Library of Dance, Rounddancing.net, West Coast Swing Online et UCWDC.</p>';
  function render(o) {
    last = o; if (o.norm) t2 = o.norm; if (!ready) return;
    document.querySelectorAll('#cl-seg button').forEach(b => { const on = b.dataset.cltab === tab; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    $('#cl-hint').textContent = tab === 'mes' ? 'Type proposé pour chacune de tes passes. C’est un essai : tes fiches ne sont pas modifiées, et tes corrections sont gardées ici.' : 'Les passes courantes, réparties dans les ' + T.length + ' types proposés.';
    const h = tab === 'mes' ? mesHTML() : repHTML(); if (h !== html) { html = h; $('#cl-body').innerHTML = h; }
  }
  $('#v-types').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !last) return; const d = b.dataset;
    if (d.cltab) { tab = d.cltab; render(last); scrollTo(0, 0); }
    else if (d.clonly !== undefined) { only = !only; render(last); }
    else if (d.clok) { const p = last.passes.find(x => x.id === d.clok); if (p) { mine[p.id] = guess(p).k; save(); render(last); } }
  });
  $('#v-types').addEventListener('change', e => {
    const id = e.target.dataset.clset, v = e.target.value; if (!id || !v) return;
    if (v === '-') delete mine[id]; else mine[id] = v;
    const p = last.passes.find(x => x.id === id); save(); render(last);
    last.toast(v === '-' ? 'Retour à la proposition' : `« ${p ? p.name : ''} » → ${LAB[v]}`);
  });
  window.WCSTypes = { render, guess };
})();
