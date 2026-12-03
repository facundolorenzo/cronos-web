/* Fábrica 3D de Cronos (Facu 3/12): las 4 oficinas juntas alrededor del núcleo-reloj,
   con los agentes como personajes que caminan, esquivan los escritorios y trabajan
   según los eventos REALES que manda el cable (tabla eventos de Supabase).
   Uso: Fab3D.mount(elemento) una vez · Fab3D.update(eventos) cada vez que llegan eventos. */
(function () {
  if (typeof THREE === 'undefined') return;
  var Fab3D = { mounted: false };
  window.Fab3D = Fab3D;

  var D = 5.9;
  var ZONAS = [
    { id: 'inc', room: 'incu', hora: '12', nombre: 'Incubación', c: 0x9B8CFF, x: -D, z: -D,
      ag: [['mateo', 'Mateo', 'Incubador'], ['harold', 'Harold', 'Mercado'], ['brian', 'Brian', 'Producto'], ['maya', 'Maya', 'UX'], ['jun', 'Jun', 'UI']] },
    { id: 'pla', room: 'plan', hora: '3', nombre: 'Planificación', c: 0xE0A64E, x: D, z: -D,
      ag: [['klaus', 'Klaus', 'Planificador'], ['claire', 'Claire', 'Versionadora']] },
    { id: 'con', room: 'const', hora: '6', nombre: 'Construcción', c: 0x35D29A, x: D, z: D,
      ag: [['marvin', 'Marvin', 'Coder frontend'], ['kevin', 'Kevin', 'Coder backend'], ['rajesh', 'Rajesh', 'Coder de datos'], ['margaret', 'Margaret', 'Verificadora'], ['olga', 'Olga', 'Verificadora de diseño'], ['agatha', 'Agatha', 'Verificadora']] },
    { id: 'cie', room: 'cierre', hora: '9', nombre: 'Cierre', c: 0x4FB8E8, x: -D, z: D,
      ag: [['igor', 'Igor', 'Seguridad'], ['tony', 'Tony', 'Salud'], ['entrega', 'Entrega', 'Arma el PR']] }
  ];
  var DESKS = [[-2.6, -1.7], [0, -1.7], [2.6, -1.7], [-2.6, 1.6], [0, 1.6], [2.6, 1.6]];
  var BUSY_MS = 12 * 60000;

  /* quién firmó el evento → qué personaje es (etapa = "Personaje · C-123") */
  function quien(e) {
    var who = String((e.etapa || '').split('·')[0] || '').trim().toLowerCase();
    var o = /c-(\d+)/i.exec(e.etapa || '');
    var n = o ? +o[1] : 0;
    if (/^marvin|coder-frontend|^front/.test(who)) return 'marvin';
    if (/^kevin|coder-backend|^back/.test(who)) return 'kevin';
    if (/^rajesh|coder-datos|^datos/.test(who)) return 'rajesh';
    if (/dise|^olga|^dis-/.test(who)) return 'olga';
    if (/^verific|^margaret|^agatha/.test(who)) return /agatha/.test(who) ? 'agatha' : /margaret/.test(who) ? 'margaret' : (n % 2 ? 'agatha' : 'margaret');
    if (/^klaus|planificador/.test(who)) return 'klaus';
    if (/^claire|versionador/.test(who)) return 'claire';
    if (/^igor|seguridad/.test(who)) return 'igor';
    if (/^tony|salud/.test(who)) return 'tony';
    if (/^pr\b|entrega/.test(who)) return 'entrega';
    if (/^mateo|incubador|director/.test(who)) return 'mateo';
    if (/^harold|mercado/.test(who)) return 'harold';
    if (/^brian|producto/.test(who)) return 'brian';
    if (/^maya|^ux/.test(who)) return 'maya';
    if (/^jun|^ui/.test(who)) return 'jun';
    return null;
  }

  var el, stage, labels, tipEl, renderer, scene, camera, controls, clock, raf = 0;
  var agentes = [], byKey = {}, pickables = [], signs = [], flows = [];
  var core, shell, glow, hubLight, rings, orbs, hand, handAng, pulse = 0;
  var seen = {}, firstLoad = true, hovered = null;

  function col(h) { return new THREE.Color(h); }
  function mix(a, b, t) { return col(a).lerp(col(b), t); }
  function hexCss(h) { return '#' + h.toString(16).padStart(6, '0'); }

  var CSS = '#fab3d{position:relative;width:100%;height:calc(100vh - 290px);min-height:520px;max-height:900px;border:1px solid var(--line);border-radius:18px;overflow:hidden;background:radial-gradient(ellipse at 50% 45%,#12191b 0%,#0A0C0D 72%);margin-bottom:22px}' +
    '#fab3d canvas{display:block;width:100%;height:100%;touch-action:none;cursor:grab}' +
    '#fab3d .f3-lab{position:absolute;inset:0;pointer-events:none}' +
    '#fab3d .f3-tag{position:absolute;transform:translate(-50%,-100%);font:600 10px/1 "Space Grotesk",sans-serif;color:#EAEEEC;padding:3px 6px;border-radius:4px;background:rgba(10,12,13,.72);border:1px solid var(--c);white-space:nowrap}' +
    '#fab3d .f3-tag.on{box-shadow:0 0 0 1px var(--c),0 0 10px var(--c)}' +
    '#fab3d .f3-tip{position:absolute;z-index:2;transform:translate(-50%,-155%);padding:7px 10px;background:#0d1011;border:1px solid var(--line);border-radius:6px;font-size:12px;white-space:nowrap;color:#EAEEEC}' +
    '#fab3d .f3-tip small{display:block;color:#868D8A;max-width:260px;white-space:normal}' +
    '#fab3d .f3-hint{position:absolute;left:12px;bottom:10px;font-size:11px;color:#868D8A}' +
    '@media(max-width:700px){#fab3d{height:62vh;min-height:380px}#fab3d .f3-tag{font-size:9px;padding:2px 4px}}';

  /* ---------- grilla para caminar sin atravesar muebles ---------- */
  var CELL = .25, ORG = -11, GN = 88, walk = new Uint8Array(GN * GN).fill(1), R = .3;
  function ci(x) { return Math.max(0, Math.min(GN - 1, Math.floor((x - ORG) / CELL))); }
  function cx(i) { return ORG + (i + .5) * CELL; }
  function block(x0, z0, x1, z1) { for (var i = ci(x0); i <= ci(x1); i++) for (var j = ci(z0); j <= ci(z1); j++) walk[j * GN + i] = 0; }
  function free(i, j) { return i >= 0 && j >= 0 && i < GN && j < GN && walk[j * GN + i] === 1; }
  function nearestFree(i, j) { if (free(i, j)) return [i, j]; for (var r = 1; r < 8; r++) for (var a = -r; a <= r; a++) { var c = [[i + a, j - r], [i + a, j + r], [i - r, j + a], [i + r, j + a]]; for (var k = 0; k < 4; k++) if (free(c[k][0], c[k][1])) return c[k]; } return [i, j]; }
  function los(a, b) { var d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(d / .08); for (var k = 0; k <= n; k++) { var x = a.x + (b.x - a.x) * k / n, z = a.z + (b.z - a.z) * k / n; if (!free(ci(x), ci(z))) return false; } return true; }
  function astar(from, to) {
    var s = nearestFree(ci(from.x), ci(from.z)), g0 = nearestFree(ci(to.x), ci(to.z));
    var S = s[1] * GN + s[0], G = g0[1] * GN + g0[0], gi = g0[0], gj = g0[1];
    var g = new Float32Array(GN * GN).fill(1e9), par = new Int32Array(GN * GN).fill(-1), closed = new Uint8Array(GN * GN), heap = [];
    function push(n, f) { heap.push([f, n]); var k = heap.length - 1; while (k > 0) { var p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; var t = heap[p]; heap[p] = heap[k]; heap[k] = t; k = p; } }
    function pop() { var top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; var k = 0; for (;;) { var l = 2 * k + 1, r = l + 1, m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; var t = heap[m]; heap[m] = heap[k]; heap[k] = t; k = m; } } return top; }
    function h(n) { var dx = Math.abs(n % GN - gi), dz = Math.abs(((n / GN) | 0) - gj); return Math.max(dx, dz) + .414 * Math.min(dx, dz); }
    g[S] = 0; push(S, h(S));
    while (heap.length) {
      var n = pop()[1]; if (closed[n]) continue; closed[n] = 1; if (n === G) break;
      var i = n % GN, j = (n / GN) | 0;
      for (var a = -1; a <= 1; a++) for (var b = -1; b <= 1; b++) {
        if (!a && !b) continue; var p = i + a, q = j + b; if (!free(p, q)) continue;
        if (a && b && (!free(i + a, j) || !free(i, j + b))) continue;
        var m = q * GN + p, ng = g[n] + (a && b ? 1.414 : 1); if (ng < g[m]) { g[m] = ng; par[m] = n; push(m, ng + h(m)); }
      }
    }
    var cells = []; for (var c = G; c !== -1 && c !== S; c = par[c]) cells.push(c); cells.reverse();
    var raw = cells.map(function (c) { return new THREE.Vector3(cx(c % GN), 0, cx((c / GN) | 0)); }); raw.push(to.clone());
    var out = [], cur = from.clone(), k = 0;
    while (k < raw.length) { var far = k; for (var m2 = raw.length - 1; m2 > k; m2--) { if (los(cur, raw[m2])) { far = m2; break; } } out.push(raw[far]); cur = raw[far]; k = far + 1; }
    return out;
  }
  function route(from, targets) { var pts = [], cur = from.clone(); targets.forEach(function (t) { pts.push.apply(pts, astar(cur, t)); cur = t.clone(); }); return pts; }
  function door(z) { return new THREE.Vector3(z.x * .42, 0, z.z * .42); }
  function hubPt(z) { return new THREE.Vector3(z.x * .235, 0, z.z * .235); }

  /* ---------- personajes ---------- */
  var SKIN = [0xE8C3A0, 0xC99572, 0x8D5A3B, 0xF1D2B6, 0xA9724E, 0xD8AE8A];
  var HAIR = [0x2b1d14, 0x121212, 0x6b4a2b, 0xc9a36b, 0x3a2a22, 0x8a8a8a];
  var pantsMat, shoeMat, deskMat, metal;
  function persona(z, i) {
    var k = i + z.id.charCodeAt(0);
    var root = new THREE.Group();
    var shirt = new THREE.MeshStandardMaterial({ color: mix(z.c, 0xffffff, .08), roughness: .6 });
    var skin = new THREE.MeshStandardMaterial({ color: SKIN[k % SKIN.length], roughness: .7 });
    var hairM = new THREE.MeshStandardMaterial({ color: HAIR[(k * 7) % HAIR.length], roughness: .9 });
    var hips = new THREE.Group(); hips.position.y = .5; root.add(hips);
    function leg(x) { var p = new THREE.Group(); p.position.x = x; var l = new THREE.Mesh(new THREE.BoxGeometry(.13, .44, .14), pantsMat); l.position.y = -.22; l.castShadow = true; p.add(l); var s = new THREE.Mesh(new THREE.BoxGeometry(.14, .07, .22), shoeMat); s.position.set(0, -.465, .04); p.add(s); hips.add(p); return p; }
    function arm(x) { var p = new THREE.Group(); p.position.set(x, .4, 0); var a = new THREE.Mesh(new THREE.BoxGeometry(.1, .36, .11), shirt); a.position.y = -.18; a.castShadow = true; p.add(a); var hd = new THREE.Mesh(new THREE.BoxGeometry(.09, .09, .09), skin); hd.position.y = -.4; p.add(hd); hips.add(p); return p; }
    var lL = leg(-.085), lR = leg(.085);
    var torso = new THREE.Mesh(new THREE.BoxGeometry(.36, .44, .2), shirt); torso.position.y = .22; torso.castShadow = true; hips.add(torso);
    var aL = arm(-.235), aR = arm(.235);
    var neck = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, .06, 8), skin); neck.position.y = .47; hips.add(neck);
    var headG = new THREE.Group(); headG.position.y = .61; hips.add(headG);
    var head = new THREE.Mesh(new THREE.SphereGeometry(.14, 18, 14), skin); head.castShadow = true; headG.add(head);
    var hair = new THREE.Mesh(new THREE.SphereGeometry(.15, 18, 10, 0, Math.PI * 2, 0, Math.PI * (k % 3 === 0 ? .62 : .5)), hairM); hair.rotation.x = -.35; hair.position.z = -.01; headG.add(hair);
    return { root: root, hips: hips, lL: lL, lR: lR, aL: aL, aR: aR, torso: torso, head: head, headG: headG };
  }
  function pose(A, mode, t, dt) {
    var P = A.P;
    if (mode === 'walk') {
      A.walk += dt * 9; var s = Math.sin(A.walk);
      P.lL.rotation.x = s * .6; P.lR.rotation.x = -s * .6; P.aL.rotation.x = -s * .5; P.aR.rotation.x = s * .5;
      P.hips.position.y = .5 + Math.abs(Math.cos(A.walk)) * .03; P.headG.rotation.x = 0;
    } else if (mode === 'type') {
      P.lL.rotation.x = P.lR.rotation.x = 0; P.hips.position.y = .5;
      P.aL.rotation.x = -1.15 + Math.sin(t * 16 + A.phase) * .07; P.aR.rotation.x = -1.15 + Math.sin(t * 16 + A.phase + 1.6) * .07;
      P.headG.rotation.x = .12 + Math.sin(t * 1.3 + A.phase) * .04;
    } else if (mode === 'talk') {
      P.lL.rotation.x = P.lR.rotation.x = 0; P.hips.position.y = .5;
      P.aL.rotation.x = 0; P.aR.rotation.x = -.7 + Math.sin(t * 5 + A.phase) * .35; P.headG.rotation.x = Math.sin(t * 3) * .05;
    } else {
      P.lL.rotation.x = P.lR.rotation.x = 0; P.aL.rotation.x = P.aR.rotation.x = 0;
      P.hips.position.y = .5 + Math.sin(t * 1.6 + A.phase) * .006; P.headG.rotation.x = .05;
    }
  }

  /* ---------- carteles de cada oficina ---------- */
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function fit(g, s, w) { s = String(s || ''); if (g.measureText(s).width <= w) return s; while (s.length > 3 && g.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; }
  function drawSign(z) {
    var g = z.sc.getContext('2d'), W = z.sc.width, H = z.sc.height, cc = hexCss(z.c);
    var trab = z.agents.filter(function (a) { return a.busy; }).length, mov = z.agents.filter(function (a) { return a.state !== 'work'; }).length, on = trab > 0;
    var key = trab + '/' + mov + '/' + z.est; if (z.lastSign === key) return; z.lastSign = key;
    g.clearRect(0, 0, W, H);
    rr(g, 4, 4, W - 8, H - 8, 26); g.fillStyle = 'rgba(10,13,14,.9)'; g.fill(); g.lineWidth = 4; g.strokeStyle = cc; g.globalAlpha = .75; g.stroke(); g.globalAlpha = 1;
    g.fillStyle = cc; g.beginPath(); g.arc(46, 58, 11, 0, 7); g.fill();
    g.textBaseline = 'middle';
    g.font = '700 46px "Space Grotesk",sans-serif'; g.fillStyle = '#EAEEEC'; g.fillText(z.nombre.toUpperCase(), 70, 60);
    g.font = '600 26px "Space Grotesk",sans-serif'; g.fillStyle = cc; var hr = '◷ ' + z.hora; g.fillText(hr, W - 36 - g.measureText(hr).width, 60);
    var lab = on ? '● TRABAJANDO' : '○ EN ESPERA'; g.font = '700 28px "Space Grotesk",sans-serif'; var lw = g.measureText(lab).width + 40;
    rr(g, 30, 104, lw, 52, 26); g.fillStyle = on ? 'rgba(53,210,154,.18)' : 'rgba(134,141,138,.16)'; g.fill();
    g.fillStyle = on ? '#5EEBAE' : '#9aa19e'; g.fillText(lab, 50, 131);
    g.font = '500 26px "Space Grotesk",sans-serif'; g.fillStyle = 'rgba(234,238,236,.85)'; g.fillText(fit(g, z.est, W - 60), 30, 196);
    g.font = '500 23px "JetBrains Mono",monospace'; g.fillStyle = '#868D8A'; g.fillText(z.ag.length + ' agentes · ' + trab + ' trabajando · ' + mov + ' moviéndose', 30, 244);
    z.stex.needsUpdate = true;
  }

  /* ---------- montar la escena ---------- */
  Fab3D.mount = function (host) {
    if (Fab3D.mounted || !host) return;
    Fab3D.mounted = true; el = host;
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    labels = document.createElement('div'); labels.className = 'f3-lab';
    tipEl = document.createElement('div'); tipEl.className = 'f3-tip'; tipEl.hidden = true; labels.appendChild(tipEl);
    var hint = document.createElement('div'); hint.className = 'f3-hint'; hint.textContent = 'Arrastrá para girar · rueda o pellizco para acercar · tocá un agente o un cartel';
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement); el.appendChild(labels); el.appendChild(hint);
    scene = new THREE.Scene();
    camera = new THREE.OrthographicCamera(-10, 10, 10, -10, .1, 200); camera.position.set(30, 30, 30); camera.lookAt(0, 0, 0);
    scene.add(new THREE.AmbientLight(0xbfd6d0, .55));
    var sun = new THREE.DirectionalLight(0xffffff, .75); sun.position.set(12, 22, 6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, near: 1, far: 60 }); scene.add(sun);
    hubLight = new THREE.PointLight(0x35D29A, 1.3, 16); hubLight.position.set(0, 3, 0); scene.add(hubLight);

    pantsMat = new THREE.MeshStandardMaterial({ color: 0x262c31, roughness: .85 });
    shoeMat = new THREE.MeshStandardMaterial({ color: 0x121517, roughness: .6 });
    deskMat = new THREE.MeshStandardMaterial({ color: 0x283033, roughness: .7 });
    metal = new THREE.MeshStandardMaterial({ color: 0x1b2225, metalness: .6, roughness: .35 });

    var base = new THREE.Mesh(new THREE.BoxGeometry(22.4, .8, 22.4), new THREE.MeshStandardMaterial({ color: 0x101415, roughness: .9 }));
    base.position.y = -.4; base.receiveShadow = true; scene.add(base);
    var be = new THREE.LineSegments(new THREE.EdgesGeometry(base.geometry), new THREE.LineBasicMaterial({ color: 0x35D29A, transparent: true, opacity: .25 })); be.position.copy(base.position); scene.add(be);

    ZONAS.forEach(function (z) {
      var g = new THREE.Group(); g.position.set(z.x, 0, z.z); scene.add(g);
      z.floorMat = new THREE.MeshStandardMaterial({ color: mix(0x14191b, z.c, .2), emissive: z.c, emissiveIntensity: .05, roughness: .85 });
      var floor = new THREE.Mesh(new THREE.BoxGeometry(9, .12, 9), z.floorMat); floor.position.y = .06; floor.receiveShadow = true; g.add(floor);
      var fe = new THREE.LineSegments(new THREE.EdgesGeometry(floor.geometry), new THREE.LineBasicMaterial({ color: z.c, transparent: true, opacity: .7 })); fe.position.copy(floor.position); g.add(fe);
      var grid = new THREE.GridHelper(9, 12, z.c, z.c); grid.material.transparent = true; grid.material.opacity = .07; grid.position.y = .125; g.add(grid);
      var sx = Math.sign(z.x), sz = Math.sign(z.z);
      var glass = new THREE.MeshStandardMaterial({ color: z.c, transparent: true, opacity: .1, emissive: z.c, emissiveIntensity: .15, side: THREE.DoubleSide });
      var w1 = new THREE.Mesh(new THREE.BoxGeometry(9, 1.1, .05), glass); w1.position.set(0, .67, sz * 4.5); g.add(w1);
      var w2 = new THREE.Mesh(new THREE.BoxGeometry(.05, 1.1, 9), glass); w2.position.set(sx * 4.5, .67, 0); g.add(w2);
      [w1, w2].forEach(function (w) { var e = new THREE.LineSegments(new THREE.EdgesGeometry(w.geometry), new THREE.LineBasicMaterial({ color: z.c, transparent: true, opacity: .55 })); e.position.copy(w.position); g.add(e); });
      var pot = new THREE.Mesh(new THREE.CylinderGeometry(.22, .18, .35, 12), deskMat); pot.position.set(sx * 3.9, .3, sz * 3.9); g.add(pot);
      var leaf = new THREE.Mesh(new THREE.ConeGeometry(.38, .95, 8), new THREE.MeshStandardMaterial({ color: 0x2f6b4f, roughness: .8 })); leaf.position.set(sx * 3.9, .95, sz * 3.9); leaf.castShadow = true; g.add(leaf);
      block(z.x + sx * 3.9 - .25 - R, z.z + sz * 3.9 - .25 - R, z.x + sx * 3.9 + .25 + R, z.z + sz * 3.9 + .25 + R);
      z.agents = []; z.est = 'En espera'; z.lastSign = '';
      z.ag.forEach(function (a, i) {
        var dx = DESKS[i][0], dz = DESKS[i][1];
        var desk = new THREE.Mesh(new THREE.BoxGeometry(1.5, .7, .7), deskMat); desk.position.set(dx, .47, dz); desk.castShadow = desk.receiveShadow = true; g.add(desk);
        block(z.x + dx - .75 - R, z.z + dz - .35 - R, z.x + dx + .75 + R, z.z + dz + .35 + R);
        var monMat = new THREE.MeshStandardMaterial({ color: 0x0b0f10, emissive: z.c, emissiveIntensity: .25 });
        var mon = new THREE.Mesh(new THREE.BoxGeometry(.95, .55, .05), monMat); mon.position.set(dx, 1.12, dz - .15); mon.castShadow = true; g.add(mon);
        var P = persona(z, i), ag = P.root;
        var ring = new THREE.Mesh(new THREE.RingGeometry(.34, .42, 32), new THREE.MeshBasicMaterial({ color: z.c, transparent: true, opacity: .6, side: THREE.DoubleSide }));
        ring.rotation.x = -Math.PI / 2; ring.position.y = .14; ag.add(ring);
        var dotMat = new THREE.MeshBasicMaterial({ color: 0x5d6663 });
        var dot = new THREE.Mesh(new THREE.SphereGeometry(.06, 10, 8), dotMat); dot.position.y = 1.42; ag.add(dot);
        var seat = new THREE.Vector3(z.x + dx, 0, z.z + dz + .85);
        ag.position.copy(seat); ag.rotation.y = Math.PI; scene.add(ag);
        var A = { key: a[0], name: a[1], rol: a[2], z: z, i: i, g: ag, P: P, dotMat: dotMat, monMat: monMat, seat: seat, state: 'work', t: 2 + Math.random() * 4, path: [], wait: 0, doing: 'en espera', target: null, phase: Math.random() * 6, walk: 0, busy: false, last: '' };
        [P.torso, P.head].forEach(function (m) { m.userData.agent = A; pickables.push(m); });
        var tag = document.createElement('div'); tag.className = 'f3-tag'; tag.style.setProperty('--c', hexCss(z.c)); tag.textContent = a[1]; labels.appendChild(tag); A.tag = tag;
        z.agents.push(A); agentes.push(A); byKey[a[0]] = A;
      });
    });
    for (var i = 0; i < GN; i++) for (var j = 0; j < GN; j++) { if (Math.abs(cx(i)) > 10.1 || Math.abs(cx(j)) > 10.1 || Math.hypot(cx(i), cx(j)) < 1.85) walk[j * GN + i] = 0; }

    /* núcleo-reloj */
    var plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.85, .36, 64), metal); plinth.position.y = .18; plinth.castShadow = plinth.receiveShadow = true; scene.add(plinth);
    var face = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.55, .02, 64), new THREE.MeshStandardMaterial({ color: 0x0e1416, emissive: 0x35D29A, emissiveIntensity: .06, roughness: .5 })); face.position.y = .37; scene.add(face);
    var rim = new THREE.Mesh(new THREE.TorusGeometry(1.7, .035, 8, 96), new THREE.MeshBasicMaterial({ color: 0x35D29A })); rim.rotation.x = Math.PI / 2; rim.position.y = .37; scene.add(rim);
    var a0 = Math.atan2(ZONAS[0].z, ZONAS[0].x);
    for (var k = 0; k < 12; k++) {
      var an = a0 + k * Math.PI / 6, big = k % 3 === 0;
      var tk = new THREE.Mesh(new THREE.BoxGeometry(big ? .34 : .16, .05, big ? .08 : .04), new THREE.MeshBasicMaterial({ color: big ? ZONAS[k / 3].c : 0x4d5a57 }));
      tk.position.set(Math.cos(an) * 1.36, .4, Math.sin(an) * 1.36); tk.rotation.y = -an; scene.add(tk);
    }
    hand = new THREE.Group(); hand.position.y = .42; scene.add(hand);
    var hb = new THREE.Mesh(new THREE.BoxGeometry(1.15, .05, .07), new THREE.MeshBasicMaterial({ color: 0x5EEBAE })); hb.position.x = .62; hand.add(hb);
    var ht = new THREE.Mesh(new THREE.ConeGeometry(.09, .22, 4), new THREE.MeshBasicMaterial({ color: 0x5EEBAE })); ht.rotation.z = -Math.PI / 2; ht.position.x = 1.25; hand.add(ht);
    hand.add(new THREE.Mesh(new THREE.CylinderGeometry(.13, .13, .08, 20), metal));
    handAng = Math.atan2(ZONAS[2].z, ZONAS[2].x);
    var gcol = new THREE.Mesh(new THREE.CylinderGeometry(.42, .5, 2.3, 32, 1, true), new THREE.MeshStandardMaterial({ color: 0x35D29A, transparent: true, opacity: .12, emissive: 0x35D29A, emissiveIntensity: .3, side: THREE.DoubleSide, depthWrite: false }));
    gcol.position.y = 1.55; scene.add(gcol);
    var capT = new THREE.Mesh(new THREE.TorusGeometry(.48, .04, 8, 48), metal); capT.rotation.x = Math.PI / 2; capT.position.y = 2.7; scene.add(capT);
    var capB = capT.clone(); capB.position.y = .42; scene.add(capB);
    core = new THREE.Group(); core.position.set(0, 3.1, 0); scene.add(core);
    var N = 420, pts = new Float32Array(N * 3);
    for (var q = 0; q < N; q++) { var y = 1 - (q / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = q * 2.39996; pts[q * 3] = Math.cos(th) * r * 1.15; pts[q * 3 + 1] = y * 1.15; pts[q * 3 + 2] = Math.sin(th) * r * 1.15; }
    var pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    shell = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0x5EEBAE, size: .06, transparent: true, opacity: .85 })); core.add(shell);
    core.add(new THREE.Mesh(new THREE.SphereGeometry(.42, 24, 18), new THREE.MeshBasicMaterial({ color: 0x8FF5CB })));
    var gc = document.createElement('canvas'); gc.width = gc.height = 128; var gx = gc.getContext('2d'), rg = gx.createRadialGradient(64, 64, 0, 64, 64, 64);
    rg.addColorStop(0, 'rgba(94,235,174,.85)'); rg.addColorStop(.35, 'rgba(53,210,154,.3)'); rg.addColorStop(1, 'rgba(53,210,154,0)'); gx.fillStyle = rg; gx.fillRect(0, 0, 128, 128);
    glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(gc), transparent: true, depthWrite: false })); glow.scale.set(4.2, 4.2, 1); core.add(glow);
    rings = [0x35D29A, 0x5EEBAE, 0x2fa57c].map(function (c, k2) { var m = new THREE.Mesh(new THREE.TorusGeometry(1.45 + k2 * .18, .025, 8, 96), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .75 })); m.rotation.set(Math.PI / 2 + k2 * .5, k2 * .9, 0); core.add(m); return m; });
    orbs = [0, 1, 2].map(function () { var o = new THREE.Mesh(new THREE.SphereGeometry(.07, 10, 8), new THREE.MeshBasicMaterial({ color: 0xBDFCE2 })); core.add(o); return o; });

    /* flujo entre oficinas */
    function arc(a, b, color, speed) {
      var p0 = new THREE.Vector3(a[0], .4, a[1]), p2 = new THREE.Vector3(b[0], .4, b[1]), p1 = p0.clone().add(p2).multiplyScalar(.5); p1.y = 5.2;
      var curve = new THREE.QuadraticBezierCurve3(p0, p1, p2);
      var line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(60)), new THREE.LineDashedMaterial({ color: color, dashSize: .25, gapSize: .2, transparent: true, opacity: .45 }));
      line.computeLineDistances(); scene.add(line);
      var pk = new THREE.Mesh(new THREE.SphereGeometry(.13, 12, 10), new THREE.MeshBasicMaterial({ color: color })); scene.add(pk);
      flows.push({ curve: curve, pk: pk, t: Math.random(), speed: speed });
    }
    for (var f = 0; f < 4; f++) { var za = ZONAS[f], zb = ZONAS[(f + 1) % 4]; arc([za.x * .75, za.z * .75], [zb.x * .75, zb.z * .75], za.c, .1); }
    ZONAS.forEach(function (z) { arc([z.x * .55, z.z * .55], [0, 0], z.c, .15); });

    /* carteles */
    ZONAS.forEach(function (z) {
      z.sc = document.createElement('canvas'); z.sc.width = 760; z.sc.height = 280;
      z.stex = new THREE.CanvasTexture(z.sc); z.stex.anisotropy = 4;
      var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: z.stex, transparent: true, depthTest: false }));
      sp.scale.set(7.2, 7.2 * 280 / 760, 1); sp.position.set(z.x * 1.62, 1.3, z.z * 1.62); sp.renderOrder = 10; sp.userData.zona = z; scene.add(sp); signs.push(sp);
      drawSign(z);
    });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { ZONAS.forEach(function (z) { z.lastSign = ''; drawSign(z); }); });

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enablePan = false; controls.enableDamping = true; controls.dampingFactor = .08;
    controls.minPolarAngle = .55; controls.maxPolarAngle = 1.15; controls.minZoom = .7; controls.maxZoom = 2.4;

    var ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), downAt = null;
    function pick(e, click) {
      var r = renderer.domElement.getBoundingClientRect();
      mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(mouse, camera);
      var hit = ray.intersectObjects(pickables)[0];
      hovered = hit ? hit.object.userData.agent : (click ? null : hovered && e.type === 'pointermove' ? null : hovered);
      if (click && !hit) { var s = ray.intersectObjects(signs)[0]; if (s && typeof window.fabRoom === 'function') window.fabRoom(s.object.userData.zona.room); }
    }
    renderer.domElement.addEventListener('pointermove', function (e) { pick(e, false); });
    renderer.domElement.addEventListener('pointerdown', function (e) { downAt = [e.clientX, e.clientY]; });
    renderer.domElement.addEventListener('pointerup', function (e) { if (downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 6) pick(e, true); downAt = null; });

    if (window.ResizeObserver) new ResizeObserver(resize).observe(el); else window.addEventListener('resize', resize);
    resize();
    clock = new THREE.Clock();
    loop();
    if (Fab3D._pend) Fab3D.update(Fab3D._pend);
  };

  function resize() {
    var w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
    var half = w < 640 ? 16 : 12, asp = w / h, hh = asp < 1 ? half / asp * .62 : half;
    camera.left = -hh * asp; camera.right = hh * asp; camera.top = hh; camera.bottom = -hh; camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  /* ---------- comportamiento ---------- */
  function go(A, targets, then, txt, o) { A.state = 'walk'; A.path = route(A.g.position, targets); A.then = then; A.doing = txt; A.target = o || null; A.stuck = 0; }
  function back(A) { A.state = 'walk'; A.path = route(A.g.position, A.then === 'deliver' ? [door(A.z), A.seat.clone()] : [A.seat.clone()]); A.then = 'home'; A.doing = 'vuelve a su escritorio'; A.stuck = 0; }
  function sitDoing(A) { return A.busy ? (A.last ? 'trabajando · ' + A.last : 'trabajando en su escritorio') : 'en espera'; }
  function visitPt(o) { return o.seat.clone().add(new THREE.Vector3(.6, 0, .2)); }
  function blocked(A, dx, dz, d) { for (var k = 0; k < agentes.length; k++) { var o = agentes[k]; if (o === A) continue; var ox = o.g.position.x - A.g.position.x, oz = o.g.position.z - A.g.position.z, od = Math.hypot(ox, oz); if (od < .5 && (ox * dx + oz * dz) / (d * od || 1) > .6) return true; } return false; }
  function idleNext(A) {
    // sin eventos nuevos: los que trabajan a veces se levantan a hablar con un compañero; los que esperan se quedan
    var others = A.z.agents.filter(function (o) { return o !== A && o.busy; });
    if (A.busy && others.length && Math.random() < .18) { var o = others[Math.floor(Math.random() * others.length)]; go(A, [visitPt(o)], 'talk', 'va a hablar con ' + o.name, o); return; }
    A.state = 'work'; A.t = 4 + Math.random() * 6; A.doing = sitDoing(A);
  }
  /* un evento real dispara un movimiento: el coder le lleva la orden a la verificadora, el resto entrega al núcleo */
  function react(A, e) {
    if (A.state === 'walk') return;
    var o = /C-\d+/i.exec(e.etapa || ''), ord = o ? o[0].toUpperCase() : '';
    if (/^(marvin|kevin|rajesh)$/.test(A.key)) {
      var ver = byKey[{ marvin: 'margaret', kevin: 'agatha', rajesh: 'margaret' }[A.key]];
      go(A, [visitPt(ver)], 'talk', 'le lleva ' + (ord || 'su orden') + ' a ' + ver.name, ver); return;
    }
    go(A, [door(A.z), hubPt(A.z)], 'deliver', 'lleva ' + (ord ? 'el resultado de ' + ord : 'su aviso') + ' al núcleo');
  }

  Fab3D.update = function (evs) {
    if (!Fab3D.mounted) { Fab3D._pend = evs; return; }
    evs = (evs || []).slice().sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); });
    var now = Date.now(), lastBy = {};
    evs.forEach(function (e) { var k = quien(e); if (k && !lastBy[k]) lastBy[k] = e; });
    agentes.forEach(function (A) {
      var e = lastBy[A.key];
      A.busy = !!(e && now - new Date(e.created_at).getTime() < BUSY_MS);
      A.last = e ? String(e.mensaje || '').replace(/\s+/g, ' ').slice(0, 70) : '';
      if (A.state === 'work') A.doing = sitDoing(A);
    });
    // zonas: qué está haciendo cada oficina
    var d = null; try { d = typeof window._ahoraDatos === 'function' ? window._ahoraDatos() : null; } catch (x) { }
    ZONAS.forEach(function (z) {
      var busy = z.agents.filter(function (a) { return a.busy; });
      var recent = z.agents.map(function (a) { return lastBy[a.key]; }).filter(Boolean).sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); })[0];
      if (z.id === 'con' && d && d.activo && d.tit) z.est = d.tit;
      else if (busy.length && recent) z.est = busy[0].name + ': ' + String(recent.mensaje || '').replace(/\s+/g, ' ');
      else z.est = recent ? 'En espera · último aviso ' + (typeof window._evAgo === 'function' ? window._evAgo(recent.created_at) : '') : 'En espera · sin avisos';
    });
    // eventos nuevos → movimiento
    evs.slice(0, 40).forEach(function (e) {
      var id = e.id || (e.created_at + e.etapa); if (seen[id]) return; seen[id] = 1;
      if (firstLoad) return;
      var k = quien(e); if (k && byKey[k]) { react(byKey[k], e); if (/terminado|aprobado/.test(e.estado || '')) pulse = 1; }
    });
    firstLoad = false;
  };

  /* ---------- loop (solo cuando la Fábrica está a la vista) ---------- */
  var v3 = new THREE.Vector3();
  function project(p) { v3.copy(p).project(camera); return [(v3.x + 1) / 2 * el.clientWidth, (-v3.y + 1) / 2 * el.clientHeight]; }
  function loop() {
    raf = requestAnimationFrame(loop);
    if (!el.offsetParent || document.hidden) { clock.getDelta(); return; }
    var dt = Math.min(clock.getDelta(), .05), t = clock.elapsedTime;
    agentes.forEach(function (A) {
      if (A.state === 'work') {
        A.t -= dt; pose(A, A.busy ? 'type' : 'idle', t, dt);
        A.monMat.emissiveIntensity = A.busy ? .65 + Math.sin(t * 14 + A.phase) * .18 : .18;
        A.dotMat.color.setHex(A.busy ? 0x35D29A : 0x5d6663);
        A.tag.classList.toggle('on', A.busy);
        if (A.t <= 0) idleNext(A);
      } else if (A.state === 'walk') {
        A.dotMat.color.setHex(0xE0A64E); A.tag.classList.add('on');
        var tgt = A.path[0];
        if (!tgt) { A.state = 'work'; A.t = 3; return; }
        var dx = tgt.x - A.g.position.x, dz = tgt.z - A.g.position.z, dd = Math.hypot(dx, dz);
        if (dd < .05) {
          A.path.shift();
          if (!A.path.length) {
            if (A.then === 'home') { A.g.rotation.y = Math.PI; A.state = 'work'; A.t = 3 + Math.random() * 5; A.doing = sitDoing(A); }
            else { A.state = 'wait'; A.wait = A.then === 'deliver' ? 1.2 : 2.4; if (A.then === 'deliver') pulse = 1; if (A.target) A.g.rotation.y = Math.atan2(A.target.g.position.x - A.g.position.x, A.target.g.position.z - A.g.position.z); }
          }
        } else if (blocked(A, dx, dz, dd) && (A.stuck += dt) < 1.5) { pose(A, 'idle', t, dt); }
        else { var s = Math.min(dd, 1.8 * dt); A.g.position.x += dx / dd * s; A.g.position.z += dz / dd * s; A.g.rotation.y = Math.atan2(dx, dz); pose(A, 'walk', t, dt); }
      } else if (A.state === 'wait') {
        A.wait -= dt; pose(A, A.target ? 'talk' : 'idle', t, dt);
        if (A.wait <= 0) back(A);
      }
    });
    flows.forEach(function (f) { f.t = (f.t + dt * f.speed) % 1; f.pk.position.copy(f.curve.getPoint(f.t)); });
    shell.rotation.y += dt * .35; shell.rotation.x = Math.sin(t * .3) * .2;
    rings.forEach(function (r, k) { r.rotation.x += dt * (.25 + k * .12); r.rotation.y += dt * (.18 - k * .07); });
    orbs.forEach(function (o, k) { var a = t * (.9 + k * .35) + k * 2.1; o.position.set(Math.cos(a) * (1.5 + k * .18), Math.sin(a * 1.3) * .5, Math.sin(a) * (1.5 + k * .18)); });
    // la aguja apunta a la oficina con más gente trabajando
    var best = null, bn = 0;
    ZONAS.forEach(function (z) { var n = z.agents.filter(function (a) { return a.busy; }).length; if (n > bn) { bn = n; best = z; } });
    if (best) { var target = Math.atan2(best.z, best.x), diff = Math.atan2(Math.sin(target - handAng), Math.cos(target - handAng)); handAng += diff * Math.min(1, dt * 1.5); }
    hand.rotation.y = -handAng;
    pulse = Math.max(0, pulse - dt * 1.4);
    var sc = 1 + pulse * .18 + Math.sin(t * 2) * .02; core.scale.set(sc, sc, sc); glow.material.opacity = .75 + pulse * .25;
    hubLight.intensity = 1.2 + pulse * 1.2; core.position.y = 3.1 + Math.sin(t * 1.2) * .12;
    ZONAS.forEach(function (z) {
      drawSign(z);
      var on = z.agents.some(function (a) { return a.busy; });
      z.floorMat.emissiveIntensity = on ? .06 + (.5 + .5 * Math.sin(t * 2.2 + z.x)) * .07 : .03;
    });
    controls.update();
    renderer.render(scene, camera);
    agentes.forEach(function (A) { var p = project(A.g.position.clone().setY(1.62)); A.tag.style.left = p[0] + 'px'; A.tag.style.top = p[1] + 'px'; });
    if (hovered) {
      var p = project(hovered.g.position.clone().setY(1.4));
      tipEl.hidden = false; tipEl.style.left = p[0] + 'px'; tipEl.style.top = p[1] + 'px';
      tipEl.innerHTML = '<b>' + hovered.name + '</b> · ' + hovered.rol + '<small>' + String(hovered.doing).replace(/[<>&]/g, '') + '</small>';
    } else tipEl.hidden = true;
  }
})();
