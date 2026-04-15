/**
 * Heart 3D Visualization
 * Anatomically-inspired 3D heart model using Three.js
 * Based on Cleveland Clinic heart anatomy reference.
 *
 * Structure map matches:
 *  - 4 chambers (RA, RV, LA, LV)
 *  - 4 valves
 *  - Coronary arteries (LAD, LCX, RCA)
 *  - Major vessels (Aorta, PA, SVC, IVC)
 */

let scene, camera, renderer, heartGroup;
let raycaster, mouse;
let meshMap = {};       // name → THREE.Mesh
let colorMap = {};      // name → current color hex
let isAnimating = true;
let isDragging = false;
let prevMouse = { x: 0, y: 0 };
let rotationVelocity = { x: 0, y: 0 };

const BASE_COLORS = {
  green:  0x22c55e,
  yellow: 0xeab308,
  orange: 0xf97316,
  red:    0xef4444,
  blue:   0x3b82f6,
  purple: 0x8b5cf6,
  pink:   0xf472b6,
  gray:   0x64748b,
  white:  0xe2e8f0,
};

const STRUCTURE_LABELS = {
  left_ventricle:    "Left Ventricle — Main pumping chamber",
  right_ventricle:   "Right Ventricle — Pumps to lungs",
  left_atrium:       "Left Atrium — Receives oxygenated blood",
  right_atrium:      "Right Atrium — Receives deoxygenated blood",
  aorta:             "Aorta — Main artery to body",
  pulmonary_artery:  "Pulmonary Artery — To lungs",
  superior_vena_cava:"Superior Vena Cava — From upper body",
  inferior_vena_cava:"Inferior Vena Cava — From lower body",
  LAD:               "LAD — Left Anterior Descending Artery",
  LCX:               "LCX — Circumflex Artery",
  RCA:               "RCA — Right Coronary Artery",
  mitral_valve:      "Mitral Valve — LA to LV",
  aortic_valve:      "Aortic Valve — LV to Aorta",
  tricuspid_valve:   "Tricuspid Valve — RA to RV",
  pulmonary_valve:   "Pulmonary Valve — RV to PA",
};

function initHeart3D() {
  const container = document.getElementById("heartContainer");
  const W = container.clientWidth;
  const H = container.clientHeight || 480;

  // Scene
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050a14);
  scene.fog = new THREE.Fog(0x050a14, 18, 35);

  // Camera
  camera = new THREE.PerspectiveCamera(45, W / H, 0.1, 100);
  camera.position.set(0, 1, 9);

  // Renderer
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(W, H);
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.shadowMap.enabled = true;
  container.appendChild(renderer.domElement);

  // Lights
  const ambient = new THREE.AmbientLight(0x334466, 0.8);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.2);
  keyLight.position.set(5, 8, 6);
  keyLight.castShadow = true;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0x4488ff, 0.5);
  fillLight.position.set(-5, 2, -4);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xff3344, 0.4);
  rimLight.position.set(0, -5, -6);
  scene.add(rimLight);

  // Heart group
  heartGroup = new THREE.Group();
  scene.add(heartGroup);

  buildHeart();

  // Raycaster for hover
  raycaster = new THREE.Raycaster();
  mouse = new THREE.Vector2();

  // Events
  container.addEventListener("mousemove", onMouseMove);
  container.addEventListener("mousedown", onMouseDown);
  container.addEventListener("mouseup", onMouseUp);
  container.addEventListener("mouseleave", onMouseUp);
  window.addEventListener("resize", onResize);

  animate();
}

// ─── Heart Builder ────────────────────────────────────────────────────────────

function makeMesh(geometry, color, name, opacity = 1.0) {
  const mat = new THREE.MeshPhongMaterial({
    color,
    shininess: 60,
    transparent: opacity < 1,
    opacity,
    side: THREE.FrontSide,
  });
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.userData.name = name;
  mesh.castShadow = true;
  meshMap[name] = mesh;
  colorMap[name] = color;
  heartGroup.add(mesh);
  return mesh;
}

function makeTube(points, radius, color, name) {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, 20, radius, 8, false);
  return makeMesh(geo, color, name);
}

function buildHeart() {
  // ── Left Ventricle (largest, bottom-left) ──────────────────
  const lvGeo = new THREE.SphereGeometry(1.35, 32, 32);
  lvGeo.scale(1, 1.3, 0.9);
  const lv = makeMesh(lvGeo, BASE_COLORS.pink, "left_ventricle");
  lv.position.set(-0.5, -0.8, 0);

  // ── Right Ventricle (bottom-right, slightly smaller) ───────
  const rvGeo = new THREE.SphereGeometry(1.1, 32, 32);
  rvGeo.scale(1, 1.2, 0.85);
  const rv = makeMesh(rvGeo, 0xd4a0b0, "right_ventricle");
  rv.position.set(0.85, -0.7, 0.1);

  // ── Left Atrium (top-left) ─────────────────────────────────
  const laGeo = new THREE.SphereGeometry(0.85, 24, 24);
  laGeo.scale(1.1, 0.9, 0.9);
  const la = makeMesh(laGeo, 0xf9a8d4, "left_atrium");
  la.position.set(-0.9, 0.85, -0.3);

  // ── Right Atrium (top-right) ───────────────────────────────
  const raGeo = new THREE.SphereGeometry(0.8, 24, 24);
  raGeo.scale(1, 0.95, 0.9);
  const ra = makeMesh(raGeo, 0xc4a0b8, "right_atrium");
  ra.position.set(0.85, 0.8, -0.2);

  // ── Aorta (arch, top-left) ─────────────────────────────────
  makeTube([
    new THREE.Vector3(-0.3, 1.4, 0),
    new THREE.Vector3(-0.1, 2.2, 0),
    new THREE.Vector3(0.4, 2.6, 0),
    new THREE.Vector3(0.9, 2.4, -0.2),
    new THREE.Vector3(1.1, 1.8, -0.3),
  ], 0.28, 0xb0c4de, "aorta");

  // ── Pulmonary Artery (top-right) ───────────────────────────
  makeTube([
    new THREE.Vector3(0.9, 1.2, 0.2),
    new THREE.Vector3(0.7, 1.9, 0.3),
    new THREE.Vector3(0.2, 2.3, 0.4),
    new THREE.Vector3(-0.4, 2.2, 0.3),
    new THREE.Vector3(-0.9, 1.9, 0.1),
  ], 0.24, 0x93c5fd, "pulmonary_artery");

  // ── Superior Vena Cava ─────────────────────────────────────
  makeTube([
    new THREE.Vector3(1.2, 2.5, -0.1),
    new THREE.Vector3(1.1, 1.9, -0.1),
    new THREE.Vector3(0.95, 1.3, -0.1),
    new THREE.Vector3(0.85, 0.8, -0.2),
  ], 0.2, 0x7c9cbf, "superior_vena_cava");

  // ── Inferior Vena Cava ─────────────────────────────────────
  makeTube([
    new THREE.Vector3(0.85, 0.8, -0.2),
    new THREE.Vector3(0.9, 0.1, -0.2),
    new THREE.Vector3(0.85, -0.5, -0.1),
    new THREE.Vector3(0.8, -1.2, 0),
  ], 0.2, 0x7c9cbf, "inferior_vena_cava");

  // ── LAD (Left Anterior Descending) ────────────────────────
  makeTube([
    new THREE.Vector3(-0.1, 1.0, 0.5),
    new THREE.Vector3(-0.2, 0.3, 0.7),
    new THREE.Vector3(-0.3, -0.4, 0.65),
    new THREE.Vector3(-0.4, -1.0, 0.5),
    new THREE.Vector3(-0.45, -1.5, 0.3),
  ], 0.1, 0xff6b6b, "LAD");

  // ── LCX (Circumflex) ──────────────────────────────────────
  makeTube([
    new THREE.Vector3(-0.1, 1.0, 0.5),
    new THREE.Vector3(-0.6, 0.9, 0.3),
    new THREE.Vector3(-1.1, 0.5, 0.1),
    new THREE.Vector3(-1.3, -0.1, 0),
    new THREE.Vector3(-1.2, -0.7, 0.1),
  ], 0.09, 0xff8c69, "LCX");

  // ── RCA (Right Coronary) ───────────────────────────────────
  makeTube([
    new THREE.Vector3(0.6, 1.0, 0.4),
    new THREE.Vector3(1.1, 0.5, 0.3),
    new THREE.Vector3(1.3, -0.1, 0.2),
    new THREE.Vector3(1.2, -0.7, 0.1),
    new THREE.Vector3(0.9, -1.2, 0.1),
    new THREE.Vector3(0.3, -1.5, 0.1),
  ], 0.09, 0xffa07a, "RCA");

  // ── Valves (small torus rings) ─────────────────────────────
  const valveGeo = () => new THREE.TorusGeometry(0.28, 0.07, 12, 24);

  const mitral = makeMesh(valveGeo(), 0xffd700, "mitral_valve");
  mitral.position.set(-0.65, 0.05, 0);
  mitral.rotation.x = Math.PI / 2;

  const aortic = makeMesh(valveGeo(), 0xffd700, "aortic_valve");
  aortic.position.set(-0.25, 0.7, 0);
  aortic.rotation.x = Math.PI / 2;

  const tricuspid = makeMesh(valveGeo(), 0xffd700, "tricuspid_valve");
  tricuspid.position.set(0.55, 0.05, 0);
  tricuspid.rotation.x = Math.PI / 2;

  const pulm_valve = makeMesh(valveGeo(), 0xffd700, "pulmonary_valve");
  pulm_valve.position.set(0.85, 0.7, 0.15);
  pulm_valve.rotation.x = Math.PI / 2;

  // ── Pericardium (transparent outer shell) ─────────────────
  const periGeo = new THREE.SphereGeometry(2.1, 32, 32);
  periGeo.scale(1, 1.15, 0.85);
  const periMat = new THREE.MeshPhongMaterial({
    color: 0x334466,
    transparent: true,
    opacity: 0.08,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const pericardium = new THREE.Mesh(periGeo, periMat);
  pericardium.position.set(0, -0.1, 0);
  heartGroup.add(pericardium);

  // Initial slight tilt (anatomical position)
  heartGroup.rotation.z = -0.15;
  heartGroup.rotation.x = 0.1;
}

// ─── Color Update (called after analysis) ────────────────────────────────────

function updateHeartColors(highlights) {
  const colorHex = {
    green:  BASE_COLORS.green,
    yellow: BASE_COLORS.yellow,
    orange: BASE_COLORS.orange,
    red:    BASE_COLORS.red,
  };

  for (const [name, colorName] of Object.entries(highlights)) {
    if (meshMap[name]) {
      const hex = colorHex[colorName] || BASE_COLORS.green;
      meshMap[name].material.color.setHex(hex);
      colorMap[name] = hex;

      // Add emissive glow for abnormal structures
      if (colorName === "red") {
        meshMap[name].material.emissive.setHex(0x440000);
        meshMap[name].material.emissiveIntensity = 0.4;
      } else if (colorName === "orange") {
        meshMap[name].material.emissive.setHex(0x331100);
        meshMap[name].material.emissiveIntensity = 0.3;
      } else if (colorName === "yellow") {
        meshMap[name].material.emissive.setHex(0x221100);
        meshMap[name].material.emissiveIntensity = 0.2;
      } else {
        meshMap[name].material.emissive.setHex(0x000000);
        meshMap[name].material.emissiveIntensity = 0;
      }
    }
  }
}

// ─── Interaction ──────────────────────────────────────────────────────────────

function onMouseMove(e) {
  const container = document.getElementById("heartContainer");
  const rect = container.getBoundingClientRect();

  if (isDragging) {
    const dx = e.clientX - prevMouse.x;
    const dy = e.clientY - prevMouse.y;
    rotationVelocity.y = dx * 0.008;
    rotationVelocity.x = dy * 0.008;
    heartGroup.rotation.y += rotationVelocity.y;
    heartGroup.rotation.x += rotationVelocity.x;
    prevMouse = { x: e.clientX, y: e.clientY };
    return;
  }

  // Hover detection
  mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

  raycaster.setFromCamera(mouse, camera);
  const meshes = Object.values(meshMap);
  const intersects = raycaster.intersectObjects(meshes);

  const label = document.getElementById("structureLabel");
  if (intersects.length > 0) {
    const name = intersects[0].object.userData.name;
    label.textContent = STRUCTURE_LABELS[name] || name.replace(/_/g, " ");
    // Highlight on hover
    meshes.forEach(m => {
      m.material.emissiveIntensity = m === intersects[0].object
        ? Math.max(m.material.emissiveIntensity, 0.3)
        : m.material.emissiveIntensity;
    });
  } else {
    label.textContent = "Hover over a structure";
  }
}

function onMouseDown(e) {
  isDragging = true;
  isAnimating = false;
  prevMouse = { x: e.clientX, y: e.clientY };
}

function onMouseUp() {
  isDragging = false;
}

function onResize() {
  const container = document.getElementById("heartContainer");
  const W = container.clientWidth;
  const H = container.clientHeight || 480;
  camera.aspect = W / H;
  camera.updateProjectionMatrix();
  renderer.setSize(W, H);
}

// ─── Animation Loop ───────────────────────────────────────────────────────────

let clock = 0;
function animate() {
  requestAnimationFrame(animate);
  clock += 0.016;

  if (!isDragging) {
    // Slow auto-rotation
    heartGroup.rotation.y += 0.004;
    // Subtle heartbeat scale
    const beat = 1 + Math.sin(clock * 4) * 0.012;
    heartGroup.scale.set(beat, beat, beat);
  }

  renderer.render(scene, camera);
}

// Init on load
window.addEventListener("load", initHeart3D);
