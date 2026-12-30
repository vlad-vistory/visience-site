import * as THREE from 'three';
import { GLTFLoader } from './lib/GLTFLoader.js';
import { DRACOLoader } from './lib/DRACOLoader.js';
import { RGBELoader } from './lib/RGBELoader.js';

// Lumina e coaptă în Blender (difuz direct + indirect) și codată în WebP pe 8 biți:
// valoare = sRGB(L / S_LM). Three.js o înmulțește cu albedo / π, de aici π · S_LM.
const S_LM = 4.0;
const CONFIG = await fetch('date/config.json', { cache: 'no-store' }).then(r => r.json()).catch(() => ({}));
const V = '?v=' + (CONFIG.versiune ?? 1);
const EXPUNERE = Math.pow(2, CONFIG.expunere ?? 3.7);
const INALTIME_OCHI = 1.6;
// ?vedere=x,z,înălțime,dx,dz,dy,fov_orizontal: cadru fix, fără interfață, pentru comparații cu randările din Blender
const VEDERE = (new URLSearchParams(location.search).get('vedere') || '').split(',').map(Number);
const FIX = VEDERE.length === 7 && VEDERE.every(Number.isFinite) ? VEDERE : null;
const RAZA = 0.22;
const VITEZA = 1.5;

// Camerele, în coordonatele planului (metri; x spre dreapta, y în jos pe plan = z în scenă)
const CAMERE = [
  { id: 'hol', nume: 'Hol', mp: '3,78 mp', dr: [[-0.42, 1.75, 1.37, 3.48]], poz: [0.85, 2.30], priv: [2.6, 7.5] },
  { id: 'living', nume: 'Living cu bucătărie', mp: '27,83 mp', dr: [[0.33, 3.48, 3.16, 6.01], [0.33, 6.01, 6.21, 9.79]], poz: [1.25, 5.3], priv: [5.8, 8.6] },
  { id: 'dormitor', nume: 'Dormitor', mp: '12,34 mp', dr: [[1.53, 0.81, 5.61, 3.94]], poz: [4.75, 3.17], priv: [2.9, 1.1] },
  { id: 'baie', nume: 'Baie', mp: '4,54 mp', dr: [[3.33, 4.11, 6.20, 5.84]], poz: [3.80, 5.30], priv: [6.1, 4.6] },
  { id: 'balcon', nume: 'Balcon', mp: '6,92 mp', dr: [[6.53, 6.08, 8.39, 9.57]], poz: [6.95, 8.85], priv: [8.4, 7.2] },
];
const PODELE = [...CAMERE.flatMap(c => c.dr), [2.23, 3.94, 3.01, 4.10], [3.16, 4.95, 3.33, 5.72], [6.21, 8.29, 6.53, 9.08]];
// grupul de lumină → mediul pentru reflexii
const MEDIU = { g_living: 'living', g_pardoseala: 'living', g_tavan: 'living', g_pereti_a: 'living', g_balcon: 'living',
  g_dormitor: 'dormitor', g_pereti_b: 'dormitor', g_baie: 'baie', g_hol: 'hol', g_sticla: 'living' };

// fără lumină „de mediu” difuză pe suprafețele care au deja lumina coaptă
THREE.ShaderChunk.lights_fragment_maps = THREE.ShaderChunk.lights_fragment_maps.replace(
  'iblIrradiance += getIBLIrradiance( geometryNormal );',
  '#ifndef USE_LIGHTMAP\n\t\tiblIrradiance += getIBLIrradiance( geometryNormal );\n\t\t#endif');

// AgX ca în Blender, plus contrastul și saturația din „look”-ul scenei (Medium High Contrast)
const LOOK = CONFIG.look ?? { contrast: 0, sat: 1 };
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `vec3 CustomToneMapping( vec3 color ) {
    vec3 p = pow( max( AgXToneMapping( color ), 0.0 ), vec3( 1.0 / 2.2 ) );
    p = mix( p, p * p * ( 3.0 - 2.0 * p ), ${Number(LOOK.contrast).toFixed(3)} );
    float l = dot( p, vec3( 0.2126, 0.7152, 0.0722 ) );
    p = clamp( mix( vec3( l ), p, ${Number(LOOK.sat).toFixed(3)} ), 0.0, 1.0 );
    return pow( p, vec3( 2.2 ) );
  }`);

const $ = id => document.getElementById(id);
const canvas = $('scena');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
// rezoluția se adaptează: dacă un cadru durează prea mult, randăm cu mai puțini pixeli
let rezolutie = Math.min(window.devicePixelRatio, 1.5);
renderer.setPixelRatio(rezolutie);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.CustomToneMapping;
renderer.toneMappingExposure = EXPUNERE;
const scena = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 1000);
camera.rotation.order = 'YXZ';
const pmrem = new THREE.PMREMGenerator(renderer);

// ---------------------------------------------------------------- încărcare cu progres
const progres = {};
function arataProgres() {
  const v = Object.values(progres);
  const p = v.length ? v.reduce((a, b) => a + b.l, 0) / Math.max(1, v.reduce((a, b) => a + b.t, 0)) : 0;
  const pr = Math.round(Math.min(1, p) * 100);
  $('progres').style.width = pr + '%';
  $('stare').textContent = pr < 100 ? `Se încarcă apartamentul… ${pr} %` : 'Se pregătește lumina…';
}
function urmareste(nume, total) {
  progres[nume] = { l: 0, t: total };
  return e => { progres[nume].l = e.loaded; if (e.total) progres[nume].t = e.total; arataProgres(); };
}

const draco = new DRACOLoader().setDecoderPath('lib/draco/');
const gltfLoader = new GLTFLoader().setDRACOLoader(draco);
const texLoader = new THREE.TextureLoader();
const hdrLoader = new RGBELoader();

function incarcaTextura(url, marime) {
  return new Promise((ok, nu) => texLoader.load(url, ok, urmareste(url, marime), nu));
}
function incarcaMediu(nume) {
  return new Promise(ok => hdrLoader.load(`date/env-${nume}.hdr${V}`, t => {
    t.mapping = THREE.EquirectangularReflectionMapping;
    const env = pmrem.fromEquirectangular(t).texture;
    t.dispose();
    ok(env);
  }, urmareste(`env-${nume}`, 400000), () => ok(null)));
}

const [gltf, cer, ...medii] = await Promise.all([
  new Promise((ok, nu) => gltfLoader.load('date/ap13.glb' + V, ok, urmareste('glb', 8e6), nu)),
  incarcaTextura('date/cer.jpg' + V, 1.5e6).catch(() => null),
  ...['living', 'dormitor', 'baie', 'hol'].map(incarcaMediu),
]);
const MEDII = { living: medii[0], dormitor: medii[1], baie: medii[2], hol: medii[3] };

// ---------------------------------------------------------------- scena
const GRUPURI = ['g_tavan', 'g_balcon', 'g_living', 'g_baie', 'g_dormitor', 'g_hol', 'g_pereti_a', 'g_pereti_b', 'g_pardoseala', 'g_sticla'];
const harti = {};
// culoarea coaptă pe același UV ca lumina; materialele cu textură proprie (parchet, marmură) n-o folosesc
const culori = {};
const anizo0 = renderer.capabilities.getMaxAnisotropy();
await Promise.all(GRUPURI.filter(g => g !== 'g_sticla').flatMap(g => [
  incarcaTextura(`date/lm/${g.slice(2)}.webp${V}`, 1.5e6).catch(() => null).then(t => {
    if (!t) return;
    t.flipY = false;
    t.colorSpace = THREE.SRGBColorSpace;
    t.channel = 1;
    harti[g] = t;
  }),
  incarcaTextura(`date/alb/${g.slice(2)}.webp${V}`, 2e6).catch(() => null).then(t => {
    if (!t) return;
    t.flipY = false;
    t.colorSpace = THREE.SRGBColorSpace;
    t.channel = 1;
    t.anisotropy = anizo0;
    culori[g] = t;
  }),
]));
const privTex = await incarcaTextura('date/priveliste.jpg' + V, 1e6).catch(() => null);
if (privTex) { privTex.flipY = false; privTex.colorSpace = THREE.SRGBColorSpace; }
const priveliste = new THREE.MeshBasicMaterial({ map: privTex, toneMapped: false, color: new THREE.Color().setScalar(CONFIG.priveliste ?? 1) });

const anizo = renderer.capabilities.getMaxAnisotropy();
const grupDe = o => { while (o && !GRUPURI.includes(o.name)) o = o.parent; return o ? o.name : null; };
const sticla = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.10, envMapIntensity: 1.2, depthWrite: false });
// geamul mat din baie e luminat din spate de cer: îl desenăm ca suprafață luminoasă, nu ca material umbrit
const sticlaMata = new THREE.MeshBasicMaterial({ color: 0xe4e8e7, transparent: true, opacity: 0.93, depthWrite: false, toneMapped: false });

const copii = new Map();
gltf.scene.traverse(o => {
  if (!o.isMesh) return;
  const g = grupDe(o);
  const mats = Array.isArray(o.material) ? o.material : [o.material];
  const noi = mats.map(m0 => {
    const n = (m0.name || '').replace(/\.\d+$/, '');
    if (n === 'sticla') return sticla;
    if (n === 'sticla_mata' || n === 'sticla_mata_baie') return sticlaMata;
    if (n === 'munte_geam') return priveliste;
    // același material apare în mai multe grupuri, fiecare cu harta lui de lumină
    const cheie = g + '|' + m0.uuid;
    if (copii.has(cheie)) return copii.get(cheie);
    const m = m0.clone();
    copii.set(cheie, m);
    if (harti[g]) {
      m.lightMap = harti[g];
      m.lightMapIntensity = Math.PI * S_LM;
    }
    if (culori[g] && !m0.userData.textura_proprie) {
      m.map = culori[g];
      m.color.setRGB(1, 1, 1);
    }
    // ?arata=lumina sau ?arata=culoare: doar una dintre hărțile coapte, pentru verificări
    const arata = new URLSearchParams(location.search).get('arata');
    if (arata === 'lumina') { m.map = null; m.color.setRGB(0.8, 0.8, 0.8); }
    if (arata === 'culoare') return new THREE.MeshBasicMaterial({ map: m.map, color: m.color, side: m.side });
    m.envMap = MEDII[MEDIU[g]] || null;
    m.envMapIntensity = 1.0;
    if (m.map) m.map.anisotropy = anizo;
    if (n === 'perdea') { m.transparent = true; m.opacity = 0.8; m.depthWrite = false; m.side = THREE.DoubleSide; }
    // voalul lasă lumina să treacă, deci culoarea lui coaptă iese prea închisă: îl facem alb, semitransparent
    if (n === 'voal') { m.map = null; m.color.setRGB(0.95, 0.94, 0.92); m.transparent = true; m.opacity = 0.6; m.depthWrite = false; m.side = THREE.DoubleSide; }
    if (n === 'bec') { m.emissive = new THREE.Color(0xfff1df); m.emissiveIntensity = 0.12; }
    return m;
  });
  o.material = Array.isArray(o.material) ? noi : noi[0];
  if (noi.some(m => m === sticla || m === sticlaMata || m.transparent)) o.renderOrder = 2;
});
scena.add(gltf.scene);

if (cer) {
  // un JPG sRGB ca fundal nu mai trece prin tone mapping, deci arată exact ca în randarea din Blender
  cer.colorSpace = THREE.SRGBColorSpace;
  cer.mapping = THREE.EquirectangularReflectionMapping;
  scena.background = cer;
  scena.backgroundRotation.y = CONFIG.cer_rotatie ?? 0;
}

// ---------------------------------------------------------------- coliziuni și podele pentru clic
const COL = (await fetch('date/coliziuni.json' + V).then(r => r.json())).dreptunghiuri;
function loveste(x, z) {
  for (const [x0, y0, x1, y1] of COL) {
    if (x > x0 - RAZA && x < x1 + RAZA && z > y0 - RAZA && z < y1 + RAZA) return true;
  }
  return false;
}
const pePodea = (x, z) => PODELE.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && z >= y0 && z <= y1);
function locLiber(x, z) {
  if (!loveste(x, z)) return [x, z];
  for (let r = 0.05; r < 1.5; r += 0.05) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
      const nx = x + Math.cos(a) * r, nz = z + Math.sin(a) * r;
      if (pePodea(nx, nz) && !loveste(nx, nz)) return [nx, nz];
    }
  }
  return [x, z];
}

const tinte = new THREE.Group();
const podele = [];
const invizibil = new THREE.MeshBasicMaterial({ visible: false });
for (const [x0, y0, x1, y1] of PODELE) {
  const p = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), invizibil);
  p.rotation.x = -Math.PI / 2;
  p.position.set((x0 + x1) / 2, 0.01, (y0 + y1) / 2);
  tinte.add(p);
  podele.push(p);
}
scena.add(tinte);

const inel = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.2, 48),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, toneMapped: false, depthWrite: false }));
inel.rotation.x = -Math.PI / 2;
inel.visible = false;
inel.renderOrder = 3;
scena.add(inel);

// ---------------------------------------------------------------- mers
const eu = { x: 0, z: 0, yaw: 0, pitch: 0, tinta: null };
function priveste(px, pz) { eu.yaw = Math.atan2(-(px - eu.x), -(pz - eu.z)); eu.pitch = -0.05; }
function mergiIn(cam) {
  [eu.x, eu.z] = locLiber(...cam.poz);
  priveste(...cam.priv);
  eu.tinta = null;
  deRandat = true;
}
function muta(dx, dz) {
  let m = false;
  if (!loveste(eu.x + dx, eu.z)) { eu.x += dx; m = true; }
  if (!loveste(eu.x, eu.z + dz)) { eu.z += dz; m = true; }
  return m;
}

const taste = new Set();
addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('button')) return;
  taste.add(e.code);
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', e => taste.delete(e.code));
addEventListener('blur', () => taste.clear());

const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function tintaLa(cx, cy) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const podea = ray.intersectObjects(podele, false)[0];
  const obiect = ray.intersectObject(gltf.scene, true)[0];
  if (podea && (!obiect || podea.distance <= obiect.distance + 0.05)) return podea.point;
  if (obiect) {
    // clic pe mobilă sau perete: mergi până aproape de el
    const p = obiect.point.clone().addScaledVector(ray.ray.direction, -0.45);
    if (pePodea(p.x, p.z)) return p;
  }
  return null;
}
let ultimaPlutire = 0;

let apasat = null;
canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId);
  apasat = { x: e.clientX, y: e.clientY, mers: 0, tip: e.pointerType };
  canvas.classList.add('trage');
});
canvas.addEventListener('pointermove', e => {
  if (apasat) {
    const dx = e.clientX - apasat.x, dy = e.clientY - apasat.y;
    apasat.mers += Math.abs(dx) + Math.abs(dy);
    const s = apasat.tip === 'touch' ? 0.0055 : 0.0042;
    eu.yaw += dx * s;
    eu.pitch = Math.max(-1.2, Math.min(1.2, eu.pitch + dy * s));
    apasat.x = e.clientX; apasat.y = e.clientY;
    inel.visible = false;
    deRandat = true;
  } else if (e.pointerType === 'mouse' && performance.now() - ultimaPlutire > 90) {
    ultimaPlutire = performance.now();
    const p = tintaLa(e.clientX, e.clientY);
    inel.visible = !!p;
    if (p) inel.position.set(p.x, 0.015, p.z);
    deRandat = true;
  }
});
canvas.addEventListener('pointerup', e => {
  if (apasat && apasat.mers < 8) {
    const p = tintaLa(e.clientX, e.clientY);
    if (p) { eu.tinta = { x: p.x, z: p.z, blocat: 0 }; inel.visible = true; inel.position.set(p.x, 0.015, p.z); }
  }
  apasat = null;
  canvas.classList.remove('trage');
});
canvas.addEventListener('pointercancel', () => { apasat = null; canvas.classList.remove('trage'); });

// joystick: înainte-înapoi și pași laterali; privirea rămâne pe degetul celălalt
const joy = { x: 0, y: 0, id: null };
const jEl = $('joystick'), jBut = jEl.querySelector('span');
function joyMisca(e) {
  const r = jEl.getBoundingClientRect(), raza = r.width / 2, max = raza - 20;
  let dx = e.clientX - (r.left + raza), dy = e.clientY - (r.top + raza);
  const d = Math.hypot(dx, dy);
  if (d > max) { dx *= max / d; dy *= max / d; }
  jBut.style.transform = `translate(${dx}px, ${dy}px)`;
  joy.x = dx / max; joy.y = -dy / max;
  deRandat = true;
}
function joyLasa(e) {
  if (e.pointerId !== joy.id) return;
  joy.id = null; joy.x = joy.y = 0;
  jEl.classList.remove('activ');
  jBut.style.transform = '';
}
jEl.addEventListener('pointerdown', e => {
  e.preventDefault();
  jEl.setPointerCapture(e.pointerId);
  joy.id = e.pointerId;
  jEl.classList.add('activ');
  eu.tinta = null; inel.visible = false;
  joyMisca(e);
});
jEl.addEventListener('pointermove', e => { if (e.pointerId === joy.id) joyMisca(e); });
jEl.addEventListener('pointerup', joyLasa);
jEl.addEventListener('pointercancel', joyLasa);
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  camera.fov = Math.max(40, Math.min(85, camera.fov + Math.sign(e.deltaY) * 4));
  camera.updateProjectionMatrix();
  deRandat = true;
}, { passive: false });

// ---------------------------------------------------------------- plan
const svg = $('plan-svg');
const NS = 'http://www.w3.org/2000/svg';
const el = (tip, atr) => { const n = document.createElementNS(NS, tip); for (const k in atr) n.setAttribute(k, atr[k]); return n; };
// planul randat de sus, cu mobila, sub zonele pe care se dă clic
const PL = await fetch('date/plan.json' + V).then(r => r.json()).catch(() => null);
if (PL) {
  svg.setAttribute('viewBox', `${PL.cx - PL.latura / 2 + 0.6} ${PL.cy - PL.latura / 2 + 0.1} ${PL.latura - 1.0} ${PL.latura - 0.2}`);
  svg.append(el('image', { href: 'date/plan-mic.webp' + V, x: PL.cx - PL.latura / 2, y: PL.cy - PL.latura / 2, width: PL.latura, height: PL.latura }));
  svg.classList.add('randat');
}
for (const c of CAMERE) {
  const g = el('g', { 'data-id': c.id });
  for (const [x0, y0, x1, y1] of c.dr) g.append(el('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, class: 'camera' }));
  const [a, b, cc, d] = c.dr[c.dr.length - 1];
  const t = el('text', { x: (a + cc) / 2, y: (b + d) / 2 + 0.1 });
  t.textContent = c.id === 'living' ? 'Living' : c.nume;
  g.append(t);
  g.addEventListener('click', () => mergiIn(c));
  g.style.cursor = 'pointer';
  svg.append(g);
}
const con = el('path', { class: 'con' });
const punct = el('circle', { r: 0.16, class: 'eu' });
svg.append(con, punct);

// ---------------------------------------------------------------- interfață
let cameraCurenta = null;
function actualizeazaEticheta() {
  const c = CAMERE.find(c => c.dr.some(([x0, y0, x1, y1]) => eu.x >= x0 && eu.x <= x1 && eu.z >= y0 && eu.z <= y1));
  if (c && c !== cameraCurenta) {
    cameraCurenta = c;
    $('camera-nume').textContent = c.nume;
    $('camera-mp').textContent = c.mp;
    svg.querySelectorAll('.camera').forEach(r => r.classList.toggle('aici', r.parentNode.dataset.id === c.id));
  }
  punct.setAttribute('cx', eu.x);
  punct.setAttribute('cy', eu.z);
  const a = -eu.yaw - Math.PI / 2, d = 1.1, w = 0.55;
  const p1 = [eu.x + Math.cos(a - w) * d, eu.z + Math.sin(a - w) * d];
  const p2 = [eu.x + Math.cos(a + w) * d, eu.z + Math.sin(a + w) * d];
  con.setAttribute('d', `M${eu.x} ${eu.z}L${p1[0]} ${p1[1]}L${p2[0]} ${p2[1]}Z`);
}

$('b-plan').addEventListener('click', e => {
  const ascuns = $('plan').hidden = !$('plan').hidden;
  e.currentTarget.setAttribute('aria-pressed', String(!ascuns));
});
$('b-ajutor').addEventListener('click', () => { $('ajutor').hidden = false; });
$('b-am-inteles').addEventListener('click', () => { $('ajutor').hidden = true; try { localStorage.setItem('tur-ajutor', '1'); } catch { } });
$('b-ecran').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => { });
});

function redimensioneaza() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = FIX ? 2 * Math.atan(Math.tan(FIX[6] * Math.PI / 360) * h / w) * 180 / Math.PI : (w < h ? 80 : 70);
  camera.updateProjectionMatrix();
  deRandat = true;
}
let deRandat = true;
addEventListener('resize', redimensioneaza);
redimensioneaza();

// ---------------------------------------------------------------- bucla
let cadreLente = 0, cadreRapide = 0;
function masoara(tRandare, dt) {
  // dt mare la fiecare cadru = placa video nu ține pasul
  if (dt > 0.045) cadreLente++; else if (dt < 0.02) cadreRapide++;
  if (cadreLente > 12 && rezolutie > 0.6) {
    rezolutie = Math.max(0.6, rezolutie - 0.2);
    renderer.setPixelRatio(rezolutie); redimensioneaza();
    cadreLente = cadreRapide = 0;
  } else if (cadreRapide > 240 && rezolutie < Math.min(window.devicePixelRatio, 1.5)) {
    rezolutie = Math.min(Math.min(window.devicePixelRatio, 1.5), rezolutie + 0.1);
    renderer.setPixelRatio(rezolutie); redimensioneaza();
    cadreLente = cadreRapide = 0;
  }
}

const ceas = new THREE.Clock();
function cadru() {
  const dt = Math.min(0.05, ceas.getDelta());
  const prag = v => Math.abs(v) < 0.12 ? 0 : v;
  const fata = (taste.has('KeyW') || taste.has('ArrowUp') ? 1 : 0) - (taste.has('KeyS') || taste.has('ArrowDown') ? 1 : 0) + prag(joy.y);
  const lat = (taste.has('KeyD') ? 1 : 0) - (taste.has('KeyA') ? 1 : 0) + prag(joy.x) * 0.7;
  const rot = (taste.has('ArrowLeft') ? 1 : 0) - (taste.has('ArrowRight') ? 1 : 0);
  if (rot) { eu.yaw += rot * 1.6 * dt; deRandat = true; }
  if (fata || lat) {
    eu.tinta = null; inel.visible = false;
    const v = VITEZA * (taste.has('ShiftLeft') || taste.has('ShiftRight') ? 1.8 : 1) * dt;
    const sx = -Math.sin(eu.yaw), sz = -Math.cos(eu.yaw);
    const n = Math.hypot(fata, lat), f = Math.min(1, n) / n;
    muta((sx * fata - sz * lat) * f * v, (sz * fata + sx * lat) * f * v);
    deRandat = true;
  } else if (eu.tinta) {
    const dx = eu.tinta.x - eu.x, dz = eu.tinta.z - eu.z, d = Math.hypot(dx, dz);
    if (d < 0.05) { eu.tinta = null; inel.visible = false; }
    else {
      const v = Math.min(d, VITEZA * dt * Math.min(1, 0.4 + d));
      const x0 = eu.x, z0 = eu.z;
      muta(dx / d * v, dz / d * v);
      if (Math.hypot(eu.x - x0, eu.z - z0) < v * 0.2 && ++eu.tinta.blocat > 8) { eu.tinta = null; inel.visible = false; }
    }
    deRandat = true;
  }
  if (deRandat) {
    camera.position.set(eu.x, FIX ? FIX[2] : INALTIME_OCHI, eu.z);
    camera.rotation.set(eu.pitch, eu.yaw, 0);
    const t0 = performance.now();
    renderer.render(scena, camera);
    masoara(performance.now() - t0, dt);
    actualizeazaEticheta();
    deRandat = false;
  }
  requestAnimationFrame(cadru);
}

// pentru verificări din consolă
window.tur = { eu, renderer, camera, scena, reda: () => { deRandat = true; } };

mergiIn(CAMERE[1]);
if (FIX) {
  [eu.x, eu.z] = FIX;
  eu.yaw = Math.atan2(-FIX[3], -FIX[4]);
  eu.pitch = Math.asin(Math.max(-1, Math.min(1, FIX[5])));
  redimensioneaza();
}
renderer.compile(scena, camera);
$('incarcare').classList.add('gata');
setTimeout(() => { $('incarcare').hidden = true; }, 700);
if (FIX) { $('incarcare').hidden = true; document.body.dataset.gata = '1'; }
else ['eticheta', 'butoane', 'plan', 'joystick'].forEach(id => { $(id).hidden = false; });
let vazut = false;
try { vazut = localStorage.getItem('tur-ajutor') === '1'; } catch { }
if (!vazut && !FIX) $('ajutor').hidden = false;
cadru();
