import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CSS3DObject, CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js';
import { BED_SHADOW, loadBedroom } from './bedroom';
import { loadCharacter, type Motion, type OutfitId } from './character';
import {
  DOOR_Z,
  EYE,
  LIVING_CLEAR,
  LIVING_D,
  LIVING_W,
  STAIR,
  UPPER,
  VOID,
  ceilingAt,
  clampLevel,
  integrate,
  rampHeight,
  resolveCircle,
  sampleFoot,
  stairBoxes,
  type Box,
} from './floors';
import { assetUrl } from '../assetUrl';
import { loadKitchen, slideKitchen, type Kitchen } from './kitchen';
import { loadHall, type Hall, type HallCase, type ReadingSeat } from './library';
import { mountLibraryUi } from './reader';
import { buildStairs } from './stairs';

function holedSheet(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  hole: { x0: number; x1: number; z0: number; z1: number },
  uv: (x: number, z: number) => [number, number],
) {
  const shape = new THREE.Shape();
  shape.moveTo(x0, -z0);
  shape.lineTo(x1, -z0);
  shape.lineTo(x1, -z1);
  shape.lineTo(x0, -z1);
  shape.closePath();
  const path = new THREE.Path();
  const corners: [number, number][] = [
    [hole.x1, hole.z0],
    [hole.x0, hole.z0],
    [hole.x0, hole.z1],
    [hole.x1, hole.z1],
  ];
  path.moveTo(corners[0][0], -corners[0][1]);
  for (let i = 1; i < corners.length; i++) path.lineTo(corners[i][0], -corners[i][1]);
  path.closePath();
  shape.holes.push(path);
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.getAttribute('position');
  const coords = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const [u, v] = uv(position.getX(i), position.getZ(i));
    coords[i * 2] = u;
    coords[i * 2 + 1] = v;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(coords, 2));
  geometry.computeVertexNormals();
  return geometry;
}

export type RoomCallbacks = {
  onProgress: (value: number, text: string) => void;
  onReady: () => void;
  onError: (message: string) => void;
  onTarget: (text: string | null) => void;
  onWatch: (on: boolean) => void;
  getAxes: () => { f: number; s: number; run: boolean };
};

export type RoomHandle = {
  setActive: (on: boolean) => void;
  addLook: (x: number, y: number) => void;
  dispose: () => void;
};

type Video = { id: string; title: string; author?: string; length?: string; thumb?: string };
type Mode = 'walk' | 'sit' | 'watch';

const WALL_H = LIVING_CLEAR + 0.02;
const SWITCH = { x: 3.92, z: 3.22 };

export function mountRoom(canvas: HTMLCanvasElement, hooks: RoomCallbacks): RoomHandle {
  RectAreaLightUniformsLib.init();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.localClippingEnabled = true;
  renderer.setClearColor(0x000000, 0);

  const css = new CSS3DRenderer();
  css.domElement.className = 'tv-layer';
  canvas.parentElement?.appendChild(css.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(48, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0xc5d4e4, side: THREE.BackSide, depthWrite: false }),
  );
  sky.renderOrder = 2;
  sky.frustumCulled = false;
  scene.add(sky);
  const upper = new THREE.Group();
  upper.name = 'upper-floor';
  upper.position.y = UPPER;
  scene.add(upper);
  const upstairs: THREE.Object3D[] = [];
  const putUp = (object: THREE.Object3D) => {
    scene.add(object);
    upstairs.push(object);
  };

  const camera = new THREE.PerspectiveCamera(58, 1, 0.06, 80);
  camera.rotation.order = 'YXZ';

  const boxes: Box[] = [];
  const keys = new Set<string>();
  let active = false;
  let alive = true;
  let lookX = 0;
  let lookY = 0;
  const spawn = { x: 0.55, z: -0.35 };
  const spawnYaw = Math.atan2(-(3.7 - spawn.x), -(-1.1 - spawn.z));
  let yaw = spawnYaw;
  let pitch = -0.06;
  let yawTarget = yaw;
  let pitchTarget = pitch;
  const pos = new THREE.Vector3(spawn.x, EYE, spawn.z);
  let foot = 0;
  let kitchen: Kitchen | null = null;
  const velocity = new THREE.Vector3();
  let wishX = 0;
  let thirdPerson = true;
  let bodyYaw = spawnYaw;
  let motion: ((state: Motion) => void) | null = null;
  let gaitPreview: { phase: number; stair: 'flat' | 'up' | 'down' } | null = null;
  let cameraFrame = 2.55;
  let speed = 0;
  let doorOpen = false;
  let doorAngle = 0;
  let doorLatch = false;
  let doorHeld = false;
  let player: THREE.Group | null = null;
  let door: THREE.Group | null = null;
  const doorBox: Box = { minX: 4.32, maxX: 4.68, minZ: 1.85, maxZ: 2.85, minFoot: UPPER - 0.8 };
  boxes.push(doorBox);
  const raycaster = new THREE.Raycaster();
  let caption: string | null = null;
  let captionAt = 0;
  let label: string | null = null;
  let mode: Mode = 'walk';
  let sit = 0;
  let watch = 0;
  let holdingRemote = false;
  let tvOn = false;
  let livingLit = true;
  let bedroomLit = true;
  let seat: { x: number; z: number; yaw: number } | null = null;
  let standAt: { x: number; z: number } | null = null;
  let feetAt: { x: number; z: number } | null = null;
  let remote: THREE.Group | null = null;
  let tvLight: THREE.RectAreaLight | null = null;
  let hemi: THREE.HemisphereLight | null = null;
  let fill: THREE.DirectionalLight | null = null;
  let sun: THREE.DirectionalLight | null = null;
  let roomLight: THREE.RectAreaLight | null = null;
  let livingRocker: THREE.Mesh | null = null;
  let bedroomRocker: THREE.Mesh | null = null;
  let bedroomLamp: THREE.RectAreaLight | null = null;
  const livingGlow: THREE.MeshStandardMaterial[] = [];
  const bedroomGlow: THREE.MeshStandardMaterial[] = [];
  let screenMesh: THREE.Mesh | null = null;
  let screenOff: THREE.Material | null = null;
  const screenHole = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, side: THREE.DoubleSide });
  let screenHost: HTMLDivElement | null = null;
  let overlay: HTMLDivElement | null = null;
  let wardrobeOpen = false;
  let heldId: string | null = null;
  let hall: Hall | null = null;
  let handOf: (() => THREE.Object3D | null) | null = null;
  const libraryUi = mountLibraryUi(canvas.parentElement ?? document.body);
  type SeatSpot = { yaw: number; feetX: number; feetZ: number; standX: number; standZ: number; floor: number; lift: number };
  let livingSpot: SeatSpot | null = null;
  let activeSpot: SeatSpot | null = null;
  let wardrobeBox: THREE.Box3 | null = null;
  let wardrobePanel: HTMLDivElement | null = null;
  let equipOutfit: ((id: OutfitId) => Promise<OutfitId | void>) | null = null;
  let currentOutfit: OutfitId = 'tony';
  let cssScreen: CSS3DObject | null = null;
  let videoId: string | null = null;
  let listId: string | null = null;
  const screenFrame = {
    center: new THREE.Vector3(),
    normal: new THREE.Vector3(0, 0, 1),
    up: new THREE.Vector3(0, 1, 0),
    width: 1.1,
    height: 0.62,
  };
  const clock = { last: performance.now() };
  const lookDir = new THREE.Vector3();
  const savedPos = new THREE.Vector3();
  const savedQuat = new THREE.Quaternion();
  const watchPos = new THREE.Vector3();
  const watchQuat = new THREE.Quaternion();

  function resize() {
    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height, false);
    css.setSize(width, height);
    camera.aspect = Math.max(width, 1) / Math.max(height, 1);
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas.parentElement ?? canvas);
  resize();

  function modalOpen() {
    return libraryUi.readerOpen() || libraryUi.shelfOpen() || wardrobeOpen;
  }
  function closeModal() {
    if (libraryUi.readerOpen()) {
      libraryUi.closeReader();
      showHeld();
      return true;
    }
    if (libraryUi.shelfOpen()) {
      libraryUi.closeShelf();
      return true;
    }
    if (wardrobeOpen) {
      closeWardrobe();
      return true;
    }
    return false;
  }
  function isEscape(event: KeyboardEvent) {
    return event.code === 'Escape' || event.key === 'Escape';
  }
  function onKeyDown(event: KeyboardEvent) {
    const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea, select');
    const reading = libraryUi.readerOpen();
    if (!typing && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
    if (reading && !event.repeat && (event.code === 'ArrowLeft' || event.code === 'ArrowRight')) {
      libraryUi.turn(event.code === 'ArrowRight' ? 1 : -1);
      return;
    }
    if (event.code === 'KeyR' && !event.repeat && !typing && heldId && !modalOpen()) {
      openReader();
      return;
    }
    if (event.code === 'KeyV' && !event.repeat && !typing && !reading) thirdPerson = !thirdPerson;
    if (event.code === 'KeyE' && !event.repeat && !typing) use();
    if (isEscape(event) && !event.repeat && closeModal()) return;
    if ((event.code === 'KeyQ' || isEscape(event)) && !event.repeat && !typing) stand();
    if (!typing && !reading && !libraryUi.shelfOpen()) keys.add(event.code);
  }
  function onKeyUp(event: KeyboardEvent) {
    keys.delete(event.code);
  }
  function onBlur() {
    keys.clear();
  }
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  function onKeyDownCapture(event: KeyboardEvent) {
    if (!isEscape(event) || event.repeat || !modalOpen()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    closeModal();
  }
  window.addEventListener('keydown', onKeyDownCapture, true);
  window.addEventListener('blur', onBlur);

  window.__controlsTest = {
    getYaw: () => yaw,
    getSpeed: () => Math.hypot(velocity.x, velocity.z),
    getPos: () => ({ x: pos.x, z: pos.z, yaw, pitch, foot, y: pos.y }),
    setPose: (x, z, nextYaw, nextPitch = -0.08, level = 'auto') => {
      pos.x = x;
      pos.z = z;
      const hint = level === 'upper' ? UPPER : level === 'ground' ? 0 : foot;
      foot = sampleFoot(x, z, hint);
      pos.y = foot + EYE;
      yaw = nextYaw;
      yawTarget = nextYaw;
      bodyYaw = nextYaw;
      pitch = nextPitch;
      pitchTarget = nextPitch;
      velocity.set(0, 0, 0);
      active = true;
    },
    setKeys: (next) => {
      keys.clear();
      for (const code of next) keys.add(code);
      active = true;
    },
    setView: (third) => {
      thirdPerson = third;
    },
    look: (nextYaw: number, nextPitch: number) => {
      yaw = nextYaw;
      yawTarget = nextYaw;
      pitch = nextPitch;
      pitchTarget = nextPitch;
    },
    previewGait: (next: number | null, stair: 'flat' | 'up' | 'down' = 'flat') => {
      gaitPreview = next === null ? null : { phase: next, stair };
    },
    setFrame: (distance: number) => {
      cameraFrame = distance;
    },
    use: () => use(),
    stand: () => stand(),
    getMode: () => mode,
    getWardrobe: () =>
      wardrobeBox
        ? { minX: wardrobeBox.min.x, maxX: wardrobeBox.max.x, minZ: wardrobeBox.min.z, maxZ: wardrobeBox.max.z }
        : null,
    outfit: () => currentOutfit,
    equip: (id: OutfitId) => selectOutfit(id),
    hold: () => heldId,
    takeBook: (id: string) => takeBook(id),
    returnBook: () => returnBook(),
    openBook: () => openReader(),
    closeBook: () => {
      libraryUi.closeReader();
      showHeld();
    },
    read: () => libraryUi.readState(),
    turnPage: (dir: number) => libraryUi.turn(dir),
    bookAt: () => {
      if (!hall) return null;
      const point = new THREE.Vector3();
      hall.held.updateWorldMatrix(true, false);
      hall.held.getWorldPosition(point);
      const hand = hall.held.parent;
      const worldScale = new THREE.Vector3();
      hall.held.getWorldScale(worldScale);
      const basis = new THREE.Matrix4();
      const axis = new THREE.Vector3();
      const axes: Record<string, number[]> = {};
      if (hand) {
        hand.updateWorldMatrix(true, false);
        basis.extractRotation(hand.matrixWorld);
        for (const column of [0, 1, 2] as const) {
          axis.setFromMatrixColumn(basis, column);
          axes['xyz'[column]] = [Number(axis.x.toFixed(2)), Number(axis.y.toFixed(2)), Number(axis.z.toFixed(2))];
        }
      }
      return {
        parent: hand?.name ?? '',
        x: Number(point.x.toFixed(2)),
        y: Number(point.y.toFixed(2)),
        z: Number(point.z.toFixed(2)),
        visible: hall.held.visible,
        scale: worldScale.toArray().map((value) => Number(value.toFixed(3))),
        local: hall.held.position.toArray().map((value) => Number(value.toFixed(3))),
        axes,
      };
    },
  };
  buildWardrobe();

  function delta() {
    const now = performance.now();
    const dt = Math.min((now - clock.last) / 1000, 0.08);
    clock.last = now;
    return dt;
  }

  function upstairsNow() {
    return foot > UPPER - 0.7;
  }

  function nearLivingSwitch() {
    return upstairsNow() && Math.hypot(pos.x - SWITCH.x, pos.z - SWITCH.z) < 0.62;
  }
  function nearBedroomSwitch() {
    return upstairsNow() && Math.hypot(pos.x - 5.15, pos.z - 3.18) < 0.85;
  }
  function nearSofa() {
    if (!upstairsNow() || !seat) return false;
    if (rampHeight(pos.x, pos.z) !== null) return false;
    if (nearLivingSwitch() || nearBedroomSwitch() || nearDoor()) return false;
    return Math.abs(pos.x) <= LIVING_W / 2 - 0.05 && Math.abs(pos.z) <= LIVING_D / 2 - 0.05;
  }
  function nearTable() {
    return upstairsNow() && Math.hypot(pos.x - 0.35, pos.z - 1.18) < 1.35;
  }
  function nearDoor() {
    return upstairsNow() && Math.hypot(pos.x - 4.5, pos.z - DOOR_Z) < 1.7;
  }

  function cameraClear(x: number, y: number, z: number) {
    const inside = clampLevel(x, z, foot);
    if (Math.hypot(inside.x - x, inside.z - z) > 0.12) return false;
    const blocked = resolveCircle(x, z, foot, boxes.concat(stairBoxes()), 0.16);
    if (Math.hypot(blocked.x - x, blocked.z - z) > 0.06) return false;
    const floor = sampleFoot(x, z, foot);
    if (foot > 1.15 && floor < 1.15 && rampHeight(x, z) === null) return false;
    if (y < floor + 0.38) return false;
    if (y > ceilingAt(x, z, floor) - 0.12) return false;
    return true;
  }

  function placeCamera() {
    const eyeY = Math.min(foot + EYE - 0.46 * sit, ceilingAt(pos.x, pos.z, foot) - 0.12);
    const eye = new THREE.Vector3(pos.x, Math.max(foot + 0.35, eyeY), pos.z);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = yaw;
    camera.rotation.x = pitch;
    camera.rotation.z = 0;
    if (!thirdPerson || !player) {
      camera.position.copy(eye);
      if (player) player.visible = false;
    } else {
      camera.updateMatrixWorld();
      camera.getWorldDirection(lookDir);
      let distance = cameraFrame;
      for (let i = 0; i < 8 && !cameraClear(eye.x - lookDir.x * distance, eye.y - lookDir.y * distance + 0.08, eye.z - lookDir.z * distance); i++) {
        distance *= 0.68;
      }
      camera.position.set(eye.x - lookDir.x * distance, eye.y - lookDir.y * distance + 0.08, eye.z - lookDir.z * distance);
      const sensed = sampleFoot(camera.position.x, camera.position.z, foot);
      const floor = foot > 1.15 && sensed < 1.15 && rampHeight(camera.position.x, camera.position.z) === null ? foot : sensed;
      const ceil = ceilingAt(camera.position.x, camera.position.z, floor);
      camera.position.y = Math.max(floor + 0.4, Math.min(ceil - 0.14, camera.position.y));
      player.visible = distance > 0.65;
    }
    savedPos.copy(camera.position);
    savedQuat.copy(camera.quaternion);
    if (!thirdPerson && watch > 0.001) {
      const fov = THREE.MathUtils.degToRad(camera.fov);
      const horizontal = 2 * Math.atan(Math.tan(fov / 2) * camera.aspect);
      const distance =
        Math.max(screenFrame.height / 2 / Math.tan(fov / 2), screenFrame.width / 2 / Math.tan(horizontal / 2)) * 1.22;
      watchPos.copy(screenFrame.center).addScaledVector(screenFrame.normal, distance);
      camera.position.lerpVectors(savedPos, watchPos, watch);
      const aim = new THREE.Matrix4().lookAt(watchPos, screenFrame.center, screenFrame.up);
      watchQuat.setFromRotationMatrix(aim);
      camera.quaternion.copy(savedQuat).slerp(watchQuat, watch);
    }
  }

  function updateGait(dt: number) {
    if (!player || !motion) return;
    const moving = Math.hypot(velocity.x, velocity.z);
    speed += (moving - speed) * (1 - Math.exp(-2.4 * dt));
    const running = keys.has('ShiftLeft') || keys.has('ShiftRight') || hooks.getAxes().run;
    if (speed > 0.08 && sit < 0.25 && gaitPreview === null) {
      const facing = Math.atan2(velocity.x, velocity.z);
      const turn = Math.atan2(Math.sin(facing - bodyYaw), Math.cos(facing - bodyYaw));
      bodyYaw += turn * (1 - Math.exp(-3.2 * dt));
    }
    player.position.set(pos.x, foot, pos.z);
    player.rotation.y = bodyYaw;
    motion({
      dt,
      speed: gaitPreview === null ? speed : 0,
      run: running,
      sit,
      preview: gaitPreview === null ? null : gaitPreview.phase,
    });
    if (holdingRemote && remote && remote.parent === player) {
      remote.scale.setScalar(1);
      remote.position.set(0.2, 0.96 - 0.34 * sit, 0.18);
      remote.rotation.set(-0.4 - 0.5 * sit, 0.2, 0.4 * (1 - sit));
    }
  }

  function updateDoor(dt: number) {
    const dx = pos.x - 4.5;
    const dz = pos.z - DOOR_Z;
    const distance = Math.hypot(dx, dz);
    const pressed = keys.has('KeyE');
    if (pressed && !doorLatch && nearDoor() && Math.abs(dx) > 0.2 && !nearLivingSwitch() && !nearBedroomSwitch()) {
      doorOpen = !doorOpen;
      doorHeld = !doorOpen;
    }
    doorLatch = pressed;
    if (doorHeld && distance > 2.4) doorHeld = false;
    const toward = Math.abs(wishX) > 0.12 ? wishX : velocity.x;
    if (
      upstairsNow() &&
      !doorOpen &&
      !doorHeld &&
      Math.abs(dz) < 0.64 &&
      Math.abs(dx) < 1.45 &&
      (dx >= 0 ? toward < -0.12 : toward > 0.12)
    ) {
      doorOpen = true;
    }
    doorAngle += ((doorOpen ? 1.6 : 0) - doorAngle) * (1 - Math.exp(-8 * dt));
    if (door) door.rotation.y = doorAngle;
    if (!doorOpen && doorAngle < 0.2) {
      doorBox.minX = 4.32;
      doorBox.maxX = 4.68;
      doorBox.minZ = 1.91;
      doorBox.maxZ = 2.79;
    } else {
      doorBox.minX = 80;
      doorBox.maxX = 80;
      doorBox.minZ = 80;
      doorBox.maxZ = 80;
    }
  }

  function setBedroomLight(on: boolean) {
    bedroomLit = on;
    if (bedroomLamp) bedroomLamp.intensity = on ? 6 : 0;
    for (const material of bedroomGlow) material.emissiveIntensity = on ? 1.35 : 0;
    if (bedroomRocker) bedroomRocker.position.y = on ? 0.014 : -0.014;
  }
  function setLivingLight(on: boolean) {
    livingLit = on;
    if (hemi) hemi.intensity = on ? 0.52 : 0.045;
    if (fill) fill.intensity = on ? 0.42 : 0;
    if (sun) sun.intensity = on ? 3.25 : 0.12;
    if (roomLight) roomLight.intensity = on ? 1.4 : 0;
    for (const material of livingGlow) material.emissiveIntensity = on ? 2.2 : 0;
    if (livingRocker) livingRocker.position.y = on ? 0.014 : -0.014;
  }

  function nearWardrobe() {
    if (!wardrobeBox || !upstairsNow() || mode !== 'walk' || sit > 0.2) return false;
    if (rampHeight(pos.x, pos.z) !== null) return false;
    if (nearLivingSwitch() || nearBedroomSwitch() || nearDoor()) return false;
    return (
      pos.x > wardrobeBox.min.x + 0.12 &&
      pos.x < wardrobeBox.max.x + 1.2 &&
      pos.z > wardrobeBox.min.z - 0.4 &&
      pos.z < wardrobeBox.max.z + 0.4
    );
  }

  function markWardrobe() {
    if (!wardrobePanel) return;
    const wearing = currentOutfit !== 'tony';
    wardrobePanel.querySelectorAll<HTMLButtonElement>('[data-outfit]').forEach((button) => {
      button.classList.toggle('is-current', button.dataset.outfit === currentOutfit);
    });
    const remove = wardrobePanel.querySelector<HTMLButtonElement>('[data-remove]');
    if (remove) remove.hidden = !wearing;
  }

  function setWardrobeStatus(text: string) {
    const status = wardrobePanel?.querySelector('.wardrobe-status');
    if (status) status.textContent = text;
  }

  function openWardrobe() {
    wardrobeOpen = true;
    wardrobePanel?.classList.add('is-on');
    markWardrobe();
    setWardrobeStatus(currentOutfit === 'tony' ? 'Сейчас на вас обычная одежда.' : 'Костюм надет. Можно ходить, садиться и подниматься по лестнице.');
  }

  function closeWardrobe() {
    wardrobeOpen = false;
    wardrobePanel?.classList.remove('is-on');
  }

  const heldForward = new THREE.Vector3();
  const heldLateral = new THREE.Vector3();
  const heldTarget = new THREE.Vector3();
  const heldUp = new THREE.Vector3(0, 1, 0);
  const heldSide = new THREE.Vector3();
  const heldQuat = new THREE.Quaternion();
  const heldDesired = new THREE.Matrix4();
  const heldLocal = new THREE.Matrix4();
  const heldSize = new THREE.Vector3(1, 1, 1);

  function stickHeld() {
    if (!hall?.held.visible) return;
    const book = hall.held;
    const hand = book.parent;
    if (!hand || hand === player) return;
    hand.updateWorldMatrix(true, false);
    hand.getWorldPosition(heldTarget);
    heldForward.set(Math.sin(bodyYaw), 0, Math.cos(bodyYaw));
    heldLateral.set(heldTarget.x - pos.x, 0, heldTarget.z - pos.z);
    const along = heldLateral.dot(heldForward);
    heldLateral.addScaledVector(heldForward, -along);
    if (heldLateral.lengthSq() < 0.0008) heldLateral.set(Math.cos(bodyYaw), 0, -Math.sin(bodyYaw));
    const reach = heldLateral.length();
    heldLateral.multiplyScalar(1 / reach);
    const gap = currentOutfit === 'tony' ? 0.045 : 0.11;
    heldTarget.set(pos.x, heldTarget.y + 0.22, pos.z);
    heldTarget.addScaledVector(heldLateral, Math.max(reach, 0.14) + gap);
    heldTarget.addScaledVector(heldForward, 0.03);
    heldSide.crossVectors(heldUp, heldLateral).normalize();
    heldQuat.setFromRotationMatrix(heldDesired.makeBasis(heldLateral, heldUp, heldSide));
    heldDesired.compose(heldTarget, heldQuat, heldSize);
    heldLocal.copy(hand.matrixWorld).invert().multiply(heldDesired);
    book.matrixAutoUpdate = false;
    book.matrix.copy(heldLocal);
    book.matrixWorldNeedsUpdate = true;
  }

  function parkBook() {
    if (!hall) return;
    const book = hall.held;
    const hand = handOf?.();
    book.frustumCulled = false;
    book.traverse((child) => {
      child.frustumCulled = false;
    });
    if (hand) {
      hand.add(book);
      stickHeld();
      return;
    }
    if (!player) return;
    book.matrixAutoUpdate = true;
    player.add(book);
    book.position.set(0.2, 0.96, 0.16);
    book.rotation.set(-0.35, 0.3, 1.05);
    book.scale.setScalar(1);
  }

  function showHeld() {
    const book = heldId && hall ? hall.book(heldId) : null;
    hall?.setHeld(heldId);
    libraryUi.setHeld(book ? book.title : null, openReader, returnBook);
    parkBook();
  }

  function takeBook(id: string) {
    if (!hall?.book(id)) return;
    if (heldId === id) {
      returnBook();
      libraryUi.closeShelf();
      return;
    }
    heldId = id;
    showHeld();
    libraryUi.closeShelf();
  }

  function returnBook() {
    heldId = null;
    showHeld();
  }

  function openReader() {
    if (!hall || !heldId) return;
    const book = hall.book(heldId);
    if (!book) return;
    libraryUi.openReader(book);
  }

  function openShelf(item: HallCase) {
    libraryUi.openShelf(
      item.label,
      item.books.map((book) => ({
        id: book.id,
        title: book.title,
        author: book.author,
        year: book.year,
        held: book.id === heldId,
      })),
      takeBook,
    );
  }

  function nearCase() {
    if (!hall || foot > 0.45 || mode !== 'walk' || sit > 0.2) return null;
    let best: HallCase | null = null;
    let score = 1.2;
    for (const item of hall.cases) {
      const dx = Math.abs(pos.x - item.x);
      const dz = pos.z - item.frontZ;
      if (dx > item.halfW + 0.25 || dz < -0.05 || dz > 1.2) continue;
      const dist = Math.hypot(pos.x - item.x, dz);
      if (dist < score) {
        score = dist;
        best = item;
      }
    }
    return best;
  }

  function nearReading() {
    if (!hall || foot > 0.45 || mode !== 'walk' || sit > 0.2) return null;
    let best: ReadingSeat | null = null;
    let score = 1.15;
    for (const spot of hall.seats) {
      const near = Math.min(
        Math.hypot(pos.x - spot.x, pos.z - spot.z),
        Math.hypot(pos.x - spot.feetX, pos.z - spot.feetZ),
        Math.hypot(pos.x - spot.standX, pos.z - spot.standZ),
      );
      if (near < score) {
        score = near;
        best = spot;
      }
    }
    return best;
  }

  async function selectOutfit(id: OutfitId) {
    if (!equipOutfit) {
      setWardrobeStatus('Гардероб ещё открывается.');
      return currentOutfit;
    }
    const labels: Record<OutfitId, string> = {
      tony: 'Тони Старк',
      classic: 'Mark 7',
      mark85: 'Mark 85',
    };
    setWardrobeStatus(id === 'tony' ? 'Снимаем костюм…' : `Надеваем ${labels[id]}…`);
    try {
      const worn = await equipOutfit(id);
      if (worn) currentOutfit = worn;
      markWardrobe();
      setWardrobeStatus(currentOutfit === 'tony' ? 'Снова Тони Старк.' : `${labels[currentOutfit]} надет.`);
    } catch {
      setWardrobeStatus('Не удалось переодеться. Попробуйте ещё раз.');
    }
    return currentOutfit;
  }

  function buildWardrobe() {
    const root = document.createElement('div');
    root.className = 'wardrobe';
    const scrim = document.createElement('button');
    scrim.type = 'button';
    scrim.className = 'wardrobe-scrim';
    scrim.setAttribute('aria-label', 'Закрыть гардероб');
    const card = document.createElement('div');
    card.className = 'wardrobe-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Костюмы Железного человека');
    const head = document.createElement('div');
    head.className = 'wardrobe-head';
    const kicker = document.createElement('p');
    kicker.textContent = 'Гардероб';
    const title = document.createElement('h2');
    title.textContent = 'Костюмы Железного человека';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Закрыть';
    head.append(kicker, title, close);
    const status = document.createElement('p');
    status.className = 'wardrobe-status';
    status.textContent = 'Выберите, что надеть.';
    const list = document.createElement('div');
    list.className = 'wardrobe-list';
    const options: { id: OutfitId; name: string; note: string }[] = [
      { id: 'tony', name: 'Тони Старк', note: 'Обычная одежда' },
      { id: 'classic', name: 'Железный человек', note: 'Mark 7 — классический' },
      { id: 'mark85', name: 'Железный человек', note: 'Mark 85' },
    ];
    for (const option of options) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.outfit = option.id;
      const name = document.createElement('b');
      name.textContent = option.name;
      const note = document.createElement('small');
      note.textContent = option.note;
      button.append(name, note);
      button.addEventListener('click', () => void selectOutfit(option.id));
      list.append(button);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.dataset.remove = '1';
    remove.className = 'wardrobe-remove';
    remove.textContent = 'Снять костюм';
    remove.hidden = true;
    remove.addEventListener('click', () => void selectOutfit('tony'));
    card.append(head, status, list, remove);
    root.append(scrim, card);
    scrim.addEventListener('click', closeWardrobe);
    close.addEventListener('click', closeWardrobe);
    canvas.parentElement?.appendChild(root);
    wardrobePanel = root;
  }

  function captionFor(closeToDoor: boolean) {
    if (mode === 'watch' || wardrobeOpen || libraryUi.readerOpen() || libraryUi.shelfOpen()) return null;
    if (mode === 'walk' && holdingRemote && nearTable()) return 'E — положить пульт на стол';
    if (mode === 'sit' || sit > 0.45) {
      if (activeSpot && activeSpot.floor < 1) return heldId ? 'R — открыть книгу · Q — встать' : 'Q — встать';
      const view = thirdPerson ? 'V — к экрану' : 'V — со стороны';
      if (!holdingRemote) return `E — взять пульт · ${view}`;
      return tvOn ? `E — к экрану · Q — встать · ${view}` : `E — включить телевизор · ${view}`;
    }
    const shelf = nearCase();
    const reading = nearReading();
    if (reading && (!shelf || Math.hypot(pos.x - reading.x, pos.z - reading.z) < Math.hypot(pos.x - shelf.x, pos.z - shelf.frontZ))) {
      return 'E — Сесть почитать';
    }
    if (shelf) return `E — Шкаф «${shelf.label}»`;
    if (nearWardrobe()) return 'E — гардероб, костюмы Железного человека';
    if (nearSofa()) return 'E — сесть на диван';
    if (nearLivingSwitch() || label === 'Выключатель') return livingLit ? 'E — выключить свет' : 'E — включить свет';
    if (nearBedroomSwitch() || label === 'Выключатель спальни') return bedroomLit ? 'E — выключить свет' : 'E — включить свет';
    if (closeToDoor) return doorOpen ? 'E — закрыть дверь' : 'E — открыть дверь';
    if (rampHeight(pos.x, pos.z) !== null) return foot > UPPER - 0.4 ? 'Второй этаж' : 'Лестница наверх';
    return label;
  }

  function playVideo(id: string | null, list: string | null, status: HTMLElement, sound = false) {
    if (!screenHost || (!id && !list)) return;
    videoId = id;
    listId = list;
    let frame = screenHost.querySelector('iframe');
    if (!frame) {
      frame = document.createElement('iframe');
      frame.className = 'yt-frame';
      frame.title = 'YouTube';
      frame.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
      frame.allowFullscreen = true;
      frame.referrerPolicy = 'origin';
      screenHost.appendChild(frame);
    }
    const query = [
      'autoplay=1',
      'playsinline=1',
      'controls=1',
      'rel=0',
      'modestbranding=1',
      sound ? 'mute=0' : 'mute=1',
      `origin=${encodeURIComponent(window.location.origin)}`,
    ].join('&');
    frame.src =
      list && !id
        ? `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(list)}&${query}`
        : `https://www.youtube.com/embed/${id}?${query}`;
    status.textContent = sound ? 'Со звуком' : 'Видео включено. Если тихо — нажмите «Звук».';
  }

  function parseLink(raw: string) {
    const text = raw.trim();
    const id = text.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/))([\w-]{11})/);
    const list = text.match(/[?&]list=([\w-]+)/);
    const bare = /^[\w-]{11}$/.test(text) ? text : null;
    return { video: id?.[1] ?? bare, list: list?.[1] ?? null };
  }

  function showCards(results: HTMLElement, status: HTMLElement, videos: Video[], note: string) {
    results.innerHTML = '';
    status.textContent = note;
    for (const video of videos) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'yt-card';
      const image = document.createElement('img');
      image.alt = '';
      image.src = video.thumb || `https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`;
      const text = document.createElement('span');
      const title = document.createElement('b');
      title.textContent = video.title;
      const meta = document.createElement('small');
      meta.textContent = [video.author, video.length].filter(Boolean).join(' · ');
      text.append(title, meta);
      card.append(image, text);
      card.addEventListener('click', () => {
        playVideo(video.id, null, status);
        status.textContent = `${video.title}. Если тихо — нажмите «Звук».`;
      });
      results.append(card);
    }
  }

  async function searchVideos(query: string, status: HTMLElement, results: HTMLElement) {
    const text = query.trim();
    if (!text) return;
    results.innerHTML = '';
    const link = parseLink(text);
    if (link.video || link.list) {
      status.textContent = '';
      playVideo(link.video, link.list, status);
      return;
    }
    status.textContent = 'Ищем на YouTube…';
    try {
      const response = await fetch(`${assetUrl('api/youtube/search')}?q=${encodeURIComponent(text)}`);
      if (!response.ok) throw new Error('search failed');
      const data = (await response.json()) as { videos?: { videoId: string; title: string; channel?: string; duration?: string; thumbnail?: string }[] };
      const found = (data.videos || []).map((video) => ({
        id: video.videoId,
        title: video.title,
        author: video.channel,
        length: video.duration,
        thumb: video.thumbnail,
      }));
      if (!found.length) {
        status.textContent = 'Ничего не нашлось. Попробуйте другой запрос или вставьте ссылку.';
        return;
      }
      showCards(results, status, found, 'Выберите ролик. Если тихо — нажмите «Звук».');
    } catch {
      status.textContent = 'Поиск не ответил. Вставьте ссылку на ролик с YouTube.';
    }
  }

  function buildOverlay() {
    const root = document.createElement('div');
    root.className = 'yt';
    root.innerHTML = `
      <div class="yt-bar">
        <div class="yt-logo"><i>▶</i> YouTube</div>
        <form class="yt-search">
          <input type="search" placeholder="Поиск на YouTube или ссылка" maxlength="120" autocomplete="off" enterkeyhint="search" />
          <button type="submit">Искать</button>
        </form>
        <button type="button" data-sound>Звук</button>
        <button type="button" data-drop>На стол</button>
        <button type="button" data-stand>Встать</button>
        <button type="button" data-off>Выкл</button>
      </div>
      <div class="yt-status">Найдите ролик или вставьте ссылку. Он останется на телевизоре, даже если встать.</div>
      <div class="yt-results"></div>`;
    const form = root.querySelector('form');
    const input = root.querySelector('input');
    const status = root.querySelector('.yt-status') as HTMLElement | null;
    const results = root.querySelector('.yt-results') as HTMLElement | null;
    const stop = (event: Event) => event.stopPropagation();
    root.addEventListener('pointerdown', stop);
    root.addEventListener('keydown', stop);
    form?.addEventListener('submit', (event) => {
      event.preventDefault();
      if (input && status && results) searchVideos(input.value, status, results);
    });
    root.querySelector('[data-sound]')?.addEventListener('click', () => {
      if (status) playVideo(videoId, listId, status, true);
    });
    root.querySelector('[data-drop]')?.addEventListener('click', () => dropRemote());
    root.querySelector('[data-stand]')?.addEventListener('click', () => {
      mode = 'walk';
    });
    root.querySelector('[data-off]')?.addEventListener('click', () => setTv(false));
    return root;
  }

  function setTv(on: boolean) {
    tvOn = on;
    if (cssScreen) cssScreen.visible = on;
    if (screenMesh) {
      screenMesh.material = on ? screenHole : (screenOff ?? screenMesh.material);
      screenMesh.renderOrder = on ? -1 : 0;
    }
    if (!on) {
      const frame = screenHost?.querySelector('iframe');
      if (frame) frame.src = 'about:blank';
      videoId = null;
      listId = null;
      if (mode === 'watch') mode = 'sit';
    }
  }

  function dropRemote() {
    holdingRemote = false;
    if (!remote) return;
    upper.add(remote);
    remote.scale.setScalar(1);
    remote.position.set(0.62, 0.46, 1.42);
    remote.rotation.set(0, 0.5, 0);
  }
  function takeRemote() {
    if (!remote || !player) return;
    holdingRemote = true;
    player.add(remote);
    remote.scale.setScalar(1);
    remote.position.set(0.18, 0.98, 0.14);
    remote.rotation.set(-0.25, 0.35, 1.15);
  }

  function use() {
    if (!active || mode === 'watch' || wardrobeOpen || libraryUi.readerOpen() || libraryUi.shelfOpen()) return;
    if (mode === 'walk' && holdingRemote && nearTable()) {
      dropRemote();
      return;
    }
    if (mode === 'sit' || sit > 0.6) {
      if (activeSpot && activeSpot.floor < 1) {
        if (heldId) openReader();
        return;
      }
      if (!holdingRemote) {
        takeRemote();
        return;
      }
      if (!tvOn) setTv(true);
      mode = 'watch';
      return;
    }
    const shelf = nearCase();
    const reading = nearReading();
    if (reading && (!shelf || Math.hypot(pos.x - reading.x, pos.z - reading.z) < Math.hypot(pos.x - shelf.x, pos.z - shelf.frontZ))) {
      const hipShift = currentOutfit === 'classic' ? -1 : 1;
      activeSpot = {
        yaw: reading.yaw,
        feetX: reading.hipX + (reading.feetX - reading.hipX) * hipShift,
        feetZ: reading.hipZ + (reading.feetZ - reading.hipZ) * hipShift,
        standX: reading.standX,
        standZ: reading.standZ,
        floor: 0,
        lift: reading.lift,
      };
      mode = 'sit';
      return;
    }
    if (shelf) {
      openShelf(shelf);
      return;
    }
    if (nearWardrobe()) openWardrobe();
    else if (nearSofa()) {
      if (livingSpot) activeSpot = livingSpot;
      mode = 'sit';
    }
    else if (nearLivingSwitch() || label === 'Выключатель') setLivingLight(!livingLit);
    else if (nearBedroomSwitch() || label === 'Выключатель спальни') setBedroomLight(!bedroomLit);
  }
  function stand() {
    if (mode === 'watch') mode = 'sit';
    else if (mode === 'sit') mode = 'walk';
  }

  function updateSit(dt: number) {
    if (!activeSpot) return;
    const seated = mode !== 'walk';
    sit += ((seated ? 1 : 0) - sit) * (1 - Math.exp(-4.2 * dt));
    if (seated) {
      pos.x += (activeSpot.feetX - pos.x) * (1 - Math.exp(-3.4 * dt));
      pos.z += (activeSpot.feetZ - pos.z) * (1 - Math.exp(-3.4 * dt));
      bodyYaw += Math.atan2(Math.sin(activeSpot.yaw - bodyYaw), Math.cos(activeSpot.yaw - bodyYaw)) * (1 - Math.exp(-5 * dt));
      if (!thirdPerson && activeSpot.floor > 1) {
        const viewYaw = Math.atan2(Math.sin(activeSpot.yaw + Math.PI), Math.cos(activeSpot.yaw + Math.PI));
        yaw += (viewYaw - yaw) * (1 - Math.exp(-3.2 * dt));
        yawTarget = yaw;
        pitch += (0 - pitch) * (1 - Math.exp(-3 * dt));
        pitchTarget = pitch;
      }
      foot = activeSpot.floor + activeSpot.lift;
    } else if (sit > 0.03) {
      pos.x += (activeSpot.standX - pos.x) * (1 - Math.exp(-3.6 * dt));
      pos.z += (activeSpot.standZ - pos.z) * (1 - Math.exp(-3.6 * dt));
      foot = activeSpot.floor;
    }
  }

  function updateWatch(dt: number) {
    const hud = mode === 'watch' && tvOn;
    const target = hud && !thirdPerson ? 1 : 0;
    const previous = watch;
    watch += (target - watch) * (1 - Math.exp(-2.8 * dt));
    const screenView = watch >= 0.5;
    if ((previous < 0.5 && screenView) || (previous >= 0.5 && !screenView)) hooks.onWatch(screenView);
    overlay?.classList.toggle('is-on', hud);
    const interactive = hud;
    if (screenHost) screenHost.style.pointerEvents = interactive ? 'auto' : 'none';
    const frame = screenHost?.querySelector('iframe');
    if (frame) frame.style.pointerEvents = interactive ? 'auto' : 'none';
    if (tvLight) tvLight.intensity += ((tvOn ? 1.7 : 0) - tvLight.intensity) * (1 - Math.exp(-4 * dt));
  }

  function frameScreen(root: THREE.Object3D) {
    const found: THREE.Mesh[] = [];
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh && mesh.name === 'screen') found.push(mesh);
    });
    const panel = found[0];
    const center = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const axisX = new THREE.Vector3();
    const axisY = new THREE.Vector3();
    let width = 1.15;
    let height = 0.65;
    if (panel) {
      panel.updateWorldMatrix(true, false);
      const geometry = panel.geometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const bounds = geometry.boundingBox;
      if (!bounds) return;
      const size = new THREE.Vector3(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y, bounds.max.z - bounds.min.z);
      const basis = panel.matrixWorld.elements;
      const x = new THREE.Vector3(basis[0], basis[1], basis[2]);
      const y = new THREE.Vector3(basis[4], basis[5], basis[6]);
      const z = new THREE.Vector3(basis[8], basis[9], basis[10]);
      const sx = x.length() * size.x;
      const sy = y.length() * size.y;
      const sz = z.length() * size.z;
      x.normalize();
      y.normalize();
      z.normalize();
      center.copy(bounds.getCenter(new THREE.Vector3()));
      panel.localToWorld(center);
      if (sz <= sx && sz <= sy) {
        normal.copy(z);
        axisX.copy(x);
        axisY.copy(y);
        width = sx;
        height = sy;
      } else if (sx <= sy && sx <= sz) {
        normal.copy(x);
        axisX.copy(z);
        axisY.copy(y);
        width = sz;
        height = sy;
      } else {
        normal.copy(y);
        axisX.copy(x);
        axisY.copy(z);
        width = sx;
        height = sz;
      }
    }
    const sofa = new THREE.Vector3(seat?.x ?? 0.35, 1.1, 1.2);
    if (normal.dot(sofa.clone().sub(center)) < 0) normal.negate();
    axisX.crossVectors(new THREE.Vector3(0, 1, 0), normal);
    if (axisX.lengthSq() < 1e-6) axisX.set(1, 0, 0);
    axisX.normalize();
    axisY.crossVectors(normal, axisX).normalize();
    center.addScaledVector(normal, 0.012);
    screenFrame.center.copy(center);
    screenFrame.normal.copy(normal);
    screenFrame.up.copy(axisY);
    screenFrame.width = width;
    screenFrame.height = height;
    const host = document.createElement('div');
    host.className = 'tv-screen';
    const pixelH = Math.max(540, Math.round((height / width) * 960));
    host.style.width = '960px';
    host.style.height = `${pixelH}px`;
    host.style.pointerEvents = 'none';
    screenHost = host;
    const object = new CSS3DObject(host);
    object.position.copy(center);
    object.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(axisX, axisY, normal));
    object.scale.set(width / 960, height / pixelH, 1);
    object.visible = false;
    cssScreen = object;
    scene.add(object);
    overlay = document.createElement('div');
    overlay.className = 'yt-overlay';
    overlay.appendChild(buildOverlay());
    canvas.parentElement?.appendChild(overlay);
    tvLight = new THREE.RectAreaLight('#e7eeff', 0, 6.5, 1.4);
    tvLight.position.copy(center).addScaledVector(normal, 0.35);
    tvLight.lookAt(center);
    scene.add(tvLight);
  }

  function stepKitchen(dx: number, dz: number) {
    if (!kitchen) return { x: pos.x, z: pos.z, foot };
    const slid = slideKitchen(kitchen.bvh, pos.x, pos.z, dx, dz);
    const boxed = resolveCircle(slid.x, slid.z, foot, boxes.concat(stairBoxes()));
    const clamped = clampLevel(boxed.x, boxed.z, foot);
    const nextFoot = sampleFoot(clamped.x, clamped.z, foot);
    if (Math.abs(nextFoot - foot) > 0.28 && rampHeight(clamped.x, clamped.z) === null) return { x: pos.x, z: pos.z, foot };
    return { x: clamped.x, z: clamped.z, foot: nextFoot };
  }

  function addBounds(object: THREE.Object3D, pad = 0.02, _above = 1.2) {
    object.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(object);
    if (bounds.max.y - bounds.min.y < 0.2) return;
    boxes.push({
      minX: bounds.min.x - pad,
      maxX: bounds.max.x + pad,
      minZ: bounds.min.z - pad,
      maxZ: bounds.max.z + pad,
      minFoot: UPPER - 0.8,
    });
    void _above;
  }

  function addGroundBounds(object: THREE.Object3D, pad = 0.05) {
    object.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(object);
    boxes.push({
      minX: bounds.min.x - pad,
      maxX: bounds.max.x + pad,
      minZ: bounds.min.z - pad,
      maxZ: bounds.max.z + pad,
      maxFoot: 1.35,
    });
  }

  function colorize(texture: THREE.Texture, anisotropy: number, repeatX = 1, repeatY = 1) {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = anisotropy;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
    return texture;
  }
  function dataMap(texture: THREE.Texture, anisotropy: number) {
    texture.colorSpace = THREE.NoColorSpace;
    texture.anisotropy = anisotropy;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    return texture;
  }

  function paintModel(
    root: THREE.Object3D,
    library: Record<string, THREE.Material>,
    fallback: THREE.Material,
    tangents: boolean,
    shadows: boolean,
  ) {
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const source = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const next = source.map((material) => library[material.name] ?? fallback);
      for (const material of source) material.dispose();
      mesh.material = next.length === 1 ? next[0] : next;
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      if (!tangents) return;
      try {
        mesh.geometry.computeTangents();
      } catch {
        /* the sofa still reads its normal map without tangents */
      }
    });
  }

  function makeSwitch(name: string) {
    const group = new THREE.Group();
    group.userData.label = name;
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, 0.14, 0.09),
      new THREE.MeshStandardMaterial({ color: '#f3f0e8', roughness: 0.5 }),
    );
    const recess = new THREE.Mesh(
      new THREE.BoxGeometry(0.006, 0.074, 0.03),
      new THREE.MeshStandardMaterial({ color: '#ddd8ce', roughness: 0.62 }),
    );
    recess.position.x = -0.011;
    const rocker = new THREE.Mesh(
      new THREE.BoxGeometry(0.014, 0.048, 0.016),
      new THREE.MeshStandardMaterial({ color: '#fafafa', roughness: 0.35 }),
    );
    rocker.position.set(-0.02, 0.014, 0);
    group.add(plate, recess, rocker);
    return { group, rocker };
  }

  function eastWall() {
    const shape = new THREE.Shape();
    shape.moveTo(-LIVING_D / 2, 0);
    shape.lineTo(LIVING_D / 2, 0);
    shape.lineTo(LIVING_D / 2, WALL_H);
    shape.lineTo(-LIVING_D / 2, WALL_H);
    shape.closePath();
    const windowHole = new THREE.Path();
    const left = -0.55 - 1.28 / 2;
    const right = 0.09;
    windowHole.moveTo(left, 0.92);
    windowHole.lineTo(left, 2.04);
    windowHole.lineTo(right, 2.04);
    windowHole.lineTo(right, 0.92);
    windowHole.closePath();
    const doorHole = new THREE.Path();
    doorHole.moveTo(1.83, 0);
    doorHole.lineTo(1.83, 2.2);
    doorHole.lineTo(2.87, 2.2);
    doorHole.lineTo(2.87, 0);
    doorHole.closePath();
    shape.holes.push(windowHole, doorHole);
    const geometry = new THREE.ShapeGeometry(shape);
    const position = geometry.attributes.position;
    const uv = new Float32Array(position.count * 2);
    for (let i = 0; i < position.count; i++) {
      uv[i * 2] = position.getX(i) / LIVING_D + 0.5;
      uv[i * 2 + 1] = position.getY(i) / WALL_H;
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.computeVertexNormals();
    return geometry;
  }

  function addWindow(material: THREE.Material) {
    const width = 1.28;
    const centerZ = -0.55;
    const x = LIVING_W / 2 + 0.18;
    const trim = 0.09;
    const depth = 0.56;
    const group = new THREE.Group();
    group.userData.label = 'Окно';
    const bar = (sx: number, sy: number, sz: number, px: number, py: number, pz: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), material);
      mesh.position.set(px, py, pz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    };
    const mid = 1.48;
    bar(depth, 1.3, trim, x, mid, centerZ - width / 2 - trim / 2);
    bar(depth, 1.3, trim, x, mid, 0.135);
    bar(depth, trim, 1.46, x, 0.92 - trim / 2, centerZ);
    bar(depth, trim, 1.46, x, 2.085, centerZ);
    bar(depth, 1.12, 0.045, x, mid, centerZ);
    bar(depth, 0.045, width, x, mid, centerZ);
    const paneMat = new THREE.MeshStandardMaterial({
      color: '#d5eaf6',
      transparent: true,
      opacity: 0.16,
      roughness: 0.04,
      metalness: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const pane = (z: number, y: number) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.5975, 0.5175), paneMat);
      mesh.rotation.y = -Math.PI / 2;
      mesh.position.set(LIVING_W / 2 - 0.02, y, z);
      mesh.renderOrder = 2;
      group.add(mesh);
    };
    pane(-0.572 - 1.235 / 4, 1.77075);
    pane(-0.21925, 1.77075);
    pane(-0.572 - 1.075 / 4, 1.458 - 1.075 / 4);
    pane(-0.21925, 1.458 - 1.075 / 4);
    putUp(group);
    addBounds(group, 0.02, 2.4);
  }

  function addDoor(wood: THREE.Texture) {
    const oak = new THREE.MeshStandardMaterial({ map: wood, roughness: 0.42, metalness: 0.04 });
    const panel = new THREE.MeshStandardMaterial({ color: 4858386, roughness: 0.62 });
    const brass = new THREE.MeshStandardMaterial({ color: 13159632, roughness: 0.28, metalness: 0.92 });
    const jamb = (z: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.2, 0.1), oak);
      mesh.position.set(4.5, 1.1, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      putUp(mesh);
      addBounds(mesh, 0.02, 1.3);
    };
    jamb(1.78);
    jamb(2.92);
    const header = new THREE.Mesh(new THREE.BoxGeometry(0.55, WALL_H - 2.2, 1.24), oak);
    header.position.set(4.5, 2.2 + (WALL_H - 2.2) / 2, DOOR_Z);
    header.receiveShadow = true;
    putUp(header);
    const threshold = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 0.025, 1.04),
      new THREE.MeshStandardMaterial({ color: 9069124, roughness: 0.7 }),
    );
    threshold.position.set(4.5, 0.012, DOOR_Z);
    threshold.receiveShadow = true;
    putUp(threshold);
    const group = new THREE.Group();
    group.position.set(4.5, 0, 1.85);
    const leaf = new THREE.Group();
    const slabW = 0.98;
    const slabH = 2.16;
    const part = (z: number, y: number, x: number, sx: number, sy: number, sz: number, material: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      leaf.add(mesh);
    };
    part(0, slabH / 2, 0, 0.04, slabH, slabW, panel);
    part(-0.42, slabH / 2, 0.028, 0.016, 2.08, 0.11, oak);
    part(slabW / 2 - 0.07, slabH / 2, 0.028, 0.016, 2.08, 0.11, oak);
    for (let i = 0; i < 4; i++) part(0, 0.3725 + i * 0.465, 0.032, 0.014, 0.425, 0.64, oak);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.16), brass);
    handle.position.set(0.05, 1.02, slabW / 2 - 0.16);
    leaf.add(handle);
    leaf.position.z = slabW / 2;
    group.add(leaf);
    group.userData.label = 'Дверь';
    putUp(group);
    door = group;
  }

  function addTable(material: THREE.Material) {
    const shape = new THREE.Shape();
    shape.moveTo(-0.62, 0);
    shape.lineTo(-0.62, 0.05);
    shape.lineTo(-0.5, 0.1);
    shape.lineTo(0.28, 0.1);
    shape.lineTo(0.4, 0);
    shape.lineTo(0.6, 0);
    shape.quadraticCurveTo(0.7, 0.02, 0.7, 0.14);
    shape.lineTo(0.7, 0.26);
    shape.quadraticCurveTo(0.7, 0.42, 0.54, 0.42);
    shape.lineTo(-0.44, 0.42);
    shape.quadraticCurveTo(-0.56, 0.42, -0.56, 0.3);
    shape.lineTo(-0.56, 0.18);
    shape.lineTo(-0.62, 0.05);
    const hole = new THREE.Path();
    hole.moveTo(-0.36, 0.17);
    hole.lineTo(0.24, 0.17);
    hole.quadraticCurveTo(0.3, 0.17, 0.3, 0.22);
    hole.lineTo(0.3, 0.28);
    hole.quadraticCurveTo(0.3, 0.33, 0.24, 0.33);
    hole.lineTo(-0.36, 0.33);
    hole.lineTo(-0.36, 0.17);
    shape.holes.push(hole);
    const slice = new THREE.ExtrudeGeometry(shape, { depth: 0.0128, bevelEnabled: false, curveSegments: 10 });
    slice.translate(0, 0, -0.0064);
    slice.computeVertexNormals();
    const table = new THREE.Group();
    table.userData.label = 'Журнальный столик';
    for (let i = 0; i < 38; i++) {
      const mesh = new THREE.Mesh(slice, material);
      mesh.position.z = -0.2627 + i * 0.0142;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      table.add(mesh);
    }
    table.position.set(0.35, 0, 1.18);
    putUp(table);
    addBounds(table, 0.03, 1.2);
  }

  function addRemote() {
    const group = new THREE.Group();
    group.name = 'remote';
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.048, 0.014, 0.155),
      new THREE.MeshStandardMaterial({ color: '#1c1c1c', roughness: 0.42, metalness: 0.18 }),
    );
    body.castShadow = true;
    const button = new THREE.Mesh(
      new THREE.BoxGeometry(0.014, 0.006, 0.014),
      new THREE.MeshStandardMaterial({ color: '#d23b32', roughness: 0.4, emissive: '#4a100c', emissiveIntensity: 0.6 }),
    );
    button.position.set(0.012, 0.009, -0.05);
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.004, 0.07),
      new THREE.MeshStandardMaterial({ color: '#2a2a2a', roughness: 0.55 }),
    );
    pad.position.set(0, 0.008, 0.02);
    group.add(body, button, pad);
    group.userData.label = 'Пульт';
    group.position.set(0.62, 0.455, 1.42);
    group.rotation.set(0, 0.5, 0);
    putUp(group);
    remote = group;
  }

  function tick() {
    if (!alive) return;
    const dt = delta();
    if (active) {
      if (mode !== 'watch' || thirdPerson) {
        yawTarget -= lookX * 0.00215;
        pitchTarget -= lookY * 0.00215;
        pitchTarget = Math.max(-1.15, Math.min(1.15, pitchTarget));
        const lookBlend = 1 - Math.exp(-14 * dt);
        yaw += (yawTarget - yaw) * lookBlend;
        pitch += (pitchTarget - pitch) * lookBlend;
      }
      lookX = 0;
      lookY = 0;
      let forward = 0;
      let strafe = 0;
      const movementLocked = wardrobeOpen || libraryUi.readerOpen() || libraryUi.shelfOpen();
      if (mode === 'walk' && sit < 0.08 && !movementLocked) {
        if (keys.has('KeyW') || keys.has('ArrowUp')) forward += 1;
        if (keys.has('KeyS') || keys.has('ArrowDown')) forward -= 1;
        if (keys.has('KeyD') || keys.has('ArrowRight')) strafe += 1;
        if (keys.has('KeyA') || keys.has('ArrowLeft')) strafe -= 1;
        const axes = hooks.getAxes();
        forward += axes.f;
        strafe += axes.s;
      }
      const magnitude = Math.hypot(forward, strafe);
      const pace = Math.min(1, magnitude);
      const running = keys.has('ShiftLeft') || keys.has('ShiftRight') || hooks.getAxes().run;
      const meters = running ? 2.4 : 1.28;
      const aheadX = -Math.sin(yaw);
      const aheadZ = -Math.cos(yaw);
      const sideX = Math.cos(yaw);
      const sideZ = -Math.sin(yaw);
      const vx = magnitude > 0.001 ? ((aheadX * forward + sideX * strafe) / magnitude) * meters * pace : 0;
      const vz = magnitude > 0.001 ? ((aheadZ * forward + sideZ * strafe) / magnitude) * meters * pace : 0;
      wishX = vx;
      const smooth = 1 - Math.exp(-3.15 * dt);
      velocity.x += (vx - velocity.x) * smooth;
      velocity.z += (vz - velocity.z) * smooth;
      if (mode === 'walk' && sit < 0.08 && !movementLocked) {
        const dx = velocity.x * dt;
        const dz = velocity.z * dt;
        const onStair = rampHeight(pos.x, pos.z) !== null;
        const next =
          foot < 0.55 && !onStair && kitchen
            ? stepKitchen(dx, dz)
            : integrate(pos.x, pos.z, foot, dx, dz, boxes);
        if (dt > 0) {
          velocity.x = (next.x - pos.x) / dt;
          velocity.z = (next.z - pos.z) / dt;
        }
        pos.x = next.x;
        pos.z = next.z;
        foot = next.foot;
      } else velocity.set(0, 0, 0);
      pos.y = foot + EYE - 0.46 * sit;
      updateDoor(dt);
      updateSit(dt);
      updateGait(dt);
      stickHeld();
      updateWatch(dt);
      captionAt += dt;
      const closeToDoor = nearDoor();
      const busy = mode !== 'walk' || sit > 0.2;
      if (!busy && captionAt > 0.12 && !closeToDoor && !nearSofa()) {
        captionAt = 0;
        raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
        const hits = raycaster.intersectObjects(scene.children, true);
        let found: string | null = null;
        for (const hit of hits) {
          if (hit.distance > 3.6) break;
          if (hit.object === cssScreen) continue;
          let node: THREE.Object3D | null = hit.object;
          while (node) {
            if (typeof node.userData.label === 'string') {
              found = node.userData.label;
              break;
            }
            node = node.parent;
          }
          if (found) break;
        }
        label = found;
      }
      const nextCaption = captionFor(closeToDoor);
      if (nextCaption !== caption) {
        caption = nextCaption;
        hooks.onTarget(nextCaption);
      }
    }
    placeCamera();
    renderer.render(scene, camera);
    css.render(scene, camera);
  }
  renderer.setAnimationLoop(tick);

  void (async () => {
    try {
      hooks.onProgress(0.04, 'Открываем модели');
      const manager = new THREE.LoadingManager();
      manager.onProgress = (_url, loaded, total) => {
        hooks.onProgress(total ? loaded / total : 0, 'Расставляем мебель');
      };
      const gltf = new GLTFLoader(manager);
      const textures = new THREE.TextureLoader(manager);
      const anisotropy = renderer.capabilities.getMaxAnisotropy();
      const [wardrobeGltf, sofaGltf, tvGltf, chandelierGltf, bedChandelierGltf, wood, floor, brick, rug, rugBump, sofaColor, sofaNormal, sofaRough, tableWood, ceil] =
        await Promise.all([
          gltf.loadAsync(assetUrl('models/wardrobe.glb')),
          gltf.loadAsync(assetUrl('models/sofa.glb')),
          gltf.loadAsync(assetUrl('models/tv.glb')),
          gltf.loadAsync(assetUrl('models/chandelier.glb')),
          gltf.loadAsync(assetUrl('models/chandelier-bed.glb')),
          textures.loadAsync(assetUrl('textures/wood.jpg')),
          textures.loadAsync(assetUrl('textures/floor.jpg')),
          textures.loadAsync(assetUrl('textures/brick.png')),
          textures.loadAsync(assetUrl('textures/rug.jpg')),
          textures.loadAsync(assetUrl('textures/rug-bump.jpg')),
          textures.loadAsync(assetUrl('textures/sofa-color.jpg')),
          textures.loadAsync(assetUrl('textures/sofa-normal.jpg')),
          textures.loadAsync(assetUrl('textures/sofa-rough.jpg')),
          textures.loadAsync(assetUrl('textures/table-wood.jpg')),
          textures.loadAsync(assetUrl('textures/bed-ceil.jpg')),
        ]);
      colorize(wood, anisotropy);
      colorize(floor, anisotropy, 6.2, 5.4);
      colorize(brick, anisotropy, LIVING_W / 1.7, WALL_H / 1.08);
      const brickSide = brick.clone();
      brickSide.repeat.set(LIVING_D / 1.7, WALL_H / 1.08);
      brickSide.needsUpdate = true;
      colorize(rug, anisotropy, 3.6, 3.1);
      rugBump.colorSpace = THREE.NoColorSpace;
      rugBump.wrapS = rugBump.wrapT = THREE.RepeatWrapping;
      rugBump.repeat.set(4.5, 3.8);
      colorize(sofaColor, anisotropy);
      sofaColor.wrapS = sofaColor.wrapT = THREE.ClampToEdgeWrapping;
      dataMap(sofaNormal, anisotropy);
      dataMap(sofaRough, anisotropy);
      colorize(tableWood, anisotropy, 2.4, 2.4);
      tableWood.wrapS = tableWood.wrapT = THREE.ClampToEdgeWrapping;
      colorize(ceil, anisotropy, LIVING_W / 1.5, LIVING_D / 1.5);
      scene.add(buildStairs(wood));
      tableWood.rotation = Math.PI / 2;
      tableWood.center.set(0.5, 0.5);

      const trim = new THREE.MeshStandardMaterial({ map: wood, color: '#c4a27a', roughness: 0.62, metalness: 0.03 });
      const library = {
        wood: trim,
        metal: new THREE.MeshStandardMaterial({ color: '#d0d4d8', roughness: 0.16, metalness: 1, envMapIntensity: 1.1 }),
        mirror: new THREE.MeshPhysicalMaterial({
          color: '#f7f8f8',
          roughness: 0.03,
          metalness: 1,
          envMapIntensity: 1.3,
          side: THREE.DoubleSide,
        }),
        fabric: new THREE.MeshStandardMaterial({
          map: sofaColor,
          normalMap: sofaNormal,
          normalScale: new THREE.Vector2(0.42, 0.42),
          roughnessMap: sofaRough,
          roughness: 0.9,
          metalness: 0,
        }),
        fabricDark: new THREE.MeshStandardMaterial({ map: sofaColor, color: '#8a5a36', roughness: 0.86, metalness: 0 }),
      };
      paintModel(wardrobeGltf.scene, library, trim, false, true);
      paintModel(sofaGltf.scene, library, trim, true, false);

      const wallNS = new THREE.MeshStandardMaterial({ map: brick, roughness: 0.96 });
      const wallEW = new THREE.MeshStandardMaterial({ map: brickSide, roughness: 0.96, side: THREE.DoubleSide });
      const floorMat = new THREE.MeshStandardMaterial({ map: floor, roughness: 0.8, metalness: 0.02, side: THREE.DoubleSide });
      const addWall = (mesh: THREE.Mesh) => {
        mesh.receiveShadow = true;
        putUp(mesh);
      };
      const west = new THREE.Mesh(new THREE.PlaneGeometry(LIVING_D, WALL_H), wallEW);
      west.rotation.y = Math.PI / 2;
      west.position.set(-LIVING_W / 2, WALL_H / 2, 0);
      addWall(west);
      const north = new THREE.Mesh(new THREE.PlaneGeometry(LIVING_W, WALL_H), wallNS);
      north.rotation.y = Math.PI;
      north.position.set(0, WALL_H / 2, LIVING_D / 2);
      addWall(north);
      const south = new THREE.Mesh(new THREE.PlaneGeometry(LIVING_W, WALL_H), wallNS);
      south.position.set(0, WALL_H / 2, -LIVING_D / 2);
      addWall(south);
      const east = new THREE.Mesh(eastWall(), wallEW);
      east.rotation.y = -Math.PI / 2;
      east.position.set(LIVING_W / 2, 0, 0);
      addWall(east);
      const ground = new THREE.Mesh(
        holedSheet(
          -LIVING_W / 2,
          LIVING_W / 2,
          -LIVING_D / 2,
          LIVING_D / 2,
          VOID,
          (x, z) => [x / LIVING_W + 0.5, -z / LIVING_D + 0.5],
        ),
        floorMat,
      );
      ground.name = 'living-floor';
      ground.receiveShadow = true;
      putUp(ground);
      const livingCeiling = new THREE.Mesh(
        new THREE.PlaneGeometry(LIVING_W, LIVING_D),
        new THREE.MeshStandardMaterial({ color: '#f4efe6', roughness: 0.9 }),
      );
      livingCeiling.rotation.x = Math.PI / 2;
      livingCeiling.position.y = LIVING_CLEAR;
      putUp(livingCeiling);
      const skirt = new THREE.MeshStandardMaterial({ map: wood, color: '#c9a27a', roughness: 0.62 });
      const baseboard = (w: number, d: number, x: number, z: number) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.09, d), skirt);
        mesh.position.set(x, 0.045, z);
        mesh.receiveShadow = true;
        putUp(mesh);
      };
      baseboard(LIVING_W, 0.028, 0, -LIVING_D / 2 + 0.014);
      baseboard(LIVING_W, 0.028, 0, LIVING_D / 2 - 0.014);
      baseboard(0.028, LIVING_D, -LIVING_W / 2 + 0.014, 0);
      const eastX = LIVING_W / 2 - 0.014;
      const southEnd = STAIR.z0 - 0.04;
      const northEnd = STAIR.z1 + 0.04;
      const skirtSouth = -LIVING_D / 2;
      const skirtNorth = LIVING_D / 2;
      baseboard(0.028, southEnd - skirtSouth, eastX, (skirtSouth + southEnd) / 2);
      baseboard(0.028, skirtNorth - northEnd, eastX, (northEnd + skirtNorth) / 2);
      addWindow(skirt);

      const rugMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(3.7, 3.15),
        new THREE.MeshStandardMaterial({ map: rug, bumpMap: rugBump, bumpScale: 0.15, roughness: 0.98, side: THREE.DoubleSide }),
      );
      rugMesh.rotation.x = -Math.PI / 2;
      rugMesh.position.set(0.35, 0.008, 1.15);
      rugMesh.receiveShadow = true;
      putUp(rugMesh);

      hemi = new THREE.HemisphereLight('#fff3e4', '#8d7356', 0.52);
      putUp(hemi);
      fill = new THREE.DirectionalLight('#d7e4f4', 0.42);
      fill.position.set(-3.5, 3.4, 2.2);
      putUp(fill);
      sun = new THREE.DirectionalLight('#ffd2a6', 3.25);
      sun.position.set(6.8, 5.2, -0.6);
      sun.target.position.set(-1.2, 1.05, 0.2);
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.near = 0.4;
      sun.shadow.camera.far = 24;
      sun.shadow.camera.left = -7.5;
      sun.shadow.camera.right = 7.5;
      sun.shadow.camera.top = 7.5;
      sun.shadow.camera.bottom = -7.5;
      sun.shadow.bias = -0.00022;
      sun.shadow.normalBias = 0.04;
      putUp(sun);
      putUp(sun.target);
      roomLight = new THREE.RectAreaLight('#ffe3c2', 1.4, 8, 2);
      roomLight.position.set(1.4, 1.35, 0.6);
      roomLight.lookAt(0.2, 0.4, 1.2);
      putUp(roomLight);

      const chandelier = chandelierGltf.scene;
      chandelier.userData.label = 'Люстра';
      chandelier.scale.setScalar(0.6);
      putUp(chandelier);
      chandelier.updateMatrixWorld(true);
      const chandelierBounds = new THREE.Box3().setFromObject(chandelier);
      const chandelierCenter = chandelierBounds.getCenter(new THREE.Vector3());
      chandelier.position.set(-chandelierCenter.x, LIVING_CLEAR + 0.01 - chandelierBounds.max.y, -chandelierCenter.z);
      chandelier.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
          const standard = material as THREE.MeshStandardMaterial;
          const name = `${standard.name || ''} ${mesh.name || ''}`.toLowerCase();
          if (!('emissive' in standard)) continue;
          if (name.includes('emission') || name.includes('revolved')) {
            standard.emissive = new THREE.Color('#ffb15a');
            standard.emissiveIntensity = 2.2;
            standard.toneMapped = false;
            livingGlow.push(standard);
          }
        }
      });

      const livingSwitch = makeSwitch('Выключатель');
      livingRocker = livingSwitch.rocker;
      livingSwitch.group.position.set(LIVING_W / 2 - 0.011, 1.18, SWITCH.z);
      livingSwitch.group.rotation.y = 0;
      putUp(livingSwitch.group);

      const wardrobe = wardrobeGltf.scene;
      wardrobe.userData.label = 'Шкаф';
      wardrobe.rotation.y = Math.PI / 2;
      putUp(wardrobe);
      wardrobe.updateMatrixWorld(true);
      let fitted = new THREE.Box3().setFromObject(wardrobe);
      wardrobe.position.y -= fitted.min.y;
      wardrobe.updateMatrixWorld(true);
      fitted = new THREE.Box3().setFromObject(wardrobe);
      wardrobe.position.x += -LIVING_W / 2 + 0.025 - fitted.min.x;
      wardrobe.position.z += -fitted.getCenter(new THREE.Vector3()).z;
      wardrobe.updateMatrixWorld(true);
      addBounds(wardrobe, 0.04, 1.2);
      wardrobeBox = new THREE.Box3().setFromObject(wardrobe);

      const sofa = sofaGltf.scene;
      sofa.userData.label = 'Диван';
      sofa.rotation.y = Math.PI;
      putUp(sofa);
      sofa.updateMatrixWorld(true);
      fitted = new THREE.Box3().setFromObject(sofa);
      sofa.position.y -= fitted.min.y;
      sofa.updateMatrixWorld(true);
      fitted = new THREE.Box3().setFromObject(sofa);
      sofa.position.x += 0.35 - fitted.getCenter(new THREE.Vector3()).x;
      sofa.position.z += LIVING_D / 2 - 0.7 - fitted.max.z;
      sofa.updateMatrixWorld(true);
      addBounds(sofa, 0.06, 1.2);

      const tv = tvGltf.scene;
      tv.userData.label = 'Телевизор';
      tv.rotation.y = Math.PI / 2;
      putUp(tv);
      tv.updateMatrixWorld(true);
      fitted = new THREE.Box3().setFromObject(tv);
      const tvCenter = fitted.getCenter(new THREE.Vector3());
      tv.position.x += 0.35 - tvCenter.x;
      tv.position.y += 1.28 - tvCenter.y;
      tv.updateMatrixWorld(true);
      fitted = new THREE.Box3().setFromObject(tv);
      tv.position.z += -LIVING_D / 2 + 0.02 - fitted.min.z;
      tv.updateMatrixWorld(true);
      tv.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        const material = mesh.material as THREE.MeshStandardMaterial;
        if (mesh.name === 'screen' && material?.isMeshStandardMaterial) {
          material.color.set('#0c1014');
          material.metalness = 0.9;
          material.roughness = 0.08;
          material.envMapIntensity = 1.15;
          screenMesh = mesh;
          screenOff = material;
        }
      });
      addBounds(tv, 0.03, 1.2);

      addTable(new THREE.MeshStandardMaterial({ map: tableWood, color: '#e7c2a4', roughness: 0.55, metalness: 0.02 }));
      addRemote();
      const sofaBounds = new THREE.Box3().setFromObject(sofa);
      const sofaDepth = sofaBounds.max.z - sofaBounds.min.z;
      seat = { x: (sofaBounds.min.x + sofaBounds.max.x) / 2, z: sofaBounds.min.z + sofaDepth * 0.62, yaw: Math.PI };
      feetAt = { x: seat.x, z: sofaBounds.min.z - 0.08 };
      standAt = { x: seat.x, z: sofaBounds.min.z - 0.72 };
      livingSpot = { yaw: seat.yaw, feetX: feetAt.x, feetZ: feetAt.z, standX: standAt.x, standZ: standAt.z, floor: UPPER, lift: 0 };
      activeSpot = livingSpot;
      frameScreen(tv);

      const [bedroom, character, hallWorld] = await Promise.all([
        loadBedroom(manager, anisotropy),
        loadCharacter(manager, anisotropy),
        loadHall(manager),
      ]);
      const bedroomGroup = bedroom.group;
      bedroomGroup.rotation.y = Math.PI;
      bedroomGroup.position.set(9.98, 0, 1.15);
      putUp(bedroomGroup);
      bedroomGroup.updateMatrixWorld(true);
      const clip = new THREE.Plane(new THREE.Vector3(1, 0, 0), -4.78);
      bedroomGroup.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const name = (mesh.name || '').toLowerCase();
        if (name === 'cube') {
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const material of materials) {
            material.clippingPlanes = [clip];
            material.clipShadows = true;
            material.needsUpdate = true;
          }
        }
        if (BED_SHADOW.has(name)) addBounds(mesh, 0.04, 1.3);
      });

      const bedLight = bedChandelierGltf.scene;
      bedLight.userData.label = 'Люстра';
      const bedSize = new THREE.Box3().setFromObject(bedLight).getSize(new THREE.Vector3());
      bedLight.scale.setScalar(1.15 / Math.max(bedSize.x, bedSize.z, 0.01));
      bedroomGroup.add(bedLight);
      bedLight.updateMatrixWorld(true);
      const bedBounds = new THREE.Box3().setFromObject(bedLight);
      const bedCenter = bedBounds.getCenter(new THREE.Vector3());
      bedLight.position.x += bedCenter.x - 9.98;
      bedLight.position.z += bedCenter.z - 1.15;
      bedLight.position.y += 4.38 - bedBounds.max.y;
      bedLight.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
          const standard = material as THREE.MeshStandardMaterial;
          if (!('emissive' in standard)) continue;
          const name = `${standard.name || ''} ${mesh.name || ''}`.toLowerCase();
          const bulb = name.includes('lambert3') || name.includes('bulbs_low');
          standard.emissive = new THREE.Color(bulb ? '#ffc27a' : '#000000');
          standard.emissiveIntensity = bulb ? 1.35 : 0;
          if (bulb) bedroomGlow.push(standard);
        }
      });
      bedroomLamp = new THREE.RectAreaLight('#ffd2a4', 6, 8, 2);
      bedroomLamp.position.set(0, 2.7, 0);
      bedroomGroup.add(bedroomLamp);
      const bedroomSwitch = makeSwitch('Выключатель спальни');
      bedroomRocker = bedroomSwitch.rocker;
      bedroomSwitch.group.position.set(5.26, 1.22, -2.04);
      bedroomGroup.add(bedroomSwitch.group);
      addDoor(bedroom.woodTex);

      const kitchenWorld = await loadKitchen(manager, anisotropy);
      scene.add(kitchenWorld.group);
      kitchen = kitchenWorld;
      for (const object of upstairs) upper.add(object);
      roomLight?.lookAt(0.2, UPPER + 0.4, 1.2);
      screenFrame.center.y += UPPER;
      const screenObject = cssScreen as CSS3DObject | null;
      const screenLight = tvLight as THREE.RectAreaLight | null;
      if (screenObject) screenObject.position.y += UPPER;
      if (screenLight) {
        screenLight.position.y += UPPER;
        screenLight.lookAt(screenFrame.center);
      }

      player = character.player;
      motion = character.update;
      handOf = character.hand;
      equipOutfit = async (id) => {
        const worn = await character.equip(id);
        if (worn) currentOutfit = worn;
        parkBook();
        return worn;
      };
      currentOutfit = character.outfit();
      markWardrobe();
      player.position.set(pos.x, foot, pos.z);
      player.rotation.y = bodyYaw;
      scene.add(player);
      hall = hallWorld;
      scene.add(hall.group);
      for (const object of hall.colliders) addGroundBounds(object);
      parkBook();
      window.__roomReady = true;
      hooks.onReady();
    } catch (error) {
      hooks.onError(error instanceof Error ? error.message : 'Не удалось открыть модели');
    }
  })();

  return {
    setActive(on) {
      active = on;
      if (!on) {
        velocity.set(0, 0, 0);
        keys.clear();
      }
    },
    addLook(x, y) {
      lookX += x;
      lookY += y;
    },
    dispose() {
      alive = false;
      renderer.setAnimationLoop(null);
      observer.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keydown', onKeyDownCapture, true);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      delete window.__controlsTest;
      libraryUi.dispose();
      overlay?.remove();
      css.domElement.remove();
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry?.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) material.dispose();
      });
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
