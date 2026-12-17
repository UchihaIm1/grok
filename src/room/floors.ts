/** Two walkable storeys.
 * The kitchen occupies y = 0. The bedroom and living room sit on the slab at UPPER.
 * Leaving the bedroom faces west into the living room, so the player's right is south.
 * The stair is flush with the east brick wall and descends along the hall wall beneath it.
 * The kitchen is turned so that hall wall (its north wall) lies on x = LIVING_W / 2.
 */

/** Kitchen group, rotated +90° about Y: local (x, z) becomes world (z + shift.x, −x + shift.z). */
export const KITCHEN_SHIFT = { x: 0.14, z: 6.15 };

export const LIVING_W = 8.6;
export const LIVING_D = 7.4;
export const RADIUS = 0.28;
export const EYE = 1.62;
export const DOOR_Z = 2.35;

export const KITCHEN_CEIL = 2.8;
export const UPPER = 2.98;
export const LIVING_CLEAR = 3.02;
export const BED_CLEAR = 4.36;

export const BED = { minX: 4.98, maxX: 14.95, minZ: -2.08, maxZ: 4.38 };
export const KITCHEN = { minX: -2.36, maxX: 4.34, minZ: -4.29, maxZ: 9.19 };

/** Treads climb toward the north. The east edge stays 3 cm off the cream wall face. */
export const STAIR = { x0: 3.16, x1: 4.17, z0: -1.78, z1: 1.4 };
export const STEP_COUNT = 15;

/** Opening in the living-room floor. The east edge stops short of the cream wall.
 * The bottom of the flight stays under the slab so the first steps still have a ceiling. */
export const VOID = { x0: 3.24, x1: 4.15, z0: -1.14, z1: 1.26 };

export type Box = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minFoot?: number;
  maxFoot?: number;
};

export function stairBoxes(): Box[] {
  const rail = 0.08;
  return [
    { minX: STAIR.x0 - rail, maxX: VOID.x0 - 0.012, minZ: STAIR.z0 - 0.02, maxZ: STAIR.z1 + 0.04 },
    { minX: VOID.x0, maxX: VOID.x1, minZ: VOID.z0 - 0.04, maxZ: VOID.z0 + 0.08, minFoot: 1.55 },
  ];
}

export function rampHeight(x: number, z: number): number | null {
  if (x < STAIR.x0 || x > STAIR.x1 || z < STAIR.z0 || z > STAIR.z1) return null;
  const t = (z - STAIR.z0) / (STAIR.z1 - STAIR.z0);
  const rise = UPPER / STEP_COUNT;
  return Math.min(UPPER, UPPER * t + rise);
}

export function inVoid(x: number, z: number): boolean {
  return x > VOID.x0 && x < VOID.x1 && z > VOID.z0 && z < VOID.z1;
}

export function inShell(x: number, z: number): boolean {
  const hx = LIVING_W / 2;
  const hz = LIVING_D / 2;
  if (x >= -hx && x <= hx && z >= -hz && z <= hz) return true;
  if (x >= BED.minX && x <= BED.maxX && z >= BED.minZ && z <= BED.maxZ) return true;
  return x >= hx - 0.25 && x <= BED.minX + 0.2 && Math.abs(z - DOOR_Z) < 0.72;
}

/** Solid upstairs floor. The stairwell opening is not a floor. */
export function upperFloorExists(x: number, z: number): boolean {
  return inShell(x, z) && !inVoid(x, z);
}

/** Foot height. The same x,z can be the kitchen, the ramp, or the bedroom floor above it. */
export function sampleFoot(x: number, z: number, current: number): number {
  const deck = upperFloorExists(x, z);
  if (deck && current > 1.45) return UPPER;
  const ramp = rampHeight(x, z);
  if (ramp !== null) return ramp;
  return 0;
}

export function ceilingAt(x: number, z: number, foot: number): number {
  const open = inVoid(x, z) || (rampHeight(x, z) !== null && foot > 0.7);
  if (open || foot > 0.95) {
    if (open || x > 4.65) return UPPER + BED_CLEAR - 0.08;
    return UPPER + LIVING_CLEAR - 0.05;
  }
  return KITCHEN_CEIL - 0.02;
}

export function clampKitchen(x: number, z: number): { x: number; z: number } {
  return {
    x: Math.max(KITCHEN.minX + 0.2, Math.min(KITCHEN.maxX - 0.2, x)),
    z: Math.max(KITCHEN.minZ + 0.2, Math.min(KITCHEN.maxZ - 0.2, z)),
  };
}

export function clampUpper(x: number, z: number): { x: number; z: number } {
  const hx = LIVING_W / 2;
  const hz = LIVING_D / 2;
  const inDoor = Math.abs(z - DOOR_Z) < 0.58;
  if (x < 4.52 || (inDoor && x < 5.2)) {
    const alongWall = z < STAIR.z1 + 0.5 && z > STAIR.z0 - 0.2 && x > STAIR.x0 - 0.5;
    const maxX = alongWall ? hx - 0.14 : inDoor ? 5.3 : hx - RADIUS;
    return {
      x: Math.max(-hx + RADIUS, Math.min(maxX, x)),
      z: Math.max(-hz + RADIUS, Math.min(hz - RADIUS, z)),
    };
  }
  return {
    x: Math.max(inDoor ? hx - 0.05 : BED.minX, Math.min(BED.maxX - 0.05, x)),
    z: Math.max(BED.minZ + 0.12, Math.min(BED.maxZ - 0.12, z)),
  };
}

export function clampLevel(x: number, z: number, foot: number): { x: number; z: number } {
  if (foot > UPPER * 0.42) return clampUpper(x, z);
  return clampKitchen(x, z);
}

export function resolveCircle(x: number, z: number, foot: number, boxes: Box[], radius = RADIUS): { x: number; z: number } {
  for (let pass = 0; pass < 2; pass++) {
    for (const b of boxes) {
      if (b.minFoot !== undefined && foot < b.minFoot) continue;
      if (b.maxFoot !== undefined && foot > b.maxFoot) continue;
      const cx = Math.max(b.minX, Math.min(b.maxX, x));
      const cz = Math.max(b.minZ, Math.min(b.maxZ, z));
      const dx = x - cx;
      const dz = z - cz;
      const s2 = dx * dx + dz * dz;
      if (s2 >= radius * radius) continue;
      if (s2 < 1e-8) {
        const left = x - b.minX;
        const right = b.maxX - x;
        const down = z - b.minZ;
        const up = b.maxZ - z;
        const m = Math.min(left, right, down, up);
        if (m === left) x = b.minX - radius;
        else if (m === right) x = b.maxX + radius;
        else if (m === down) z = b.minZ - radius;
        else z = b.maxZ + radius;
      } else {
        const dist = Math.sqrt(s2);
        const push = (radius - dist) / dist;
        x += dx * push;
        z += dz * push;
      }
    }
  }
  return { x, z };
}

/** One movement step. Rejects a sudden floor change that is not along the ramp. */
export function integrate(
  x: number,
  z: number,
  foot: number,
  dx: number,
  dz: number,
  extra: Box[] = [],
): { x: number; z: number; foot: number } {
  const boxes = stairBoxes().concat(extra);
  const clamped = clampLevel(x + dx, z + dz, foot);
  const resolved = resolveCircle(clamped.x, clamped.z, foot, boxes);
  const nextFoot = sampleFoot(resolved.x, resolved.z, foot);
  const onRamp = rampHeight(x, z) !== null && rampHeight(resolved.x, resolved.z) !== null;
  if (!onRamp && Math.abs(nextFoot - foot) > 0.25) return { x, z, foot };
  return { x: resolved.x, z: resolved.z, foot: nextFoot };
}
