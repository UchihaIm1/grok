import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetUrl } from '../assetUrl';

export type HallBook = {
  id: string;
  title: string;
  author: string;
  year: string;
  spineColor: string;
  accentColor: string;
  isVerse: boolean;
  chapters: { title: string; text: string }[];
};

export type HallCase = {
  id: string;
  label: string;
  x: number;
  z: number;
  frontZ: number;
  halfW: number;
  books: HallBook[];
};

export type ReadingSeat = {
  x: number;
  z: number;
  yaw: number;
  feetX: number;
  feetZ: number;
  hipX: number;
  hipZ: number;
  standX: number;
  standZ: number;
  lift: number;
};

export type Hall = {
  group: THREE.Group;
  cases: HallCase[];
  seats: ReadingSeat[];
  colliders: THREE.Object3D[];
  held: THREE.Group;
  book: (id: string) => HallBook | null;
  setHeld: (id: string | null) => void;
};

type Catalog = {
  categories: {
    id: string;
    label: string;
    books: {
      id: string;
      title: string;
      author: string;
      year: string | number;
      spineColor: string;
      accentColor: string;
      isVerse: boolean;
      chapters: { title: string; text: string }[];
    }[];
  }[];
};

/** Native glTF spots that sit on the wavy shelves, clear of the vases and plants. */
const SHELVES: [number, number, number][] = [
  [-2.0, 0.42, -0.02],
  [1.6, 0.61, -0.02],
  [-2.0, 1.79, -0.02],
  [0.0, 3.93, -0.08],
  [-1.2, 5.28, -0.02],
];

function harden(root: THREE.Object3D) {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });
}

function fit(root: THREE.Object3D, width: number, height: number, depth: number) {
  root.scale.set(1, 1, 1);
  root.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  root.scale.set(width / Math.max(size.x, 0.001), height / Math.max(size.y, 0.001), depth / Math.max(size.z, 0.001));
  root.updateMatrixWorld(true);
}

function dropToFloor(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  root.position.y -= box.min.y;
  root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(root);
}

function makeBook(spine: string, accent: string, flat = false) {
  const group = new THREE.Group();
  const coverMaterial = flat
    ? new THREE.MeshBasicMaterial({ color: spine })
    : new THREE.MeshStandardMaterial({ color: spine, roughness: 0.55, metalness: 0.04 });
  const bandMaterial = flat
    ? new THREE.MeshBasicMaterial({ color: accent })
    : new THREE.MeshStandardMaterial({ color: accent, roughness: 0.42, metalness: 0.08 });
  const cover = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.23, 0.155), coverMaterial);
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.03, 0.162), bandMaterial);
  band.position.y = 0.045;
  const pages = new THREE.Mesh(
    new THREE.BoxGeometry(0.046, 0.2, 0.012),
    new THREE.MeshStandardMaterial({ color: '#f4efe4', roughness: 0.82 }),
  );
  pages.position.z = -0.074;
  group.add(cover, band, pages);
  return group;
}

function plaque(text: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.Mesh(new THREE.PlaneGeometry(1.28, 0.24));
  ctx.fillStyle = '#f4efe4';
  ctx.fillRect(0, 0, 1024, 256);
  ctx.strokeStyle = '#2a2118';
  ctx.lineWidth = 14;
  ctx.strokeRect(18, 18, 988, 220);
  ctx.fillStyle = '#2a2118';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = 104;
  ctx.font = `600 ${size}px Georgia, "Times New Roman", serif`;
  while (ctx.measureText(text).width > 900 && size > 46) {
    size -= 4;
    ctx.font = `600 ${size}px Georgia, "Times New Roman", serif`;
  }
  ctx.fillText(text, 512, 132);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.28, 0.24),
    new THREE.MeshBasicMaterial({ map: texture }),
  );
  return mesh;
}

function facingYaw(fx: number, fz: number) {
  const len = Math.hypot(fx, fz) || 1;
  return Math.atan2(-fz / len, fx / len);
}

function bodyYaw(fx: number, fz: number) {
  const len = Math.hypot(fx, fz) || 1;
  return Math.atan2(fx / len, fz / len);
}

export async function loadHall(manager: THREE.LoadingManager): Promise<Hall> {
  const loader = new GLTFLoader(manager);
  const [caseGltf, tableGltf, sofaGltf, catalog] = await Promise.all([
    loader.loadAsync(assetUrl('models/library/bookcase.glb')),
    loader.loadAsync(assetUrl('models/library/coffee-table.glb')),
    loader.loadAsync(assetUrl('models/library/sofa.glb')),
    fetch(assetUrl('data/books.json')).then((response) => {
      if (!response.ok) throw new Error('Не удалось открыть книги');
      return response.json() as Promise<Catalog>;
    }),
  ]);

  const group = new THREE.Group();
  group.name = 'library';
  const cases: HallCase[] = [];
  const shelfMeshes = new Map<string, THREE.Object3D>();
  const books = new Map<string, HallBook>();
  const colliders: THREE.Object3D[] = [];

  caseGltf.scene.updateMatrixWorld(true);
  const nativeBox = new THREE.Box3().setFromObject(caseGltf.scene);
  const nativeSize = nativeBox.getSize(new THREE.Vector3());
  const centers = [-1.32, 0.26, 1.84, 3.42];
  const caseZ = -3.97;
  catalog.categories.forEach((category, index) => {
    const model = caseGltf.scene.clone(true);
    model.name = `bookcase-${category.id}`;
    fit(model, 1.36, 2.2, 0.48);
    model.position.set(centers[index] ?? 0, 0, caseZ);
    const box = dropToFloor(model);
    harden(model);
    model.userData.label = `Шкаф «${category.label}»`;
    group.add(model);
    colliders.push(model);

    const sign = plaque(category.label);
    sign.position.set(box.getCenter(new THREE.Vector3()).x, box.max.y * 0.9 + 0.14, box.max.z + 0.02);
    group.add(sign);

    const packed = category.books.slice(0, 5).map((book) => {
      const entry: HallBook = {
        id: book.id,
        title: book.title,
        author: book.author,
        year: String(book.year),
        spineColor: book.spineColor,
        accentColor: book.accentColor,
        isVerse: book.isVerse,
        chapters: book.chapters,
      };
      books.set(entry.id, entry);
      return entry;
    });
    packed.forEach((book, shelf) => {
      const mesh = makeBook(book.spineColor, book.accentColor);
      const [nx, ny, nz] = SHELVES[shelf] ?? [0, 1, 0];
      const height = box.max.y - box.min.y;
      mesh.position.set(
        box.min.x + ((nx - nativeBox.min.x) / nativeSize.x) * (box.max.x - box.min.x),
        box.min.y + ((ny - nativeBox.min.y) / nativeSize.y) * height + 0.1,
        box.min.z + ((nz - nativeBox.min.z) / nativeSize.z) * (box.max.z - box.min.z),
      );
      mesh.userData.bookId = book.id;
      harden(mesh);
      group.add(mesh);
      shelfMeshes.set(book.id, mesh);
    });
    cases.push({
      id: category.id,
      label: category.label,
      x: centers[index] ?? 0,
      z: caseZ,
      frontZ: box.max.z,
      halfW: (box.max.x - box.min.x) / 2,
      books: packed,
    });
  });

  const table = tableGltf.scene;
  fit(table, 1.02, 0.46, 1.02);
  table.position.set(0.95, 0, -2.55);
  table.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const current = mesh.material as THREE.MeshStandardMaterial;
    const name = current?.name || '';
    if (name === 'Glass') {
      mesh.material = new THREE.MeshPhysicalMaterial({
        color: '#d5e4e4',
        roughness: 0.08,
        metalness: 0,
        transmission: 0.65,
        thickness: 0.04,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
      });
    } else if (name === 'Wood') {
      mesh.material = new THREE.MeshStandardMaterial({
        map: current.map ?? null,
        color: current.map ? '#e4b27a' : '#b9834e',
        roughness: 0.55,
        metalness: 0.02,
      });
    } else if (name === 'LittleSupporters') {
      mesh.material = new THREE.MeshStandardMaterial({
        color: '#c5ccd1',
        metalness: 0.72,
        roughness: 0.28,
      });
    }
  });
  dropToFloor(table);
  harden(table);
  table.userData.label = 'Журнальный стол';
  group.add(table);
  colliders.push(table);

  const tableCenter = new THREE.Vector2(0.95, -2.55);
  const chairScale = 0.82;
  const seatAt = [new THREE.Vector2(-1.3, 1), new THREE.Vector2(1.3, 1)].map((dir) => {
    dir.normalize();
    return { x: tableCenter.x + dir.x * 1.3, z: tableCenter.y + dir.y * 1.3 };
  });
  const seats: ReadingSeat[] = seatAt.map((spot) => {
    const sofa = sofaGltf.scene.clone(true);
    const fx = tableCenter.x - spot.x;
    const fz = tableCenter.y - spot.z;
    const len = Math.hypot(fx, fz) || 1;
    const ux = fx / len;
    const uz = fz / len;
    sofa.scale.setScalar(chairScale);
    sofa.rotation.y = facingYaw(fx, fz);
    sofa.position.set(spot.x, 0, spot.z);
    dropToFloor(sofa);
    harden(sofa);
    sofa.userData.label = 'Кресло для чтения';
    group.add(sofa);
    colliders.push(sofa);
    const cushion = sofa.getObjectByName('sofa_seat');
    if (!cushion) throw new Error('У кресла нет сиденья');
    const box = new THREE.Box3().setFromObject(cushion);
    const center = box.getCenter(new THREE.Vector3());
    const centerProj = center.x * ux + center.z * uz;
    let frontProj = centerProj;
    cushion.updateWorldMatrix(true, true);
    cushion.traverse((object) => {
      const mesh = object as THREE.Mesh;
      const position = mesh.geometry?.getAttribute?.('position');
      if (!mesh.isMesh || !position) return;
      const point = new THREE.Vector3();
      for (let i = 0; i < position.count; i += 1) {
        point.fromBufferAttribute(position as THREE.BufferAttribute, i).applyMatrix4(mesh.matrixWorld);
        frontProj = Math.max(frontProj, point.x * ux + point.z * uz);
      }
    });
    const frontOffset = frontProj - centerProj;
    const hipX = center.x + ux * (frontOffset - 0.36);
    const hipZ = center.z + uz * (frontOffset - 0.36);
    const feetX = hipX + ux * 0.475;
    const feetZ = hipZ + uz * 0.475;
    const px = -uz;
    const pz = ux;
    const aside = [
      { x: spot.x + px * 0.78, z: spot.z + pz * 0.78 },
      { x: spot.x - px * 0.78, z: spot.z - pz * 0.78 },
    ];
    const stand = aside.sort(
      (a, b) => (b.x - tableCenter.x) ** 2 + (b.z - tableCenter.y) ** 2 - ((a.x - tableCenter.x) ** 2 + (a.z - tableCenter.y) ** 2),
    )[0];
    const hipAboveRoot = 0.569;
    const contactBelowHip = 0.14;
    return {
      x: spot.x,
      z: spot.z,
      yaw: bodyYaw(fx, fz),
      feetX,
      feetZ,
      hipX,
      hipZ,
      standX: stand.x,
      standZ: stand.z,
      lift: Math.max(0, box.max.y + 0.02 - (hipAboveRoot - contactBelowHip)),
    };
  });

  const lamp = new THREE.PointLight('#ffe2c4', 5.5, 8, 1.4);
  lamp.position.set(0.95, 2.05, -2.2);
  group.add(lamp);

  const held = makeBook('#1f4e79', '#d9b36c', true);
  held.visible = false;
  held.name = 'held-book';

  return {
    group,
    cases,
    seats,
    colliders,
    held,
    book: (id) => books.get(id) ?? null,
    setHeld(id) {
      for (const [bookId, mesh] of shelfMeshes) mesh.visible = bookId !== id;
      held.visible = Boolean(id);
      if (!id) return;
      const book = books.get(id);
      if (!book) return;
      const cover = held.children[0] as THREE.Mesh;
      const band = held.children[1] as THREE.Mesh;
      (cover.material as THREE.MeshStandardMaterial).color.set(book.spineColor);
      (band.material as THREE.MeshStandardMaterial).color.set(book.accentColor);
    },
  };
}
