import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { assetUrl } from '../assetUrl';

const BED_WALL = { z: -1.2, w: 1.04, h: 2.2, wallX: 5.28 };
const FLOOR_U = 4.1;
const FLOOR_V = 2.3;
const CEIL_TILE = 1.5;

const WOOD_NAMES = new Set([
  'cube',
  'cube.001',
  'cube.002',
  'cube.010_cube.009',
  'cube.011_cube.010',
  'cube.012_cube.011',
  'cube.013_cube.012',
]);

const NAMED: Record<string, string | Record<string, string>> = {
  'cube.014': { 'material.013': 'wood', 'material.014': 'white' },
  'cube.008_cube.007': { 'material.018': 'wood', 'material.017': 'white' },
  'cube.005': 'pillow',
  'cube.009_cube.013': 'pillow',
  'cylinder.026_cylinder.011': { 'material.034': 'wood', 'material.038': 'wood', 'material.039': 'white' },
  'cube.007_cube.016': { 'material.053': 'tvframe', 'material.016': 'screen' },
  'cube.003': 'wood',
  'cube.004': 'wood',
  'cube.006': 'wood',
  'window.001': { pvc: 'frame', plastic: 'seal', glass: 'glass' },
  'tree.003_tree.001': 'plant',
};

export const BED_SHADOW = new Set([
  'cube.014',
  'cube.015',
  'cube.005',
  'cube.009_cube.013',
  'cube.008_cube.007',
  'cylinder.026_cylinder.011',
  'tree.003_tree.001',
  'cube.003',
]);

function paint(texture: THREE.Texture, anisotropy: number) {
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = anisotropy;
  return texture;
}

function projectScreen(mesh: THREE.Mesh, screen: THREE.Material) {
  const geometry = mesh.geometry;
  const position = geometry.attributes.position;
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const materialIndex = materials.indexOf(screen);
  if (materialIndex < 0 || !position) return;
  const uv = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2);
  geometry.setAttribute('uv', uv);
  const groups = geometry.groups.length
    ? geometry.groups
    : [{ start: 0, count: geometry.index ? geometry.index.count : position.count, materialIndex }];
  const at = (index: number) => {
    const vertex = geometry.index ? geometry.index.getX(index) : index;
    return { x: position.getX(vertex), y: position.getY(vertex), vi: vertex };
  };
  for (const group of groups) {
    if (group.materialIndex !== materialIndex) continue;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = group.start; i < group.start + group.count; i++) {
      const p = at(i);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    const spanX = maxX - minX || 1;
    const spanY = maxY - minY || 1;
    const aspect = spanX / spanY;
    const target = 16 / 9;
    const wide = aspect < target;
    for (let i = group.start; i < group.start + group.count; i++) {
      const p = at(i);
      let u = (p.x - minX) / spanX;
      let v = (p.y - minY) / spanY;
      if (wide) u = 0.5 + (u - 0.5) * (aspect / target);
      else v = 0.5 + (v - 0.5) * (target / aspect);
      uv.setXY(p.vi, u, v);
    }
  }
  uv.needsUpdate = true;
}

function boxProject(geometry: THREE.BufferGeometry, scaleU: number, scaleV: number) {
  const position = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  if (!position || !normal) return;
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const ax = Math.abs(normal.getX(i));
    const ay = Math.abs(normal.getY(i));
    const az = Math.abs(normal.getZ(i));
    let u: number;
    let v: number;
    if (ax >= ay && ax >= az) {
      u = z;
      v = y;
    } else if (az >= ay) {
      u = x;
      v = y;
    } else {
      u = x;
      v = z;
    }
    uv[i * 2] = u / scaleU;
    uv[i * 2 + 1] = v / scaleV;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function floorProject(geometry: THREE.BufferGeometry) {
  const position = geometry.attributes.position;
  if (!position) return;
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = position.getX(i) / FLOOR_U;
    uv[i * 2 + 1] = position.getZ(i) / FLOOR_V;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function backWall(brick: THREE.Texture) {
  const width = 7.38;
  const height = 4.4;
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, -height / 2);
  shape.lineTo(width / 2, -height / 2);
  shape.lineTo(width / 2, height / 2);
  shape.lineTo(-width / 2, height / 2);
  shape.closePath();
  const windowHole = new THREE.Path();
  const z0 = BED_WALL.z - BED_WALL.w / 2;
  const z1 = BED_WALL.z + BED_WALL.w / 2;
  const y0 = -height / 2;
  const y1 = y0 + BED_WALL.h;
  windowHole.moveTo(z0, y0);
  windowHole.lineTo(z1, y0);
  windowHole.lineTo(z1, y1);
  windowHole.lineTo(z0, y1);
  windowHole.closePath();
  shape.holes.push(windowHole);
  const doorHole = new THREE.Path();
  doorHole.moveTo(1.06, -1.28);
  doorHole.lineTo(2.34, -1.28);
  doorHole.lineTo(2.34, -0.16);
  doorHole.lineTo(1.06, -0.16);
  doorHole.closePath();
  shape.holes.push(doorHole);
  const geometry = new THREE.ShapeGeometry(shape);
  const position = geometry.attributes.position;
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = (position.getX(i) + width / 2) / 4;
    uv[i * 2 + 1] = (position.getY(i) + height / 2) / 2.84;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  const map = brick.clone();
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.needsUpdate = true;
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map, roughness: 0.95, side: THREE.DoubleSide }));
  mesh.position.set(BED_WALL.wallX, height / 2, 0);
  mesh.rotation.y = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}

function floorSlab(map: THREE.Texture) {
  const geometry = new THREE.PlaneGeometry(10.2, 7);
  const position = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) / FLOOR_U, -position.getY(i) / FLOOR_V);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map, roughness: 0.78 }));
  mesh.name = 'bed-floor';
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -0.002;
  mesh.receiveShadow = true;
  mesh.visible = false;
  return mesh;
}

function ceiling(map: THREE.Texture) {
  const geometry = new THREE.PlaneGeometry(10.58, 7.38);
  const position = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) / CEIL_TILE, position.getY(i) / CEIL_TILE);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map, roughness: 0.95 }));
  mesh.rotation.x = Math.PI / 2;
  mesh.position.y = 4.4;
  return mesh;
}

function outside() {
  const group = new THREE.Group();
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return group;
  let seed = 5;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sky = ctx.createLinearGradient(0, 0, 0, 460.8);
  sky.addColorStop(0, '#4f9be0');
  sky.addColorStop(0.7, '#a9d4f5');
  sky.addColorStop(1, '#e4f1fb');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 14; i++) {
    const x = rand() * 1024;
    const y = 512 * (0.12 + rand() * 0.45);
    const radius = 30 + rand() * 70;
    const puff = ctx.createRadialGradient(x, y, 0, x, y, radius);
    puff.addColorStop(0, 'rgba(255,255,255,0.8)');
    puff.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = puff;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#476f45';
  ctx.beginPath();
  ctx.moveTo(0, 512);
  for (let x = 0; x <= 1024; x += 16) ctx.lineTo(x, 430.08 - 28 * Math.abs(Math.sin(x * 0.02)));
  ctx.lineTo(1024, 512);
  ctx.fill();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 16),
    new THREE.MeshBasicMaterial({ map, fog: false, toneMapped: false }),
  );
  backdrop.position.set(-14, 7, 0);
  backdrop.rotation.y = Math.PI / 2;
  group.add(backdrop);
  const grass = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 40),
    new THREE.MeshStandardMaterial({ color: 8036442, roughness: 1 }),
  );
  grass.rotation.x = -Math.PI / 2;
  grass.position.set(-10, -0.03, 0);
  group.add(grass);
  return group;
}

export async function loadBedroom(manager: THREE.LoadingManager, anisotropy: number) {
  const objLoader = new OBJLoader(manager);
  const textures = new THREE.TextureLoader(manager);
  const [room, floorMap, ceilMap, woodMap, brickMap] = await Promise.all([
    objLoader.loadAsync(assetUrl('models/bedroom.obj')),
    textures.loadAsync(assetUrl('textures/bed-floor.jpg')),
    textures.loadAsync(assetUrl('textures/bed-ceil.jpg')),
    textures.loadAsync(assetUrl('textures/bed-wood.jpg')),
    textures.loadAsync(assetUrl('textures/bed-brick.jpg')),
  ]);
  const group = new THREE.Group();
  group.name = 'bedroom';
  for (const map of [floorMap, ceilMap, woodMap, brickMap]) paint(map, anisotropy);
  woodMap.wrapS = woodMap.wrapT = THREE.MirroredRepeatWrapping;

  const video = document.createElement('video');
  video.src = assetUrl('textures/fireplace.mp4');
  video.loop = true;
  video.muted = true;
  video.autoplay = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  const play = () => {
    video.play().catch(() => undefined);
  };
  play();
  window.addEventListener('pointerdown', play, { once: true });
  const videoMap = new THREE.VideoTexture(video);
  videoMap.colorSpace = THREE.SRGBColorSpace;
  videoMap.minFilter = THREE.LinearFilter;
  videoMap.magFilter = THREE.LinearFilter;
  const screen = new THREE.MeshBasicMaterial({ map: videoMap, toneMapped: false, side: THREE.DoubleSide });

  const make = {
    wood: () => new THREE.MeshStandardMaterial({ map: woodMap, roughness: 0.5, metalness: 0.04 }),
    white: () => new THREE.MeshStandardMaterial({ color: 15855337, roughness: 0.55 }),
    pillow: () => new THREE.MeshStandardMaterial({ color: 16250871, roughness: 0.92 }),
    tvframe: () => new THREE.MeshStandardMaterial({ color: 1842206, roughness: 0.4, metalness: 0.5, side: THREE.DoubleSide }),
    screen: () => screen,
    frame: () => new THREE.MeshStandardMaterial({ color: 16053489, roughness: 0.4, side: THREE.DoubleSide }),
    seal: () => new THREE.MeshStandardMaterial({ color: 3815994, roughness: 0.6, side: THREE.DoubleSide }),
    glass: () =>
      new THREE.MeshStandardMaterial({
        color: 13625077,
        transparent: true,
        opacity: 0.1,
        roughness: 0.05,
        metalness: 0.1,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    plant: () => new THREE.MeshStandardMaterial({ color: 10125920, roughness: 0.9, side: THREE.DoubleSide }),
  };
  type Kind = keyof typeof make;

  room.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    const name = (mesh.name || '').toLowerCase();
    const source = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const firstName = (source[0]?.name || '').toLowerCase();
    const count = mesh.geometry?.attributes?.position?.count || 0;
    const named = NAMED[name];
    if (WOOD_NAMES.has(name)) {
      boxProject(mesh.geometry, 3, 2);
      mesh.material = new THREE.MeshStandardMaterial({ map: woodMap, roughness: 0.55, side: THREE.DoubleSide });
    } else if (named) {
      const next = source.map((material) => {
        const key = typeof named === 'string' ? named : named[(material?.name || '').toLowerCase()] || 'wood';
        return make[key as Kind]();
      });
      mesh.material = next.length === 1 ? next[0] : next;
      if (name === 'cube.007_cube.016') projectScreen(mesh, screen);
      else if (next.some((material) => material.map)) boxProject(mesh.geometry, 1.2, 0.8);
    } else if (name === 'plane.001') {
      mesh.material = new THREE.MeshBasicMaterial({ visible: false });
    } else if (name.includes('plane') || firstName.includes('material.011') || firstName.includes('material.012')) {
      if (name === 'plane') floorProject(mesh.geometry);
      mesh.material = new THREE.MeshStandardMaterial({ map: floorMap, roughness: 0.75, metalness: 0.02 });
    } else if (name.includes('window') || firstName.includes('glass')) {
      mesh.material = make.glass();
    } else if (count > 5000) {
      mesh.material = make.pillow();
    } else if (Math.abs(mesh.position.x) > 4 || Math.abs(mesh.position.z) > 3) {
      mesh.material = new THREE.MeshStandardMaterial({ map: brickMap, roughness: 0.95 });
    } else {
      mesh.material = make.wood();
      if (BED_SHADOW.has(name)) mesh.castShadow = true;
    }
  });

  group.add(room);
  const brick = brickMap.clone();
  brick.repeat.set(10.56 / 4, 4.4 / 2.84);
  brick.needsUpdate = true;
  const rear = new THREE.Mesh(
    new THREE.PlaneGeometry(10.56, 4.4),
    new THREE.MeshStandardMaterial({ map: brick, roughness: 0.95 }),
  );
  rear.position.set(0, 2.2, -3.675);
  rear.receiveShadow = true;
  group.add(rear);
  group.add(backWall(brickMap));
  group.add(floorSlab(floorMap));
  group.add(ceiling(ceilMap));
  group.add(outside());
  return { group, woodTex: woodMap };
}

