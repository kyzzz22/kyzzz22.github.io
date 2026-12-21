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
  uWarmth: { value: 0.35 }, uPower: { value: 1 }, uPeriod: { value: 4.2 }, uDPR: { value: 1 },
};
export function applyLight(L) {
  const v = new THREE.Vector3(L.side * 0.9, 0.25 + Math.max(0, L.elev) * 0.9, 0.85).normalize();
  U.uL.value.copy(v);
  U.uWarm.value.setRGB(...L.warm.map((x) => x / 255), THREE.SRGBColorSpace);
  U.uFill.value.setRGB(...L.dark.map((x) => x / 255), THREE.SRGBColorSpace);
  U.uWarmth.value = L.warmth; U.uPower.value = L.power;
}

const VERT = /* glsl */`
  varying vec3 vN; varying vec3 vV; varying vec2 vUv;
  void main(){
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position,1.);
    vN = normalize(normalMatrix * normal); vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;
const FRAG = /* glsl */`
  uniform sampler2D map; uniform float hasMap; uniform vec3 base;
  uniform vec3 uL, uInk, uWarm, uFill; uniform float uWarmth, uPower, uPeriod, uDPR, uFlash, uShine, uAlive, uRevealY, uTint;
  varying vec3 vN; varying vec3 vV; varying vec2 vUv;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main(){
    if(gl_FragCoord.y > uRevealY) discard;
    vec3 c = hasMap > .5 ? texture2D(map, vUv).rgb * base : base;
    float alb = smoothstep(.08, .85, dot(c, vec3(.299,.587,.114)));
    vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
    vec3 v = normalize(vV);
    float ndl = dot(n, uL);
    float diff = .07 + .93 * max(ndl, 0.);
    float spec = pow(max(dot(n, normalize(uL + v)), 0.), 36.) * .55;
    float nv = max(dot(n, v), 0.);
    float I = diff * alb * uPower + spec + uFlash;
    vec2 p = gl_FragCoord.xy / uDPR;
    float u = (p.x * .17 - p.y * .985) / uPeriod + n.y * .9 + n.x * .5;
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
    cov = max(cov, smoothstep(.22, .06, nv) * .95);
    vec3 line = mix(uInk, uWarm, uWarmth * clamp(ndl, 0., 1.) * .85);
    // 有颜色的部位（腮红、舌头、嘴）保留一点自己的颜色
    float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), sat = mx > .01 ? (mx - mn) / mx : 0.;
    vec3 hue = mx > .01 ? c / mx : vec3(1.);
    float tint = smoothstep(.28, .5, (c.r - c.g) / max(c.r, .01)) * step(c.b, c.r * .95) * uTint;
    line = mix(line, mix(hue, vec3(1.), .25), tint);
    vec3 fill = mix(uFill, uFill * .4 + hue * .35, tint * .6);
    vec3 col = mix(fill, line, cov);
    // 刻刀：正在刻的那一行发亮
    col = mix(col, uInk, smoothstep(4. * uDPR, 0., uRevealY - gl_FragCoord.y) * step(uRevealY, 1e5));
    // 活过来：变回原本的颜色，再一点点刻回线条
    if(uAlive > 0.){
      vec3 full = c * (.55 + .6 * max(ndl, 0.)) + spec * .5;
      float h = mix(hash(floor(gl_FragCoord.xy / (2. * uDPR))), fract(u), .55);
      col = mix(col, full, smoothstep(0., .12, uAlive * 1.12 - h));
    }
    gl_FragColor = vec4(col, 1.);
    #include <colorspace_fragment>
  }`;

export function engraveMaterial(src) {
  const map = src.map || null;
  return new THREE.ShaderMaterial({
    uniforms: { ...U, map: { value: map }, hasMap: { value: map ? 1 : 0 }, base: { value: (src.color || new THREE.Color(1, 1, 1)).clone() }, uFlash: { value: 0 }, uShine: { value: 0 }, uAlive: { value: 0 }, uRevealY: { value: 1e6 }, uTint: { value: 1 } },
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
  pivot.userData = { name, mats, inner, k, w: size.x * k, d: size.z * k };
  return pivot;
}
export { THREE };
