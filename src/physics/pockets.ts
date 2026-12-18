import { BallState, PhysicsEvent, TableBlueprint } from '../core/types';
import { GRAVITY } from './clothDynamics';
import { v3Clone } from './vec3';

/**
 * 3D Circular Slate Cutout & Pocket Basket Gravity Solver:
 * - Models the physical circular hole cut into the slate at each pocket (fallCenter, fallRadius).
 * - When ball center crosses d < fallRadius, it tips smoothly over the curved stone rim
 *   under real 3D gravity (allowing slow lip hangers right at d >= fallRadius!).
 * - Once falling inside the pocket cup, contains the ball inside the leather/brass pocket
 *   basket cylinder until y < -1.35 * R, where it smoothly settles as 'potted'.
 */
export function stepPocketGravityAndCapture(
  ball: BallState,
  dt: number,
  table: TableBlueprint,
  simTime: number,
  events: PhysicsEvent[]
): void {
  if (
    !table.hasPockets ||
    ball.phase === 'potted' ||
    ball.phase === 'off_table' ||
    ball.offTableSince !== undefined
  ) {
    return;
  }

  const R = ball.radius;

  for (let i = 0; i < table.pockets.length; i++) {
    const p = table.pockets[i];
    const dx = ball.pos.x - p.fallCenterX;
    const dz = ball.pos.z - p.fallCenterZ;
    const dist = Math.hypot(dx, dz);

    // If flying high in the air above the pocket mouth (e.g. jump shot clearing rail/pocket), do not trap in pocket!
    if (ball.phase !== 'falling_pocket' && ball.pos.y > R * 1.45) {
      continue;
    }
    if (dist >= p.fallRadius && ball.phase !== 'falling_pocket') {
      continue;
    }

    // If already committed to falling into a different pocket, skip others
    if (
      ball.phase === 'falling_pocket' &&
      ball.pottedPocketId !== null &&
      ball.pottedPocketId !== p.index
    ) {
      continue;
    }

    // Center of mass is inside the circular slate cutout (dist < fallRadius)!
    const inwardOverhang = p.fallRadius - dist; // > 0 when over the hole

    if (inwardOverhang > 0 || ball.phase === 'falling_pocket') {
      ball.pottedPocketId = p.index;

      // Unit direction from pocket center toward ball center
      const ux = dist > 1e-6 ? dx / dist : 0;
      const uz = dist > 1e-6 ? dz / dist : 0;

      if (inwardOverhang < R * 0.92 && ball.pos.y > R * 0.35 && ball.phase !== 'falling_pocket') {
        // Phase 1: Tipping smoothly over the circular stone slate lip!
        const sinAlpha = Math.min(0.98, inwardOverhang / R);
        const cosAlpha = Math.sqrt(1 - sinAlpha * sinAlpha);
        const rimEquilibriumY = R * cosAlpha;

        if (ball.pos.y <= rimEquilibriumY + 0.002) {
          ball.pos.y = rimEquilibriumY;
          if (ball.phase === 'stationary' || ball.phase === 'spinning') {
            ball.phase = 'sliding';
          }
          // Gravitational tipping acceleration inward toward hole center (-ux, -uz)
          const tipAccel = GRAVITY * sinAlpha * cosAlpha * 1.15;
          ball.vel.x -= ux * tipAccel * dt;
          ball.vel.z -= uz * tipAccel * dt;
          ball.vel.y = -Math.hypot(ball.vel.x, ball.vel.z) * (sinAlpha / Math.max(0.2, cosAlpha));
        }

        if (inwardOverhang > R * 0.42 || ball.pos.y < R * 0.72) {
          ball.phase = 'falling_pocket';
        }
      } else {
        // Phase 2: Free-fall inside pocket cup basket
        ball.phase = 'falling_pocket';
        ball.vel.y -= GRAVITY * dt;

        // Outer leather/brass pocket hood wall containment
        const maxCenterDist = Math.max(0.004, p.basketRadius - R);
        if (dist > maxCenterDist && dist > 1e-6) {
          ball.pos.x = p.fallCenterX + ux * maxCenterDist;
          ball.pos.z = p.fallCenterZ + uz * maxCenterDist;
          // Bounce inward off leather pocket back hood with heavy damping
          const vRad = ball.vel.x * ux + ball.vel.z * uz;
          if (vRad > 0) {
            ball.vel.x -= 1.32 * vRad * ux;
            ball.vel.z -= 1.32 * vRad * uz;
            ball.vel.x *= 0.65;
            ball.vel.z *= 0.65;
          }
        }
      }

      // Check completion of pocket drop
      if (ball.pos.y <= -R * 1.35) {
        const dropSpeed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
        ball.phase = 'potted';
        ball.vel.x = 0;
        ball.vel.y = 0;
        ball.vel.z = 0;
        ball.angVel.x = 0;
        ball.angVel.y = 0;
        ball.angVel.z = 0;
        events.push({
          time: simTime,
          type: 'ball_potted',
          ballA: ball.id,
          pocketIndex: p.index,
          impulseSpeed: dropSpeed,
          pos: v3Clone(ball.pos),
        });
      }
      return;
    }
  }
}
