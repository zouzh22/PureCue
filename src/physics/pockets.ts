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
  events: PhysicsEvent[],
  clothRollingFriction = 0.0085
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
  const minActiveBevelT = (clothRollingFriction * 1.18) / 0.115;

  for (let i = 0; i < table.pockets.length; i++) {
    const p = table.pockets[i];
    const dx = ball.pos.x - p.fallCenterX;
    const dz = ball.pos.z - p.fallCenterZ;
    const dist = Math.hypot(dx, dz);

    // If flying high in the air above the pocket mouth (e.g. jump shot clearing rail/pocket), do not trap in pocket!
    if (ball.phase !== 'falling_pocket' && ball.pos.y > R * 1.45) {
      continue;
    }

    // Physical 6.3mm cloth-wrapped Slate Pocket Lip Fillet (`fallRadius .. fallRadius + 0.0063m`),
    // matching the 3D CAD revolved stone-cloth bell rim 1:1 (ZERO early gravitational pull out on the flat slate shelf!):
    // - Soft jaw-grazing / slow roll-in shots reach the rounded stone rim, tip forward with 3D rolling spin, and drop visibly;
    // - Fast off-center jaw hits bounce across the flat horizontal slate shelf before reaching the rim, rattling between jaws and spitting out!
    const bevelWidth = 0.0063;
    if (
      dist >= p.fallRadius &&
      dist < p.fallRadius + bevelWidth &&
      ball.phase !== 'falling_pocket' &&
      ball.pos.y <= R + 0.0025
    ) {
      const bevelT = 1 - (dist - p.fallRadius) / bevelWidth; // 0 at outer bevel edge -> 1 at stone rim
      const uxBevel = dist > 1e-6 ? dx / dist : 0;
      const uzBevel = dist > 1e-6 ? dz / dist : 0;
      // Only pull when ball is moving or perched past the static-friction balance point on the bevel
      const spd = Math.hypot(ball.vel.x, ball.vel.z);
      if (spd > (ball.pocketEntrySpeed ?? 0)) {
        ball.pocketEntrySpeed = spd;
      }
      if (spd > 0.012 || bevelT > minActiveBevelT) {
        if (ball.phase === 'stationary' || ball.phase === 'spinning') {
          ball.phase = 'rolling';
        }
        const bevelSlopeAccel = GRAVITY * 0.115 * bevelT; // ~6.6° maximum slate crown slope at rim
        ball.vel.x -= uxBevel * bevelSlopeAccel * dt;
        ball.vel.z -= uzBevel * bevelSlopeAccel * dt;
      }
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
      const curHorizSpd = Math.hypot(ball.vel.x, ball.vel.z);
      if (curHorizSpd > (ball.pocketEntrySpeed ?? 0)) {
        ball.pocketEntrySpeed = curHorizSpd;
      }

      // Unit direction from pocket center toward ball center, plus outward pocket back-hood axis
      const ux = dist > 1e-6 ? dx / dist : 0;
      const uz = dist > 1e-6 ? dz / dist : 0;
      const outX = p.isMiddle ? 0 : p.fallCenterX >= 0 ? Math.SQRT1_2 : -Math.SQRT1_2;
      const outZ = p.isMiddle
        ? p.fallCenterZ >= 0
          ? 1
          : -1
        : p.fallCenterZ >= 0
          ? Math.SQRT1_2
          : -Math.SQRT1_2;
      const inBackHoodHalfSpace = dx * outX + dz * outZ > 0;

      if (ball.phase !== 'falling_pocket') {
        if (ball.phase === 'stationary' || ball.phase === 'spinning') {
          ball.phase = 'sliding';
        }
        // True 1G vertical gravity over the pocket opening (fast rattling balls fly across chords
        // with < 0.1mm drop and collide with the opposite jaw to rattle/spit out realistically!)
        ball.vel.y -= GRAVITY * dt;

        // Upward normal support & inward tipping torque from the circular stone-cloth pocket rim
        if (inwardOverhang < R * 0.98) {
          const sinAlpha = Math.min(0.98, inwardOverhang / R);
          const cosAlpha = Math.sqrt(1 - sinAlpha * sinAlpha);
          const rimSupportY = R * cosAlpha;

          if (ball.pos.y <= rimSupportY + 0.0004) {
            ball.pos.y = rimSupportY;
            const tipAccel = GRAVITY * sinAlpha * cosAlpha * 1.18;
            ball.vel.x -= ux * tipAccel * dt;
            ball.vel.z -= uz * tipAccel * dt;
            // Impart physical 3D rolling torque over the curved stone rim so slow roll-in balls visibly pitch & roll down into the pocket!
            const rollTorqueScale = (tipAccel * dt) / Math.max(0.02, R);
            ball.angVel.x -= uz * rollTorqueScale;
            ball.angVel.z += ux * rollTorqueScale;
            const vInward = -(ball.vel.x * ux + ball.vel.z * uz);
            const rimTangentVy = -Math.max(0, vInward) * (sinAlpha / Math.max(0.22, cosAlpha));
            if (ball.vel.y < rimTangentVy) {
              ball.vel.y = rimTangentVy;
            }
          }
        }

        // Outer leather/brass pocket back-hood containment (ONLY on the outer back half-space of the pocket,
        // NEVER snapping balls across the front table-facing slate lip or blocking jaw-rattle spit-outs!)
        const maxCenterDist = Math.max(0.004, p.basketRadius - R);
        if (inBackHoodHalfSpace && dist > maxCenterDist && dist > 1e-6) {
          ball.pos.x = p.fallCenterX + ux * maxCenterDist;
          ball.pos.z = p.fallCenterZ + uz * maxCenterDist;
          const vRad = ball.vel.x * ux + ball.vel.z * uz;
          if (vRad > 0) {
            if (
              vRad >= 0.92 &&
              !events.some(
                (e) => e.type === 'pocket_hood_slam' && e.ballA === ball.id && simTime - e.time < 0.25
              )
            ) {
              events.push({
                time: simTime,
                type: 'pocket_hood_slam',
                ballA: ball.id,
                pocketIndex: p.index,
                impulseSpeed: Math.max(vRad, ball.pocketEntrySpeed ?? vRad),
                pos: v3Clone(ball.pos),
              });
            }
            ball.vel.x -= 1.32 * vRad * ux;
            ball.vel.z -= 1.32 * vRad * uz;
            ball.vel.x *= 0.65;
            ball.vel.z *= 0.65;
          }
        }

        // Commit irreversibly to `falling_pocket` ONLY once the ball has physically dropped
        // below the slate rim (`y < 0.72 * R`) OR cleared deep past the rim (`inwardOverhang > 1.08 * R`)!
        if (ball.pos.y < R * 0.72 || inwardOverhang > R * 1.08) {
          ball.phase = 'falling_pocket';
        }
      } else {
        // Phase 2: Free-fall inside pocket cup basket
        ball.phase = 'falling_pocket';
        ball.vel.y -= GRAVITY * dt;

        // Outer leather/brass pocket sleeve wall containment (back hood above slate, full cylinder once deep below slate)
        const maxCenterDist = Math.max(0.004, p.basketRadius - R);
        if ((inBackHoodHalfSpace || ball.pos.y <= -0.15 * R) && dist > maxCenterDist && dist > 1e-6) {
          ball.pos.x = p.fallCenterX + ux * maxCenterDist;
          ball.pos.z = p.fallCenterZ + uz * maxCenterDist;
          // Bounce inward off leather pocket back hood with heavy damping
          const vRad = ball.vel.x * ux + ball.vel.z * uz;
          if (vRad > 0) {
            if (
              inBackHoodHalfSpace &&
              ball.pos.y > -0.65 * R &&
              vRad >= 0.92 &&
              !events.some(
                (e) => e.type === 'pocket_hood_slam' && e.ballA === ball.id && simTime - e.time < 0.25
              )
            ) {
              events.push({
                time: simTime,
                type: 'pocket_hood_slam',
                ballA: ball.id,
                pocketIndex: p.index,
                impulseSpeed: Math.max(vRad, ball.pocketEntrySpeed ?? vRad),
                pos: v3Clone(ball.pos),
              });
            }
            ball.vel.x -= 1.32 * vRad * ux;
            ball.vel.z -= 1.32 * vRad * uz;
            ball.vel.x *= 0.65;
            ball.vel.z *= 0.65;
          }
        }
      }

      // Complete pocket capture ONLY after the ball has visibly dropped all the way down the 3D pocket liner
      // into the bottom leather catch cup (`y <= -0.152 m`, ~5.4x ball radius below the cloth — ZERO premature disappearance at the lip!)
      const pocketBottomY = -Math.max(0.148, R * 5.2);
      if (ball.pos.y <= pocketBottomY) {
        const dropSpeed = Math.max(
          Math.hypot(ball.vel.x, ball.vel.z),
          ball.pocketEntrySpeed ?? 0
        );
        ball.pocketEntrySpeed = 0;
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
