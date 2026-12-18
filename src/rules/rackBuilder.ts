import { createBallSpecsForDiscipline } from '../core/tables';
import { BallState, BallVisualSpec, DisciplineId, TableBlueprint, Vec2 } from '../core/types';
import { quatIdentity } from '../physics/vec3';

export function makeBallFromSpec(
  spec: BallVisualSpec,
  x: number,
  z: number,
  table: TableBlueprint,
  seedAngle = 0
): BallState {
  const R = table.ballDiameter / 2;
  // Give numbered balls a slight natural orientation so numbers look authentic on cloth
  const half = seedAngle * 0.5;
  const axisNorm = Math.hypot(0.3, 0.9, 0.2);
  const sinHalf = Math.sin(half) / axisNorm;
  return {
    id: spec.id,
    radius: R,
    mass: table.ballMass,
    pos: { x, y: R, z },
    vel: { x: 0, y: 0, z: 0 },
    angVel: { x: 0, y: 0, z: 0 },
    orientation:
      seedAngle === 0
        ? quatIdentity()
        : {
            x: sinHalf * 0.3,
            y: sinHalf * 0.9,
            z: sinHalf * 0.2,
            w: Math.cos(half),
          },
    phase: 'stationary',
    pottedPocketId: null,
    spec,
  };
}

/**
 * Official WPBSA Snooker Color Spot Coordinates on a given Snooker table blueprint.
 * Note "God Bless You" facing +X from Baulk (-X):
 * Left (-Z) = Green (23), Center (0) = Brown (24), Right (+Z) = Yellow (22)!
 */
export function getSnookerColorSpots(table: TableBlueprint): Record<number, Vec2> {
  const baulkX = table.headStringX;
  const rD = table.dZoneRadius;
  const halfL = table.playLength / 2;
  return {
    22: { x: baulkX, z: +rD }, // Yellow (2) - Right of D
    23: { x: baulkX, z: -rD }, // Green (3) - Left of D
    24: { x: baulkX, z: 0 }, // Brown (4) - Center of Baulk line
    25: { x: 0, z: 0 }, // Blue (5) - Exact table center
    26: { x: table.playLength * 0.25, z: 0 }, // Pink (6) - Pyramid spot halfway center->top
    27: { x: halfL - 0.324, z: 0 }, // Black (7) - 324 mm from top cushion
  };
}

/**
 * Builds the official opening rack for any supported cue-sport discipline.
 */
export function buildOpeningRack(
  discipline: DisciplineId,
  table: TableBlueprint,
  deterministicSeed = 42,
  breaker: 0 | 1 = 0
): BallState[] {
  const specs = createBallSpecsForDiscipline(discipline);
  const byId = new Map<number, BallVisualSpec>(specs.map((s) => [s.id, s]));
  const D = table.ballDiameter;
  // Tournament Magic-Rack tight contact (~4 microns, ±1 micron micro-variance):
  // eliminates loose-rack energy loss while avoiding degenerate zero-norm vectors.
  const gap = 0.000004;
  const rowStepX = (D + gap) * (Math.sqrt(3) / 2);
  const colStepZ = D + gap;

  let rng = deterministicSeed >>> 0;
  const nextJitter = () => {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    return ((rng / 0xffffffff) * 2 - 1) * 0.000001;
  };

  const balls: BallState[] = [];

  switch (discipline) {
    case 'heyball':
    case 'american8': {
      // Cue ball behind head string
      balls.push(makeBallFromSpec(byId.get(0)!, table.headStringX - 0.16, 0, table, 0));

      // Official 15-ball triangle:
      // Row 0: [1]
      // Row 1: [9, 2]
      // Row 2: [3, 8, 10] (8-ball strictly in center!)
      // Row 3: [11, 4, 12, 5]
      // Row 4: [6, 13, 7, 14, 15] (bottom corners: 6=solid, 15=stripe -> one solid, one stripe!)
      const triangleOrder = [
        [1],
        [9, 2],
        [3, 8, 10],
        [11, 4, 12, 5],
        [6, 13, 7, 14, 15],
      ];

      for (let r = 0; r < 5; r++) {
        const row = triangleOrder[r];
        const x = table.footSpotX + r * rowStepX;
        for (let c = 0; c < row.length; c++) {
          const z = (c - r * 0.5) * colStepZ;
          const id = row[c];
          balls.push(
            makeBallFromSpec(
              byId.get(id)!,
              x + nextJitter(),
              z + nextJitter(),
              table,
              id * 0.7
            )
          );
        }
      }
      return balls;
    }

    case 'american9': {
      balls.push(makeBallFromSpec(byId.get(0)!, table.headStringX - 0.16, 0, table, 0));

      // Official 9-ball diamond:
      // r=0: [1] (on foot spot)
      // r=1: [2, 3]
      // r=2: [4, 9, 5] (9-ball strictly in center!)
      // r=3: [6, 7]
      // r=4: [8]
      const diamondRows: Array<{ ids: number[]; width: number }> = [
        { ids: [1], width: 1 },
        { ids: [2, 3], width: 2 },
        { ids: [4, 9, 5], width: 3 },
        { ids: [6, 7], width: 2 },
        { ids: [8], width: 1 },
      ];

      for (let r = 0; r < diamondRows.length; r++) {
        const { ids, width } = diamondRows[r];
        const x = table.footSpotX + r * rowStepX;
        for (let c = 0; c < width; c++) {
          const z = (c - (width - 1) * 0.5) * colStepZ;
          const id = ids[c];
          balls.push(
            makeBallFromSpec(
              byId.get(id)!,
              x + nextJitter(),
              z + nextJitter(),
              table,
              id * 0.65
            )
          );
        }
      }
      return balls;
    }

    case 'snooker15':
    case 'snooker6': {
      const spots = getSnookerColorSpots(table);
      // Cue ball inside D-zone (slightly right-center of D, classic break-off spot)
      balls.push(
        makeBallFromSpec(
          byId.get(0)!,
          table.headStringX - table.dZoneRadius * 0.42,
          table.dZoneRadius * 0.48,
          table,
          0
        )
      );

      // 6 Colors on official spots
      for (const cid of [22, 23, 24, 25, 26, 27]) {
        const sp = spots[cid];
        balls.push(makeBallFromSpec(byId.get(cid)!, sp.x, sp.z, table, 0));
      }

      // Reds triangle just behind Pink (not touching Pink: ~2.0 mm clearance)
      const pinkSpot = spots[26];
      const apexX = pinkSpot.x + D + 0.0022;
      const numRows = discipline === 'snooker15' ? 5 : 3;
      let redId = 1;
      for (let r = 0; r < numRows; r++) {
        const x = apexX + r * rowStepX;
        for (let c = 0; c <= r; c++) {
          const z = (c - r * 0.5) * colStepZ;
          balls.push(
            makeBallFromSpec(byId.get(redId)!, x + nextJitter(), z + nextJitter(), table, 0)
          );
          redId++;
        }
      }
      return balls;
    }

    case 'pyramid': {
      // Burgundy striker ball behind head string
      balls.push(makeBallFromSpec(byId.get(0)!, table.headStringX - 0.14, 0, table, 0));

      let id = 1;
      for (let r = 0; r < 5; r++) {
        const x = table.footSpotX + r * rowStepX;
        for (let c = 0; c <= r; c++) {
          const z = (c - r * 0.5) * colStepZ;
          balls.push(
            makeBallFromSpec(byId.get(id)!, x + nextJitter(), z + nextJitter(), table, id * 0.5)
          );
          id++;
        }
      }
      return balls;
    }

    case 'carom3':
    case 'carom1': {
      // Official UMB Article 12 opening position:
      // - Red (#2) on foot spot
      // - Non-breaker (partner) cue ball on head spot (z = 0)
      // - Breaker cue ball on head string 182.5 mm (+Z) beside partner's ball
      const whiteZ = breaker === 0 ? 0.1825 : 0;
      const yellowZ = breaker === 1 ? 0.1825 : 0;
      balls.push(makeBallFromSpec(byId.get(0)!, table.headStringX, whiteZ, table, 0));
      balls.push(makeBallFromSpec(byId.get(1)!, table.headStringX, yellowZ, table, 0));
      balls.push(makeBallFromSpec(byId.get(2)!, table.footSpotX, 0, table, 0));
      return balls;
    }
  }
}
