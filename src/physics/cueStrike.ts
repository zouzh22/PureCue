import { CLOTH_PHYSICS, TIP_PHYSICS } from '../core/equipment';
import { BallState, ClothSpeedPreset, CueSpec, StrikeInput, Vec3 } from '../core/types';
import { v3, v3Add, v3Cross, v3Len, v3Normalize, v3Scale } from './vec3';

export interface StrikeResult {
  isMiscue: boolean;
  squirtAngleRad: number;
  initialSpeedMs: number;
  initialSpinRpm: number;
  contactPointWorld: Vec3;
}

const OZ_TO_KG = 0.0283495231;

/**
 * Computes 3D rigid-body cue-tip impact using Marlow (1994) & Alciatore coupled
 * impulse-momentum equations, including shaft end-mass squirt deflection,
 * 3D elevated massé spin axis, jump-shot slate rebound, and chalk-dependent miscue threshold.
 */
export function applyCueStrike(
  ball: BallState,
  strike: StrikeInput,
  cue: CueSpec,
  clothSpeed: ClothSpeedPreset
): StrikeResult {
  const R = ball.radius;
  const M = ball.mass;
  const I = 0.4 * M * R * R; // Solid uniform phenolic sphere I = 2/5 M R^2
  const mCue = Math.max(0.22, cue.massOz * OZ_TO_KG + (cue.hasExtension ? 0.14 : 0));

  const tipProfile = TIP_PHYSICS[cue.tipHardness];
  const clothProfile = CLOTH_PHYSICS[clothSpeed];

  const psi = strike.aimAzimuthRad + (strike.strokeAngleErrorRad ?? 0);
  // Even a "level" human cue bridge clearing a 48mm rail cap has ~1.8° natural inclination when applying side English,
  // producing authentic slow-shot Swerve-vs-Squirt speed crossover while keeping center/pure-follow/pure-draw 100.000% straight!
  const naturalMinElevDeg = Math.abs(strike.tipOffsetX) > 1e-4 ? 1.8 : 0;
  const elevRad =
    Math.max(naturalMinElevDeg, Math.min(82, strike.elevationDeg)) * (Math.PI / 180);

  // Horizontal forward & shooter's-right orthonormal basis
  const fh = v3(Math.cos(psi), 0, Math.sin(psi));
  const right = v3(-Math.sin(psi), 0, Math.cos(psi)); // fh x (0,1,0)

  // Cue shaft forward-downward strike vector d_cue, and local cue-up axis u_cue
  const cosE = Math.cos(elevRad);
  const sinE = Math.sin(elevRad);
  const dCue = v3(cosE * fh.x, -sinE, cosE * fh.z);
  const uCue = v3(sinE * fh.x, cosE, sinE * fh.z);

  // Clamp normalized tip offset inside unit circle
  let ux = strike.tipOffsetX;
  let uy = strike.tipOffsetY;
  const uMag = Math.hypot(ux, uy);
  if (uMag > 1) {
    ux /= uMag;
    uy /= uMag;
  }

  // Physical offset in meters (up to 0.70 * R across the [-1, 1] spin reticle so 100%-chalked leather playing tips never miscue!)
  const maxPhysicalRatio = 0.7;
  const a = ux * maxPhysicalRatio * R; // lateral offset (+right, -left)
  const b = uy * maxPhysicalRatio * R; // cue-up offset (+top/follow, -bottom/draw)
  const offsetRatio = Math.hypot(a, b) / R;

  // Effective safe miscue limit depends on tip hardness, chalk level, and tip-to-ball curvature ratio
  const tipRadiusM = Math.max(0.0042, Math.min(0.0075, (cue.tipDiameterMm || 12.5) * 0.0005));
  const tipCurvatureBonus = 0.96 + 0.08 * ((tipRadiusM - 0.00475) / 0.00225);
  const chalkFactor = 0.56 + 0.44 * Math.max(0, Math.min(1, cue.chalkLevel));
  const safeLimit = tipProfile.maxSafeOffsetRatio * chalkFactor * tipCurvatureBonus;
  const isMiscue = offsetRatio > safeLimit + 1e-4;

  const c = Math.sqrt(Math.max(0.05 * R * R, R * R - a * a - b * b));

  // Vector from ball center to contact point on sphere surface (clamped above slate clearance)
  const rawImpactY = a * right.y + b * uCue.y - c * dCue.y;
  const rImpact = v3(
    a * right.x + b * uCue.x - c * dCue.x,
    Math.max(-R + tipRadiusM * 0.75, rawImpactY),
    a * right.z + b * uCue.z - c * dCue.z
  );
  const contactPointWorld = v3Add(ball.pos, rImpact);

  const vCue = Math.max(0.05, Math.min(14.0, strike.cueSpeedMs));

  if (isMiscue) {
    // Miscue slip: severe loss of forward impulse, erratic lateral deflection & weak pop
    const miscueSign = ux >= 0 ? -1 : 1;
    const squirtRad = miscueSign * (0.09 + 0.05 * offsetRatio);
    const cosS = Math.cos(squirtRad);
    const sinS = Math.sin(squirtRad);
    const slipSpeed = vCue * 0.26;
    ball.vel.x = slipSpeed * (fh.x * cosS - fh.z * sinS);
    ball.vel.z = slipSpeed * (fh.x * sinS + fh.z * cosS);
    ball.vel.y = uy < -0.3 ? Math.min(0.9, vCue * 0.16) : 0;
    ball.angVel = v3Scale(v3Cross(rImpact, dCue), (M * slipSpeed * 0.35) / I);
    ball.phase = ball.vel.y > 0.08 ? 'airborne' : 'sliding';

    return {
      isMiscue: true,
      squirtAngleRad: squirtRad,
      initialSpeedMs: v3Len(ball.vel),
      initialSpinRpm: (v3Len(ball.angVel) * 60) / (2 * Math.PI),
      contactPointWorld,
    };
  }

  // Alciatore end-mass squirt deflection angle:
  // Right English (a > 0) squirts cue ball slightly LEFT (-right)
  // Full offset (a/R = 0.70) on classic ash (factor 1.0) -> ~2.15 deg (0.0375 rad)
  const kEndMass = 0.0535;
  const squirtAngleRad = -cue.shaftDeflectionFactor * kEndMass * (a / R) * cosE;

  // Coupled rigid-body normal/grip impulse magnitude (Marlow Eq. 4.18)
  const eTip = tipProfile.restitution;
  const effInvMass = 1 / M + 1 / mCue + (a * a + b * b) / I;
  const Jmag = ((1 + eTip) * vCue) / effInvMass;

  // Apply squirt angle to horizontal component of impulse direction
  const cosSq = Math.cos(squirtAngleRad);
  const sinSq = Math.sin(squirtAngleRad);
  // Rotate fh around +Y by -squirtAngleRad? Note: right = (-sin psi, 0, cos psi).
  // fh * cos(sq) + right * sin(sq): when sq < 0 (Right English), moves toward -right (LEFT)!
  const impulseDir = v3Normalize(
    v3(
      cosE * (fh.x * cosSq + right.x * sinSq),
      -sinE,
      cosE * (fh.z * cosSq + right.z * sinSq)
    )
  );

  const J = v3Scale(impulseDir, Jmag);

  // Linear velocity from impulse: v = J / M
  const vx = J.x / M;
  let vy = J.y / M; // negative (downward into slate) when elevated
  const vz = J.z / M;

  // Slate normal reaction during elevated strike:
  // Shallow elevations (< 10 deg) or gentle strokes have downward velocity absorbed by slate compression;
  // Steeper jump/massé strokes rebound off the slate when elastic rebound exceeds gravitational settling.
  const downwardSpeed = -vy;
  if (elevRad > 0.14 && downwardSpeed > 0.45) {
    // Lighter jump cues and harder tips rebound far more efficiently without double-hit trapping
    const cueJumpAdvantage = mCue < 0.36 ? 1.15 : 0.88;
    const tipJumpAdvantage = 0.65 + 0.48 * tipProfile.restitution;
    const reboundSpeed =
      downwardSpeed * clothProfile.slateRestitution * cueJumpAdvantage * tipJumpAdvantage - 0.22;
    vy = reboundSpeed > 0.18 ? reboundSpeed : 0;
  } else {
    vy = 0;
  }

  ball.vel.x = vx;
  ball.vel.y = vy;
  ball.vel.z = vz;

  // Angular impulse: L = r_impact x J_axial -> omega = (r_impact x J_axial) / I
  // Strictly bounded <= 1.0 (kinematic no-slip angular impulse ceiling) so energy is never super-elastic!
  const spinGrip = Math.min(1.0, 0.84 + 0.2 * tipProfile.friction * chalkFactor);
  const Jspin = v3Scale(dCue, Jmag * spinGrip);
  const angularMomentum = v3Cross(rImpact, Jspin);
  ball.angVel.x = angularMomentum.x / I;
  ball.angVel.y = angularMomentum.y / I;
  ball.angVel.z = angularMomentum.z / I;

  ball.phase = vy > 0.05 ? 'airborne' : 'sliding';

  return {
    isMiscue: false,
    squirtAngleRad,
    initialSpeedMs: v3Len(ball.vel),
    initialSpinRpm: (v3Len(ball.angVel) * 60) / (2 * Math.PI),
    contactPointWorld,
  };
}
