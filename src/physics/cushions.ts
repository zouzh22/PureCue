import {
  BallState,
  CushionArc2D,
  CushionSegment2D,
  PhysicsEvent,
  TableBlueprint,
} from '../core/types';
import { v3Add, v3AddScaled, v3Cross, v3Dot, v3Scale } from './vec3';

/**
 * Checks if an angle theta lies on the directed shorter arc between startAngle and endAngle.
 */
function isAngleOnArc(theta: number, startAngle: number, endAngle: number): boolean {
  const normalize = (a: number) => {
    let r = a % (2 * Math.PI);
    if (r < -Math.PI) r += 2 * Math.PI;
    if (r > Math.PI) r -= 2 * Math.PI;
    return r;
  };
  const s = normalize(startAngle);
  const e = normalize(endAngle);
  const t = normalize(theta);

  let span = normalize(e - s);
  let rel = normalize(t - s);
  if (span >= 0) {
    return rel >= -0.03 && rel <= span + 0.03;
  } else {
    return rel <= 0.03 && rel >= span - 0.03;
  }
}

interface CushionContact {
  dist: number;
  nx: number;
  nz: number;
  bankIndex: number;
  isJaw: boolean;
}

/**
 * Finds the deepest valid contact between a ball in XZ and the table's parametric
 * straight cushion segments + rounded jaw knuckle arcs.
 */
function findCushionContacts(
  bx: number,
  bz: number,
  radius: number,
  table: TableBlueprint
): CushionContact[] {
  const contacts: CushionContact[] = [];

  // 1. Straight cushion & angled facing segments
  for (let i = 0; i < table.segments.length; i++) {
    const seg: CushionSegment2D = table.segments[i];
    const abx = seg.bx - seg.ax;
    const abz = seg.bz - seg.az;
    const abLenSq = abx * abx + abz * abz;
    if (abLenSq < 1e-10) continue;

    let t = ((bx - seg.ax) * abx + (bz - seg.az) * abz) / abLenSq;
    // Interior projection on segment (endpoints are smoothly capped by jaw arcs or corner welds)
    if (t < 0 || t > 1) {
      if (!table.hasPockets) {
        t = Math.max(0, Math.min(1, t));
      } else {
        continue;
      }
    }

    const px = seg.ax + t * abx;
    const pz = seg.az + t * abz;
    const dx = bx - px;
    const dz = bz - pz;
    const signedDist = dx * seg.nx + dz * seg.nz;

    // Only collide from the playing-side face (prevent trapping behind deep throat walls)
    if (signedDist < radius && signedDist > -radius * 0.75) {
      const dist = Math.hypot(dx, dz);
      if (dist < radius) {
        contacts.push({
          dist: signedDist,
          nx: seg.nx,
          nz: seg.nz,
          bankIndex: seg.cushionBankIndex,
          isJaw: seg.isJawFacing,
        });
      }
    }
  }

  // 2. Rounded jaw knuckle arcs (Snooker / Heyball curved templates & Pool/Pyramid corner fillets)
  for (let i = 0; i < table.arcs.length; i++) {
    const arc: CushionArc2D = table.arcs[i];
    const dx = bx - arc.cx;
    const dz = bz - arc.cz;
    const centerDist = Math.hypot(dx, dz);
    const minSep = arc.radius + radius;
    if (centerDist >= minSep || centerDist < 1e-8) continue;

    const theta = Math.atan2(dz, dx);
    if (!isAngleOnArc(theta, arc.startAngle, arc.endAngle)) continue;

    const nx = dx / centerDist;
    const nz = dz / centerDist;
    const surfDist = centerDist - arc.radius;

    contacts.push({
      dist: surfDist,
      nx,
      nz,
      bankIndex: arc.cushionBankIndex,
      isJaw: arc.isJawKnuckle,
    });
  }

  return contacts;
}

/**
 * Resolves 3D Mathavan-inspired cushion & jaw rebound physics:
 * - Elevated cushion nose height (~0.635 * 2R, above sphere equator) creates realistic
 *   coupling between topspin/backspin and rebound speed/hop suppression.
 * - Speed-dependent rubber compression reduces normal restitution at high impact speeds
 *   (hard bank shots rebound steeper/shorter than soft bank shots).
 * - Coulomb rubber friction (~0.14 on main rail, ~0.20 on jaw facings) converts
 *   Running English / Check English into widening / straightening rebound angles
 *   and authentic pocket jaw rattle speed loss.
 */
export function resolveCushionCollisions(
  ball: BallState,
  table: TableBlueprint,
  restitutionScale: number,
  simTime: number,
  events: PhysicsEvent[],
  lastCushionEventTime: Map<number, number>
): void {
  if (
    ball.phase === 'potted' ||
    ball.phase === 'falling_pocket' ||
    ball.phase === 'stationary' ||
    ball.phase === 'off_table' ||
    ball.offTableSince !== undefined
  ) {
    return;
  }

  const R = ball.radius;
  const noseHeight = table.cushionNoseHeightRatio * (2 * R);
  // If jumping cleanly above the cushion nose, or already past the playing nose onto the rail deck, allow ball to clear rail!
  if (ball.pos.y - R > noseHeight + 0.006) return;
  if (
    Math.abs(ball.pos.x) > table.playLength * 0.5 + R * 0.65 ||
    Math.abs(ball.pos.z) > table.playWidth * 0.5 + R * 0.65
  ) {
    return;
  }

  const contacts = findCushionContacts(ball.pos.x, ball.pos.z, R, table);
  if (contacts.length === 0) return;

  // Sort deepest penetration first
  contacts.sort((a, b) => a.dist - b.dist);
  const c = contacts[0];

  // Push ball cleanly out to surface
  const penetration = R - c.dist;
  if (penetration > 0) {
    ball.pos.x += c.nx * penetration;
    ball.pos.z += c.nz * penetration;
  }

  // Elevated contact point on sphere relative to ball center:
  // Cushion nose is at y = noseHeight above slate; clamped to ball height range
  const dyNose = Math.max(-0.5 * R, Math.min(0.45 * R, noseHeight - ball.pos.y));
  const horizScale = Math.sqrt(Math.max(0.25, 1 - (dyNose / R) * (dyNose / R)));

  // Contact normal points inward from cushion nose slightly downward onto ball equator
  const normal3D = {
    x: c.nx * horizScale,
    y: -dyNose / R,
    z: c.nz * horizScale,
  };
  const rContact = v3Scale(normal3D, -R);

  // Velocity of sphere contact point against cushion rubber
  const vContact = v3Add(ball.vel, v3Cross(ball.angVel, rContact));
  const vn = ball.vel.x * c.nx + ball.vel.z * c.nz; // horizontal approach speed
  if (vn >= 0) return;

  const approachSpeed = -vn;

  // Mathavan speed-dependent rubber restitution + Authentic Vulcanized Pocket Jaw Facing Damping:
  // - Main straight rails: soft ~0.85, hard (~6+ m/s) ~0.64.
  // - Pocket jaw facings (`c.isJaw`): cantilever cushion tip + thick neoprene/rubber shim + folded cloth
  //   absorbs ~45-58% normal bounce energy (`e_jaw ≈ 0.36..0.54`), directing grazing balls across into
  //   the opposite jaw for genuine multi-tap Jaw Rattle ("晃袋") instead of kicking straight out!
  let eCushion: number;
  if (c.isJaw) {
    const jawRest = Math.max(0.35, Math.min(0.55, 0.54 - 0.042 * approachSpeed));
    eCushion = Math.min(0.62, jawRest * restitutionScale);
  } else {
    const baseRestitution = Math.max(0.56, Math.min(0.89, 0.86 - 0.033 * approachSpeed));
    eCushion = Math.min(0.93, baseRestitution * restitutionScale);
  }

  const M = ball.mass;
  const I = 0.4 * M * R * R;

  // Primary horizontal normal impulse
  const Jn = M * (1 + eCushion) * approachSpeed;

  // Tangential slip along rail direction t_h = (-nz, 0, nx) and vertical axis
  const tx = -c.nz;
  const tz = c.nx;
  const slipHoriz = vContact.x * tx + vContact.z * tz;
  const slipVert = vContact.y;

  const muCushion = c.isJaw ? 0.2 : 0.145;

  // Horizontal tangential impulse (Running vs Check English!)
  const effHorizInvMass = 1 / M + (R * R * horizScale * horizScale) / I;
  const JtHorizMax = Math.abs(slipHoriz) / effHorizInvMass;
  const JtHoriz = -Math.sign(slipHoriz) * Math.min(JtHorizMax, muCushion * Jn);

  // Vertical tangential + elevated nose friction (scrubs excessive backspin/topspin on rail impact)
  const effVertInvMass = 1 / M + (R * R * horizScale * horizScale) / I;
  const JtVertMax = Math.abs(slipVert) / effVertInvMass;
  const JtVert = -Math.sign(slipVert) * Math.min(JtVertMax, muCushion * 0.65 * Jn);

  const Jvec = {
    x: c.nx * Jn + tx * JtHoriz,
    y: JtVert * 0.22, // slate suppresses downward motion; clamp below
    z: c.nz * Jn + tz * JtHoriz,
  };

  ball.vel.x += Jvec.x / M;
  ball.vel.z += Jvec.z / M;
  if (ball.pos.y <= R + 0.001) {
    // Only allow tiny realistic rail hop if struck violently at high speed (> 6.5 m/s)
    ball.vel.y = approachSpeed > 6.8 ? Math.min(0.35, (approachSpeed - 6.8) * 0.08) : 0;
  }

  // Torque on sphere (Mathavan 2010 two-contact cushion nose + slate-pinch dynamics):
  // Note: radial normal impulse passes through the sphere center (rContact x Jn_radial == 0).
  // Rolling conversion & English spin transfer arise purely from:
  // (1) horizontal & vertical tangential rubber friction (JtHoriz, JtVert) at rContact, AND
  // (2) bottom-slate horizontal cloth pinch friction (mu_pinch * Jn * sin(alpha)) at rBottom = (0, -R, 0).
  const sinAlpha = Math.max(0, dyNose / R);
  const pinchFrictionJ = 0.18 * Jn * sinAlpha;
  // Slate pinch opposes horizontal forward skid along -c.n, driving smooth natural outgoing roll:
  const JrubberTangential = {
    x: tx * JtHoriz,
    y: JtVert,
    z: tz * JtHoriz,
  };
  const dOmegaRubber = v3Scale(v3Cross(rContact, JrubberTangential), 1 / I);
  const rBottom = { x: 0, y: -R, z: 0 };
  const Jpinch = { x: c.nx * pinchFrictionJ * 0.35, y: 0, z: c.nz * pinchFrictionJ * 0.35 };
  const dOmegaPinch = v3Scale(v3Cross(rBottom, Jpinch), 1 / I);
  ball.angVel = v3Add(ball.angVel, v3Add(dOmegaRubber, dOmegaPinch));

  if (ball.phase !== 'airborne') {
    ball.phase = 'sliding';
  }

  const eventKey = ball.id * 100 + (c.isJaw ? 50 + c.bankIndex : c.bankIndex);
  const prevT = lastCushionEventTime.get(eventKey) ?? -1;
  if (simTime - prevT > 0.0035 && approachSpeed > 0.02) {
    lastCushionEventTime.set(eventKey, simTime);
    events.push({
      time: simTime,
      type: c.isJaw ? 'ball_jaw' : 'ball_cushion',
      ballA: ball.id,
      cushionBankIndex: c.bankIndex,
      impulseSpeed: approachSpeed,
      pos: v3AddScaled(ball.pos, { x: c.nx, y: 0, z: c.nz }, -R),
    });
  }
}
