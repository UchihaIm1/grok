import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';
import { assetUrl } from '../assetUrl';
import { KITCHEN_SHIFT, VOID, clampKitchen } from './floors';

const TEX = assetUrl('kitchen/tex');

type Finish = {
  color?: string;
  roughness?: number;
  metalness?: number;
  map?: string;
  normal?: string;
  rough?: string;
  metalMap?: string;
  ao?: string;
  bump?: string;
  alpha?: string;
  repeat?: [number, number];
  double?: boolean;
  transparent?: boolean;
  opacity?: number;
  emissive?: string;
  emissiveIntensity?: number;
  normalScale?: number;
};

const FINISH: Record<string, Finish> = {
  Shell: { color: '#e4ddd2', roughness: 0.88, double: true },
  'Floor_Tiles.001': { map: 'floor_albedo', normal: 'floor_normal', rough: 'floor_rough', ao: 'floor_ao', repeat: [12, 12], double: true },
  WalkFloor: { map: 'floor_albedo', normal: 'floor_normal', rough: 'floor_rough', ao: 'floor_ao', double: true },
  ArchWall: { map: 'teos_albedo', normal: 'teos_normal', rough: 'teos_rough', ao: 'teos_ao', roughness: 0.92, normalScale: 0.8, repeat: [1, 1], double: true },
  Ceiling: { map: 'ceiling_albedo', roughness: 0.95, double: true },
  Counter: { map: 'erica_albedo', normal: 'erica_normal', rough: 'erica_rough', ao: 'erica_ao', repeat: [4.6, 4.6] },
  Marble: { map: 'marble_albedo', normal: 'marble_normal', rough: 'marble_rough', ao: 'marble_ao', repeat: [3, 3] },
  Wood: { map: 'oak_albedo', normal: 'oak_normal', rough: 'oak_rough', ao: 'oak_ao', repeat: [2.6, 2.6] },
  Wood_2: { map: 'legnano_albedo', normal: 'legnano_normal', rough: 'legnano_rough', ao: 'legnano_ao' },
  Cabinet_Wood: { map: 'lareks_albedo', normal: 'lareks_normal', rough: 'lareks_rough', ao: 'lareks_ao' },
  Cabinet: { color: '#2c241e', roughness: 0.55 },
  Aluminium: { map: 'alum_albedo', normal: 'alum_normal', rough: 'alum_rough', metalMap: 'alum_metal', metalness: 1, repeat: [2.6, 2.6] },
  Alumetallic: { map: 'alum_albedo', normal: 'alum_normal', rough: 'alum_rough', metalness: 1, roughness: 0.32, repeat: [2, 2] },
  Gold: { map: 'gold_albedo', normal: 'gold_normal', rough: 'gold_rough', metalMap: 'gold_metal', metalness: 1, repeat: [4.6, 4.6] },
  Titanium: { map: 'ti_albedo', normal: 'ti_normal', rough: 'ti_rough', metalMap: 'ti_metal', metalness: 1, repeat: [2, 2] },
  Chrome: { color: '#eceff2', metalness: 1, roughness: 0.14 },
  Black_Paint: { color: '#141414', roughness: 0.34, metalness: 0.04 },
  Mate_Black_Paint: { color: '#1b1b1b', roughness: 0.66 },
  White_Paint: { color: '#f4f1ea', roughness: 0.42 },
  White_Plastic: { color: '#f6f5f2', roughness: 0.46 },
  Plastic: { color: '#d7d6d2', roughness: 0.42 },
  yellow_Plastic: { color: '#d9a31a', roughness: 0.46 },
  Leather: { color: '#3e2c24', roughness: 0.74 },
  Rubber: { color: '#121212', roughness: 0.92 },
  Ceramic: { map: 'ceramic_albedo', normal: 'ceramic_normal', rough: 'ceramic_rough' },
  Ornamented_Ceramic: { map: 'ceramic_albedo', normal: 'ceramic_normal', rough: 'ceramic_rough', roughness: 0.28 },
  Ornamented_Ceramic_2: { map: 'teos_albedo', normal: 'teos_normal', rough: 'teos_rough', ao: 'teos_ao', repeat: [2, 2] },
  Glass: { color: '#d5ebe6', roughness: 0.05, transparent: true, opacity: 0.22, metalness: 0.04 },
  'Glass_(Alpha)': { color: '#e7f3f0', roughness: 0.04, transparent: true, opacity: 0.26 },
  'Glass_(Alpha).001': { color: '#f2f7f6', roughness: 0.03, transparent: true, opacity: 0.66 },
  Glass_2: { color: '#b7ddd2', roughness: 0.08, transparent: true, opacity: 0.42 },
  Emission: { color: '#fff6e4', emissive: '#ffe7b8', emissiveIntensity: 2.4, roughness: 0.5 },
  'Emission.001': { color: '#fff6e4', emissive: '#ffe7b8', emissiveIntensity: 3, roughness: 0.4 },
  Plant: { map: 'palm_albedo', bump: 'palm_bump', roughness: 0.62, double: true },
  'Plant_Wood.001': { map: 'trunk_albedo', bump: 'trunk_bump', roughness: 0.8 },
  Pots: { map: 'potwood_albedo', bump: 'potwood_bump', roughness: 0.62, repeat: [3, 3] },
  Pebbles: { map: 'stone_albedo', normal: 'stone_normal', rough: 'stone_rough', roughness: 0.9 },
  Fuji: { map: 'apple_albedo', normal: 'apple_normal', roughness: 0.42 },
  food_pomegranate_01: { map: 'pom_albedo', normal: 'pom_normal', rough: 'pom_rough' },
  'orange_texture.001': { map: 'orange_albedo', normal: 'orange_normal', rough: 'orange_rough' },
  'orange_texture.002': { map: 'orange_albedo', normal: 'orange_normal', rough: 'orange_rough', double: true },
  cactus_gasteria_cactus_gasteria: { map: 'cactus_albedo', normal: 'cactus_normal', rough: 'cactus_rough' },
  cactus_gasteria_stones: { map: 'stone_albedo', normal: 'stone_normal', rough: 'stone_rough' },
  potted_plant_01_leaves: { map: 'leaf_albedo', normal: 'leaf_normal', rough: 'leaf_rough', alpha: 'leaf_alpha', double: true },
  potted_plant_01_pot: { map: 'stalk', roughness: 0.55, color: '#7ea04a' },
  WaterMaterial: { color: '#7eb8c9', roughness: 0.06, transparent: true, opacity: 0.55 },
  Salt: { color: '#f3efe6', roughness: 0.82 },
  Napkins: { color: '#f6f1e6', roughness: 0.9 },
  Old_Metal: { color: '#8d9094', metalness: 0.85, roughness: 0.42 },
  Metal_Braiding: { color: '#b7bcc1', metalness: 0.92, roughness: 0.32 },
  Hood_Black: { color: '#101010', roughness: 0.5 },
  Branch: { color: '#5c4634', roughness: 0.82 },
  'flower.001': { color: '#86a85f', roughness: 0.7, double: true },
  Procedural_Metal_Net: { color: '#c5c9cc', metalness: 1, roughness: 0.28, transparent: true, opacity: 0.85, double: true },
};

const BY_KEY = new Map<string, Finish>();
for (const [name, finish] of Object.entries(FINISH)) BY_KEY.set(normalize(name), finish);

function normalize(name: string) {
  return name.replace(/\s/g, '_').replace(/[[\].:]/g, '');
}

const BODY = 0.2;
const ray = new THREE.Ray();
const origin = new THREE.Vector3();
const direction = new THREE.Vector3();

export type Kitchen = {
  group: THREE.Group;
  bvh: MeshBVH;
};

export function slideKitchen(bvh: MeshBVH, x: number, z: number, dx: number, dz: number) {
  const pos = { x, z };
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.08));
  for (let i = 0; i < steps; i++) {
    const sx = dx / steps;
    const sz = dz / steps;
    if (!blocked(bvh, pos.x, pos.z, pos.x + sx, pos.z + sz)) {
      pos.x += sx;
      pos.z += sz;
    } else if (!blocked(bvh, pos.x, pos.z, pos.x + sx, pos.z)) pos.x += sx;
    else if (!blocked(bvh, pos.x, pos.z, pos.x, pos.z + sz)) pos.z += sz;
    else break;
  }
  for (const height of [0.4, 1.15]) {
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      direction.set(Math.cos(angle), 0, Math.sin(angle));
      origin.set(pos.x, height, pos.z);
      ray.set(origin, direction);
      const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, BODY);
      if (hit && hit.distance < BODY && hit.face && Math.abs(hit.face.normal.y) < 0.65) {
        const push = BODY - hit.distance;
        pos.x -= direction.x * push;
        pos.z -= direction.z * push;
      }
    }
  }
  return clampKitchen(pos.x, pos.z);
}

function blocked(bvh: MeshBVH, x: number, z: number, nx: number, nz: number) {
  const dx = nx - x;
  const dz = nz - z;
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) return false;
  direction.set(dx / length, 0, dz / length);
  const far = BODY + length;
  for (const height of [0.42, 1.02, 1.42]) {
    origin.set(x, height, z);
    ray.set(origin, direction);
    const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, far);
    if (hit && hit.distance < far - 0.01 && hit.face && Math.abs(hit.face.normal.y) < 0.65) return true;
  }
  return false;
}

export async function loadKitchen(manager: THREE.LoadingManager, anisotropy: number): Promise<Kitchen> {
  const loader = new GLTFLoader(manager);
  const textures = new THREE.TextureLoader(manager);
  const cache = new Map<string, THREE.Texture>();
  const mapOf = (name: string, color: boolean, repeat?: [number, number]) => {
    const key = `${name}|${color ? 'c' : 'd'}|${repeat ? repeat.join(',') : ''}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const texture = textures.load(`${TEX}/${name}.jpg`);
    texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = anisotropy;
    if (repeat) texture.repeat.set(repeat[0], repeat[1]);
    cache.set(key, texture);
    return texture;
  };
  const materialFor = (name: string) => {
    const finish = FINISH[name] ?? BY_KEY.get(normalize(name)) ?? { color: '#b7b1a8', roughness: 0.6 };
    const material = new THREE.MeshStandardMaterial({
      color: finish.map ? '#ffffff' : (finish.color ?? '#ffffff'),
      roughness: finish.rough ? 1 : (finish.roughness ?? 0.55),
      metalness: finish.metalMap ? 1 : (finish.metalness ?? 0),
      transparent: finish.transparent ?? false,
      opacity: finish.opacity ?? 1,
      side: finish.double ? THREE.DoubleSide : THREE.FrontSide,
      emissive: new THREE.Color(finish.emissive ?? '#000000'),
      emissiveIntensity: finish.emissiveIntensity ?? 1,
      bumpScale: 0.22,
      normalScale: new THREE.Vector2(finish.normalScale ?? 1, finish.normalScale ?? 1),
    });
    if (finish.map) material.map = mapOf(finish.map, true, finish.repeat);
    if (finish.normal) material.normalMap = mapOf(finish.normal, false, finish.repeat);
    if (finish.rough) material.roughnessMap = mapOf(finish.rough, false, finish.repeat);
    if (finish.metalMap) material.metalnessMap = mapOf(finish.metalMap, false, finish.repeat);
    if (finish.ao) {
      material.aoMap = mapOf(finish.ao, false, finish.repeat);
      material.aoMapIntensity = 1;
    }
    if (finish.bump) material.bumpMap = mapOf(finish.bump, false, finish.repeat);
    if (finish.alpha) {
      material.alphaMap = mapOf(finish.alpha, false, finish.repeat);
      material.alphaTest = 0.42;
      material.transparent = false;
    }
    if (finish.transparent) material.depthWrite = false;
    material.envMapIntensity = (finish.metalness ?? 0) > 0.4 || finish.metalMap ? 1 : 0.35;
    return material;
  };

  const [sceneGltf, archGltf] = await Promise.all([
    loader.loadAsync(assetUrl('kitchen/scene.glb')),
    loader.loadAsync(assetUrl('kitchen/architecture.glb')),
  ]);

  const visual = new Map<string, THREE.BufferGeometry[]>();
  const solid: THREE.BufferGeometry[] = [];
  const take = (root: THREE.Object3D, fromScene: boolean) => {
    root.updateMatrixWorld(true);
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const [materialName, part = ''] = mesh.name.split('|');
      if (fromScene && part === 'Kitchen' && (materialName === 'Shell' || materialName.startsWith('Floor'))) return;
      if (
        part === 'Sliding_Door_' ||
        part === 'Sliding_Door_001' ||
        part === 'Sliding_Door_Frame002' ||
        part === 'Plane063' ||
        part === 'BILLSBRO_HANDLE_120MM003'
      ) {
        return;
      }
      if (materialName === 'Ceiling') return;
      const geometry = mesh.geometry.clone();
      geometry.applyMatrix4(mesh.matrixWorld);
      if (part.startsWith('Lights_Surface-Mounted_LED') || part === 'Kitchen.009') geometry.translate(0, 0.09, 0);
      if (materialName === 'Procedural_Metal_Net') geometry.translate(0, -0.02, 0);
      if (part === 'Fridge001' && materialName === 'Chrome') geometry.translate(0.07, 0, 0);
      if (part === 'Fridge001' && materialName === 'Gold') geometry.translate(-0.08, 0, -0.055);
      const shaped = materialName === 'ArchWall' || materialName === 'Shell' ? dropWallCaps(geometry) : geometry;
      if (!shaped.getIndex() || shaped.getIndex()!.count === 0) return;
      if (!shaped.getAttribute('uv')) shaped.setAttribute('uv', flatUv(shaped));
      if (!shaped.getAttribute('uv2')) shaped.setAttribute('uv2', shaped.getAttribute('uv').clone());
      if (!shaped.getAttribute('normal')) shaped.computeVertexNormals();
      const bucket = visual.get(materialName) ?? [];
      bucket.push(shaped);
      visual.set(materialName, bucket);
      if (blocks(materialName, part)) solid.push(shaped.clone());
    });
  };
  take(sceneGltf.scene, true);
  take(archGltf.scene, false);

  const group = new THREE.Group();
  group.name = 'kitchen';
  for (const [name, geometries] of visual) {
    const merged = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, materialFor(name));
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const shell = buildShell();
  for (const geometry of shell.walls) {
    solid.push(geometry.clone());
    const mesh = new THREE.Mesh(geometry, materialFor('ArchWall'));
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  for (const geometry of shell.ceilings) {
    const mesh = new THREE.Mesh(geometry, materialFor('Ceiling'));
    mesh.name = 'kitchen-ceiling';
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const linerMaterial = materialFor('Ceiling');
  linerMaterial.side = THREE.FrontSide;
  const liner = new THREE.Mesh(shell.liner, linerMaterial);
  liner.name = 'stair-ceiling';
  liner.receiveShadow = true;
  group.add(liner);

  const hemi = new THREE.HemisphereLight('#f6f1e8', '#e7dccb', 1.05);
  const ambient = new THREE.AmbientLight('#f3eee4', 0.16);
  const sun = new THREE.DirectionalLight('#fff6ea', 0.55);
  sun.position.set(6, 8, 3);
  const fill = new THREE.DirectionalLight('#d5e2ea', 0.2);
  fill.position.set(-4, 5, -2);
  group.add(hemi, ambient, sun, fill);

  group.rotation.y = Math.PI / 2;
  group.position.set(KITCHEN_SHIFT.x, 0, KITCHEN_SHIFT.z);
  group.updateMatrix();
  for (const geometry of solid) geometry.applyMatrix4(group.matrix);

  const collision = mergeGeometries(solid.map(positionOnly), false);
  if (!collision) throw new Error('Кухня без стен');
  collision.computeVertexNormals();
  const bvh = new MeshBVH(collision);
  return { group, bvh };
}

function positionOnly(geometry: THREE.BufferGeometry) {
  const source = geometry.getIndex() ? geometry.toNonIndexed() : geometry;
  const next = new THREE.BufferGeometry();
  next.setAttribute('position', source.getAttribute('position'));
  return next;
}

function flatUv(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute('position');
  const uv = new Float32Array(position.count * 2);
  return new THREE.BufferAttribute(uv, 2);
}

function blocks(material: string, part: string) {
  const name = `${material} ${part}`.toLowerCase();
  return !/plant|leaf|flower|twig|cactus|pebble|apple|fuji|pomegranate|orange|salt|pepper|napkin|bulb|emission|branch|stem|stalk|plate|bowl|whiskey|wine|bezier|fan-blade|knob|cutting|vase/.test(
    name,
  );
}

function dropWallCaps(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  if (!position || !index) return geometry;
  const keep: number[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const normal = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    const ia = index.getX(i);
    const ib = index.getX(i + 1);
    const ic = index.getX(i + 2);
    a.fromBufferAttribute(position, ia);
    b.fromBufferAttribute(position, ib);
    c.fromBufferAttribute(position, ic);
    normal.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a));
    if (normal.length() < 1e-8) continue;
    const minX = Math.min(a.x, b.x, c.x);
    const maxX = Math.max(a.x, b.x, c.x);
    const minZ = Math.min(a.z, b.z, c.z);
    const maxZ = Math.max(a.z, b.z, c.z);
    const maxY = Math.max(a.y, b.y, c.y);
    const skip =
      (minZ < -2.15 && maxZ < -1.85 && maxY > 0.2 && !(minX > 3.05 && maxX < 3.32 && maxZ > -2.15)) ||
      (minZ > 2.2 && maxZ < 2.9 && maxX < 3.95 && minX < 3.9 && maxY > 0.3) ||
      (minX < 3.08 && maxX > 2.3 && minZ < 2.15 && maxZ > 0.3 && maxY > 0.35) ||
      (minX > 3.6 && maxX < 4 && maxZ > 0.3 && minZ < 4.5 && maxY > 0.4 && maxX - minX < 0.35) ||
      (minZ > 0.28 && maxZ < 0.65 && minX > 2.4 && maxX < 4.05 && maxY > 0.3 && !(minX > 3.08 && maxX < 3.3));
    if (!skip) keep.push(ia, ib, ic);
  }
  const next = geometry.clone();
  next.setIndex(keep);
  return next;
}

function quad(corners: [number, number, number][], scale: number) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners.flat(), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const span = [0, 1, 2].map((axis) => {
    let min = Infinity;
    let max = -Infinity;
    for (const corner of corners) {
      min = Math.min(min, corner[axis]);
      max = Math.max(max, corner[axis]);
    }
    return max - min;
  });
  const [u, v] = [0, 1, 2].sort((p, q) => span[q] - span[p]);
  const uv = new Float32Array(8);
  for (let i = 0; i < 4; i++) {
    uv[i * 2] = corners[i][u] / scale;
    uv[i * 2 + 1] = corners[i][v] / scale;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('uv2', new THREE.BufferAttribute(uv.slice(), 2));
  geometry.computeVertexNormals();
  return geometry;
}

function ceilingSlab(x0: number, x1: number, z0: number, z1: number, hole: { x0: number; x1: number; z0: number; z1: number } | null) {
  const shape = new THREE.Shape();
  shape.moveTo(x0, -z0);
  shape.lineTo(x1, -z0);
  shape.lineTo(x1, -z1);
  shape.lineTo(x0, -z1);
  shape.closePath();
  if (hole) {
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
  }
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, 2.8, 0);
  const position = geometry.getAttribute('position');
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = position.getX(i) / 2.4;
    uv[i * 2 + 1] = position.getZ(i) / 2.4;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('uv2', new THREE.BufferAttribute(uv.slice(), 2));
  geometry.computeVertexNormals();
  return geometry;
}

function worldCeilingRect(rect: { x0: number; x1: number; z0: number; z1: number }) {
  return {
    x0: KITCHEN_SHIFT.z - rect.z1,
    x1: KITCHEN_SHIFT.z - rect.z0,
    z0: rect.x0 - KITCHEN_SHIFT.x,
    z1: rect.x1 - KITCHEN_SHIFT.x,
  };
}

function faceDown(geometry: THREE.BufferGeometry) {
  geometry.translate(0, -0.002, 0);
  const index = geometry.getIndex();
  if (index) {
    for (let i = 0; i < index.count; i += 3) {
      const swap = index.getX(i);
      index.setX(i, index.getX(i + 2));
      index.setX(i + 2, swap);
    }
  }
  geometry.computeVertexNormals();
  return geometry;
}

function buildShell() {
  const height = 2.8;
  const walls = [
    quad([[-3, 0, -2.52], [-3, 0, 2.62], [-3, height, 2.62], [-3, height, -2.52]], 1.25),
    quad([[10.4, 0, 4.22], [10.4, 0, -2.52], [10.4, height, -2.52], [10.4, height, 4.22]], 1.25),
    quad([[-3.04, 0, 2.5], [3.72, 0, 2.5], [3.72, height, 2.5], [-3.04, height, 2.5]], 1.25),
    quad([[3.72, 0, 0.48], [3.72, 0, 4.2], [3.72, height, 4.2], [3.72, height, 0.48]], 1.25),
    quad([[3.24, 0, 0.48], [3.72, 0, 0.48], [3.72, height, 0.48], [3.24, height, 0.48]], 1.25),
    quad([[2.51, 0, 0.48], [2.51, 0, 2.5], [2.51, height, 2.5], [2.51, height, 0.48]], 1.25),
    quad([[3.24, 0, 0.48], [3.24, 0, 2.5], [3.24, height, 2.5], [3.24, height, 0.48]], 1.25),
    quad([[2.51, 0, 0.48], [3.24, 0, 0.48], [3.24, height, 0.48], [2.51, height, 0.48]], 1.25),
    quad([[3.72, 0, 4.16], [10.46, 0, 4.16], [10.46, height, 4.16], [3.72, height, 4.16]], 1.25),
    quad([[-3.08, 0, -2.32], [10.48, 0, -2.32], [10.48, height, -2.32], [-3.08, height, -2.32]], 1.25),
  ];
  // Wider than the floor opening, so a glance down the well misses the ceiling slab.
  const mouth = { x0: VOID.x0 - 1.15, x1: 4.32, z0: VOID.z0 - 1.35, z1: VOID.z1 + 0.85 };
  const well = worldCeilingRect(mouth);
  const ceilings = [
    ceilingSlab(-3.06, 3.72, -2.52, 2.62, null),
    ceilingSlab(3.72, 10.48, -2.52, 4.22, well),
  ];
  // Down-facing only: from below it continues the white ceiling to the stair cut.
  const skirt = { x0: mouth.x0 - 0.04, x1: mouth.x1 + 0.04, z0: mouth.z0 - 0.04, z1: mouth.z1 + 0.04 };
  const linerOuter = worldCeilingRect(skirt);
  const liner = faceDown(ceilingSlab(linerOuter.x0, linerOuter.x1, linerOuter.z0, linerOuter.z1, worldCeilingRect(VOID)));
  return { walls, ceilings, liner };
}
