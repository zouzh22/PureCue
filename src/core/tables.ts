import {
  BallVisualSpec,
  CushionArc2D,
  CushionSegment2D,
  DisciplineId,
  PocketJawStyle,
  PocketSpec,
  TableBlueprint,
} from './types';

interface RawTableSpec {
  id: string;
  nameZh: string;
  nameEn: string;
  playLength: number;
  playWidth: number;
  slateHeight: number;
  ballDiameter: number;
  ballMass: number;
  cushionNoseHeightRatio: number;
  jawStyle: PocketJawStyle;
  hasPockets: boolean;
  headStringRatio: number; // fraction from head cushion (-L/2)
  footSpotRatio: number; // fraction from foot cushion (+L/2)
  dZoneRadius: number;
  hasDirectionalNap: boolean;
  baseCornerMouth: number;
  baseMiddleMouth: number;
  cornerJawRadius: number;
  middleJawRadius: number;
  cornerShelfDepth: number;
  middleShelfDepth: number;
}

const RAW_SPECS: Record<string, RawTableSpec> = {
  heyball_9ft: {
    id: 'heyball_9ft',
    nameZh: '中式八球标准 9 尺赛台 (CBSA 弧形紧袋口)',
    nameEn: 'Chinese 8-Ball 9ft Tournament Table (CBSA)',
    playLength: 2.54,
    playWidth: 1.27,
    slateHeight: 0.78,
    ballDiameter: 0.05715,
    ballMass: 0.17,
    cushionNoseHeightRatio: 0.635,
    jawStyle: 'rounded_snooker',
    hasPockets: true,
    headStringRatio: 0.25,
    footSpotRatio: 0.25,
    dZoneRadius: 0,
    hasDirectionalNap: false,
    baseCornerMouth: 0.085,
    baseMiddleMouth: 0.092,
    cornerJawRadius: 0.04,
    middleJawRadius: 0.034,
    cornerShelfDepth: 0.034,
    middleShelfDepth: 0.02,
  },
  american_9ft: {
    id: 'american_9ft',
    nameZh: '美式普尔标准 9 尺赛台 (WPA 折角袋口)',
    nameEn: 'American 9ft Pro-Cut Pool Table (WPA)',
    playLength: 2.54,
    playWidth: 1.27,
    slateHeight: 0.77,
    ballDiameter: 0.05715,
    ballMass: 0.17,
    cushionNoseHeightRatio: 0.635,
    jawStyle: 'angled_pool',
    hasPockets: true,
    headStringRatio: 0.25,
    footSpotRatio: 0.25,
    dZoneRadius: 0,
    hasDirectionalNap: false,
    baseCornerMouth: 0.112,
    baseMiddleMouth: 0.124,
    cornerJawRadius: 0.006,
    middleJawRadius: 0.006,
    cornerShelfDepth: 0.026,
    middleShelfDepth: 0.014,
  },
  snooker_12ft: {
    id: 'snooker_12ft',
    nameZh: '英式斯诺克 12 尺锦标赛台 (WPBSA 定向顺毛台昵)',
    nameEn: 'WPBSA 12ft Championship Snooker Table',
    playLength: 3.569,
    playWidth: 1.778,
    slateHeight: 0.86,
    ballDiameter: 0.0525,
    ballMass: 0.142,
    cushionNoseHeightRatio: 0.628,
    jawStyle: 'rounded_snooker',
    hasPockets: true,
    headStringRatio: 0.737 / 3.569, // Official 29 inches (737 mm) from baulk cushion
    footSpotRatio: 0.324 / 3.569, // Black spot: 324 mm from top cushion; Pyramid spot handled in rack
    dZoneRadius: 0.292, // Official 11.5 inches (292 mm) D radius
    hasDirectionalNap: true,
    baseCornerMouth: 0.085,
    baseMiddleMouth: 0.091,
    cornerJawRadius: 0.044,
    middleJawRadius: 0.036,
    cornerShelfDepth: 0.036,
    middleShelfDepth: 0.02,
  },
  pyramid_12ft: {
    id: 'pyramid_12ft',
    nameZh: '俄式金字塔 12 尺重球极紧袋赛台 (68mm 重球 / 73mm 窄袋)',
    nameEn: 'ICP 12ft Russian Pyramid Table (68mm Balls)',
    playLength: 3.56,
    playWidth: 1.78,
    slateHeight: 0.83,
    ballDiameter: 0.068,
    ballMass: 0.28,
    cushionNoseHeightRatio: 0.632,
    jawStyle: 'tight_pyramid',
    hasPockets: true,
    headStringRatio: 0.25,
    footSpotRatio: 0.25,
    dZoneRadius: 0,
    hasDirectionalNap: false,
    baseCornerMouth: 0.073, // Only ~5mm wider than 68mm ball!
    baseMiddleMouth: 0.083,
    cornerJawRadius: 0.008,
    middleJawRadius: 0.008,
    cornerShelfDepth: 0.028,
    middleShelfDepth: 0.016,
  },
  carom_10ft: {
    id: 'carom_10ft',
    nameZh: '开伦无袋 10 尺恒温加热国际赛台 (UMB)',
    nameEn: 'UMB 10ft Heated Pocketless Carom Table',
    playLength: 2.84,
    playWidth: 1.42,
    slateHeight: 0.77,
    ballDiameter: 0.0615,
    ballMass: 0.21,
    cushionNoseHeightRatio: 0.634,
    jawStyle: 'none',
    hasPockets: false,
    headStringRatio: 0.25,
    footSpotRatio: 0.25,
    dZoneRadius: 0,
    hasDirectionalNap: false,
    baseCornerMouth: 0,
    baseMiddleMouth: 0,
    cornerJawRadius: 0,
    middleJawRadius: 0,
    cornerShelfDepth: 0,
    middleShelfDepth: 0,
  },
};

export function getTableIdForDiscipline(discipline: DisciplineId): string {
  switch (discipline) {
    case 'heyball':
      return 'heyball_9ft';
    case 'american8':
    case 'american9':
      return 'american_9ft';
    case 'snooker15':
    case 'snooker6':
      return 'snooker_12ft';
    case 'pyramid':
      return 'pyramid_12ft';
    case 'carom3':
    case 'carom1':
      return 'carom_10ft';
  }
}

function makeSegment(
  id: string,
  cushionBankIndex: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  inwardHintX: number,
  inwardHintZ: number,
  isJawFacing: boolean
): CushionSegment2D {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz) || 1e-9;
  let nx = -dz / len;
  let nz = dx / len;
  if (nx * inwardHintX + nz * inwardHintZ < 0) {
    nx = -nx;
    nz = -nz;
  }
  return { id, cushionBankIndex, ax, az, bx, bz, nx, nz, isJawFacing };
}

/**
 * Generates exact parametric cushion segments, rounded jaw knuckle arcs, and 3D circular
 * pocket slate cutouts for any discipline and pocket tightness delta (-6mm .. +10mm).
 */
export function buildTableBlueprint(
  discipline: DisciplineId,
  pocketTightnessDeltaM = 0
): TableBlueprint {
  const raw = RAW_SPECS[getTableIdForDiscipline(discipline)];
  const hx = raw.playLength / 2;
  const hz = raw.playWidth / 2;
  const segments: CushionSegment2D[] = [];
  const arcs: CushionArc2D[] = [];
  const pockets: PocketSpec[] = [];

  const headStringX = -hx + raw.playLength * raw.headStringRatio;
  const footSpotX = hx - raw.playLength * raw.footSpotRatio;

  if (!raw.hasPockets) {
    // 4 closed straight rails for Carom
    segments.push(makeSegment('head_rail', 0, -hx, -hz, -hx, hz, 1, 0, false));
    segments.push(makeSegment('top_rail', 1, -hx, -hz, hx, -hz, 0, 1, false));
    segments.push(makeSegment('foot_rail', 2, hx, -hz, hx, hz, -1, 0, false));
    segments.push(makeSegment('bottom_rail', 3, -hx, hz, hx, hz, 0, -1, false));

    return {
      id: raw.id,
      nameZh: raw.nameZh,
      nameEn: raw.nameEn,
      playLength: raw.playLength,
      playWidth: raw.playWidth,
      slateHeight: raw.slateHeight,
      ballDiameter: raw.ballDiameter,
      ballMass: raw.ballMass,
      cushionNoseHeightRatio: raw.cushionNoseHeightRatio,
      jawStyle: raw.jawStyle,
      hasPockets: false,
      headStringX,
      footSpotX,
      dZoneRadius: 0,
      hasDirectionalNap: false,
      baseCornerMouth: 0,
      baseMiddleMouth: 0,
      segments,
      arcs,
      pockets,
    };
  }

  // Enforce physical minimum mouth > ballDiameter + 2.2mm so balls remain legally pottable
  const minPlayableMouth = raw.ballDiameter + 0.0024;
  const cornerMouth = Math.max(minPlayableMouth, raw.baseCornerMouth + pocketTightnessDeltaM);
  const middleMouth = Math.max(
    minPlayableMouth + 0.005,
    raw.baseMiddleMouth + pocketTightnessDeltaM
  );

  const rCorner = raw.cornerJawRadius;
  const rMid = raw.middleJawRadius;

  // Compute exact rail cut distances from corner and middle centers
  let cornerCut: number;
  let middleCut: number;

  if (raw.jawStyle === 'rounded_snooker') {
    // Exact C1 tangent formula: sqrt(2)*(cornerCut + rCorner) - 2*rCorner = cornerMouth
    cornerCut = (cornerMouth + 2 * rCorner) / Math.SQRT2 - rCorner;
    middleCut = middleMouth / 2 + rMid;
  } else {
    // Angled straight-cut jaws (American Pool / Russian Pyramid)
    cornerCut = (cornerMouth / Math.SQRT2) * 1.06 + rCorner;
    middleCut = middleMouth * 0.56 + rMid;
  }

  // 6 Main Cushion Banks:
  // 0: Head (-hx), 1: Top-Left (-hz, -x), 2: Top-Right (-hz, +x),
  // 3: Foot (+hx), 4: Bottom-Right (+hz, +x), 5: Bottom-Left (+hz, -x)
  segments.push(
    makeSegment('bank_0_head', 0, -hx, -hz + cornerCut, -hx, hz - cornerCut, 1, 0, false)
  );
  segments.push(
    makeSegment('bank_1_tl', 1, -hx + cornerCut, -hz, -middleCut, -hz, 0, 1, false)
  );
  segments.push(
    makeSegment('bank_2_tr', 2, middleCut, -hz, hx - cornerCut, -hz, 0, 1, false)
  );
  segments.push(
    makeSegment('bank_3_foot', 3, hx, -hz + cornerCut, hx, hz - cornerCut, -1, 0, false)
  );
  segments.push(
    makeSegment('bank_4_br', 4, middleCut, hz, hx - cornerCut, hz, 0, -1, false)
  );
  segments.push(
    makeSegment('bank_5_bl', 5, -hx + cornerCut, hz, -middleCut, hz, 0, -1, false)
  );

  // Build 4 Corner Pockets + Jaws and 2 Middle Pockets + Jaws
  // Order: 0: TL (-hx, -hz), 1: TM (0, -hz), 2: TR (+hx, -hz),
  //        3: BL (-hx, +hz), 4: BM (0, +hz), 5: BR (+hx, +hz)
  const cornerDefs = [
    { idx: 0, id: 'TL', sx: -1, sz: -1, longBank: 1, shortBank: 0 },
    { idx: 2, id: 'TR', sx: 1, sz: -1, longBank: 2, shortBank: 3 },
    { idx: 3, id: 'BL', sx: -1, sz: 1, longBank: 5, shortBank: 0 },
    { idx: 5, id: 'BR', sx: 1, sz: 1, longBank: 4, shortBank: 3 },
  ];

  for (const c of cornerDefs) {
    const cornerX = c.sx * hx;
    const cornerZ = c.sz * hz;
    const diagUnit = Math.SQRT1_2;

    const fallRadius = Math.max(cornerMouth * 0.56, raw.ballDiameter * 0.62);
    const fallDiagDist = raw.cornerShelfDepth + fallRadius * 0.78;
    const fallCenterX = cornerX + c.sx * diagUnit * fallDiagDist;
    const fallCenterZ = cornerZ + c.sz * diagUnit * fallDiagDist;

    pockets.push({
      id: `pocket_${c.id}`,
      index: c.idx,
      isMiddle: false,
      mouthX: cornerX - c.sx * cornerCut * 0.42,
      mouthZ: cornerZ - c.sz * cornerCut * 0.42,
      fallCenterX,
      fallCenterZ,
      fallRadius,
      basketRadius: fallRadius + raw.ballDiameter * 0.36,
      mouthWidth: cornerMouth,
      aimTargetX: cornerX - c.sx * raw.ballDiameter * 0.18,
      aimTargetZ: cornerZ - c.sz * raw.ballDiameter * 0.18,
    });

    if (raw.jawStyle === 'rounded_snooker') {
      // Long-rail rounded jaw circle center
      const lcx = c.sx * (hx - cornerCut);
      const lcz = c.sz * (hz + rCorner);
      // Tangent at (lcx, c.sz * hz) -> angle pointing -c.sz along Z, sweeping 55 deg into throat
      const lBaseAngle = Math.atan2(-c.sz, 0);
      const lEndAngle = Math.atan2(-c.sz * 0.57, c.sx * 0.82);
      arcs.push({
        id: `arc_corner_${c.id}_long`,
        cushionBankIndex: c.longBank,
        cx: lcx,
        cz: lcz,
        radius: rCorner,
        startAngle: lBaseAngle,
        endAngle: lEndAngle,
        isJawKnuckle: true,
      });

      // Throat guide wall extending from end of long-rail arc back into pocket basket
      const lax = lcx + rCorner * Math.cos(lEndAngle);
      const laz = lcz + rCorner * Math.sin(lEndAngle);
      const lbx = lax + c.sx * diagUnit * 0.065;
      const lbz = laz + c.sz * diagUnit * 0.065;
      segments.push(
        makeSegment(
          `throat_corner_${c.id}_long`,
          c.longBank,
          lax,
          laz,
          lbx,
          lbz,
          c.sx * 0.5,
          -c.sz * 0.5,
          true
        )
      );

      // Short-rail rounded jaw circle center
      const scx = c.sx * (hx + rCorner);
      const scz = c.sz * (hz - cornerCut);
      const sBaseAngle = Math.atan2(0, -c.sx);
      const sEndAngle = Math.atan2(c.sz * 0.82, -c.sx * 0.57);
      arcs.push({
        id: `arc_corner_${c.id}_short`,
        cushionBankIndex: c.shortBank,
        cx: scx,
        cz: scz,
        radius: rCorner,
        startAngle: sBaseAngle,
        endAngle: sEndAngle,
        isJawKnuckle: true,
      });

      const sax = scx + rCorner * Math.cos(sEndAngle);
      const saz = scz + rCorner * Math.sin(sEndAngle);
      const sbx = sax + c.sx * diagUnit * 0.065;
      const sbz = saz + c.sz * diagUnit * 0.065;
      segments.push(
        makeSegment(
          `throat_corner_${c.id}_short`,
          c.shortBank,
          sax,
          saz,
          sbx,
          sbz,
          -c.sx * 0.5,
          c.sz * 0.5,
          true
        )
      );
    } else {
      // Angled straight-cut facing with small protective knuckle arc at cushion tip
      const throatHalf = cornerMouth * 0.45;
      const throatDepth = 0.072;

      // Long-rail knuckle + angled facing
      const tipLongX = c.sx * (hx - cornerCut);
      const tipLongZ = c.sz * hz;
      arcs.push({
        id: `knuckle_corner_${c.id}_long`,
        cushionBankIndex: c.longBank,
        cx: tipLongX,
        cz: tipLongZ + c.sz * rCorner,
        radius: rCorner,
        startAngle: Math.atan2(-c.sz, 0),
        endAngle: Math.atan2(-c.sz * 0.5, c.sx * 0.866),
        isJawKnuckle: true,
      });
      const throatCenterX = cornerX + c.sx * diagUnit * throatDepth;
      const throatCenterZ = cornerZ + c.sz * diagUnit * throatDepth;
      // Offset perpendicular to diagonal (+sx, -sz)/sqrt(2)
      const perpX = c.sx * diagUnit;
      const perpZ = -c.sz * diagUnit;
      const backLongX = throatCenterX - perpX * throatHalf;
      const backLongZ = throatCenterZ - perpZ * throatHalf;
      segments.push(
        makeSegment(
          `facing_corner_${c.id}_long`,
          c.longBank,
          tipLongX,
          tipLongZ,
          backLongX,
          backLongZ,
          perpX,
          perpZ,
          true
        )
      );

      // Short-rail knuckle + angled facing
      const tipShortX = c.sx * hx;
      const tipShortZ = c.sz * (hz - cornerCut);
      arcs.push({
        id: `knuckle_corner_${c.id}_short`,
        cushionBankIndex: c.shortBank,
        cx: tipShortX + c.sx * rCorner,
        cz: tipShortZ,
        radius: rCorner,
        startAngle: Math.atan2(0, -c.sx),
        endAngle: Math.atan2(c.sz * 0.866, -c.sx * 0.5),
        isJawKnuckle: true,
      });
      const backShortX = throatCenterX + perpX * throatHalf;
      const backShortZ = throatCenterZ + perpZ * throatHalf;
      segments.push(
        makeSegment(
          `facing_corner_${c.id}_short`,
          c.shortBank,
          tipShortX,
          tipShortZ,
          backShortX,
          backShortZ,
          -perpX,
          -perpZ,
          true
        )
      );
    }
  }

  // Build 2 Middle Pockets: TM (idx 1, sz = -1) and BM (idx 4, sz = +1)
  const midDefs = [
    { idx: 1, id: 'TM', sz: -1, leftBank: 1, rightBank: 2 },
    { idx: 4, id: 'BM', sz: 1, leftBank: 5, rightBank: 4 },
  ];

  for (const m of midDefs) {
    const midZ = m.sz * hz;
    const fallRadius = Math.max(middleMouth * 0.53, raw.ballDiameter * 0.62);
    const fallCenterZ = midZ + m.sz * (raw.middleShelfDepth + fallRadius * 0.82);

    pockets.push({
      id: `pocket_${m.id}`,
      index: m.idx,
      isMiddle: true,
      mouthX: 0,
      mouthZ: midZ,
      fallCenterX: 0,
      fallCenterZ,
      fallRadius,
      basketRadius: fallRadius + raw.ballDiameter * 0.34,
      mouthWidth: middleMouth,
      aimTargetX: 0,
      aimTargetZ: midZ + m.sz * raw.ballDiameter * 0.08,
    });

    for (const side of [-1, 1] as const) {
      const bank = side < 0 ? m.leftBank : m.rightBank;
      if (raw.jawStyle === 'rounded_snooker') {
        const cx = side * middleCut;
        const cz = m.sz * (hz + rMid);
        const startAngle = Math.atan2(-m.sz, 0);
        const endAngle = Math.atan2(0, -side);
        arcs.push({
          id: `arc_mid_${m.id}_${side < 0 ? 'L' : 'R'}`,
          cushionBankIndex: bank,
          cx,
          cz,
          radius: rMid,
          startAngle,
          endAngle,
          isJawKnuckle: true,
        });
        const ax = side * (middleMouth / 2);
        const az = cz;
        const bx = ax;
        const bz = cz + m.sz * 0.055;
        segments.push(
          makeSegment(
            `throat_mid_${m.id}_${side < 0 ? 'L' : 'R'}`,
            bank,
            ax,
            az,
            bx,
            bz,
            -side,
            0,
            true
          )
        );
      } else {
        const tipX = side * middleCut;
        const tipZ = midZ;
        arcs.push({
          id: `knuckle_mid_${m.id}_${side < 0 ? 'L' : 'R'}`,
          cushionBankIndex: bank,
          cx: tipX,
          cz: tipZ + m.sz * rMid,
          radius: rMid,
          startAngle: Math.atan2(-m.sz, 0),
          endAngle: Math.atan2(0, -side),
          isJawKnuckle: true,
        });
        const throatBackX = side * (middleMouth * 0.46);
        const throatBackZ = midZ + m.sz * 0.068;
        segments.push(
          makeSegment(
            `facing_mid_${m.id}_${side < 0 ? 'L' : 'R'}`,
            bank,
            tipX,
            tipZ,
            throatBackX,
            throatBackZ,
            -side,
            0,
            true
          )
        );
      }
    }
  }

  pockets.sort((a, b) => a.index - b.index);

  return {
    id: raw.id,
    nameZh: raw.nameZh,
    nameEn: raw.nameEn,
    playLength: raw.playLength,
    playWidth: raw.playWidth,
    slateHeight: raw.slateHeight,
    ballDiameter: raw.ballDiameter,
    ballMass: raw.ballMass,
    cushionNoseHeightRatio: raw.cushionNoseHeightRatio,
    jawStyle: raw.jawStyle,
    hasPockets: true,
    headStringX,
    footSpotX,
    dZoneRadius: raw.dZoneRadius,
    hasDirectionalNap: raw.hasDirectionalNap,
    baseCornerMouth: raw.baseCornerMouth,
    baseMiddleMouth: raw.baseMiddleMouth,
    segments,
    arcs,
    pockets,
  };
}

/**
 * Official ball color, stripe, and point specifications for each discipline.
 */
const POOL_COLORS: Record<number, { color: string; name: string }> = {
  1: { color: '#f3b71b', name: '1 Yellow' },
  2: { color: '#1754b8', name: '2 Blue' },
  3: { color: '#d62828', name: '3 Red' },
  4: { color: '#5e2b97', name: '4 Purple' },
  5: { color: '#ef6c18', name: '5 Orange' },
  6: { color: '#157a46', name: '6 Green' },
  7: { color: '#7c2128', name: '7 Maroon' },
  8: { color: '#141518', name: '8 Black' },
};

export function createBallSpecsForDiscipline(discipline: DisciplineId): BallVisualSpec[] {
  switch (discipline) {
    case 'heyball':
    case 'american8': {
      const specs: BallVisualSpec[] = [
        {
          id: 0,
          label: '',
          primaryColor: '#f8f5ec',
          secondaryColor: '#c82424',
          hasDots: true, // Pro TV 6-red-dot Aramith measles cue ball for realistic spin visibility!
          pointValue: 0,
          group: 'cue',
        },
      ];
      for (let i = 1; i <= 15; i++) {
        if (i === 8) {
          specs.push({
            id: 8,
            label: '8',
            primaryColor: '#141518',
            pointValue: 8,
            group: 'eight',
          });
        } else if (i < 8) {
          specs.push({
            id: i,
            label: String(i),
            primaryColor: POOL_COLORS[i].color,
            pointValue: i,
            group: 'solids',
          });
        } else {
          const base = POOL_COLORS[i - 8].color;
          specs.push({
            id: i,
            label: String(i),
            primaryColor: base,
            secondaryColor: '#f8f5ec',
            isStripe: true,
            pointValue: i,
            group: 'stripes',
          });
        }
      }
      return specs;
    }

    case 'american9': {
      const specs: BallVisualSpec[] = [
        {
          id: 0,
          label: '',
          primaryColor: '#f8f5ec',
          secondaryColor: '#c82424',
          hasDots: true,
          pointValue: 0,
          group: 'cue',
        },
      ];
      for (let i = 1; i <= 9; i++) {
        if (i === 9) {
          specs.push({
            id: 9,
            label: '9',
            primaryColor: '#f3b71b',
            secondaryColor: '#f8f5ec',
            isStripe: true,
            pointValue: 9,
            group: 'stripes',
          });
        } else {
          specs.push({
            id: i,
            label: String(i),
            primaryColor: POOL_COLORS[i].color,
            pointValue: i,
            group: 'solids',
          });
        }
      }
      return specs;
    }

    case 'snooker15':
    case 'snooker6': {
      const numReds = discipline === 'snooker15' ? 15 : 6;
      const specs: BallVisualSpec[] = [
        {
          id: 0,
          label: '',
          primaryColor: '#f9f6ec',
          hasDots: false,
          pointValue: 0,
          group: 'cue',
        },
      ];
      // Reds: IDs 1..numReds
      for (let i = 1; i <= numReds; i++) {
        specs.push({
          id: i,
          label: '',
          primaryColor: '#c41920',
          pointValue: 1,
          group: 'red',
        });
      }
      // Official Colors: IDs 22..27 (value + 20 for unambiguous IDs!)
      const colors: Array<{ id: number; val: number; color: string; name: string }> = [
        { id: 22, val: 2, color: '#e8b912', name: 'Yellow' },
        { id: 23, val: 3, color: '#147a44', name: 'Green' },
        { id: 24, val: 4, color: '#82461d', name: 'Brown' },
        { id: 25, val: 5, color: '#1554be', name: 'Blue' },
        { id: 26, val: 6, color: '#ec6286', name: 'Pink' },
        { id: 27, val: 7, color: '#121316', name: 'Black' },
      ];
      for (const c of colors) {
        specs.push({
          id: c.id,
          label: '',
          primaryColor: c.color,
          pointValue: c.val,
          group: 'color',
        });
      }
      return specs;
    }

    case 'pyramid': {
      // Burgundy striker ball (0) + 15 ivory numbered balls (1..15)
      const specs: BallVisualSpec[] = [
        {
          id: 0,
          label: '',
          primaryColor: '#8d1d2c',
          hasDots: false,
          pointValue: 1,
          group: 'cue',
        },
      ];
      for (let i = 1; i <= 15; i++) {
        specs.push({
          id: i,
          label: String(i),
          primaryColor: '#f5efde',
          pointValue: 1,
          group: 'pyramid',
        });
      }
      return specs;
    }

    case 'carom3':
    case 'carom1': {
      // 0 = White Cue Ball (Player 1), 1 = Dotted Yellow Cue/Object Ball (Player 2), 2 = Red Object Ball
      return [
        {
          id: 0,
          label: '',
          primaryColor: '#f8f6ee',
          secondaryColor: '#1f2937',
          hasDots: true,
          pointValue: 1,
          group: 'carom',
        },
        {
          id: 1,
          label: '',
          primaryColor: '#eab308',
          secondaryColor: '#b91c1c',
          hasDots: true,
          pointValue: 1,
          group: 'carom',
        },
        {
          id: 2,
          label: '',
          primaryColor: '#c91b22',
          hasDots: false,
          pointValue: 1,
          group: 'carom',
        },
      ];
    }
  }
}
