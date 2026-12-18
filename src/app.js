import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { drawSmartFace, EXPRESSIONS, VISEMES } from './smart-eye.js';
import { fixWristTwist, detectWristPairs } from './wrist-stabilizer.js';
import { buildLocalFallbackTimeline, generateAIDirectorTimeline } from './ai-director.js';
import { dbPut, dbGetAll, dbGet } from './storage.js';

const APP_VERSION = 'V7.9.0';
import { loadBuiltInFacePack, loadFacePackFromZip, drawFaceFromPack } from './face-pack-loader.js';
let activeFacePack = null;
const canvas = document.getElementById('stageCanvas');
const faceMini = document.getElementById('facePreviewCanvas');
const faceMiniCtx = faceMini.getContext('2d');

const state = {
  workspace: 'character',
  tab: 'rig',
  pose: 'idle',
  animate: true,
  speed: 1.0,
  ratio: '9:16',
  bg: '#15182e',
  expression: 'normal',
  viseme: 'neutral',
  gazeX: 0,
  gazeY: 0,
  pupilScale: 1.0,
  autoBlink: true,
  blink: 0,
  blinkL: 0,
  blinkR: 0,
  mouthOpen: 0,
  wristFix: true,
  maxTwist: 22,
  twistTransfer: 0.65,
  twistAxis: 'y',
  cameraPreset: 'full',
  timelinePlaying: false,
  timelineTime: 0,
  duration: 10,
  cues: [],
  subtitle: '',
  audioReady: false
};

// Renderer & Scene
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color(state.bg);

const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 50);
camera.position.set(0, 1.35, 3.8);

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.95, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.update();

// Lighting
scene.add(new THREE.HemisphereLight(0xf8fafc, 0x312e81, 1.1));
const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
keyLight.position.set(2.5, 4.5, 3.5);
keyLight.castShadow = true;
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0xc4b5fd, 0.65);
rimLight.position.set(-2.5, 2.5, -2.5);
scene.add(rimLight);

// Ground + Grid
const grid = new THREE.GridHelper(8, 16, 0x8b5cf6, 0x2e3361);
scene.add(grid);
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(12, 12),
  new THREE.ShadowMaterial({ opacity: 0.25 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// Dynamic Smart Face Canvas Texture for Built-in Chibi
const faceCanvas = document.createElement('canvas');
faceCanvas.width = 512;
faceCanvas.height = 320;
const faceCtx = faceCanvas.getContext('2d');
const faceTex = new THREE.CanvasTexture(faceCanvas);
faceTex.colorSpace = THREE.SRGBColorSpace;

// Built-in Crew Chibi
let activeRoot = null;
let builtIn = null;
let glbModel = null;
let glbMixer = null;
let wristPairs = [];

function createBuiltInChibi() {
  const root = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf5dcc8, roughness: 0.72 });
  const navyMat = new THREE.MeshStandardMaterial({ color: 0x1e2240, roughness: 0.65 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.6 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.8 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.4, metalness: 0.4 });

  const pelvis = new THREE.Group();
  pelvis.position.y = 0.72;
  root.add(pelvis);

  // Torso
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.52, 0.28), navyMat);
  torso.position.y = 0.26;
  torso.castShadow = true;
  pelvis.add(torso);

  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.07, 0.30), redMat);
  belt.position.y = 0.06;
  pelvis.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.08, 0.04), goldMat);
  buckle.position.set(0, 0.06, 0.15);
  pelvis.add(buckle);

  // Head
  const headPivot = new THREE.Group();
  headPivot.position.y = 0.55;
  pelvis.add(headPivot);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.50, 0.46), skinMat);
  head.position.y = 0.26;
  head.castShadow = true;
  headPivot.add(head);

  // Face overlay plane hugging head front
  const facePlane = new THREE.Mesh(
    new THREE.PlaneGeometry(0.52, 0.34),
    new THREE.MeshBasicMaterial({ map: faceTex, transparent: true })
  );
  facePlane.position.set(0, 0.25, 0.233);
  headPivot.add(facePlane);

  // Cap
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.33, 0.18, 20), navyMat);
  cap.position.y = 0.54;
  cap.castShadow = true;
  headPivot.add(cap);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.332, 0.332, 0.06, 20), redMat);
  band.position.y = 0.48;
  headPivot.add(band);
  const emblem = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 12), goldMat);
  emblem.position.set(0, 0.56, 0.30);
  headPivot.add(emblem);

  // Arms
  function makeArm(side) {
    const sh = new THREE.Group();
    sh.position.set(side * 0.30, 0.46, 0);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.38, 12), navyMat);
    arm.position.y = -0.19;
    arm.castShadow = true;
    sh.add(arm);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.05, 12), redMat);
    cuff.position.y = -0.34;
    sh.add(cuff);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.078, 12, 12), skinMat);
    hand.position.y = -0.42;
    sh.add(hand);
    pelvis.add(sh);
    return sh;
  }
  const armL = makeArm(-1);
  const armR = makeArm(1);

  // Legs
  function makeLeg(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.13, 0, 0);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.42, 12), darkMat);
    leg.position.y = -0.21;
    leg.castShadow = true;
    hip.add(leg);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.10, 0.24), redMat);
    shoe.position.set(0, -0.46, 0.04);
    hip.add(shoe);
    pelvis.add(hip);
    return hip;
  }
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  return { root, pelvis, headPivot, armL, armR, legL, legR };
}

builtIn = createBuiltInChibi();
scene.add(builtIn.root);
activeRoot = builtIn.root;

// Audio & Lip-Sync (amplitude-based; honest indicator)
const audioEl = new Audio();
audioEl.crossOrigin = 'anonymous';
let audioCtx = null, analyser = null, audioData = null, audioDest = null;

function ensureAudioGraph() {
  if (audioCtx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  audioCtx = new AC();
  const src = audioCtx.createMediaElementSource(audioEl);
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 256;
  audioData = new Uint8Array(analyser.frequencyBinCount);
  audioDest = audioCtx.createMediaStreamDestination();
  src.connect(analyser);
  analyser.connect(audioCtx.destination);
  analyser.connect(audioDest);
}

// Camera presets
function applyCameraPreset(preset) {
  state.cameraPreset = preset;
  if (preset === 'full') { camera.position.set(0, 1.35, 3.8); controls.target.set(0, 0.95, 0); }
  else if (preset === 'medium') { camera.position.set(0, 1.35, 2.35); controls.target.set(0, 1.15, 0); }
  else if (preset === 'closeup') { camera.position.set(0, 1.48, 1.45); controls.target.set(0, 1.44, 0); }
  else if (preset === 'angle45') { camera.position.set(2.2, 1.55, 2.6); controls.target.set(0, 1.0, 0); }
  controls.update();
}

// Resize viewport cleanly
function resizeViewport() {
  const wrap = document.querySelector('.viewport-wrap');
  const w = wrap.clientWidth || 320;
  const h = wrap.clientHeight || 240;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resizeViewport);

// UI Binding Helpers
const $ = (id) => document.getElementById(id);

function syncUI() {
  document.querySelectorAll('[data-ws]').forEach((b) => b.classList.toggle('active', b.dataset.ws === state.workspace));
  document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));
  document.querySelectorAll('[data-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== state.tab));
  document.querySelectorAll('[data-pose]').forEach((b) => b.classList.toggle('active', b.dataset.pose === state.pose));
  document.querySelectorAll('[data-expr]').forEach((b) => b.classList.toggle('active', b.dataset.expr === state.expression));
  document.querySelectorAll('[data-viseme]').forEach((b) => b.classList.toggle('active', b.dataset.viseme === state.viseme));
  document.querySelectorAll('[data-ratio]').forEach((b) => b.classList.toggle('active', b.dataset.ratio === state.ratio));
  $('hudRatio').textContent = state.ratio;
  $('subText').textContent = state.subtitle;
  $('subOverlay').classList.toggle('hidden', !state.subtitle);
}

// Workspace switch
document.querySelectorAll('[data-ws]').forEach((btn) => {
  btn.onclick = () => {
    state.workspace = btn.dataset.ws;
    state.tab = state.workspace === 'character' ? 'rig' : 'director';
    syncUI();
  };
});
document.querySelectorAll('[data-tab]').forEach((btn) => {
  btn.onclick = () => { state.tab = btn.dataset.tab; syncUI(); };
});

// Fullscreen / Expand preview
$('btnExpand').onclick = () => {
  document.querySelector('.viewport-wrap').classList.toggle('expanded');
  setTimeout(resizeViewport, 80);
};
$('btnFullscreen').onclick = () => {
  document.querySelector('.viewport-wrap').classList.toggle('fullscreen');
  setTimeout(resizeViewport, 80);
};

// Ratio & Background
document.querySelectorAll('[data-ratio]').forEach((b) => {
  b.onclick = () => { state.ratio = b.dataset.ratio; syncUI(); };
});
document.querySelectorAll('[data-bg]').forEach((b) => {
  b.onclick = () => { state.bg = b.dataset.bg; scene.background = new THREE.Color(state.bg); };
});

// Poses & Camera
document.querySelectorAll('[data-pose]').forEach((b) => {
  b.onclick = () => { state.pose = b.dataset.pose; syncUI(); };
});
document.querySelectorAll('[data-cam]').forEach((b) => {
  b.onclick = () => applyCameraPreset(b.dataset.cam);
});
$('chkAnimate').onchange = (e) => { state.animate = e.target.checked; };
$('rngSpeed').oninput = (e) => {
  state.speed = parseFloat(e.target.value);
  $('lblSpeed').textContent = state.speed.toFixed(1) + 'x';
};

// Wrist Stabilizer Controls
$('chkWristFix').onchange = (e) => { state.wristFix = e.target.checked; };
$('rngMaxTwist').oninput = (e) => {
  state.maxTwist = parseInt(e.target.value, 10);
  $('lblMaxTwist').textContent = state.maxTwist + '°';
};
$('rngTransfer').oninput = (e) => {
  state.twistTransfer = parseInt(e.target.value, 10) / 100;
  $('lblTransfer').textContent = e.target.value + '%';
};
$('selTwistAxis').onchange = (e) => { state.twistAxis = e.target.value; };

// GLB Upload
const loader = new GLTFLoader();
$('glbInput').onchange = (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  $('modelStatus').textContent = 'Loading ' + file.name + '...';
  loader.load(url, (gltf) => {
    if (glbModel) scene.remove(glbModel);
    builtIn.root.visible = false;
    glbModel = gltf.scene;
    glbModel.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    // Auto-normalize height ~1.6m
    const box = new THREE.Box3().setFromObject(glbModel);
    const size = new THREE.Vector3();
    box.getSize(size);
    const scale = 1.6 / Math.max(size.y, 0.01);
    glbModel.scale.setScalar(scale);
    const box2 = new THREE.Box3().setFromObject(glbModel);
    glbModel.position.y -= box2.min.y;
    scene.add(glbModel);
    activeRoot = glbModel;

    // Detect wrist pairs
    wristPairs = detectWristPairs(glbModel);
    const lOk = wristPairs.some((p) => p.side === 'L') ? 'L ✓' : 'L –';
    const rOk = wristPairs.some((p) => p.side === 'R') ? 'R ✓' : 'R –';
    $('wristStatus').textContent = `${lOk} | ${rOk}`;

    // Embedded animations
    const selClip = $('selClip');
    selClip.innerHTML = '';
    if (gltf.animations && gltf.animations.length) {
      glbMixer = new THREE.AnimationMixer(glbModel);
      gltf.animations.forEach((clip, idx) => {
        const opt = document.createElement('option');
        opt.value = idx;
        opt.textContent = clip.name || `Clip ${idx + 1}`;
        selClip.appendChild(opt);
      });
      const playIdx = (i) => {
        glbMixer.stopAllAction();
        glbMixer.clipAction(gltf.animations[i]).reset().play();
      };
      playIdx(0);
      selClip.onchange = () => playIdx(parseInt(selClip.value, 10));
    } else {
      glbMixer = null;
      const opt = document.createElement('option');
      opt.textContent = 'No embedded clips';
      selClip.appendChild(opt);
    }

    $('hudModel').textContent = file.name.replace(/\.(glb|gltf)$/i, '');
    $('modelStatus').textContent = `Loaded: ${file.name} (${wristPairs.length} wrist pairs)`;
  }, undefined, (err) => {
    $('modelStatus').textContent = 'Error load GLB: ' + (err?.message || err);
  });
};

$('btnBuiltIn').onclick = () => {
  if (glbModel) glbModel.visible = false;
  builtIn.root.visible = true;
  activeRoot = builtIn.root;
  $('hudModel').textContent = 'Built-in Chibi';
  $('modelStatus').textContent = 'Built-in Crew Chibi active';
};

// Smart Eye & Mouth Controls
document.querySelectorAll('[data-expr]').forEach((b) => {
  b.onclick = () => { state.expression = b.dataset.expr; syncUI(); };
});
document.querySelectorAll('[data-viseme]').forEach((b) => {
  b.onclick = () => { state.viseme = b.dataset.viseme; syncUI(); };
});
$('rngGazeX').oninput = (e) => { state.gazeX = parseFloat(e.target.value); };
$('rngGazeY').oninput = (e) => { state.gazeY = parseFloat(e.target.value); };
$('rngPupil').oninput = (e) => { state.pupilScale = parseFloat(e.target.value); };
$('chkAutoBlink').onchange = (e) => { state.autoBlink = e.target.checked; };
$('btnBlink').onclick = () => { state.blink = 1; setTimeout(() => { state.blink = 0; }, 160); };
$('btnWinkL').onclick = () => { state.blinkL = 1; setTimeout(() => { state.blinkL = 0; }, 220); };
$('btnWinkR').onclick = () => { state.blinkR = 1; setTimeout(() => { state.blinkR = 0; }, 220); };

// Audio Import
$('audioInput').onchange = (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  ensureAudioGraph();
  audioEl.src = URL.createObjectURL(file);
  audioEl.onloadedmetadata = () => {
    state.duration = Math.max(1, Number(audioEl.duration.toFixed(2)));
    state.audioReady = true;
    $('audioStatus').textContent = `${file.name} (${state.duration}s)`;
    $('inpDuration').value = state.duration;
  };
};

// AI Director & Timeline
function renderTimeline() {
  const dur = Math.max(1, state.duration);
  const pct = (t) => `${Math.min(100, Math.max(0, (t / dur) * 100))}%`;
  const mk = (arr, field) => arr.map((c) => {
    const left = (c.start / dur) * 100;
    const width = Math.max(4, ((c.end - c.start) / dur) * 100);
    return `<div class="tl-clip" style="left:${left}%;width:${width}%">${c[field]}</div>`;
  }).join('') + `<div class="tl-playhead" style="left:${pct(state.timelineTime)}"></div>`;

  $('tlBody').innerHTML = mk(state.cues, 'pose');
  $('tlExpr').innerHTML = mk(state.cues, 'expression');
  $('tlCam').innerHTML = mk(state.cues, 'camera');
  $('tlTimeLabel').textContent = `${state.timelineTime.toFixed(1)}s / ${dur.toFixed(1)}s`;
}

$('btnAutoAnimate').onclick = async () => {
  const script = $('inpScript').value;
  const durationSec = parseFloat($('inpDuration').value) || state.duration || 10;
  const apiKey = $('inpApiKey').value;
  if (apiKey) await dbPut('settings', { key: 'geminiApiKey', value: apiKey });

  $('aiStatus').textContent = apiKey ? 'Calling Gemini API...' : 'Building local timeline...';
  try {
    const res = await generateAIDirectorTimeline({ apiKey, script, durationSec });
    state.cues = res.cues;
    state.duration = res.duration;
    state.timelineTime = 0;
    $('aiStatus').textContent = `Timeline ready (${res.source}, ${res.cues.length} cues)`;
    renderTimeline();
  } catch (err) {
    const fallback = buildLocalFallbackTimeline(script, durationSec);
    state.cues = fallback.cues;
    state.duration = fallback.duration;
    $('aiStatus').textContent = `API failed (${err.message}) -> local fallback (${fallback.cues.length} cues)`;
    renderTimeline();
  }
};

$('btnTlPlay').onclick = () => {
  state.timelinePlaying = !state.timelinePlaying;
  $('btnTlPlay').textContent = state.timelinePlaying ? '⏸ Pause' : '▶ Play';
  if (state.audioReady) {
    ensureAudioGraph();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    if (state.timelinePlaying) { audioEl.currentTime = state.timelineTime; audioEl.play().catch(() => {}); }
    else audioEl.pause();
  }
};

$('btnTlReset').onclick = () => {
  state.timelineTime = 0;
  state.timelinePlaying = false;
  $('btnTlPlay').textContent = '▶ Play';
  if (state.audioReady) { audioEl.pause(); audioEl.currentTime = 0; }
  renderTimeline();
};

// Save Project to IndexedDB
$('btnSaveProject').onclick = async () => {
  const proj = {
    id: 'latest-project',
    version: APP_VERSION,
    updatedAt: new Date().toISOString(),
    script: $('inpScript').value,
    duration: state.duration,
    cues: state.cues
  };
  await dbPut('projects', proj);
  $('saveStatus').textContent = 'Saved to IndexedDB (' + new Date().toLocaleTimeString() + ')';
};

// Snapshot PNG & Record Video (MP4 if supported, else WebM)
$('btnSnap').onclick = () => {
  const a = document.createElement('a');
  a.download = `sw-studio-${Date.now()}.png`;
  a.href = canvas.toDataURL('image/png');
  a.click();
};

let mediaRecorder = null, recordedChunks = [], isRecording = false;
function pickMimeType() {
  const types = [
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm'
  ];
  return types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
}

function toggleRecord() {
  const btn = $('btnRecord');
  if (isRecording && mediaRecorder) {
    mediaRecorder.stop();
    isRecording = false;
    btn.classList.remove('recording');
    btn.textContent = '● Record';
    return;
  }
  const stream = canvas.captureStream(30);
  if (audioDest && state.audioReady) {
    audioDest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
  }
  const mime = pickMimeType();
  $('exportFmt').textContent = mime ? `Recording format: ${mime}` : 'Recording default browser format';
  recordedChunks = [];
  mediaRecorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
  mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size) recordedChunks.push(e.data); };
  mediaRecorder.onstop = () => {
    const ext = mime.includes('mp4') ? 'mp4' : 'webm';
    const blob = new Blob(recordedChunks, { type: mime || 'video/webm' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sw-animation-${Date.now()}.${ext}`;
    a.click();
    $('exportFmt').textContent = `Exported .${ext} (${(blob.size / 1024).toFixed(1)} KB)`;
  };
  mediaRecorder.start();
  isRecording = true;
  btn.classList.add('recording');
  btn.textContent = '■ Stop';
}
$('btnRecord').onclick = toggleRecord;
$('btnExportVideo').onclick = toggleRecord;

// Load saved settings/project on startup
(async () => {
  try {
    const k = await dbGet('settings', 'geminiApiKey');
    if (k?.value) $('inpApiKey').value = k.value;
    const projs = await dbGetAll('projects');
    const latest = projs.find((p) => p.id === 'latest-project');
    if (latest) {
      $('inpScript').value = latest.script || '';
      state.duration = latest.duration || 10;
      state.cues = latest.cues || [];
      $('inpDuration').value = state.duration;
      renderTimeline();
    } else {
      const demo = buildLocalFallbackTimeline('Halo! Selamat datang di SW Animation Studio. Sekarang kita bisa bikin animasi 3D chibi langsung dari HP!', 9);
      state.cues = demo.cues;
      state.duration = demo.duration;
      renderTimeline();
    }
  } catch (_) {}
})();

// Main Animation Loop
let lastT = performance.now(), animT = 0, fpsCount = 0, fpsLast = performance.now(), blinkTimer = 2.6;

function updateBuiltInPose(t) {
  const { pelvis, headPivot, armL, armR, legL, legR } = builtIn;
  pelvis.position.y = 0.72;
  headPivot.rotation.set(0, 0, 0);
  armL.rotation.set(0, 0, 0.14);
  armR.rotation.set(0, 0, -0.14);
  legL.rotation.set(0, 0, 0);
  legR.rotation.set(0, 0, 0);

  if (state.pose === 'idle') {
    pelvis.position.y = 0.72 + Math.sin(t * 2.2) * 0.015;
    headPivot.rotation.y = Math.sin(t * 0.9) * 0.08;
    armL.rotation.z = 0.14 + Math.sin(t * 2.2) * 0.03;
    armR.rotation.z = -0.14 - Math.sin(t * 2.2) * 0.03;
  } else if (state.pose === 'wave') {
    armR.rotation.z = -2.45 + Math.sin(t * 8) * 0.25;
    headPivot.rotation.z = -0.08;
  } else if (state.pose === 'talk') {
    headPivot.rotation.x = Math.sin(t * 4.2) * 0.06;
    armL.rotation.x = -0.5 + Math.sin(t * 5.2) * 0.22;
    armR.rotation.x = -0.45 + Math.cos(t * 4.8) * 0.22;
  } else if (state.pose === 'point') {
    armR.rotation.x = -1.45;
    armR.rotation.z = -0.15;
    headPivot.rotation.y = -0.12;
  } else if (state.pose === 'walk') {
    const s = Math.sin(t * 6);
    legL.rotation.x = s * 0.52;
    legR.rotation.x = -s * 0.52;
    armL.rotation.x = -s * 0.45;
    armR.rotation.x = s * 0.45;
    pelvis.position.y = 0.72 + Math.abs(s) * 0.04;
  } else if (state.pose === 'cheer') {
    armL.rotation.z = 2.55;
    armR.rotation.z = -2.55;
    pelvis.position.y = 0.72 + Math.abs(Math.sin(t * 7)) * 0.09;
  } else if (state.pose === 'a-pose') {
    armL.rotation.z = 0.55;
    armR.rotation.z = -0.55;
  }
}

function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;

  // FPS
  fpsCount++;
  if (now - fpsLast >= 500) {
    $('hudFps').textContent = Math.round((fpsCount * 1000) / (now - fpsLast)) + ' FPS';
    fpsCount = 0; fpsLast = now;
  }

  if (state.animate) animT += dt * state.speed;

  // Auto blink
  if (state.autoBlink) {
    blinkTimer -= dt;
    if (blinkTimer <= 0) {
      state.blink = 1;
      setTimeout(() => { state.blink = 0; }, 135);
      blinkTimer = 2.2 + Math.random() * 2.8;
    }
  }

  // Amplitude-based lip-sync (when audio playing)
  if (analyser && !audioEl.paused) {
    analyser.getByteFrequencyData(audioData);
    let sum = 0;
    for (let i = 0; i < audioData.length; i++) sum += audioData[i];
    const avg = sum / audioData.length;
    state.mouthOpen = Math.min(1, Math.max(0, (avg - 12) / 55));
  } else {
    state.mouthOpen = state.pose === 'talk' && state.animate ? (0.35 + Math.abs(Math.sin(animT * 10)) * 0.4) : 0;
  }

  // Timeline playback
  if (state.timelinePlaying) {
    state.timelineTime += dt;
    if (state.timelineTime >= state.duration) {
      state.timelineTime = 0;
      if (state.audioReady) { audioEl.currentTime = 0; audioEl.play().catch(() => {}); }
    }
    const cue = state.cues.find((c) => state.timelineTime >= c.start && state.timelineTime <= c.end);
    if (cue) {
      if (state.pose !== cue.pose) state.pose = cue.pose;
      if (state.expression !== cue.expression) state.expression = cue.expression;
      state.gazeX = cue.gazeX;
      state.gazeY = cue.gazeY;
      state.subtitle = cue.subtitle || '';
      if (state.cameraPreset !== cue.camera) applyCameraPreset(cue.camera);
    } else {
      state.subtitle = '';
    }
    $('subText').textContent = state.subtitle;
    $('subOverlay').classList.toggle('hidden', !state.subtitle);
    renderTimeline();
  }

  // Update Smart Face canvas & mini preview
  if (activeFacePack) drawFaceFromPack(faceCtx, faceCanvas.width, faceCanvas.height, activeFacePack, state); else drawSmartFace(faceCtx, faceCanvas.width, faceCanvas.height, state);
  faceTex.needsUpdate = true;
  faceMiniCtx.clearRect(0, 0, faceMini.width, faceMini.height);
  faceMiniCtx.drawImage(faceCanvas, 0, 0, faceMini.width, faceMini.height);

  // Update active character
  if (builtIn.root.visible) updateBuiltInPose(animT);
  if (glbMixer && state.animate) glbMixer.update(dt * state.speed);

  // Wrist Twist Stabilizer
  if (state.wristFix && wristPairs.length) {
    for (const pair of wristPairs) {
      fixWristTwist(THREE, pair.forearm, pair.hand, {
        maxWristTwistDeg: state.maxTwist,
        transferRatio: state.twistTransfer,
        twistAxis: state.twistAxis
      });
    }
  }

  controls.update();
  renderer.render(scene, camera);
}

resizeViewport();
syncUI();
requestAnimationFrame(tick);

// Register SW + version check
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// Face Pack Switcher & Custom ZIP Upload
const selFacePack = document.getElementById('selFacePack');
const facePackStatus = document.getElementById('facePackStatus');
const faceZipInput = document.getElementById('faceZipInput');

if (selFacePack) {
  selFacePack.onchange = async () => {
    const val = selFacePack.value;
    if (val === 'vector') {
      activeFacePack = null;
      facePackStatus.textContent = 'Smart Vector Canvas aktif';
      return;
    }
    try {
      facePackStatus.textContent = 'Memuat ' + val + '...';
      activeFacePack = await loadBuiltInFacePack(val);
      facePackStatus.textContent = 'Aktif: ' + activeFacePack.id + ' (sclera putih solid)';
    } catch (err) {
      facePackStatus.textContent = 'Gagal load: ' + err.message;
    }
  };
}

if (faceZipInput) {
  faceZipInput.onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      facePackStatus.textContent = 'Membaca ZIP...';
      activeFacePack = await loadFacePackFromZip(file);
      facePackStatus.textContent = 'ZIP aktif: ' + activeFacePack.id;
    } catch (err) {
      facePackStatus.textContent = 'ZIP error: ' + err.message;
    }
  };
}
