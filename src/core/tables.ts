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
  cornerEaseRadius: number;
  cornerEaseDeg: number;
  cornerJawRadius: number;
  middleEaseRadius: number;
  middleEaseDeg: number;
  middleJawRadius: number;
  cornerShelfDepth: number;
  middleShelfDepth: number;
}

const RAW_SPECS: Record<string, RawTableSpec> = {
  heyball_9ft: {
    id: 'heyball_9ft',
    nameZh: '中式八球标准 9 尺赛台 (CBSA 复合弧度紧袋口)',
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
    baseCornerMouth: 0.0885,
    baseMiddleMouth: 0.098,
    cornerEaseRadius: 0.105,
    cornerEaseDeg: 12,
    cornerJawRadius: 0.036,
    middleEaseRadius: 0.088,
    middleEaseDeg: 15,
    middleJawRadius: 0.03,
    cornerShelfDepth: 0.02,
    middleShelfDepth: 0.01,
  },
  american_9ft: {
    id: 'american_9ft',
    nameZh: '美式普尔标准 9 尺赛台 (WPA 142°/104° 直切导角袋)',
    nameEn: 'American 9ft Pro-Cut Pool Table (WPA 142°/104°)',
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
    baseCornerMouth: 0.114,
    baseMiddleMouth: 0.126,
    cornerEaseRadius: 0.032,
    cornerEaseDeg: 8,
    cornerJawRadius: 0.01,
    middleEaseRadius: 0.028,
    middleEaseDeg: 10,
    middleJawRadius: 0.009,
    cornerShelfDepth: 0.022,
    middleShelfDepth: 0.009,
  },
  snooker_12ft: {
    id: 'snooker_12ft',
    nameZh: '英式斯诺克 12 尺锦标赛台 (WPBSA 复合模板袋角 + 顺毛台呢)',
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
    baseCornerMouth: 0.0865,
    baseMiddleMouth: 0.094,
    cornerEaseRadius: 0.115,
    cornerEaseDeg: 13,
    cornerJawRadius: 0.038,
    middleEaseRadius: 0.095,
    middleEaseDeg: 16,
    middleJawRadius: 0.032,
    cornerShelfDepth: 0.022,
    middleShelfDepth: 0.009,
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
    cornerEaseRadius: 0.044,
    cornerEaseDeg: 10,
    cornerJawRadius: 0.015,
    middleEaseRadius: 0.04,
    middleEaseDeg: 12,
    middleJawRadius: 0.014,
    cornerShelfDepth: 0.026,
    middleShelfDepth: 0.015,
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
    cornerEaseRadius: 0,
    cornerEaseDeg: 0,
    cornerJawRadius: 0,
    middleEaseRadius: 0,
    middleEaseDeg: 0,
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

  const rCornerEase = raw.cornerEaseRadius;
  const thetaCornerEase = (raw.cornerEaseDeg * Math.PI) / 180;
  const rCorner = raw.cornerJawRadius;
  const rMidEase = raw.middleEaseRadius;
  const thetaMidEase = (raw.middleEaseDeg * Math.PI) / 180;
  const rMid = raw.middleJawRadius;

  // Authentic C1-continuous Multi-Radius Compound Pocket Templates shared 1:1 with Solid CAD:
  // - Snooker (WPBSA) & Chinese 8-Ball (CBSA): long gradual rail feathering arc (`rEase`) -> C1-tangent
  //   tighter knuckle radius (`rJaw`) -> diverging throat + horizontal slate shelf (`shelfDepth`).
  // - WPA American Pool (`angled_pool`): `142°` corner (`alpha = 38°`) / `104°` side (`alpha = 76°`)
  //   flat straight vulcanized facings with small `9-10 mm` rounded cushion nose corners.
  // - ICP Russian Pyramid (`tight_pyramid`): `73.0 mm` / `83.0 mm` mouth-calibrated compound tight jaws.
  const isFullRounded = raw.jawStyle === 'rounded_snooker';
  const isMouthCalibrated = isFullRounded || raw.jawStyle === 'tight_pyramid';
  const alphaCorner =
    ((isFullRounded ? 53 : raw.jawStyle === 'angled_pool' ? 38 : 49) * Math.PI) / 180;
  const cornerThroatLen = isFullRounded
    ? 0.035
    : raw.jawStyle === 'tight_pyramid'
      ? 0.034
      : 0.046;
  const alphaMid =
    ((isMouthCalibrated ? 90 : 76) * Math.PI) / 180;
  const midThroatLen = isFullRounded
    ? 0.031
    : raw.jawStyle === 'tight_pyramid'
      ? 0.03
      : 0.036;

  const dCornerR = rCornerEase - rCorner;
  const dMidR = rMidEase - rMid;
  let cornerCut: number;
  let middleCut: number;

  if (isMouthCalibrated) {
    // Exact closed-form solution for C1 two-radius compound curve so opposing knuckle arcs
    // have exact clearance === cornerMouth (at 45°) and middleMouth (at 90°) to 0.000 mm!
    cornerCut =
      (cornerMouth + 2 * rCorner) / Math.SQRT2 -
      rCornerEase +
      dCornerR * (Math.cos(thetaCornerEase) + Math.sin(thetaCornerEase));
    middleCut = middleMouth / 2 + rMid + dMidR * Math.sin(thetaMidEase);
  } else {
    // WPA 142°/104° converging flat-angled facing (`alphaCorner = 38° < 45°`):
    // calibrate mouth at the cushion nose tips (`cornerMouth` tip-to-tip) while keeping back-throat > minPlayableMouth + 2mm!
    const deltaCorner = Math.PI / 4 - alphaCorner;
    const minBackHalf = Math.max(
      cornerMouth * 0.5 - cornerThroatLen * Math.sin(deltaCorner),
      minPlayableMouth * 0.5 + 0.0012
    );
    const entryHalf = minBackHalf + cornerThroatLen * Math.sin(deltaCorner);
    cornerCut =
      (entryHalf + rCorner * Math.cos(deltaCorner)) * Math.SQRT2 -
      rCornerEase +
      dCornerR * (Math.cos(thetaCornerEase) + Math.sin(thetaCornerEase));

    const minMidBackHalf = Math.max(
      middleMouth * 0.5 - midThroatLen * Math.cos(alphaMid),
      (minPlayableMouth + 0.004) * 0.5
    );
    const midEntryHalf = minMidBackHalf + midThroatLen * Math.cos(alphaMid);
    middleCut =
      midEntryHalf + rMid * Math.sin(alphaMid) + dMidR * Math.sin(thetaMidEase);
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

    const isTightPyramid = raw.jawStyle === 'tight_pyramid';
    const fallRadius = isTightPyramid
      ? Math.max(cornerMouth * 0.64, raw.ballDiameter * 0.96)
      : Math.max(cornerMouth * 0.67, raw.ballDiameter * 1.02);
    const throatDiagOffset =
      (rCornerEase -
        cornerCut +
        dCornerR * (Math.sin(thetaCornerEase) - Math.cos(thetaCornerEase))) *
      diagUnit;
    const fallDiagDist = Math.max(
      isTightPyramid ? 0.033 : 0.025,
      throatDiagOffset + raw.cornerShelfDepth * (isTightPyramid ? 0.55 : 0.28) + fallRadius
    );
    const fallCenterX = cornerX + c.sx * diagUnit * fallDiagDist;
    const fallCenterZ = cornerZ + c.sz * diagUnit * fallDiagDist;

    const effCornerSpan = cornerCut - dCornerR * (Math.cos(thetaCornerEase) + Math.sin(thetaCornerEase)) + dCornerR;
    const sMouth = Math.max(
      raw.ballDiameter * 0.24,
      (effCornerSpan - rCornerEase) * diagUnit * 0.86
    );
    pockets.push({
      id: `pocket_${c.id}`,
      index: c.idx,
      isMiddle: false,
      mouthX: cornerX - c.sx * effCornerSpan * 0.42,
      mouthZ: cornerZ - c.sz * effCornerSpan * 0.42,
      fallCenterX,
      fallCenterZ,
      fallRadius,
      basketRadius: fallRadius + 0.002,
      mouthWidth: cornerMouth,
      aimTargetX: cornerX - c.sx * diagUnit * sMouth,
      aimTargetZ: cornerZ - c.sz * diagUnit * sMouth,
    });

    // C1 Two-Radius Compound Jaw on Long Rail:
    // Stage 1 (`ease_corner_*_long`): gradual rail feathering [0 -> thetaCornerEase] with radius `rCornerEase`
    // Stage 2 (`arc_corner_*_long`): C1-tangent knuckle nose [thetaCornerEase -> alphaCorner] with radius `rCorner`
    const lEaseCx = c.sx * (hx - cornerCut);
    const lEaseCz = c.sz * (hz + rCornerEase);
    const lBaseAngle = Math.atan2(-c.sz, 0);
    const lMidAngle = Math.atan2(
      -c.sz * Math.cos(thetaCornerEase),
      c.sx * Math.sin(thetaCornerEase)
    );
    const lEndAngle = Math.atan2(
      -c.sz * Math.cos(alphaCorner),
      c.sx * Math.sin(alphaCorner)
    );
    if (thetaCornerEase > 1e-4) {
      arcs.push({
        id: `ease_corner_${c.id}_long`,
        cushionBankIndex: c.longBank,
        cx: lEaseCx,
        cz: lEaseCz,
        radius: rCornerEase,
        startAngle: lBaseAngle,
        endAngle: lMidAngle,
        isJawKnuckle: false,
      });
    }
    const lcx = lEaseCx + dCornerR * Math.cos(lMidAngle);
    const lcz = lEaseCz + dCornerR * Math.sin(lMidAngle);
    arcs.push({
      id: `arc_corner_${c.id}_long`,
      cushionBankIndex: c.longBank,
      cx: lcx,
      cz: lcz,
      radius: rCorner,
      startAngle: lMidAngle,
      endAngle: lEndAngle,
      isJawKnuckle: true,
    });

    const lax = lcx + rCorner * Math.cos(lEndAngle);
    const laz = lcz + rCorner * Math.sin(lEndAngle);
    const ltx = c.sx * Math.cos(alphaCorner);
    const ltz = c.sz * Math.sin(alphaCorner);
    const lbx = lax + ltx * cornerThroatLen;
    const lbz = laz + ltz * cornerThroatLen;
    segments.push(
      makeSegment(
        `throat_corner_${c.id}_long`,
        c.longBank,
        lax,
        laz,
        lbx,
        lbz,
        c.sx * Math.sin(alphaCorner),
        -c.sz * Math.cos(alphaCorner),
        true
      )
    );

    // C1 Two-Radius Compound Jaw on Short Rail:
    const sEaseCx = c.sx * (hx + rCornerEase);
    const sEaseCz = c.sz * (hz - cornerCut);
    const sBaseAngle = Math.atan2(0, -c.sx);
    const sMidAngle = Math.atan2(
      c.sz * Math.sin(thetaCornerEase),
      -c.sx * Math.cos(thetaCornerEase)
    );
    const sEndAngle = Math.atan2(
      c.sz * Math.sin(alphaCorner),
      -c.sx * Math.cos(alphaCorner)
    );
    if (thetaCornerEase > 1e-4) {
      arcs.push({
        id: `ease_corner_${c.id}_short`,
        cushionBankIndex: c.shortBank,
        cx: sEaseCx,
        cz: sEaseCz,
        radius: rCornerEase,
        startAngle: sBaseAngle,
        endAngle: sMidAngle,
        isJawKnuckle: false,
      });
    }
    const scx = sEaseCx + dCornerR * Math.cos(sMidAngle);
    const scz = sEaseCz + dCornerR * Math.sin(sMidAngle);
    arcs.push({
      id: `arc_corner_${c.id}_short`,
      cushionBankIndex: c.shortBank,
      cx: scx,
      cz: scz,
      radius: rCorner,
      startAngle: sMidAngle,
      endAngle: sEndAngle,
      isJawKnuckle: true,
    });

    const sax = scx + rCorner * Math.cos(sEndAngle);
    const saz = scz + rCorner * Math.sin(sEndAngle);
    const stx = c.sx * Math.sin(alphaCorner);
    const stz = c.sz * Math.cos(alphaCorner);
    const sbx = sax + stx * cornerThroatLen;
    const sbz = saz + stz * cornerThroatLen;
    segments.push(
      makeSegment(
        `throat_corner_${c.id}_short`,
        c.shortBank,
        sax,
        saz,
        sbx,
        sbz,
        -c.sx * Math.cos(alphaCorner),
        c.sz * Math.sin(alphaCorner),
        true
      )
    );
  }

  // Build 2 Middle Pockets: TM (idx 1, sz = -1) and BM (idx 4, sz = +1)
  const midDefs = [
    { idx: 1, id: 'TM', sz: -1, leftBank: 1, rightBank: 2 },
    { idx: 4, id: 'BM', sz: 1, leftBank: 5, rightBank: 4 },
  ];

  for (const m of midDefs) {
    const isTightPyramidMid = raw.jawStyle === 'tight_pyramid';
    const midZ = m.sz * hz;
    const fallRadius = isTightPyramidMid
      ? Math.max(middleMouth * 0.61, raw.ballDiameter * 0.96)
      : Math.max(middleMouth * 0.64, raw.ballDiameter * 1.02);
    const midKnuckleOutwardShift = dMidR * (1 - Math.cos(thetaMidEase));
    const fallCenterZ =
      midZ +
      m.sz *
        (midKnuckleOutwardShift +
          raw.middleShelfDepth * (isTightPyramidMid ? 0.55 : 0.28) +
          fallRadius);

    pockets.push({
      id: `pocket_${m.id}`,
      index: m.idx,
      isMiddle: true,
      mouthX: 0,
      mouthZ: midZ,
      fallCenterX: 0,
      fallCenterZ,
      fallRadius,
      basketRadius: fallRadius + 0.002,
      mouthWidth: middleMouth,
      aimTargetX: 0,
      aimTargetZ: midZ + m.sz * raw.ballDiameter * 0.08,
    });

    for (const side of [-1, 1] as const) {
      const bank = side < 0 ? m.leftBank : m.rightBank;
      const easeCx = side * middleCut;
      const easeCz = m.sz * (hz + rMidEase);
      const startAngle = Math.atan2(-m.sz, 0);
      const midAngle = Math.atan2(
        -m.sz * Math.cos(thetaMidEase),
        -side * Math.sin(thetaMidEase)
      );
      const endAngle = Math.atan2(
        -m.sz * Math.cos(alphaMid),
        -side * Math.sin(alphaMid)
      );
      if (thetaMidEase > 1e-4) {
        arcs.push({
          id: `ease_mid_${m.id}_${side < 0 ? 'L' : 'R'}`,
          cushionBankIndex: bank,
          cx: easeCx,
          cz: easeCz,
          radius: rMidEase,
          startAngle,
          endAngle: midAngle,
          isJawKnuckle: false,
        });
      }
      const cx = easeCx + dMidR * Math.cos(midAngle);
      const cz = easeCz + dMidR * Math.sin(midAngle);
      arcs.push({
        id: `arc_mid_${m.id}_${side < 0 ? 'L' : 'R'}`,
        cushionBankIndex: bank,
        cx,
        cz,
        radius: rMid,
        startAngle: midAngle,
        endAngle,
        isJawKnuckle: true,
      });
      const ax = cx + rMid * Math.cos(endAngle);
      const az = cz + rMid * Math.sin(endAngle);
      const tx = -side * Math.cos(alphaMid);
      const tz = m.sz * Math.sin(alphaMid);
      const bx = ax + tx * midThroatLen;
      const bz = az + tz * midThroatLen;
      segments.push(
        makeSegment(
          `throat_mid_${m.id}_${side < 0 ? 'L' : 'R'}`,
          bank,
          ax,
          az,
          bx,
          bz,
          -side * Math.sin(alphaMid),
          -m.sz * Math.cos(alphaMid),
          true
        )
      );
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
      // Burgundy striker ball (0) with subtle ivory spin dots + 15 ivory numbered balls (1..15)
      const specs: BallVisualSpec[] = [
        {
          id: 0,
          label: '',
          primaryColor: '#8d1d2c',
          secondaryColor: '#f3ebd9',
          hasDots: true,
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
      // UMB Super Aramith Pro-Cup Prestige: 0 = White w/ Red Measles (P1), 1 = Yellow w/ Red Measles (P2), 2 = Red w/ Ivory Measles
      return [
        {
          id: 0,
          label: '',
          primaryColor: '#f8f6ee',
          secondaryColor: '#c82424',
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
          secondaryColor: '#f5efe0',
          hasDots: true,
          pointValue: 1,
          group: 'carom',
        },
      ];
    }
  }
}
