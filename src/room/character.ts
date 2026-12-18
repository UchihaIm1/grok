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

const RED_ARMOR = new THREE.MeshPhysicalMaterial({
  color: 0xa11a22,
  metalness: 0.86,
  roughness: 0.28,
  clearcoat: 0.28,
  clearcoatRoughness: 0.24,
  envMapIntensity: 1.15,
});
const GOLD_ARMOR = new THREE.MeshPhysicalMaterial({
  color: 0xe2b34a,
  metalness: 0.88,
  roughness: 0.24,
  clearcoat: 0.42,
  clearcoatRoughness: 0.18,
  envMapIntensity: 1.2,
});
const JOINT_ARMOR = new THREE.MeshPhysicalMaterial({
  color: 0xd4d8de,
  metalness: 0.9,
  roughness: 0.22,
  clearcoat: 0.5,
  clearcoatRoughness: 0.16,
  envMapIntensity: 1.15,
});
const REACTOR = new THREE.MeshStandardMaterial({
  color: 0xf4feff,
  emissive: 0xcff8ff,
  emissiveIntensity: 2.4,
  metalness: 0.15,
  roughness: 0.22,
  toneMapped: false,
  envMapIntensity: 0.4,
});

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

function copySkin(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, order: number[]) {
  const values = new Float32Array(order.length * attribute.itemSize);
  for (let i = 0; i < order.length; i += 1) {
    for (let channel = 0; channel < attribute.itemSize; channel += 1) {
      values[i * attribute.itemSize + channel] = attribute.getComponent(order[i], channel);
    }
  }
  return new THREE.BufferAttribute(values, attribute.itemSize);
}

function splitArmor(mesh: THREE.SkinnedMesh) {
  const source = mesh.geometry;
  const position = source.getAttribute('position');
  const normal = source.getAttribute('normal');
  const skinIndex = source.getAttribute('skinIndex');
  const skinWeight = source.getAttribute('skinWeight');
  const index = source.getIndex();
  if (!position || !skinIndex || !skinWeight || !index) return;
  const classes = new Uint8Array(position.count);
  for (let i = 0; i < position.count; i += 1) classes[i] = armorClass(position.getX(i), position.getY(i), position.getZ(i));
  const buckets: number[][] = [[], [], [], []];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    const b = index.getX(i + 1);
    const c = index.getX(i + 2);
    const votes = [0, 0, 0, 0];
    votes[classes[a]] += 1;
    votes[classes[b]] += 1;
    votes[classes[c]] += 1;
    const best = votes[3] >= 2 ? 3 : votes[1] >= 2 ? 1 : votes[2] >= 2 ? 2 : 0;
    buckets[best].push(a, b, c);
  }
  const paints = [RED_ARMOR, GOLD_ARMOR, JOINT_ARMOR, REACTOR];
  for (let kind = 0; kind < 4; kind += 1) {
    const ids = buckets[kind];
    if (!ids.length) continue;
    const remap = new Map<number, number>();
    const order: number[] = [];
    const next: number[] = [];
    for (const id of ids) {
      let mapped = remap.get(id);
      if (mapped === undefined) {
        mapped = order.length;
        remap.set(id, mapped);
        order.push(id);
      }
      next.push(mapped);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', copySkin(position, order));
    if (normal) geometry.setAttribute('normal', copySkin(normal, order));
    geometry.setAttribute('skinIndex', copySkin(skinIndex, order));
    geometry.setAttribute('skinWeight', copySkin(skinWeight, order));
    geometry.setIndex(next);
    const part = new THREE.SkinnedMesh(geometry, paints[kind]);
    part.name = mesh.name;
    part.position.copy(mesh.position);
    part.quaternion.copy(mesh.quaternion);
    part.scale.copy(mesh.scale);
    part.bind(mesh.skeleton, mesh.bindMatrix);
    part.castShadow = true;
    part.receiveShadow = true;
    part.frustumCulled = false;
    mesh.parent?.add(part);
  }
  mesh.removeFromParent();
  source.dispose();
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
  for (const mesh of bodies) splitArmor(mesh);
  for (const mesh of gems) {
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const source of materials) {
      const material = source as THREE.MeshStandardMaterial;
      if (!material?.isMeshStandardMaterial) continue;
      material.opacity = 1;
      material.transparent = false;
      material.depthWrite = true;
      material.emissive.copy(material.color).multiplyScalar(0.35);
      material.emissiveIntensity = 0.7;
      material.metalness = Math.max(material.metalness, 0.4);
      material.roughness = Math.min(Math.max(material.roughness, 0.2), 0.45);
    }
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
  return { scene: gltf.scene, mixer, actions, current: actions.idle };
}

function play(rig: Rig, next: THREE.AnimationAction) {
  if (rig.current === next) return;
  next.enabled = true;
  next.paused = false;
  next.reset();
  next.setEffectiveWeight(1);
  next.fadeIn(0.22);
  next.play();
  rig.current.fadeOut(0.22);
  rig.current = next;
}

function step(rig: Rig, state: Motion) {
  const { actions } = rig;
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
    return;
  }
  for (const action of Object.values(actions)) action.paused = false;
  if (state.sit > 0.45) play(rig, actions.sit);
  else if (state.speed > 0.22 && state.run) play(rig, actions.run);
  else if (state.speed > 0.12) play(rig, actions.walk);
  else play(rig, actions.idle);
  actions.walk.timeScale = THREE.MathUtils.clamp(state.speed / WALK_RATE, 0.72, 1.55);
  actions.run.timeScale = THREE.MathUtils.clamp(Math.max(state.speed, RUN_RATE * 0.72) / RUN_RATE, 0.72, 1.4);
  actions.idle.timeScale = 1;
  actions.sit.timeScale = 1;
  rig.mixer.update(state.dt);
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
