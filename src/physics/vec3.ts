import { Quat, Vec3 } from '../core/types';

export function v3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function v3Clone(a: Vec3): Vec3 {
  return { x: a.x, y: a.y, z: a.z };
}

export function v3Add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function v3Sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function v3Scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function v3AddScaled(a: Vec3, b: Vec3, s: number): Vec3 {
  return { x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s };
}

export function v3Dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function v3Cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function v3LenSq(a: Vec3): number {
  return a.x * a.x + a.y * a.y + a.z * a.z;
}

export function v3Len(a: Vec3): number {
  return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
}

export function v3LenXZ(a: Vec3): number {
  return Math.hypot(a.x, a.z);
}

export function v3Normalize(a: Vec3): Vec3 {
  const len = v3Len(a);
  if (len < 1e-12) return { x: 0, y: 0, z: 0 };
  const inv = 1 / len;
  return { x: a.x * inv, y: a.y * inv, z: a.z * inv };
}

export function quatIdentity(): Quat {
  return { x: 0, y: 0, z: 0, w: 1 };
}

export function quatClone(q: Quat): Quat {
  return { x: q.x, y: q.y, z: q.z, w: q.w };
}

/**
 * Integrates sphere orientation quaternion q over dt under world-space angular velocity omega (rad/s):
 * dq/dt = 0.5 * (omega_x i + omega_y j + omega_z k) * q
 */
export function integrateQuaternion(q: Quat, omega: Vec3, dt: number): void {
  const wx = omega.x;
  const wy = omega.y;
  const wz = omega.z;
  const wMag = Math.sqrt(wx * wx + wy * wy + wz * wz);
  if (wMag < 1e-8) return;

  const halfAngle = 0.5 * wMag * dt;
  const s = Math.sin(halfAngle) / wMag;
  const dqW = Math.cos(halfAngle);
  const dqX = wx * s;
  const dqY = wy * s;
  const dqZ = wz * s;

  // q_new = dq * q
  const nx = dqW * q.x + dqX * q.w + dqY * q.z - dqZ * q.y;
  const ny = dqW * q.y - dqX * q.z + dqY * q.w + dqZ * q.x;
  const nz = dqW * q.z + dqX * q.y - dqY * q.x + dqZ * q.w;
  const nw = dqW * q.w - dqX * q.x - dqY * q.y - dqZ * q.z;

  const norm = Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw) || 1;
  const inv = 1 / norm;
  q.x = nx * inv;
  q.y = ny * inv;
  q.z = nz * inv;
  q.w = nw * inv;
}
