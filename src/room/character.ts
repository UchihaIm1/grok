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

function dressSuit(root: THREE.Object3D, outfit: OutfitId) {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const source of materials) {
      const material = source as THREE.MeshStandardMaterial;
      if (!material?.isMeshStandardMaterial) continue;
      if (outfit === 'classic') {
        material.envMapIntensity = 0.85;
        if (material.emissiveMap) material.emissiveIntensity = Math.max(material.emissiveIntensity, 3.2);
        continue;
      }
      const glow = material.emissive.r + material.emissive.g + material.emissive.b;
      const tone = material.color.r * 0.25 + material.color.g * 0.55 + material.color.b * 0.2;
      const saturation = Math.max(material.color.r, material.color.g, material.color.b) - Math.min(material.color.r, material.color.g, material.color.b);
      if (material.opacity < 0.92 && glow < 0.4) {
        material.opacity = 1;
        material.transparent = false;
        material.depthWrite = true;
      }
      if (glow > 0.8 && material.emissiveIntensity > 0.05) {
        material.emissiveIntensity = Math.max(material.emissiveIntensity, 4);
        material.toneMapped = false;
      } else if (material.metalness > 0.5 && saturation < 0.08) {
        material.color.setRGB(0.15, 0.155, 0.17);
        material.metalness = 0.84;
        material.roughness = 0.36;
        material.envMapIntensity = 1.05;
      } else {
        material.roughness = Math.max(material.roughness, 0.24);
        material.envMapIntensity = 1.25;
        if (tone > 0.12 && glow < 0.4 && saturation > 0.15) {
          material.emissive.copy(material.color).multiplyScalar(0.4);
          material.emissiveIntensity = 0.85;
        }
      }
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
  if (!maps) dressSuit(gltf.scene, outfit);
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
    return outfit;
  }

  return {
    player,
    equip,
    outfit: () => outfit,
    update: (state: Motion) => {
      const rig = rigs.get(outfit);
      if (rig) step(rig, state);
    },
  };
}
