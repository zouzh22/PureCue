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
      isJaw: arc.isJawKnuckle || arc.id.startsWith('ease_'),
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

  // For airborne balls rising above the cushion nose height, check true 3D radial distance to the nose crest
  const dyAboveNose = Math.max(0, ball.pos.y - noseHeight);
  if (dyAboveNose > 0) {
    const radialDist3D = Math.hypot(Math.max(0, c.dist), dyAboveNose);
    if (c.dist >= 0 && radialDist3D >= R) return;
  }

  // Push ball cleanly out to surface
  const penetration =
    dyAboveNose > 0 ? Math.max(0, R - Math.hypot(Math.max(0, c.dist), dyAboveNose)) : R - c.dist;
  if (penetration > 0) {
    if (dyAboveNose > 0) {
      const d3 = Math.hypot(Math.max(1e-5, c.dist), dyAboveNose);
      const hFrac = Math.max(0, c.dist) / d3;
      const vFrac = dyAboveNose / d3;
      ball.pos.x += c.nx * penetration * hFrac;
      ball.pos.z += c.nz * penetration * hFrac;
      ball.pos.y += penetration * vFrac;
    } else {
      ball.pos.x += c.nx * penetration;
      ball.pos.z += c.nz * penetration;
    }
  }

  // Pre-impact total mechanical energy (strictly enforced non-increasing E_after <= E_before!)
  const M = ball.mass;
  const I = 0.4 * M * R * R;
  const EBefore =
    0.5 * M * (ball.vel.x * ball.vel.x + ball.vel.y * ball.vel.y + ball.vel.z * ball.vel.z) +
    0.5 * I * (ball.angVel.x * ball.angVel.x + ball.angVel.y * ball.angVel.y + ball.angVel.z * ball.angVel.z);

  // Elevated contact point on sphere relative to ball center (Mathavan, Jackson & Parkin 2010):
  // Cushion nose is at y = noseHeight (~0.635 * 2R) above slate, depressing slightly downward under high normal force
  const isAirborneCrestClip = dyAboveNose > 0.002;
  const rawVnHoriz = -(ball.vel.x * c.nx + ball.vel.z * c.nz);
  const noseDepressM = !isAirborneCrestClip && rawVnHoriz > 0 ? Math.min(0.09, 0.015 * rawVnHoriz) * R : 0;
  const dyNose = Math.max(-0.85 * R, Math.min(0.45 * R, noseHeight - noseDepressM - ball.pos.y));
  const sinAlpha = dyNose / R;
  const horizScale = Math.sqrt(Math.max(0.2, 1 - sinAlpha * sinAlpha));

  // Contact normal points inward & slightly downward from elevated cushion nose onto ball surface
  const normal3D = {
    x: c.nx * horizScale,
    y: -sinAlpha,
    z: c.nz * horizScale,
  };
  const rContact = v3Scale(normal3D, -R);

  // Velocity of sphere contact point against cushion rubber
  const vContact = v3Add(ball.vel, v3Cross(ball.angVel, rContact));
  const vn3D = isAirborneCrestClip
    ? ball.vel.x * normal3D.x + ball.vel.y * normal3D.y + ball.vel.z * normal3D.z
    : ball.vel.x * c.nx + ball.vel.z * c.nz;
  if (vn3D >= 0) return;

  const approachSpeed = -vn3D;

  // Mathavan speed-dependent rubber restitution + Authentic Vulcanized Pocket Jaw Facing Damping:
  // - Main straight rails: soft ~0.85, hard (~5+ m/s) ~0.68.
  // - Pocket jaw facings (`c.isJaw`): cantilever cushion tip + thick neoprene/rubber shim + folded cloth
  //   absorbs ~45-58% normal bounce energy (`e_jaw ≈ 0.36..0.54`), directing grazing balls across into
  //   the opposite jaw for genuine multi-tap Jaw Rattle ("晃袋") instead of kicking straight out!
  let eCushion: number;
  if (c.isJaw) {
    const jawRest = Math.max(0.35, Math.min(0.55, 0.54 - 0.042 * approachSpeed));
    eCushion = Math.min(0.62, jawRest * restitutionScale);
  } else {
    const baseRestitution = Math.max(0.58, Math.min(0.89, 0.855 - 0.030 * approachSpeed));
    eCushion = Math.min(0.93, baseRestitution * restitutionScale);
  }

  // Primary normal impulse
  const Jn = M * (1 + eCushion) * approachSpeed;

  // Orthonormal tangent basis on sphere at rContact:
  // 1) Horizontal rail tangent t_h = (-nz, 0, nx) (orthogonal to normal3D; ||rContact x t_h|| === R!)
  // 2) Vertical-plane tangent t_v = (nx * sinAlpha, horizScale, nz * sinAlpha) (orthogonal to normal3D & t_h!)
  const tx = -c.nz;
  const tz = c.nx;
  const slipHoriz = vContact.x * tx + vContact.z * tz;
  const slipTv =
    (vContact.x * c.nx + vContact.z * c.nz) * sinAlpha + vContact.y * horizScale;

  // Mathavan (2010) measured ball-on-cushion-cloth friction (mu_w ≈ 0.15..0.20)
  const muWallHoriz = c.isJaw
    ? 0.20
    : 0.152 + 0.018 * Math.min(4.8, approachSpeed);
  const muWallVert = c.isJaw ? 0.13 : 0.255;

  // Horizontal tangential impulse (Running vs Check English + rail-induced gearing sidespin!)
  const effHorizInvMass = 1 / M + (R * R) / I;
  const JtHorizMax = Math.abs(slipHoriz) / effHorizInvMass;
  const JtHoriz = -Math.sign(slipHoriz) * Math.min(JtHorizMax, muWallHoriz * Jn);

  // Vertical-plane tangential nose friction (drives outgoing forward-roll reversal at elevated 0.635*2R nose!)
  const effTvInvMass = (sinAlpha * sinAlpha) / M + (R * R) / I;
  const JtTvMax = Math.abs(slipTv) / effTvInvMass;
  const JtTv = -Math.sign(slipTv) * Math.min(JtTvMax, muWallVert * Jn);

  // Viscoelastic Rubber Indentation Bow-Wave / Plowing Drag on straight rails (Alciatore TP A.4; Cross 2011):
  // As the sphere indents 2-7mm into the vulcanized rubber cushion at an oblique angle, the leading
  // viscoelastic pocket wall opposes tangential motion AND damps forward tangential overspin—causing
  // spinless bank shots to rebound steeper/shorter (theta_out < theta_in), especially at higher speeds,
  // and attenuating reflection angle gradually across multi-cushion zig-zags!
  const vtIn = ball.vel.x * tx + ball.vel.z * tz;
  const plowCoeff = c.isJaw ? 0 : 0.012 + 0.032 * Math.min(4.8, approachSpeed);
  const obliquity = Math.abs(vtIn) / Math.max(1e-5, Math.hypot(approachSpeed, vtIn));
  const Jplow = isAirborneCrestClip
    ? 0
    : -Math.sign(vtIn) * Math.min(Math.abs(vtIn) * M * 0.52, plowCoeff * Jn * obliquity);

  const Jvec = {
    x: (isAirborneCrestClip ? normal3D.x : c.nx) * Jn + tx * (JtHoriz + Jplow) + c.nx * sinAlpha * JtTv,
    y: isAirborneCrestClip ? normal3D.y * Jn + horizScale * JtTv : 0,
    z: (isAirborneCrestClip ? normal3D.z : c.nz) * Jn + tz * (JtHoriz + Jplow) + c.nz * sinAlpha * JtTv,
  };

  ball.vel.x += Jvec.x / M;
  ball.vel.z += Jvec.z / M;
  if (isAirborneCrestClip) {
    ball.vel.y += Jvec.y / M;
    ball.phase = 'airborne';
  } else if (ball.pos.y <= R + 0.0015) {
    // Only allow tiny realistic rail hop if struck violently at high speed (> 6.8 m/s)
    ball.vel.y = approachSpeed > 6.8 ? Math.min(0.35, (approachSpeed - 6.8) * 0.08) : 0;
  }

  // Torque on sphere (Mathavan 2010 coupled cushion-wall + grounded 2D bottom-slate pinch dynamics):
  const JrubberTangential = {
    x: tx * JtHoriz + c.nx * sinAlpha * JtTv,
    y: horizScale * JtTv,
    z: tz * JtHoriz + c.nz * sinAlpha * JtTv,
  };
  const dOmegaRubber = v3Scale(v3Cross(rContact, JrubberTangential), 1 / I);
  ball.angVel = v3Add(ball.angVel, dOmegaRubber);

  // Damping of forward tangential roll inside viscoelastic indentation pocket
  if (Jplow !== 0) {
    const dVtPlow = (Jplow / M) * 1.24;
    ball.angVel.x += c.nx * (-dVtPlow / R);
    ball.angVel.z += c.nz * (-dVtPlow / R);
  }

  // 2D Grounded Slate-Cloth Pinch Friction under downward normal reaction Jn_slate = Jn * sinAlpha
  if (!isAirborneCrestClip && ball.pos.y <= R + 0.0015 && sinAlpha > 0) {
    const JnSlate = c.isJaw
      ? Math.max(0, Jn * sinAlpha * 0.55)
      : Math.max(0, Jn * (sinAlpha + 0.14) - JtTv * horizScale * 0.35);
    const bSlipX = ball.vel.x + R * ball.angVel.z;
    const bSlipZ = ball.vel.z - R * ball.angVel.x;
    const bSlip = Math.hypot(bSlipX, bSlipZ);
    if (JnSlate > 0 && bSlip > 1e-5) {
      const maxPinchNoSlip = bSlip / effHorizInvMass;
      const pinchJ = Math.min(maxPinchNoSlip, 0.22 * JnSlate);
      const Jpinch = { x: -(bSlipX / bSlip) * pinchJ, y: 0, z: -(bSlipZ / bSlip) * pinchJ };
      ball.vel.x += Jpinch.x / M;
      ball.vel.z += Jpinch.z / M;
      const rBottom = { x: 0, y: -R, z: 0 };
      ball.angVel = v3Add(ball.angVel, v3Scale(v3Cross(rBottom, Jpinch), 1 / I));
    }
  }

  // Strict passive viscoelastic dissipation guard: total kinetic + rotational energy never exceeds pre-impact energy
  const EAfter =
    0.5 * M * (ball.vel.x * ball.vel.x + ball.vel.y * ball.vel.y + ball.vel.z * ball.vel.z) +
    0.5 * I * (ball.angVel.x * ball.angVel.x + ball.angVel.y * ball.angVel.y + ball.angVel.z * ball.angVel.z);
  if (EBefore > 1e-9 && EAfter > EBefore * 0.96) {
    const scaleE = Math.sqrt((EBefore * 0.96) / EAfter);
    ball.vel.x *= scaleE;
    ball.vel.y *= scaleE;
    ball.vel.z *= scaleE;
    ball.angVel.x *= scaleE;
    ball.angVel.y *= scaleE;
    ball.angVel.z *= scaleE;
  }

  if (ball.phase !== 'airborne') {
    ball.phase = 'sliding';
  }

  const eventKey = ball.id * 100 + (c.isJaw ? 50 + c.bankIndex : c.bankIndex);
  const prevT = lastCushionEventTime.get(eventKey) ?? -1;
  // Record even gentle post-contact cushion kisses (> 0.1 mm/s) so soft safety shots never trigger phantom no-rail fouls!
  if (simTime - prevT > 0.0035 && approachSpeed > 0.0001) {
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
