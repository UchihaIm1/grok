import assert from 'node:assert/strict';
import {
  DOOR_Z,
  EYE,
  KITCHEN_CEIL,
  STAIR,
  UPPER,
  VOID,
  ceilingAt,
  integrate,
  rampHeight,
  sampleFoot,
} from '../src/room/floors';

const cx = (STAIR.x0 + STAIR.x1) / 2;

function walk(x: number, z: number, foot: number, dx: number, dz: number, steps: number) {
  const feet: number[] = [foot];
  const zs: number[] = [z];
  for (let i = 0; i < steps; i++) {
    const n = integrate(x, z, foot, dx, dz);
    x = n.x;
    z = n.z;
    foot = n.foot;
    feet.push(foot);
    zs.push(z);
  }
  return { x, z, foot, feet, zs };
}

assert.ok(STAIR.z1 < DOOR_Z - 0.7, 'the landing sits south of the bedroom door');
assert.ok(STAIR.x1 > 4.12 && STAIR.x1 < 4.2, 'the flight sits close to the wall without entering it');
assert.ok(VOID.x1 <= STAIR.x1, 'the opening does not pass the treads into the wall');

const up = walk(cx, STAIR.z0 - 0.4, 0, 0, 0.04, 150);
assert.ok(up.z > STAIR.z1, `should leave the top of the stair, z=${up.z}`);
assert.ok(Math.abs(up.foot - UPPER) < 0.02, `top foot ${up.foot}`);
for (let i = 1; i < up.feet.length; i++) {
  assert.ok(up.feet[i] + 0.001 >= up.feet[i - 1], `foot dropped ${up.feet[i - 1]} -> ${up.feet[i]} at z ${up.zs[i]}`);
  const eye = up.feet[i] + EYE;
  const ceil = ceilingAt(cx, up.zs[i], up.feet[i]);
  assert.ok(eye < ceil - 0.08, `headroom fail foot ${up.feet[i]} eye ${eye} ceil ${ceil} z ${up.zs[i]}`);
}

const down = walk(cx, STAIR.z1 + 0.35, UPPER, 0, -0.04, 150);
assert.ok(down.z < STAIR.z0, `should leave the bottom, z=${down.z}`);
assert.ok(down.foot < 0.02, `bottom foot ${down.foot}`);
for (let i = 1; i < down.feet.length; i++) {
  assert.ok(down.feet[i] - 0.001 <= down.feet[i - 1], `foot rose while walking down at z ${down.zs[i]}`);
}

let side = { x: STAIR.x0 - 0.6, z: (STAIR.z0 + STAIR.z1) / 2, foot: 0 };
for (let i = 0; i < 40; i++) side = integrate(side.x, side.z, side.foot, 0.08, 0);
assert.ok(side.x < STAIR.x0 - 0.02, `railing let the player onto the flight at x=${side.x}`);
assert.equal(side.foot, 0);

let bedroom = { x: 7.4, z: 2.8, foot: UPPER };
for (let i = 0; i < 30; i++) bedroom = integrate(bedroom.x, bedroom.z, bedroom.foot, 0.08, 0);
assert.ok(bedroom.foot > UPPER - 0.01, `fell through the restored bedroom floor, foot=${bedroom.foot}`);

let living = { x: 0.2, z: 0.4, foot: UPPER };
for (let i = 0; i < 20; i++) living = integrate(living.x, living.z, living.foot, -0.08, 0);
assert.equal(living.foot, UPPER);

let guard = { x: cx, z: VOID.z0 - 0.45, foot: UPPER };
for (let i = 0; i < 30; i++) guard = integrate(guard.x, guard.z, guard.foot, 0, 0.08);
assert.ok(guard.z < VOID.z0 + 0.02, `walked into the stairwell from the living room, z=${guard.z}`);
assert.ok(guard.foot > UPPER - 0.01, `dropped into the well, foot=${guard.foot}`);

assert.equal(sampleFoot(7.5, 2.8, UPPER), UPPER);
assert.equal(sampleFoot(0.2, -1.5, 0), 0);
assert.equal(sampleFoot(0.2, -1.5, UPPER), UPPER);
assert.ok((rampHeight(cx, STAIR.z0) ?? 0) > 0.15);
assert.ok(Math.abs((rampHeight(cx, STAIR.z1) ?? -1) - UPPER) < 1e-6);
assert.ok(KITCHEN_CEIL > 2.4);

console.log('floor walk ok', {
  up: up.z.toFixed(2),
  down: down.z.toFixed(2),
  side: side.x.toFixed(2),
  guard: guard.z.toFixed(2),
});
