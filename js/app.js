import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { t, getLang, setLang, applyI18n } from "./i18n.js";
import { Music } from "./music.js";
import { HandTracker } from "./hands.js";
import {admin,rows,change,dirty,viewerLink,publish,download} from "./vault.js?v=g4";

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- config
const THEMES = {
  classic: {
    foliage: ["#0f5c2e", "#1f7a3a", "#2f9e4f", "#5fcf7a"],
    garland: ["#ffd56b", "#fff2c2"],
    ornaments: ["#ff4d5e", "#ffd56b", "#7ec8ff", "#ffffff", "#ff9f43"],
    core: "#fff4d6",
    mid: ["#ffcf70", "#ff7eb3"],
    outer: ["#6c8cff", "#9b6bff", "#55d6ff"],
    star: "#ffd56b",
    accent: "#ffd56b",
  },
  frost: {
    foliage: ["#3f7fd8", "#5fb3ff", "#9fd8ff", "#dff4ff"],
    garland: ["#ffffff", "#cfe9ff"],
    ornaments: ["#ffffff", "#9fd8ff", "#c6b3ff", "#7ee0ff"],
    core: "#ffffff",
    mid: ["#a8d8ff", "#c9b8ff"],
    outer: ["#3f6bff", "#7a5cff", "#3fd0ff"],
    star: "#e8f6ff",
    accent: "#bfe3ff",
  },
  blossom: {
    foliage: ["#d94f8a", "#ff5f9e", "#ff8fb8", "#ffc2d9"],
    garland: ["#ffe08a", "#fff0c9"],
    ornaments: ["#ffffff", "#ffd56b", "#ff4d7a", "#c39bff"],
    core: "#fff0f6",
    mid: ["#ffb3d1", "#ffd08a"],
    outer: ["#b06bff", "#ff6bb5", "#6b9bff"],
    star: "#ffe08a",
    accent: "#ffb3d1",
  },
};

const TREE = { base: -5, height: 11, radius: 4.3 };
const GALAXY_TILT = 0.42;
const touchDevice = matchMedia("(pointer: coarse)").matches;
const mobileViewport = innerWidth < 640;
const tabletViewport = innerWidth < 1024 || touchDevice;
const lowMemoryDevice = (navigator.deviceMemory && navigator.deviceMemory <= 4) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4);
const small = touchDevice || innerWidth < 720;
const COUNT = lowMemoryDevice ? (mobileViewport ? 3400 : tabletViewport ? 5200 : 8200) : (mobileViewport ? 5200 : tabletViewport ? 8500 : 16000);
const MAX_REC_SECONDS = 60;

const state = {
  mode: "tree",
  expansion: 0,
  mix: 0,
  draggingExpansion: false,
  manualMode: true,
  beat: 0,
  theme: THEMES[localStorage.getItem("sm-theme")] ? localStorage.getItem("sm-theme") : "classic",
  focused: null,
  lastHandAt: 0,
  // What the recording shows in its corner while the camera is on.
  recHand: ["skeleton", "video", "none"].includes(localStorage.getItem("sm-rec-hand")) ? localStorage.getItem("sm-rec-hand") : "skeleton",
};

// ---------------------------------------------------------------- renderer
const canvas = $("scene");
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !touchDevice, powerPreference: "high-performance" });
} catch (e) {
  $("loader").querySelector("p").textContent = t("noWebgl");
  throw e;
}
const pixelRatioLimit = () => innerWidth < 640 ? 1.25 : innerWidth < 1024 ? 1.5 : 1.75;
renderer.setPixelRatio(Math.min(devicePixelRatio, pixelRatioLimit()));
renderer.setSize(innerWidth, innerHeight);

const scene = new THREE.Scene();
scene.background = new THREE.Color("#05060d");
const photoScene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 300);
camera.position.set(0, 2.6, mobileViewport ? 29 : tabletViewport ? 25.5 : 22.5);

const controls = new OrbitControls(camera, canvas);
// Aim slightly above the tree's centre so the star clears the title on screen.
controls.target.set(0, 1.9, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.enablePan = false;
controls.minDistance = 6;
controls.maxDistance = 48;
controls.maxPolarAngle = Math.PI * 0.86;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.55;

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomBase = mobileViewport ? 0.52 : tabletViewport ? 0.66 : 0.82;
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), bloomBase, 0.5, 0.1);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ---------------------------------------------------------------- helpers
const rand = Math.random;
const gauss = () => (rand() + rand() + rand() - 1.5) / 1.5;
const smooth = (x) => x * x * (3 - 2 * x);
const color = new THREE.Color();

function dotTexture(inner = "rgba(255,255,255,1)", size = 64) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.35, "rgba(255,255,255,0.55)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------- particles
const kind = new Uint8Array(COUNT);
const pick = new Float32Array(COUNT);
const gRad = new Float32Array(COUNT);
const ornIdx = new Uint8Array(COUNT);

const aTree = new Float32Array(COUNT * 3);
const aGalaxy = new Float32Array(COUNT * 3);
const aColorA = new Float32Array(COUNT * 3);
const aColorB = new Float32Array(COUNT * 3);
const aSize = new Float32Array(COUNT);
const aRand = new Float32Array(COUNT);

const ornaments = Array.from({ length: 48 }, () => {
  const u = 0.04 + rand() * 0.86;
  const a = rand() * Math.PI * 2;
  const r = TREE.radius * (1 - u) * 0.98;
  return [Math.cos(a) * r, TREE.base + u * TREE.height, Math.sin(a) * r];
});
const ballDecor = [];
const treeGarlands = [];
const sceneDecorations = [];
const treeGifts = [];

for (let i = 0; i < COUNT; i++) {
  const r = rand();
  let x, y, z;
  pick[i] = rand();
  aRand[i] = rand();
  if (r < 0.64) {
    // Foliage: denser at the wide bottom, in soft tiers like branches.
    kind[i] = 0;
    const u = 1 - Math.sqrt(rand());
    const tier = (u * 6.5) % 1;
    const rr = TREE.radius * (1 - u) * (0.78 + 0.3 * tier) * Math.pow(rand(), 0.35);
    const a = rand() * Math.PI * 2;
    x = Math.cos(a) * rr;
    z = Math.sin(a) * rr;
    y = TREE.base + u * TREE.height - tier * 0.35;
    aSize[i] = 0.55 + rand() * 0.7;
  } else if (r < 0.82) {
    // Two golden garlands spiralling up.
    kind[i] = 1;
    const s = rand();
    const strand = i % 2;
    const a = s * Math.PI * 2 * 5.5 + strand * Math.PI;
    const rr = TREE.radius * (1 - s) * 1.04 + 0.08;
    x = Math.cos(a) * rr + gauss() * 0.05;
    z = Math.sin(a) * rr + gauss() * 0.05;
    y = TREE.base + s * TREE.height + gauss() * 0.05;
    aSize[i] = 0.9 + rand() * 0.8;
  } else if (r < 0.92) {
    // Baubles: small bright clusters.
    kind[i] = 2;
    const o = Math.floor(rand() * ornaments.length);
    ornIdx[i] = o;
    const [ox, oy, oz] = ornaments[o];
    x = ox + gauss() * 0.13;
    y = oy + gauss() * 0.13;
    z = oz + gauss() * 0.13;
    aSize[i] = 1.2 + rand() * 1.1;
  } else {
    // A glowing ring of light on the floor.
    kind[i] = 3;
    const a = rand() * Math.PI * 2;
    const rr = 1 + Math.pow(rand(), 0.6) * 6.5;
    x = Math.cos(a) * rr;
    z = Math.sin(a) * rr;
    y = TREE.base - 0.25 + gauss() * 0.05;
    aSize[i] = 0.4 + rand() * 0.6;
  }
  aTree.set([x, y, z], i * 3);

  // Galaxy: a three-armed spiral disc plus a sparse halo (stored flat, tilted in the shader).
  if (rand() < 0.16) {
    const rr = 7 + rand() * 18;
    const a = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    aGalaxy.set([Math.cos(a) * Math.sin(phi) * rr, Math.cos(phi) * rr * 0.45, Math.sin(a) * Math.sin(phi) * rr], i * 3);
    gRad[i] = 2;
  } else {
    const d = Math.pow(rand(), 0.8);
    const rr = 0.25 + d * 14.5;
    const arm = i % 3;
    const a = (arm / 3) * Math.PI * 2 + rr * 0.42 + gauss() * 0.32 * (1.1 - d * 0.5);
    aGalaxy.set(
      [Math.cos(a) * rr + gauss() * 0.4 * d, gauss() * 0.55 * (1.2 - d), Math.sin(a) * rr + gauss() * 0.4 * d],
      i * 3
    );
    gRad[i] = d;
  }
}

function applyTheme(name) {
  const th = THEMES[name];
  state.theme = name;
  localStorage.setItem("sm-theme", name);
  const set = (arr, i, hex, k = 1) => {
    color.set(hex).multiplyScalar(k);
    arr[i * 3] = color.r;
    arr[i * 3 + 1] = color.g;
    arr[i * 3 + 2] = color.b;
  };
  const tmp = new THREE.Color();
  for (let i = 0; i < COUNT; i++) {
    const p = pick[i];
    const p2 = (p * 7.31) % 1;
    // Tree colour
    if (kind[i] === 0) {
      if (p < 0.06) set(aColorA, i, th.garland[0], 1.1);
      else if (p < 0.09) set(aColorA, i, "#ffffff", 0.9);
      else set(aColorA, i, th.foliage[Math.floor(p2 * th.foliage.length)], 0.75 + p2 * 0.4);
    } else if (kind[i] === 1) set(aColorA, i, th.garland[p < 0.72 ? 0 : 1], 1.15);
    else if (kind[i] === 2) set(aColorA, i, th.ornaments[ornIdx[i] % th.ornaments.length], 1.2);
    else set(aColorA, i, th.garland[0], 0.45);

    // Galaxy colour by distance from the core
    const d = gRad[i];
    if (d === 2) set(aColorB, i, th.outer[Math.floor(p2 * th.outer.length)], 0.5 + p * 0.4);
    else if (d < 0.1) set(aColorB, i, th.core, 1.3);
    else if (d < 0.45) {
      color.set(th.core).lerp(tmp.set(th.mid[Math.floor(p2 * th.mid.length)]), (d - 0.1) / 0.35);
      aColorB.set([color.r, color.g, color.b], i * 3);
    } else {
      color.set(th.mid[Math.floor(p2 * th.mid.length)]).lerp(tmp.set(th.outer[Math.floor(p * th.outer.length)]), Math.min(1, (d - 0.45) / 0.45));
      aColorB.set([color.r, color.g, color.b], i * 3);
    }
  }
  if (particles) {
    particles.geometry.attributes.aColorA.needsUpdate = true;
    particles.geometry.attributes.aColorB.needsUpdate = true;
    star.material.color.set(th.star).multiplyScalar(0.7);
    starGlow.material.color.set(th.star);
  }
  ballDecor.forEach(({ mesh, colorIndex }) => {
    const c = th.ornaments[colorIndex % th.ornaments.length];
    mesh.material.color.set(c);
    mesh.material.emissive.set(c);
  });
  document.documentElement.style.setProperty("--accent", th.accent);
  document.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c.dataset.theme === name));
}

const geo = new THREE.BufferGeometry();
geo.setAttribute("position", new THREE.BufferAttribute(aTree, 3));
geo.setAttribute("aTree", new THREE.BufferAttribute(aTree, 3));
geo.setAttribute("aGalaxy", new THREE.BufferAttribute(aGalaxy, 3));
geo.setAttribute("aColorA", new THREE.BufferAttribute(aColorA, 3));
geo.setAttribute("aColorB", new THREE.BufferAttribute(aColorB, 3));
geo.setAttribute("aSize", new THREE.BufferAttribute(aSize, 1));
geo.setAttribute("aRand", new THREE.BufferAttribute(aRand, 1));
geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 40);

const uniforms = {
  uMix: { value: 0 },
  uTime: { value: 0 },
  uBeat: { value: 0 },
  uScale: { value: 1 },
  uDim: { value: 1 },
  uTilt: { value: GALAXY_TILT },
};

const particleMaterial = new THREE.ShaderMaterial({
  uniforms,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */ `
    attribute vec3 aTree;
    attribute vec3 aGalaxy;
    attribute vec3 aColorA;
    attribute vec3 aColorB;
    attribute float aSize;
    attribute float aRand;
    uniform float uMix, uTime, uBeat, uScale, uTilt;
    varying vec3 vColor;
    varying float vAlpha;
    mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
    void main() {
      vec3 g = aGalaxy;
      float rr = length(g.xz);
      g.xz = rot(uTime * 0.22 / (1.0 + rr * 0.22)) * g.xz;
      g.yz = rot(uTilt) * g.yz;

      float d = clamp(uMix * 1.6 - aRand * 0.6, 0.0, 1.0);
      float m = d * d * (3.0 - 2.0 * d);
      vec3 p = mix(aTree, g, m);
      float wave = sin(m * 3.14159);
      p.xz = rot(wave * (0.8 + aRand * 1.6)) * p.xz;
      p.y += wave * (aRand - 0.5) * 5.0;
      p += 0.035 * vec3(sin(uTime * 1.3 + aRand * 40.0), cos(uTime * 1.1 + aRand * 30.0), sin(uTime * 0.9 + aRand * 20.0));

      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      float tw = 0.6 + 0.4 * sin(uTime * (1.2 + aRand * 3.0) + aRand * 60.0);
      gl_PointSize = aSize * uScale * (0.85 + 0.3 * tw) * (1.0 + uBeat * 0.7 * aRand) / -mv.z;
      gl_Position = projectionMatrix * mv;
      vColor = mix(aColorA, aColorB, m);
      vAlpha = tw;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uDim;
    varying vec3 vColor;
    varying float vAlpha;
    void main() {
      float r = length(gl_PointCoord - 0.5);
      if (r > 0.5) discard;
      float a = pow(smoothstep(0.5, 0.0, r), 1.7);
      gl_FragColor = vec4(vColor * (0.55 + 0.9 * a), a * vAlpha * uDim);
    }
  `,
});
const particles = new THREE.Points(geo, particleMaterial);
scene.add(particles);

// Silhouette details from the reference: satin spirals, glass baubles and gift boxes.
scene.add(new THREE.AmbientLight(0xc8e6d6, 1.35));
const warmLight = new THREE.PointLight(0xffd58a, 52, 34, 2);
warmLight.position.set(-4, 7, 8);
scene.add(warmLight);
const coolLight = new THREE.PointLight(0x8dd9d0, 32, 28, 2);
coolLight.position.set(5, 2, -5);
scene.add(coolLight);

function helixCurve(turns, phase = 0, lift = 0) {
  const pts = [];
  for (let i = 0; i <= 480; i++) {
    const u = i / 480;
    const a = u * Math.PI * 2 * turns + phase;
    const r = TREE.radius * (1 - u) * 0.99 + 0.12;
    pts.push(new THREE.Vector3(Math.cos(a) * r, TREE.base + u * TREE.height + lift, Math.sin(a) * r));
  }
  return new THREE.CatmullRomCurve3(pts);
}
[
  { turns: 4.7, phase: 0, color: "#d6ad50", radius: 0.075 },
  { turns: 4.1, phase: Math.PI * 0.82, color: "#a82f31", radius: 0.052 },
  { turns: 3.55, phase: Math.PI * 1.38, color: "#e8d27c", radius: 0.037 },
].forEach((spec) => {
  const material = new THREE.MeshStandardMaterial({ color: spec.color, metalness: 0.38, roughness: 0.35, transparent: true, depthWrite: false });
  const ribbon = new THREE.Mesh(new THREE.TubeGeometry(helixCurve(spec.turns), 480, spec.radius, 7, false), material);
  scene.add(ribbon);
  treeGarlands.push(ribbon);
});

const baubleGeo = new THREE.SphereGeometry(0.14, 12, 10);
ornaments.forEach(([x, y, z], i) => {
  const material = new THREE.MeshStandardMaterial({ color: THEMES.classic.ornaments[i % THEMES.classic.ornaments.length], emissive: THEMES.classic.ornaments[i % THEMES.classic.ornaments.length], emissiveIntensity: 0.08, metalness: 0.18, roughness: 0.26 });
  const mesh = new THREE.Mesh(baubleGeo, material);
  mesh.scale.setScalar(0.72 + rand() * 0.9);
  scene.add(mesh);
  const tree = new THREE.Vector3(x * 1.015, y, z * 1.015);
  const a = i * 2.39996 + 0.8;
  const r = 5.2 + (i % 8) * 1.15;
  const galaxy = new THREE.Vector3(Math.cos(a) * r, ((i * 0.731) % 1 - 0.5) * 5.2, Math.sin(a) * r);
  ballDecor.push({ mesh, tree, galaxy, colorIndex: i });
});

const giftColors = ["#e7d7b5", "#b74750", "#c8dfd1", "#9b3438", "#d8c477"];
giftColors.forEach((giftColor, i) => {
  const group = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.68, 0.72), new THREE.MeshStandardMaterial({ color: giftColor, roughness: 0.52, metalness: 0.04, transparent: true }));
  const bandMat = new THREE.MeshStandardMaterial({ color: i % 2 ? "#e1c67a" : "#f5ece0", roughness: 0.4, transparent: true });
  const bandA = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.7, 0.74), bandMat);
  const bandB = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.7, 0.12), bandMat);
  group.add(box, bandA, bandB);
  const a = i * Math.PI * 2 / giftColors.length + 0.4;
  const tree = new THREE.Vector3(Math.cos(a) * (2.35 + (i % 2) * 0.45), TREE.base - 0.5, Math.sin(a) * (2.35 + (i % 2) * 0.45));
  group.position.copy(tree);
  group.rotation.y = a;
  group.scale.setScalar(0.72 + (i % 3) * 0.1);
  scene.add(group);
  const galaxy = new THREE.Vector3(Math.cos(a + 0.9) * (11 + i * 0.8), -3.6 + i * 1.45, Math.sin(a + 0.9) * (11 + i * 0.8));
  treeGifts.push({ group, tree, galaxy, meshes: [box, bandA, bandB] });
});

const floorRings = [];
for (let i = 0; i < 3; i++) {
  const curve = new THREE.EllipseCurve(0, 0, 2.6 + i * 0.72, 1.55 + i * 0.44, 0, Math.PI * 2, false, 0);
  const points = curve.getPoints(150).map((p) => new THREE.Vector3(p.x, TREE.base - 0.2 + i * 0.015, p.y));
  const ring = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 150, 0.018, 5, true), new THREE.MeshBasicMaterial({ color: i === 1 ? "#b8ddd1" : "#d7c879", transparent: true, opacity: 0.3, depthWrite: false }));
  scene.add(ring);
  floorRings.push(ring);
}

function makeSnowflakeTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.translate(64, 64);
  g.strokeStyle = "rgba(231,244,239,.95)";
  g.lineWidth = 4;
  g.lineCap = "round";
  for (let arm = 0; arm < 6; arm++) {
    g.save();
    g.rotate(arm * Math.PI / 3);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -54); g.stroke();
    for (const d of [0.38, 0.61, 0.82]) {
      g.beginPath(); g.moveTo(0, -54 * d); g.lineTo(-12, -54 * d - 12); g.moveTo(0, -54 * d); g.lineTo(12, -54 * d - 12); g.stroke();
    }
    g.restore();
  }
  return new THREE.CanvasTexture(c);
}
const snowflakeTexture = makeSnowflakeTexture();
const flakeSprites = [];
const flakeMat = new THREE.SpriteMaterial({ map: snowflakeTexture, color: "#d6e5e1", transparent: true, opacity: 0.7, depthWrite: false });
const FLAKE_COUNT = mobileViewport ? 22 : tabletViewport ? 34 : 48;
for (let i = 0; i < FLAKE_COUNT; i++) {
  const flake = new THREE.Sprite(flakeMat.clone());
  const size = 0.35 + rand() * 0.55;
  flake.scale.set(size, size, 1);
  flake.position.set((rand() - 0.5) * 35, -8 + rand() * 24, (rand() - 0.5) * 20);
  scene.add(flake);
  flakeSprites.push({ mesh: flake, speed: 0.35 + rand() * 0.65, phase: rand() * Math.PI * 2 });
}

const galaxyWords = document.createElement("div");
galaxyWords.className = "galaxy-words";
galaxyWords.id = "galaxyWords";
galaxyWords.setAttribute("aria-hidden", "true");
galaxyWords.innerHTML = '<span class="word-magic">MAGIC</span><span class="word-joy">JOY</span><span class="word-love">LOVE</span><span class="word-memories">MEMORIES</span><span class="word-christmas">CHRISTMAS</span>';
document.body.append(galaxyWords);

// ---------------------------------------------------------------- star topper
const starShape = new THREE.Shape();
for (let i = 0; i < 10; i++) {
  const r = i % 2 === 0 ? 0.62 : 0.26;
  const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
  i === 0 ? starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r) : starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
}
const star = new THREE.Mesh(
  new THREE.ExtrudeGeometry(starShape, { depth: 0.14, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2 }),
  new THREE.MeshBasicMaterial({ color: new THREE.Color(THEMES[state.theme].star).multiplyScalar(0.7) })
);
star.geometry.center();
scene.add(star);
const starGlow = new THREE.Sprite(
  new THREE.SpriteMaterial({ map: dotTexture(), color: THEMES[state.theme].star, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.38 })
);
starGlow.scale.setScalar(2);
scene.add(starGlow);
const STAR_TREE = new THREE.Vector3(0, TREE.base + TREE.height + 0.45, 0);
const STAR_GALAXY = new THREE.Vector3(0, 0, 0);

// ---------------------------------------------------------------- snow & distant stars
const SNOW = mobileViewport ? (lowMemoryDevice ? 220 : 360) : tabletViewport ? (lowMemoryDevice ? 400 : 700) : 1500;
const snowPos = new Float32Array(SNOW * 3);
const snowSpeed = new Float32Array(SNOW);
for (let i = 0; i < SNOW; i++) {
  snowPos.set([(rand() - 0.5) * 60, -14 + rand() * 34, (rand() - 0.5) * 60], i * 3);
  snowSpeed[i] = 0.4 + rand() * 0.9;
}
const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPos, 3));
const snow = new THREE.Points(
  snowGeo,
  new THREE.PointsMaterial({ size: 0.16, map: dotTexture(), transparent: true, opacity: 0.75, depthWrite: false, color: "#dfe8ff" })
);
scene.add(snow);

const FAR = 2400;
const farPos = new Float32Array(FAR * 3);
for (let i = 0; i < FAR; i++) {
  const v = new THREE.Vector3().randomDirection().multiplyScalar(90 + rand() * 60);
  farPos.set([v.x, v.y, v.z], i * 3);
}
const farGeo = new THREE.BufferGeometry();
farGeo.setAttribute("position", new THREE.BufferAttribute(farPos, 3));
scene.add(new THREE.Points(farGeo, new THREE.PointsMaterial({ size: 0.55, map: dotTexture(), transparent: true, opacity: 0.6, depthWrite: false })));

// ---------------------------------------------------------------- photos
const photos = [];
const raycaster = new THREE.Raycaster();
const PHOTO_COLLECTION = "magic-christmas-self-upload-v1";
const PHOTO_ALBUM_MODE_KEY = "sm-photo-album-mode-self-upload-v1";

function polaroid(source, caption) {
  const sw = source.width;
  const sh = source.height;
  const maxSide = 640;
  const k = maxSide / Math.max(sw, sh);
  const iw = Math.round(sw * k);
  const ih = Math.round(sh * k);
  const pad = Math.round(Math.max(iw, ih) * 0.055);
  const bottom = Math.round(Math.max(iw, ih) * 0.17);
  const c = document.createElement("canvas");
  c.width = iw + pad * 2;
  c.height = ih + pad + bottom;
  const g = c.getContext("2d");
  g.fillStyle = "#f6f1e6";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(source, pad, pad, iw, ih);
  g.fillStyle = "rgba(0,0,0,0.06)";
  g.fillRect(pad, pad, iw, 2);
  if (caption) {
    g.fillStyle = "#5a5148";
    g.font = `italic ${Math.round(bottom * 0.34)}px "Cormorant Garamond", serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(caption, c.width / 2, ih + pad + bottom / 2);
  }
  return c;
}

function textureFromCanvas(card) {
  const tex = new THREE.CanvasTexture(card);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

class Photo {
  constructor(source, { caption = "", id = null, demo = false, builtin = false, coverSource = null, fingerprint = null } = {}) {
    this.id = id;
    this.demo = demo;
    this.builtin = builtin;
    this.fingerprint = fingerprint;
    const card = polaroid(source, caption);
    this.aspect = card.width / card.height;
    this.actualTexture = textureFromCanvas(card);
    const cover = demo || !coverSource ? card : polaroid(coverSource, "");
    this.coverAspect = cover.width / cover.height;
    this.coverTexture = cover === card ? this.actualTexture : textureFromCanvas(cover);
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: this.coverTexture, transparent: true, side: THREE.DoubleSide, toneMapped: false })
    );
    this.mesh.userData.photo = this;
    this.treePos = new THREE.Vector3();
    this.gal = { r: 0, a: 0, y: 0 };
    this.focus = 0;
    this.phase = rand() * Math.PI * 2;
    photoScene.add(this.mesh);
  }
  dispose() {
    photoScene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.actualTexture.dispose();
    if (this.coverTexture !== this.actualTexture) this.coverTexture.dispose();
    this.mesh.material.dispose();
  }
}

function layoutPhotos() {
  const n = photos.length;
  photos.forEach((p, k) => {
    const u = 0.1 + 0.72 * (1 - (k + 0.5) / n);
    const a = k * 2.39996 + 0.5;
    const r = TREE.radius * (1 - u) + 0.55;
    p.treePos.set(Math.cos(a) * r, TREE.base + u * TREE.height, Math.sin(a) * r);
    const s = (k * 0.618034 + 0.31) % 1;
    p.gal = { r: 4.5 + s * 8, a: k * 2.39996, y: (((k * 0.414) % 1) - 0.5) * 4.5 };
  });
  $("photoCount").textContent = t("photoCount", { n: photos.filter((p) => !p.demo).length });
  $("memoryCount").textContent = `${photos.filter((p) => !p.demo).length} 张回忆`;
}

const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
function galaxyPos(p, time, out) {
  const a = p.gal.a + (time * 0.22) / (1 + p.gal.r * 0.22);
  out.set(Math.cos(a) * p.gal.r, p.gal.y, Math.sin(a) * p.gal.r);
  // same tilt as the particle shader (rotation about x)
  const c = Math.cos(GALAXY_TILT);
  const s = Math.sin(GALAXY_TILT);
  const y = out.y * c - out.z * s;
  const z = out.y * s + out.z * c;
  out.y = y;
  out.z = z;
  return out;
}

function updatePhotos(time, dt, m) {
  const fwd = camera.getWorldDirection(new THREE.Vector3());
  const focusDist = 6;
  const visH = 2 * focusDist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  // Sit a little below centre so the enlarged photo clears the title.
  const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
  const focusPos = camera.position.clone().addScaledVector(fwd, focusDist).addScaledVector(camUp, -visH * 0.06);
  photos.forEach((p) => {
    const target = state.focused === p ? 1 : 0;
    p.focus += (target - p.focus) * Math.min(1, dt * 5);
    galaxyPos(p, time, tmpV);
    const pos = p.treePos.clone().lerp(tmpV, m);
    pos.y += Math.sin(time * 1.2 + p.phase) * 0.06;
    pos.lerp(focusPos, smooth(p.focus));
    p.mesh.position.copy(pos);
    const f = smooth(p.focus);
    const aspect = THREE.MathUtils.lerp(p.coverAspect, p.aspect, f);
    const baseH = THREE.MathUtils.lerp(1.15, 1.75, m);
    const focusH = Math.min(visH * 0.62, (visH * 0.8 * camera.aspect) / aspect);
    const h = THREE.MathUtils.lerp(baseH, focusH, f);
    p.mesh.scale.set(aspect * h, h, 1);
    p.mesh.quaternion.copy(camera.quaternion);
    tmpQ.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.sin(time * 0.8 + p.phase) * 0.06 * (1 - p.focus));
    p.mesh.quaternion.multiply(tmpQ);
    const on = p.focus > 0.02;
    p.mesh.renderOrder = on ? 10 : 0;
    p.mesh.material.depthTest = !on;
  });
}

function focusPhoto(p) {
  state.focused = p;
  photos.forEach((photo) => {
    const texture = photo === p ? photo.actualTexture : photo.coverTexture;
    if (photo.mesh.material.map !== texture) {
      photo.mesh.material.map = texture;
      photo.mesh.material.needsUpdate = true;
    }
  });
  $("vignette").classList.toggle("on", !!p);
  $("memoryTools").classList.toggle("viewing", !!p);
  $("memoryViewerNav").hidden = !p;
  if (p) $("memoryViewerIndex").textContent = `${photos.indexOf(p) + 1}/${photos.length}`;
  if ($("manualPinch")) $("manualPinch").textContent = p ? "↩　放回照片" : "🤏　提取回忆";
  controls.autoRotate = !p;
}

function setManualMode(enabled) {
  state.manualMode = enabled;
  document.body.classList.toggle("manual-active", enabled);
  $("manualControls").hidden = !enabled;
  $("manualToggle").textContent = enabled ? "手动已开" : "手动操作";
  $("manualToggle").classList.toggle("active", enabled);
  $("systemPill").querySelector("span").textContent = enabled ? "手动模式已开启" : "视觉感应已开启";
  if (enabled && !tracker?.running) $("camStatus").textContent = "手动模式已开启";
}

function buildManualControls() {
  const panel = document.createElement("section");
  panel.id = "manualControls";
  panel.className = "manual-controls glass";
  panel.innerHTML = '<header><div><span class="manual-led"></span><strong>手动模式</strong><small>点击按钮代替手势</small></div><button id="manualCollapse" type="button" title="收起手动模式">收起</button></header><div class="manual-grid"><button id="manualGalaxy" type="button"><b>♧</b><span>张开手掌<small>展开星河</small></span></button><button id="manualTree" type="button"><b>✊</b><span>握紧拳头<small>聚成圣诞树</small></span></button><button id="manualSnow" type="button"><b>↻</b><span>手背朝前<small>搅动雪花</small></span></button><button id="manualWish" type="button"><b>✌</b><span>比出 V 字<small>切换祝福</small></span></button><button id="manualPinch" type="button"><b>🤏</b><span>提取回忆</span></button><button id="manualPhoto" type="button"><b>⇆</b><span>挥动手掌<small>切换照片</small></span></button><button id="manualRotateLeft" type="button"><b>↶</b><span>向左转<small>旋转视角</small></span></button><button id="manualRotateRight" type="button"><b>↷</b><span>向右转<small>旋转视角</small></span></button></div>';
  document.body.append(panel);

  const cameraActions = document.querySelector(".camera-actions");
  const toggle = document.createElement("button");
  toggle.id = "manualToggle";
  toggle.type = "button";
  toggle.className = "manual-toggle";
  toggle.textContent = "手动已开";
  toggle.title = "显示或隐藏手动操作";
  cameraActions.append(toggle);

  $("manualCollapse").onclick = () => setManualMode(false);
  $("manualToggle").onclick = () => setManualMode(!state.manualMode);
  $("manualGalaxy").onclick = () => setMode("galaxy");
  $("manualTree").onclick = () => setMode("tree");
  $("manualSnow").onclick = () => { snowSwirlUntil = performance.now() + 3000; toast("雪花开始旋转"); };
  $("manualWish").onclick = () => {
    wishIndex = (wishIndex + 1) % wishes.length;
    $("subtitle").textContent = wishes[wishIndex];
    toast("祝福已切换");
  };
  $("manualPinch").onclick = () => state.focused ? focusPhoto(null) : focusRandom();
  $("manualPhoto").onclick = focusRandom;
  $("manualRotateLeft").onclick = () => orbitBy(0.28, 0);
  $("manualRotateRight").onclick = () => orbitBy(-0.28, 0);
  $("systemPill").querySelector("span").textContent = "手动模式已开启";
}

function addMemoryViewerControls() {
  const nav = document.createElement("div");
  nav.className = "memory-viewer-nav";
  nav.id = "memoryViewerNav";
  nav.hidden = true;
  const button = (id, text, title) => {
    const el = document.createElement("button");
    el.id = id;
    el.type = "button";
    el.textContent = text;
    el.title = title;
    return el;
  };
  nav.append(button("memoryPrev", "‹", "上一张"));
  const index = document.createElement("span");
  index.id = "memoryViewerIndex";
  index.textContent = "1/10";
  nav.append(index, button("memoryNext", "›", "下一张"), button("memoryClose", "×", "收起照片"));
  $("memoryTools").append(nav);
  const step = (direction) => {
    const current = photos.indexOf(state.focused);
    if (!photos.length) return;
    focusPhoto(photos[(current + direction + photos.length) % photos.length]);
  };
  $("memoryPrev").onclick = () => step(-1);
  $("memoryNext").onclick = () => step(1);
  $("memoryClose").onclick = () => focusPhoto(null);
}

function focusRandom() {
  if (!photos.length) return;
  const pool = photos.filter((p) => p !== state.focused);
  focusPhoto(pool[Math.floor(rand() * pool.length)] || photos[0]);
}

function demoCard(i) {
  const style = ((i % 10) + 10) % 10;
  const c = document.createElement("canvas");
  c.width = [1, 4, 6, 8].includes(style) ? 480 : 640;
  c.height = c.width === 480 ? 640 : 480;
  const g = c.getContext("2d");
  const w = c.width, h = c.height;
  const fill = (color, x = 0, y = 0, width = w, height = h) => {
    g.fillStyle = color;
    g.fillRect(x, y, width, height);
  };
  const circle = (x, y, r, color) => {
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  };
  const polygon = (points, color) => {
    g.fillStyle = color;
    g.beginPath();
    points.forEach(([x, y], n) => n ? g.lineTo(x, y) : g.moveTo(x, y));
    g.closePath();
    g.fill();
  };
  const strokePath = (draw, color, width = 2) => {
    g.beginPath();
    draw();
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke();
  };
  const star = (x, y, r, color, points = 5) => {
    g.fillStyle = color;
    g.beginPath();
    for (let n = 0; n < points * 2; n++) {
      const a = -Math.PI / 2 + n * Math.PI / points;
      const radius = n % 2 ? r * 0.38 : r;
      n ? g.lineTo(x + Math.cos(a) * radius, y + Math.sin(a) * radius) : g.moveTo(x + Math.cos(a) * radius, y + Math.sin(a) * radius);
    }
    g.closePath();
    g.fill();
  };
  const leaf = (x, y, angle, color, scale = 1) => {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.fillStyle = color;
    g.beginPath();
    g.ellipse(0, 0, 24 * scale, 9 * scale, 0, 0, Math.PI * 2);
    g.fill();
    strokePath(() => { g.moveTo(-17 * scale, 0); g.lineTo(17 * scale, 0); }, "rgba(255,255,255,.34)", 1.2);
    g.restore();
  };

  if (style === 0) {
    // Hand painted evergreen on warm paper.
    fill("#efe4c9");
    fill("#234b3b", 18, 18, w - 36, h - 36);
    fill("#f5ecd8", 27, 27, w - 54, h - 54);
    star(w / 2, 77, 25, "#c78d42");
    polygon([[w / 2, 105], [w * .25, 325], [w * .75, 325]], "#31634b");
    polygon([[w / 2, 155], [w * .19, 390], [w * .81, 390]], "#244e3d");
    polygon([[w / 2, 225], [w * .12, 432], [w * .88, 432]], "#183d32");
    fill("#8f5e3e", w / 2 - 10, 402, 20, 36);
    [0, 1, 2].forEach((n) => strokePath(() => {
      g.moveTo(w * (.31 - n * .06), 230 + n * 70);
      g.quadraticCurveTo(w / 2, 270 + n * 70, w * (.69 + n * .06), 230 + n * 70);
    }, "#d9ad64", 4));
    for (let n = 0; n < 14; n++) circle(w * (.24 + rand() * .52), 155 + rand() * 245, 5 + rand() * 3, n % 2 ? "#b64e49" : "#d5ad61");
  } else if (style === 1) {
    // Tall midnight constellation chart.
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#121a43"); sky.addColorStop(1, "#3c3970");
    fill(sky);
    for (let n = 0; n < 7; n++) {
      const x = 42 + rand() * (w - 84), y = 50 + rand() * (h - 100);
      circle(x, y, n % 3 === 0 ? 3 : 1.5, "#f7dfaa");
    }
    circle(w * .63, h * .27, 54, "#f2d9a0");
    circle(w * .68, h * .24, 48, "#252653");
    const points = [[.2,.37],[.43,.48],[.65,.4],[.79,.58],[.49,.72],[.24,.68]];
    strokePath(() => { points.forEach(([x,y], n) => n ? g.lineTo(w*x,h*y) : g.moveTo(w*x,h*y)); }, "rgba(228,210,164,.65)", 1.5);
    points.forEach(([x,y], n) => circle(w*x, h*y, n % 2 ? 4 : 6, "#f7dfaa"));
    g.strokeStyle = "rgba(218,202,165,.45)"; g.lineWidth = 1;
    g.beginPath(); g.ellipse(w/2,h/2,w*.38,h*.25,-.45,0,Math.PI*2); g.stroke();
  } else if (style === 2) {
    // Vintage holiday postage stamp.
    fill("#bd6d64");
    for (let y = 12; y < h; y += 22) { circle(14, y, 7, "#f4dfc0"); circle(w - 14, y, 7, "#f4dfc0"); }
    for (let x = 12; x < w; x += 22) { circle(x, 14, 7, "#f4dfc0"); circle(x, h - 14, 7, "#f4dfc0"); }
    fill("#f5e8ce", 31, 31, w - 62, h - 62);
    g.strokeStyle = "#b75b52"; g.lineWidth = 3; g.strokeRect(43, 43, w - 86, h - 86);
    circle(w / 2, h / 2, Math.min(w,h) * .25, "#e8cfae");
    circle(w / 2, h / 2, Math.min(w,h) * .22, "#f5e8ce");
    for (let n = 0; n < 8; n++) {
      const a = n * Math.PI / 4;
      circle(w/2 + Math.cos(a)*65, h/2 + Math.sin(a)*65, 27, n%2 ? "#c56a5d" : "#718d68");
    }
    circle(w/2, h/2, 31, "#d6a34c");
    g.setLineDash([5, 5]); g.strokeStyle = "#9d4e49"; g.lineWidth = 2; g.strokeRect(53, 53, w - 106, h - 106); g.setLineDash([]);
  } else if (style === 3) {
    // Dark botanical card with holly leaves and berries.
    fill("#153d35");
    for (let n = 0; n < 10; n++) {
      const x = 55 + rand() * (w - 110), y = 45 + rand() * (h - 90);
      leaf(x, y, rand() * Math.PI, n % 2 ? "#6e986a" : "#315f4d", .8 + rand() * .45);
    }
    strokePath(() => { g.moveTo(w*.15,h*.78); g.bezierCurveTo(w*.38,h*.62,w*.57,h*.38,w*.84,h*.2); }, "#d3b773", 3);
    [[.28,.68],[.4,.58],[.51,.48],[.62,.39],[.73,.3]].forEach(([x,y],n) => {
      leaf(w*x,h*y,-.65,"#a6b77c",.85); leaf(w*x,h*y,.7,"#557c58",.78);
    });
    [[.8,.7],[.85,.74],[.78,.78],[.2,.25],[.25,.22],[.18,.2]].forEach(([x,y]) => circle(w*x,h*y,10,"#c95d54"));
    g.strokeStyle = "rgba(240,225,185,.55)"; g.lineWidth = 1; g.strokeRect(17,17,w-34,h-34);
  } else if (style === 4) {
    // Layered alpine landscape, pale and airy.
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#b8d7e3"); sky.addColorStop(1, "#f5e9d8"); fill(sky);
    circle(w*.76,h*.22,38,"#f5d9a0");
    polygon([[0,h*.73],[w*.22,h*.3],[w*.42,h*.68],[w*.68,h*.25],[w,h*.72],[w,h],[0,h]],"#7794a1");
    polygon([[w*.22,h*.3],[w*.13,h*.48],[w*.24,h*.44],[w*.31,h*.55],[w*.42,h*.68]],"#f7f1e8");
    polygon([[w*.68,h*.25],[w*.55,h*.48],[w*.68,h*.42],[w*.78,h*.54],[w*.86,h*.42],[w,h*.72]],"#f7f1e8");
    polygon([[0,h*.78],[w*.36,h*.58],[w*.61,h*.76],[w,h*.53],[w,h],[0,h]],"#aac2c3");
    polygon([[0,h*.86],[w*.24,h*.72],[w*.49,h*.88],[w*.76,h*.67],[w,h*.82],[w,h],[0,h]],"#d9e3dc");
    for (let n = 0; n < 8; n++) {
      const x = 20 + n*w/7, base = h*(.88 + rand()*.08), th = 30 + rand()*55;
      polygon([[x,base-th],[x-th*.35,base],[x+th*.35,base]], n%2 ? "#476f70" : "#335a5d");
    }
  } else if (style === 5) {
    // Burgundy and gold art-deco fan.
    fill("#55263b");
    fill("#6b3046", 16, 16, w-32, h-32);
    g.strokeStyle = "#d5ad69"; g.lineWidth = 3;
    for (let n = 0; n < 8; n++) {
      g.beginPath(); g.arc(w/2,h*.82,70+n*24,Math.PI*1.12,Math.PI*1.88); g.stroke();
    }
    for (let n = 0; n < 7; n++) {
      const x = 72+n*82;
      strokePath(() => { g.moveTo(w/2,h*.82); g.lineTo(x, h*.2); }, "rgba(229,194,126,.7)", 2);
      circle(x,h*.2,5,"#f3d48d");
    }
    polygon([[w/2,h*.28],[w*.64,h/2],[w/2,h*.72],[w*.36,h/2]],"#ddaf66");
    polygon([[w/2,h*.37],[w*.58,h/2],[w/2,h*.63],[w*.42,h/2]],"#873e51");
    g.strokeStyle="#edd19a";g.lineWidth=2;g.strokeRect(29,29,w-58,h-58);
  } else if (style === 6) {
    // Spring blossom branches on a soft blush ground.
    fill("#f5d9d6");
    const branch = (x,y,dx,dy) => strokePath(() => { g.moveTo(x,y); g.quadraticCurveTo(x+dx*.45,y+dy*.55,x+dx,y+dy); }, "#77574e", 5);
    branch(w*.18,h*.86,w*.59,-h*.66); branch(w*.48,h*.56,w*.38,-h*.38); branch(w*.46,h*.58,-w*.17,-h*.38);
    for (let n = 0; n < 20; n++) {
      const x = w*(.2+rand()*.63), y = h*(.15+rand()*.65), r = 8+rand()*7;
      for (let p = 0; p < 5; p++) {
        const a = p*Math.PI*2/5;
        circle(x+Math.cos(a)*r*.8,y+Math.sin(a)*r*.8,r*.62,n%2?"#d67f91":"#edabb4");
      }
      circle(x,y,3,"#d7a653");
    }
    g.fillStyle="rgba(255,255,255,.48)";g.fillRect(0,h*.83,w,h*.17);
  } else if (style === 7) {
    // Northern lights ribbon over a dark, quiet horizon.
    const night = g.createLinearGradient(0,0,0,h);
    night.addColorStop(0,"#142344");night.addColorStop(.65,"#214a5a");night.addColorStop(1,"#101d31");fill(night);
    for (let n=0;n<5;n++) circle(rand()*w,rand()*h*.55,1.5+rand()*2,"#d8e9df");
    [["rgba(72,202,164,.7)",.35],["rgba(88,190,206,.55)",.48],["rgba(150,132,214,.48)",.58]].forEach(([col, y],n)=>{
      g.fillStyle=col;g.beginPath();g.moveTo(0,h*y);
      g.bezierCurveTo(w*.27,h*(y-.23+n*.04),w*.54,h*(y+.18),w,h*(y-.13));
      g.lineTo(w,h*(y+.12));g.bezierCurveTo(w*.56,h*(y+.34),w*.24,h*(y-.04),0,h*(y+.18));g.closePath();g.fill();
    });
    polygon([[0,h*.83],[w*.22,h*.67],[w*.37,h*.78],[w*.57,h*.62],[w*.75,h*.79],[w,h*.65],[w,h],[0,h]],"#111b2d");
  } else if (style === 8) {
    // Layered paper collage with tape and cut shapes.
    fill("#eadfc9");
    g.save();g.translate(w*.26,h*.35);g.rotate(-.13);fill("#bd7867",-78,-112,158,240);fill("#f5e8d5",-63,-96,128,206);g.restore();
    g.save();g.translate(w*.67,h*.5);g.rotate(.1);fill("#567b77",-89,-125,178,250);g.restore();
    g.save();g.translate(w*.58,h*.56);g.rotate(-.07);fill("#d9ad65",-73,-91,146,182);g.restore();
    g.save();g.translate(w*.5,h*.52);g.rotate(-.07);fill("#f7f1e7",-63,-81,126,162);
    circle(0,-20,36,"#d7796b");circle(0,-20,20,"#f1c887");
    polygon([[-42,48],[0,6],[42,48],[0,87]],"#537d72");g.restore();
    g.save();g.translate(w*.23,h*.12);g.rotate(-.13);fill("rgba(248,232,186,.8)",-36,-10,72,20);g.restore();
    g.save();g.translate(w*.77,h*.18);g.rotate(.11);fill("rgba(248,232,186,.8)",-36,-10,72,20);g.restore();
  } else {
    // Hanging glass ornaments under a sweeping garland.
    const teal=g.createLinearGradient(0,0,w,h);teal.addColorStop(0,"#123945");teal.addColorStop(1,"#315e60");fill(teal);
    strokePath(()=>{g.moveTo(-10,h*.18);g.bezierCurveTo(w*.28,h*.02,w*.65,h*.38,w+10,h*.12);},"#d9b66c",4);
    [w*.2,w*.5,w*.79].forEach((x,n)=>{
      const y=h*(.39+(n===1?.12:0)),r=n===1?55:42;
      strokePath(()=>{g.moveTo(x,h*.13);g.lineTo(x,y-r);},"#e2c77d",3);
      const orb=g.createRadialGradient(x-r*.35,y-r*.4,2,x,y,r);orb.addColorStop(0,"#fff0bf");orb.addColorStop(.3,["#df7065","#78a9bd","#d2a954"][n]);orb.addColorStop(1,["#7b3446","#304e79","#75502e"][n]);
      circle(x,y,r,orb);g.strokeStyle="rgba(255,255,255,.45)";g.lineWidth=2;g.beginPath();g.arc(x,y,r*.68,-1.1,1.1);g.stroke();
      fill("#d9b66c",x-r*.22,y-r-8,r*.44,10);
    });
    for(let n=0;n<18;n++)circle(rand()*w,rand()*h,1.5,"rgba(255,248,220,.8)");
  }
  return c;
}

function showDemo() {
  for (let i = 0; i < 10; i++) photos.push(new Photo(demoCard(i), { demo: true }));
  layoutPhotos();
}

function removeDemo() {
  for (let i = photos.length - 1; i >= 0; i--) {
    if (photos[i].demo) {
      if (state.focused === photos[i]) focusPhoto(null);
      photos[i].dispose();
      photos.splice(i, 1);
    }
  }
}

async function toBitmap(blob) {
  try {
    return await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.src = url;
    await img.decode();
    URL.revokeObjectURL(url);
    return img;
  }
}

async function photoFingerprint(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let hash = 2166136261;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619);
  return `${bytes.length}-${(hash >>> 0).toString(16)}`;
}

async function shrink(bitmap, max = 1280) {
  const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bitmap.width * k);
  c.height = Math.round(bitmap.height * k);
  c.getContext("2d").drawImage(bitmap, 0, 0, c.width, c.height);
  const blob = await new Promise((resolve) => c.toBlob(resolve, "image/jpeg", 0.9));
  return { canvas: c, blob };
}

const dateCaption = (ms) => {
  const date = new Date(ms);
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, "0")}.${String(date.getDate()).padStart(2, "0")}`;
};

let saving=false;
const vault=$("vault"), note=$("vaultNote"), list=$("cloudList"), cloud=$("cloudState");
let hideTimer, urls=[];
function notice(text,persist=false){
 note.textContent=cloud.textContent=text;cloud.hidden=false;
 clearTimeout(hideTimer);if(!persist)hideTimer=setTimeout(()=>cloud.hidden=true,4800);
}
function renderList(){
 urls.forEach(url=>URL.revokeObjectURL(url));urls=[];list.replaceChildren();
 const saved=rows.filter(r=>r.blob);
 $("addMore").disabled=saving||saved.length===10;
 $("publish").disabled=$("download").disabled=saving||!dirty;
 $("manage").textContent=dirty?"管理照片 · 有更改待保存":"管理照片与保存";
 for(const [i,row] of saved.entries()){
  const line=document.createElement("div");line.className="managed-row";
  line.innerHTML='<img alt=""><span></span><button class="btn">替换</button><button class="btn">删除</button>';
  const url=URL.createObjectURL(row.blob);urls.push(url);line.firstChild.src=url;
  line.querySelector("span").textContent="第 "+(i+1)+" 张";
  const [replace,del]=line.querySelectorAll("button");
  replace.disabled=del.disabled=saving;
  replace.onclick=()=>pickCloudPhoto(row);
  del.onclick=async()=>{
   if(saving||!confirm("删除这张照片？保存到 GitHub 后其他设备才会更新。"))return;
   saving=true;renderList();notice("正在删除…",true);
   try{await change(row);await restorePhotos();notice("已移除，请保存到 GitHub。")}
   catch(e){notice(e.message)}
   finally{saving=false;renderList()}
  };
  list.append(line)
 }
}
function pickCloudPhoto(row){
 const input=document.createElement("input");input.type="file";input.accept="image/*";input.multiple=!row;
 input.onchange=()=>addFiles(input.files,row);input.click()
}
function setupVault(){
 $("lockTree").onclick=()=>{if(!saving)location.reload();else notice("正在保存，请稍候。")};
 $("btnShare").onclick=async()=>{const link=viewerLink();try{await navigator.clipboard.writeText(link);toast("链接已复制，请另发查看密码。")}catch{prompt("复制圣诞树链接",link)}};
 if(!admin){
  document.querySelectorAll(".upload,.upload-mini,#manage,#btnShare,#saveHint").forEach(e=>e.hidden=true);
  $("inputPhotos").disabled=true;
  return
 }
 $("manage").onclick=()=>{
  renderList();note.textContent=(dirty?"尚未保存 · ":"已保存 · ")+rows.filter(r=>r.blob).length+" / 10 张";
  vault.showModal()
 };
 async function commit(manual){
  if(!dirty||saving)return;
  saving=true;renderList();
  const token=$("gitKey").value.trim();$("gitKey").value="";
  notice(manual?"正在加密…":"正在加密并保存到 GitHub…",true);
  try{
   if(manual){await download();notice("请将 album.bin 上传至 GitHub，提交后用查看链接核对。")}
   else {await publish(token);notice("已保存到 GitHub。网页更新需要一点时间，请稍后打开查看链接。")}
  }catch(err){notice(err.message)}
  finally{saving=false;renderList();vault.scrollTop=0}
 }
 $("publish").onclick=()=>commit(false);
 $("download").onclick=()=>commit(true);
 $("addMore").onclick=()=>pickCloudPhoto(null);
 vault.onclose=()=>{$("gitKey").value="";urls.forEach(url=>URL.revokeObjectURL(url));urls=[]};
 addEventListener("beforeunload",e=>{if(saving||dirty){e.preventDefault();e.returnValue=""}})
}
async function addFiles(files,target=null){
 if(!admin||saving)return;
 const batch=Array.from(files);if(!batch.length)return;
 saving=true;if(vault.open)renderList();
 let synced=0,skipped=0,failed="";
 try{
  for(const file of batch){
   const row=target||rows.find(r=>!r.blob);
   if(!row){failed="已满十张，剩余照片已跳过。";break}
   notice("正在处理照片 · "+(synced+skipped+1)+" / "+batch.length,true);
   let bm;
   try{
    bm=await toBitmap(file);
    const {blob}=await shrink(bm,1100);
    if(!blob)throw Error();
    const fp=await photoFingerprint(blob);
    if(rows.some(r=>r!==row&&r.fp===fp)){skipped++;continue}
    await change(row,blob,dateCaption(file.lastModified||Date.now()));row.fp=fp;synced++;
   }catch(e){failed=/[\u4e00-\u9fa5]/.test(e.message)?e.message:"照片保存失败，请重试。";break}
   finally{bm?.close?.()}
  }
  if(synced)await restorePhotos();
  if(synced&&!vault.open)vault.showModal();
  notice((dirty?"尚未保存 · ":"已保存 · ")+rows.filter(r=>r.blob).length+" / 10 张"+(skipped?"，跳过重复照片 "+skipped+" 张":"")+" "+failed)
 }finally{saving=false;if(vault.open)renderList()}
}
async function restorePhotos(){
 if(state.focused)focusPhoto(null);
 photos.splice(0).forEach(p=>p.dispose());
 for(const row of rows.filter(r=>r.blob)){
   row.fp=await photoFingerprint(row.blob);
   const bm=await toBitmap(row.blob);
   photos.push(new Photo(bm,{caption:row.caption,id:row.id,coverSource:demoCard(photos.length),fingerprint:row.fp}));bm.close?.()
 }
 if(!photos.length)showDemo();else layoutPhotos()
}

// ---------------------------------------------------------------- modes & camera
function setMode(mode) {
  if (state.focused) focusPhoto(null);
  state.mode = mode;
  state.expansion = mode === "galaxy" ? 1 : 0;
  $("expansion").value = String(Math.round(state.expansion * 100));
  $("btnTree").classList.toggle("active", mode === "tree");
  $("btnGalaxy").classList.toggle("active", mode === "galaxy");
  $("btnScatter").textContent = mode === "galaxy" ? "✦　聚成圣诞树" : "✧　展开星河";
}
const toggleMode = () => setMode(state.mode === "tree" ? "galaxy" : "tree");

const sph = new THREE.Spherical();
function orbitBy(dTheta, dPhi) {
  const off = camera.position.clone().sub(controls.target);
  sph.setFromVector3(off);
  sph.theta += dTheta;
  sph.phi = THREE.MathUtils.clamp(sph.phi + dPhi, 0.35, Math.PI * 0.86);
  off.setFromSpherical(sph);
  camera.position.copy(controls.target).add(off);
}

// ---------------------------------------------------------------- pointer
let down = null;
canvas.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY, t: performance.now() }));
canvas.addEventListener("pointerup", (e) => {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  if (moved < 6 && performance.now() - down.t < 400) handleClick(e.clientX, e.clientY);
  down = null;
});
canvas.addEventListener("dblclick", (e) => {
  if (!photoAt(e.clientX, e.clientY)) toggleMode();
});

function photoAt(x, y) {
  raycaster.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1), camera);
  const hit = raycaster.intersectObjects(photos.map((p) => p.mesh))[0];
  return hit ? hit.object.userData.photo : null;
}

function handleClick(x, y) {
  const p = photoAt(x, y);
  if (p) focusPhoto(state.focused === p ? null : p);
  else if (state.focused) focusPhoto(null);
}

// ---------------------------------------------------------------- music
const music = new Music();
function refreshMusicUi() {
  $("btnPlay").textContent = music.playing ? t("pause") : t("play");
  $("btnPlay").classList.toggle("active", music.playing);
  const hasTrack = music.mode === "track";
  $("btnPlay").title = hasTrack ? (music.playing ? "暂停背景音乐" : "继续播放背景音乐") : "播放背景音乐";
  $("trackName").textContent = hasTrack ? music.trackName : t("builtinTrack");
}

// ---------------------------------------------------------------- hands
const cursor = $("handCursor");
const hs = { gesture: "none", count: 0, stable: "none", lastX: null, lastY: null, pinching: false, cursor: null, swipeX: null, swipeAt: 0, lastSpecial: 0 };
let tracker = null;

function onHands(hands) {
  if (!hands.length) {
    hs.cursor = null;
    cursor.classList.remove("on", "pinch");
    hs.lastX = null;
    hs.swipeX = null;
    hs.gesture = "none";
    hs.count = 0;
    if (hs.pinching) {
      hs.pinching = false;
      focusPhoto(null);
    }
    $("camStatus").textContent = t("camNone");
    return;
  }
  state.lastHandAt = performance.now();
  const pinchHand = hands.find((h) => h.gesture === "pinch");
  const h = pinchHand || hands[0];
  const cx = (pinchHand ? h.pinchX : h.x) * innerWidth;
  const cy = (pinchHand ? h.pinchY : h.y) * innerHeight;
  cursor.style.left = `${cx}px`;
  cursor.style.top = `${cy}px`;
  cursor.classList.add("on");
  cursor.classList.toggle("pinch", !!pinchHand);
  hs.cursor = { x: cx, y: cy, pinch: !!pinchHand };

  if (h.gesture === hs.gesture) hs.count++;
  else {
    hs.gesture = h.gesture;
    hs.count = 1;
  }
  if (hs.count === 4 && hs.stable !== h.gesture) {
    hs.stable = h.gesture;
    if (h.gesture === "fist") setMode("tree");
    if (h.gesture === "open") setMode("galaxy");
    if (h.gesture === "pinch" && !hs.pinching) {
      hs.pinching = true;
      grabAt(cx, cy);
    }
    if (h.gesture === "v" && performance.now() - hs.lastSpecial > 1400) {
      hs.lastSpecial = performance.now(); wishIndex = (wishIndex + 1) % wishes.length; $("subtitle").textContent = wishes[wishIndex]; toast(getLang() === "zh" ? "祝福已切换" : "A new holiday wish");
    }
    if (h.gesture === "back" && performance.now() - hs.lastSpecial > 1200) {
      hs.lastSpecial = performance.now(); snowSwirlUntil = performance.now() + 2600; toast(getLang() === "zh" ? "雪花随手势旋转" : "You stirred the snow");
    }
  }
  if (hs.pinching && h.gesture !== "pinch" && hs.count >= 4) {
    hs.pinching = false;
    focusPhoto(null);
  }
  if (hs.lastX !== null && !hs.pinching) {
    const dx = h.x - hs.lastX;
    const dy = h.y - hs.lastY;
    if (hs.swipeX === null || performance.now() - hs.swipeAt > 650) { hs.swipeX = h.x; hs.swipeAt = performance.now(); }
    if (Math.abs(h.x - hs.swipeX) > 0.17 && performance.now() - hs.swipeAt < 650) { if (performance.now() - hs.lastSpecial > 900) { focusRandom(); hs.lastSpecial = performance.now(); toast(getLang() === "zh" ? "已切换回忆照片" : "Photo changed"); } hs.swipeX = h.x; hs.swipeAt = performance.now(); }
    if (Math.abs(dx) > 0.003) orbitBy(-dx * 4.2, 0);
    if (Math.abs(dy) > 0.004) orbitBy(0, -dy * 1.6);
  }
  hs.lastX = h.x;
  hs.lastY = h.y;
  const names = { fist: t("gestureFist"), open: t("gestureOpen"), back: t("gestureBack"), v: t("gestureV"), pinch: t("gesturePinch"), none: t("gestureNone") };
  $("camStatus").textContent = t("camHands", { n: hands.length, g: names[h.gesture] });
}

function grabAt(x, y) {
  let best = null;
  let bestD = Infinity;
  photos.forEach((p) => {
    tmpV.copy(p.mesh.position).project(camera);
    if (tmpV.z > 1) return;
    const sx = (tmpV.x * 0.5 + 0.5) * innerWidth;
    const sy = (-tmpV.y * 0.5 + 0.5) * innerHeight;
    const d = Math.hypot(sx - x, sy - y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  });
  if (best) focusPhoto(best);
}

async function toggleCamera() {
  const btn = $("btnCam");
  if (tracker?.running) {
    tracker.stop();
    tracker = null;
    $("cam").hidden = true;
    cursor.classList.remove("on");
    btn.textContent = t("camOn");
    btn.classList.remove("active");
    setManualMode(true);
    return;
  }
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    $("camStatus").textContent = "摄像头需要 HTTPS 网页；请打开安全链接后再试";
    toast("当前地址不安全，浏览器已阻止摄像头");
    return;
  }
  btn.disabled = true;
  $("camStatus").textContent = t("camLoading");
  try {
    tracker = new HandTracker($("camVideo"), $("camOverlay"), onHands);
    $("cam").hidden = false;
    await tracker.start();
    btn.textContent = t("camOff");
    btn.classList.add("active");
    setManualMode(false);
    $("camStatus").textContent = t("camReady");
  } catch (e) {
    console.error(e);
    tracker?.stop();
    tracker = null;
    $("cam").hidden = true;
    setManualMode(true);
    $("camStatus").textContent = t("camError", { e: e.message || e.name });
  } finally {
    btn.disabled = false;
  }
}

// ---------------------------------------------------------------- recording
const rec = { recorder: null, chunks: [], start: 0, canvas: null, ctx: null, timer: null };

function drawRecordFrame() {
  const { canvas: rc, ctx } = rec;
  ctx.drawImage(renderer.domElement, 0, 0, rc.width, rc.height);
  const titleEl = $("title");
  const subEl = $("subtitle");
  const h = rc.height;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const size = Math.round(Math.min(h * 0.1, rc.width * 0.08));
  ctx.font = `${size}px "Great Vibes", cursive`;
  const grad = ctx.createLinearGradient(0, h * 0.04, 0, h * 0.04 + size);
  grad.addColorStop(0, "#fff8e1");
  grad.addColorStop(0.55, getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#ffd56b");
  grad.addColorStop(1, "#c98a2b");
  ctx.shadowColor = "rgba(255,213,107,0.45)";
  ctx.shadowBlur = size * 0.25;
  ctx.fillStyle = grad;
  ctx.fillText(titleEl.textContent, rc.width / 2, h * 0.04);
  ctx.shadowBlur = 0;
  ctx.font = `italic ${Math.round(size * 0.22)}px "Cormorant Garamond", serif`;
  ctx.fillStyle = "rgba(243,239,230,0.7)";
  ctx.fillText(subEl.textContent, rc.width / 2, h * 0.04 + size * 1.12);
  if (tracker?.running && state.recHand !== "none") drawHandInset(ctx, rc);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Camera inset (top-left, like the page) plus the on-screen hand cursor.
function drawHandInset(ctx, rc) {
  const video = $("camVideo");
  const overlay = $("camOverlay");
  const w = Math.round(rc.width * 0.17);
  const h = Math.round((w * (overlay.height || 3)) / (overlay.width || 4));
  const m = Math.round(rc.width * 0.015);
  const r = Math.round(w * 0.07);
  ctx.save();
  roundRect(ctx, m, m, w, h, r);
  ctx.clip();
  if (state.recHand === "video" && video.readyState >= 2) {
    ctx.translate(m + w, m);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, w, h);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  } else {
    ctx.fillStyle = "rgba(8,10,20,0.78)";
    ctx.fillRect(m, m, w, h);
  }
  ctx.drawImage(overlay, m, m, w, h);
  ctx.restore();
  ctx.save();
  roundRect(ctx, m, m, w, h, r);
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = Math.max(1, rc.width / 960);
  ctx.stroke();
  ctx.restore();

  if (hs.cursor) {
    const k = rc.width / innerWidth;
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#ffd56b";
    const rad = (hs.cursor.pinch ? 9 : 13) * k;
    ctx.save();
    ctx.shadowColor = accent;
    ctx.shadowBlur = 16 * k;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2 * k;
    ctx.beginPath();
    ctx.arc(hs.cursor.x * k, hs.cursor.y * k, rad, 0, Math.PI * 2);
    if (hs.cursor.pinch) {
      ctx.fillStyle = accent;
      ctx.fill();
    }
    ctx.stroke();
    ctx.restore();
  }
}

function setRecHand(mode) {
  state.recHand = mode;
  localStorage.setItem("sm-rec-hand", mode);
  document.querySelectorAll("#recHand .chip").forEach((c) => c.classList.toggle("active", c.dataset.hand === mode));
}

function pickMime() {
  const options = [
    ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "mp4"],
    ["video/mp4", "mp4"],
    ["video/webm;codecs=vp9,opus", "webm"],
    ["video/webm;codecs=vp8,opus", "webm"],
    ["video/webm", "webm"],
  ];
  return options.find(([m]) => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
}

async function toggleRecording() {
  const btn = $("btnRec");
  if (rec.recorder) {
    rec.recorder.stop();
    return;
  }
  const mime = pickMime();
  if (!mime || !HTMLCanvasElement.prototype.captureStream) return toast(t("recUnsupported"));
  if (!music.playing) {
    if (music.mode === "file" || music.mode === "track" || music.mode === "synth") await music.toggle();
    else await music.playTrack();
    refreshMusicUi();
  }
  const src = renderer.domElement;
  const scale = Math.min(1, 1920 / src.width);
  rec.canvas = document.createElement("canvas");
  rec.canvas.width = Math.round((src.width * scale) / 2) * 2;
  rec.canvas.height = Math.round((src.height * scale) / 2) * 2;
  rec.ctx = rec.canvas.getContext("2d");
  const stream = new MediaStream([
    ...rec.canvas.captureStream(30).getVideoTracks(),
    ...music.recordDest.stream.getAudioTracks(),
  ]);
  rec.chunks = [];
  rec.recorder = new MediaRecorder(stream, { mimeType: mime[0], videoBitsPerSecond: 10_000_000 });
  rec.recorder.ondataavailable = (e) => e.data.size && rec.chunks.push(e.data);
  rec.recorder.onstop = () => {
    clearInterval(rec.timer);
    const blob = new Blob(rec.chunks, { type: mime[0].split(";")[0] });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `starlit-memories-${dateCaption(Date.now()).replaceAll(".", "")}.${mime[1]}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    rec.recorder = null;
    btn.classList.remove("on");
    $("recLabel").textContent = t("recStart");
    toast(t("recSaved"));
  };
  rec.recorder.start(250);
  rec.start = performance.now();
  btn.classList.add("on");
  const tick = () => {
    const s = Math.floor((performance.now() - rec.start) / 1000);
    $("recLabel").textContent = t("recStop", { t: `0:${String(s).padStart(2, "0")}` });
    if (s >= MAX_REC_SECONDS && rec.recorder?.state === "recording") rec.recorder.stop();
  };
  tick();
  rec.timer = setInterval(tick, 250);
}

// ---------------------------------------------------------------- UI wiring
let toastTimer;
function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

function setupTitle() {
  const title = $("title");
  const sub = $("subtitle");
  title.textContent = localStorage.getItem("sm-title") || "圣诞回忆树";
  sub.textContent = localStorage.getItem("sm-subtitle") || t("subtitle");
  [
    [title, "sm-title"],
    [sub, "sm-subtitle"],
  ].forEach(([el, key]) => {
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        el.blur();
      }
      e.stopPropagation();
    });
    el.addEventListener("input", () => localStorage.setItem(key, el.textContent.trim()));
    el.addEventListener("blur", () => {
      if (!el.textContent.trim()) {
        localStorage.removeItem(key);
        el.textContent = key === "sm-title" ? "圣诞回忆树" : t("subtitle");
      }
    });
  });
}

function refreshLangUi() {
  applyI18n();
  $("btnLang").textContent = getLang() === "zh" ? "EN" : "中";
  if (!localStorage.getItem("sm-subtitle")) $("subtitle").textContent = t("subtitle");
  refreshMusicUi();
  layoutPhotos();
  $("btnCam").textContent = tracker?.running ? t("camOff") : t("camOn");
  if (!rec.recorder) $("recLabel").textContent = t("recStart");
  $("memoryCount").textContent = `${photos.filter((p) => !p.demo).length} 张回忆`;
  if (photos.some((p) => p.demo)) {
    const wasFocused = state.focused?.demo;
    removeDemo();
    showDemo();
    if (wasFocused) focusRandom();
  }
}

function wireUi() {
  document.querySelector(".memory-tools").id = "memoryTools";
  addMemoryViewerControls();
  buildManualControls();
  setupVault();
  $("btnLang").onclick = () => {
    setLang(getLang() === "zh" ? "en" : "zh");
    refreshLangUi();
  };
  $("btnPanel").onclick = () => $("panel").classList.toggle("closed");
  $("panelClose").onclick = () => $("panel").classList.add("closed");
  $("compactToggle").onclick = () => document.body.classList.toggle("compact");
  $("expansion").onpointerdown = () => { state.draggingExpansion = true; };
  $("expansion").onpointerup = () => { state.draggingExpansion = false; };
  $("expansion").onpointercancel = () => { state.draggingExpansion = false; };
  $("expansion").oninput = (e) => {
    if (state.focused) focusPhoto(null);
    state.expansion = Number(e.target.value) / 100;
    state.mode = state.expansion >= 0.5 ? "galaxy" : "tree";
    $("btnTree").classList.toggle("active", state.expansion < 0.5);
    $("btnGalaxy").classList.toggle("active", state.expansion >= 0.5);
    $("btnScatter").textContent = state.mode === "galaxy" ? "✦　聚成圣诞树" : "✧　展开星河";
  };
  $("btnScatter").onclick = toggleMode;
  $("btnMemory").onclick = focusRandom;
  $("zoomIn").onclick = () => { controls.dollyIn(1.15); controls.update(); };
  $("zoomOut").onclick = () => { controls.dollyOut(1.15); controls.update(); };
  $("btnReset").onclick = () => { setMode("tree"); focusPhoto(null); controls.reset(); toast(getLang() === "zh" ? "场景已重置" : "Scene reset"); };
  $("cameraFlip").onclick = () => $("camVideo").classList.toggle("unmirrored");
  $("btnHide").onclick = () => document.body.classList.toggle("ui-hidden");
  $("btnFull").onclick = toggleFullscreen;
  $("btnTree").onclick = () => setMode("tree");
  $("btnGalaxy").onclick = () => setMode("galaxy");
  document.querySelectorAll(".chip").forEach((c) => (c.onclick = () => applyTheme(c.dataset.theme)));
  $("inputPhotos").onchange = async (event) => {
    await addFiles(event.target.files);
    event.target.value = "";
  };
  $("btnRandom").onclick = focusRandom;
  $("btnBack").onclick = () => focusPhoto(null);

  $("btnPlay").onclick = async () => {
    await music.toggle();
    refreshMusicUi();
  };
  $("btnCam").onclick = toggleCamera;
  $("btnRec").onclick = toggleRecording;
  document.querySelectorAll("#recHand .chip").forEach((c) => (c.onclick = () => setRecHand(c.dataset.hand)));
  setRecHand(state.recHand);

  addEventListener("keydown", (e) => {
    if (document.activeElement?.isContentEditable || vault.open) return;
    if (e.code === "Space") {
      e.preventDefault();
      toggleMode();
    } else if (e.key === "h" || e.key === "H") document.body.classList.toggle("ui-hidden");
    else if (e.key === "f" || e.key === "F") toggleFullscreen();
    else if (e.key === "Escape") focusPhoto(null);
  });

  // Accept dropped photos while preventing the browser from replacing the page.
  addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); });
  addEventListener("drop", (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    addFiles(e.dataTransfer.files);
  });

  if (small) $("panel").classList.add("closed");
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.();
}

function resize() {
  const w = innerWidth;
  const h = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio, pixelRatioLimit()));
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloom.resolution.set(w, h);
  const bufferH = h * renderer.getPixelRatio();
  uniforms.uScale.value = (0.07 * bufferH) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
}
addEventListener("resize", resize);

// ---------------------------------------------------------------- loop
const clock = new THREE.Clock();
let snowSwirlUntil = 0;
let wishIndex = 0;
const wishes = ["愿星光照亮每一段回忆。", "May your Christmas be filled with joy, happiness, and warm holiday cheer.", "A season of peace, love, and beautiful memories.", "愿圣诞的星光，照亮每一段珍贵回忆。", "把温暖与欢喜，留在这个冬天。"];
let firstFrame = true;
const snowAttr = snowGeo.attributes.position;

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const time = clock.elapsedTime;

  const target = state.expansion;
  $("expansionValue").textContent = `${Math.round(state.mix * 100)}%`;
  if (!state.draggingExpansion) $("expansion").value = String(Math.round(state.mix * 100));
  const step = dt / 2.4;
  state.mix += THREE.MathUtils.clamp(target - state.mix, -step, step);
  const m = smooth(state.mix);

  state.beat += (music.level() - state.beat) * Math.min(1, dt * 12);
  uniforms.uMix.value = state.mix;
  uniforms.uTime.value = time;
  uniforms.uBeat.value = state.beat;
  uniforms.uDim.value += ((state.focused ? 0.35 : 1) - uniforms.uDim.value) * Math.min(1, dt * 4);
  bloom.strength = bloomBase + state.beat * (mobileViewport ? 0.24 : 0.38);

  star.position.lerpVectors(STAR_TREE, STAR_GALAXY, m);
  star.rotation.y = time * 0.8;
  star.scale.setScalar(1 + m * 0.6 + state.beat * 0.25);
  starGlow.position.copy(star.position);
  starGlow.scale.setScalar(2 + m * 3.5 + state.beat * 1.2 + Math.sin(time * 2) * 0.15);

  for (let i = 0; i < SNOW; i++) {
    let y = snowAttr.array[i * 3 + 1] - snowSpeed[i] * dt * 1.4;
    if (y < -14) y = 20;
    snowAttr.array[i * 3 + 1] = y;
    const swirl = performance.now() < snowSwirlUntil;
    snowAttr.array[i * 3] += Math.sin(time * (swirl ? 3.2 : 0.6) + i) * dt * (swirl ? 1.25 : 0.15);
    if (swirl) snowAttr.array[i * 3 + 2] += Math.cos(time * 2.4 + i * 0.7) * dt * 0.55;
  }
  snowAttr.needsUpdate = true;

  const decorMix = smooth(state.mix);
  ballDecor.forEach(({ mesh, tree, galaxy }) => {
    mesh.position.lerpVectors(tree, galaxy, decorMix);
    mesh.rotation.y = time * 0.35;
  });
  treeGarlands.forEach((ribbon) => { ribbon.material.opacity = 1 - decorMix * 0.94; });
  floorRings.forEach((ring, i) => { ring.material.opacity = (0.3 - decorMix * 0.22) * (0.86 + Math.sin(time * 1.6 + i) * 0.14); });
  treeGifts.forEach(({ group, tree, galaxy, meshes }) => {
    group.position.lerpVectors(tree, galaxy, decorMix);
    group.rotation.y += dt * (0.15 + decorMix * 0.42);
    meshes.forEach((mesh) => { mesh.material.opacity = 1 - decorMix * 0.38; });
  });
  flakeSprites.forEach(({ mesh, speed, phase }, i) => {
    mesh.position.y -= speed * dt * 1.2;
    mesh.position.x += Math.sin(time * 0.48 + phase) * dt * (performance.now() < snowSwirlUntil ? 2.1 : 0.35);
    mesh.material.rotation = Math.sin(time * 0.35 + phase) * 0.38;
    if (mesh.position.y < -11) mesh.position.y = 14 + (i % 5);
  });
  galaxyWords.style.opacity = String(decorMix);
  galaxyWords.style.transform = `translateY(${(1 - decorMix) * 8}px)`;

  updatePhotos(time, dt, m);

  // Pause auto-rotate while a hand is steering, resume shortly after.
  if (!state.focused) controls.autoRotate = performance.now() - state.lastHandAt > 2500;
  controls.autoRotateSpeed = state.mode === "galaxy" ? 0.35 : 0.55;
  controls.update();

  composer.render();
  renderer.autoClear = false;
  renderer.clearDepth();
  renderer.render(photoScene, camera);
  renderer.autoClear = true;

  if (rec.recorder) drawRecordFrame();

  if (firstFrame) {
    firstFrame = false;
    $("loader").classList.add("done");
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- boot
// Optional link parameters: ?mode=galaxy  ?theme=frost  ?clean (hide the UI)
const params = new URLSearchParams(location.search);
if (THEMES[params.get("theme")]) state.theme = params.get("theme");
applyI18n();
setupTitle();
wireUi();
applyTheme(state.theme);
setMode(params.get("mode") === "galaxy" ? "galaxy" : "tree");
if (state.mode === "galaxy") state.mix = 1;
if (params.has("clean")) {
  document.body.classList.add("ui-hidden");
  $("panel").classList.add("closed");
}
resize();
refreshLangUi();
await document.fonts.ready.catch(() => {});
await restorePhotos();
frame();
