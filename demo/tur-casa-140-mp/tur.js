import * as THREE from './lib/three.module.min.js';
import { GLTFLoader } from './lib/GLTFLoader.js';
import { DRACOLoader } from './lib/DRACOLoader.js';
import { CAMERE, CASA, GRUP_ENV, CUTII, EXPUNERI, OGLINZI, DIRECTII, POARTA, TRASEU } from './camere.js';

const Q = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const E = 3.15;                                      // cota etajului
const OCHI = 1.62;
const INCADRAT = parent !== window;                    // turul e deschis în pagina site-ului
const TEL = matchMedia('(pointer: coarse)').matches || innerWidth < 760;
const MIC = Q.has('mic') ? Q.get('mic') !== '0' : TEL || (navigator.deviceMemory || 8) <= 4;
// ?vedere=x,y,z,spre x,y,z,lentila: cadru fix pentru comparația cu randările Cycles (coordonate de plan, z în sus)
const FIX = (Q.get('vedere') || '').split(',').map(Number);
let CADRU_FIX = FIX.length === 7 && FIX.every(Number.isFinite) ? FIX : null;
const V = '?v=' + (await fetch('date/versiune.json', { cache: 'no-store' }).then(r => r.json()).then(j => j.v).catch(() => 1));

// ---------------------------------------------------------------- randare
const canvas = $('scena');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const DPR = Math.min(window.devicePixelRatio || 1, TEL ? 2 : 1.75);
let rez = Math.min(DPR, TEL ? 1.5 : 1.75);
renderer.setPixelRatio(rez);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.CustomToneMapping;
const LOOK = { c: +(Q.get('c') ?? .53), s: +(Q.get('s') ?? .93) };
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `vec3 CustomToneMapping( vec3 color ) {
    vec3 p = pow( max( AgXToneMapping( color ), 0.0 ), vec3( 1.0 / 2.2 ) );
    p = mix( p, p * p * ( 3.0 - 2.0 * p ), ${LOOK.c.toFixed(3)} );
    float l = dot( p, vec3( 0.2126, 0.7152, 0.0722 ) );
    p = clamp( mix( vec3( l ), p, ${LOOK.s.toFixed(3)} ), 0.0, 1.0 );
    return pow( p, vec3( 2.2 ) );
  }`);
const scena = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, 1, .06, 700);
camera.rotation.order = 'YXZ';
const pmrem = new THREE.PMREMGenerator(renderer);
const ANIZO = Math.min(8, renderer.capabilities.getMaxAnisotropy());

// ---------------------------------------------------------------- încărcare cu progres
const incarcat = {};
let gataPrima = false;
function progres(n, l, t) {
  if (gataPrima) return;
  incarcat[n] = [l, t];
  const v = Object.values(incarcat), p = v.reduce((a, b) => a + b[0], 0) / v.reduce((a, b) => a + b[1], 1);
  const pr = progres.m = Math.max(progres.m || 0, Math.round(clamp(p, 0, 1) * 100));
  $('bara').style.transform = `scaleX(${pr / 100})`;
  $('procent').textContent = pr + ' %';
}
async function ia(url, marime, tip = 'blob') {
  if (marime) progres(url, 0, marime);
  for (let k = 0; ; k++) {                             // o legătură slabă mai primește două încercări
    try {
      const r = await fetch(url + V);
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      let b;
      if (marime > 2e6 && r.body) {                     // fișierul mare își arată progresul pe bucăți
        const c = r.body.getReader(), l = []; let n = 0;
        for (;;) { const { done, value } = await c.read(); if (done) break; l.push(value); n += value.length; progres(url, Math.min(n, marime), marime); }
        b = await new Blob(l)[tip]();
      } else b = await r[tip]();
      if (marime) progres(url, marime, marime);
      return b;
    } catch (e) { if (k > 1) throw e; await new Promise(f => setTimeout(f, 500 * (k + 1))); }
  }
}
async function textura(url, { srgb = true, rosu = false, rep = 0, marime = 0, mip = true } = {}) {
  const bmp = await createImageBitmap(await ia(url, marime), { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const t = new THREE.Texture(bmp);
  t.flipY = false;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (rosu) t.format = THREE.RedFormat;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.setScalar(rep); t.anisotropy = ANIZO; }
  t.generateMipmaps = mip; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.needsUpdate = true;
  t.onUpdate = () => { bmp.close?.(); t.onUpdate = null; };
  return t;
}

const [HARTI, MATERIALE] = await Promise.all([ia('date/harti.json', 0, 'json'), ia('date/materiale.json', 0, 'json')]);
const draco = new DRACOLoader().setDecoderPath('lib/draco/').preload();
const incarcaCasa = ia('date/casa.glb', 7.1e6, 'arrayBuffer').then(b => new GLTFLoader().setDRACOLoader(draco).parseAsync(b, ''));

// ---------------------------------------------------------------- lumina: ziua și lămpile, pe fiecare cameră
const AFARA = new Set(['ext', 'curte', 'departe', 'terasa', 'verde']);
const U = { taie: { value: 99 }, aproape: { value: 0 }, ceata: { value: new THREE.Color(1, 1, 1) }, soare: { value: new THREE.Color() }, soareDir: { value: new THREE.Vector3(.80, .62, .42).normalize() }, voal: { value: new THREE.Color() } };
const GL = 2 ** 1.3;                                 // expunerea de seară din Cycles
const GR = {};
function grupLumina(g) {
  if (GR[g]) return GR[g];
  const h = HARTI.grupuri[g] || {}, ex = 2 ** (EXPUNERI[g] ?? (AFARA.has(g) ? .3 : 2.3));
  const af = AFARA.has(g);
  return GR[g] = { nume: g, af, zi: h.zi || 1, lampi: h.lampi || [1, 1, 1], rgb: !!h.rgb, medZi: h.medie_zi || .3, medLampi: h.medie_lampi || .3, gz: ex, ld: af && g !== 'terasa' ? .10 : Math.min(1.15, .55 * ex / GL),
    kZi: { value: 0 }, kLamp: { value: new THREE.Vector3() }, med: { value: 1 }, dir: { value: new THREE.Vector3(...(DIRECTII[g] || [0, .3, 0])) } };
}
let seara = 0, tinta = 0;                            // 0 = zi, 1 = seară
let eInauntru = false;
let umbra = 0;                                        // 1 = ești pe terasă: ochiul se obișnuiește cu umbra, iar curtea și fațada par mai luminoase
const laUmbra = () => mod === 'mers' && cameraAcum?.id === 'terasa' ? 1 : 0;
function aplicaLumina() {
  const t = seara * seara * (3 - 2 * seara);
  for (const G of Object.values(GR)) {
    const cadru = G.af ? (eInauntru ? mix(.85, 1, t) : mix(G.nume === 'terasa' ? 1 : 1 + .93 * umbra, 1.35, t)) : (eInauntru ? 1 : mix(.55, 1, t));
    const ld = G.nume === 'ext' ? mix(G.ld, (GR.terasa?.ld ?? G.ld) / 1.93, umbra) : G.ld;   // aplicele de pe fațadă
    const z = G.gz * (1 - t) * cadru, l = GL * mix(ld, 1, t) * cadru;
    G.z = G.gz * (1 - t); G.l = GL * mix(ld, 1, t); G.cadru = cadru; G.led = l;
    G.kZi.value = Math.PI * G.zi * z;
    G.kLamp.value.set(...G.lampi).multiplyScalar(Math.PI * l);
    G.med.value = Math.PI * (G.medZi * z + G.medLampi * l);
  }
  for (const e of Object.values(ENV)) for (const m of e.mat) if (!geamuri.includes(m)) m.envMapIntensity = GR[e.g]?.cadru ?? 1;
  const f = eInauntru ? mix(.85, 1, t) : mix(1 + .93 * umbra, 1.15, t);
  U.soare.value.setRGB(5.2, 4.95, 4.45).multiplyScalar((1 - t) * 1.2 * f);
  U.ceata.value.setRGB(mix(.305, .046, t), mix(.356, .061, t), mix(.314, .078, t)).multiplyScalar(f);
  U.voal.value.setRGB(mix(.86, .30, t), mix(.87, .25, t), mix(.88, .20, t));
  for (const m of LEDURI) { const G = GR[m.userData.g], a = G ? G.led : GL * t; m.color.copy(m.userData.c).multiplyScalar(Math.min(m.userData.e * a, 9)); }
  cerMat.uniforms.t.value = t; cerMat.uniforms.f.value = f;
}

// ---------------------------------------------------------------- panorama fiecărei camere → reflexii
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
  uniforms: { a: { value: null }, b: { value: null }, ka: { value: 1 }, kb: { value: 1 } }, depthTest: false, depthWrite: false, toneMapped: false,
  vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  // panorama din Blender are centrul spre curtea din spate; three.js îl pune la un sfert de imagine
  fragmentShader: 'varying vec2 u; uniform sampler2D a, b; uniform float ka, kb; void main(){ vec2 p = vec2(fract(u.x + .25), 1. - u.y); vec3 x = texture2D(a, p).rgb, y = texture2D(b, p).rgb; gl_FragColor = vec4(x * x * ka + y * y * kb, 1.); }' }));
quad.frustumCulled = false;
const quadScena = new THREE.Scene().add(quad), quadCam = new THREE.Camera();
const ENV = {};
function compuneEnv(n) {
  const e = ENV[n]; if (!e || !e.a) return;
  const G = grupLumina(e.g), q = quad.material.uniforms;
  q.a.value = e.a; q.b.value = e.b; q.ka.value = e.sa * G.z; q.kb.value = e.sb * G.l;
  const rt = renderer.getRenderTarget();
  renderer.setRenderTarget(e.rt); renderer.render(quadScena, quadCam); renderer.setRenderTarget(rt);
  e.pm = pmrem.fromEquirectangular(e.rt.texture, e.pm || null);
  if (!e.pus) { e.pus = 1; for (const m of e.mat) { m.envMap = e.pm.texture; m.needsUpdate = true; } }
}
function env(n) {
  return ENV[n] ??= { nume: n, mat: [], g: { afara: 'curte' }[n] || n, rt: new THREE.WebGLRenderTarget(512, 256, { type: THREE.HalfFloatType, depthBuffer: false }) };
}
for (const e of ['living', 'afara']) env(e);
for (const e of Object.values(ENV)) e.rt.texture.mapping = THREE.EquirectangularReflectionMapping;
async function incarcaEnv(n) {
  const e = env(n); e.rt.texture.mapping = THREE.EquirectangularReflectionMapping;
  const [a, b] = await Promise.all(['zi', 'lampi'].map(k => textura(`date/env/${n}_${k}.webp`, { srgb: false, mip: false })));
  for (const t of [a, b]) t.wrapS = THREE.RepeatWrapping;
  Object.assign(e, { a, b, sa: HARTI.env[`${n}_zi`], sb: HARTI.env[`${n}_lampi`] });
  compuneEnv(n); cere();
}

// ---------------------------------------------------------------- cerul
const cerMat = new THREE.ShaderMaterial({
  uniforms: { zi: { value: null }, sr: { value: null }, t: { value: 0 }, f: { value: 1 }, ceata: U.ceata }, side: THREE.BackSide, depthTest: false, depthWrite: false, toneMapped: false,
  vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; }',
  fragmentShader: `varying vec3 d; uniform sampler2D zi, sr; uniform float t, f; uniform vec3 ceata;
    void main(){ vec3 n = normalize(d); vec2 u = vec2(atan(n.z, n.x) * .15915494 + .5, .5 - asin(clamp(n.y, -1., 1.)) * .31830989);
      vec2 dx = dFdx(u), dy = dFdy(u); dx.x -= floor(dx.x + .5); dy.x -= floor(dy.x + .5);
      gl_FragColor = vec4(mix(textureGrad(zi, u, dx, dy).rgb, textureGrad(sr, u, dx, dy).rgb, t) * f, 1.);
      gl_FragColor.rgb = mix(ceata, gl_FragColor.rgb, smoothstep(-.012, .030, n.y));
      #include <colorspace_fragment>
    }` });
const cerul = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), cerMat);
cerul.renderOrder = -10; cerul.frustumCulled = false; scena.add(cerul);

// ---------------------------------------------------------------- materiale
const LEDURI = [];
const TEX = {};
const texM = (n, s, opt) => TEX[n + '|' + s] ??= textura(`date/${MIC ? 'tex-mic' : 'tex'}/${n}.webp`, { rep: s ? 1 / s : 1, marime: 25e4, ...opt });
const lin = h => new THREE.Color(h);
const ENV_PARS = THREE.ShaderChunk.envmap_physical_pars_fragment.replace('reflectVec = inverseTransformDirection( reflectVec, viewMatrix );', `reflectVec = inverseTransformDirection( reflectVec, viewMatrix );
    #ifdef CUTIE
      vec3 wd = normalize( reflectVec );
      vec3 r1 = ( cMax - vPL ) / wd, r2 = ( cMin - vPL ) / wd, rm = max( r1, r2 );
      float dc = max( min( min( rm.x, rm.y ), rm.z ), .05 );
      reflectVec = vPL + wd * dc - cPoz;
    #endif`);
function modifica(m, o) {
  const G = grupLumina(o.g), C = CUTII[o.env];
  m.defines = { ...m.defines, ...(C ? { CUTIE: 1 } : {}), ...(o.taie ? { TAIE: 1 } : {}), ...(o.lampi ? { LAMPI: 1 } : {}), ...(G.rgb ? { LAMPI_RGB: 1 } : {}), ...(o.frunza ? { FRUNZA: 1 } : {}), ...(o.ceata ? { CEATA: 1 } : {}), ...(o.geam ? { GEAM: 1 } : {}), ...(m.metalness > .9 ? { METAL: 1 } : {}) };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uTaie: U.taie, uAproape: U.aproape, uCeata: U.ceata, uSoare: U.soare, uSoareDir: U.soareDir, lmLampi: { value: o.lampi || null }, kZi: G.kZi, kLamp: G.kLamp, uMed: G.med, uDir: G.dir, uRefl: { value: o.refl ?? 1 },
      cMin: m.userData.cMin = { value: C ? new THREE.Vector3(...C[0]) : null }, cMax: m.userData.cMax = { value: C ? new THREE.Vector3(...C[1]) : null }, cPoz: m.userData.cPoz = { value: C ? new THREE.Vector3(...C[2]) : null } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPL;').replace('#include <project_vertex>', '#include <project_vertex>\nvPL = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vPL; uniform float uTaie, kZi, uMed, uAproape, uRefl; uniform vec3 kLamp, uDir, cMin, cMax, cPoz, uCeata, uSoare, uSoareDir; uniform sampler2D lmLampi; float ocl = 1.0;`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        #ifdef TAIE
          if ( vPL.y > uTaie ) discard;
        #endif
        #ifdef CEATA
          // vecinii dintre cameră și casă se retrag, ca să nu acopere casa când o rotești
          if ( uAproape > 0.0 && vPL.y > -.35 && ( vPL.x < -6.2 || vPL.x > 15.7 || vPL.z < -11.2 || vPL.z > 16.0 ) ) {
            float pr = fract( 52.9829189 * fract( dot( floor( gl_FragCoord.xy ), vec2( .06711056, .00583715 ) ) ) );
            if ( length( vPL - cameraPosition ) < uAproape * ( .70 + .30 * pr ) ) discard;
          }
        #endif`)
      .replace('#include <envmap_physical_pars_fragment>', ENV_PARS)
      .replace('#include <lights_fragment_maps>', `
        #ifdef USE_LIGHTMAP
          vec3 lz = texture2D( lightMap, vLightMapUv ).rgb * kZi;
          #ifdef LAMPI
            #ifdef LAMPI_RGB
              lz += texture2D( lmLampi, vLightMapUv ).rgb * kLamp;
            #else
              float ll = texture2D( lmLampi, vLightMapUv ).r; lz += ll * ll * kLamp;
            #endif
          #endif
          #ifdef USE_NORMALMAP
            lz *= clamp( 1.0 + 1.25 * dot( normal - nonPerturbedNormal, ( viewMatrix * vec4( uDir, 0.0 ) ).xyz ), 0.35, 1.7 );
          #endif
          irradiance += lz;
          #ifdef METAL
            ocl = .85;                                       // pe metal nu se coace lumină difuză
          #else
            ocl = clamp( sqrt( dot( lz, vec3( .3, .6, .1 ) ) / uMed * 1.1 ), .15, 1.0 );
          #endif
        #else
          #ifdef USE_ENVMAP
            iblIrradiance += getIBLIrradiance( geometryNormal );
          #endif
          #ifdef FRUNZA
            float fs = dot( geometryNormal, ( viewMatrix * vec4( uSoareDir, 0.0 ) ).xyz );
            // ghivecele de sub acoperișul terasei stau la umbră
            float ub = step( 1.7, vPL.x ) * step( vPL.x, 10.8 ) * step( -3.9, vPL.z ) * step( vPL.z, .1 ) * step( vPL.y, 3.0 );
            iblIrradiance = iblIrradiance * mix( .62, .42, ub ) + uSoare * ( 1.0 - .92 * ub ) * ( .30 * max( fs, 0.0 ) + .15 * max( - fs, 0.0 ) + .02 );
          #endif
        #endif
        #ifdef USE_ENVMAP
          radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) * ocl;
        #endif`)
      .replace('#include <opaque_fragment>', `
        #ifdef GEAM
          outgoingLight = mix( vec3( dot( outgoingLight, vec3( .3, .6, .1 ) ) ), outgoingLight, .35 ) * uRefl;   // reflexia din sticlă, aproape fără culoare
        #endif
        #include <opaque_fragment>`)
      .replace('#include <tonemapping_fragment>', `#include <tonemapping_fragment>
        #ifdef CEATA
          float dc = max( length( vPL - cameraPosition ) - 22.0, 0.0 ) / 105.0; gl_FragColor.rgb = mix( gl_FragColor.rgb, uCeata, 1.0 - exp( - dc * dc ) );
        #endif`);
    if (o.geam) s.fragmentShader = s.fragmentShader.replace('#include <premultiplied_alpha_fragment>', '');
  };
  m.customProgramCacheKey = () => 'hv' + JSON.stringify(m.defines);
  if (o.env) env(o.env).mat.push(m);
  return m;
}
function taieSimplu(m, pliuri = false) {
  m.onBeforeCompile = s => {
    s.uniforms.uTaie = U.taie; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vY;').replace('#include <project_vertex>', '#include <project_vertex>\nvY = ( modelMatrix * vec4( transformed, 1.0 ) ).y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vY; uniform float uTaie;').replace('#include <clipping_planes_fragment>', 'if ( vY > uTaie ) discard;');
    if (pliuri) {                                      // perdeaua subțire e mai deasă acolo unde pliul se vede din lateral
      s.vertexShader = s.vertexShader.replace('varying float vY;', 'varying float vY; varying vec3 vNP, vVP;').replace('vY = (', 'vNP = normalMatrix * normal; vVP = mvPosition.xyz;\nvY = (');
      s.fragmentShader = s.fragmentShader.replace('varying float vY;', 'varying float vY; varying vec3 vNP, vVP;')
        .replace('#include <opaque_fragment>', 'float fata = max( abs( dot( normalize( vNP ), normalize( vVP ) ) ), .16 );\noutgoingLight *= .80 + .24 * fata; diffuseColor.a = 1.0 - pow( 1.0 - opacity, 1.0 / fata );\n#include <opaque_fragment>');
    }
  };
  m.customProgramCacheKey = () => pliuri ? 'taie-pliuri' : 'taie';
}
const CACHE = new Map(), ASTEAPTA = [];
const geamuri = [], oglinzi = [];
function material(nume, g, areLm) {
  const ch = nume + '|' + g + '|' + areLm;
  if (CACHE.has(ch)) return CACHE.get(ch);
  const d = MATERIALE[nume] || { c: '#ff00ff' };
  const baza = g.replace('__x', ''), ev = GRUP_ENV[baza] || baza, taie = !['verde', 'curte', 'departe'].includes(baza);
  let m;
  if (d.k === 'led') {
    m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: nume === 'bec' });   // becul se desenează după sticla fumurie din jurul lui
    m.userData = { g: baza, c: lin(d.c), e: d.e }; LEDURI.push(m);
    taieSimplu(m);
    grupLumina(baza);
  } else if (d.k === 'voal') {
    m = new THREE.MeshBasicMaterial({ transparent: true, opacity: .40, side: THREE.DoubleSide, depthWrite: false });
    m.color = U.voal.value; m.forceSinglePass = true; taieSimplu(m, true);
  } else if (d.k === 'sticla') {
    const fum = nume === 'sticla_fum';
    m = new THREE.MeshStandardMaterial({ color: fum ? 0x1a1512 : 0x000000, roughness: .03, metalness: 0, transparent: true, opacity: fum ? .45 : .05, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
    modifica(m, { g: 'living', env: 'afara', taie: true, geam: true, refl: nume === 'sticla' ? 1 : .6 });
    geamuri.push(m);
  } else if (d.k === 'oglinda') {
    m = new THREE.MeshStandardMaterial({ color: lin(d.c), roughness: .02, metalness: 1 });
    modifica(m, { g: baza, env: ev, taie });
    m.userData.oglinda = baza;
  } else {
    m = new THREE.MeshStandardMaterial({ color: lin(d.c), roughness: d.r ?? .6, metalness: d.m ?? 0 });
    const o = { g: baza, env: ev, taie, frunza: baza === 'verde', ceata: baza === 'departe' || baza === 'verde' };
    const verde = baza === 'verde' || /^frunz|planta\d_f|crenguta/.test(nume);
    if (verde || /^(draperie|gard$)/.test(nume)) { m.side = THREE.DoubleSide; }
    const pr = [];
    if (d.t) pr.push(texM(d.t, d.s).then(t => { m.map = t; }));
    if (d.n && !(MIC && baza === 'departe')) pr.push(texM(d.n, d.s, { srgb: false }).then(t => { m.normalMap = t; const k = d.ns ?? 1; m.normalScale.set(k, -k); }));
    if (areLm && HARTI.grupuri[baza]) pr.push(luminaGrup(baza).then(([a, b]) => { m.lightMap = a; o.lampi = b; }));
    m.visible = false;
    ASTEAPTA.push({ g: baza, p: Promise.all(pr).then(() => { modifica(m, o); const e = ENV[ev]; if (e?.pus) m.envMap = e.pm.texture; m.visible = true; m.needsUpdate = true; cere(); }) });
  }
  m.name = nume;
  CACHE.set(ch, m);
  return m;
}
const LUM = {};
function luminaGrup(g) {
  return LUM[g] ??= (async () => {
    const f = `date/${MIC ? 'lm-mic' : 'lm'}/${g}`, rgb = HARTI.grupuri[g].rgb;
    const [a, b] = await Promise.all([textura(`${f}-zi.webp`, { marime: 3e5 }), textura(`${f}-lampi.webp`, { srgb: !!rgb, rosu: !rgb, marime: 2e5 })]);
    a.channel = b.channel = 1; a.anisotropy = b.anisotropy = 4;
    return [a, b];
  })();
}

// ---------------------------------------------------------------- casa
let deRandat = true;
const cere = () => { deRandat = true; };
const [gltf, cz, cs, mersImg] = await Promise.all([incarcaCasa, textura('date/cer.jpg', { marime: 1.2e6 }), textura('date/cer-seara.jpg', { marime: 6e5 }), ia('date/mers.png').then(b => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))]);
for (const t of [cz, cs]) { t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4; }
cerMat.uniforms.zi.value = cz; cerMat.uniforms.sr.value = cs;
const NOD = {};
gltf.scene.traverse(o => {
  if (!o.isMesh) return;
  let p = o; while (p.parent && p.parent !== gltf.scene) p = p.parent;
  const g = p.name;
  (NOD[g] ??= []).push(o);
  o.material = material((o.material.name || '').replace(/\.\d+$/, ''), g, !!o.geometry.attributes.uv1 && !g.endsWith('__x') && g !== 'sticla' && g !== 'verde');
  if (o.material.transparent) o.renderOrder = o.material.name === 'bec' ? 4 : o.material.isMeshBasicMaterial ? 2 : 3;
  if (o.material.userData?.oglinda) oglinzi.push(o);
  o.matrixAutoUpdate = false; o.updateMatrix();
});
for (const g of ['capac_p', 'capac_e']) for (const o of NOD[g] || []) { o.material = new THREE.MeshBasicMaterial({ color: 0x2f3431, toneMapped: false }); o.visible = false; }
gltf.scene.updateMatrixWorld(true);
scena.add(gltf.scene);

// ---------------------------------------------------------------- poarta de la stradă se deschide
const poarta = (() => {
  const o = (NOD.curte || []).find(q => q.material.name === 'gard'); if (!o || !o.geometry.index) return null;
  const g = o.geometry, p = g.attributes.position, ix = g.index.array, v = new THREE.Vector3(), in_ = new Uint8Array(p.count), a = [], b = [];
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); in_[i] = v.x > POARTA.x0 - .07 && v.x < POARTA.x1 + .07 && Math.abs(v.z - POARTA.z) < .06 ? 1 : 0; }
  for (let i = 0; i < ix.length; i += 3) (in_[ix[i]] && in_[ix[i + 1]] && in_[ix[i + 2]] ? a : b).push(ix[i], ix[i + 1], ix[i + 2]);
  if (!a.length) return null;
  const gp = g.clone(); gp.setIndex(new THREE.BufferAttribute(new Uint32Array(a), 1)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(b), 1));
  const ax = new THREE.Group(), m = new THREE.Mesh(gp, o.material); ax.position.set(POARTA.x0, 0, POARTA.z);
  m.matrixAutoUpdate = false; m.matrix.makeTranslation(-POARTA.x0, 0, -POARTA.z).multiply(o.matrixWorld); m.frustumCulled = false;
  ax.add(m); scena.add(ax); NOD.curte.push(m); return { ax, t: 0 };
})();

// ---------------------------------------------------------------- oglinzi adevărate: scena văzută din spatele oglinzii
const oglRT = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: TEL ? 0 : 4 });
const oglCam = new THREE.PerspectiveCamera();
const oglMat = new THREE.ShaderMaterial({ uniforms: { t: { value: oglRT.texture }, m: { value: new THREE.Matrix4() } },
  vertexShader: 'varying vec4 p; uniform mat4 m; void main(){ p = m * modelMatrix * vec4(position, 1.); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: 'varying vec4 p; uniform sampler2D t; void main(){ gl_FragColor = vec4(texture2DProj(t, p).rgb * vec3(.93, .95, .95), 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
const oglinzileCamerei = {};
for (const o of oglinzi) { const g = o.material.userData.oglinda; if (OGLINZI[g]) { (oglinzileCamerei[g] ??= []).push(o); o.userData.simplu = o.material; } }
for (const [g, L] of Object.entries(oglinzileCamerei)) {
  const c = new THREE.Box3().setFromObject(L[0]), O = OGLINZI[g]; O.p = c.getCenter(new THREE.Vector3()).toArray();
  O.n.forEach((v, i) => { if (v) O.p[i] = v > 0 ? c.max.toArray()[i] : c.min.toArray()[i]; });
}
const _n = new THREE.Vector3(), _p = new THREE.Vector3(), _pl = new THREE.Plane(), _v4 = new THREE.Vector4(), _q = new THREE.Vector4(), _fr = new THREE.Frustum(), _m4 = new THREE.Matrix4();
function randeazaOglinda() {
  let al = null, dm = 9;
  _fr.setFromProjectionMatrix(_m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (const [g, L] of Object.entries(oglinzileCamerei)) {
    const O = OGLINZI[g]; _n.set(...O.n); _p.set(...O.p);
    const d = _v3.subVectors(camera.position, _p).dot(_n), dist = camera.position.distanceTo(_p);
    const viz = mod === 'mers' && L[0].visible && d > .03 && dist < dm && Math.abs(camera.position.y - O.p[1]) < 1.6 && _fr.intersectsObject(L[0]);
    if (viz) { al = [g, L, O]; dm = dist; }
    for (const o of L) o.material = o.userData.simplu;
  }
  if (!al) return;
  const [, L, O] = al; _n.set(...O.n); _p.set(...O.p);
  // camera oglindită față de plan
  oglCam.copy(camera, false); oglCam.matrixAutoUpdate = oglCam.matrixWorldAutoUpdate = false;
  const k = _n.dot(_p) * 2, n = _n;
  _m4.set(1 - 2 * n.x * n.x, -2 * n.x * n.y, -2 * n.x * n.z, k * n.x, -2 * n.x * n.y, 1 - 2 * n.y * n.y, -2 * n.y * n.z, k * n.y, -2 * n.x * n.z, -2 * n.y * n.z, 1 - 2 * n.z * n.z, k * n.z, 0, 0, 0, 1);
  // o a doua răsturnare pe orizontală păstrează sensul triunghiurilor; textura se citește invers
  oglCam.matrixWorld.multiplyMatrices(_m4, camera.matrixWorld).multiply(_flip);
  oglCam.matrixWorldInverse.copy(oglCam.matrixWorld).invert(); oglCam.matrixWorld.decompose(oglCam.position, oglCam.quaternion, oglCam.scale);
  oglCam.projectionMatrix.copy(camera.projectionMatrix);
  _pl.setFromNormalAndCoplanarPoint(_n, _p).applyMatrix4(oglCam.matrixWorldInverse); _v4.set(_pl.normal.x, _pl.normal.y, _pl.normal.z, _pl.constant);
  const P = oglCam.projectionMatrix.elements;
  _q.set((Math.sign(_v4.x) + P[8]) / P[0], (Math.sign(_v4.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]);
  _v4.multiplyScalar(2 / _v4.dot(_q)); P[2] = _v4.x; P[6] = _v4.y; P[10] = _v4.z + 1 - .003; P[14] = _v4.w;
  oglCam.projectionMatrixInverse.copy(oglCam.projectionMatrix).invert();
  const s = renderer.getDrawingBufferSize(_v2), f = TEL ? .5 : .75; const w = Math.round(s.x * f), h = Math.round(s.y * f);
  if (oglRT.width !== w || oglRT.height !== h) oglRT.setSize(w, h);
  oglMat.uniforms.m.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(oglCam.projectionMatrix).multiply(oglCam.matrixWorldInverse);
  for (const o of L) o.visible = false;
  renderer.setRenderTarget(oglRT); renderer.clear(); renderer.render(scena, oglCam); renderer.setRenderTarget(null);
  for (const o of L) { o.visible = true; o.material = oglMat; }
}
const _v2 = new THREE.Vector2(), _v3 = new THREE.Vector3(), _flip = new THREE.Matrix4().makeScale(-1, 1, 1);

// ---------------------------------------------------------------- unde se poate merge
const GP = .05, GX = -6, GY = -11, NX = mersImg.width, NYI = mersImg.height, NY = NYI + 60;   // harta merge până în stradă, la 18 m
const STRAT = (() => {
  const c = new OffscreenCanvas(NX, NYI).getContext('2d', { willReadFrequently: true }); c.drawImage(mersImg, 0, 0);
  const d = c.getImageData(0, 0, NX, NYI).data, r = [new Float32Array(NX * NY).fill(-99), new Float32Array(NX * NY).fill(-99)];
  for (let i = 0; i < NX * NYI; i++) for (const s of [0, 1]) { const v = d[i * 4 + s]; r[s][i] = v ? (v - 1) / 254 * 4.4 - .6 : -99; }
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const x = GX + (i + .5) * GP, z = GY + (j + .5) * GP;
    if (z > 15.15 && z < 17.85 && x > -5.4 && x < 15) r[0][j * NX + i] = z < 16.4 ? -.42 : -.44;
    else if (z > 14.5 && z <= 15.15 && x > POARTA.x0 + .24 && x < POARTA.x1 - .2) r[0][j * NX + i] = -.42;
  }
  return r;
})();
const cel = (x, z) => { const i = Math.floor((x - GX) / GP), j = Math.floor((z - GY) / GP); return i < 0 || j < 0 || i >= NX || j >= NY ? -1 : j * NX + i; };
function podea(x, z, y, prag = .30) {                  // înălțimea podelei cea mai apropiată de y, sau null
  const c = cel(x, z); if (c < 0) return null;
  const a = STRAT[0][c], b = STRAT[1][c], da = Math.abs(a - y), db = Math.abs(b - y);
  const h = da <= db ? a : b;
  return Math.min(da, db) <= prag ? h : null;
}
function apropiat(x, z, y, raza = 1.6) {
  if (podea(x, z, y, .5) !== null) return [x, z];
  for (let r = GP; r < raza; r += GP) for (let a = 0; a < 6.283; a += GP / r) {
    const u = x + Math.cos(a) * r, v = z + Math.sin(a) * r; if (podea(u, v, y, .5) !== null) return [u, v];
  }
  return null;
}
// cât loc e în jur (în celule de 5 cm, cel mult 9): plimbarea trece pe mijlocul ușilor, nu pe lângă perete
const LOC = STRAT.map(S => {
  const d = new Float32Array(NX * NY); for (let i = 0; i < d.length; i++) d[i] = S[i] > -90 ? 9 : 0;
  const f = (i, v, k) => { if (d[v] + k < d[i]) d[i] = d[v] + k; };
  for (let j = 1; j < NY - 1; j++) for (let i = 1; i < NX - 1; i++) { const c = j * NX + i; f(c, c - 1, 1); f(c, c - NX, 1); f(c, c - NX - 1, 1.414); f(c, c - NX + 1, 1.414); }
  for (let j = NY - 2; j > 0; j--) for (let i = NX - 2; i > 0; i--) { const c = j * NX + i; f(c, c + 1, 1); f(c, c + NX, 1); f(c, c + NX + 1, 1.414); f(c, c + NX - 1, 1.414); }
  return d;
});
function drum(x0, z0, y0, x1, z1, y1, larg = false) {  // A* pe cele două straturi, apoi colțurile inutile se scot
  const nod = (x, z, y) => { const c = cel(x, z); return Math.abs(STRAT[0][c] - y) <= Math.abs(STRAT[1][c] - y) ? c : c + NX * NY; };
  const N = NX * NY, S = nod(x0, z0, y0), T = nod(x1, z1, y1), h = n => STRAT[n >= N ? 1 : 0][n % N];
  const g = new Map([[S, 0]]), din = new Map(), heap = [[0, S]], tx = (T % N) % NX, ty = Math.floor((T % N) / NX), inchis = new Set();
  const pune = e => { let i = heap.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break;[heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const scoate = () => { const r = heap[0], u = heap.pop(); if (heap.length) { heap[0] = u; let i = 0; for (;;) { let k = i * 2 + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++; if (heap[i][0] <= heap[k][0]) break;[heap[i], heap[k]] = [heap[k], heap[i]]; i = k; } } return r; };
  let gasit = S === T;
  while (heap.length && !gasit && inchis.size < 220000) {
    const n = scoate()[1]; if (inchis.has(n)) continue; inchis.add(n);
    const c = n % N, i = c % NX, j = (c - i) / NX, hn = h(n);
    for (let dj = -1; dj <= 1 && !gasit; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue; const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= NX || b >= NY) continue;
      for (let s = 0; s < 2; s++) {
        const m = b * NX + a + s * N; if (inchis.has(m) || Math.abs(h(m) - hn) > .24) continue;
        const cost = g.get(n) + (di && dj ? 1.414 : 1) * (larg ? 1 + 2.2 * (1 - LOC[s][b * NX + a] / 9) ** 2 : 1);
        if (cost < (g.get(m) ?? 1e9)) { g.set(m, cost); din.set(m, n); pune([cost + Math.hypot(a - tx, b - ty), m]); if (m === T) { gasit = true; break; } }
      }
      if (gasit) break;
    }
  }
  if (!gasit) return null;
  const P = []; for (let n = T; n !== undefined; n = din.get(n)) { const c = n % N, i = c % NX; P.push([GX + (i + .5) * GP, GY + ((c - i) / NX + .5) * GP, h(n)]); }
  P.reverse(); P[P.length - 1] = [x1, z1, y1]; if (larg) return P;
  const drept = (a, b) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.ceil(d / .04); let y = a[2]; for (let i = 1; i <= k; i++) { const q = podea(a[0] + (b[0] - a[0]) * i / k, a[1] + (b[1] - a[1]) * i / k, y, .24); if (q === null) return false; y = q; } return Math.abs(y - b[2]) < .3; };
  const R = []; let a = 0;
  while (a < P.length - 1) { let b = Math.min(P.length - 1, a + 160); while (b > a + 1 && !drept(P[a], P[b])) b = Math.max(a + 1, b - Math.max(1, (b - a) >> 2)); R.push(P[b]); a = b; }
  return R;
}

// ---------------------------------------------------------------- starea turului
let mod = 'casa', nivel = 'ext', cameraAcum = null, latime = 1, inaltime = 1;
const eu = { x: 5, z: 8, y: 0, ys: OCHI, yaw: 0, pitch: 0, vx: 0, vz: 0, drum: null };
const orb = { yaw: 0, pitch: .3, r: 24, tx: 4.7, ty: 2.2, tz: 3.4, _yaw: 0, _pitch: .3, _r: 24, _ty: 2.2, _tz: 3.4, singur: true };
const PAR = ['living', 'hol', 'bucatarie', 'dormitor_p', 'baie_p'], ET = ['dormitor_1', 'dormitor_2', 'dormitor_3', 'dressing', 'baie_1', 'baie_2'];
function zona(x, z, y) {
  const sus = y > 1.6;
  for (const c of CAMERE) if ((c.et === 1) === sus || c.id === 'scara') for (const [x0, x1, z0, z1] of c.dr) if (x > x0 && x < x1 && z > z0 && z < z1 && (c.id !== 'scara' || y > .1)) return c;
  return null;
}
function vizibile() {
  const a = new Set(Object.keys(NOD)); a.delete('capac_p'); a.delete('capac_e');
  const scoate = L => { for (const g of L) { a.delete(g); a.delete(g + '__x'); } };
  if (mod === 'casa') {
    if (nivel === 'parter') { scoate([...ET, 'hol_e']); a.add('capac_p'); }
    if (nivel === 'etaj') { scoate(PAR); a.add('capac_e'); }
  } else if (cameraAcum && cameraAcum.id !== 'scara' && !cameraAcum.afara) {
    if (cameraAcum.et === 1) scoate(['bucatarie', 'dormitor_p', 'baie_p', 'living']); else scoate(ET);
  }
  for (const [g, L] of Object.entries(NOD)) { const v = a.has(g); for (const o of L) o.visible = v; }
}
function schimbaZona() {
  const c = mod === 'mers' ? zona(eu.x, eu.z, eu.y) : null;
  const n = c || (mod === 'mers' ? CAMERE.find(q => q.id === 'curte') : null);
  if (n === cameraAcum && n) return;
  cameraAcum = n;
  const ina = !!n && !n.afara;
  if (ina !== eInauntru) { eInauntru = ina; aplicaLumina(); }
  // geamurile oglindesc camera în care ești, sau curtea
  const ev = ina ? (GRUP_ENV[n.grup] || n.grup) : 'afara', e = ENV[ev], C = CUTII[ev];
  if (e?.pm) for (const m of geamuri) { m.envMap = e.pm.texture; m.envMapIntensity = ina ? .55 : 1; }
  vizibile();
  if (n) { $('camera-nume').textContent = n.nume; $('camera-mp').textContent = n.mp || ''; }
  document.querySelectorAll('[data-cam]').forEach(b => b.classList.toggle('activ', !!n && b.dataset.cam === n.id));
  if (n && $('plan').dataset.et !== String(n.et || 0)) etajPlan(n.et || 0);
}

// ---------------------------------------------------------------- camera
const FOV_O = 82;
function potriveste() {
  latime = innerWidth; inaltime = innerHeight; renderer.setSize(latime, inaltime, false); camera.aspect = latime / inaltime;
  // câmpul vizual orizontal rămâne larg și pe telefonul ținut vertical
  const o = mod === 'mers' ? (camera.aspect < 1 ? 62 : FOV_O) : (camera.aspect < 1 ? 44 : 46);
  camera.fov = clamp(2 * Math.atan(Math.tan(o * Math.PI / 360) / camera.aspect) * 180 / Math.PI, 20, mod === 'mers' ? 78 : 74);
  camera.clearViewOffset();
  if (mod === 'casa') { const j = document.querySelector('.jos-casa').offsetHeight, c = document.querySelector('.sus').offsetHeight; camera.setViewOffset(latime, inaltime, 0, Math.round((camera.aspect < 1 ? j - c : j * .35) / 2), latime, inaltime); }
  camera.updateProjectionMatrix(); cere();
}
addEventListener('resize', () => { NIV_R(); potriveste(); });
function pozeazaCamera(dt) {
  if (CADRU_FIX) {
    const [x, y, z, tx, ty, tz, f] = CADRU_FIX, d = Math.hypot(tx - x, ty - y);
    camera.position.set(x, z, y); camera.rotation.set(0, Math.atan2(-(tx - x), -(ty - y)), 0);
    camera.fov = 2 * Math.atan(18 / f / camera.aspect) * 180 / Math.PI; camera.updateProjectionMatrix();
    camera.projectionMatrix.elements[9] = 2 * clamp((tz - z) / d * f / 36, -.35, .35) * camera.aspect; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    return false;
  }
  if (mod === 'casa') {
    if (orb.singur && !redus) orb.yaw += dt * .06;
    const k = 1 - Math.exp(-dt * 7); let m = Math.abs(orb.yaw - orb._yaw) + Math.abs(orb.pitch - orb._pitch) + Math.abs(orb.r - orb._r) * .1 + Math.abs(orb.ty - orb._ty) * .1;
    orb._yaw += (orb.yaw - orb._yaw) * k; orb._pitch += (orb.pitch - orb._pitch) * k; orb._r += (orb.r - orb._r) * k; orb._ty += (orb.ty - orb._ty) * k; orb._tz += (orb.tz - orb._tz) * k;
    const c = Math.cos(orb._pitch);
    camera.position.set(orb.tx + Math.sin(orb._yaw) * c * orb._r, Math.max(orb._ty + Math.sin(orb._pitch) * orb._r, .9), orb._tz + Math.cos(orb._yaw) * c * orb._r);
    camera.lookAt(orb.tx, orb._ty, orb._tz);
    return m > 4e-4 || (orb.singur && !redus);
  }
  camera.position.set(eu.x, eu.ys, eu.z); camera.rotation.set(clamp(eu.pitch + auto.oy, -1.2, 1.2), eu.yaw + auto.ox, 0);
  return false;
}
const redus = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- mers
const taste = new Set(), joc = { x: 0, y: 0 };
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input')) return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.code === 'Escape') inchidePlan();
  if (e.code === 'Space' && mod === 'mers' && !e.target.closest?.('button')) { e.preventDefault(); if (auto.merge) opreste(); else continua(); return; }
  if (auto.merge && /^(Arrow|Key[WASDQE]$)/.test(e.code)) opreste();
  taste.add(e.code); cere();
});
addEventListener('keyup', e => taste.delete(e.code));
addEventListener('blur', () => taste.clear());
const ap = (...k) => k.some(c => taste.has(c)) ? 1 : 0;
function mergi(dt) {
  const f = ap('KeyW', 'ArrowUp') - ap('KeyS', 'ArrowDown') - joc.y, l = ap('KeyD') - ap('KeyA') + joc.x, r = ap('ArrowLeft', 'KeyQ') - ap('ArrowRight', 'KeyE');
  let act = false;
  if (r) { eu.yaw += r * dt * 1.7; act = true; }
  const af = !cameraAcum || cameraAcum.afara, v = (ap('ShiftLeft', 'ShiftRight') ? 2.9 : 1.75) * (af ? 1.5 : 1);
  let tx = 0, tz = 0;
  if (f || l) {
    eu.drum = null; const n = Math.max(1, Math.hypot(f, l)), s = Math.sin(eu.yaw), c = Math.cos(eu.yaw);
    tx = (-s * f + c * l) / n * v; tz = (-c * f - s * l) / n * v;
  } else if (eu.drum) {
    const p = eu.drum[0], dx = p[0] - eu.x, dz = p[1] - eu.z, d = Math.hypot(dx, dz);
    if (d < .06) { eu.drum.shift(); if (!eu.drum.length) eu.drum = null; }
    else {
      if (!deg.size && (eu.drum.length > 1 || d > 1.2)) { let w = Math.atan2(-dx, -dz) - eu.yaw; w -= Math.round(w / (2 * Math.PI)) * 2 * Math.PI; if (Math.abs(w) > .5) eu.yaw += (w - Math.sign(w) * .4) * (1 - Math.exp(-dt * 2.4)); eu.pitch += (-.06 - eu.pitch) * (1 - Math.exp(-dt * 1.2)); }
      const u = Math.min(v * 1.12, eu.drum.length === 1 ? .35 + d * 2.6 : 9); tx = dx / d * u; tz = dz / d * u; if (d < Math.hypot(tx, tz) * dt) { tx = dx / dt; tz = dz / dt; } }
  }
  const k = eu.drum ? 1 - Math.exp(-dt * 14) : 1 - Math.exp(-dt * 10);
  eu.vx += (tx - eu.vx) * k; eu.vz += (tz - eu.vz) * k;
  if (Math.hypot(eu.vx, eu.vz) > .01) {
    const pas = Math.max(1, Math.ceil(Math.hypot(eu.vx, eu.vz) * dt / .04));
    for (let i = 0; i < pas; i++) {
      const dx = eu.vx * dt / pas, dz = eu.vz * dt / pas;
      let h = podea(eu.x + dx, eu.z + dz, eu.y);
      if (h !== null) { eu.x += dx; eu.z += dz; eu.y = h; }
      else if ((h = podea(eu.x + dx, eu.z, eu.y)) !== null) { eu.x += dx; eu.y = h; eu.vz *= .5; }
      else if ((h = podea(eu.x, eu.z + dz, eu.y)) !== null) { eu.z += dz; eu.y = h; eu.vx *= .5; }
      else { eu.vx = eu.vz = 0; if (eu.drum) { eu.blocat = (eu.blocat || 0) + 1; if (eu.blocat > 20) { eu.drum = null; eu.blocat = 0; } } break; }
    }
    act = true;
  }
  const dy = eu.y + OCHI - eu.ys;
  if (Math.abs(dy) > .001) { eu.ys += dy * (1 - Math.exp(-dt * 9)); act = true; }
  if (act) schimbaZona();
  return act || !!eu.drum;
}

// ---------------------------------------------------------------- plimbarea care merge singură, de la poartă până la balcon
const auto = { merge: false, i: 0, faza: 'stai', s: 0, v: 0, t: 0, leg: null, dir: 0, vy: 0, vp: 0, ox: 0, oy: 0, rupt: false, gata: false, loc: [0, 0, 0], mana: false };
const LEGI = [], INCARCATE = new Set(), netd = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }, unghi = a => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
const cotaOpririi = T => { const c = CAMERE.find(q => q.id === T.id); return c.et === 1 ? E : c.id === 'curte' ? -.44 : c.y ?? 0; };
function leaga(x, z, y, T) {                          // drumul până la oprirea T, rotunjit la colțuri și lin pe trepte
  const yt = cotaOpririi(T), q = apropiat(T.poz[0], T.poz[1], yt) || T.poz, D = drum(x, z, y, q[0], q[1], podea(q[0], q[1], yt, .6) ?? yt, true); if (!D) return null;
  let P = [[x, z, y], ...D];
  const medie = (P, w, k0, k1, tine) => P.map((p, i) => { const n = Math.min(w, i, P.length - 1 - i); if (!n) return p; const s = [0, 0, 0]; for (let j = i - n; j <= i + n; j++) for (let k = 0; k < 3; k++) s[k] += P[j][k]; const m = p.slice(); for (let k = k0; k <= k1; k++) m[k] = s[k] / (2 * n + 1); return tine && podea(m[0], m[1], p[2], .3) === null ? p : m; });
  for (const w of [12, 9, 6]) P = medie(P, w, 0, 1, true);
  for (const w of [7, 5]) P = medie(P, w, 2, 2, false);
  const S = [0]; for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const l = S[S.length - 1]; let u = 0;
  return { l, la: s => { s = clamp(s, 0, l); if (S[u] > s) u = 0; while (u < S.length - 2 && S[u + 1] < s) u++; const k = S[u + 1] > S[u] ? (s - S[u]) / (S[u + 1] - S[u]) : 0; return [0, 1, 2].map(j => mix(P[u][j], P[u + 1][j], k)); } };
}
function legCache(i) {                                // bucățile dintre opriri se calculează din timp, cât omul stă pe loc
  if (LEGI[i]) return LEGI[i]; const A = TRASEU[i - 1], ya = cotaOpririi(A), p = apropiat(A.poz[0], A.poz[1], ya) || A.poz;
  return LEGI[i] = leaga(p[0], p[1], podea(p[0], p[1], ya, .6) ?? ya, TRASEU[i]);
}
const spre = p => { const dx = p[0] - eu.x, dz = p[1] - eu.z; return [Math.atan2(-dx, -dz), clamp(Math.atan2((p[2] ?? eu.ys - .28) - eu.ys, Math.hypot(dx, dz)), -.5, .5)]; };
function pasAuto(dt) {
  const T = TRASEU[auto.i]; let yaw, pit;
  if (auto.faza === 'merge') {
    const L = auto.leg, ram = L.l - auto.s, a = L.la(auto.s), q = L.la(auto.s + 1.5), d = Math.hypot(q[0] - a[0], q[1] - a[1]);
    if (ram > .3 && d > .12) { auto.dir = Math.atan2(-(q[0] - a[0]), -(q[1] - a[1])); auto.sus = clamp((q[2] - a[2]) / Math.max(d, .5) * .45, -.3, .22) - .05; }
    const w = netd(1 - ram / (T.vezi || 1.5)), p = spre(T.priv); yaw = auto.dir + unghi(p[0] - auto.dir) * w; pit = mix(auto.sus || 0, p[1], w);
    const er = Math.abs(unghi(yaw - eu.yaw)), afara = !cameraAcum || cameraAcum.afara, vm = Math.abs(q[2] - a[2]) > .3 ? .85 : afara ? 1.55 : 1.15;
    const vt = Math.min(vm * clamp(1.3 - er * 1.05, .02, 1), Math.sqrt(1.3 * ram) + .02);
    auto.v += (vt - auto.v) * (1 - Math.exp(-dt * 3.4)); auto.s += auto.v * dt;
    const n = L.la(auto.s); eu.x = n[0]; eu.z = n[1]; eu.y = n[2]; eu.ys = n[2] + OCHI; schimbaZona();
    if (L.l - auto.s < .02) { auto.faza = 'stai'; auto.t = 0; auto.v = 0; }
  } else {
    auto.t += dt; const a = spre(T.priv), b = T.priv2 ? spre(T.priv2) : a, w = netd((auto.t - .7) / Math.max(.1, T.stai - .7)); yaw = a[0] + unghi(b[0] - a[0]) * w; pit = mix(a[1], b[1], w);
    if (auto.t > T.stai) {
      const u = TRASEU[auto.i + 1]; if (!u) { opreste(true); return true; }
      if (INCARCATE.has(CAMERE.find(q => q.id === u.id).grup)) {
        const L = auto.rupt ? leaga(eu.x, eu.z, eu.y, u) : legCache(auto.i + 1); auto.rupt = false;
        if (!L) { opreste(true); return true; }
        auto.leg = L; auto.i++; auto.s = auto.v = 0; auto.faza = 'merge';
      }
    }
  }
  const ey = unghi(yaw - eu.yaw), ep = pit - eu.pitch;
  auto.vy += (clamp(ey * 2.5, -1.3, 1.3) - auto.vy) * (1 - Math.exp(-dt * 5.5)); auto.vp += (clamp(ep * 2.2, -.5, .5) - auto.vp) * (1 - Math.exp(-dt * 5));
  eu.yaw += auto.vy * dt; eu.pitch += auto.vp * dt;
  // omul se poate uita în jur din mers; după ce dă drumul, privirea se întoarce singură pe drum
  if (!deg.size && (auto.ox || auto.oy) && performance.now() - auto.tOx > 1100) { const k = Math.exp(-dt * 1.9); auto.ox *= k; auto.oy *= k; if (Math.abs(auto.ox) + Math.abs(auto.oy) < .002) auto.ox = auto.oy = 0; }
  return true;
}
function butonAuto() {
  const b = $('opreste'), st = auto.merge ? 'merge' : auto.gata ? 'gata' : 'oprit'; b.dataset.stare = st; $('opreste-text').textContent = { merge: 'Oprește', oprit: 'Continuă', gata: 'De la început' }[st];
  document.body.classList.toggle('singur', auto.merge);
}
let tInd = 0;
function indicatie() { clearTimeout(tInd); $('indicatie').classList.remove('ascuns'); tInd = setTimeout(() => $('indicatie').classList.add('ascuns'), 6000); }
function opreste(gata = false) {
  if (!auto.merge) return; auto.merge = false; auto.gata = gata; auto.rupt = true; eu.yaw += auto.ox; eu.pitch = clamp(eu.pitch + auto.oy, -1.2, 1.2); auto.ox = auto.oy = auto.vy = auto.vp = 0; eu.vx = eu.vz = 0; eu.drum = null;
  const h = podea(eu.x, eu.z, eu.y, .6); if (h !== null) eu.y = h; else { const q = apropiat(eu.x, eu.z, eu.y); if (q) { [eu.x, eu.z] = q; eu.y = podea(q[0], q[1], eu.y, .6); } }
  auto.loc = [eu.x, eu.z, eu.y]; butonAuto(); if (mod === 'mers') indicatie(); cere();
}
function laPoarta() {
  const T = TRASEU[0]; [eu.x, eu.z] = T.poz; eu.y = -.44; eu.ys = eu.y + OCHI; [eu.yaw, eu.pitch] = spre(T.priv); eu.drum = null; Object.assign(auto, { i: 0, faza: 'stai', t: 0, v: 0, rupt: false, gata: false, ox: 0, oy: 0, vy: 0, vp: 0 });
  if (poarta) { poarta.t = 0; poarta.ax.rotation.y = 0; }
}
function continua() {
  $('indicatie').classList.add('ascuns'); inchidePlan(); inel.visible = false; eu.drum = null; eu.vx = eu.vz = 0;
  if (auto.gata) return cuFade(() => { laPoarta(); puneMod('mers'); auto.merge = true; butonAuto(); });
  // dacă omul s-a mutat singur în altă cameră, plimbarea continuă de acolo
  const k = TRASEU.findIndex(t => t.id === cameraAcum?.id), mutat = Math.hypot(eu.x - auto.loc[0], eu.z - auto.loc[1]) > 1.5 || Math.abs(eu.y - auto.loc[2]) > 1; if (mutat && k >= 0 && k + 1 < TRASEU.length) auto.i = k + 1;
  else if (auto.faza !== 'merge') auto.i = Math.min(auto.i + 1, TRASEU.length - 1);
  const L = leaga(eu.x, eu.z, eu.y, TRASEU[auto.i]); if (!L) return cuFade(() => { laPoarta(); puneMod('mers'); auto.merge = true; butonAuto(); });
  Object.assign(auto, { leg: L, s: 0, v: 0, faza: 'merge', merge: true, gata: false, rupt: true, vy: 0, vp: 0 }); butonAuto(); cere();
}
function pasPoarta(dt) {
  if (!poarta) return false; const v = mod === 'mers' && !(auto.i === 0 && auto.merge && auto.t < .5) && (poarta.t > 0 || Math.hypot(eu.x - 4.7, eu.z - POARTA.z) < 3.6) ? 1 : 0; if (poarta.t === v) return false;
  poarta.t = v ? Math.min(1, poarta.t + dt / 1.9) : 0; poarta.ax.rotation.y = 1.68 * netd(poarta.t); return true;
}

// ---------------------------------------------------------------- ce e sub deget: adâncimea unui singur pixel
const pixRT = new THREE.WebGLRenderTarget(1, 1), pixMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }), pix = new Uint8Array(4);
function punct(cx, cy) {
  camera.setViewOffset(latime, inaltime, Math.floor(cx), Math.floor(cy), 1, 1);
  const st = [...(NOD.sticla || [])], v = st.map(o => o.visible); st.forEach(o => { o.visible = false; }); cerul.visible = inel.visible = false;
  scena.overrideMaterial = pixMat; renderer.setRenderTarget(pixRT); renderer.setClearColor(0xffffff, 1); renderer.clear(); renderer.render(scena, camera);
  renderer.readRenderTargetPixels(pixRT, 0, 0, 1, 1, pix); renderer.setRenderTarget(null); scena.overrideMaterial = null;
  st.forEach((o, i) => { o.visible = v[i]; }); cerul.visible = true; camera.clearViewOffset();
  const a = (pix[0] + pix[1] / 256 + pix[2] / 65536 + pix[3] / 16777216) / 256 ;
  if (a > .99999) return null;
  _v3.set(cx / latime * 2 - 1, 1 - cy / inaltime * 2, a * 2 - 1).unproject(camera);
  return _v3.clone();
}
function loc(p) {                                     // punctul de pe podea spre care se merge
  if (!p) return null;
  let h = podea(p.x, p.z, p.y, .12);
  if (h !== null) return [p.x, p.z, h, true];
  const y = p.y > 2.6 ? E : 0, d = _v3.set(eu.x - p.x, 0, eu.z - p.z).normalize();
  const q = apropiat(p.x + d.x * .35, p.z + d.z * .35, Math.abs(y - eu.y) < 1.2 ? eu.y : y);
  return q ? [q[0], q[1], podea(q[0], q[1], eu.y, 9), false] : null;
}
const inel = new THREE.Mesh(new THREE.RingGeometry(.17, .205, 56), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .85, toneMapped: false, depthWrite: false }));
inel.rotation.x = -Math.PI / 2; inel.renderOrder = 4; inel.visible = false; scena.add(inel);

// ---------------------------------------------------------------- maus și deget
const deg = new Map(); let tras = 0, pinch = 0, tHover = 0;
canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); deg.set(e.pointerId, [e.clientX, e.clientY]); if (deg.size === 1) tras = 0; else { const [a, b] = [...deg.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } orb.singur = false; if (!auto.merge) $('indicatie').classList.add('ascuns'); inel.visible = false; cere(); });
canvas.addEventListener('pointermove', e => {
  const p = deg.get(e.pointerId);
  if (!p) {
    if (mod === 'mers' && !auto.merge && e.pointerType === 'mouse' && performance.now() - tHover > 70 && !CADRU_FIX) { tHover = performance.now(); const l = loc(punct(e.clientX, e.clientY)); const v = !!l && l[3]; if (v) inel.position.set(l[0], l[2] + .018, l[1]); if (v || inel.visible) cere(); inel.visible = v; canvas.style.cursor = v ? 'pointer' : 'grab'; }
    return;
  }
  const dx = e.clientX - p[0], dy = e.clientY - p[1]; deg.set(e.pointerId, [e.clientX, e.clientY]); tras += Math.abs(dx) + Math.abs(dy);
  if (deg.size === 2) { const [a, b] = [...deg.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (mod === 'casa') orb.r = clamp(orb.r * pinch / d, 9, 52); pinch = d; }
  else if (mod === 'casa') { orb.yaw -= dx * .0052; orb.pitch = clamp(orb.pitch + dy * .0042, nivel === 'ext' ? .02 : .45, 1.5); }
  else if (auto.merge) { const k = camera.fov / inaltime * Math.PI / 180 * (e.pointerType === 'mouse' ? 1.15 : 1.5); auto.ox += dx * k; auto.oy = clamp(auto.oy + dy * k, -1, 1); auto.tOx = performance.now(); }
  else { const k = camera.fov / inaltime * Math.PI / 180 * (e.pointerType === 'mouse' ? 1.15 : 1.5); eu.yaw += dx * k; eu.pitch = clamp(eu.pitch + dy * k, -1.2, 1.2); }
  cere();
});
const sus = e => {
  if (!deg.delete(e.pointerId)) return;
  if (tras < 7 && auto.merge && !deg.size && e.type === 'pointerup') opreste();
  else if (tras < 7 && mod === 'mers' && !deg.size && e.type === 'pointerup') { const l = loc(punct(e.clientX, e.clientY)); if (l) { const d = drum(eu.x, eu.z, eu.y, l[0], l[1], l[2]); if (d) { eu.drum = d; eu.blocat = 0; } } }
  cere();
};
canvas.addEventListener('pointerup', sus); canvas.addEventListener('pointercancel', sus);
canvas.addEventListener('pointerleave', () => { if (inel.visible) { inel.visible = false; cere(); } });
canvas.addEventListener('wheel', e => { if (INCADRAT && !e.ctrlKey) return; e.preventDefault(); if (auto.merge) return;   // în pagina site-ului, rotița derulează pagina
  orb.singur = false; if (mod === 'casa') orb.r = clamp(orb.r * Math.exp(e.deltaY * .0011), 9, 52); else { const v = clamp(-e.deltaY * .02, -3.4, 3.4); eu.drum = null; eu.vx += -Math.sin(eu.yaw) * v; eu.vz += -Math.cos(eu.yaw) * v; } cere(); }, { passive: false });
const mn = $('maneta'), mb = $('buton-maneta'); let mid = null;
mn.addEventListener('pointerdown', e => { mid = e.pointerId; mn.setPointerCapture(mid); misca(e); });
const misca = e => { if (e.pointerId !== mid) return; const r = mn.getBoundingClientRect(), R = r.width / 2; let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const n = Math.hypot(x, y); if (n > 1) { x /= n; y /= n; } joc.x = Math.abs(x) < .12 ? 0 : x; joc.y = Math.abs(y) < .12 ? 0 : y; mb.style.transform = `translate(${x * R * .55}px, ${y * R * .55}px)`; $('indicatie').classList.add('ascuns'); cere(); };
mn.addEventListener('pointermove', misca);
for (const t of ['pointerup', 'pointercancel']) mn.addEventListener(t, () => { mid = null; joc.x = joc.y = 0; mb.style.transform = ''; });

// ---------------------------------------------------------------- interfața
const NIV = { ext: { taie: 99, pitch: .24, ty: 2.4, tz: 4 }, parter: { taie: 2.192, pitch: 1.02, ty: 0, tz: 4 }, etaj: { taie: E + 2.302, pitch: 1.02, ty: E, tz: 5.6 } };
function NIV_R() { const v = innerWidth < innerHeight; NIV.ext.r = v ? 27 : 27; NIV.parter.r = v ? 22 : 23.5; NIV.etaj.r = v ? 21 : 21.5; }
NIV_R();
function puneNivel(n, yaw) {
  nivel = n; const c = NIV[n]; U.taie.value = c.taie; orb.pitch = c.pitch; orb.r = c.r; orb.ty = c.ty; orb.tz = c.tz; if (yaw !== undefined) orb.yaw = yaw;
  document.querySelectorAll('button[data-nivel]').forEach(b => b.setAttribute('aria-pressed', b.dataset.nivel === n && !b.closest('.jos-mers')));
  document.body.dataset.nivel = n; vizibile(); cere();
}
function puneMod(m) {
  mod = m; document.body.dataset.mod = m; U.aproape.value = m === 'casa' ? 21 : 0; U.taie.value = m === 'mers' ? 99 : NIV[nivel].taie; inel.visible = false; cameraAcum = null;
  if (m === 'casa') { eInauntru = false; umbra = 0; aplicaLumina(); const e = ENV.afara; if (e.pm) for (const q of geamuri) { q.envMap = e.pm.texture; q.envMapIntensity = 1; } vizibile(); } else { schimbaZona(); umbra = laUmbra(); aplicaLumina(); }
  canvas.style.cursor = 'grab'; potriveste();
}
const val = $('val');
async function cuFade(f) { val.classList.add('plin'); await new Promise(r => setTimeout(r, redus ? 0 : 230)); await f(); cere(); requestAnimationFrame(() => requestAnimationFrame(() => val.classList.remove('plin'))); }
async function intraIn(id) {
  const c = CAMERE.find(q => q.id === id); inchidePlan(); opreste(); auto.gata = false; auto.rupt = true; butonAuto();
  await cuFade(async () => {
    if (ramase[c.grup]) await ramase[c.grup];
    const y = c.et === 1 ? E : (c.y ?? 0), p = apropiat(c.poz[0], c.poz[1], y) || c.poz;
    eu.x = p[0]; eu.z = p[1]; eu.y = podea(p[0], p[1], y, .6) ?? y; eu.ys = eu.y + OCHI; eu.vx = eu.vz = 0; eu.drum = null;
    eu.yaw = Math.atan2(-(c.priv[0] - eu.x), -(c.priv[1] - eu.z)); eu.pitch = -.07;
    puneMod('mers');
  });
  indicatie();
}
function etajPlan(e) {
  $('plan').dataset.et = e; document.querySelectorAll('[data-et]').forEach(b => b.tagName === 'BUTTON' && b.setAttribute('aria-pressed', b.dataset.et === String(e)));
}
function inchidePlan() { document.body.classList.remove('cu-plan'); $('deschide-plan').setAttribute('aria-expanded', 'false'); }
// planul: poza fiecărui nivel acoperă dreptunghiul PLAN (metri), iar camerele sunt butoane peste ea
const PLANURI = [{ x0: -.45, x1: 10.95, y0: -4.0, y1: 11.3 }, { x0: -.45, x1: 10.95, y0: -.35, y1: 11.3 }];
for (const e of [0, 1]) {
  const f = $('foaie-' + e), PLAN = PLANURI[e];
  for (const c of CAMERE.filter(q => (q.et || 0) === e && !q.faraPlan)) {
    const b = document.createElement('button'), [x0, x1, z0, z1] = c.eticheta || c.dr[0]; b.type = 'button'; b.dataset.cam = c.id; b.className = 'cam'; b.title = c.nume;
    b.innerHTML = `<span>${c.scurt || c.nume}</span>`; b.setAttribute('aria-label', `${c.nume}${c.mp ? ', ' + c.mp : ''}`);
    b.style.cssText = `left:${(x0 - PLAN.x0) / (PLAN.x1 - PLAN.x0) * 100}%;top:${(z0 - PLAN.y0) / (PLAN.y1 - PLAN.y0) * 100}%;width:${(x1 - x0) / (PLAN.x1 - PLAN.x0) * 100}%;height:${(z1 - z0) / (PLAN.y1 - PLAN.y0) * 100}%`;
    b.onclick = () => intraIn(c.id); f.append(b);
  }
}
const eu2 = $('eu');
// etichetele camerelor, peste casa tăiată
const ET3 = CAMERE.filter(c => !c.faraEticheta).map(c => {
  const b = document.createElement('button'), [x0, x1, z0, z1] = c.eticheta || c.dr[0]; b.type = 'button'; b.className = 'et3'; b.innerHTML = `<b>${c.nume}</b>${c.mp ? `<span>${c.mp}</span>` : ''}`; b.onclick = () => intraIn(c.id); $('etichete').append(b);
  return { b, c, p: new THREE.Vector3((x0 + x1) / 2, (c.et ? E : 0) + .9, (z0 + z1) / 2) };
});
function etichete() {
  const arata = mod === 'casa' && nivel !== 'ext' && gataPrima;
  for (const { b, c, p } of ET3) {
    const v = arata && (c.et || 0) === (nivel === 'etaj' ? 1 : 0); b.hidden = !v; if (!v) continue;
    _v3.copy(p).project(camera); b.style.transform = `translate(-50%, -50%) translate(${((_v3.x + 1) / 2 * latime).toFixed(1)}px, ${((1 - _v3.y) / 2 * inaltime).toFixed(1)}px)`;
  }
  if (mod === 'mers') { const PLAN = PLANURI[cameraAcum?.et ? 1 : 0]; eu2.style.left = (eu.x - PLAN.x0) / (PLAN.x1 - PLAN.x0) * 100 + '%'; eu2.style.top = (eu.z - PLAN.y0) / (PLAN.y1 - PLAN.y0) * 100 + '%'; eu2.style.transform = `translate(-50%, -50%) rotate(${-eu.yaw}rad)`; const f = $('foaie-' + (cameraAcum?.et ? 1 : 0)); if (eu2.parentNode !== f) f.append(eu2); }
}
document.querySelectorAll('button[data-nivel]').forEach(b => { b.onclick = () => {
  const n = b.dataset.nivel; orb.singur = false; if (mod === 'casa') return puneNivel(n);
  opreste(); inchidePlan(); $('indicatie').classList.add('ascuns'); cuFade(() => { puneNivel(n); orb._r = orb.r; orb._ty = orb.ty; orb._tz = orb.tz; orb._pitch = orb.pitch; orb._yaw = orb.yaw; puneMod('casa'); });
}; });
document.querySelectorAll('button[data-et]').forEach(b => { b.onclick = () => etajPlan(+b.dataset.et); });
$('intra').onclick = () => cuFade(() => { puneMod('mers'); continua(); });
$('opreste').onclick = () => auto.merge ? opreste() : continua();
if (INCADRAT) { document.body.classList.add('incadrat'); $('inchide').hidden = false; $('inchide').onclick = () => parent.postMessage({ hv: 'inchide-turul' }, location.origin); }
$('deschide-plan').onclick = () => { const d = document.body.classList.toggle('cu-plan'); $('deschide-plan').setAttribute('aria-expanded', d); };
$('inchide-plan').onclick = inchidePlan;
document.querySelectorAll('[data-lumina]').forEach(b => { b.onclick = () => { tinta = +b.dataset.lumina; document.querySelectorAll('[data-lumina]').forEach(q => q.setAttribute('aria-pressed', q === b)); cere(); }; });
$('ecran').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {});
if (!document.documentElement.requestFullscreen) $('ecran').hidden = true;
document.addEventListener('visibilitychange', () => { ultim = performance.now(); cere(); });
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); $('mesaj').hidden = false; });

// ---------------------------------------------------------------- bucla: se desenează doar când se schimbă ceva
let ultim = performance.now(), lent = 0, repaus = 0, coada = [], fr = 0, vazut = true;
new IntersectionObserver(e => { vazut = e[e.length - 1].isIntersecting; }, { threshold: .15 }).observe(canvas);
function cadru(acum) {
  const dt = Math.min(mod === 'mers' && auto.merge ? .1 : .05, (acum - ultim) / 1000), real = acum - ultim; ultim = acum; let act = false;
  if (!vazut) { requestAnimationFrame(cadru); return; }
  if (seara !== tinta) {
    const pas = Math.min(.3, real / 1000) / 1.1; seara = tinta > seara ? Math.min(tinta, seara + pas) : Math.max(tinta, seara - pas); aplicaLumina();
    const ac = mod === 'mers' && cameraAcum ? (GRUP_ENV[cameraAcum.grup] || cameraAcum.grup) : 'afara'; if (fr++ % 4 === 0) compuneEnv(ac);
    if (seara === tinta) coada = Object.keys(ENV); act = true;
  } else if (coada.length) { compuneEnv(coada.shift()); act = true; }
  if (mod === 'mers') act = (auto.merge ? !auto.mana && pasAuto(dt) : mergi(dt)) || act;
  act = pasPoarta(dt) || act;
  const um = laUmbra();
  if (umbra !== um) { const pas = redus ? 1 : Math.min(.3, real / 1000) / .7; umbra = um > umbra ? Math.min(um, umbra + pas) : Math.max(um, umbra - pas); aplicaLumina(); act = true; }
  act = pozeazaCamera(dt) || act;
  if (act || deRandat) {
    deRandat = false; camera.updateMatrixWorld();
    if (act && real < 200) {                          // rezoluția scade doar dacă dispozitivul nu ține pasul
      lent = real > 26 ? lent + 1 : Math.max(0, lent - .34);
      if (lent > 10 && rez > .8) { rez = Math.max(.8, rez * .85); renderer.setPixelRatio(rez); renderer.setSize(latime, inaltime, false); lent = 0; }
    }
    if (rezMare) { rezMare = false; renderer.setPixelRatio(rez); renderer.setSize(latime, inaltime, false); }
    deseneaza(); repaus = acum;
  } else if (!rezMare && acum - repaus > 260 && rez < DPR) { rezMare = true; renderer.setPixelRatio(DPR); renderer.setSize(latime, inaltime, false); deseneaza(); }
  requestAnimationFrame(cadru);
}
let rezMare = false;
function deseneaza() { renderer.info.reset?.(); randeazaOglinda(); renderer.render(scena, camera); etichete(); }

// ---------------------------------------------------------------- pornire: întâi exteriorul și livingul, apoi celelalte camere
for (const g of Object.keys(HARTI.grupuri)) grupLumina(g);
grupLumina('verde');
aplicaLumina(); vizibile();
const PRIMA = new Set(['ext', 'curte', 'departe', 'terasa', 'verde', 'living', 'hol', 'scara', 'dormitor_3', ...(CADRU_FIX ? [...PAR, ...ET, 'hol_e'] : [])]);
const ramase = {};
await Promise.all([...ASTEAPTA.filter(a => PRIMA.has(a.g)).map(a => a.p), incarcaEnv('afara'), incarcaEnv('living'), incarcaEnv('terasa'), incarcaEnv('hol')]);
if (Q.get('lumina') === 'seara') { seara = tinta = 1; document.querySelectorAll('[data-lumina]').forEach(q => q.setAttribute('aria-pressed', q.dataset.lumina === '1')); }
const restEnv = Object.keys(CUTII).filter(n => !ENV[n]?.a).sort((a, b) => (b === Q.get('camera')) - (a === Q.get('camera')));
const rest = (async () => { for (const n of restEnv) await incarcaEnv(n); })();
for (const a of ASTEAPTA) if (!PRIMA.has(a.g)) ramase[a.g] = Promise.all([ramase[a.g], a.p]);
for (const g of PRIMA) INCARCATE.add(g); for (const g in ramase) ramase[g].then(() => INCARCATE.add(g));
for (const c of CAMERE) if (!ramase[c.grup]) INCARCATE.add(c.grup);
if (CADRU_FIX) { await rest; document.body.classList.add('fix'); mod = 'mers'; }
aplicaLumina(); for (const n of Object.keys(ENV)) compuneEnv(n);
gataPrima = true;
if (CADRU_FIX) { [eu.x, eu.z] = CADRU_FIX; eu.y = CADRU_FIX[2] - 1.5; puneMod('mers'); }
else { orb.yaw = orb._yaw = .62; puneNivel('ext'); orb._r = orb.r * 1.35; orb._pitch = .5; if (Q.get('camera') || Q.get('nivel')) puneMod('casa'); else { laPoarta(); puneMod('mers'); auto.merge = true; } butonAuto(); }
document.body.classList.add('gata');
requestAnimationFrame(t => { ultim = t; cadru(t); });
if (auto.merge) (function pregateste(i) { if (i < TRASEU.length) setTimeout(() => { legCache(i); pregateste(i + 1); }, i < 2 ? 60 : 700); })(1);
if (Q.get('camera')) intraIn(Q.get('camera'));
if (Q.get('nivel')) { orb.singur = false; puneNivel(Q.get('nivel'), 0); }
await Promise.all([rest, ...Object.values(ramase)]);
window.__tur = { vedere: a => { CADRU_FIX = a; [eu.x, eu.z] = a; eu.y = a[2] - 1.5; mod = ''; document.body.classList.add('fix'); puneMod('mers'); deseneaza(); return cameraAcum?.id; }, seara: v => { seara = tinta = v; aplicaLumina(); for (const n of Object.keys(ENV)) compuneEnv(n); cere(); }, eu, orb, scena, renderer, camera, drum, podea, intraIn, puneNivel, GR, NOD, get camera_acum() { return cameraAcum?.id; }, get mod() { return mod; }, get rez() { return rez; }, get drumActiv() { return eu.drum; }, cere, NIV, CAMERE, CASA, auto, poarta, legCache, opreste, continua, TRASEU, LOC, avans: (s, f = 60) => { const r = []; for (let i = 0; i < s * f && auto.merge; i++) { pasAuto(1 / f); pasPoarta(1 / f); r.push([eu.x, eu.z, eu.y, eu.yaw, eu.pitch, auto.v, auto.i, auto.faza === 'merge' ? 1 : 0]); } umbra = laUmbra(); aplicaLumina(); pozeazaCamera(0); camera.updateMatrixWorld(); deseneaza(); return r; } };
document.body.classList.add('complet');
