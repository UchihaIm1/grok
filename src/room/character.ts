import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetUrl } from '../assetUrl';

export type Motion = {
  dt: number;
  speed: number;
  run: boolean;
  sit: number;
  preview: number | null;
};

export type OutfitId = 'tony' | 'classic' | 'mark85';

const WALK_RATE = 1.45;
const RUN_RATE = 3.05;

const SUIT_URL: Record<Exclude<OutfitId, 'tony'>, string> = {
  classic: assetUrl('models/iron-man-classic-rigged.glb'),
  mark85: assetUrl('models/iron-man-mark85-rigged.glb'),
};

type Rig = {
  scene: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Record<'idle' | 'walk' | 'run' | 'sit', THREE.AnimationAction>;
  current: THREE.AnimationAction;
  pose: Pose;
};

type Pose = {
  bones: Record<string, THREE.Bone>;
  idle: Record<string, THREE.Quaternion>;
  shown: Record<string, THREE.Quaternion>;
  idleShare: number;
  walkShare: number;
  runShare: number;
  sitShare: number;
  walkRate: number;
  runRate: number;
};

async function loadMap(loader: THREE.TextureLoader, url: string, anisotropy: number, color: boolean) {
  const texture = await loader.loadAsync(url);
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = anisotropy;
  texture.flipY = false;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function materialFor(name: string, maps: Record<string, THREE.Texture>) {
  const id = name.toLowerCase();
  if (id.includes('model') || id.includes('head')) {
    return new THREE.MeshStandardMaterial({
      map: maps.head,
      roughness: 0.68,
      metalness: 0,
      envMapIntensity: 0.28,
    });
  }
  if (id.includes('shirt')) {
    return new THREE.MeshStandardMaterial({
      map: maps.shirt,
      normalMap: maps.shirtNormal,
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughness: 0.8,
      metalness: 0,
      envMapIntensity: 0.1,
    });
  }
  if (id.includes('shoe')) {
    return new THREE.MeshStandardMaterial({
      map: maps.legs,
      roughness: 0.62,
      metalness: 0.02,
      envMapIntensity: 0.16,
    });
  }
  if (id.includes('trouser')) {
    return new THREE.MeshStandardMaterial({
      map: maps.legs,
      roughness: 0.86,
      metalness: 0,
      envMapIntensity: 0.1,
    });
  }
  if (id.includes('hand')) {
    return new THREE.MeshStandardMaterial({
      map: maps.suit,
      roughness: 0.72,
      metalness: 0,
      envMapIntensity: 0.18,
    });
  }
  return new THREE.MeshStandardMaterial({
    map: maps.suit,
    normalMap: maps.suitNormal,
    normalScale: new THREE.Vector2(0.2, 0.2),
    roughness: 0.9,
    metalness: 0,
    envMapIntensity: 0.08,
  });
}

const RED_COLOR = new THREE.Color(0x4a1416);
const GOLD_COLOR = new THREE.Color(0x8a6e44);
const STEEL_COLOR = new THREE.Color(0x5e656c);
const PLATE = [RED_COLOR, GOLD_COLOR, STEEL_COLOR, RED_COLOR];
const RED_ARMOR = new THREE.MeshPhysicalMaterial({
  color: RED_COLOR,
  metalness: 0.92,
  roughness: 0.34,
  clearcoat: 0.12,
  clearcoatRoughness: 0.3,
  envMapIntensity: 1.02,
});
const GOLD_ARMOR = new THREE.MeshPhysicalMaterial({
  color: GOLD_COLOR,
  metalness: 0.9,
  roughness: 0.32,
  clearcoat: 0.14,
  clearcoatRoughness: 0.28,
  envMapIntensity: 1.04,
});
const JOINT_ARMOR = new THREE.MeshPhysicalMaterial({
  color: STEEL_COLOR,
  metalness: 0.92,
  roughness: 0.3,
  clearcoat: 0.16,
  clearcoatRoughness: 0.26,
  envMapIntensity: 1.05,
});
const BODY_ARMOR = new THREE.MeshPhysicalMaterial({
  color: 0xffffff,
  vertexColors: true,
  metalness: 0.92,
  roughness: 0.34,
  clearcoat: 0.12,
  clearcoatRoughness: 0.3,
  envMapIntensity: 1.02,
});
const REACTOR = new THREE.MeshStandardMaterial({
  color: 0xdff6ff,
  emissive: 0x9ee8ff,
  emissiveIntensity: 2.8,
  metalness: 0.08,
  roughness: 0.24,
  envMapIntensity: 0.3,
});
const SOLID = [RED_ARMOR, GOLD_ARMOR, JOINT_ARMOR, REACTOR];

function armorClass(x: number, y: number, z: number) {
  const ax = Math.abs(x);
  const eye = Math.min((x + 0.045) ** 2, (x - 0.045) ** 2) + (y - 1.66) ** 2;
  if (z > 0.09 && eye < 0.0012 && y > 1.6 && y < 1.72) return 3;
  if (z > 0.155 && y > 1.3 && y < 1.4 && ax < 0.045) return 3;
  if (y > 1.73) return 0;
  if (y > 1.57 && y < 1.73 && ax < 0.095 && z > 0.035) return 1;
  if (y > 1.52 && ax < 0.13) return 0;
  if (y > 1.15 && ax > 0.76) return 0;
  if (y > 1.18 && ax > 0.6) return 0;
  if (y > 1.44 && y < 1.56 && ax > 0.46 && ax < 0.6 && z < 0) return 2;
  if (y > 1.28 && y < 1.58 && ax > 0.16 && ax < 0.62) return 1;
  if (y > 0.98 && y < 1.2 && ax > 0.145 && ax < 0.25 && z < 0.05) return 2;
  if (y > 0.9 && y < 1.04 && ax > 0.155 && ax < 0.23 && z < 0.08) return 2;
  if (y > 0.42 && y < 0.55 && ax > 0.09 && ax < 0.18 && z > 0.02) return 2;
  if (y > 0.5 && y < 0.98 && ax > 0.045 && ax < 0.23) return 1;
  return 0;
}

function tintArmor(mesh: THREE.SkinnedMesh) {
  const source = mesh.geometry;
  const position = source.getAttribute('position');
  if (!position) return;
  const geometry = source.clone();
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 1) {
    const kind = armorClass(position.getX(i), position.getY(i), position.getZ(i));
    PLATE[kind === 3 ? 0 : kind].toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  mesh.geometry = geometry;
  mesh.material = BODY_ARMOR;
  source.dispose();
}

const LAMP = new THREE.MeshBasicMaterial({ color: 0xe9f8ff, toneMapped: false });

function addLamp(root: THREE.Object3D, boneName: string, point: THREE.Vector3, radius: number) {
  const bone = root.getObjectByName(boneName) ?? root.getObjectByName(boneName.replace('mixamorig', 'mixamorig:'));
  if (!bone) return;
  bone.updateWorldMatrix(true, false);
  const parentQ = new THREE.Quaternion();
  bone.getWorldQuaternion(parentQ);
  const lamp = new THREE.Mesh(new THREE.CircleGeometry(radius, 32), LAMP);
  lamp.name = 'suit-lamp';
  lamp.frustumCulled = false;
  lamp.renderOrder = 3;
  lamp.position.copy(bone.worldToLocal(point.clone()));
  lamp.quaternion.copy(parentQ.invert());
  bone.add(lamp);
}

function paintMark85(root: THREE.Object3D) {
  const bodies: THREE.SkinnedMesh[] = [];
  const gems: THREE.Mesh[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    if (mesh.name.includes('Retopo')) gems.push(mesh);
    else if (mesh.isSkinnedMesh && mesh.geometry.getAttribute('position').count > 800) bodies.push(mesh);
  });
  for (const mesh of bodies) tintArmor(mesh);
  addLamp(root, 'mixamorigSpine2', new THREE.Vector3(0.004, 1.369, 0.186), 0.03);
  addLamp(root, 'mixamorigHead', new THREE.Vector3(-0.027, 1.658, 0.132), 0.012);
  addLamp(root, 'mixamorigHead', new THREE.Vector3(0.03, 1.655, 0.134), 0.012);
  const center = new THREE.Vector3();
  for (const mesh of gems) {
    mesh.updateWorldMatrix(true, false);
    new THREE.Box3().setFromObject(mesh).getCenter(center);
    mesh.material = SOLID[armorClass(center.x, center.y, center.z)];
  }
}

function polishClassic(root: THREE.Object3D) {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const source of materials) {
      const material = source as THREE.MeshStandardMaterial;
      if (!material?.isMeshStandardMaterial) continue;
      material.roughness = Math.min(material.roughness, 0.42);
      material.metalness = Math.max(material.metalness, 0.42);
      material.envMapIntensity = 1.05;
      if (material.emissiveMap) {
        material.emissive.setRGB(1, 1, 1);
        material.emissiveIntensity = Math.max(material.emissiveIntensity, 3.6);
      }
      if (material.normalMap) material.normalScale.set(0.4, 0.4);
      for (const map of [material.map, material.normalMap, material.roughnessMap, material.metalnessMap, material.emissiveMap]) {
        if (!map) continue;
        map.wrapS = THREE.ClampToEdgeWrapping;
        map.wrapT = THREE.ClampToEdgeWrapping;
        map.anisotropy = 8;
        map.needsUpdate = true;
      }
      if (material.map) material.map.colorSpace = THREE.SRGBColorSpace;
    }
  });
}

function makeRig(gltf: { scene: THREE.Group; animations: THREE.AnimationClip[] }, outfit: OutfitId, maps?: Record<string, THREE.Texture>): Rig {
  const clips = new Map(gltf.animations.map((clip) => [clip.name, clip]));
  const mixer = new THREE.AnimationMixer(gltf.scene);
  const take = (name: 'idle' | 'walk' | 'run' | 'sit') => {
    const clip = clips.get(name);
    if (!clip) throw new Error(`В модели нет анимации ${name}`);
    const action = mixer.clipAction(clip);
    action.loop = THREE.LoopRepeat;
    action.clampWhenFinished = false;
    action.play();
    action.setEffectiveWeight(name === 'idle' ? 1 : 0);
    return action;
  };
  const actions = { idle: take('idle'), walk: take('walk'), run: take('run'), sit: take('sit') };
  gltf.scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (maps) mesh.material = materialFor(mesh.name, maps);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
  });
  if (!maps && outfit === 'classic') {
    gltf.scene.rotation.y = Math.PI;
    polishClassic(gltf.scene);
  }
  if (!maps && outfit === 'mark85') paintMark85(gltf.scene);
  gltf.scene.visible = outfit === 'tony';
  mixer.update(1 / 60);
  return { scene: gltf.scene, mixer, actions, current: actions.idle, pose: capturePose(gltf.scene) };
}

const POSE_BONES = [
  'Hips',
  'LeftUpLeg',
  'RightUpLeg',
  'LeftLeg',
  'RightLeg',
  'LeftFoot',
  'RightFoot',
  'LeftShoulder',
  'RightShoulder',
  'LeftArm',
  'RightArm',
  'LeftForeArm',
  'RightForeArm',
];

const ADDUCT = {
  LeftUpLeg: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, THREE.MathUtils.degToRad(-6.2))),
  RightUpLeg: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, THREE.MathUtils.degToRad(6.2))),
};

function findBone(root: THREE.Object3D, suffix: string) {
  return (root.getObjectByName(`mixamorig${suffix}`) ?? root.getObjectByName(`mixamorig:${suffix}`)) as THREE.Bone | undefined;
}

function capturePose(root: THREE.Object3D): Pose {
  const bones: Record<string, THREE.Bone> = {};
  const idle: Record<string, THREE.Quaternion> = {};
  for (const name of POSE_BONES) {
    const bone = findBone(root, name);
    if (!bone) continue;
    bones[name] = bone;
    idle[name] = bone.quaternion.clone();
  }
  return { bones, idle, shown: {}, idleShare: 1, walkShare: 0, runShare: 0, sitShare: 0, walkRate: 1, runRate: 1 };
}

function damp(current: number, target: number, dt: number, rate: number) {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

function easeBone(pose: Pose, name: string, target: THREE.Quaternion, dt: number, rate: number) {
  const bone = pose.bones[name];
  if (!bone) return;
  const alpha = 1 - Math.exp(-rate * Math.max(dt, 1 / 90));
  const shown = pose.shown[name];
  if (!shown) pose.shown[name] = target.clone();
  else shown.slerp(target, alpha);
  bone.quaternion.copy(pose.shown[name]);
}

function blendEuler(idle: THREE.Quaternion, clip: THREE.Quaternion, keepX: number, keepY: number, keepZ: number) {
  const idleE = new THREE.Euler().setFromQuaternion(idle, 'XYZ');
  const clipE = new THREE.Euler().setFromQuaternion(clip, 'XYZ');
  clipE.x = idleE.x + (clipE.x - idleE.x) * keepX;
  clipE.y = idleE.y + (clipE.y - idleE.y) * keepY;
  clipE.z = idleE.z + (clipE.z - idleE.z) * keepZ;
  return new THREE.Quaternion().setFromEuler(clipE);
}

function settlePose(rig: Rig, dt: number, adduct: number, swing: number) {
  const { pose } = rig;
  const feet = ['LeftFoot', 'RightFoot'];
  const saved = new Map<string, THREE.Quaternion>();
  for (const name of feet) {
    const bone = pose.bones[name];
    if (!bone) continue;
    bone.updateWorldMatrix(true, false);
    const world = new THREE.Quaternion();
    bone.getWorldQuaternion(world);
    saved.set(name, world);
  }
  for (const name of ['LeftUpLeg', 'RightUpLeg'] as const) {
    const bone = pose.bones[name];
    if (!bone) continue;
    const partial = new THREE.Quaternion().slerpQuaternions(new THREE.Quaternion(), ADDUCT[name], THREE.MathUtils.clamp(adduct, 0, 1));
    easeBone(pose, name, bone.quaternion.clone().multiply(partial), dt, 20);
  }
  pose.bones.Hips?.updateMatrixWorld(true);
  for (const [name, world] of saved) {
    const bone = pose.bones[name];
    const parent = bone?.parent;
    if (!bone || !parent) continue;
    parent.updateWorldMatrix(true, false);
    const parentWorld = new THREE.Quaternion();
    parent.getWorldQuaternion(parentWorld);
    bone.quaternion.copy(parentWorld.invert()).multiply(world);
  }
  for (const name of ['LeftShoulder', 'RightShoulder']) {
    const bone = pose.bones[name];
    const idle = pose.idle[name];
    if (!bone || !idle) continue;
    const keep = 1 - swing * 0.58;
    easeBone(pose, name, idle.clone().slerp(bone.quaternion, keep), dt, 14);
  }
  for (const name of ['LeftArm', 'RightArm']) {
    const bone = pose.bones[name];
    const idle = pose.idle[name];
    if (!bone || !idle) continue;
    easeBone(pose, name, blendEuler(idle, bone.quaternion, 1 - swing * 0.16, 1 - swing * 0.64, 1 - swing * 0.16), dt, 14);
  }
  for (const name of ['LeftForeArm', 'RightForeArm']) {
    const bone = pose.bones[name];
    const idle = pose.idle[name];
    if (!bone || !idle) continue;
    easeBone(pose, name, blendEuler(idle, bone.quaternion, 1 - swing * 0.1, 1 - swing * 0.3, 1 - swing * 0.1), dt, 14);
  }
}

function step(rig: Rig, state: Motion) {
  const { actions, pose } = rig;
  const dt = Math.min(Math.max(state.dt, 0), 0.05);
  if (state.preview !== null) {
    for (const action of Object.values(actions)) {
      action.enabled = true;
      action.paused = action !== actions.walk;
      action.setEffectiveWeight(action === actions.walk ? 1 : 0);
    }
    const duration = Math.max(0.001, actions.walk.getClip().duration);
    const turns = state.preview / (Math.PI * 2);
    actions.walk.time = ((turns % 1) + 1) % 1 * duration;
    rig.current = actions.walk;
    rig.mixer.update(0);
    settlePose(rig, dt || 1 / 60, 0.22, 1);
    return;
  }
  const sitting = state.sit > 0.4 ? 1 : 0;
  const gait = sitting > 0 ? 0 : THREE.MathUtils.clamp(state.speed / 0.62, 0, 1);
  const runBlend = state.run ? THREE.MathUtils.clamp((state.speed - 0.85) / 1.15, 0, 1) : 0;
  pose.sitShare = damp(pose.sitShare, sitting, dt, 5);
  pose.runShare = damp(pose.runShare, (1 - sitting) * gait * runBlend, dt, 4.4);
  pose.walkShare = damp(pose.walkShare, (1 - sitting) * gait * (1 - runBlend), dt, 4.4);
  pose.idleShare = damp(pose.idleShare, (1 - sitting) * (1 - gait), dt, 4.4);
  const sum = pose.idleShare + pose.walkShare + pose.runShare + pose.sitShare || 1;
  actions.idle.setEffectiveWeight(pose.idleShare / sum);
  actions.walk.setEffectiveWeight(pose.walkShare / sum);
  actions.run.setEffectiveWeight(pose.runShare / sum);
  actions.sit.setEffectiveWeight(pose.sitShare / sum);
  for (const action of Object.values(actions)) {
    action.enabled = true;
    action.paused = false;
    action.play();
  }
  const walkTarget = state.speed < 0.04 ? pose.walkRate : THREE.MathUtils.clamp(state.speed / WALK_RATE, 0.42, 1.45);
  const runTarget = state.speed < 0.04 ? pose.runRate : THREE.MathUtils.clamp(state.speed / RUN_RATE, 0.5, 1.35);
  pose.walkRate = damp(pose.walkRate, walkTarget, dt, 6);
  pose.runRate = damp(pose.runRate, runTarget, dt, 6);
  actions.walk.timeScale = pose.walkRate;
  actions.run.timeScale = pose.runRate;
  actions.idle.timeScale = 1;
  actions.sit.timeScale = 1;
  rig.current = pose.sitShare > pose.walkShare && pose.sitShare > pose.idleShare ? actions.sit : pose.runShare > pose.walkShare ? actions.run : pose.walkShare > pose.idleShare ? actions.walk : actions.idle;
  rig.mixer.update(dt);
  const adduct = pose.sitShare > 0.65 ? 0 : pose.idleShare + (pose.walkShare + pose.runShare) * 0.22;
  const swing = Math.min(1, pose.walkShare + pose.runShare);
  settlePose(rig, dt, adduct, swing);
}

export async function loadCharacter(manager: THREE.LoadingManager, anisotropy: number) {
  const textures = new THREE.TextureLoader(manager);
  const [gltf, head, suit, suitNormal, shirt, shirtNormal, legs] = await Promise.all([
    new GLTFLoader(manager).loadAsync(assetUrl('models/tony/tony-rigged.glb')),
    loadMap(textures, assetUrl('models/tony/head.jpg'), anisotropy, true),
    loadMap(textures, assetUrl('models/tony/suit.jpg'), anisotropy, true),
    loadMap(textures, assetUrl('models/tony/suit-normal.jpg'), anisotropy, false),
    loadMap(textures, assetUrl('models/tony/shirt.jpg'), anisotropy, true),
    loadMap(textures, assetUrl('models/tony/shirt-normal.jpg'), anisotropy, false),
    loadMap(textures, assetUrl('models/tony/legs.jpg'), anisotropy, true),
  ]);
  const maps = { head, suit, suitNormal, shirt, shirtNormal, legs };
  const rigs = new Map<OutfitId, Rig>();
  rigs.set('tony', makeRig(gltf, 'tony', maps));
  const player = new THREE.Group();
  player.add(gltf.scene);
  player.visible = false;
  let outfit: OutfitId = 'tony';
  let ticket = 0;

  async function equip(next: OutfitId) {
    const mine = ++ticket;
    if (!rigs.has(next)) {
      const loaded = await new GLTFLoader().loadAsync(SUIT_URL[next as Exclude<OutfitId, 'tony'>]);
      if (mine !== ticket) return outfit;
      const rig = makeRig(loaded, next);
      rig.scene.visible = false;
      player.add(rig.scene);
      rigs.set(next, rig);
    }
    if (mine !== ticket) return outfit;
    for (const [id, rig] of rigs) rig.scene.visible = id === next;
    outfit = next;
    const rig = rigs.get(outfit);
    if (rig) rig.mixer.update(1 / 60);
    return outfit;
  }

  return {
    player,
    equip,
    outfit: () => outfit,
    hand: () => {
      const scene = rigs.get(outfit)?.scene;
      if (!scene) return null;
      return scene.getObjectByName('mixamorigRightHand') ?? scene.getObjectByName('mixamorig:RightHand') ?? null;
    },
    update: (state: Motion) => {
      const rig = rigs.get(outfit);
      if (rig) step(rig, state);
    },
  };
}
