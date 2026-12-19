import { CLOTH_PHYSICS } from '../core/equipment';
import {
  BallState,
  ClothSpeedPreset,
  HallThemeId,
  PhysicsEvent,
  TableBlueprint,
} from '../core/types';
import { integrateQuaternion, v3Clone } from './vec3';

export const GRAVITY = 9.81; // m/s^2

const SLIP_EPSILON = 0.002; // m/s threshold for sliding -> pure rolling transition
const LINEAR_STOP_EPS = 0.0025; // m/s
const SPIN_STOP_EPS = 0.08; // rad/s

/**
 * Advances a single ball's cloth tribology (sliding friction + swerve/massé torque,
 * pure rolling resistance, Snooker directional baize nap drift, vertical axis spin decay,
 * and airborne gravity / slate bounce) over fixed substep dt (0.0005 s).
 */
export function stepBallClothDynamics(
  ball: BallState,
  dt: number,
  table: TableBlueprint,
  clothSpeed: ClothSpeedPreset,
  simTime: number,
  events: PhysicsEvent[],
  hallTheme: HallThemeId = 'classic_club'
): void {
  if (ball.phase === 'potted' || ball.phase === 'stationary' || ball.phase === 'off_table') {
    return;
  }

  const R = ball.radius;
  const cloth = CLOTH_PHYSICS[clothSpeed];
  const hx = table.playLength * 0.5;
  const hz = table.playWidth * 0.5;
  const noseHeight = table.cushionNoseHeightRatio * (2 * R);
  const railTopY = noseHeight + 0.0115;
  // Exact CAD outer cabinet rail width: hx + 0.045 (cushion back) + 0.134 (hardwood rail) = hx + 0.179 m
  const railOuterX = hx + 0.179;
  const railOuterZ = hz + 0.179;
  const floorY = -table.slateHeight;
  const roomHalfX =
    hallTheme === 'crucible_arena'
      ? hx + 2.69
      : hallTheme === 'modern_studio'
        ? 7.02
        : 6.62;
  const roomHalfZ =
    hallTheme === 'crucible_arena'
      ? hz + 2.59
      : hallTheme === 'modern_studio'
        ? 5.82
        : 5.42;

  // If falling inside a pocket below the lip, pocket solver handles gravity & basket walls
  if (ball.phase === 'falling_pocket') {
    ball.pos.x += ball.vel.x * dt;
    ball.pos.y += ball.vel.y * dt;
    ball.pos.z += ball.vel.z * dt;
    integrateQuaternion(ball.orientation, ball.angVel, dt);
    return;
  }

  const inPocketCutout = isInsidePocketCutout(ball.pos.x, ball.pos.z, table);
  const hoodTopBallCenterY = noseHeight + 0.0185 + R * 0.45;
  // Once center of mass crosses inside circular pocket cutout below the 52mm leather pocket hood crest,
  // rim tipping, back-hood impact & gravity are governed directly by `stepPocketGravityAndCapture`!
  if (inPocketCutout && ball.offTableSince === undefined && ball.pos.y <= hoodTopBallCenterY) {
    ball.pos.x += ball.vel.x * dt;
    ball.pos.y += ball.vel.y * dt;
    ball.pos.z += ball.vel.z * dt;
    integrateQuaternion(ball.orientation, ball.angVel, dt);
    return;
  }
  const overSlate =
    Math.abs(ball.pos.x) <= hx + R * 0.72 && Math.abs(ball.pos.z) <= hz + R * 0.72;
  // A ball can ONLY land on top of the elevated wooden rail deck (`railTopY`) if it is genuinely airborne
  // high enough to have cleared over the cushion nose (`ball.pos.y >= railTopY + R * 0.45`),
  // NEVER teleporting a slate-level (`y ≈ R`) ball inside a pocket throat +45mm upward onto the wooden rail!
  const aboveRailElevation = ball.pos.y >= railTopY + R * 0.45;
  const overRailDeck =
    !overSlate &&
    !inPocketCutout &&
    aboveRailElevation &&
    Math.abs(ball.pos.x) <= railOuterX &&
    Math.abs(ball.pos.z) <= railOuterZ;
  const crossedOutsideCabinet =
    (!inPocketCutout &&
      (Math.abs(ball.pos.x) > railOuterX || Math.abs(ball.pos.z) > railOuterZ)) ||
    (ball.pos.y < -0.025 && !inPocketCutout);

  // 1. Out-of-bounds off-table 3D free-fall, parquet floor bounce, cabinet apron & wall rebound!
  if (ball.offTableSince !== undefined || crossedOutsideCabinet) {
    if (ball.offTableSince === undefined) {
      ball.offTableSince = simTime;
      events.push({
        time: simTime,
        type: 'ball_off_table',
        ballA: ball.id,
        impulseSpeed: Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z),
        pos: v3Clone(ball.pos),
      });
    }

    ball.phase = 'airborne';
    ball.vel.y -= GRAVITY * dt;
    ball.vel.x *= 1 - 0.08 * dt;
    ball.vel.z *= 1 - 0.08 * dt;

    ball.pos.x += ball.vel.x * dt;
    ball.pos.y += ball.vel.y * dt;
    ball.pos.z += ball.vel.z * dt;
    integrateQuaternion(ball.orientation, ball.angVel, dt);

    // Prevent clipping back inside solid table cabinet apron/legs below rail deck
    if (
      ball.pos.y < railTopY + R &&
      Math.abs(ball.pos.x) < railOuterX + R &&
      Math.abs(ball.pos.z) < railOuterZ + R
    ) {
      const dxOut = railOuterX + R - Math.abs(ball.pos.x);
      const dzOut = railOuterZ + R - Math.abs(ball.pos.z);
      if (dxOut < dzOut) {
        const sx = ball.pos.x >= 0 ? 1 : -1;
        ball.pos.x = sx * (railOuterX + R);
        if (ball.vel.x * sx < 0) ball.vel.x = -ball.vel.x * 0.52;
      } else {
        const sz = ball.pos.z >= 0 ? 1 : -1;
        ball.pos.z = sz * (railOuterZ + R);
        if (ball.vel.z * sz < 0) ball.vel.z = -ball.vel.z * 0.52;
      }
    }

    // Parquet hardwood room floor collision & rolling
    if (ball.pos.y <= floorY + R) {
      const impactVy = -ball.vel.y;
      ball.pos.y = floorY + R;
      if (impactVy > 0.24) {
        ball.vel.y = impactVy * 0.56;
        ball.vel.x *= 0.88;
        ball.vel.z *= 0.88;
        events.push({
          time: simTime,
          type: 'ball_floor_bounce',
          ballA: ball.id,
          impulseSpeed: impactVy,
          pos: v3Clone(ball.pos),
        });
      } else {
        ball.vel.y = 0;
        const fSpd = Math.hypot(ball.vel.x, ball.vel.z);
        const fDecel = 0.55 * dt;
        if (fSpd <= fDecel) {
          ball.vel.x = 0;
          ball.vel.z = 0;
          ball.angVel.x = 0;
          ball.angVel.z = 0;
        } else {
          const sc = (fSpd - fDecel) / fSpd;
          ball.vel.x *= sc;
          ball.vel.z *= sc;
          ball.angVel.z = -ball.vel.x / R;
          ball.angVel.x = ball.vel.z / R;
        }
      }
    }

    // Billiard hall wainscoting / baseboard wall rebound (strictly contains ball inside lit room!)
    if (Math.abs(ball.pos.x) >= roomHalfX - R) {
      const sx = ball.pos.x >= 0 ? 1 : -1;
      const imp = Math.abs(ball.vel.x);
      ball.pos.x = sx * (roomHalfX - R);
      if (ball.vel.x * sx > 0) {
        ball.vel.x = -ball.vel.x * 0.55;
        if (imp > 0.14) {
          events.push({
            time: simTime,
            type: 'ball_wall_bounce',
            ballA: ball.id,
            impulseSpeed: imp,
            pos: v3Clone(ball.pos),
          });
        }
      }
    }
    if (Math.abs(ball.pos.z) >= roomHalfZ - R) {
      const sz = ball.pos.z >= 0 ? 1 : -1;
      const imp = Math.abs(ball.vel.z);
      ball.pos.z = sz * (roomHalfZ - R);
      if (ball.vel.z * sz > 0) {
        ball.vel.z = -ball.vel.z * 0.55;
        if (imp > 0.14) {
          events.push({
            time: simTime,
            type: 'ball_wall_bounce',
            ballA: ball.id,
            impulseSpeed: imp,
            pos: v3Clone(ball.pos),
          });
        }
      }
    }

    // Settle promptly (~1.15s after going off-table, right after 2-3 natural floor/wall bounces!)
    const elapsedOff = simTime - ball.offTableSince;
    const totSpd = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
    if (elapsedOff >= 1.15 || (elapsedOff >= 0.55 && totSpd <= LINEAR_STOP_EPS)) {
      ball.phase = 'off_table';
      ball.vel = { x: 0, y: 0, z: 0 };
      ball.angVel = { x: 0, y: 0, z: 0 };
    }
    return;
  }

  // 2. Over Hardwood Rail Deck (y_support = railTopY + R)
  if (overRailDeck) {
    const railBallY = railTopY + R;
    if (ball.pos.y > railBallY + 0.0004 || ball.vel.y > 0.02) {
      ball.phase = 'airborne';
      ball.vel.y -= GRAVITY * dt;
      ball.pos.x += ball.vel.x * dt;
      ball.pos.y += ball.vel.y * dt;
      ball.pos.z += ball.vel.z * dt;
      integrateQuaternion(ball.orientation, ball.angVel, dt);
      if (ball.pos.y <= railBallY) {
        const impactVy = -ball.vel.y;
        ball.pos.y = railBallY;
        if (impactVy > 0.25) {
          ball.vel.y = impactVy * 0.58;
          ball.vel.x *= 0.92;
          ball.vel.z *= 0.92;
          events.push({
            time: simTime,
            type: 'ball_slate_bounce',
            ballA: ball.id,
            impulseSpeed: impactVy,
            pos: v3Clone(ball.pos),
          });
        } else {
          ball.vel.y = 0;
          ball.phase = 'rolling';
        }
      }
      return;
    }

    ball.pos.y = railBallY;
    ball.vel.y = 0;
    const rSpd = Math.hypot(ball.vel.x, ball.vel.z);
    const rDecel = 0.35 * dt;
    if (rSpd <= Math.max(LINEAR_STOP_EPS, rDecel)) {
      // Official WPA/WPBSA rule: a ball coming to rest on top of the wooden rail is off-table!
      ball.offTableSince = simTime;
      ball.phase = 'off_table';
      ball.vel = { x: 0, y: 0, z: 0 };
      ball.angVel = { x: 0, y: 0, z: 0 };
      events.push({
        time: simTime,
        type: 'ball_off_table',
        ballA: ball.id,
        impulseSpeed: 0,
        pos: v3Clone(ball.pos),
      });
      return;
    }
    const sc = (rSpd - rDecel) / rSpd;
    ball.vel.x *= sc;
    ball.vel.z *= sc;
    ball.pos.x += ball.vel.x * dt;
    ball.pos.z += ball.vel.z * dt;
    ball.angVel.z = -ball.vel.x / R;
    ball.angVel.x = ball.vel.z / R;
    integrateQuaternion(ball.orientation, ball.angVel, dt);
    return;
  }

  // 3. Airborne phase over playing surface (jump shot, power-break hop, or cushion crest hop)
  if (ball.pos.y > R + 0.0004 || ball.vel.y > 0.02) {
    ball.phase = 'airborne';
    ball.vel.y -= GRAVITY * dt;

    // 3D Reynolds quadratic aerodynamic drag + Robins-Magnus spin lift force:
    //   F_drag   = -0.5 * rho * C_d * (pi * R^2) * |v| * v
    //   F_Magnus = +0.5 * rho * C_L * (pi * R^2) * R * (omega x v)
    const airSpeed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
    if (airSpeed > 0.05) {
      const area = Math.PI * R * R;
      const rho = 1.204;
      const dragK = (0.5 * rho * 0.47 * area * airSpeed) / ball.mass;
      const magnusK = (0.5 * rho * 0.22 * area * R) / ball.mass;
      const mx = ball.angVel.y * ball.vel.z - ball.angVel.z * ball.vel.y;
      const my = ball.angVel.z * ball.vel.x - ball.angVel.x * ball.vel.z;
      const mz = ball.angVel.x * ball.vel.y - ball.angVel.y * ball.vel.x;
      ball.vel.x += (-dragK * ball.vel.x + magnusK * mx) * dt;
      ball.vel.y += (-dragK * ball.vel.y + magnusK * my) * dt;
      ball.vel.z += (-dragK * ball.vel.z + magnusK * mz) * dt;
    }

    ball.pos.x += ball.vel.x * dt;
    ball.pos.y += ball.vel.y * dt;
    ball.pos.z += ball.vel.z * dt;
    integrateQuaternion(ball.orientation, ball.angVel, dt);

    // Check landing on flat slate (strictly inside playing surface & outside pocket fall holes)
    if (
      ball.pos.y <= R &&
      Math.abs(ball.pos.x) <= hx + R * 0.72 &&
      Math.abs(ball.pos.z) <= hz + R * 0.72 &&
      !isInsidePocketCutout(ball.pos.x, ball.pos.z, table)
    ) {
      const impactVy = -ball.vel.y;
      ball.pos.y = R;
      const eLand = impactVy > 0.32 ? cloth.slateRestitution : 0;
      // Exact 3D Coulomb cloth spin-bite impulse on slate impact (makes draw/side jump shots check & kick realistically on bounce!)
      const JnLand = ball.mass * (1 + eLand) * Math.max(0, impactVy);
      const landSlipX = ball.vel.x + R * ball.angVel.z;
      const landSlipZ = ball.vel.z - R * ball.angVel.x;
      const landSlip = Math.hypot(landSlipX, landSlipZ);
      if (JnLand > 0 && landSlip > 1e-5) {
        const effInvM = 3.5 / ball.mass;
        const JtLand = Math.min(landSlip / effInvM, cloth.slidingFriction * JnLand);
        const jtx = -(landSlipX / landSlip) * JtLand;
        const jtz = -(landSlipZ / landSlip) * JtLand;
        ball.vel.x += jtx / ball.mass;
        ball.vel.z += jtz / ball.mass;
        const invI = 1 / (0.4 * ball.mass * R * R);
        // rBottom = (0, -R, 0) => rBottom x Jt = (-R * jtz, 0, +R * jtx)
        ball.angVel.x += (-R * jtz) * invI;
        ball.angVel.z += (R * jtx) * invI;
      }
      if (impactVy > 0.32) {
        ball.vel.y = impactVy * cloth.slateRestitution;
        events.push({
          time: simTime,
          type: 'ball_slate_bounce',
          ballA: ball.id,
          impulseSpeed: impactVy,
          pos: v3Clone(ball.pos),
        });
      } else {
        ball.vel.y = 0;
        ball.phase = 'sliding';
      }
    }
    return;
  }

  // On flat slate surface (y == R)
  ball.pos.y = R;
  ball.vel.y = 0;

  const prevVx = ball.vel.x;
  const prevVz = ball.vel.z;

  // Contact point velocity on cloth: v_slip = v_horiz + omega x (0, -R, 0)
  // As derived: omega x (0, -R, 0) = (+R * omega_z, 0, -R * omega_x)
  const slipX = ball.vel.x + R * ball.angVel.z;
  const slipZ = ball.vel.z - R * ball.angVel.x;
  const slipSpeed = Math.hypot(slipX, slipZ);
  const onActiveBevel = isOnActivePocketBevel(
    ball.pos.x,
    ball.pos.z,
    table,
    cloth.rollingFriction
  );

  if (slipSpeed > SLIP_EPSILON) {
    // SLIDING PHASE (includes draw, stun, overspin follow, and curved swerve/massé!)
    ball.phase = 'sliding';
    const ux = slipX / slipSpeed;
    const uz = slipZ / slipSpeed;

    // Sliding friction force F = -mu_s * M * g * u_slip
    // Note: change in v_slip over dt is -(7/2) * mu_s * g * dt * u_slip
    const muS = cloth.slidingFriction;
    const maxSlipDelta = 3.5 * muS * GRAVITY * dt;

    // Clamp effective dt fraction so we never overshoot zero slip into reverse oscillation
    const effDt = slipSpeed < maxSlipDelta ? dt * (slipSpeed / maxSlipDelta) : dt;

    const linAccel = muS * GRAVITY;
    ball.vel.x -= linAccel * ux * effDt;
    ball.vel.z -= linAccel * uz * effDt;

    // Aerodynamic quadratic drag F_air = 0.5 * rho * C_d * (pi * R^2) * v^2 during high-speed sliding
    const linSpd = Math.hypot(ball.vel.x, ball.vel.z);
    if (linSpd > 0.25) {
      const airDecel = ((0.5 * 1.204 * 0.47 * Math.PI * R * R) / ball.mass) * linSpd * linSpd * effDt;
      const airScale = Math.max(0, (linSpd - airDecel) / linSpd);
      ball.vel.x *= airScale;
      ball.vel.z *= airScale;
    }

    // Torque tau = (0, -R, 0) x F = (0, -R, 0) x (-M*linAccel*ux, 0, -M*linAccel*uz)
    // tau_x = (-R)*(-F_z) - 0 = +R * M * linAccel * uz  => d(omega_x)/dt = +(5 / 2R) * linAccel * uz
    // tau_z = 0 - (-R)*(-F_x) = -R * M * linAccel * ux  => d(omega_z)/dt = -(5 / 2R) * linAccel * ux
    const angFactor = (2.5 * linAccel) / R;
    ball.angVel.x += angFactor * uz * effDt;
    ball.angVel.z -= angFactor * ux * effDt;

    if (effDt < dt) {
      // Exact lock into pure rolling for remaining time
      ball.angVel.z = -ball.vel.x / R;
      ball.angVel.x = ball.vel.z / R;
      ball.phase = 'rolling';
    }
  } else {
    // PURE ROLLING PHASE (Mathavan, Jackson & Parkin 2010; Witters & Duymelinck 1986):
    // Composite tribological deceleration:
    //   -dv/dt = mu_r(theta_nap, v) * g + k_air * v^2
    // where:
    //   1) Primary hysteretic wool indentation loss is velocity-independent (p = 0) across [0.10, 3.5] m/s;
    //   2) Low-speed viscoelastic fiber-dwell creep smoothly increases mu_r by up to +20% below 0.10 m/s;
    //   3) High-speed aerodynamic drag adds exact Reynolds quadratic resistance k_air * v^2 (with m_eff = 7/5 M);
    //   4) Directional Snooker wool nap (Strachan 6811, brushed -X -> +X) modulates mu_r isotropically by ±6.5%.
    const speed = Math.hypot(ball.vel.x, ball.vel.z);
    if (speed > LINEAR_STOP_EPS || (onActiveBevel && speed > 1e-7)) {
      ball.phase = 'rolling';
      const creepRatio = !onActiveBevel && speed < 0.1 ? 1 - speed / 0.1 : 0;
      const dwellCreepBoost = 1 + 0.2 * creepRatio * creepRatio;
      const napAnisotropy =
        table.hasDirectionalNap && cloth.napDriftAccel > 0
          ? 1 - 0.065 * (ball.vel.x / speed)
          : 1.0;
      const kAirRolling = (5 * 1.204 * 0.47 * Math.PI * R * R) / (14 * ball.mass);
      const rollDecel =
        (cloth.rollingFriction * napAnisotropy * dwellCreepBoost * GRAVITY +
          kAirRolling * speed * speed) *
        dt;
      if (speed <= rollDecel) {
        ball.vel.x = 0;
        ball.vel.z = 0;
        ball.angVel.x = 0;
        ball.angVel.z = 0;
      } else {
        const scale = (speed - rollDecel) / speed;
        ball.vel.x *= scale;
        ball.vel.z *= scale;

        // Subtle lateral nap-grain drift on slow cross-nap Snooker shots (v < 0.85 m/s)
        if (table.hasDirectionalNap && cloth.napDriftAccel > 0) {
          if (speed < 0.85 && Math.abs(ball.vel.z) > 0.04) {
            ball.vel.x += cloth.napDriftAccel * (1 - speed / 0.9) * dt;
          }
        }

        // Maintain exact pure-roll kinematic lock
        ball.angVel.z = -ball.vel.x / R;
        ball.angVel.x = ball.vel.z / R;
      }
    } else if (!onActiveBevel) {
      ball.vel.x = 0;
      ball.vel.z = 0;
      ball.angVel.x = 0;
      ball.angVel.z = 0;
    }
  }

  // Vertical spin (English omega_y) Contensou coupled sliding-pivoting contact-patch decay + high-RPM air skin drag:
  // When fast-sliding (slipSpeed >> patchRadius * |omega_y|), linear sliding dominates the 2D Coulomb patch integral,
  // preserving crisp side-spin bite on long-table stun shots; once rolling or stationary, full pivot friction engages.
  if (Math.abs(ball.angVel.y) > SPIN_STOP_EPS) {
    const contensouCoupling = 0.36 + 0.64 / Math.sqrt(1 + (slipSpeed / 0.16) * (slipSpeed / 0.16));
    const airSpinDrag = 0.00045 * Math.abs(ball.angVel.y) * Math.abs(ball.angVel.y);
    const spinLoss = (cloth.spinDecayRadPerSec2 * contensouCoupling + airSpinDrag) * dt;
    if (Math.abs(ball.angVel.y) <= spinLoss) {
      ball.angVel.y = 0;
    } else {
      ball.angVel.y -= Math.sign(ball.angVel.y) * spinLoss;
    }
  } else {
    ball.angVel.y = 0;
  }

  // Trapezoidal position integration & 3D orientation quaternion
  ball.pos.x += 0.5 * (prevVx + ball.vel.x) * dt;
  ball.pos.z += 0.5 * (prevVz + ball.vel.z) * dt;
  integrateQuaternion(ball.orientation, ball.angVel, dt);

  // Check transition to stationary (never freeze on an active downhill pocket entrance bevel!)
  const finalSpeed = Math.hypot(ball.vel.x, ball.vel.z);
  if (!onActiveBevel && finalSpeed <= LINEAR_STOP_EPS && Math.abs(ball.angVel.y) <= SPIN_STOP_EPS) {
    ball.vel.x = 0;
    ball.vel.y = 0;
    ball.vel.z = 0;
    ball.angVel.x = 0;
    ball.angVel.y = 0;
    ball.angVel.z = 0;
    ball.phase = 'stationary';
  } else if (
    !onActiveBevel &&
    finalSpeed <= LINEAR_STOP_EPS &&
    Math.abs(ball.angVel.y) > SPIN_STOP_EPS
  ) {
    ball.phase = 'spinning';
  }
}

export function isInsidePocketCutout(x: number, z: number, table: TableBlueprint): boolean {
  if (!table.hasPockets) return false;
  for (let i = 0; i < table.pockets.length; i++) {
    const p = table.pockets[i];
    const dx = x - p.fallCenterX;
    const dz = z - p.fallCenterZ;
    if (dx * dx + dz * dz < p.fallRadius * p.fallRadius) {
      return true;
    }
  }
  return false;
}

export function isOnActivePocketBevel(
  x: number,
  z: number,
  table: TableBlueprint,
  rollingFriction: number
): boolean {
  if (!table.hasPockets) return false;
  const bevelWidth = 0.014;
  const minBevelT = (rollingFriction * 1.18) / 0.115;
  for (let i = 0; i < table.pockets.length; i++) {
    const p = table.pockets[i];
    const dist = Math.hypot(x - p.fallCenterX, z - p.fallCenterZ);
    if (dist >= p.fallRadius && dist < p.fallRadius + bevelWidth) {
      const bevelT = 1 - (dist - p.fallRadius) / bevelWidth;
      if (bevelT > minBevelT) return true;
    }
  }
  return false;
}
