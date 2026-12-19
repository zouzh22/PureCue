import {
  BallState,
  CushionArc2D,
  CushionSegment2D,
  PhysicsEvent,
  TableBlueprint,
} from '../core/types';
import { v3Add, v3AddScaled, v3Cross, v3Scale } from './vec3';

export interface CushionEpisodeState {
  inContact: boolean;
  bankIndex: number;
  vn0: number;
  maxIndentM: number;
  emittedEvent: boolean;
}

/**
 * Checks whether angle theta lies on the directed shorter arc from startAngle to endAngle,
 * returning normalized progress u in [0, 1] when on the arc, or -1 if outside.
 */
function getArcProgress(theta: number, startAngle: number, endAngle: number): number {
  const normalize = (a: number) => {
    let r = a % (2 * Math.PI);
    if (r < -Math.PI) r += 2 * Math.PI;
    if (r > Math.PI) r -= 2 * Math.PI;
    return r;
  };
  const s = normalize(startAngle);
  const e = normalize(endAngle);
  const t = normalize(theta);

  const span = normalize(e - s);
  const rel = normalize(t - s);
  const eps = 0.0025;
  if (span >= 0) {
    if (rel < -eps || rel > span + eps) return -1;
    return span > 1e-8 ? Math.max(0, Math.min(1, rel / span)) : 0;
  } else {
    if (rel > eps || rel < span - eps) return -1;
    return span < -1e-8 ? Math.max(0, Math.min(1, rel / span)) : 0;
  }
}

export interface CushionContact {
  dist: number; // distance from ball center to cushion surface (< R means indentation R - dist > 0)
  nx: number;
  nz: number;
  bankIndex: number;
  isJaw: boolean;
  /** Continuous spatial stiffness/compliance factor in [0.42, 1.00]: 1.0 = wood-backed rail -> 0.42 = inner pocket throat */
  kappa: number;
}

/**
 * Finds all active contacts between a sphere at (bx, bz) of radius `radius` and the table's
 * C1-continuous straight cushion rails, feathering ease arcs, rounded jaw knuckles, and inner throats.
 * Spatial stiffness `kappa` varies continuously (1.00 -> 0.82 -> 0.48 -> 0.42) with ZERO step discontinuities.
 */
export function findCushionContacts(
  bx: number,
  bz: number,
  radius: number,
  table: TableBlueprint
): CushionContact[] {
  const contacts: CushionContact[] = [];

  // 1. Straight cushion banks & pocket throat facings
  for (let i = 0; i < table.segments.length; i++) {
    const seg: CushionSegment2D = table.segments[i];
    const abx = seg.bx - seg.ax;
    const abz = seg.bz - seg.az;
    const abLenSq = abx * abx + abz * abz;
    if (abLenSq < 1e-10) continue;

    let t = ((bx - seg.ax) * abx + (bz - seg.az) * abz) / abLenSq;
    if (t < 0 || t > 1) {
      if (!table.hasPockets) {
        t = Math.max(0, Math.min(1, t));
      } else if (seg.isJawFacing && t > 1) {
        // Smooth circular end-cap on the inner back endpoint (t = 1) of pocket throat facings
        const dxEnd = bx - seg.bx;
        const dzEnd = bz - seg.bz;
        const dEnd = Math.hypot(dxEnd, dzEnd);
        if (dEnd < radius && dEnd > 1e-8) {
          const facingDot = (dxEnd * seg.nx + dzEnd * seg.nz) / dEnd;
          if (facingDot > -0.15) {
            contacts.push({
              dist: dEnd,
              nx: dxEnd / dEnd,
              nz: dzEnd / dEnd,
              bankIndex: seg.cushionBankIndex,
              isJaw: true,
              kappa: 0.42,
            });
          }
        }
        continue;
      } else {
        continue;
      }
    }

    const px = seg.ax + t * abx;
    const pz = seg.az + t * abz;
    const dx = bx - px;
    const dz = bz - pz;
    const signedDist = dx * seg.nx + dz * seg.nz;

    // Collide only from the playing-side half-space (prevents trapping behind deep throat walls)
    if (signedDist < radius && signedDist > -radius * 0.75) {
      const dist = Math.hypot(dx, dz);
      if (dist < radius) {
        contacts.push({
          dist: signedDist,
          nx: seg.nx,
          nz: seg.nz,
          bankIndex: seg.cushionBankIndex,
          isJaw: seg.isJawFacing,
          kappa: seg.isJawFacing ? 0.48 - 0.06 * Math.max(0, Math.min(1, t)) : 1.0,
        });
      }
    }
  }

  // 2. Compound C1 arcs: rail-entry feathering (`ease_*`) and pocket knuckle noses (`arc_*`)
  for (let i = 0; i < table.arcs.length; i++) {
    const arc: CushionArc2D = table.arcs[i];
    const dx = bx - arc.cx;
    const dz = bz - arc.cz;
    const centerDist = Math.hypot(dx, dz);
    const minSep = arc.radius + radius;
    if (centerDist >= minSep || centerDist < 1e-8) continue;

    const theta = Math.atan2(dz, dx);
    const u = getArcProgress(theta, arc.startAngle, arc.endAngle);
    if (u < 0) continue;

    const nx = dx / centerDist;
    const nz = dz / centerDist;
    const surfDist = centerDist - arc.radius;

    // Smooth spatial compliance gradient (C1-smooth 1.00 at straight rail -> cantilevered knuckle -> inner throat):
    // - `ease_*`: kappa(u) = 1.00 - 0.38 * u^2 (1.00 with zero slope at main rail -> 0.62 at knuckle join)
    // - `arc_*`:  kappa(u) = 0.62 - 0.14 * u   (0.62 at ease join -> 0.48 at inner throat join)
    const kappa = arc.isJawKnuckle ? 0.62 - 0.14 * u : 1.0 - 0.38 * u * u;
    const isJaw = true;

    contacts.push({
      dist: surfDist,
      nx,
      nz,
      bankIndex: arc.cushionBankIndex,
      isJaw,
      kappa,
    });
  }

  return contacts;
}

/**
 * 8000 Hz (`dt = 0.125 ms`) Continuous Two-Layer Viscoelastic (Flores–Hunt–Crossley) Cushion & Jaw Integrator:
 *
 * Instead of teleporting the sphere out of the rail in 0 ms and flipping velocity algebraically,
 * this solver integrates the real ~2.4–4.5 ms compression-and-restitution indentation trajectory
 * `delta(t) = R - dist(t)` across two physical material layers:
 *   1. Layer 1 (`0 .. 0.52 mm` worsted wool baize nap): soft fiber compression with high hysteresis
 *      (`e_nap ≈ 0.54`), causing shallow grazing rail shots (`5°–15°` to cushion) to lose normal bounce
 *      and hug the rail with clear reflection-angle attenuation.
 *   2. Layer 2 (`> 0.36 mm` vulcanized K-66/L-77 rubber core): nonlinear Hertzian elasticity (`delta^1.5`)
 *      with continuous pocket-jaw compliance `kappa in [0.42, 1.00]`, true `0.635 * 2R` elevated-nose
 *      overturning roll torque `(0, dyNose, 0) x (Fn * n)`, rubber pocket bow-wave plowing drag on hard
 *      oblique banks (hard banks rebound steeper than soft banks), and multi-rail angle attenuation.
 */
export function stepCushionViscoelasticContact(
  ball: BallState,
  dt: number,
  table: TableBlueprint,
  restitutionScale: number,
  simTime: number,
  events: PhysicsEvent[],
  lastCushionEventTime: Map<number, number>,
  episodeMap: Map<number, CushionEpisodeState>
): void {
  if (
    ball.phase === 'potted' ||
    ball.phase === 'falling_pocket' ||
    ball.phase === 'stationary' ||
    ball.phase === 'off_table' ||
    ball.offTableSince !== undefined
  ) {
    episodeMap.delete(ball.id);
    return;
  }

  const R = ball.radius;
  const noseHeight = table.cushionNoseHeightRatio * (2 * R);
  // Allow clean jump shots clearing above the cushion nose (or higher leather pocket hood on jaws)
  const effectiveWallTop = noseHeight + 0.006;
  if (ball.pos.y - R > effectiveWallTop) {
    episodeMap.delete(ball.id);
    return;
  }
  // Keep pocket throat facings active across the entire pocket depth (up to 165 mm past hx/hz)
  if (
    Math.abs(ball.pos.x) > table.playLength * 0.5 + 0.165 ||
    Math.abs(ball.pos.z) > table.playWidth * 0.5 + 0.165
  ) {
    episodeMap.delete(ball.id);
    return;
  }

  const contacts = findCushionContacts(ball.pos.x, ball.pos.z, R, table);
  if (contacts.length === 0) {
    episodeMap.delete(ball.id);
    return;
  }

  // Deepest indentation first
  contacts.sort((a, b) => a.dist - b.dist);

  // Deduplicate by bankIndex so at most one contact per physical rail bank acts (allows 2 orthogonal rails in Carom corners)
  const activeContacts: CushionContact[] = [contacts[0]];
  for (let i = 1; i < contacts.length; i++) {
    if (contacts[i].bankIndex !== contacts[0].bankIndex) {
      activeContacts.push(contacts[i]);
      break;
    }
  }

  const M = ball.mass;
  const I = 0.4 * M * R * R;
  const dyAboveNose = Math.max(0, ball.pos.y - noseHeight);

  // Special case: genuinely airborne jump ball clipping the top crest of a straight cushion rail (`dyAboveNose > 0.30 * R`).
  // Never ramp-launch upward off pocket jaws (`!activeContacts[0].isJaw`), which are backed by the 52mm contoured leather pocket hood!
  if (!activeContacts[0].isJaw && dyAboveNose > 0.30 * R) {
    const c = activeContacts[0];
    const radialDist3D = Math.hypot(Math.max(0, c.dist), dyAboveNose);
    if (c.dist >= 0 && radialDist3D >= R) {
      episodeMap.delete(ball.id);
      return;
    }
    const penetration = Math.max(0, R - radialDist3D);
    if (penetration > 0) {
      const d3 = Math.max(1e-5, radialDist3D);
      const hFrac = Math.max(0, c.dist) / d3;
      const vFrac = dyAboveNose / d3;
      ball.pos.x += c.nx * penetration * hFrac;
      ball.pos.z += c.nz * penetration * hFrac;
      ball.pos.y += penetration * vFrac;
    }
    const dyNose = Math.max(-0.85 * R, Math.min(0.45 * R, noseHeight - ball.pos.y));
    const sinAlpha = dyNose / R;
    const horizScale = Math.sqrt(Math.max(0.2, 1 - sinAlpha * sinAlpha));
    const normal3D = { x: c.nx * horizScale, y: -sinAlpha, z: c.nz * horizScale };
    const vn3D = ball.vel.x * normal3D.x + ball.vel.y * normal3D.y + ball.vel.z * normal3D.z;
    if (vn3D >= 0) return;

    const EBefore =
      0.5 * M * (ball.vel.x ** 2 + ball.vel.y ** 2 + ball.vel.z ** 2) +
      0.5 * I * (ball.angVel.x ** 2 + ball.angVel.y ** 2 + ball.angVel.z ** 2);
    const approachSpeed = -vn3D;
    const eCrest = Math.min(0.82, (c.isJaw ? 0.46 : 0.72) * restitutionScale);
    const Jn = M * (1 + eCrest) * approachSpeed;
    const rContact = v3Scale(normal3D, -R);
    const vContact = v3Add(ball.vel, v3Cross(ball.angVel, rContact));
    const tx = -c.nz;
    const tz = c.nx;
    const slipH = vContact.x * tx + vContact.z * tz;
    const effInvH = 1 / M + (R * R) / I;
    const JtH = -Math.sign(slipH) * Math.min(Math.abs(slipH) / effInvH, 0.16 * Jn);

    ball.vel.x += (normal3D.x * Jn + tx * JtH) / M;
    ball.vel.y += (normal3D.y * Jn) / M;
    ball.vel.z += (normal3D.z * Jn + tz * JtH) / M;
    ball.angVel = v3Add(
      ball.angVel,
      v3Scale(v3Cross(rContact, { x: tx * JtH, y: 0, z: tz * JtH }), 1 / I)
    );
    ball.phase = 'airborne';

    const EAfter =
      0.5 * M * (ball.vel.x ** 2 + ball.vel.y ** 2 + ball.vel.z ** 2) +
      0.5 * I * (ball.angVel.x ** 2 + ball.angVel.y ** 2 + ball.angVel.z ** 2);
    if (EBefore > 1e-9 && EAfter > EBefore * 0.96) {
      const sc = Math.sqrt((EBefore * 0.96) / EAfter);
      ball.vel.x *= sc;
      ball.vel.y *= sc;
      ball.vel.z *= sc;
      ball.angVel.x *= sc;
      ball.angVel.y *= sc;
      ball.angVel.z *= sc;
    }

    emitCushionEventIfNeeded(ball, c, approachSpeed, simTime, events, lastCushionEventTime);
    return;
  }

  // Continuous 8000 Hz Two-Layer Flores–Hunt–Crossley Viscoelastic Indentation Integration
  for (let idx = 0; idx < activeContacts.length; idx++) {
    const c = activeContacts[idx];
    let indent = R - c.dist;
    if (indent <= 0) continue;

    // Velocity along inward playing-surface normal (+ = rebounding out, - = compressing into rail)
    let vn = ball.vel.x * c.nx + ball.vel.z * c.nz;
    const approachNow = Math.max(0, -vn);

    let ep = episodeMap.get(ball.id);
    if (!ep || !ep.inContact || ep.bankIndex !== c.bankIndex) {
      ep = {
        inContact: true,
        bankIndex: c.bankIndex,
        vn0: Math.max(0.002, approachNow),
        maxIndentM: indent,
        emittedEvent: false,
      };
      episodeMap.set(ball.id, ep);
    } else {
      if (approachNow > ep.vn0) ep.vn0 = approachNow;
      if (indent > ep.maxIndentM) ep.maxIndentM = indent;
    }

    if (!ep.emittedEvent && approachNow > 0.0001) {
      ep.emittedEvent = true;
      emitCushionEventIfNeeded(ball, c, ep.vn0, simTime, events, lastCushionEventTime);
    }

    // Physical hardwood rail backing limit (~28% of R ≈ 8.0 mm): prevents tunneling even on >15 m/s extreme strikes
    const maxPhysicalIndent = 0.28 * R;
    if (indent > maxPhysicalIndent) {
      const pushOut = indent - maxPhysicalIndent;
      ball.pos.x += c.nx * pushOut;
      ball.pos.z += c.nz * pushOut;
      indent = maxPhysicalIndent;
      if (vn < 0) {
        const jBack = M * 1.52 * (-vn);
        ball.vel.x += (c.nx * jBack) / M;
        ball.vel.z += (c.nz * jBack) / M;
        vn = ball.vel.x * c.nx + ball.vel.z * c.nz;
      }
    }

    const kappa = c.kappa;
    const vn0 = ep.vn0;
    const deltaDot = -vn; // > 0 compressing, < 0 rebounding

    // Two-layer stiffness scaled by ball mass ratio (referenced to 0.17 kg pool sphere) & spatial jaw compliance `kappa`
    const massScale = M / 0.17;
    const dNap = 0.00046; // 0.46 mm compressible worsted wool baize nap
    const kNap = 1.4e5 * kappa * massScale;
    const kRub = 2.8e7 * kappa * massScale; // Tournament K-66 / Kleber P37 vulcanized rubber (~1.4-2.0 ms contact across 22-32 steps at 16 kHz)

    // Two-regime target normal restitution:
    // - Shallow wool-nap grazing (`vn0 < 0.42 m/s`, e.g. 5°-15° grazing empty shots): wool fiber hysteresis `eNap = 0.54`
    // - Vulcanized rubber core (`vn0 >= 0.50 m/s`): Mathavan speed-dependent rubber `eMain` blended smoothly with `eJaw` via `kappa`
    const rubEngage = Math.min(1, Math.max(0, (vn0 - 0.14) / 0.36));
    const smoothEngage = rubEngage * rubEngage * (3 - 2 * rubEngage);
    const eNap = 0.54;
    const eMain = Math.max(0.60, Math.min(0.90, 0.875 - 0.030 * vn0));
    const eJaw = Math.max(0.32, Math.min(0.54, 0.52 - 0.038 * vn0));
    const jawBlend = Math.min(1, Math.max(0, (1.0 - kappa) / 0.44));
    const eRubberSpatial = eMain * (1 - jawBlend) + eJaw * jawBlend;
    const eTarget = Math.min(
      0.92,
      Math.max(0.30, (eNap * (1 - smoothEngage) + eRubberSpatial * smoothEngage) * restitutionScale)
    );

    const dc = Math.min(indent, dNap);
    const dr = Math.max(0, indent - dNap * 0.70);
    const fElastic = kNap * Math.pow(dc, 1.15) + (dr > 0 ? kRub * Math.pow(dr, 1.5) : 0);
    const alphaFHC = (8 * (1 - eTarget)) / (5 * Math.max(0.25, eTarget) * Math.max(0.03, vn0));
    const Fn = Math.max(0, fElastic * (1 + alphaFHC * deltaDot));
    const dJn = Fn * dt;
    if (dJn <= 0) continue;

    // True 3D contact point on elevated cushion nose (`y_nose ≈ 0.635 * 2R`), depressing slightly under deep rubber load
    const noseDep = Math.min(0.085 * R, dr * 0.35);
    const dyNose = Math.max(-0.8 * R, Math.min(0.45 * R, noseHeight - noseDep - ball.pos.y));
    const sinA = dyNose / R;
    const cosA = Math.sqrt(Math.max(0.2, 1 - sinA * sinA));

    const rCx = -c.nx * cosA * R;
    const rCy = dyNose;
    const rCz = -c.nz * cosA * R;

    const vCx = ball.vel.x + (ball.angVel.y * rCz - ball.angVel.z * rCy);
    const vCy = ball.vel.y + (ball.angVel.z * rCx - ball.angVel.x * rCz);
    const vCz = ball.vel.z + (ball.angVel.x * rCy - ball.angVel.y * rCx);

    // 1. Horizontal cushion-cloth Coulomb friction (drives Running vs Check English & rail-induced gearing sidespin)
    const tx = -c.nz;
    const tz = c.nx;
    const slipH = vCx * tx + vCz * tz;
    const muH = (0.148 + 0.016 * Math.min(4.8, vn0)) * (1 - jawBlend) + 0.20 * jawBlend;
    const effInvH = 1 / M + (R * R) / I;
    const dJtH = -Math.sign(slipH) * Math.min(Math.abs(slipH) / effInvH, muH * dJn);

    // 2. Vertical cushion-face friction opposing vertical surface velocity `vCy`
    const muV = 0.16 * (1 - jawBlend) + 0.10 * jawBlend;
    const effInvV = (cosA * cosA * R * R) / I;
    const dJtV = -Math.sign(vCy) * Math.min(Math.abs(vCy) / effInvV, muV * dJn);

    // 3. Viscoelastic rubber indentation bow-wave plowing drag (proportional to actual rubber indentation `dr`!)
    // At shallow 5°-15° grazing (`dr ≈ 0`), plowing vanishes so wool hysteresis hugs the rail;
    // at 35°-65° medium/hard banks (`dr = 1.2-4.5 mm`), deeper indentation plows tangentially so hard banks rebound steeper!
    const vt = ball.vel.x * tx + ball.vel.z * tz;
    const rubDepthNorm = Math.min(1.5, dr / (0.00068 * (R / 0.028575)));
    const rubGate = Math.min(1, rubDepthNorm / 0.32);
    const obliquity = Math.abs(vt) / Math.max(1e-4, Math.hypot(vn0, vt));
    const plowCoeff =
      (1 - jawBlend) * rubGate * (0.034 + 0.054 * rubDepthNorm) * obliquity;
    const dJplow = -Math.sign(vt) * Math.min(Math.abs(vt) * M * 0.45, plowCoeff * dJn);

    // Apply horizontal linear impulse
    ball.vel.x += (c.nx * dJn + tx * (dJtH + dJplow)) / M;
    ball.vel.z += (c.nz * dJn + tz * (dJtH + dJplow)) / M;

    // Slight realistic rail hop ONLY on violent straight-rail slams (> 6.8 m/s normal speed, never inside pocket jaws!)
    if (!c.isJaw && vn0 > 6.8 && vn > 0 && ball.pos.y <= R + 0.0012 && ball.vel.y <= 0.01) {
      ball.vel.y = Math.min(0.24, (vn0 - 6.8) * 0.06);
    }

    // Apply exact 3D torque about sphere center: `rC x F_cushion`
    // Naturally includes elevated-nose overturning topspin torque `(0, dyNose, 0) x (c.nx * dJn, 0, c.nz * dJn)`!
    const Fcx = c.nx * dJn + tx * dJtH;
    const Fcy = dJtV;
    const Fcz = c.nz * dJn + tz * dJtH;
    ball.angVel.x += (rCy * Fcz - rCz * Fcy) / I;
    ball.angVel.y += (rCz * Fcx - rCx * Fcz) / I;
    ball.angVel.z += (rCx * Fcy - rCy * Fcx) / I;

    // Damping of tangential forward roll inside viscoelastic rubber indentation pocket
    if (dJplow !== 0) {
      const dVtPlow = (dJplow / M) * 1.25;
      ball.angVel.x += (tz * dVtPlow) / R;
      ball.angVel.z += (-tx * dVtPlow) / R;
    }

    // 4. Grounded 2D bottom-slate pinch friction under downward cushion nose vertical load
    if (ball.pos.y <= R + 0.0015 && sinA > 0) {
      const dJnSlate = Math.max(0, dJn * (sinA / cosA) * 0.55 - dJtV * 0.5);
      const bSlipX = ball.vel.x + R * ball.angVel.z;
      const bSlipZ = ball.vel.z - R * ball.angVel.x;
      const bSlip = Math.hypot(bSlipX, bSlipZ);
      if (dJnSlate > 0 && bSlip > 1e-5) {
        const pinchJ = Math.min(bSlip / effInvH, 0.18 * dJnSlate);
        const jpx = -(bSlipX / bSlip) * pinchJ;
        const jpz = -(bSlipZ / bSlip) * pinchJ;
        ball.vel.x += jpx / M;
        ball.vel.z += jpz / M;
        ball.angVel.x += (-R * jpz) / I;
        ball.angVel.z += (R * jpx) / I;
      }
    }

    if (ball.phase !== 'airborne') {
      ball.phase = 'sliding';
    }
  }
}

function emitCushionEventIfNeeded(
  ball: BallState,
  c: CushionContact,
  approachSpeed: number,
  simTime: number,
  events: PhysicsEvent[],
  lastCushionEventTime: Map<number, number>
): void {
  const eventKey = ball.id * 100 + (c.isJaw ? 50 + c.bankIndex : c.bankIndex);
  const prevT = lastCushionEventTime.get(eventKey) ?? -1;
  // Minimum 6 ms re-trigger guard prevents multi-step continuous indentation from double-firing on one bounce,
  // while still recording rapid multi-jaw pocket rattles (~12-35 ms apart) and 0.1 mm/s feather safety touches!
  if (simTime - prevT > 0.006 && approachSpeed > 0.0001) {
    lastCushionEventTime.set(eventKey, simTime);
    events.push({
      time: simTime,
      type: c.isJaw ? 'ball_jaw' : 'ball_cushion',
      ballA: ball.id,
      cushionBankIndex: c.bankIndex,
      impulseSpeed: approachSpeed,
      pos: v3AddScaled(ball.pos, { x: c.nx, y: 0, z: c.nz }, -ball.radius),
    });
  }
}
