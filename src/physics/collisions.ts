import { BallState, PhysicsEvent } from '../core/types';
import { v3Add, v3AddScaled, v3Cross, v3Dot, v3Scale, v3Sub } from './vec3';

const BALL_RESTITUTION = 0.945; // Phenolic resin Aramith tournament sphere e_b (~0.94 - 0.96)

/**
 * Resolves 3D rigid-body sphere-sphere collisions across all active balls,
 * modeling normal elastic restitution PLUS Coriolis tangential contact friction
 * (which naturally produces both Cut-Induced Throw [CIT], Spin-Induced Throw [SIT],
 * and gearing spin transfer between balls!).
 *
 * Uses multi-pass relaxation so tight 15-ball triangle/pyramid break shots propagate
 * momentum cleanly through clusters within each 2000Hz substep.
 */
export function resolveBallCollisions(
  balls: BallState[],
  ballFrictionCoeff: number,
  simTime: number,
  events: PhysicsEvent[],
  lastPairEventTime: Map<number, number>
): void {
  const n = balls.length;
  // 2 passes per 0.5ms substep handles dense 15-ball rack shockwaves smoothly
  for (let pass = 0; pass < 2; pass++) {
    let anyCollision = false;

    for (let i = 0; i < n; i++) {
      const a = balls[i];
      if (a.phase === 'potted' || a.phase === 'off_table') continue;

      for (let j = i + 1; j < n; j++) {
        const b = balls[j];
        if (b.phase === 'potted' || b.phase === 'off_table') continue;

        const minDist = a.radius + b.radius;
        const dx = b.pos.x - a.pos.x;
        const dy = b.pos.y - a.pos.y;
        const dz = b.pos.z - a.pos.z;
        const distSq = dx * dx + dy * dy + dz * dz;

        if (distSq >= minDist * minDist) continue;

        const dist = Math.sqrt(distSq);
        // Unit normal from A -> B
        let nx = 1;
        let ny = 0;
        let nz = 0;
        if (dist > 1e-9) {
          const inv = 1 / dist;
          nx = dx * inv;
          ny = dy * inv;
          nz = dz * inv;
        }
        const normal = { x: nx, y: ny, z: nz };

        // Positional separation proportional to inverse mass to eliminate overlap
        const overlap = minDist - dist;
        if (overlap > 0) {
          const invMassSum = 1 / a.mass + 1 / b.mass;
          const pushA = (overlap * (1 / a.mass)) / invMassSum;
          const pushB = (overlap * (1 / b.mass)) / invMassSum;
          a.pos.x -= nx * pushA;
          a.pos.y -= ny * pushA;
          a.pos.z -= nz * pushA;
          b.pos.x += nx * pushB;
          b.pos.y += ny * pushB;
          b.pos.z += nz * pushB;

          // Keep grounded on-table balls above slate surface if horizontal push occurred
          if (a.phase !== 'falling_pocket' && a.offTableSince === undefined && a.pos.y < a.radius) {
            a.pos.y = a.radius;
          }
          if (b.phase !== 'falling_pocket' && b.offTableSince === undefined && b.pos.y < b.radius) {
            b.pos.y = b.radius;
          }
        }

        // Relative velocity of contact patch on B relative to A:
        // Contact vectors from sphere centers: rA = +R_a * n, rB = -R_b * n
        const rA = v3Scale(normal, a.radius);
        const rB = v3Scale(normal, -b.radius);

        const vContactA = v3Add(a.vel, v3Cross(a.angVel, rA));
        const vContactB = v3Add(b.vel, v3Cross(b.angVel, rB));
        const relVel = v3Sub(vContactB, vContactA);

        const vn = v3Dot(relVel, normal);
        // If already separating along normal, skip impulse
        if (vn >= 0) continue;

        anyCollision = true;

        const invMa = 1 / a.mass;
        const invMb = 1 / b.mass;
        const invMassSum = invMa + invMb;

        // Normal impulse Jn (acting +Jn*n on B, -Jn*n on A)
        const Jn = (-(1 + BALL_RESTITUTION) * vn) / invMassSum;

        // Tangential slip velocity at contact patch: vt = relVel - vn * n
        const vt = v3AddScaled(relVel, normal, -vn);
        const vtSpeed = Math.sqrt(vt.x * vt.x + vt.y * vt.y + vt.z * vt.z);

        let JtVec = { x: 0, y: 0, z: 0 };
        if (vtSpeed > 1e-6) {
          const tangent = v3Scale(vt, 1 / vtSpeed);
          // For two solid spheres (I = 2/5 M R^2), effective tangential mass inverse is (7/2)*(1/Ma + 1/Mb)
          const effTangentialInvMass = 3.5 * invMassSum;
          const JtNoSlip = vtSpeed / effTangentialInvMass;

          // Speed-dependent friction (Alciatore: slight decline at very high relative slip speed)
          const muBall = ballFrictionCoeff / (1 + 0.08 * vtSpeed);
          const JtMag = Math.min(JtNoSlip, muBall * Jn);
          JtVec = v3Scale(tangent, -JtMag); // opposes slip of B relative to A
        }

        // Total impulse J acting on B (and -J acting on A)
        const J = v3Add(v3Scale(normal, Jn), JtVec);

        a.vel.x -= J.x * invMa;
        a.vel.y -= J.y * invMa;
        a.vel.z -= J.z * invMa;

        b.vel.x += J.x * invMb;
        b.vel.y += J.y * invMb;
        b.vel.z += J.z * invMb;

        // Prevent tiny sub-threshold downward micro-velocities into flat slate
        if (
          a.phase !== 'falling_pocket' &&
          a.offTableSince === undefined &&
          a.pos.y <= a.radius + 0.0005 &&
          a.vel.y < 0
        ) {
          a.vel.y = 0;
        }
        if (
          b.phase !== 'falling_pocket' &&
          b.offTableSince === undefined &&
          b.pos.y <= b.radius + 0.0005 &&
          b.vel.y < 0
        ) {
          b.vel.y = 0;
        }

        // Angular velocity change from tangential frictional impulse
        const invIa = 1 / (0.4 * a.mass * a.radius * a.radius);
        const invIb = 1 / (0.4 * b.mass * b.radius * b.radius);

        const dOmegaA = v3Scale(v3Cross(rA, v3Scale(J, -1)), invIa);
        const dOmegaB = v3Scale(v3Cross(rB, J), invIb);

        a.angVel = v3Add(a.angVel, dOmegaA);
        b.angVel = v3Add(b.angVel, dOmegaB);

        if (a.phase === 'stationary' || a.phase === 'spinning') a.phase = 'sliding';
        if (b.phase === 'stationary' || b.phase === 'spinning') b.phase = 'sliding';

        // Debounce event emission per pair (avoid duplicate events across relaxation sub-passes)
        const pairKey = a.id < b.id ? a.id * 1000 + b.id : b.id * 1000 + a.id;
        const prevT = lastPairEventTime.get(pairKey) ?? -1;
        if (simTime - prevT > 0.006 && -vn > 0.015) {
          lastPairEventTime.set(pairKey, simTime);
          events.push({
            time: simTime,
            type: 'ball_ball',
            ballA: a.id,
            ballB: b.id,
            impulseSpeed: -vn,
            pos: {
              x: (a.pos.x + b.pos.x) * 0.5,
              y: (a.pos.y + b.pos.y) * 0.5,
              z: (a.pos.z + b.pos.z) * 0.5,
            },
          });
        }
      }
    }

    if (!anyCollision) break;
  }
}
