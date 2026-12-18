import { CLOTH_PHYSICS } from '../core/equipment';
import { BallState, ClothSpeedPreset, PhysicsEvent, TableBlueprint } from '../core/types';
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
  events: PhysicsEvent[]
): void {
  if (ball.phase === 'potted' || ball.phase === 'stationary') return;

  const R = ball.radius;
  const cloth = CLOTH_PHYSICS[clothSpeed];

  // If falling inside a pocket below the lip, pocket solver handles gravity & basket walls
  if (ball.phase === 'falling_pocket') {
    ball.pos.x += ball.vel.x * dt;
    ball.pos.y += ball.vel.y * dt;
    ball.pos.z += ball.vel.z * dt;
    integrateQuaternion(ball.orientation, ball.angVel, dt);
    return;
  }

  // Airborne phase (jump shot or lip hop)
  if (ball.pos.y > R + 0.0004 || ball.vel.y > 0.02) {
    ball.phase = 'airborne';
    ball.vel.y -= GRAVITY * dt;
    // Slight aerodynamic drag at high speeds
    ball.vel.x *= 1 - 0.05 * dt;
    ball.vel.z *= 1 - 0.05 * dt;

    ball.pos.x += ball.vel.x * dt;
    ball.pos.y += ball.vel.y * dt;
    ball.pos.z += ball.vel.z * dt;
    integrateQuaternion(ball.orientation, ball.angVel, dt);

    // Check landing on flat slate (outside pocket fall holes)
    if (ball.pos.y <= R && !isInsidePocketCutout(ball.pos.x, ball.pos.z, table)) {
      const impactVy = -ball.vel.y;
      ball.pos.y = R;
      if (impactVy > 0.32) {
        ball.vel.y = impactVy * cloth.slateRestitution;
        // Landing friction bite slightly dampens horizontal slip
        ball.vel.x *= 0.96;
        ball.vel.z *= 0.96;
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
    // PURE ROLLING PHASE
    const speed = Math.hypot(ball.vel.x, ball.vel.z);
    if (speed > LINEAR_STOP_EPS) {
      ball.phase = 'rolling';
      const settleBoost = speed < 0.085 ? 1 + 0.16 * (1 - speed / 0.085) : 1.0;
      const rollDecel = cloth.rollingFriction * settleBoost * GRAVITY * dt;
      if (speed <= rollDecel) {
        ball.vel.x = 0;
        ball.vel.z = 0;
        ball.angVel.x = 0;
        ball.angVel.z = 0;
      } else {
        const scale = (speed - rollDecel) / speed;
        ball.vel.x *= scale;
        ball.vel.z *= scale;

        // Snooker directional wool nap drift ("顺毛/逆毛台昵效应"):
        // Nap runs from Baulk (-X) to Top (+X). Rolling against nap (-X) experiences ~12% extra drag;
        // slow cross-table shots gently drift slightly with the nap (+X) & spin coupling!
        if (table.hasDirectionalNap && cloth.napDriftAccel > 0) {
          if (ball.vel.x < -0.02) {
            ball.vel.x += cloth.rollingFriction * GRAVITY * 0.14 * dt;
          }
          // Subtle lateral nap-spin coupling on slow cross-nap shots
          if (speed < 0.85 && Math.abs(ball.vel.z) > 0.04) {
            ball.vel.x += cloth.napDriftAccel * (1 - speed / 0.9) * dt;
          }
        }

        // Maintain exact pure-roll kinematic lock
        ball.angVel.z = -ball.vel.x / R;
        ball.angVel.x = ball.vel.z / R;
      }
    } else {
      ball.vel.x = 0;
      ball.vel.z = 0;
      ball.angVel.x = 0;
      ball.angVel.z = 0;
    }
  }

  // Vertical spin (English omega_y) pivot friction decay on contact patch
  if (Math.abs(ball.angVel.y) > SPIN_STOP_EPS) {
    const spinLoss = cloth.spinDecayRadPerSec2 * dt;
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

  // Check transition to stationary
  const finalSpeed = Math.hypot(ball.vel.x, ball.vel.z);
  if (finalSpeed <= LINEAR_STOP_EPS && Math.abs(ball.angVel.y) <= SPIN_STOP_EPS) {
    ball.vel.x = 0;
    ball.vel.y = 0;
    ball.vel.z = 0;
    ball.angVel.x = 0;
    ball.angVel.y = 0;
    ball.angVel.z = 0;
    ball.phase = 'stationary';
  } else if (finalSpeed <= LINEAR_STOP_EPS && Math.abs(ball.angVel.y) > SPIN_STOP_EPS) {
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
