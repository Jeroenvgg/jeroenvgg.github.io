import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

/** Rear plate mount from the Porsche export's plates.json. Rotation is an xyzw quaternion. */
const PLATE = {
  position: [0.93463, -0.07287, -0.00041],
  rotation: [-0.05547895863492363, 0.7049270069651074, 0.05547895863492363, 0.7049270069651074],
  scale: [0.1072, 0.1072, 0.1072],
};

const canvas = document.getElementById("car-view");
const statusEl = document.getElementById("car-status");
if (canvas && statusEl) {
  const viewer = canvas.parentElement;
  const start = () => {
    observer.disconnect();
    showCar().catch((error) => {
      console.error(error);
      statusEl.textContent = "The car could not be shown in this browser.";
    });
  };
  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) start();
    },
    { rootMargin: "240px" },
  );
  observer.observe(viewer);
}

async function showCar() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07080b);

  const reflections = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = reflections.fromScene(room, 0.04).texture;
  scene.environmentIntensity = 0.85;
  reflections.dispose();

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [carFile, plateFile] = await Promise.all([
    loader.loadAsync("models/gt3rs.glb"),
    loader.loadAsync("models/plate.glb"),
  ]);

  const car = carFile.scene;
  car.traverse((object) => {
    object.castShadow = true;
    object.receiveShadow = true;
  });
  const box = new THREE.Box3().setFromObject(car);
  const centre = box.getCenter(new THREE.Vector3());
  car.position.set(-centre.x, -box.min.y, -centre.z);

  const plate = plateFile.scene;
  plate.position.fromArray(PLATE.position);
  plate.quaternion.fromArray(PLATE.rotation);
  plate.scale.fromArray(PLATE.scale);
  setPlateName(plate, "Jeroen");
  car.add(plate);

  const turntable = new THREE.Group();
  turntable.add(car);
  scene.add(turntable);

  const sized = new THREE.Box3().setFromObject(car);
  const size = sized.getSize(new THREE.Vector3());
  const podiumRadius = Math.max(size.x, size.z) * 0.62;
  const podium = new THREE.Mesh(
    new THREE.CylinderGeometry(podiumRadius, podiumRadius * 1.04, 0.05, 64),
    new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.78, metalness: 0.18 }),
  );
  podium.position.y = -0.025;
  podium.receiveShadow = true;
  scene.add(podium);

  const key = new THREE.DirectionalLight(0xfff3e6, 2.6);
  key.position.set(3.4, 5.2, 4.2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 0.4;
  key.shadow.camera.far = 18;
  const shadowReach = podiumRadius * 1.4;
  key.shadow.camera.left = -shadowReach;
  key.shadow.camera.right = shadowReach;
  key.shadow.camera.top = shadowReach;
  key.shadow.camera.bottom = -shadowReach;
  key.shadow.bias = -0.0008;
  scene.add(key);

  const rim = new THREE.DirectionalLight(0x9eb6ff, 1.15);
  rim.position.set(-3.2, 2.4, -3.6);
  scene.add(rim);

  const target = new THREE.Vector3(0, size.y * 0.42, 0);
  const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 80);
  let polar = THREE.MathUtils.degToRad(78);
  // Rear three-quarter, so the plate is in view as the car starts turning.
  let yaw = -0.9;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let spinning = !reducedMotion;
  let dragging = false;
  let lastX = 0;

  const placeCamera = () => {
    const width = canvas.clientWidth || 1;
    const height = canvas.clientHeight || 1;
    camera.aspect = width / height;
    const halfY = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const halfX = Math.atan(halfY * camera.aspect);
    const reach = Math.hypot(size.x, size.z) * 0.46;
    const distance = Math.max(reach / Math.sin(halfX), (size.y * 0.62) / halfY) * 1.08;
    camera.position.setFromSphericalCoords(distance, polar, 0.7).add(target);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  };

  const resizeObserver = new ResizeObserver(placeCamera);
  resizeObserver.observe(canvas.parentElement);
  placeCamera();

  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    dragging = true;
    spinning = false;
    lastX = event.clientX;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    const dx = event.clientX - lastX;
    lastX = event.clientX;
    yaw += dx * 0.01;
  });
  const release = () => {
    dragging = false;
    if (!reducedMotion) spinning = true;
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);

  statusEl.hidden = true;
  let previous = performance.now();
  renderer.setAnimationLoop((now) => {
    const seconds = Math.min(0.05, Math.max(0, now - previous) / 1000);
    previous = now;
    if (spinning) yaw += (seconds * Math.PI * 2) / 16;
    turntable.rotation.y = yaw;
    renderer.render(scene, camera);
  });
}

const PLATE_TEXT_MATERIAL = "PlateText";

/** Puts a name on the plate. Only the PlateText texture is replaced. */
function setPlateName(plate, name) {
  plate.traverse((object) => {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (material.name !== PLATE_TEXT_MATERIAL || !material.map) continue;
      const original = material.map;
      material.map = plateNameTexture(name, original);
      material.needsUpdate = true;
      original.dispose();
    }
  });
}

function plateColors(image) {
  const probe = document.createElement("canvas");
  probe.width = 64;
  probe.height = Math.max(1, Math.round((64 * image.height) / image.width));
  const context = probe.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0, probe.width, probe.height);
  const pixels = context.getImageData(0, 0, probe.width, probe.height).data;
  const rgb = (index) => `rgb(${pixels[index]}, ${pixels[index + 1]}, ${pixels[index + 2]})`;
  let brightest = 0;
  for (let index = 0; index < pixels.length; index += 4) {
    const sum = pixels[index] + pixels[index + 1] + pixels[index + 2];
    if (sum > pixels[brightest] + pixels[brightest + 1] + pixels[brightest + 2]) brightest = index;
  }
  return { background: rgb(0), text: rgb(brightest) };
}

/**
 * The plate texture is tall, and its long side runs along the plate.
 * The name is drawn wide, flipped, and turned a quarter so it reads from behind the car.
 */
function plateNameTexture(name, original) {
  const letters = name.toLocaleUpperCase("nl-NL");
  const image = original.image;
  const colors = plateColors(image);

  const wide = document.createElement("canvas");
  wide.width = image.height;
  wide.height = image.width;
  const draw = wide.getContext("2d");
  draw.fillStyle = colors.background;
  draw.fillRect(0, 0, wide.width, wide.height);
  const maxTextWidth = wide.width * 0.86;
  let fontSize = wide.height * 0.6;
  draw.font = `bold ${fontSize}px Arial, Helvetica, sans-serif`;
  const textWidth = draw.measureText(letters).width;
  if (textWidth > maxTextWidth) {
    fontSize *= maxTextWidth / textWidth;
    draw.font = `bold ${fontSize}px Arial, Helvetica, sans-serif`;
  }
  draw.fillStyle = colors.text;
  draw.textAlign = "center";
  draw.textBaseline = "middle";
  draw.fillText(letters, wide.width / 2, wide.height / 2);

  const tall = document.createElement("canvas");
  tall.width = image.width;
  tall.height = image.height;
  const turn = tall.getContext("2d");
  turn.translate(tall.width, 0);
  turn.rotate(Math.PI / 2);
  turn.translate(wide.width, 0);
  turn.scale(-1, 1);
  turn.drawImage(wide, 0, 0);

  const texture = new THREE.CanvasTexture(tall);
  texture.colorSpace = original.colorSpace;
  texture.wrapS = original.wrapS;
  texture.wrapT = original.wrapT;
  texture.minFilter = original.minFilter;
  texture.magFilter = original.magFilter;
  texture.anisotropy = original.anisotropy;
  texture.channel = original.channel;
  return texture;
}
