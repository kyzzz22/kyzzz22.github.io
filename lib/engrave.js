// 版画风 3D：同一套光照给主页和扭蛋机检视台用
import * as THREE from './three.js';

/* ---------- 一天里的光 ---------- */
const KEYS = [
  [0, '#070d4a', '#aab8ff', 0.2, 0.55], [5, '#0b1670', '#ffb08a', 0.3, 0.6], [6.5, '#1a2ad6', '#ffb38a', 0.9, 0.85],
  [9, '#0a24ff', '#fff1d6', 0.35, 1], [15, '#0a24ff', '#fff1d6', 0.35, 1], [17.5, '#2a22c4', '#ff9a5c', 1, 0.9],
  [19, '#141a8a', '#ff8a6a', 0.5, 0.7], [21, '#08104f', '#aab8ff', 0.2, 0.55], [24, '#070d4a', '#aab8ff', 0.2, 0.55]];
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
export const rgb = (c, a = 1) => `rgba(${c.map(Math.round).join(',')},${a})`;
const PHASES = [[5, '深夜'], [7, '黎明'], [11, '早上'], [14, '中午'], [17, '下午'], [19, '傍晚'], [24, '夜里']];
export const phaseName = (h) => PHASES.find(([e]) => h < e)[1];
export const hourNow = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };

export function computeLight(h) {
  h = ((h % 24) + 24) % 24;
  const i = KEYS.findIndex((k) => k[0] > h), a = KEYS[i - 1], b = KEYS[i], t = (h - a[0]) / (b[0] - a[0]);
  const bg = mix(hex(a[1]), hex(b[1]), t), warm = mix(hex(a[2]), hex(b[2]), t);
  const warmth = a[3] + (b[3] - a[3]) * t, power = a[4] + (b[4] - a[4]) * t;
  const day = h >= 6 && h <= 18, th = day ? (h - 6) / 12 * Math.PI : (((h - 18 + 24) % 24) / 12) * Math.PI;
  const elev = Math.sin(th), side = -Math.cos(th);
  return { h, bg, warm, warmth, power, day, elev, side, night: !(h >= 6 && h <= 18.3), ink: [244, 245, 255], dark: bg.map((v) => v * 0.5) };
}

/* ---------- 材质 ---------- */
export const U = {
  uL: { value: new THREE.Vector3(0.4, 0.6, 0.7).normalize() },
  uInk: { value: new THREE.Color(0xf4f5ff) }, uWarm: { value: new THREE.Color(0xfff1d6) }, uFill: { value: new THREE.Color(0x05127f) },
  uWarmth: { value: 0.35 }, uPower: { value: 1 }, uPeriod: { value: 4.2 }, uDPR: { value: 1 }, uInv: { value: 0 },
};
export function applyLight(L) {
  const v = new THREE.Vector3(L.side * 0.9, 0.25 + Math.max(0, L.elev) * 0.9, 0.85).normalize();
  U.uL.value.copy(v);
  U.uWarm.value.setRGB(...L.warm.map((x) => x / 255), THREE.SRGBColorSpace);
  U.uFill.value.setRGB(...L.dark.map((x) => x / 255), THREE.SRGBColorSpace);
  U.uWarmth.value = L.warmth; U.uPower.value = L.power;
}

const VERT = /* glsl */`
  // 模型没有骨骼，动作在这里做：先换到“身高为 1”的坐标，转头、点头、左右弯、抖
  uniform mat4 uToP, uFromP; uniform float uTw, uNd, uBd, uNeck; uniform vec2 uWv;
  varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vP;
  void main(){
    vUv = uv;
    vec3 q = (uToP * vec4(position,1.)).xyz, nn = mat3(uToP) * normal;
    vP = q;
    float h = smoothstep(uNeck - .16, uNeck + .12, q.y);
    float a = uTw * h, ca = cos(a), sa = sin(a);
    mat3 ry = mat3(ca,0.,-sa, 0.,1.,0., sa,0.,ca);
    q = ry * q; nn = ry * nn;
    a = uNd * h; ca = cos(a); sa = sin(a);
    mat3 rx = mat3(1.,0.,0., 0.,ca,sa, 0.,-sa,ca);
    q = rx * (q - vec3(0.,uNeck,0.)) + vec3(0.,uNeck,0.); nn = rx * nn;
    q.x += uBd * q.y * q.y + uWv.x * sin(q.y * 9. + uWv.y) * q.y;
    vec4 mv = modelViewMatrix * uFromP * vec4(q,1.);
    vN = normalize(normalMatrix * (mat3(uFromP) * nn)); vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;
const FRAG = /* glsl */`
  uniform sampler2D map; uniform float hasMap; uniform vec3 base;
  uniform vec3 uL, uInk, uWarm, uFill; uniform float uWarmth, uPower, uPeriod, uDPR, uFlash, uShine, uAlive, uRevealY, uTint, uFine, uInv, uBlink;
  uniform vec4 uEye0, uEye1;
  varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vP;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main(){
    if(gl_FragCoord.y > uRevealY) discard;
    vec3 c = hasMap > .5 ? texture2D(map, vUv).rgb * base : base;
    // 眼睛：小尺寸也要看得清；眨眼时换成一条弯弯的线
    float eye = 0., ring = 0., glint = 0.;
    for(int i = 0; i < 2; i++){
      vec4 E = i == 0 ? uEye0 : uEye1;
      if(E.z <= 0. || vP.z < 0.) continue;
      vec2 d0 = (vP.xy - E.xy) / vec2(E.z, E.w);
      float r0 = length(d0);
      ring = max(ring, smoothstep(2.3, 1.9, r0));
      float open = smoothstep(1.2, 1., length(vec2(d0.x, d0.y / max(1. - uBlink, .02))));
      float lid = smoothstep(.34, .18, abs(d0.y + .35 * d0.x * d0.x - .2)) * smoothstep(1.5, 1.3, abs(d0.x));
      eye = max(eye, mix(open, lid, smoothstep(.6, .85, uBlink)));
      glint = max(glint, smoothstep(.4, .28, length(d0 - vec2(-.3, .38))) * (1. - smoothstep(.2, .5, uBlink)));
    }
    if(ring > 0.) c = mix(c, vec3(.86, .74, .5), ring);
    float alb = smoothstep(.08, .85, dot(c, vec3(.299,.587,.114)));
    vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
    vec3 v = normalize(vV);
    float ndl = dot(n, uL);
    float diff = .07 + .93 * max(ndl, 0.);
    float spec = pow(max(dot(n, normalize(uL + v)), 0.), 36.) * .55;
    float nv = max(dot(n, v), 0.);
    float I = diff * alb * uPower + spec + uFlash;
    vec2 p = gl_FragCoord.xy / uDPR;
    float u = (p.x * .17 - p.y * .985) / (uPeriod * (1. - .4 * uFine)) + (n.y * .9 + n.x * .5) * (1. - .75 * uFine);
    float d = abs(fract(u) - .5);
    float w = pow(clamp(I, 0., 1.), 1.25) * .42;
    float aa = fwidth(u) * .8;
    float cov = w <= .001 ? 0. : smoothstep(w + aa, w - aa, d);
    // 闪卡：第二组斜线，随视角流动
    if(uShine > 0.){
      float u2 = (p.x * .8 + p.y * .6) / (uPeriod * 1.6) + n.x * 6. + n.y * 3.;
      float band = smoothstep(.75, 1., sin(u2 * .35 + n.x * 4.) );
      float d2 = abs(fract(u2) - .5);
      cov = max(cov, band * uShine * smoothstep(.2 + aa, .2 - aa, d2));
    }
    cov = mix(cov, max(cov, smoothstep(.15, 1.05, I) * .7), uFine * .3);
    cov = mix(max(cov, smoothstep(.22, .06, nv) * .95), min(cov, smoothstep(.1, .3, nv)), uInv);
    cov = max(mix(cov, max(cov, .72), ring * (1. - eye)) * (1. - eye), glint);
    vec3 line = mix(uInk, uWarm, uWarmth * clamp(ndl, 0., 1.) * .85);
    // 有颜色的部位（腮红、舌头、嘴）保留一点自己的颜色
    float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), sat = mx > .01 ? (mx - mn) / mx : 0.;
    vec3 hue = mx > .01 ? c / mx : vec3(1.);
    float tint = smoothstep(.44, .6, (c.r - c.g) / max(c.r, .01)) * step(c.b, c.r * .95) * uTint;
    line = mix(line, mix(hue, vec3(1.), .25), tint);
    vec3 fill = mix(uFill, uFill * .4 + hue * .35, tint * .6);
    vec3 col = mix(fill, line, cov);
    // 刻刀：正在刻的那一行发亮
    col = mix(col, uInk, smoothstep(4. * uDPR, 0., uRevealY - gl_FragCoord.y) * step(uRevealY, 1e5));
    vec3 eyeCol = mix(vec3(.02), vec3(1.), glint);
    // 活过来：变回原本的颜色，再一点点刻回线条
    if(uAlive > 0.){
      vec3 full = c * (.55 + .6 * max(ndl, 0.)) + spec * .5;
      float h = mix(hash(floor(gl_FragCoord.xy / (2. * uDPR))), fract(u), .55);
      full = mix(full, eyeCol, max(eye, glint));
      col = mix(col, full, smoothstep(0., .12, uAlive * 1.12 - h));
    }
    gl_FragColor = vec4(col, 1.);
    #include <colorspace_fragment>
  }`;

// 每个角色眼睛的位置和半径（身高为 1），脖子的高度
const FACE = {
  naiwa: [-.116, .858, .127, .855, .027, .6], 'naiwa-side': null, xiaonaiwa: [-.193, .793, .089, .826, .026, .55], naidan: [-.135, .798, .132, .798, .03, .4],
  naishu: [-.107, .75, .1, .75, .022, .58], naidou: [-.267, .667, .263, .666, .044, .25], naigou: [-.117, .807, .118, .807, .022, .5], naifen: [-.062, .959, .057, .959, .016, .72],
  naiji: [-.093, .728, .11, .728, .024, .5], naimao: [-.12, .707, .216, .71, .03, .45], naishi: [-.113, .744, .085, .747, .023, .55], dounai: [-.093, .728, .101, .728, .021, .55],
  naitu: [-.089, .581, .085, .581, .018, .45], naiyu: [0, .901, .166, .895, .017, .6], naicha: [-.242, .796, .033, .796, .027, .3], naiping: [-.078, .886, .076, .885, .013, .55], sigma: [-.133, .863, .128, .863, .028, .72],
};
const deform = () => ({ uToP: { value: new THREE.Matrix4() }, uFromP: { value: new THREE.Matrix4() }, uTw: { value: 0 }, uNd: { value: 0 }, uBd: { value: 0 }, uNeck: { value: 0.6 }, uWv: { value: new THREE.Vector2() },
  uBlink: { value: 0 }, uEye0: { value: new THREE.Vector4() }, uEye1: { value: new THREE.Vector4() } });
export function engraveMaterial(src) {
  const map = src.map || null;
  return new THREE.ShaderMaterial({
    uniforms: { ...U, map: { value: map }, hasMap: { value: map ? 1 : 0 }, base: { value: (src.color || new THREE.Color(1, 1, 1)).clone() }, uFlash: { value: 0 }, uShine: { value: 0 }, uAlive: { value: 0 }, uRevealY: { value: 1e6 }, uTint: { value: 1 }, uFine: { value: 0 }, ...deform() },
    vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide,
  });
}

/* ---------- 加载模型 ---------- */
let loader;
const cache = {};
export async function loadCharacter(name, base = '/m/', opts = {}) {
  if (!loader) {
    const { GLTFLoader, MeshoptDecoder } = await import('./three.js');
    loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  }
  cache[name] ||= loader.loadAsync(base + name + '.glb');
  const gltf = await cache[name];
  const g = gltf.scene.clone(true);
  const mats = [];
  g.traverse((o) => { if (!o.isMesh) return; if (opts.raw) { o.material = o.material.clone(); o.castShadow = true; o.receiveShadow = false; } else o.material = engraveMaterial(o.material); mats.push(o.material); });
  const box = new THREE.Box3().setFromObject(g), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  g.position.set(-c.x, -box.min.y, -c.z);
  const k = 1 / size.y;
  const inner = new THREE.Group(); inner.add(g); inner.scale.setScalar(k);
  const pivot = new THREE.Group(); pivot.add(inner);
  const D = deform(), f = FACE[name];
  if (!opts.raw) {
    if (f) { D.uEye0.value.set(f[0], f[1], f[4], f[4] * 1.08); D.uEye1.value.set(f[2], f[3], f[4], f[4] * 1.08); D.uNeck.value = f[5]; }
    pivot.updateMatrixWorld(true);
    g.traverse((o) => {
      if (!o.isMesh) return;
      Object.assign(o.material.uniforms, D, { uToP: { value: o.matrixWorld.clone() }, uFromP: { value: o.matrixWorld.clone().invert() } });
    });
  }
  pivot.userData = { D, name, mats, inner, k, w: size.x * k, d: size.z * k };
  return pivot;
}
export { THREE };
