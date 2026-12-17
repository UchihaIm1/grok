import * as THREE from 'three';
import { STAIR, STEP_COUNT, UPPER, VOID } from './floors';

const RISE = UPPER / STEP_COUNT;
const RUN = (STAIR.z1 - STAIR.z0) / STEP_COUNT;

function cloneMap(source: THREE.Texture, repeatX: number, repeatY: number) {
  const map = source.clone();
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.needsUpdate = true;
  return map;
}

export function buildStairs(wood: THREE.Texture) {
  const root = new THREE.Group();
  root.name = 'stairs';
  const oak = new THREE.MeshStandardMaterial({
    map: cloneMap(wood, 1.6, 1.6),
    color: '#e6c7a4',
    roughness: 0.46,
    metalness: 0.04,
  });
  const walnut = new THREE.MeshStandardMaterial({ color: '#5c3d2e', roughness: 0.5, metalness: 0.06 });
  const plaster = new THREE.MeshStandardMaterial({ color: '#f3efe8', roughness: 0.86 });
  const metal = new THREE.MeshStandardMaterial({ color: '#3c3834', roughness: 0.34, metalness: 0.78 });
  const runner = new THREE.MeshStandardMaterial({ color: '#6e3b32', roughness: 0.86 });
  const glow = new THREE.MeshStandardMaterial({
    color: '#ffd7a4',
    emissive: '#ffb15a',
    emissiveIntensity: 1.4,
    toneMapped: false,
  });

  const width = STAIR.x1 - STAIR.x0;
  const midX = (STAIR.x0 + STAIR.x1) / 2;
  for (let i = 0; i < STEP_COUNT; i++) {
    const zSouth = STAIR.z0 + i * RUN;
    const zNorth = zSouth + RUN;
    const top = (i + 1) * RISE;
    const tread = new THREE.Mesh(new THREE.BoxGeometry(width - 0.04, 0.04, RUN + 0.02), oak);
    tread.position.set(midX, top - 0.02, (zSouth + zNorth) / 2 + 0.01);
    tread.castShadow = true;
    tread.receiveShadow = true;
    const riser = new THREE.Mesh(new THREE.BoxGeometry(width - 0.05, RISE, 0.018), plaster);
    riser.position.set(midX, top - RISE / 2, zSouth);
    riser.receiveShadow = true;
    const carpet = new THREE.Mesh(new THREE.BoxGeometry(width * 0.42, 0.008, RUN + 0.012), runner);
    carpet.position.set(midX, top + 0.004, (zSouth + zNorth) / 2 + 0.006);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(width - 0.16, 0.012, 0.012), glow);
    lamp.position.set(midX, top - 0.055, zNorth - 0.03);
    root.add(tread, riser, carpet, lamp);
  }

  const run = STAIR.z1 - STAIR.z0;
  const slopeLength = Math.hypot(run, UPPER);
  const angle = -Math.atan2(UPPER, run);
  const midZ = (STAIR.z0 + STAIR.z1) / 2;
  const cheek = (x: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, slopeLength), walnut);
    mesh.position.set(x, UPPER / 2 - 0.04, midZ);
    mesh.rotation.x = angle;
    mesh.castShadow = true;
    return mesh;
  };
  // Wall stringer: outer face at 4.19, 3 cm clear of the cream wall.
  // The open stringer stops short of the upper floor so its tip stays under the slab.
  const wallCheek = cheek(4.17);
  const pitch = Math.atan2(UPPER, run);
  const openCut = 0.5;
  const openCheek = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, slopeLength - openCut), walnut);
  openCheek.position.set(
    STAIR.x0 + 0.03,
    UPPER / 2 - 0.04 - (openCut / 2) * Math.sin(pitch),
    midZ - (openCut / 2) * Math.cos(pitch),
  );
  openCheek.rotation.x = angle;
  openCheek.castShadow = true;
  root.add(wallCheek, openCheek);

  // Landing balustrade sits on the floor, just outside the opening.
  // The sloping rail sits inside the opening, clear of that balustrade and of the floor.
  const guardX = VOID.x0 - 0.04;
  const slopeX = VOID.x0 + 0.075;
  const guardZ = VOID.z0 - 0.035;
  const nwZ = VOID.z1 + 0.03;
  const seX = VOID.x1 - 0.05;
  const railY = UPPER + 0.96;
  const railH = 0.042;
  const railT = 0.046;
  const yShelf = railY - 0.2;
  const zJoint = VOID.z1 - 0.36;
  const yBottom = RISE + 0.86;
  const zA = STAIR.z0 + 0.02;
  const zB = zJoint;

  const post = (x: number, z: number, y0: number, y1: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.078, y1 - y0, 0.078), walnut);
    mesh.position.set(x, (y0 + y1) / 2, z);
    mesh.castShadow = true;
    return mesh;
  };
  root.add(
    post(slopeX, STAIR.z0, 0, yBottom + 0.04),
    post(guardX, guardZ, UPPER, railY + 0.05),
    post(guardX, nwZ, UPPER, railY + 0.05),
    post(seX, guardZ, UPPER, railY + 0.05),
  );

  const railBox = (w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material, rotX = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.rotation.x = rotX;
    mesh.castShadow = true;
    return mesh;
  };
  const dz = zB - zA;
  const dy = yShelf - yBottom;
  const slopeLen = Math.hypot(dz, dy);
  root.add(railBox(railT, railH, slopeLen, slopeX, (yBottom + yShelf) / 2, (zA + zB) / 2, oak, -Math.atan2(dy, dz)));

  // Stepped gooseneck: slope → short shelf → vertical rise → bridge out to the landing rail.
  const shelfLen = 0.16;
  const shelfZ = zJoint + shelfLen / 2;
  root.add(railBox(railT, railH, shelfLen + 0.02, slopeX, yShelf, shelfZ, oak));
  const drop = railY - yShelf;
  root.add(railBox(railT, drop + railH, railT, slopeX, (yShelf + railY) / 2, zJoint + shelfLen, oak));
  const bridgeLen = slopeX - guardX;
  root.add(railBox(bridgeLen + railT, railH, railT, (slopeX + guardX) / 2, railY, zJoint + shelfLen, oak));

  const balusterH = 0.9;
  const slopeCount = Math.max(8, Math.floor((zB - zA) / 0.12));
  const shelfPosts = 2;
  const slopePosts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.014, balusterH, 0.014), metal, slopeCount + shelfPosts);
  const dummy = new THREE.Object3D();
  const placeBaluster = (x: number, z: number, bottom: number, top: number) => {
    const height = top - bottom;
    dummy.position.set(x, (top + bottom) / 2, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, height > 0.08 ? height / balusterH : 0, 1);
    dummy.updateMatrix();
  };
  for (let i = 0; i < slopeCount; i++) {
    const u = 0.06 + ((i + 0.5) / slopeCount) * 0.88;
    const z = zA + u * dz;
    const railCenter = yBottom + u * dy;
    const stepTop = RISE + ((z - STAIR.z0) / run) * (UPPER - RISE);
    placeBaluster(slopeX, z, stepTop - 0.005, railCenter - railH / 2);
    slopePosts.setMatrixAt(i, dummy.matrix);
  }
  for (let i = 0; i < shelfPosts; i++) {
    const z = zJoint + 0.025 + i * 0.04;
    const stepTop = RISE + ((z - STAIR.z0) / run) * (UPPER - RISE);
    placeBaluster(slopeX, z, stepTop - 0.005, yShelf - railH / 2);
    slopePosts.setMatrixAt(slopeCount + i, dummy.matrix);
  }
  slopePosts.castShadow = true;
  root.add(slopePosts);

  const reveal = new THREE.MeshStandardMaterial({ color: '#f3f0e9', roughness: 0.95 });
  const soffit = (w: number, d: number, x: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, UPPER + 0.012 - 2.802, d), reveal);
    mesh.position.set(x, (UPPER + 0.012 + 2.802) / 2, z);
    mesh.receiveShadow = true;
    return mesh;
  };
  const lip = 0.028;
  const openingW = VOID.x1 - VOID.x0;
  const openingD = VOID.z1 - VOID.z0;
  const wellX = (VOID.x0 + VOID.x1) / 2;
  const wellZ = (VOID.z0 + VOID.z1) / 2;
  root.add(
    soffit(lip, openingD - lip * 2, VOID.x0 + lip / 2, wellZ),
    soffit(lip, openingD - lip * 2, VOID.x1 - lip / 2, wellZ),
    soffit(openingW, lip, wellX, VOID.z0 + lip / 2),
    soffit(openingW, lip, wellX, VOID.z1 - lip / 2),
  );

  const trimMat = new THREE.MeshStandardMaterial({ color: '#d7b48a', roughness: 0.48, metalness: 0.04 });
  const border = (w: number, d: number, x: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, d), trimMat);
    mesh.position.set(x, UPPER + 0.02, z);
    mesh.castShadow = true;
    return mesh;
  };
  const vx = (VOID.x0 + VOID.x1) / 2;
  const vz = (VOID.z0 + VOID.z1) / 2;
  const vw = VOID.x1 - VOID.x0;
  const vd = VOID.z1 - VOID.z0;
  root.add(
    border(0.05, vd, VOID.x0 - 0.012, vz),
    border(vw, 0.05, vx, VOID.z0 - 0.012),
    border(vw - 0.04, 0.05, vx - 0.02, VOID.z1 + 0.012),
  );

  const inset = 0.046;
  const westLen = nwZ - guardZ - inset * 2;
  const southLen = seX - guardX - inset * 2;
  const westZ = (guardZ + nwZ) / 2;
  const southX = (guardX + seX) / 2;
  const shoeY = UPPER + 0.04;
  root.add(
    railBox(railT, railH, westLen, guardX, railY, westZ, oak),
    railBox(southLen, railH, railT, southX, railY, guardZ, oak),
    railBox(0.052, 0.05, westLen, guardX, shoeY, westZ, walnut),
    railBox(southLen, 0.05, 0.052, southX, shoeY, guardZ, walnut),
  );

  const shoeTop = shoeY + 0.025;
  const railBottom = railY - railH / 2;
  const guardSpan = railBottom - shoeTop;
  const westN = Math.max(4, Math.floor(westLen / 0.12));
  const southN = Math.max(3, Math.floor(southLen / 0.12));
  const guard = new THREE.InstancedMesh(new THREE.BoxGeometry(0.014, balusterH, 0.014), metal, westN + southN);
  const placeGuard = (index: number, x: number, z: number) => {
    dummy.position.set(x, (shoeTop + railBottom) / 2, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, guardSpan / balusterH, 1);
    dummy.updateMatrix();
    guard.setMatrixAt(index, dummy.matrix);
  };
  for (let i = 0; i < westN; i++) placeGuard(i, guardX, guardZ + inset + ((i + 0.5) / westN) * westLen);
  for (let i = 0; i < southN; i++) placeGuard(westN + i, guardX + inset + ((i + 0.5) / southN) * southLen, guardZ);
  guard.castShadow = true;
  root.add(guard);
  return root;
}
