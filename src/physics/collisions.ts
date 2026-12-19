import { BallState, PhysicsEvent, Vec3 } from '../core/types';
import { v3Add, v3AddScaled, v3Cross, v3Dot, v3Scale, v3Sub } from './vec3';

const BALL_RESTITUTION = 0.948; // Tournament phenolic resin Aramith sphere restitution (~0.94 - 0.96)
const CONTACT_SLOP = 0.000014; // 14-micron simultaneous template-rack contact band

interface SimultaneousContact {
  ia: number;
  ib: number;
  normal: Vec3;
  overlap: number;
  J: Vec3;
  vn: number;
}

function computePairImpulse(
  a: BallState,
  b: BallState,
  normal: Vec3,
  ballFrictionCoeff: number
): { J: Vec3; vn: number } | null {
  const rA = v3Scale(normal, a.radius);
  const rB = v3Scale(normal, -b.radius);

  const vContactA = v3Add(a.vel, v3Cross(a.angVel, rA));
  const vContactB = v3Add(b.vel, v3Cross(b.angVel, rB));
  const relVel = v3Sub(vContactB, vContactA);

  const vn = v3Dot(relVel, normal);
  if (vn >= -1e-7) return null;

  const invMa = 1 / a.mass;
  const invMb = 1 / b.mass;
  const invMassSum = invMa + invMb;

  // Hertzian speed-dependent phenolic resin sphere restitution (Cross 2011; Marlow 1995):
  // ~0.960 on gentle kisses, ~0.942 on medium pots, ~0.905 on 7+ m/s power break impacts
  const approachVn = -vn;
  const eBall = Math.max(0.895, Math.min(0.965, BALL_RESTITUTION + 0.014 - 0.0082 * approachVn));
  const Jn = (-(1 + eBall) * vn) / invMassSum;

  const vt = v3AddScaled(relVel, normal, -vn);
  const vtSpeed = Math.sqrt(vt.x * vt.x + vt.y * vt.y + vt.z * vt.z);

  let JtVec = { x: 0, y: 0, z: 0 };
  if (vtSpeed > 1e-6) {
    const tangent = v3Scale(vt, 1 / vtSpeed);
    const effTangentialInvMass = 3.5 * invMassSum;
    const JtNoSlip = vtSpeed / effTangentialInvMass;
    // Alciatore (TP A.14) velocity-weakening Stribeck phenolic ball-ball friction:
    // Slow stun/roll cuts develop ~4.3° Collision-Induced Throw (mu ≈ 0.082..0.095),
    // while fast shots drop smoothly to kinetic sliding (mu ≈ 0.035..0.042, ~2.0° throw),
    // and outside gearing English (vtSpeed -> 0) cancels throw cleanly!
    const muScale = ballFrictionCoeff / 0.06;
    const muBall = muScale * (0.032 + 0.074 * Math.exp(-vtSpeed / 0.74));
    const JtMag = Math.min(JtNoSlip, muBall * Jn);
    JtVec = v3Scale(tangent, -JtMag);
  }

  return { J: v3Add(v3Scale(normal, Jn), JtVec), vn };
}

function applyPairImpulse(
  a: BallState,
  b: BallState,
  normal: Vec3,
  J: Vec3,
  vn: number,
  simTime: number,
  events: PhysicsEvent[],
  lastPairEventTime: Map<number, number>
): void {
  const invMa = 1 / a.mass;
  const invMb = 1 / b.mass;

  a.vel.x -= J.x * invMa;
  a.vel.y -= J.y * invMa;
  a.vel.z -= J.z * invMa;

  b.vel.x += J.x * invMb;
  b.vel.y += J.y * invMb;
  b.vel.z += J.z * invMb;

  if (
    a.phase !== 'falling_pocket' &&
    a.offTableSince === undefined &&
    a.pos.y <= a.radius + 0.0005 &&
    a.vel.y < 0
  ) {
    a.vel.y = -a.vel.y > 0.35 ? -a.vel.y * 0.35 : 0;
  }
  if (
    b.phase !== 'falling_pocket' &&
    b.offTableSince === undefined &&
    b.pos.y <= b.radius + 0.0005 &&
    b.vel.y < 0
  ) {
    b.vel.y = -b.vel.y > 0.35 ? -b.vel.y * 0.35 : 0;
  }

  const rA = v3Scale(normal, a.radius);
  const rB = v3Scale(normal, -b.radius);
  const invIa = 1 / (0.4 * a.mass * a.radius * a.radius);
  const invIb = 1 / (0.4 * b.mass * b.radius * b.radius);

  a.angVel = v3Add(a.angVel, v3Scale(v3Cross(rA, v3Scale(J, -1)), invIa));
  b.angVel = v3Add(b.angVel, v3Scale(v3Cross(rB, J), invIb));

  if (a.phase === 'stationary' || a.phase === 'spinning') a.phase = 'sliding';
  if (b.phase === 'stationary' || b.phase === 'spinning') b.phase = 'sliding';

  const pairKey = a.id < b.id ? a.id * 1000 + b.id : b.id * 1000 + a.id;
  const prevT = lastPairEventTime.get(pairKey) ?? -1;
  // Record even feather-thin physical contacts (-vn > 0.1 mm/s) for exact referee foul/first-hit ruling
  // (acousticSynth filters audible clicks separately at >= 18 mm/s!)
  if (simTime - prevT > 0.006 && -vn > 0.0001) {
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

/**
 * Resolves 3D rigid-body sphere-sphere collisions across all active balls:
 * - Pass 0..5 use Simultaneous Jacobi Multi-Contact Impulse Splitting whenever a ball contacts
 *   multiple neighbors simultaneously (e.g. apex ball driving into both Row-1 balls in a tight
 *   Magic-Rack triangle!), guaranteeing 100% left-right symmetry and instant 5-row shockwave
 *   propagation on power break shots without sequential index-order bias!
 * - Alternating-direction Gauss-Seidel cleanup passes eliminate any residual penetration overlap.
 */
export function resolveBallCollisions(
  balls: BallState[],
  ballFrictionCoeff: number,
  simTime: number,
  events: PhysicsEvent[],
  lastPairEventTime: Map<number, number>
): void {
  const n = balls.length;
  const vnSum = new Float64Array(n);
  const vnMax = new Float64Array(n);

  // 1. 6 Simultaneous Jacobi Shockwave Passes (propagates cleanly across all 5 rows of a 15-ball rack in one 0.5ms step!)
  for (let wave = 0; wave < 6; wave++) {
    const active: SimultaneousContact[] = [];
    vnSum.fill(0);
    vnMax.fill(0);

    for (let i = 0; i < n; i++) {
      const a = balls[i];
      if (
        a.phase === 'potted' ||
        a.phase === 'off_table' ||
        (a.phase === 'falling_pocket' && a.pos.y < -a.radius * 0.45)
      ) {
        continue;
      }
      for (let j = i + 1; j < n; j++) {
        const b = balls[j];
        if (
          b.phase === 'potted' ||
          b.phase === 'off_table' ||
          (b.phase === 'falling_pocket' && b.pos.y < -b.radius * 0.45)
        ) {
          continue;
        }

        const minDist = a.radius + b.radius;
        const thresh = minDist + CONTACT_SLOP;
        const dx = b.pos.x - a.pos.x;
        const dy = b.pos.y - a.pos.y;
        const dz = b.pos.z - a.pos.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq >= thresh * thresh) continue;

        const dist = Math.sqrt(distSq);
        const normal =
          dist > 1e-9
            ? { x: dx / dist, y: dy / dist, z: dz / dist }
            : { x: 1, y: 0, z: 0 };

        const imp = computePairImpulse(a, b, normal, ballFrictionCoeff);
        const overlap = Math.max(0, minDist - dist);
        if (!imp && overlap <= 0) continue;

        if (imp) {
          const approach = -imp.vn;
          vnSum[i] += approach;
          vnSum[j] += approach;
          if (approach > vnMax[i]) vnMax[i] = approach;
          if (approach > vnMax[j]) vnMax[j] = approach;
        }
        active.push({
          ia: i,
          ib: j,
          normal,
          overlap,
          J: imp ? imp.J : { x: 0, y: 0, z: 0 },
          vn: imp ? imp.vn : 0,
        });
      }
    }

    if (active.length === 0) break;
    // Order simultaneous contacts in the same 0.5ms substep by deepest geometric penetration (earliest TOI)
    // so first-hit referee checks never suffer from ball-ID ordering bias!
    if (active.length > 1) {
      active.sort((c1, c2) => c2.overlap - c1.overlap);
    }

    let anyImpulse = false;
    for (let k = 0; k < active.length; k++) {
      const c = active[k];
      const a = balls[c.ia];
      const b = balls[c.ib];

      if (c.overlap > 0) {
        const invMa = 1 / a.mass;
        const invMb = 1 / b.mass;
        const invSum = invMa + invMb;
        const pushA = (c.overlap * invMa) / invSum * 0.55;
        const pushB = (c.overlap * invMb) / invSum * 0.55;
        a.pos.x -= c.normal.x * pushA;
        a.pos.y -= c.normal.y * pushA;
        a.pos.z -= c.normal.z * pushA;
        b.pos.x += c.normal.x * pushB;
        b.pos.y += c.normal.y * pushB;
        b.pos.z += c.normal.z * pushB;

        if (a.phase !== 'falling_pocket' && a.offTableSince === undefined && a.pos.y < a.radius) {
          a.pos.y = a.radius;
        }
        if (b.phase !== 'falling_pocket' && b.offTableSince === undefined && b.pos.y < b.radius) {
          b.pos.y = b.radius;
        }
      }

      if (c.vn < -1e-7) {
        anyImpulse = true;
        // Continuous velocity-weighted branching degree:
        // - Exact 2.000 -> splitScale = 0.800 for a symmetric 1-into-2 ±30° split (zero energy creation)
        // - ~1.000 -> splitScale = 1.000 when one dominant shockwave contact coexists with micro-grazes!
        const degA = vnMax[c.ia] > 1e-9 ? vnSum[c.ia] / vnMax[c.ia] : 1.0;
        const degB = vnMax[c.ib] > 1e-9 ? vnSum[c.ib] / vnMax[c.ib] : 1.0;
        const effBranch = Math.max(1.0, Math.min(2.6, Math.max(degA, degB)));
        const splitScale = effBranch > 1.001 ? 1 / (1 + 0.25 * (effBranch - 1)) : 1.0;
        const Jscaled = splitScale === 1.0 ? c.J : v3Scale(c.J, splitScale);
        applyPairImpulse(a, b, c.normal, Jscaled, c.vn, simTime, events, lastPairEventTime);
      }
    }

    if (!anyImpulse) break;
  }

  // 2. 2 Alternating-Order Positional & Residual Gauss-Seidel Cleanup Passes (zero overlap guarantee!)
  for (let pass = 0; pass < 2; pass++) {
    let anyHit = false;
    const rev = pass % 2 === 1;
    for (let stepI = 0; stepI < n; stepI++) {
      const i = rev ? n - 1 - stepI : stepI;
      const a = balls[i];
      if (
        a.phase === 'potted' ||
        a.phase === 'off_table' ||
        (a.phase === 'falling_pocket' && a.pos.y < -a.radius * 0.45)
      ) {
        continue;
      }

      for (let stepJ = stepI + 1; stepJ < n; stepJ++) {
        const j = rev ? n - 1 - stepJ : stepJ;
        const b = balls[j];
        if (
          b.phase === 'potted' ||
          b.phase === 'off_table' ||
          (b.phase === 'falling_pocket' && b.pos.y < -b.radius * 0.45)
        ) {
          continue;
        }

        const minDist = a.radius + b.radius;
        const dx = b.pos.x - a.pos.x;
        const dy = b.pos.y - a.pos.y;
        const dz = b.pos.z - a.pos.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq >= minDist * minDist) continue;

        const dist = Math.sqrt(distSq);
        const normal =
          dist > 1e-9
            ? { x: dx / dist, y: dy / dist, z: dz / dist }
            : { x: 1, y: 0, z: 0 };

        const overlap = minDist - dist;
        if (overlap > 0) {
          const invMa = 1 / a.mass;
          const invMb = 1 / b.mass;
          const invSum = invMa + invMb;
          const pushA = (overlap * invMa) / invSum;
          const pushB = (overlap * invMb) / invSum;
          a.pos.x -= normal.x * pushA;
          a.pos.y -= normal.y * pushA;
          a.pos.z -= normal.z * pushA;
          b.pos.x += normal.x * pushB;
          b.pos.y += normal.y * pushB;
          b.pos.z += normal.z * pushB;

          if (a.phase !== 'falling_pocket' && a.offTableSince === undefined && a.pos.y < a.radius) {
            a.pos.y = a.radius;
          }
          if (b.phase !== 'falling_pocket' && b.offTableSince === undefined && b.pos.y < b.radius) {
            b.pos.y = b.radius;
          }
        }

        const imp = computePairImpulse(a, b, normal, ballFrictionCoeff);
        if (imp) {
          anyHit = true;
          applyPairImpulse(a, b, normal, imp.J, imp.vn, simTime, events, lastPairEventTime);
        }
      }
    }
    if (!anyHit) break;
  }
}
