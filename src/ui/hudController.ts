import {
  buildAimAidPreset,
  CLOTH_COLORS,
  CLOTH_PHYSICS,
  CUE_PRESETS,
  getDefaultRulesForDiscipline,
  getDefaultTableConditions,
  TIP_PHYSICS,
} from '../core/equipment';
import {
  AI_DIFFICULTY_ZH,
  BilliardRoomConfig,
  BreakOrderPolicy,
  cloneRoomConfig,
  createRoomForDiscipline,
  formatSeatDisplayName,
  RoomRuleMode,
  SeatOccupantType,
} from '../core/room';
import {
  AIDifficulty,
  AimAidPresetId,
  AimLineColorPreset,
  AimLineStyle,
  BallState,
  ButtWood,
  CameraErgonomicsConfig,
  ClothColorPreset,
  ClothSpeedPreset,
  CueSpec,
  CustomRuleConfig,
  DisciplineId,
  FerruleMaterial,
  GameMode,
  GhostBallStyle,
  HallThemeId,
  QualityPresetId,
  ShaftMaterial,
  ShotRecord,
  TableConditionSpec,
  TipHardness,
  TrainingAidsConfig,
  WrapStyle,
} from '../core/types';
import {
  CueShowcaseRenderer,
  renderCueCardIllustrationSVG,
  ShowcaseFocusZone,
} from '../render/cueShowcaseRenderer';
import { ReplayCameraMode, ShotReplaySystem } from '../replay/replaySystem';
import { PRO_DRILLS, TrainingDrill } from '../rules/drills';
import { CueSportRuleEngine, FoulDecisionOption } from '../rules/ruleEngine';

export type MenuTabId = 'cue_armory' | 'aim_aids' | 'rules_venue' | 'controls';

export type SpecialModalId =
  | null
  | 'main_menu'
  | 'pause_hub'
  | 'pause_menu'
  | 'foul_decision'
  | 'frame_over';

export const DISCIPLINE_META: Record<
  DisciplineId,
  { titleZh: string; shortZh: string }
> = {
  heyball: { titleZh: '中式八球', shortZh: '中式八球' },
  snooker15: { titleZh: '斯诺克 15红', shortZh: '斯诺克 15红' },
  snooker6: { titleZh: '斯诺克 6红', shortZh: '斯诺克 6红' },
  american9: { titleZh: '美式九球', shortZh: '美式九球' },
  american8: { titleZh: '美式八球', shortZh: '美式八球' },
  carom3: { titleZh: '三库开伦', shortZh: '三库开伦' },
  carom1: { titleZh: '一库开伦', shortZh: '一库开伦' },
  pyramid: { titleZh: '俄式金字塔', shortZh: '俄式金字塔' },
};

export interface HUDActions {
  onOpenMainMenuCinema: () => void;
  onResumePlay: () => void;
  onEnterRoom: (room: BilliardRoomConfig) => void;
  onSaveRoomConfig: (room: BilliardRoomConfig, restartMatch: boolean) => void;
  onDeleteCustomRoom: (roomId: string) => void;
  onStartNewMatch: (
    discipline: DisciplineId,
    mode: GameMode,
    aiDifficulty: AIDifficulty
  ) => void;
  onStartDrill: (drill: TrainingDrill) => void;
  onSelectCueSlot: (slotIdx: number) => void;
  onUpdateCueInSlot: (slotIdx: number, cue: CueSpec) => void;
  onUpdateTableConditions: (cond: TableConditionSpec) => void;
  onUpdateCustomRules: (cfg: CustomRuleConfig) => void;
  onUpdateErgonomics: (erg: CameraErgonomicsConfig) => void;
  onUpdateTrainingAids: (aids: TrainingAidsConfig) => void;
  onUpdateQuality: (q: QualityPresetId) => void;
  onUpdateVolume: (vol: number) => void;
  onSetSpeedLockCap: (capMs: number) => void;
  onSavePositionBookmark: () => void;
  onLoadPositionBookmark: () => void;
  onToggleSandboxMode: () => void;
  onNominateSnookerColor: (colorId: number) => void;
  onCallPoolPocket: (pocketIdx: number) => void;
  onToggleOverheadTactical: () => void;
  onToggleKeyGuide?: () => void;
  onSnookerFoulDecision: (
    decision: 'play_on' | 'replay_here' | 'replay_opponent' | 'free_ball'
  ) => void;
  onNextFrameOrRematch: () => void;
  onRestartCurrentFrame: () => void;
  onUndoLastShotFromModal?: () => void;
  onOpenReplay: (shotIndex?: number) => void;
  onCloseReplay: () => void;
  onReplayTogglePause: () => void;
  onReplaySeek: (timeSec: number) => void;
  onReplaySetSpeed: (speed: number) => void;
  onReplaySetCamera: (mode: ReplayCameraMode) => void;
  onExportReplayJson: () => void;
}

/* =========================================================================
   INLINE SVG ICONS & SAFE HTML ESCAPING (Zero Missing-Glyph `▯` Boxes!)
   ========================================================================= */

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SVG_ICON_PLAY = `<svg width="11" height="11" viewBox="0 0 12 12" fill="none" style="display:block;"><path d="M2.6 1.8L10.2 6L2.6 10.2V1.8Z" fill="currentColor"/></svg>`;
const SVG_ICON_PAUSE = `<svg width="11" height="11" viewBox="0 0 12 12" fill="none" style="display:block;"><rect x="2.3" y="2" width="2.6" height="8" rx="0.7" fill="currentColor"/><rect x="7.1" y="2" width="2.6" height="8" rx="0.7" fill="currentColor"/></svg>`;
const SVG_ICON_CHEVRON = `<svg width="10" height="10" viewBox="0 0 10 10" fill="none" style="display:block;"><path d="M2.8 1.7L7.5 5L2.8 8.3V1.7Z" fill="currentColor"/></svg>`;
const SVG_ICON_GEAR = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:block;"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`;
const SVG_ICON_SWAP = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-1.5px;margin-right:3px;"><path d="M7 16V4m0 0L3 8m4-4l4 4M17 8v12m0 0l4-4m-4 4l-4-4"/></svg>`;

/* =========================================================================
   VISUAL SVG MINIATURE TABLE & RACK ILLUSTRATIONS (Zero Text Bloat!)
   ========================================================================= */

function renderDisciplinePosterSVG(
  disc: DisciplineId,
  clothColorOverride?: ClothColorPreset
): string {
  const clothMap: Record<DisciplineId, [string, string]> = {
    heyball: ['#146634', '#0c4020'],
    snooker15: ['#156b33', '#0b3e1c'],
    snooker6: ['#166638', '#0c3b1f'],
    american9: ['#145382', '#0b2f4d'],
    american8: ['#175b8c', '#0c3554'],
    carom3: ['#164c78', '#0c2c47'],
    carom1: ['#6e1d2a', '#3d0e16'],
    pyramid: ['#115c36', '#09361f'],
  };
  const overrideMap: Record<ClothColorPreset, [string, string]> = {
    snooker_green: ['#156b33', '#0b3e1c'],
    tv_blue: ['#155585', '#0b2f4d'],
    burgundy: ['#6e1d2a', '#3d0e16'],
    tournament_gray: ['#3b4754', '#1f262e'],
    royal_purple: ['#4b2673', '#27123e'],
  };
  const [cLight, cDark] = clothColorOverride
    ? overrideMap[clothColorOverride]
    : clothMap[disc];
  const isCarom = disc === 'carom3' || disc === 'carom1';
  const railCol = isCarom || disc === 'american9' ? '#1f232b' : '#4a2b1b';
  const trimCol = isCarom || disc === 'american9' ? '#cbd5e1' : '#dcb258';

  const ball = (cx: number, cy: number, r: number, fill: string, stripe = false) =>
    stripe
      ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#f5efe0"/>
         <rect x="${cx - r * 0.92}" y="${cy - r * 0.48}" width="${r * 1.84}" height="${r * 0.96}" rx="${r * 0.3}" fill="${fill}"/>
         <circle cx="${cx - r * 0.3}" cy="${cy - r * 0.32}" r="${r * 0.26}" fill="rgba(255,255,255,0.65)"/>`
      : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>
         <circle cx="${cx - r * 0.3}" cy="${cy - r * 0.32}" r="${r * 0.28}" fill="rgba(255,255,255,0.62)"/>`;

  let ballsSvg = '';
  let linesSvg = '';

  if (disc === 'heyball' || disc === 'american8') {
    linesSvg = `<line x1="58" y1="15" x2="58" y2="85" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>`;
    ballsSvg += ball(48, 50, 4.4, '#f8f5ec');
    const cols = ['#eab308', '#2563eb', '#dc2626', '#7c3aed', '#141518', '#ea580c', '#16a34a', '#991b1b'];
    let k = 0;
    for (let col = 0; col < 5; col++) {
      for (let row = 0; row <= col; row++) {
        const bx = 132 + col * 7.4;
        const by = 50 + (row - col * 0.5) * 8.4;
        const is8 = col === 2 && row === 1;
        ballsSvg += ball(bx, by, 4.1, is8 ? '#111215' : cols[k % cols.length], !is8 && k % 2 === 1);
        k++;
      }
    }
  } else if (disc === 'american9') {
    linesSvg = `<line x1="58" y1="15" x2="58" y2="85" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>`;
    ballsSvg += ball(46, 50, 4.4, '#f8f5ec');
    const pts: Array<[number, number, string, boolean]> = [
      [130, 50, '#eab308', false],
      [137.5, 45.5, '#2563eb', false],
      [137.5, 54.5, '#dc2626', false],
      [145, 41, '#7c3aed', false],
      [145, 50, '#eab308', true],
      [145, 59, '#16a34a', false],
      [152.5, 45.5, '#ea580c', false],
      [152.5, 54.5, '#111215', false],
      [160, 50, '#991b1b', false],
    ];
    for (const [bx, by, col, st] of pts) ballsSvg += ball(bx, by, 4.2, col, st);
  } else if (disc === 'snooker15' || disc === 'snooker6') {
    linesSvg = `
      <line x1="54" y1="15" x2="54" y2="85" stroke="rgba(255,255,255,0.28)" stroke-width="1"/>
      <path d="M 54 36 A 14 14 0 0 0 54 64" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="1"/>`;
    ballsSvg += ball(47, 55, 3.6, '#f8f5ec');
    ballsSvg += ball(54, 64, 3.6, '#eab308');
    ballsSvg += ball(54, 36, 3.6, '#16a34a');
    ballsSvg += ball(54, 50, 3.6, '#92400e');
    ballsSvg += ball(100, 50, 3.6, '#2563eb');
    ballsSvg += ball(134, 50, 3.6, '#ec4899');
    ballsSvg += ball(175, 50, 3.6, '#111215');
    const rows = disc === 'snooker15' ? 5 : 3;
    for (let c = 0; c < rows; c++) {
      for (let r = 0; r <= c; r++) {
        ballsSvg += ball(143 + c * 6.3, 50 + (r - c * 0.5) * 7.1, 3.4, '#dc2626');
      }
    }
  } else if (isCarom) {
    linesSvg =
      disc === 'carom3'
        ? `<polyline points="56,62 128,16 184,54 142,84 146,44" fill="none" stroke="rgba(56,189,248,0.55)" stroke-width="1.4" stroke-dasharray="3 2.5"/>`
        : `<polyline points="56,58 118,16 148,46" fill="none" stroke="rgba(253,224,71,0.55)" stroke-width="1.4" stroke-dasharray="3 2.5"/>`;
    ballsSvg += ball(56, 60, 4.8, '#f8f5ec');
    ballsSvg += ball(146, 44, 4.8, '#eab308');
    ballsSvg += ball(146, 62, 4.8, '#dc2626');
  } else {
    ballsSvg += ball(48, 50, 4.3, '#881337');
    for (let c = 0; c < 5; c++) {
      for (let r = 0; r <= c; r++) {
        ballsSvg += ball(132 + c * 7.2, 50 + (r - c * 0.5) * 8.1, 3.9, '#f5efe0');
      }
    }
  }

  const pocketsSvg = isCarom
    ? ''
    : [
        [16, 16],
        [100, 14],
        [184, 16],
        [16, 84],
        [100, 86],
        [184, 84],
      ]
        .map(
          ([px, py]) =>
            `<circle cx="${px}" cy="${py}" r="5.6" fill="#05070b" stroke="${trimCol}" stroke-width="1.1"/>`
        )
        .join('');

  return `<svg viewBox="0 0 200 100" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="g_${disc}_${clothColorOverride ?? 'def'}" cx="50%" cy="50%" r="65%">
        <stop offset="0%" stop-color="${cLight}"/>
        <stop offset="100%" stop-color="${cDark}"/>
      </radialGradient>
    </defs>
    <rect x="4" y="4" width="192" height="92" rx="11" fill="${railCol}" stroke="${trimCol}" stroke-width="1.4"/>
    <rect x="14" y="14" width="172" height="72" rx="4" fill="url(#g_${disc}_${clothColorOverride ?? 'def'})"/>
    ${linesSvg}
    ${pocketsSvg}
    ${ballsSvg}
  </svg>`;
}

function renderMini3DBallSVG(ball: BallState): string {
  const s = ball.spec;
  const clipId = `mbc_${ball.id}`;
  const isStripe = Boolean(s.isStripe);
  const hasLabel = Boolean(s.label);
  const isPyramid = s.group === 'pyramid';
  const baseFill = isStripe ? '#f5efe0' : s.primaryColor;

  const stripeBand = isStripe
    ? `<rect x="0.5" y="4.8" width="17" height="8.4" fill="${s.primaryColor}"/>`
    : '';
  const caromDots =
    s.hasDots && s.group === 'carom'
      ? `<circle cx="12.2" cy="6.8" r="1.25" fill="${s.secondaryColor ?? '#dc2626'}"/>
         <circle cx="6.2" cy="11.8" r="1.15" fill="${s.secondaryColor ?? '#dc2626'}"/>`
      : '';
  const numberBadge = hasLabel
    ? isPyramid
      ? `<text x="9" y="9.4" text-anchor="middle" dominant-baseline="central" font-size="6.6" font-weight="900" fill="#1e293b">${s.label}</text>`
      : `<circle cx="9" cy="9" r="4.15" fill="#fbf9f2"/>
         <text x="9" y="9.35" text-anchor="middle" dominant-baseline="central" font-size="${s.label.length > 1 ? '5.4' : '6.3'}" font-weight="900" fill="#0f172a">${s.label}</text>`
    : '';

  return `<svg viewBox="0 0 18 18" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <clipPath id="${clipId}"><circle cx="9" cy="9" r="8.1"/></clipPath>
      <radialGradient id="sh_${clipId}" cx="34%" cy="28%" r="72%">
        <stop offset="0%" stop-color="rgba(255,255,255,0.26)"/>
        <stop offset="62%" stop-color="rgba(0,0,0,0.0)"/>
        <stop offset="100%" stop-color="rgba(0,0,0,0.46)"/>
      </radialGradient>
    </defs>
    <g clip-path="url(#${clipId})">
      <circle cx="9" cy="9" r="8.2" fill="${baseFill}"/>
      ${stripeBand}
      ${caromDots}
      ${numberBadge}
      <circle cx="9" cy="9" r="8.2" fill="url(#sh_${clipId})"/>
      <ellipse cx="6.2" cy="4.9" rx="2.7" ry="1.55" transform="rotate(-24 6.2 4.9)" fill="rgba(255,255,255,0.52)"/>
    </g>
    <circle cx="9" cy="9" r="8.1" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="0.6"/>
  </svg>`;
}

function renderSnookerSphereSVG(
  colorHex: string,
  innerText = '',
  uid = 'snksph'
): string {
  const norm = colorHex.toLowerCase();
  const isBright =
    norm === '#eab308' ||
    norm === '#fde047' ||
    norm === '#f8f6ee' ||
    norm === '#f8f5ec' ||
    norm === '#ffffff';
  const textFill = isBright ? '#0f172a' : '#ffffff';
  const textStroke = isBright ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.65)';
  const fontSize = innerText.length > 1 ? '7.6' : '9.2';
  return `<svg viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="sg_${uid}" cx="34%" cy="28%" r="72%">
        <stop offset="0%" stop-color="rgba(255,255,255,0.34)"/>
        <stop offset="58%" stop-color="rgba(0,0,0,0.0)"/>
        <stop offset="100%" stop-color="rgba(0,0,0,0.52)"/>
      </radialGradient>
    </defs>
    <circle cx="10" cy="10" r="8.8" fill="${colorHex}"/>
    <circle cx="10" cy="10" r="8.8" fill="url(#sg_${uid})"/>
    <ellipse cx="7.0" cy="5.6" rx="2.9" ry="1.6" transform="rotate(-24 7.0 5.6)" fill="rgba(255,255,255,0.52)"/>
    ${
      innerText
        ? `<text x="10" y="10.5" text-anchor="middle" dominant-baseline="central" font-size="${fontSize}" font-weight="900" fill="${textFill}" stroke="${textStroke}" stroke-width="0.45" paint-order="stroke">${innerText}</text>`
        : ''
    }
    <circle cx="10" cy="10" r="8.7" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="0.65"/>
  </svg>`;
}

function renderAimPresetSVG(id: AimAidPresetId): string {
  const base = `<rect width="120" height="58" fill="#0c3d20"/>
    <circle cx="24" cy="36" r="6" fill="#f8f5ec"/>
    <circle cx="78" cy="24" r="6" fill="#eab308"/>`;
  switch (id) {
    case 'shooters_pro':
      return `<svg viewBox="0 0 120 58">
        <defs>
          <linearGradient id="optAim" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.95"/>
            <stop offset="100%" stop-color="#e0f2fe" stop-opacity="0.9"/>
          </linearGradient>
          <linearGradient id="optObj" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#34d399" stop-opacity="0.95"/>
            <stop offset="100%" stop-color="#34d399" stop-opacity="0.0"/>
          </linearGradient>
          <linearGradient id="optCue" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.92"/>
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.0"/>
          </linearGradient>
        </defs>
        ${base}
        <line x1="30" y1="34.6" x2="61.5" y2="27.7" stroke="url(#optAim)" stroke-width="2.1"/>
        <circle cx="67" cy="26.5" r="5.8" fill="rgba(224,242,254,0.12)" stroke="#e0f2fe" stroke-width="1.35"/>
        <circle cx="72.5" cy="25.2" r="1.7" fill="#34d399"/>
        <line x1="78" y1="24" x2="114" y2="13.5" stroke="url(#optObj)" stroke-width="2.0"/>
        <path d="M 67 26.5 Q 78 39 94 49" fill="none" stroke="url(#optCue)" stroke-width="1.7"/>
      </svg>`;
    case 'standard_dual':
      return `<svg viewBox="0 0 120 58">${base}
        <line x1="24" y1="36" x2="67" y2="26.5" stroke="#f8fafc" stroke-width="1.6"/>
        <circle cx="67" cy="26.5" r="5.8" fill="none" stroke="#ffffff" stroke-width="1.3"/>
        <line x1="78" y1="24" x2="112" y2="14" stroke="#fde047" stroke-width="1.7"/>
        <line x1="67" y1="26.5" x2="90" y2="48" stroke="#38bdf8" stroke-width="1.4" stroke-dasharray="3 2"/>
      </svg>`;
    case 'short_club':
      return `<svg viewBox="0 0 120 58">${base}
        <line x1="24" y1="36" x2="54" y2="29.5" stroke="#f8fafc" stroke-width="1.6" stroke-dasharray="4 3"/>
      </svg>`;
    case 'corridor_drill':
      return `<svg viewBox="0 0 120 58">${base}
        <polygon points="22.5,30.2 65.5,20.8 68.5,32.2 25.5,41.8" fill="rgba(56,189,248,0.18)"/>
        <line x1="22.5" y1="30.2" x2="65.5" y2="20.8" stroke="#38bdf8" stroke-width="1.3"/>
        <line x1="25.5" y1="41.8" x2="68.5" y2="32.2" stroke="#38bdf8" stroke-width="1.3"/>
        <circle cx="67" cy="26.5" r="5.8" fill="rgba(125,211,252,0.32)" stroke="#7dd3fc" stroke-width="1.2"/>
      </svg>`;
    case 'pro_master':
      return `<svg viewBox="0 0 120 58">${base}
        <polyline points="24,36 62,4 106,42 116,32" fill="none" stroke="#34d399" stroke-width="1.6"/>
      </svg>`;
    case 'off':
      return `<svg viewBox="0 0 120 58">${base}</svg>`;
  }
}

function renderVenuePosterSVG(id: HallThemeId): string {
  if (id === 'classic_club') {
    return `<svg viewBox="0 0 140 58">
      <rect width="140" height="58" fill="#1e1915"/>
      <rect y="34" width="140" height="24" fill="#3b261a"/>
      <polygon points="44,18 52,8 60,18" fill="#156b33" stroke="#dcb258" stroke-width="1"/>
      <polygon points="62,18 70,8 78,18" fill="#156b33" stroke="#dcb258" stroke-width="1"/>
      <polygon points="80,18 88,8 96,18" fill="#156b33" stroke="#dcb258" stroke-width="1"/>
      <rect x="28" y="40" width="84" height="7" rx="2" fill="#146634" stroke="#5c3824" stroke-width="2"/>
    </svg>`;
  }
  if (id === 'crucible_arena') {
    return `<svg viewBox="0 0 140 58">
      <rect width="140" height="58" fill="#0d1524"/>
      <rect y="44" width="140" height="14" fill="#581b27"/>
      <rect x="10" y="26" width="32" height="16" fill="#1b2b45"/>
      <rect x="98" y="26" width="32" height="16" fill="#1b2b45"/>
      <rect x="44" y="10" width="52" height="5" rx="1" fill="#e2e8f0"/>
      <rect x="34" y="40" width="72" height="7" rx="2" fill="#156b33" stroke="#dcb258" stroke-width="1.5"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 140 58">
    <rect width="140" height="58" fill="#1f242d"/>
    ${Array.from({ length: 14 }, (_, i) => `<rect x="${12 + i * 8.5}" y="6" width="3" height="36" fill="#6b4c32"/>`).join('')}
    <rect x="42" y="12" width="56" height="3" fill="#f8fafc"/>
    <rect x="32" y="41" width="76" height="7" rx="2" fill="#145382" stroke="#1e222a" stroke-width="2"/>
  </svg>`;
}

const UNIFIED_KEYBIND_GROUPS: Array<{
  titleZh: string;
  items: Array<[string, string]>;
}> = [
  {
    titleZh: '瞄准与出杆',
    items: [
      ['移动鼠标 / Shift', '360° 瞄准俯仰 / 慢速微调'],
      ['按住 S + 鼠标', '拉杆蓄力并前推出杆'],
      ['S + 左/右键', '趴杆时微微抬头观察'],
    ],
  },
  {
    titleZh: '视角与移动',
    items: [
      ['按住左键', '前后推拉瞄准距离'],
      ['点击右键', '俯视全景 (WASD 四向平移)'],
      ['C / Space', '复位标准瞄准 / 高低视角'],
      ['AI回合 / V', '左键缩放 · 右键/WASD 漫步'],
    ],
  },
  {
    titleZh: '杆法与装备',
    items: [
      ['按住 E + 鼠标', '高低左右打点 (双击归零)'],
      ['按住 B + 鼠标', '抬杆跳球/扎杆 (双击归零)'],
      ['G / X', '开关辅助线 / 擦巧克'],
      ['K / 1-4', '打开球杆库 / 快速切杆'],
    ],
  },
  {
    titleZh: '指袋、回放与裁决',
    items: [
      ['F / 右下箭头', '全屏指袋 / 指定球 / 切母球'],
      ['按住 M + 鼠标', '放置自由球'],
      ['5 / 6 / 7', '斯诺克犯规重打 / 自由球'],
      ['P / Esc', '原声自由视角回放 / 暂停菜单'],
    ],
  },
];

function renderUnifiedKeybindGridHTML(): string {
  return `<div class="keyguide-grid">
    ${UNIFIED_KEYBIND_GROUPS.map(
      (grp) => `
      <div class="keyguide-group-card">
        <div class="keyguide-group-title">${grp.titleZh}</div>
        ${grp.items
          .map(
            ([k, desc]) => `
          <div class="keyguide-row">
            <span class="kbd-tag">${k}</span>
            <span class="keyguide-desc">${desc}</span>
          </div>`
          )
          .join('')}
      </div>`
    ).join('')}
  </div>`;
}

export class StudioHUDController {
  private root: HTMLElement;
  private actions: HUDActions;

  public activeModal: SpecialModalId = null;
  public activeTab: MenuTabId = 'controls';
  public cueShowcase = new CueShowcaseRenderer();
  private activeShowcaseFocus: ShowcaseFocusZone = 'full';

  private tickerEl!: HTMLElement;
  private watermarkEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private toastTitleEl!: HTMLElement;
  private toastSubEl!: HTMLElement;
  private toastTimer: number | null = null;
  private foulStripEl!: HTMLElement;
  private foulStripTimer: number | null = null;
  private snkCornerLeftEl!: HTMLElement;
  private snkCornerRightEl!: HTMLElement;
  private tacticalBtnEl!: HTMLElement;
  private keyGuideBtnEl!: HTMLElement;
  private overheadHintEl!: HTMLElement;

  private spinReticleEl!: HTMLElement;
  private spinSafeRingEl!: HTMLElement;
  private spinDotEl!: HTMLElement;
  private spinReadoutEl!: HTMLElement;

  private bridgeBadgeEl!: HTMLElement;
  private strokeHairlineEl!: HTMLElement;
  private strokeFillEl!: HTMLElement;
  private holdHelpEl!: HTMLElement;

  private replayBarEl!: HTMLElement;
  private modalHostEl!: HTMLElement;

  private pendingFoulDecisions: FoulDecisionOption[] = [];
  private frameSummaryTitle = '';
  private frameSummaryDetail = '';
  private hasEnteredTableOnce = false;
  private settingsOpenedFromMainMenu = false;
  private editingRoomDraft: BilliardRoomConfig | null = null;
  private editingIsNewRoom = false;
  private lastWatermarkUpdateMs = 0;

  constructor(root: HTMLElement, actions: HUDActions) {
    this.root = root;
    this.actions = actions;
    this.buildMinimalLiveDOM();
  }

  private buildMinimalLiveDOM(): void {
    this.root.innerHTML = `
      <div class="snk-corner-history left hidden" id="hud-snk-corner-left"></div>
      <div class="snk-corner-history right hidden" id="hud-snk-corner-right"></div>

      <div class="sp-top-scoreboard" id="hud-ticker"></div>

      <div class="hud-corner-tools hud-interactive">
        <button class="hud-tactical-cursor-btn" id="hud-keyguide-btn" title="打开/关闭统一键位指南 (H)">
          <span>键位</span>
          <span class="kbd-tag" style="padding:1px 5px;font-size:10px;">H</span>
        </button>
        <button class="hud-tactical-cursor-btn" id="hud-tactical-btn" title="全屏球台指袋 / 指定目标球 (F)">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
            <circle cx="15.5" cy="15.5" r="5.5" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.5 2"/>
            <path d="M3.2 3.2L14.6 7.8L10.3 10.3L7.8 14.6L3.2 3.2Z" fill="rgba(56,189,248,0.28)" stroke="#38bdf8" stroke-width="1.8" stroke-linejoin="round"/>
            <circle cx="15.5" cy="15.5" r="1.6" fill="#38bdf8"/>
          </svg>
          <span>指球/指袋</span>
          <span class="kbd-tag" style="padding:1px 5px;font-size:10px;">F</span>
        </button>
      </div>

      <div class="minimal-toast hidden" id="hud-toast">
        <div class="minimal-toast-title" id="hud-toast-title"></div>
        <div class="minimal-toast-sub" id="hud-toast-sub"></div>
      </div>

      <div class="sp-foul-keystrip hud-interactive hidden" id="hud-foul-strip"></div>

      <div class="overhead-tactical-hint hidden" id="hud-overhead-hint">
        左键点击袋口指袋 / 点击球指定目标 · 按 F 或右键返回瞄准
      </div>

      <div class="contextual-bridge-badge" id="hud-bridge-badge">0.0° · 24cm</div>

      <div class="contextual-spin-reticle" id="hud-spin-reticle">
        <div class="reticle-ball">
          <div class="reticle-safe-ring" id="hud-reticle-ring"></div>
          <div class="reticle-cross-h"></div>
          <div class="reticle-cross-v"></div>
          <div class="reticle-dot" id="hud-reticle-dot" style="left:50%;top:50%;"></div>
        </div>
        <div class="reticle-readout" id="hud-reticle-readout"></div>
      </div>

      <div class="contextual-stroke-hairline" id="hud-stroke-hairline">
        <div class="contextual-stroke-fill" id="hud-stroke-fill"></div>
      </div>

      <div class="micro-watermark" id="hud-watermark"></div>

      <div class="hold-help-overlay" id="hud-hold-help">
        <div class="keyguide-header">
          <span class="keyguide-title">键位指南</span>
          <button class="keyguide-close-btn" id="hud-keyguide-close" title="关闭 (H / Esc)">关闭 (H / Esc)</button>
        </div>
        ${renderUnifiedKeybindGridHTML()}
      </div>

      <div class="replay-bar hud-interactive" id="hud-replay-bar" style="display:none;"></div>
      <div id="hud-modal-host"></div>
    `;

    this.tickerEl = this.root.querySelector('#hud-ticker')!;
    this.watermarkEl = this.root.querySelector('#hud-watermark')!;
    this.toastEl = this.root.querySelector('#hud-toast')!;
    this.toastTitleEl = this.root.querySelector('#hud-toast-title')!;
    this.toastSubEl = this.root.querySelector('#hud-toast-sub')!;
    this.foulStripEl = this.root.querySelector('#hud-foul-strip')!;
    this.snkCornerLeftEl = this.root.querySelector('#hud-snk-corner-left')!;
    this.snkCornerRightEl = this.root.querySelector('#hud-snk-corner-right')!;
    this.tacticalBtnEl = this.root.querySelector('#hud-tactical-btn')!;
    this.keyGuideBtnEl = this.root.querySelector('#hud-keyguide-btn')!;
    this.overheadHintEl = this.root.querySelector('#hud-overhead-hint')!;

    this.tacticalBtnEl.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.actions.onToggleOverheadTactical();
    });

    this.keyGuideBtnEl.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.actions.onToggleKeyGuide?.();
    });

    this.spinReticleEl = this.root.querySelector('#hud-spin-reticle')!;
    this.spinSafeRingEl = this.root.querySelector('#hud-reticle-ring')!;
    this.spinDotEl = this.root.querySelector('#hud-reticle-dot')!;
    this.spinReadoutEl = this.root.querySelector('#hud-reticle-readout')!;

    this.bridgeBadgeEl = this.root.querySelector('#hud-bridge-badge')!;
    this.strokeHairlineEl = this.root.querySelector('#hud-stroke-hairline')!;
    this.strokeFillEl = this.root.querySelector('#hud-stroke-fill')!;
    this.holdHelpEl = this.root.querySelector('#hud-hold-help')!;
    this.root.querySelector('#hud-keyguide-close')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.actions.onToggleKeyGuide?.();
    });

    this.replayBarEl = this.root.querySelector('#hud-replay-bar')!;
    this.modalHostEl = this.root.querySelector('#hud-modal-host')!;
  }

  public showBanner(
    titleZh: string,
    subZh = '',
    durationMs = 2000,
    isFoul = false
  ): void {
    if (!titleZh) return;
    this.toastTitleEl.textContent = titleZh;
    this.toastSubEl.textContent = subZh;
    this.toastEl.classList.toggle('foul-alert', isFoul);
    this.toastEl.classList.remove('hidden');
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
      this.toastEl.classList.remove('foul-alert');
    }, durationMs);
  }

  public showNonBlockingFoulChoices(decisions: FoulDecisionOption[]): void {
    this.pendingFoulDecisions = decisions;
    if (!decisions || decisions.length === 0) {
      this.clearNonBlockingFoulChoices();
      return;
    }
    this.foulStripEl.innerHTML = decisions
      .map(
        (d) => `
        <button class="sp-foul-key-pill ${d.id === 'free_ball' ? 'free-ball-pill' : ''}" data-fstrip="${d.id}" title="${d.descriptionZh}">
          ${d.hotkey ? `<span class="sp-foul-kbd">${d.hotkey}</span>` : ''}
          <span>${d.labelZh}</span>
        </button>`
      )
      .join('');
    this.foulStripEl.classList.remove('hidden');
    this.foulStripEl.querySelectorAll('[data-fstrip]').forEach((btn) =>
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const id = (btn as HTMLElement).dataset.fstrip as
          | 'play_on'
          | 'replay_here'
          | 'replay_opponent'
          | 'free_ball';
        this.clearNonBlockingFoulChoices();
        this.actions.onSnookerFoulDecision(id);
      })
    );
    if (this.foulStripTimer !== null) window.clearTimeout(this.foulStripTimer);
    this.foulStripTimer = window.setTimeout(() => {
      this.clearNonBlockingFoulChoices();
    }, 15000);
  }

  public clearNonBlockingFoulChoices(): void {
    this.pendingFoulDecisions = [];
    this.foulStripEl.classList.add('hidden');
    this.foulStripEl.innerHTML = '';
    if (this.foulStripTimer !== null) {
      window.clearTimeout(this.foulStripTimer);
      this.foulStripTimer = null;
    }
  }

  public isMenuOpen(): boolean {
    return this.activeModal !== null;
  }

  public openMainMenu(): void {
    this.cueShowcase.unmount();
    this.activeModal = 'main_menu';
    document.body.classList.add('menu-open');
    this.actions.onOpenMainMenuCinema();
    this.renderActiveModal();
  }

  public togglePauseMenu(defaultTab?: MenuTabId): void {
    if (this.activeModal === 'main_menu') {
      if (defaultTab) {
        this.settingsOpenedFromMainMenu = true;
        this.activeTab = defaultTab;
        this.activeModal = 'pause_menu';
        this.renderActiveModal();
        return;
      }
      if (this.hasEnteredTableOnce) {
        this.closeModal();
        this.actions.onResumePlay();
      }
      return;
    }

    if (this.activeModal === 'pause_hub') {
      if (defaultTab) {
        this.settingsOpenedFromMainMenu = false;
        this.activeTab = defaultTab;
        this.activeModal = 'pause_menu';
        this.renderActiveModal();
        return;
      }
      this.closeModal();
      this.actions.onResumePlay();
      return;
    }

    if (this.activeModal === 'pause_menu') {
      if (defaultTab && this.activeTab !== defaultTab) {
        this.activeTab = defaultTab;
        this.renderActiveModal();
        return;
      }
      if (this.settingsOpenedFromMainMenu) {
        this.editingRoomDraft = null;
        this.editingIsNewRoom = false;
        this.openMainMenu();
        return;
      }
      this.closeModal();
      this.actions.onResumePlay();
    } else if (this.activeModal === null) {
      this.settingsOpenedFromMainMenu = false;
      if (defaultTab) {
        this.activeTab = defaultTab;
        this.activeModal = 'pause_menu';
      } else {
        this.activeModal = 'pause_hub';
      }
      document.body.classList.add('menu-open');
      try {
        if (document.pointerLockElement || (window as unknown as Record<string, unknown>).__NATIVE_POINTER_LOCKED__) {
          document.exitPointerLock?.();
        }
      } catch {
        // Ignore
      }
      this.renderActiveModal();
    }
  }

  public showSnookerFoulDecisionModal(decisions: FoulDecisionOption[]): void {
    this.cueShowcase.unmount();
    this.pendingFoulDecisions = decisions;
    this.activeModal = 'foul_decision';
    document.body.classList.add('menu-open');
    this.renderActiveModal();
  }

  public showFrameOverModal(titleZh: string, detailZh: string): void {
    this.cueShowcase.unmount();
    this.frameSummaryTitle = titleZh;
    this.frameSummaryDetail = detailZh;
    this.activeModal = 'frame_over';
    document.body.classList.add('menu-open');
    this.renderActiveModal();
  }

  public reopenLastFrameOverModal(): void {
    if (!this.frameSummaryTitle) return;
    this.cueShowcase.unmount();
    this.activeModal = 'frame_over';
    document.body.classList.add('menu-open');
    this.renderActiveModal();
  }

  public closeModal(): void {
    this.cueShowcase.unmount();
    this.activeModal = null;
    this.hasEnteredTableOnce = true;
    document.body.classList.remove('menu-open');
    this.modalHostEl.innerHTML = '';
  }

  private stateSnapshot: {
    rooms: BilliardRoomConfig[];
    activeRoom: BilliardRoomConfig;
    discipline: DisciplineId;
    mode: GameMode;
    aiDifficulty: AIDifficulty;
    rules: CueSportRuleEngine;
    balls: BallState[];
    cueCase: [CueSpec, CueSpec, CueSpec, CueSpec];
    activeCueSlot: number;
    conditions: TableConditionSpec;
    ergonomics: CameraErgonomicsConfig;
    aids: TrainingAidsConfig;
    speedLockCapMs: number;
    sandboxEnabled: boolean;
    hasBookmark: boolean;
    quality: QualityPresetId;
    volume: number;
    shotHistory: ShotRecord[];
    replay: ShotReplaySystem;
  } | null = null;

  public bindStateSnapshot(snap: NonNullable<StudioHUDController['stateSnapshot']>): void {
    this.stateSnapshot = snap;
  }

  public syncLiveHUD(params: {
    fps: number;
    balls: BallState[];
    tipOffsetX: number;
    tipOffsetY: number;
    effectiveElevDeg: number;
    bridgeDistanceM: number;
    squirtDeg: number;
    pullBackMeters: number;
    isStroking: boolean;
    showSpinContext: boolean;
    showBridgeContext: boolean;
    isHoldingHelp: boolean;
    isPointerLocked: boolean;
    isOverhead2D?: boolean;
    shotClockRemainingSec?: number | null;
  }): void {
    if (!this.stateSnapshot) return;
    const {
      activeRoom,
      discipline,
      mode,
      rules,
      cueCase,
      activeCueSlot,
      ergonomics,
      speedLockCapMs,
      replay,
    } = this.stateSnapshot;
    const balls = params.balls;
    const cue = cueCase[activeCueSlot];

    const isOv2D = Boolean(params.isOverhead2D);
    this.tacticalBtnEl.classList.toggle('active', isOv2D);
    document.body.classList.toggle('overhead-2d-mode', isOv2D);
    if (isOv2D && !this.isMenuOpen()) {
      const isSnk = discipline === 'snooker15' || discipline === 'snooker6';
      const multiCue = rules.getSelectableCueBallIds(balls).length > 1;
      this.overheadHintEl.textContent = isSnk
        ? rules.isFreeBallActive
          ? '自由球指球：左键点击台面任意非目标球选定 · 按 F 或右键返回瞄准'
          : '左键点击球台彩球指定目标 · 按 F 或右键返回瞄准'
        : multiCue
          ? '左键点击任意球切换本杆母球 / 点击袋口指袋 · 按 F 或右键返回瞄准'
          : '左键点击袋口指袋 / 点击球标记目标 · 按 F 或右键返回瞄准';
      this.overheadHintEl.classList.remove('hidden');
    } else {
      this.overheadHintEl.classList.add('hidden');
    }

    this.tickerEl.style.opacity = String(ergonomics.hudMinimalOpacity);
    this.snkCornerLeftEl.style.opacity = String(ergonomics.hudMinimalOpacity);
    this.snkCornerRightEl.style.opacity = String(ergonomics.hudMinimalOpacity);

    const isSnkDisc = discipline === 'snooker15' || discipline === 'snooker6';
    if (isSnkDisc && !this.isMenuOpen()) {
      const timelineSig = `${rules.snookerFrameTimeline.length}_${rules.shotCount}`;
      if (this.snkCornerLeftEl.dataset.sig !== timelineSig) {
        this.snkCornerLeftEl.dataset.sig = timelineSig;
        const p0Beads = rules.snookerFrameTimeline
          .filter((b) => (b.player ?? 0) === 0)
          .slice(-36);
        const p1Beads = rules.snookerFrameTimeline
          .filter((b) => b.player === 1)
          .slice(-36);
        const renderCornerBeads = (
          list: typeof rules.snookerFrameTimeline,
          sideTag: string
        ) =>
          list
            .map((bead, idx) =>
              bead.kind === 'turn_switch'
                ? `<span class="snk-bead" title="交换球权">${renderSnookerSphereSVG('#f8f6ee', '', `cb_w_${sideTag}_${idx}`)}</span>`
                : `<span class="snk-bead" title="+${bead.pointValue}">${renderSnookerSphereSVG(bead.colorHex, '', `cb_p_${sideTag}_${idx}`)}</span>`
            )
            .join('');
        this.snkCornerLeftEl.innerHTML = renderCornerBeads(p0Beads, 'L');
        this.snkCornerRightEl.innerHTML = renderCornerBeads(p1Beads, 'R');
        this.snkCornerLeftEl.classList.toggle('hidden', p0Beads.length === 0);
        this.snkCornerRightEl.classList.toggle('hidden', p1Beads.length === 0);
      }
    } else {
      this.snkCornerLeftEl.classList.add('hidden');
      this.snkCornerRightEl.classList.add('hidden');
    }

    const potMask = balls.map((b) => (b.phase === 'potted' ? '0' : '1')).join('');
    const snkTallySig = rules.snookerBreakTallies.map((t) => `${t.key}:${t.count}`).join(',');
    const clockWholeSec =
      params.shotClockRemainingSec !== null && params.shotClockRemainingSec !== undefined
        ? Math.ceil(params.shotClockRemainingSec)
        : -1;
    const tickerSig = [
      activeRoom.roomId,
      rules.playerNames[0],
      rules.playerNames[1],
      rules.currentPlayer,
      rules.scores[0],
      rules.scores[1],
      rules.framesWon[0],
      rules.framesWon[1],
      rules.config.raceTo,
      rules.currentBreak,
      rules.consecutiveFouls[0],
      rules.consecutiveFouls[1],
      clockWholeSec,
      discipline,
      mode,
      rules.isBreakShot ? 'B' : 'P',
      rules.poolOpenTable ? '1' : '0',
      rules.playerGroups[0] ?? 'n',
      rules.playerGroups[1] ?? 'n',
      rules.snookerOnRed ? 'r' : 'c',
      rules.nominatedColorId,
      rules.snookerNominationLocked ? 'L' : 'A',
      rules.isFreeBallActive ? 'FB' : 'N',
      rules.nominatedFreeBallId ?? 'nf',
      rules.clearanceColorIndex,
      rules.isInClearancePhase ? '1' : '0',
      snkTallySig,
      rules.snookerFrameTimeline.length,
      rules.calledPocketIndex ?? 'n',
      rules.activeCueBallId,
      rules.ballInHand || '0',
      potMask,
    ].join('_');

    if (this.tickerEl.dataset.sig !== tickerSig) {
      this.tickerEl.dataset.sig = tickerSig;
      this.tickerEl.innerHTML = `
        ${this.buildTopCenterScoreboardHTML(activeRoom, rules, balls, discipline, mode, clockWholeSec)}
        ${this.buildContextualRuleChipsHTML(rules, balls)}
      `;

      this.tickerEl.querySelectorAll('[data-nom]').forEach((btn) =>
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.actions.onNominateSnookerColor(Number((btn as HTMLElement).dataset.nom));
        })
      );
      this.tickerEl.querySelectorAll('[data-pkt]').forEach((btn) =>
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.actions.onCallPoolPocket(Number((btn as HTMLElement).dataset.pkt));
        })
      );
    }

    const nowMs = performance.now();
    if (nowMs - this.lastWatermarkUpdateMs > 250 || !this.watermarkEl.textContent) {
      this.lastWatermarkUpdateMs = nowMs;
      const speedLockTag = speedLockCapMs > 0 ? ` · ${speedLockCapMs.toFixed(1)}m/s` : '';
      this.watermarkEl.textContent = `[${activeCueSlot + 1}] ${cue.name.split(' · ')[0]}${speedLockTag} · ${Math.round(params.fps)} FPS · Esc 菜单`;
    }

    if (params.showSpinContext) {
      this.spinReticleEl.classList.add('visible');
      const tipProfile = TIP_PHYSICS[cue.tipHardness];
      const safePct = Math.round(
        tipProfile.maxSafeOffsetRatio * (0.65 + 0.35 * cue.chalkLevel) * 86
      );
      this.spinSafeRingEl.style.width = `${safePct}%`;
      this.spinSafeRingEl.style.height = `${safePct}%`;

      const dotX = 50 + params.tipOffsetX * 38;
      const dotY = 50 - params.tipOffsetY * 38;
      this.spinDotEl.style.left = `${dotX}%`;
      this.spinDotEl.style.top = `${dotY}%`;

      const vLbl =
        params.tipOffsetY > 0.08
          ? `高 ${Math.round(params.tipOffsetY * 100)}%`
          : params.tipOffsetY < -0.08
            ? `低 ${Math.round(-params.tipOffsetY * 100)}%`
            : '中';
      const hLbl =
        params.tipOffsetX > 0.08
          ? `右 ${Math.round(params.tipOffsetX * 100)}%`
          : params.tipOffsetX < -0.08
            ? `左 ${Math.round(-params.tipOffsetX * 100)}%`
            : '';
      this.spinReadoutEl.innerHTML = `${vLbl}${hLbl ? ` · ${hLbl}` : ''}<br><span style="color:#7dd3fc;font-size:11px;">${params.squirtDeg >= 0 ? '+' : ''}${params.squirtDeg.toFixed(2)}°</span>`;
    } else {
      this.spinReticleEl.classList.remove('visible');
    }

    if (params.showBridgeContext) {
      this.bridgeBadgeEl.classList.add('visible');
      this.bridgeBadgeEl.textContent = `${params.effectiveElevDeg.toFixed(1)}° · ${Math.round(params.bridgeDistanceM * 100)} cm`;
    } else {
      this.bridgeBadgeEl.classList.remove('visible');
    }

    if (params.isStroking) {
      this.strokeHairlineEl.classList.add('visible');
      const pct = Math.min(100, Math.round((params.pullBackMeters / 0.32) * 100));
      this.strokeFillEl.style.width = `${pct}%`;
    } else {
      this.strokeHairlineEl.classList.remove('visible');
    }

    if (params.isHoldingHelp && !this.isMenuOpen()) {
      this.holdHelpEl.classList.add('visible');
      this.keyGuideBtnEl.classList.add('active');
    } else {
      this.holdHelpEl.classList.remove('visible');
      this.keyGuideBtnEl.classList.remove('active');
    }

    if (replay.isReplaying && replay.activeRecord) {
      this.replayBarEl.style.display = 'flex';
      this.syncReplayBarDOM(replay);
    } else {
      this.replayBarEl.style.display = 'none';
      delete this.replayBarEl.dataset.sig;
    }
  }

  private buildContextualRuleChipsHTML(rules: CueSportRuleEngine, balls: BallState[]): string {
    if (rules.isRulelessMode() || rules.mode === 'drill') return '';
    const chips: string[] = [];

    if (
      rules.config.threeFoulLoss &&
      rules.consecutiveFouls[rules.currentPlayer] === 2 &&
      (rules.discipline === 'american9' ||
        rules.discipline === 'heyball' ||
        rules.discipline === 'american8')
    ) {
      chips.push(
        `<div style="font-size:11px;font-weight:800;color:#fecaca;background:rgba(127,29,29,0.78);border:1px solid rgba(248,113,113,0.55);border-radius:99px;padding:1.5px 10px;">
          两犯警告 · 本杆再犯直接判负
        </div>`
      );
    }

    if (
      rules.discipline !== 'snooker15' &&
      rules.discipline !== 'snooker6' &&
      rules.isCallPocketRequiredNow(balls) &&
      rules.calledPocketIndex !== null
    ) {
      const pNames = ['左上袋', '中上袋', '右上袋', '左下袋', '中下袋', '右下袋'];
      const pLbl = pNames[rules.calledPocketIndex] ?? '';
      if (pLbl) {
        chips.push(
          `<div style="font-size:11px;font-weight:700;color:#fde047;background:rgba(10,14,22,0.78);border:1px solid rgba(253,224,71,0.35);border-radius:99px;padding:1.5px 10px;">
            指袋：${pLbl} (按 F 切换)
          </div>`
        );
      }
    }

    return chips.length > 0
      ? `<div style="display:flex;gap:6px;align-items:center;">${chips.join('')}</div>`
      : '';
  }

  private buildTopCenterScoreboardHTML(
    room: BilliardRoomConfig,
    rules: CueSportRuleEngine,
    balls: BallState[],
    discipline: DisciplineId,
    mode: GameMode,
    clockWholeSec = -1
  ): string {
    const byId = new Map<number, BallState>();
    for (let i = 0; i < balls.length; i++) {
      byId.set(balls[i].id, balls[i]);
    }

    const renderSlot = (id: number, isTargetOn = false): string => {
      const b = byId.get(id);
      if (!b || b.phase === 'potted') {
        return `<span class="sp-ball-slot empty" data-ball-slot="${id}"></span>`;
      }
      return `<span class="sp-ball-slot ${isTargetOn ? 'target-on' : ''}" data-ball-slot="${id}">${renderMini3DBallSVG(b)}</span>`;
    };

    const isFreeOrDrill = rules.isRulelessMode() || mode === 'drill';
    const isPointsGame =
      discipline === 'snooker15' ||
      discipline === 'snooker6' ||
      discipline === 'carom3' ||
      discipline === 'carom1' ||
      discipline === 'pyramid';

    const p0Raw = rules.playerNames[0];
    const p1Raw = rules.playerNames[1];
    const p0Name = escapeHtml(p0Raw);
    const p1Name = escapeHtml(p1Raw);
    const p0Initial = room.seats[0].occupantType === 'ai_bot' ? 'AI' : escapeHtml(p0Raw[0]?.toUpperCase() ?? 'A');
    const p1Initial = room.seats[1].occupantType === 'ai_bot' ? 'AI' : escapeHtml(p1Raw[0]?.toUpperCase() ?? 'B');
    const p0Hex = room.seats[0].avatarHex || '#38bdf8';
    const p1Hex = room.seats[1].avatarHex || '#f59e0b';

    const bih0 = !isFreeOrDrill && rules.ballInHand && rules.currentPlayer === 0;
    const bih1 = !isFreeOrDrill && rules.ballInHand && rules.currentPlayer === 1;
    const brk0 = isPointsGame && rules.currentPlayer === 0 && rules.currentBreak > 0;
    const brk1 = isPointsGame && rules.currentPlayer === 1 && rules.currentBreak > 0;

    // Only Carom is a single-frame points race; Russian Pyramid plays Race-to-N frames of 8 balls each!
    const isSingleRaceToPoints = discipline === 'carom3' || discipline === 'carom1';

    const clockClass =
      clockWholeSec >= 0 && clockWholeSec <= 5
        ? 'danger'
        : clockWholeSec >= 0 && clockWholeSec <= 10
          ? 'warn'
          : '';
    const clockHTML =
      clockWholeSec >= 0
        ? `<span class="sp-shot-clock ${clockClass}" id="hud-shot-clock" title="出杆剩余时间">${clockWholeSec}s</span>`
        : '';

    const drillProgressLabel =
      mode === 'drill'
        ? rules.drillGoal?.targetValue
          ? `特训 ${rules.scores[0]} / ${rules.drillGoal.targetValue}`
          : `残局特训 · 已得 ${rules.scores[0]}`
        : '散台 (M)';

    const upperHTML = isFreeOrDrill
      ? `<div class="sp-upper-bar" style="grid-template-columns:1fr auto;">
          <div class="sp-player-wing active">
            <span class="sp-avatar-dot" style="background:${p0Hex};">${p0Initial}</span>
            <span class="sp-player-name">${p0Name}</span>
            ${rules.currentBreak > 0 ? `<span class="sp-break-tag">+${rules.currentBreak}</span>` : ''}
          </div>
          <div class="sp-center-frames">
            <span class="sp-race-target">${drillProgressLabel}</span>
            ${clockHTML}
          </div>
        </div>`
      : `<div class="sp-upper-bar">
          <div class="sp-player-wing ${rules.currentPlayer === 0 ? 'active' : ''}">
            <span class="sp-avatar-dot" style="background:${p0Hex};">${p0Initial}</span>
            <span class="sp-player-name">${p0Name}</span>
            ${rules.currentPlayer === 0 ? '<span class="sp-turn-bar"></span>' : ''}
            ${bih0 ? '<span class="sp-bih-icon" title="自由球 (M)">M</span>' : ''}
            ${isPointsGame ? `<span class="sp-pts-pill">${rules.scores[0]}</span>` : ''}
            ${brk0 ? `<span class="sp-break-tag">+${rules.currentBreak}</span>` : ''}
          </div>
          <div class="sp-center-frames">
            ${
              isSingleRaceToPoints
                ? `<span class="sp-race-target">抢 ${rules.config.raceTo} 分</span>`
                : `<span class="sp-frame-num">${rules.framesWon[0]}</span>
                   <span class="sp-race-target">(${rules.config.raceTo})</span>
                   <span class="sp-frame-num">${rules.framesWon[1]}</span>`
            }
            ${clockHTML}
          </div>
          <div class="sp-player-wing right ${rules.currentPlayer === 1 ? 'active' : ''}">
            ${brk1 ? `<span class="sp-break-tag">+${rules.currentBreak}</span>` : ''}
            ${isPointsGame ? `<span class="sp-pts-pill">${rules.scores[1]}</span>` : ''}
            ${bih1 ? '<span class="sp-bih-icon" title="自由球 (M)">M</span>' : ''}
            ${rules.currentPlayer === 1 ? '<span class="sp-turn-bar"></span>' : ''}
            <span class="sp-player-name">${p1Name}</span>
            <span class="sp-avatar-dot" style="background:${p1Hex};">${p1Initial}</span>
          </div>
        </div>`;

    let targetStripHTML = '';
    let ballsHTML = '';
    if (discipline === 'heyball' || discipline === 'american8') {
      const isHeyball = discipline === 'heyball';
      const solidTerm = isHeyball ? '全色·小号' : '纯色·小号';
      const stripeTerm = '花色·大号';
      const isUnassigned =
        !isFreeOrDrill && (rules.poolOpenTable || rules.playerGroups[0] === null);

      if (isFreeOrDrill) {
        // Free practice / drill: neutral centered 15-ball rack without attributing groups to seats
        const solids = [1, 2, 3, 4, 5, 6, 7];
        const stripes = [9, 10, 11, 12, 13, 14, 15];
        ballsHTML = `<div class="sp-balls-bar unassigned">
          <div class="sp-neutral-rack">
            ${solids.map((id) => renderSlot(id)).join('')}
            <span class="sp-tray-sep"></span>
            ${renderSlot(8)}
            <span class="sp-tray-sep"></span>
            ${stripes.map((id) => renderSlot(id)).join('')}
          </div>
        </div>`;
      } else if (isUnassigned) {
        // Before groups are legally claimed ("未分球"): NEVER dock Solids under Alice or Stripes under Bob!
        const calloutText = rules.isBreakShot
          ? '开球 · 未分球'
          : isHeyball
            ? '未分球 · 可打全色小号 (1-7) 或 花色大号 (9-15)'
            : '开放球台 · 可选纯色小号 (1-7) 或 花色大号 (9-15)';
        targetStripHTML = `<div class="sp-target-bar open-table"><span class="sp-target-dot open"></span><span>${calloutText}</span></div>`;

        const solids = [1, 2, 3, 4, 5, 6, 7];
        const stripes = [9, 10, 11, 12, 13, 14, 15];
        ballsHTML = `<div class="sp-balls-bar unassigned" title="当前尚未分球，台面花色未绑定至选手">
          <span class="sp-unassigned-wing">待分球</span>
          <div class="sp-neutral-rack">
            ${solids.map((id) => renderSlot(id)).join('')}
            <span class="sp-tray-sep"></span>
            ${renderSlot(8)}
            <span class="sp-tray-sep"></span>
            ${stripes.map((id) => renderSlot(id)).join('')}
          </div>
          <span class="sp-unassigned-wing right">待分球</span>
        </div>`;
      } else {
        // Groups legally assigned: dock each player's claimed group directly beneath their name!
        const p0Stripes = rules.playerGroups[0] === 'stripes';
        const leftIds = p0Stripes ? [9, 10, 11, 12, 13, 14, 15] : [1, 2, 3, 4, 5, 6, 7];
        const rightIds = p0Stripes ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15];
        const activeIds = rules.currentPlayer === 0 ? leftIds : rightIds;
        const activeGroup = rules.playerGroups[rules.currentPlayer];
        const activeGroupCleared = activeIds.every((id) => byId.get(id)?.phase === 'potted');

        const targetDesc = activeGroupCleared
          ? '目标：黑 8 决胜球'
          : activeGroup === 'solids'
            ? `目标：${solidTerm} (1-7)`
            : `目标：${stripeTerm} (9-15)`;
        const dotKind = activeGroupCleared
          ? 'eight'
          : activeGroup === 'solids'
            ? 'solids'
            : 'stripes';
        targetStripHTML = `<div class="sp-target-bar assigned"><span class="sp-target-dot ${dotKind}"></span><span>${targetDesc}</span></div>`;

        ballsHTML = `<div class="sp-balls-bar">
          <div class="sp-ball-group left ${rules.currentPlayer === 0 ? 'shooter-group' : 'inactive-group'}">${leftIds.map((id) => renderSlot(id)).join('')}</div>
          <div class="sp-ball-group center">${renderSlot(8, activeGroupCleared)}</div>
          <div class="sp-ball-group right ${rules.currentPlayer === 1 ? 'shooter-group' : 'inactive-group'}">${rightIds.map((id) => renderSlot(id)).join('')}</div>
        </div>`;
      }
    } else if (discipline === 'american9') {
      let lowestId = -1;
      for (let id = 1; id <= 9; id++) {
        const b = byId.get(id);
        if (b && b.phase !== 'potted') {
          lowestId = id;
          break;
        }
      }
      if (!isFreeOrDrill && lowestId > 0) {
        const nineText = rules.isBreakShot
          ? '开球 · 首碰 1 号球'
          : lowestId === 9
            ? '目标：9 号决胜球'
            : `目标：最小号 ${lowestId} 号球`;
        targetStripHTML = `<div class="sp-target-bar assigned"><span class="sp-target-dot nine"></span><span>${nineText}</span></div>`;
      }
      const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9];
      ballsHTML = `<div class="sp-balls-bar single-row">
        ${ids.map((id) => renderSlot(id, !isFreeOrDrill && id === lowestId)).join('')}
      </div>`;
    } else if (discipline === 'pyramid') {
      if (!isFreeOrDrill) {
        const pyrText = rules.isBreakShot
          ? '开球 · 红母球撞击球堆'
          : '目标：任选台面球作母球互击入袋';
        targetStripHTML = `<div class="sp-target-bar open-table"><span class="sp-target-dot open"></span><span>${pyrText}</span></div>`;
      }
      // Show all 16 Russian Pyramid balls (#0 burgundy striker + #1..#15 ivory) and highlight active striker!
      const ids = Array.from({ length: 16 }, (_, i) => i);
      ballsHTML = `<div class="sp-balls-bar single-row">
        ${ids.map((id) => renderSlot(id, id === rules.activeCueBallId)).join('')}
      </div>`;
    } else if (discipline === 'snooker15' || discipline === 'snooker6') {
      // Authentic Snooker Hall Digital Scoreboard:
      // 1) Current Target Ball ("当前击打": 红球 / 指定彩球 / 清彩 / 自由球)
      // 2) Active Break Compact Tally ("本杆": 3D coloured balls with internal count digits!)
      // 3) Cumulative Frame Potted Timeline ("累计": chronological spheres separated by solid 3D White Balls ⚪ on turn switches!)
      const colorMeta: Record<number, { shortZh: string; hex: string; pts: number }> = {
        22: { shortZh: '黄球', hex: '#eab308', pts: 2 },
        23: { shortZh: '绿球', hex: '#16a34a', pts: 3 },
        24: { shortZh: '棕球', hex: '#a16207', pts: 4 },
        25: { shortZh: '蓝球', hex: '#2563eb', pts: 5 },
        26: { shortZh: '粉球', hex: '#ec4899', pts: 6 },
        27: { shortZh: '黑球', hex: '#1e293b', pts: 7 },
      };

      const redsLeft = balls.filter((b) => b.spec.group === 'red' && b.phase !== 'potted').length;
      let targetSphereHex = '#dc2626';
      let targetLabelZh = `红球 ×${redsLeft}`;
      let showInlineColorPicker = false;

      if (rules.isFreeBallActive) {
        const fb = rules.nominatedFreeBallId !== null ? byId.get(rules.nominatedFreeBallId) : null;
        targetSphereHex = fb ? fb.spec.primaryColor : '#10b981';
        const fbMeta =
          fb && colorMeta[fb.id]
            ? colorMeta[fb.id].shortZh
            : fb && fb.spec.group === 'red'
              ? '红球'
              : '任选';
        targetLabelZh = `自由球 · ${fbMeta}`;
        showInlineColorPicker = !isFreeOrDrill;
      } else if (rules.isInClearancePhase) {
        const legal = rules.getLegalTargetBallIds(balls);
        const cid = legal[0] ?? 27;
        const cm = colorMeta[cid] ?? colorMeta[27];
        targetSphereHex = cm.hex;
        targetLabelZh = `${cm.shortZh} (${cm.pts})`;
      } else if (rules.snookerOnRed) {
        targetSphereHex = '#dc2626';
        targetLabelZh = `红球 ×${redsLeft}`;
      } else {
        const cm = colorMeta[rules.nominatedColorId] ?? colorMeta[27];
        targetSphereHex = cm.hex;
        targetLabelZh = `${cm.shortZh} (${cm.pts})`;
        showInlineColorPicker = !rules.isRulelessMode();
      }

      const activeSelectedNom = rules.isFreeBallActive
        ? rules.nominatedFreeBallId
        : rules.nominatedColorId;
      const inlinePickerHTML = showInlineColorPicker
        ? `<span class="snk-color-picker-inline hud-interactive">
            ${([22, 23, 24, 25, 26, 27] as const)
              .filter((cid) => byId.get(cid) && byId.get(cid)!.phase !== 'potted')
              .map((cid) => {
                const cm = colorMeta[cid];
                const sel = activeSelectedNom === cid ? 'selected' : '';
                return `<button class="snk-color-dot-btn ${sel}" data-nom="${cid}" title="指定${cm.shortZh} (${cm.pts}分)">
                  ${renderSnookerSphereSVG(cm.hex, '', `pk_${cid}`)}
                </button>`;
              })
              .join('')}
          </span>`
        : '';

      const breakBallsHTML =
        rules.snookerBreakTallies.length > 0
          ? rules.snookerBreakTallies
              .map(
                (t, idx) =>
                  `<span class="snk-tally-ball" title="本杆 ${t.count} 颗">${renderSnookerSphereSVG(t.colorHex, String(t.count), `bt_${idx}`)}</span>`
              )
              .join('') +
            `<span class="sp-break-tag" style="margin-left:3px;">单杆 ${rules.currentBreak}</span>`
          : `<span class="snk-section-tag">单杆 0</span>`;

      const metrics = rules.computeSnookerScoreMetrics(balls);
      let clinchBadgeHTML = '';
      if (metrics.isOver) {
        clinchBadgeHTML = `<span class="snk-metric-chip over">已超 ${metrics.overPoints} · 需${metrics.snookersRequired}杆</span>`;
      } else if (metrics.diff === metrics.remaining && metrics.remaining > 0) {
        clinchBadgeHTML = `<span class="snk-metric-chip warn">平超分线 · 差1超分</span>`;
      } else if (metrics.remaining > 0) {
        clinchBadgeHTML = `<span class="snk-metric-chip">差 ${metrics.pointsToClinch} 超分</span>`;
      }

      const snookerMetricsHTML = `
        <div class="snk-metrics-box" title="分差 | 台面最高剩余分 | 超分状态">
          <span class="snk-metric-chip">分差 <b>${metrics.diff}</b></span>
          <span class="snk-metric-chip">剩余 <b>${metrics.remaining}</b></span>
          ${clinchBadgeHTML}
        </div>
      `;

      ballsHTML = `
        <div class="snk-status-row">
          <div class="snk-target-box">
            <span class="snk-section-tag">击打</span>
            <span class="snk-target-pill ${rules.isFreeBallActive ? 'free-active' : ''}">
              <span class="snk-tally-ball" style="width:16px;height:16px;">${renderSnookerSphereSVG(targetSphereHex, '', 'tgt_on')}</span>
              <span>${targetLabelZh}</span>
            </span>
            ${inlinePickerHTML}
          </div>
          ${snookerMetricsHTML}
          <div class="snk-break-box">
            ${breakBallsHTML}
          </div>
        </div>
      `;
    } else {
      if (!isFreeOrDrill) {
        const reqCush = rules.config.caromRequiredCushions ?? (discipline === 'carom3' ? 3 : 1);
        targetStripHTML = `<div class="sp-target-bar assigned"><span class="sp-target-dot open"></span><span>目标：吃满 ${reqCush} 库并双碰其余两球</span></div>`;
      }
      // Carom 3-ball tray (0 = White P1, 2 = Red Center, 1 = Yellow P2)
      ballsHTML = `<div class="sp-balls-bar">
        <div class="sp-ball-group left">${renderSlot(0, rules.activeCueBallId === 0)}</div>
        <div class="sp-ball-group center">${renderSlot(2)}</div>
        <div class="sp-ball-group right">${renderSlot(1, rules.activeCueBallId === 1)}</div>
      </div>`;
    }

    return `<div class="sp-score-capsule">${upperHTML}${targetStripHTML}${ballsHTML}</div>`;
  }

  private syncReplayBarDOM(replay: ShotReplaySystem): void {
    const rec = replay.activeRecord!;
    const cams: Array<[ReplayCameraMode, string]> = [
      ['free_orbit', '自由视角'],
      ['broadcast', '转播'],
      ['follow_cue', '跟球'],
      ['pocket_closeup', '袋口'],
      ['pov', '第一视角'],
    ];
    const speeds = [0.15, 0.25, 0.5, 1.0, 2.0];
    // Only rebuild DOM when switching to a different shot record; update pause, speed & camera active states in-place so `#rp-scrub` is NEVER destroyed!
    const sig = `${rec.shotNumber}_${rec.duration.toFixed(3)}_${rec.isFoul ? 'F' : 'L'}`;

    if (this.replayBarEl.dataset.sig !== sig) {
      this.replayBarEl.dataset.sig = sig;
      const durSafe = Math.max(0.1, rec.duration);
      const foulT =
        rec.isFoul && rec.foulTimeSec !== null && rec.foulTimeSec !== undefined
          ? Math.max(0, Math.min(durSafe, rec.foulTimeSec))
          : null;
      const foulPct = foulT !== null ? ((foulT / durSafe) * 100).toFixed(2) : null;
      const foulBannerHTML = rec.isFoul
        ? `<div class="replay-foul-banner" id="rp-foul-banner">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0;">
              <span class="replay-foul-badge">犯规标注</span>
              <span class="replay-foul-reason">${escapeHtml(rec.foulReasonZh || rec.summaryText || '犯规')}</span>
              ${rec.refereeAuditZh ? `<span class="replay-foul-audit">${escapeHtml(rec.refereeAuditZh)}</span>` : ''}
            </div>
            ${
              foulT !== null
                ? `<button class="replay-foul-jump-btn" id="rp-jump-foul" title="定位到犯规发生时刻">跳至犯规点 (${foulT.toFixed(2)}s)</button>`
                : ''
            }
          </div>`
        : rec.refereeAuditZh
          ? `<div class="replay-legal-audit" id="rp-legal-audit">${escapeHtml(rec.refereeAuditZh)}</div>`
          : '';

      this.replayBarEl.innerHTML = `
        ${foulBannerHTML}
        <div class="replay-row">
          <div style="display:flex;gap:5px;align-items:center;">
            <button class="hud-btn primary" id="rp-play" title="播放 / 暂停 (Space)" style="display:inline-flex;align-items:center;justify-content:center;min-width:34px;">${replay.isPaused ? SVG_ICON_PLAY : SVG_ICON_PAUSE}</button>
            ${speeds
              .map(
                (sp) =>
                  `<button class="hud-btn ${Math.abs(replay.playbackSpeed - sp) < 0.01 ? 'active' : ''}" data-rpspd="${sp}">${sp}x</button>`
              )
              .join('')}
          </div>
          <div style="display:flex;gap:4px;">
            ${cams
              .map(
                ([m, lbl]) =>
                  `<button class="hud-btn ${replay.cameraMode === m ? 'active' : ''}" data-rpcam="${m}">${lbl}</button>`
              )
              .join('')}
          </div>
          <div style="display:flex;gap:5px;">
            <button class="hud-btn" id="rp-json">导出</button>
            <button class="hud-btn" id="rp-exit">退出 (P)</button>
          </div>
        </div>
        <div class="replay-row">
          <span id="rp-clock" style="font-size:11px;color:#94a3b8;min-width:85px;"></span>
          <div class="replay-scrub-wrap">
            <input type="range" id="rp-scrub" min="0" max="${durSafe.toFixed(3)}" step="0.005" value="${replay.currentTime.toFixed(3)}" style="accent-color:${rec.isFoul ? '#fb7185' : '#38bdf8'};cursor:pointer;" />
            ${foulPct !== null ? `<span class="replay-foul-pin" style="left:${foulPct}%;" title="犯规发生时刻 ${foulT!.toFixed(2)}s"></span>` : ''}
          </div>
          <span class="replay-cam-tip">左键拖拽旋转 · 右键/WASD平移 · 滚轮缩放</span>
        </div>
      `;

      this.replayBarEl.querySelector('#rp-jump-foul')?.addEventListener('click', () => {
        if (foulT !== null) {
          this.actions.onReplaySeek(Math.max(0, foulT - 0.04));
        }
      });

      this.replayBarEl.querySelector('#rp-play')!.addEventListener('click', () =>
        this.actions.onReplayTogglePause()
      );
      this.replayBarEl.querySelector('#rp-json')!.addEventListener('click', () =>
        this.actions.onExportReplayJson()
      );
      this.replayBarEl.querySelector('#rp-exit')!.addEventListener('click', () =>
        this.actions.onCloseReplay()
      );
      this.replayBarEl.querySelectorAll('[data-rpspd]').forEach((b) =>
        b.addEventListener('click', () =>
          this.actions.onReplaySetSpeed(parseFloat((b as HTMLElement).dataset.rpspd!))
        )
      );
      this.replayBarEl.querySelectorAll('[data-rpcam]').forEach((b) =>
        b.addEventListener('click', () =>
          this.actions.onReplaySetCamera((b as HTMLElement).dataset.rpcam as ReplayCameraMode)
        )
      );
      this.replayBarEl.querySelector('#rp-scrub')!.addEventListener('input', (e) =>
        this.actions.onReplaySeek(parseFloat((e.target as HTMLInputElement).value))
      );
    }

    const playBtn = this.replayBarEl.querySelector('#rp-play') as HTMLElement | null;
    if (playBtn && playBtn.dataset.paused !== String(replay.isPaused)) {
      playBtn.dataset.paused = String(replay.isPaused);
      playBtn.innerHTML = replay.isPaused ? SVG_ICON_PLAY : SVG_ICON_PAUSE;
    }

    this.replayBarEl.querySelectorAll('[data-rpspd]').forEach((b) => {
      const sp = parseFloat((b as HTMLElement).dataset.rpspd || '1');
      b.classList.toggle('active', Math.abs(replay.playbackSpeed - sp) < 0.01);
    });
    this.replayBarEl.querySelectorAll('[data-rpcam]').forEach((b) => {
      const m = (b as HTMLElement).dataset.rpcam;
      b.classList.toggle('active', replay.cameraMode === m);
    });

    const scrub = this.replayBarEl.querySelector('#rp-scrub') as HTMLInputElement | null;
    if (scrub && document.activeElement !== scrub) scrub.value = replay.currentTime.toFixed(3);
    const clk = this.replayBarEl.querySelector('#rp-clock');
    if (clk) clk.textContent = `${replay.currentTime.toFixed(2)}s / ${rec.duration.toFixed(2)}s`;
  }

  public renderActiveModal(): void {
    if (!this.stateSnapshot) return;
    if (this.activeModal === null) {
      this.cueShowcase.unmount();
      this.modalHostEl.innerHTML = '';
      return;
    }

    if (this.activeModal === 'main_menu') {
      this.cueShowcase.unmount();
      this.renderOpeningMainMenu(this.stateSnapshot);
      return;
    }

    if (this.activeModal === 'pause_hub') {
      this.cueShowcase.unmount();
      this.renderPauseHubModal(this.stateSnapshot);
      return;
    }

    if (this.activeModal === 'foul_decision') {
      this.cueShowcase.unmount();
      this.renderFoulModal();
      return;
    }

    if (this.activeModal === 'frame_over') {
      this.cueShowcase.unmount();
      this.renderFrameOverModal(this.stateSnapshot);
      return;
    }

    if (this.activeTab !== 'cue_armory') {
      this.cueShowcase.unmount();
    }

    const s = this.stateSnapshot;
    const tabs: Array<{ id: MenuTabId; label: string }> = [
      { id: 'controls', label: '操控' },
      { id: 'aim_aids', label: '辅助线' },
      { id: 'cue_armory', label: '球杆库' },
      { id: 'rules_venue', label: '球房设定' },
    ];

    this.modalHostEl.innerHTML = `
      <div class="sim-menu-backdrop hud-interactive">
        <div class="sim-menu-shell">
          <div class="sim-menu-sidebar">
            <div>
              <div class="sim-brand-title">游戏设置</div>
              ${tabs
                .map(
                  (t) =>
                    `<button class="sim-nav-btn ${this.activeTab === t.id ? 'active' : ''}" data-tab="${t.id}">${t.label}</button>`
                )
                .join('')}
            </div>
            <div class="sim-sidebar-footer">
              ${
                this.settingsOpenedFromMainMenu
                  ? `<button class="sim-resume-btn" id="btn-goto-mainmenu">返回主菜单</button>`
                  : `<button class="sim-exit-main-btn" id="btn-goto-mainmenu">返回主菜单</button>
                     <button class="sim-resume-btn" id="btn-sim-resume">继续游戏</button>`
              }
            </div>
          </div>
          <div class="sim-menu-content" id="sim-tab-body"></div>
        </div>
      </div>
    `;

    this.modalHostEl.querySelector('#btn-goto-mainmenu')!.addEventListener('click', () => {
      this.editingRoomDraft = null;
      this.editingIsNewRoom = false;
      this.settingsOpenedFromMainMenu = false;
      this.openMainMenu();
    });
    this.modalHostEl.querySelector('#btn-sim-resume')?.addEventListener('click', () => {
      this.editingRoomDraft = null;
      this.editingIsNewRoom = false;
      this.settingsOpenedFromMainMenu = false;
      this.closeModal();
      this.actions.onResumePlay();
    });
    this.modalHostEl.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = (btn as HTMLElement).dataset.tab as MenuTabId;
        this.renderActiveModal();
      });
    });

    const body = this.modalHostEl.querySelector('#sim-tab-body') as HTMLElement;
    switch (this.activeTab) {
      case 'cue_armory':
        this.fillCueArmoryTab(body, s);
        break;
      case 'aim_aids':
        this.fillAimAidsTab(body, s);
        break;
      case 'rules_venue':
        this.fillRulesVenueTab(body, s);
        break;
      case 'controls':
        this.fillControlsTab(body, s);
        break;
    }
  }

  /* =========================================================================
     OPENING LIVE-3D BILLIARD ROOM LOBBY (`球房大厅` — Multiplayer-Ready Room Cards!)
     ========================================================================= */
  private renderOpeningMainMenu(
    s: NonNullable<StudioHUDController['stateSnapshot']>
  ): void {
    this.modalHostEl.innerHTML = `
      <div class="opening-menu-overlay hud-interactive">
        <div class="opening-topbar">
          <div class="opening-brand">
            <span class="opening-brand-dot"></span>
            <span>PURECUE</span>
          </div>

          <div class="opening-nav-actions">
            <button class="glass-action-btn primary" id="om-new-room">+ 新建球房</button>
            <button class="glass-action-btn" id="om-armory">球杆库</button>
            <button class="glass-action-btn" id="om-keyguide">键位指南</button>
            <button class="glass-action-btn" id="om-settings">设置</button>
            ${
              this.hasEnteredTableOnce
                ? `<button class="glass-action-btn" id="om-resume">返回球台</button>`
                : ''
            }
          </div>
        </div>

        <div class="opening-bottom-deck">
          <div class="discipline-poster-grid">
            ${s.rooms
              .map((rm) => {
                const p0 = formatSeatDisplayName(rm.seats[0]);
                const p1 = formatSeatDisplayName(rm.seats[1]);
                const tag =
                  rm.ruleMode === 'free_table'
                    ? '散台'
                    : rm.discipline === 'carom3' || rm.discipline === 'carom1'
                      ? `${rm.rules.raceTo}分`
                      : `抢${rm.rules.raceTo}`;
                const isActive =
                  this.hasEnteredTableOnce && s.activeRoom.roomId === rm.roomId;
                return `
                <div class="discipline-poster-card ${isActive ? 'active' : ''}" data-room-id="${rm.roomId}" data-odisc="${rm.discipline}">
                  <button class="room-gear-btn" data-room-edit="${rm.roomId}" title="球房设定">${SVG_ICON_GEAR}</button>
                  <div class="poster-art-wrap">${renderDisciplinePosterSVG(rm.discipline, rm.conditions.clothColor)}</div>
                  <div class="room-card-head">
                    <div class="poster-card-title">${escapeHtml(rm.roomName)}</div>
                    <span class="room-race-tag">${tag}</span>
                  </div>
                  <div class="room-seats-strip">
                    <span class="room-seat-chip"><span class="room-seat-dot" style="background:${rm.seats[0].avatarHex};"></span>${escapeHtml(p0)}</span>
                    ${
                      rm.ruleMode === 'free_table'
                        ? `<span style="color:#94a3b8;font-size:10.5px;">任意摆球</span>`
                        : `<span style="color:#64748b;font-weight:700;font-size:10.5px;">VS</span>
                           <span class="room-seat-chip"><span class="room-seat-dot" style="background:${rm.seats[1].avatarHex};"></span>${escapeHtml(p1)}</span>`
                    }
                  </div>
                </div>`;
              })
              .join('')}
          </div>

          <details class="advanced-drawer" style="background:rgba(10,14,22,0.78);backdrop-filter:blur(12px);">
            <summary><span class="drawer-arrow">${SVG_ICON_CHEVRON}</span><span>残局训练</span></summary>
            <div class="advanced-drawer-body">
              <div class="drill-mini-grid">
                ${PRO_DRILLS.map(
                  (dr) => `
                  <div class="drill-mini-card" data-odrill="${dr.id}">
                    <span style="width:8px;height:8px;border-radius:50%;background:#38bdf8;flex-shrink:0;"></span>
                    <span class="drill-mini-title">${dr.titleZh}</span>
                  </div>`
                ).join('')}
              </div>
            </div>
          </details>
        </div>
      </div>
    `;

    this.modalHostEl.querySelectorAll('[data-room-edit]').forEach((btn) =>
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const rid = (btn as HTMLElement).dataset.roomEdit!;
        const found = s.rooms.find((r) => r.roomId === rid);
        if (found) {
          this.settingsOpenedFromMainMenu = true;
          this.editingRoomDraft = cloneRoomConfig(found);
          this.editingIsNewRoom = false;
          this.activeTab = 'rules_venue';
          this.activeModal = 'pause_menu';
          this.renderActiveModal();
        }
      })
    );

    this.modalHostEl.querySelectorAll('[data-room-id]').forEach((card) =>
      card.addEventListener('click', () => {
        const rid = (card as HTMLElement).dataset.roomId!;
        const found = s.rooms.find((r) => r.roomId === rid);
        if (found) {
          this.editingRoomDraft = null;
          this.editingIsNewRoom = false;
          this.closeModal();
          this.actions.onEnterRoom(found);
          this.actions.onResumePlay();
        }
      })
    );

    this.modalHostEl.querySelector('#om-new-room')!.addEventListener('click', () => {
      const nextNum = s.rooms.length + 1;
      this.settingsOpenedFromMainMenu = true;
      this.editingRoomDraft = createRoomForDiscipline({
        roomId: `custom_room_${Date.now()}`,
        roomName: `${nextNum}号厅 · 自定义球房`,
        discipline: 'heyball',
        venueTheme: 'classic_club',
        raceTo: 7,
        isCustom: true,
      });
      this.editingIsNewRoom = true;
      this.activeTab = 'rules_venue';
      this.activeModal = 'pause_menu';
      this.renderActiveModal();
    });

    this.modalHostEl.querySelectorAll('[data-odrill]').forEach((card) =>
      card.addEventListener('click', () => {
        const dr = PRO_DRILLS.find((x) => x.id === (card as HTMLElement).dataset.odrill);
        if (dr) {
          this.closeModal();
          this.actions.onStartDrill(dr);
          this.actions.onResumePlay();
        }
      })
    );

    this.modalHostEl.querySelector('#om-armory')!.addEventListener('click', () => {
      this.settingsOpenedFromMainMenu = true;
      this.editingRoomDraft = null;
      this.activeTab = 'cue_armory';
      this.activeModal = 'pause_menu';
      this.renderActiveModal();
    });

    this.modalHostEl.querySelector('#om-keyguide')!.addEventListener('click', () => {
      this.settingsOpenedFromMainMenu = true;
      this.editingRoomDraft = null;
      this.activeTab = 'controls';
      this.activeModal = 'pause_menu';
      this.renderActiveModal();
    });

    this.modalHostEl.querySelector('#om-settings')!.addEventListener('click', () => {
      this.settingsOpenedFromMainMenu = true;
      this.editingRoomDraft = null;
      this.activeTab = 'controls';
      this.activeModal = 'pause_menu';
      this.renderActiveModal();
    });

    this.modalHostEl.querySelector('#om-resume')?.addEventListener('click', () => {
      this.editingRoomDraft = null;
      this.closeModal();
      this.actions.onResumePlay();
    });
  }

  private renderPauseHubModal(
    s: NonNullable<StudioHUDController['stateSnapshot']>
  ): void {
    const roomTitle = s.activeRoom.roomName;
    const hasReplay = s.shotHistory.length > 0;
    this.modalHostEl.innerHTML = `
      <div class="sim-menu-backdrop hud-interactive">
        <div class="pause-hub-card">
          <div class="pause-hub-title">游戏暂停</div>
          <div class="pause-hub-sub">${escapeHtml(roomTitle)}</div>
          <div class="pause-hub-actions">
            <button class="pause-hub-btn primary" id="ph-resume">继续游戏 (Esc)</button>
            <button class="pause-hub-btn" id="ph-restart">重新开局</button>
            ${hasReplay ? `<button class="pause-hub-btn" id="ph-replay">上一杆回放 (P)</button>` : ''}
            <button class="pause-hub-btn" id="ph-keyguide">键位指南 (H)</button>
            <button class="pause-hub-btn" id="ph-settings">游戏设置</button>
            <button class="pause-hub-btn exit" id="ph-mainmenu">返回主菜单</button>
          </div>
        </div>
      </div>
    `;

    this.modalHostEl.querySelector('#ph-resume')!.addEventListener('click', () => {
      this.closeModal();
      this.actions.onResumePlay();
    });
    this.modalHostEl.querySelector('#ph-restart')!.addEventListener('click', () => {
      this.closeModal();
      this.actions.onRestartCurrentFrame();
      this.actions.onResumePlay();
    });
    this.modalHostEl.querySelector('#ph-replay')?.addEventListener('click', () => {
      this.closeModal();
      this.actions.onOpenReplay();
    });
    this.modalHostEl.querySelector('#ph-keyguide')!.addEventListener('click', () => {
      this.closeModal();
      this.actions.onToggleKeyGuide?.();
    });
    this.modalHostEl.querySelector('#ph-settings')!.addEventListener('click', () => {
      this.settingsOpenedFromMainMenu = false;
      this.activeModal = 'pause_menu';
      this.renderActiveModal();
    });
    this.modalHostEl.querySelector('#ph-mainmenu')!.addEventListener('click', () => {
      this.editingRoomDraft = null;
      this.editingIsNewRoom = false;
      this.openMainMenu();
    });
  }

  /* =========================================================================
     TAB: 3D CUE ARMORY (`球杆库`)
     ========================================================================= */
  private computeCueVisualRatings(cue: CueSpec): {
    power: number;
    spin: number;
    accuracy: number;
    forgiveness: number;
  } {
    const tip = TIP_PHYSICS[cue.tipHardness];
    const power = Math.min(
      100,
      Math.round(((cue.massOz - 9) / 15) * 42 + ((tip.restitution - 0.65) / 0.24) * 58)
    );
    const spin = Math.min(
      100,
      Math.round(((tip.friction - 0.5) / 0.34) * 65 + ((14.2 - cue.tipDiameterMm) / 5.2) * 35)
    );
    const accuracy = Math.min(100, Math.round((1.05 - cue.shaftDeflectionFactor) * 95));
    const forgiveness = Math.min(
      100,
      Math.round(((cue.tipDiameterMm - 8.8) / 5.2) * 52 + tip.maxSafeOffsetRatio * 58)
    );
    return { power, spin, accuracy, forgiveness };
  }

  private fillCueArmoryTab(
    body: HTMLElement,
    s: NonNullable<StudioHUDController['stateSnapshot']>
  ): void {
    const slotIdx = s.activeCueSlot;
    const cue = { ...s.cueCase[slotIdx] };
    const slotNames = ['1 主战杆', '2 冲球杆', '3 跳球杆', '4 加长杆'];
    const focusBtns: Array<[ShowcaseFocusZone, string]> = [
      ['full', '全景'],
      ['tip_ferrule', '皮头'],
      ['forearm_inlay', '前肢'],
      ['butt_wrap', '后把'],
    ];

    body.innerHTML = `
      <div class="cue-showcase-stage">
        <canvas class="cue-showcase-canvas" id="cue-showcase-canvas"></canvas>
        <div class="cue-stage-header">
          <div class="cue-stage-title">${cue.name}</div>
          <div class="cue-stage-sub">${cue.tipDiameterMm.toFixed(1)} mm · ${cue.massOz.toFixed(1)} oz</div>
        </div>
        <div class="cue-stage-cam-bar">
          ${focusBtns
            .map(
              ([z, lbl]) =>
                `<button class="cue-cam-pill ${this.activeShowcaseFocus === z ? 'active' : ''}" data-focus="${z}">${lbl}</button>`
            )
            .join('')}
        </div>
      </div>

      <div class="cue-bag-slots">
        ${slotNames
          .map((nm, idx) => {
            const sc = s.cueCase[idx];
            return `
            <button class="cue-slot-pill ${idx === slotIdx ? 'active' : ''}" data-slot="${idx}">
              <div style="font-size:11px;color:#7dd3fc;font-weight:700;">${nm}</div>
              <div style="font-size:12.5px;color:#ffffff;font-weight:700;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${sc.name.split(' · ')[0]}</div>
            </button>`;
          })
          .join('')}
      </div>

      <div class="cue-gallery-grid">
        ${CUE_PRESETS.map((p) => {
          const r = this.computeCueVisualRatings(p);
          const isEquipped = cue.id === p.id;
          return `
            <div class="cue-visual-card ${isEquipped ? 'equipped' : ''}" data-cpreset="${p.id}">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="font-weight:700;font-size:12.5px;color:#ffffff;">${p.name.split(' · ')[0]}</span>
                <span style="font-size:10.5px;color:${p.accentHex ?? '#fde047'};">${isEquipped ? '已装备' : `${p.tipDiameterMm.toFixed(1)}mm`}</span>
              </div>
              <div class="cue-svg-box">${renderCueCardIllustrationSVG(p)}</div>
              <div class="cue-stats-grid">
                <div class="stat-bar-row"><span>力</span><div class="stat-bar-track"><div class="stat-bar-fill" style="width:${r.power}%"></div></div></div>
                <div class="stat-bar-row"><span>旋</span><div class="stat-bar-track"><div class="stat-bar-fill" style="width:${r.spin}%"></div></div></div>
                <div class="stat-bar-row"><span>准</span><div class="stat-bar-track"><div class="stat-bar-fill" style="width:${r.accuracy}%"></div></div></div>
                <div class="stat-bar-row"><span>稳</span><div class="stat-bar-track"><div class="stat-bar-fill" style="width:${r.forgiveness}%"></div></div></div>
              </div>
            </div>`;
        }).join('')}
      </div>

      <details class="advanced-drawer">
        <summary><span class="drawer-arrow">${SVG_ICON_CHEVRON}</span><span>配件改装</span></summary>
        <div class="advanced-drawer-body">
          <div class="settings-grid-2">
            <div class="slider-row">
              <span class="slider-row-label">皮头直径</span>
              <input type="range" id="i-tipd" min="9.2" max="13.8" step="0.1" value="${cue.tipDiameterMm}" />
              <span class="slider-row-val" id="c-tipd">${cue.tipDiameterMm.toFixed(1)}mm</span>
            </div>
            <div class="slider-row">
              <span class="slider-row-label">球杆配重</span>
              <input type="range" id="i-mass" min="9.5" max="24.5" step="0.2" value="${cue.massOz}" />
              <span class="slider-row-val" id="c-mass">${cue.massOz.toFixed(1)}oz</span>
            </div>
            <div class="slider-row">
              <span class="slider-row-label">前肢塞偏</span>
              <input type="range" id="i-sq" min="0" max="1.05" step="0.03" value="${cue.shaftDeflectionFactor}" />
              <span class="slider-row-val" id="c-sq">${Math.round(cue.shaftDeflectionFactor * 100)}%</span>
            </div>
            <div class="option-row">
              <span class="slider-row-label">皮头硬度</span>
              <select id="i-hard">
                ${(Object.keys(TIP_PHYSICS) as TipHardness[])
                  .map(
                    (h) =>
                      `<option value="${h}" ${cue.tipHardness === h ? 'selected' : ''}>${TIP_PHYSICS[h].labelZh.split(' ')[0]}</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div class="option-row">
              <span class="slider-row-label">前肢材质</span>
              <select id="i-shaft">
                <option value="ash" ${cue.shaftMaterial === 'ash' ? 'selected' : ''}>白蜡木</option>
                <option value="maple" ${cue.shaftMaterial === 'maple' ? 'selected' : ''}>硬枫木</option>
                <option value="carbon" ${cue.shaftMaterial === 'carbon' ? 'selected' : ''}>碳纤维</option>
              </select>
            </div>
            <div class="option-row">
              <span class="slider-row-label">先角材质</span>
              <select id="i-ferr">
                <option value="brass" ${cue.ferruleMaterial === 'brass' ? 'selected' : ''}>黄铜</option>
                <option value="titanium" ${cue.ferruleMaterial === 'titanium' ? 'selected' : ''}>钛合金</option>
                <option value="juma" ${cue.ferruleMaterial === 'juma' ? 'selected' : ''}>象牙白</option>
                <option value="carbon" ${cue.ferruleMaterial === 'carbon' ? 'selected' : ''}>黑电木</option>
              </select>
            </div>
            <div class="option-row">
              <span class="slider-row-label">后把木材</span>
              <select id="i-butt">
                <option value="ebony" ${cue.buttWood === 'ebony' ? 'selected' : ''}>乌木</option>
                <option value="rosewood" ${cue.buttWood === 'rosewood' ? 'selected' : ''}>紫檀</option>
                <option value="tulipwood" ${cue.buttWood === 'tulipwood' ? 'selected' : ''}>郁金香木</option>
                <option value="purpleheart" ${cue.buttWood === 'purpleheart' ? 'selected' : ''}>紫芯木</option>
                <option value="walnut" ${cue.buttWood === 'walnut' ? 'selected' : ''}>胡桃木</option>
                <option value="birdseye" ${cue.buttWood === 'birdseye' ? 'selected' : ''}>鸟眼枫</option>
                <option value="carbon_matte" ${cue.buttWood === 'carbon_matte' ? 'selected' : ''}>哑光碳</option>
              </select>
            </div>
            <div class="option-row">
              <span class="slider-row-label">握把包裹</span>
              <select id="i-wrap">
                <option value="wrapless" ${cue.wrapStyle === 'wrapless' ? 'selected' : ''}>光把</option>
                <option value="leather" ${cue.wrapStyle === 'leather' ? 'selected' : ''}>真皮</option>
                <option value="linen" ${cue.wrapStyle === 'linen' ? 'selected' : ''}>亚麻线</option>
                <option value="rubber" ${cue.wrapStyle === 'rubber' ? 'selected' : ''}>胶把</option>
              </select>
            </div>
            <label class="toggle-row">
              <span>尾部加长把</span>
              <input type="checkbox" id="i-ext" ${cue.hasExtension ? 'checked' : ''} />
            </label>
            <label class="toggle-row">
              <span>自动巧克粉</span>
              <input type="checkbox" id="i-achk" ${cue.autoChalk ? 'checked' : ''} />
            </label>
          </div>
        </div>
      </details>
    `;

    const canvas = body.querySelector('#cue-showcase-canvas') as HTMLCanvasElement;
    requestAnimationFrame(() => {
      if (this.activeModal === 'pause_menu' && this.activeTab === 'cue_armory') {
        this.cueShowcase.mountToCanvas(canvas, cue);
        this.cueShowcase.setFocusZone(this.activeShowcaseFocus, true);
      }
    });

    body.querySelectorAll('[data-focus]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const z = (btn as HTMLElement).dataset.focus as ShowcaseFocusZone;
        this.activeShowcaseFocus = z;
        body.querySelectorAll('[data-focus]').forEach((el) => el.classList.remove('active'));
        btn.classList.add('active');
        this.cueShowcase.setFocusZone(z, true);
      })
    );

    body.querySelectorAll('[data-slot]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onSelectCueSlot(Number((b as HTMLElement).dataset.slot));
        this.renderActiveModal();
      })
    );

    body.querySelectorAll('[data-cpreset]').forEach((b) =>
      b.addEventListener('click', () => {
        const p = CUE_PRESETS.find((x) => x.id === (b as HTMLElement).dataset.cpreset);
        if (p) {
          this.actions.onUpdateCueInSlot(slotIdx, { ...p });
          this.renderActiveModal();
        }
      })
    );

    const emitCustom = () => {
      cue.id = 'custom_workshop';
      cue.tipDiameterMm = parseFloat((body.querySelector('#i-tipd') as HTMLInputElement).value);
      cue.massOz = parseFloat((body.querySelector('#i-mass') as HTMLInputElement).value);
      cue.tipHardness = (body.querySelector('#i-hard') as HTMLSelectElement).value as TipHardness;
      cue.shaftDeflectionFactor = parseFloat((body.querySelector('#i-sq') as HTMLInputElement).value);
      cue.shaftMaterial = (body.querySelector('#i-shaft') as HTMLSelectElement).value as ShaftMaterial;
      cue.ferruleMaterial = (body.querySelector('#i-ferr') as HTMLSelectElement).value as FerruleMaterial;
      cue.buttWood = (body.querySelector('#i-butt') as HTMLSelectElement).value as ButtWood;
      cue.wrapStyle = (body.querySelector('#i-wrap') as HTMLSelectElement).value as WrapStyle;
      cue.hasExtension = (body.querySelector('#i-ext') as HTMLInputElement).checked;
      cue.autoChalk = (body.querySelector('#i-achk') as HTMLInputElement).checked;

      (body.querySelector('#c-tipd') as HTMLElement).textContent = `${cue.tipDiameterMm.toFixed(1)}mm`;
      (body.querySelector('#c-mass') as HTMLElement).textContent = `${cue.massOz.toFixed(1)}oz`;
      (body.querySelector('#c-sq') as HTMLElement).textContent = `${Math.round(cue.shaftDeflectionFactor * 100)}%`;

      this.actions.onUpdateCueInSlot(slotIdx, { ...cue });
      this.cueShowcase.setCueSpec(cue);
    };

    for (const sel of [
      '#i-tipd',
      '#i-mass',
      '#i-hard',
      '#i-sq',
      '#i-shaft',
      '#i-ferr',
      '#i-butt',
      '#i-wrap',
      '#i-ext',
      '#i-achk',
    ]) {
      body.querySelector(sel)!.addEventListener('input', emitCustom);
    }
  }

  /* =========================================================================
     TAB: VISUAL AIMING LINES (`辅助线`)
     ========================================================================= */
  private fillAimAidsTab(
    body: HTMLElement,
    s: NonNullable<StudioHUDController['stateSnapshot']>
  ): void {
    let aids = { ...s.aids };

    const presets: Array<[AimAidPresetId, string]> = [
      ['shooters_pro', '光学精瞄'],
      ['standard_dual', '标准双线'],
      ['short_club', '短虚线'],
      ['corridor_drill', '球宽走廊'],
      ['pro_master', '双库全线'],
      ['off', '关闭'],
    ];

    const styles: Array<[AimLineStyle, string]> = [
      ['optical', '光学'],
      ['solid', '实线'],
      ['dashed', '虚线'],
      ['dotted', '点阵'],
      ['corridor', '球宽'],
    ];

    const colors: Array<[AimLineColorPreset, string]> = [
      ['classic_white', '#f8fafc'],
      ['cyan_ice', '#38bdf8'],
      ['emerald_neon', '#34d399'],
      ['amber_gold', '#fde047'],
    ];

    const ghosts: Array<[GhostBallStyle, string]> = [
      ['fresnel', '光学球'],
      ['ring', '圆环'],
      ['crystal', '水晶球'],
      ['off', '关'],
    ];

    body.innerHTML = `
      <div class="visual-card-row">
        ${presets
          .map(
            ([pid, title]) => `
          <div class="visual-tile ${aids.aimPreset === pid ? 'active' : ''}" data-apreset="${pid}">
            <div class="visual-tile-art">${renderAimPresetSVG(pid)}</div>
            <div class="visual-tile-title">${title}</div>
          </div>`
          )
          .join('')}
      </div>

      <div class="settings-grid-2">
        <div class="option-row">
          <span class="slider-row-label">线条样式</span>
          <div class="seg-pills">
            ${styles
              .map(
                ([id, lbl]) =>
                  `<button class="seg-pill ${aids.aimLineStyle === id && aids.geometricAimLine ? 'active' : ''}" data-lstyle="${id}">${lbl}</button>`
              )
              .join('')}
          </div>
        </div>

        <div class="option-row">
          <span class="slider-row-label">线条配色</span>
          <div class="dot-swatch-group">
            ${colors
              .map(
                ([id, hex]) =>
                  `<button class="dot-swatch ${aids.lineColorPreset === id ? 'active' : ''}" data-lcol="${id}" style="background:${hex};"></button>`
              )
              .join('')}
          </div>
        </div>

        <div class="slider-row">
          <span class="slider-row-label">主线长度</span>
          <input type="range" id="s-alen" min="0" max="4.0" step="0.1" value="${aids.geometricAimLine ? aids.aimLineLengthM : 0}" />
          <span class="slider-row-val" id="v-alen">${aids.geometricAimLine ? `${aids.aimLineLengthM.toFixed(1)}m` : '关'}</span>
        </div>

        <div class="slider-row">
          <span class="slider-row-label">目标球线</span>
          <input type="range" id="s-olen" min="0" max="3.2" step="0.1" value="${aids.objectBallPath ? aids.objectLineLengthM : 0}" />
          <span class="slider-row-val" id="v-olen">${aids.objectBallPath && aids.objectLineLengthM > 0.05 ? `${aids.objectLineLengthM.toFixed(1)}m` : '关'}</span>
        </div>

        <div class="slider-row">
          <span class="slider-row-label">母球走位线</span>
          <input type="range" id="s-clen" min="0" max="3.0" step="0.1" value="${aids.realDeflectedPath ? aids.cuePathLengthM : 0}" />
          <span class="slider-row-val" id="v-clen">${aids.realDeflectedPath && aids.cuePathLengthM > 0.05 ? `${aids.cuePathLengthM.toFixed(1)}m` : '关'}</span>
        </div>

        <div class="option-row">
          <span class="slider-row-label">吃库反弹</span>
          <div class="seg-pills">
            ${([0, 1, 2] as Array<0 | 1 | 2>)
              .map(
                (b) =>
                  `<button class="seg-pill ${aids.cushionBounces === b ? 'active' : ''}" data-lbounce="${b}">${b === 0 ? '关' : `${b}库`}</button>`
              )
              .join('')}
          </div>
        </div>

        <div class="option-row">
          <span class="slider-row-label">假想球</span>
          <div class="seg-pills">
            ${ghosts
              .map(
                ([id, lbl]) =>
                  `<button class="seg-pill ${(aids.ghostBall ? aids.ghostBallStyle : 'off') === id ? 'active' : ''}" data-lghost="${id}">${lbl}</button>`
              )
              .join('')}
          </div>
        </div>

        <div class="slider-row">
          <span class="slider-row-label">线条粗细</span>
          <input type="range" id="s-lthick" min="0.6" max="2.2" step="0.1" value="${aids.lineThicknessScale}" />
          <span class="slider-row-val" id="v-lthick">${aids.lineThicknessScale.toFixed(1)}x</span>
        </div>

        <div class="slider-row">
          <span class="slider-row-label">不透明度</span>
          <input type="range" id="s-lopac" min="0.2" max="1.0" step="0.05" value="${aids.lineOpacity}" />
          <span class="slider-row-val" id="v-lopac">${Math.round(aids.lineOpacity * 100)}%</span>
        </div>

        <label class="toggle-row">
          <span>击球轨迹彩带</span>
          <input type="checkbox" id="a-rib" ${aids.postShotRibbon ? 'checked' : ''} />
        </label>
      </div>

      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="hud-btn ${s.sandboxEnabled ? 'active' : ''}" id="tr-sandbox">任意摆球 (M)</button>
        <button class="hud-btn" id="tr-save-bm">保存球型</button>
        ${s.hasBookmark ? `<button class="hud-btn" id="tr-load-bm">读取球型</button>` : ''}
        <button class="hud-btn primary" id="tr-open-replay">慢放回放 (P)</button>
      </div>
    `;

    body.querySelectorAll('[data-apreset]').forEach((el) =>
      el.addEventListener('click', () => {
        const pid = (el as HTMLElement).dataset.apreset as AimAidPresetId;
        aids = buildAimAidPreset(pid, aids);
        this.actions.onUpdateTrainingAids({ ...aids });
        this.renderActiveModal();
      })
    );

    body.querySelectorAll('[data-lstyle]').forEach((el) =>
      el.addEventListener('click', () => {
        aids.aimLineStyle = (el as HTMLElement).dataset.lstyle as AimLineStyle;
        aids.geometricAimLine = true;
        if (aids.aimLineLengthM < 0.2) aids.aimLineLengthM = 2.2;
        if (aids.aimPreset === 'off') aids.aimPreset = 'shooters_pro';
        this.actions.onUpdateTrainingAids({ ...aids });
        this.renderActiveModal();
      })
    );

    body.querySelectorAll('[data-lcol]').forEach((el) =>
      el.addEventListener('click', () => {
        aids.lineColorPreset = (el as HTMLElement).dataset.lcol as AimLineColorPreset;
        this.actions.onUpdateTrainingAids({ ...aids });
        this.renderActiveModal();
      })
    );

    body.querySelectorAll('[data-lbounce]').forEach((el) =>
      el.addEventListener('click', () => {
        aids.cushionBounces = Number((el as HTMLElement).dataset.lbounce) as 0 | 1 | 2;
        if (aids.aimPreset === 'off') aids.aimPreset = 'shooters_pro';
        this.actions.onUpdateTrainingAids({ ...aids });
        this.renderActiveModal();
      })
    );

    body.querySelectorAll('[data-lghost]').forEach((el) =>
      el.addEventListener('click', () => {
        const g = (el as HTMLElement).dataset.lghost as GhostBallStyle;
        aids.ghostBallStyle = g;
        aids.ghostBall = g !== 'off';
        if (g !== 'off' && aids.aimPreset === 'off') aids.aimPreset = 'standard_dual';
        this.actions.onUpdateTrainingAids({ ...aids });
        this.renderActiveModal();
      })
    );

    const syncSliders = () => {
      const alen = parseFloat((body.querySelector('#s-alen') as HTMLInputElement).value);
      const olen = parseFloat((body.querySelector('#s-olen') as HTMLInputElement).value);
      const clen = parseFloat((body.querySelector('#s-clen') as HTMLInputElement).value);
      aids.aimLineLengthM = alen;
      aids.geometricAimLine = alen > 0.05;
      aids.objectLineLengthM = olen;
      aids.objectBallPath = olen > 0.05;
      aids.cuePathLengthM = clen;
      aids.realDeflectedPath = clen > 0.05;
      aids.lineThicknessScale = parseFloat((body.querySelector('#s-lthick') as HTMLInputElement).value);
      aids.lineOpacity = parseFloat((body.querySelector('#s-lopac') as HTMLInputElement).value);
      aids.postShotRibbon = (body.querySelector('#a-rib') as HTMLInputElement).checked;
      if ((aids.geometricAimLine || aids.objectBallPath || aids.realDeflectedPath) && aids.aimPreset === 'off') {
        aids.aimPreset = 'standard_dual';
      }

      (body.querySelector('#v-alen') as HTMLElement).textContent = aids.geometricAimLine ? `${alen.toFixed(1)}m` : '关';
      (body.querySelector('#v-olen') as HTMLElement).textContent = aids.objectBallPath ? `${olen.toFixed(1)}m` : '关';
      (body.querySelector('#v-clen') as HTMLElement).textContent = aids.realDeflectedPath ? `${clen.toFixed(1)}m` : '关';
      (body.querySelector('#v-lthick') as HTMLElement).textContent = `${aids.lineThicknessScale.toFixed(1)}x`;
      (body.querySelector('#v-lopac') as HTMLElement).textContent = `${Math.round(aids.lineOpacity * 100)}%`;

      this.actions.onUpdateTrainingAids({ ...aids });
    };

    for (const sel of ['#s-alen', '#s-olen', '#s-clen', '#s-lthick', '#s-lopac', '#a-rib']) {
      body.querySelector(sel)!.addEventListener('input', syncSliders);
    }

    body.querySelector('#tr-open-replay')!.addEventListener('click', () => {
      this.closeModal();
      this.actions.onOpenReplay();
    });
    body.querySelector('#tr-sandbox')!.addEventListener('click', () => {
      this.actions.onToggleSandboxMode();
      this.renderActiveModal();
    });
    body.querySelector('#tr-save-bm')!.addEventListener('click', () => {
      this.actions.onSavePositionBookmark();
      this.renderActiveModal();
    });
    body.querySelector('#tr-load-bm')?.addEventListener('click', () => {
      this.closeModal();
      this.actions.onLoadPositionBookmark();
      this.actions.onResumePlay();
    });
  }

  /* =========================================================================
     TAB: BILLIARD ROOM ARCHITECT (`球房设定` — Table, Seats, Matchup & Rules!)
     ========================================================================= */
  private fillRulesVenueTab(
    body: HTMLElement,
    s: NonNullable<StudioHUDController['stateSnapshot']>
  ): void {
    if (!this.editingRoomDraft) {
      this.editingRoomDraft = cloneRoomConfig(s.activeRoom);
      this.editingIsNewRoom = false;
    }
    const room = this.editingRoomDraft;

    const disciplines: DisciplineId[] = [
      'heyball',
      'snooker15',
      'snooker6',
      'american9',
      'american8',
      'carom3',
      'carom1',
      'pyramid',
    ];
    const venues: Array<[HallThemeId, string]> = [
      ['classic_club', '胡桃木会所'],
      ['crucible_arena', '世锦赛场馆'],
      ['modern_studio', '现代工坊'],
    ];
    const aiTiers: Array<[AIDifficulty, string]> = [
      ['novice', '新手'],
      ['amateur', '进阶'],
      ['semipro', '高手'],
      ['master', '宗师'],
    ];

    const renderSeatCard = (idx: 0 | 1): string => {
      const seat = room.seats[idx];
      const isAi = seat.occupantType === 'ai_bot';
      return `
        <div class="room-seat-card">
          <div class="room-seat-header">
            <span class="room-seat-dot" style="width:12px;height:12px;background:${seat.avatarHex};"></span>
            <input type="text" class="seat-name-input" data-seat-name="${idx}" maxlength="16" value="${escapeHtml(seat.playerName)}" placeholder="${isAi ? AI_DIFFICULTY_ZH[seat.aiDifficulty] : idx === 0 ? 'Alice' : 'Bob'}" />
            <button class="seg-pill ${room.firstBreaker === idx ? 'active' : ''}" data-first-brk="${idx}">先开球</button>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
            <div class="seg-pills">
              <button class="seg-pill ${!isAi ? 'active' : ''}" data-seat-occ="${idx}:local_human">本地玩家</button>
              <button class="seg-pill ${isAi ? 'active' : ''}" data-seat-occ="${idx}:ai_bot">AI</button>
            </div>
            ${
              isAi
                ? `<div class="seg-pills">
                    ${aiTiers
                      .map(
                        ([tid, tlbl]) =>
                          `<button class="seg-pill ${seat.aiDifficulty === tid ? 'active' : ''}" data-seat-ai="${idx}:${tid}">${tlbl}</button>`
                      )
                      .join('')}
                  </div>`
                : ''
            }
          </div>
        </div>
      `;
    };

    const isEditingActiveRoom = !this.editingIsNewRoom && room.roomId === s.activeRoom.roomId;

    body.innerHTML = `
      <div class="room-top-bar">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <input type="text" class="room-name-input" id="rm-title-in" maxlength="22" value="${escapeHtml(room.roomName)}" />
          <div class="seg-pills">
            <button class="seg-pill ${room.ruleMode === 'official_match' ? 'active' : ''}" data-rmode="official_match">标准对局</button>
            <button class="seg-pill ${room.ruleMode === 'free_table' ? 'active' : ''}" data-rmode="free_table">自由散台</button>
          </div>
        </div>
        <div style="display:flex;gap:7px;align-items:center;">
          ${
            room.isCustom && !this.editingIsNewRoom && s.rooms.length > 1
              ? `<button class="hud-btn" id="rm-delete-btn" style="color:#fca5a5;">删除球房</button>`
              : ''
          }
          ${
            isEditingActiveRoom
              ? `<button class="hud-btn" id="rm-apply-live">应用设定</button>`
              : ''
          }
          <button class="hud-btn primary" id="rm-enter-now">${this.editingIsNewRoom ? '创建并进入' : '开局 / 进入球房'}</button>
        </div>
      </div>

      <div class="disc-mini-strip">
        ${disciplines
          .map(
            (d) => `
          <div class="disc-mini-tile ${room.discipline === d ? 'active' : ''}" data-rdisc="${d}">
            ${renderDisciplinePosterSVG(d, room.discipline === d ? room.conditions.clothColor : undefined)}
            <span class="disc-mini-lbl">${DISCIPLINE_META[d].shortZh}</span>
          </div>`
          )
          .join('')}
      </div>

      ${
        room.ruleMode === 'official_match'
          ? `
        <div class="room-vs-grid">
          ${renderSeatCard(0)}
          <div class="room-vs-center">
            <button class="hud-btn" id="rm-swap-seats" title="交换左右席位">${SVG_ICON_SWAP}换位</button>
            <div class="seg-pills">
              <button class="seg-pill ${room.breakOrder === 'alternate_breaks' ? 'active' : ''}" data-brkord="alternate_breaks">轮流开球</button>
              <button class="seg-pill ${room.breakOrder === 'winner_breaks' ? 'active' : ''}" data-brkord="winner_breaks">胜方开球</button>
            </div>
          </div>
          ${renderSeatCard(1)}
        </div>`
          : ''
      }

      <div class="visual-card-row">
        ${venues
          .map(
            ([vid, title]) => `
          <div class="visual-tile ${room.venueTheme === vid ? 'active' : ''}" data-venue="${vid}">
            <div class="visual-tile-art">${renderVenuePosterSVG(vid)}</div>
            <div class="visual-tile-title">${title}</div>
          </div>`
          )
          .join('')}
      </div>

      <div class="settings-grid-2">
        <div class="slider-row">
          <span class="slider-row-label">${room.discipline === 'carom3' || room.discipline === 'carom1' ? '抢分目标' : '抢局目标'}</span>
          <input type="range" id="ri-race" min="1" max="35" step="1" value="${room.rules.raceTo}" />
          <span class="slider-row-val" id="rv-race">${room.rules.raceTo}</span>
        </div>

        <div class="option-row">
          <span class="slider-row-label">台布配色</span>
          <div class="dot-swatch-group">
            ${(Object.keys(CLOTH_COLORS) as ClothColorPreset[])
              .map(
                (c) =>
                  `<button class="dot-swatch ${room.conditions.clothColor === c ? 'active' : ''}" data-ccol="${c}" style="background:${CLOTH_COLORS[c].mainHex};" title="${CLOTH_COLORS[c].labelZh}"></button>`
              )
              .join('')}
          </div>
        </div>

        <div class="option-row">
          <span class="slider-row-label">画质档位</span>
          <div class="seg-pills">
            ${(
              [
                ['competitive_160', '流畅'],
                ['balanced_high', '高清'],
                ['ultra_cinema', '极致'],
              ] as Array<[QualityPresetId, string]>
            )
              .map(
                ([qid, lbl]) =>
                  `<button class="seg-pill ${s.quality === qid ? 'active' : ''}" data-qual="${qid}">${lbl}</button>`
              )
              .join('')}
          </div>
        </div>

        <div class="slider-row">
          <span class="slider-row-label">主音量</span>
          <input type="range" id="t-vol" min="0" max="1" step="0.02" value="${s.volume}" />
          <span class="slider-row-val" id="l-vol">${Math.round(s.volume * 100)}%</span>
        </div>
      </div>

      <details class="advanced-drawer">
        <summary><span class="drawer-arrow">${SVG_ICON_CHEVRON}</span><span>台面与赛规细则</span></summary>
        <div class="advanced-drawer-body">
          <div class="settings-grid-2">
            <div class="slider-row">
              <span class="slider-row-label">袋口松紧</span>
              <input type="range" id="t-tight" min="-0.006" max="0.010" step="0.001" value="${room.conditions.pocketTightnessDeltaM}" />
              <span class="slider-row-val" id="l-tight">${room.conditions.pocketTightnessDeltaM >= 0 ? '+' : ''}${Math.round(room.conditions.pocketTightnessDeltaM * 1000)}mm</span>
            </div>
            <div class="slider-row">
              <span class="slider-row-label">库边弹性</span>
              <input type="range" id="t-cush" min="0.85" max="1.08" step="0.01" value="${room.conditions.cushionRestitutionScale}" />
              <span class="slider-row-val" id="l-cush">${Math.round(room.conditions.cushionRestitutionScale * 100)}%</span>
            </div>
            <div class="slider-row">
              <span class="slider-row-label">球面摩擦</span>
              <input type="range" id="t-bfric" min="0.030" max="0.090" step="0.005" value="${room.conditions.ballFrictionCoeff}" />
              <span class="slider-row-val" id="l-bfric">${room.conditions.ballFrictionCoeff.toFixed(3)}</span>
            </div>
            <div class="option-row">
              <span class="slider-row-label">台布速度</span>
              <select id="t-spd">
                ${(Object.keys(CLOTH_PHYSICS) as ClothSpeedPreset[])
                  .map(
                    (sp) =>
                      `<option value="${sp}" ${room.conditions.clothSpeed === sp ? 'selected' : ''}>${CLOTH_PHYSICS[sp].labelZh.split(' ')[0]}</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div class="option-row">
              <span class="slider-row-label">出杆限时</span>
              <select id="ri-clock">
                <option value="0" ${room.rules.shotClockSeconds === 0 ? 'selected' : ''}>不限时</option>
                <option value="30" ${room.rules.shotClockSeconds === 30 ? 'selected' : ''}>30 秒</option>
                <option value="45" ${room.rules.shotClockSeconds === 45 ? 'selected' : ''}>45 秒</option>
                <option value="60" ${room.rules.shotClockSeconds === 60 ? 'selected' : ''}>60 秒</option>
              </select>
            </div>
            <div class="option-row">
              <span class="slider-row-label">指袋规则</span>
              <select id="ri-call">
                <option value="none" ${room.rules.callPocket === 'none' ? 'selected' : ''}>不指袋</option>
                <option value="eight_only" ${room.rules.callPocket === 'eight_only' ? 'selected' : ''}>仅黑八</option>
                <option value="all_shots" ${room.rules.callPocket === 'all_shots' ? 'selected' : ''}>每杆指袋</option>
              </select>
            </div>
            <div class="option-row">
              <span class="slider-row-label">开球进黑八</span>
              <select id="ri-8brk">
                <option value="rerack" ${room.rules.eightOnBreak === 'rerack' ? 'selected' : ''}>置回置球点</option>
                <option value="win" ${room.rules.eightOnBreak === 'win' ? 'selected' : ''}>黄金开球获胜</option>
                <option value="loss_on_scratch_only" ${room.rules.eightOnBreak === 'loss_on_scratch_only' ? 'selected' : ''}>置回 (洗袋判负)</option>
              </select>
            </div>
            <div class="option-row">
              <span class="slider-row-label">犯规自由球</span>
              <select id="ri-bih">
                <option value="anywhere" ${room.rules.foulBallInHand === 'anywhere' || room.rules.foulBallInHand === 'd_zone' ? 'selected' : ''}>全台 / D区自由球</option>
                <option value="behind_head_string" ${room.rules.foulBallInHand === 'behind_head_string' ? 'selected' : ''}>开球线后自由球</option>
                <option value="play_as_lies" ${room.rules.foulBallInHand === 'play_as_lies' ? 'selected' : ''}>原位击球</option>
              </select>
            </div>
            <label class="toggle-row">
              <span>开球吃库违例</span>
              <input type="checkbox" id="ri-brk4" ${room.rules.breakFourBallsRail ? 'checked' : ''} />
            </label>
            <label class="toggle-row">
              <span>连续三犯判负</span>
              <input type="checkbox" id="ri-3f" ${room.rules.threeFoulLoss ? 'checked' : ''} />
            </label>
            <label class="toggle-row">
              <span>斯诺克未解到复位 (Miss)</span>
              <input type="checkbox" id="ri-snk-miss" ${room.rules.snookerMissRule ? 'checked' : ''} />
            </label>
            <label class="toggle-row">
              <span>斯诺克犯规自由球</span>
              <input type="checkbox" id="ri-snk-free" ${room.rules.snookerFreeBall ? 'checked' : ''} />
            </label>
            <label class="toggle-row">
              <span>俄式任意母球</span>
              <input type="checkbox" id="ri-pyr-any" ${room.rules.pyramidAnyCueBall ? 'checked' : ''} />
            </label>
            <label class="toggle-row">
              <span>俄式自落球得分 (Свояк)</span>
              <input type="checkbox" id="ri-pyr-own" ${room.rules.pyramidOwnBallScores ? 'checked' : ''} />
            </label>
            <div class="slider-row">
              <span class="slider-row-label">开伦库数</span>
              <input type="range" id="ri-cc" min="0" max="5" step="1" value="${room.rules.caromRequiredCushions}" />
              <span class="slider-row-val" id="rv-cc">${room.rules.caromRequiredCushions}库</span>
            </div>
          </div>
        </div>
      </details>
    `;

    body.querySelector('#rm-title-in')!.addEventListener('input', (e) => {
      room.roomName = (e.target as HTMLInputElement).value;
    });

    body.querySelectorAll('[data-seat-name]').forEach((inp) =>
      inp.addEventListener('input', (e) => {
        const idx = Number((inp as HTMLElement).dataset.seatName) as 0 | 1;
        room.seats[idx].playerName = (e.target as HTMLInputElement).value;
      })
    );

    body.querySelectorAll('[data-rmode]').forEach((btn) =>
      btn.addEventListener('click', () => {
        room.ruleMode = (btn as HTMLElement).dataset.rmode as RoomRuleMode;
        this.renderActiveModal();
      })
    );

    body.querySelectorAll('[data-rdisc]').forEach((el) =>
      el.addEventListener('click', () => {
        const nextDisc = (el as HTMLElement).dataset.rdisc as DisciplineId;
        if (room.discipline !== nextDisc) {
          room.discipline = nextDisc;
          const prevTheme = room.venueTheme;
          room.conditions = getDefaultTableConditions(nextDisc);
          room.conditions.hallTheme = prevTheme;
          room.rules = getDefaultRulesForDiscipline(nextDisc);
        }
        this.renderActiveModal();
      })
    );

    body.querySelectorAll('[data-seat-occ]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const [idxStr, occ] = (btn as HTMLElement).dataset.seatOcc!.split(':');
        const idx = Number(idxStr) as 0 | 1;
        room.seats[idx].occupantType = occ as SeatOccupantType;
        if (occ === 'ai_bot') {
          room.seats[idx].playerName = `AI · ${AI_DIFFICULTY_ZH[room.seats[idx].aiDifficulty]}`;
          room.seats[idx].avatarHex = '#ef4444';
        } else {
          room.seats[idx].playerName = idx === 0 ? 'Alice' : 'Bob';
          room.seats[idx].avatarHex = idx === 0 ? '#38bdf8' : '#f59e0b';
        }
        this.renderActiveModal();
      })
    );

    body.querySelectorAll('[data-seat-ai]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const [idxStr, tier] = (btn as HTMLElement).dataset.seatAi!.split(':');
        const idx = Number(idxStr) as 0 | 1;
        room.seats[idx].aiDifficulty = tier as AIDifficulty;
        room.seats[idx].playerName = `AI · ${AI_DIFFICULTY_ZH[tier as AIDifficulty]}`;
        this.renderActiveModal();
      })
    );

    body.querySelectorAll('[data-first-brk]').forEach((btn) =>
      btn.addEventListener('click', () => {
        room.firstBreaker = Number((btn as HTMLElement).dataset.firstBrk) as 0 | 1;
        this.renderActiveModal();
      })
    );

    body.querySelector('#rm-swap-seats')?.addEventListener('click', () => {
      const s0 = { ...room.seats[1], seatIndex: 0 as const };
      const s1 = { ...room.seats[0], seatIndex: 1 as const };
      room.seats = [s0, s1];
      this.renderActiveModal();
    });

    body.querySelectorAll('[data-brkord]').forEach((btn) =>
      btn.addEventListener('click', () => {
        room.breakOrder = (btn as HTMLElement).dataset.brkord as BreakOrderPolicy;
        this.renderActiveModal();
      })
    );

    body.querySelectorAll('[data-venue]').forEach((el) =>
      el.addEventListener('click', () => {
        const v = (el as HTMLElement).dataset.venue as HallThemeId;
        room.venueTheme = v;
        room.conditions.hallTheme = v;
        if (isEditingActiveRoom) {
          this.actions.onUpdateTableConditions({ ...room.conditions });
        }
        this.renderActiveModal();
      })
    );

    body.querySelectorAll('[data-ccol]').forEach((el) =>
      el.addEventListener('click', () => {
        room.conditions.clothColor = (el as HTMLElement).dataset.ccol as ClothColorPreset;
        if (isEditingActiveRoom) {
          this.actions.onUpdateTableConditions({ ...room.conditions });
        }
        this.renderActiveModal();
      })
    );

    body.querySelectorAll('[data-qual]').forEach((el) =>
      el.addEventListener('click', () => {
        this.actions.onUpdateQuality((el as HTMLElement).dataset.qual as QualityPresetId);
        this.renderActiveModal();
      })
    );

    const syncRules = () => {
      room.rules.raceTo = parseInt((body.querySelector('#ri-race') as HTMLInputElement).value, 10);
      room.rules.shotClockSeconds = parseInt(
        (body.querySelector('#ri-clock') as HTMLSelectElement).value,
        10
      );
      room.rules.callPocket = (body.querySelector('#ri-call') as HTMLSelectElement)
        .value as CustomRuleConfig['callPocket'];
      room.rules.eightOnBreak = (body.querySelector('#ri-8brk') as HTMLSelectElement)
        .value as CustomRuleConfig['eightOnBreak'];
      const rawBih = (body.querySelector('#ri-bih') as HTMLSelectElement)
        .value as CustomRuleConfig['foulBallInHand'];
      room.rules.foulBallInHand =
        rawBih === 'anywhere' &&
        (room.discipline === 'snooker15' || room.discipline === 'snooker6')
          ? 'd_zone'
          : rawBih;
      room.rules.breakFourBallsRail = (body.querySelector('#ri-brk4') as HTMLInputElement).checked;
      room.rules.threeFoulLoss = (body.querySelector('#ri-3f') as HTMLInputElement).checked;
      room.rules.snookerMissRule = (body.querySelector('#ri-snk-miss') as HTMLInputElement).checked;
      room.rules.snookerFreeBall = (body.querySelector('#ri-snk-free') as HTMLInputElement).checked;
      room.rules.pyramidAnyCueBall = (body.querySelector('#ri-pyr-any') as HTMLInputElement).checked;
      room.rules.pyramidOwnBallScores = (body.querySelector('#ri-pyr-own') as HTMLInputElement).checked;
      room.rules.caromRequiredCushions = parseInt(
        (body.querySelector('#ri-cc') as HTMLInputElement).value,
        10
      );

      (body.querySelector('#rv-race') as HTMLElement).textContent = String(room.rules.raceTo);
      (body.querySelector('#rv-cc') as HTMLElement).textContent = `${room.rules.caromRequiredCushions}库`;
      if (isEditingActiveRoom) {
        this.actions.onUpdateCustomRules({ ...room.rules });
      }
    };

    for (const sel of [
      '#ri-race',
      '#ri-clock',
      '#ri-call',
      '#ri-8brk',
      '#ri-bih',
      '#ri-brk4',
      '#ri-3f',
      '#ri-snk-miss',
      '#ri-snk-free',
      '#ri-pyr-any',
      '#ri-pyr-own',
      '#ri-cc',
    ]) {
      body.querySelector(sel)!.addEventListener('input', syncRules);
      body.querySelector(sel)!.addEventListener('change', syncRules);
    }

    const syncCondReadouts = () => {
      const tight = parseFloat((body.querySelector('#t-tight') as HTMLInputElement).value);
      const cush = parseFloat((body.querySelector('#t-cush') as HTMLInputElement).value);
      const bfric = parseFloat((body.querySelector('#t-bfric') as HTMLInputElement).value);
      (body.querySelector('#l-tight') as HTMLElement).textContent =
        `${tight >= 0 ? '+' : ''}${Math.round(tight * 1000)}mm`;
      (body.querySelector('#l-cush') as HTMLElement).textContent = `${Math.round(cush * 100)}%`;
      (body.querySelector('#l-bfric') as HTMLElement).textContent = bfric.toFixed(3);
    };

    const syncCondCommit = () => {
      room.conditions.pocketTightnessDeltaM = parseFloat(
        (body.querySelector('#t-tight') as HTMLInputElement).value
      );
      room.conditions.clothSpeed = (body.querySelector('#t-spd') as HTMLSelectElement)
        .value as ClothSpeedPreset;
      room.conditions.cushionRestitutionScale = parseFloat(
        (body.querySelector('#t-cush') as HTMLInputElement).value
      );
      room.conditions.ballFrictionCoeff = parseFloat(
        (body.querySelector('#t-bfric') as HTMLInputElement).value
      );
      syncCondReadouts();
      if (isEditingActiveRoom) {
        this.actions.onUpdateTableConditions({ ...room.conditions });
      }
    };
    for (const sel of ['#t-tight', '#t-cush', '#t-bfric']) {
      body.querySelector(sel)!.addEventListener('input', syncCondReadouts);
    }
    for (const sel of ['#t-tight', '#t-spd', '#t-cush', '#t-bfric']) {
      body.querySelector(sel)!.addEventListener('change', syncCondCommit);
    }

    body.querySelector('#t-vol')!.addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      (body.querySelector('#l-vol') as HTMLElement).textContent = `${Math.round(v * 100)}%`;
      this.actions.onUpdateVolume(v);
    });

    body.querySelector('#rm-apply-live')?.addEventListener('click', () => {
      const committed = cloneRoomConfig(room);
      this.editingRoomDraft = null;
      this.editingIsNewRoom = false;
      this.closeModal();
      this.actions.onSaveRoomConfig(committed, false);
      this.actions.onResumePlay();
    });

    body.querySelector('#rm-enter-now')!.addEventListener('click', () => {
      if (!room.roomName.trim()) {
        room.roomName = `${DISCIPLINE_META[room.discipline].shortZh}球房`;
      }
      const committed = cloneRoomConfig(room);
      this.editingRoomDraft = null;
      this.editingIsNewRoom = false;
      this.closeModal();
      this.actions.onSaveRoomConfig(committed, true);
      this.actions.onResumePlay();
    });

    body.querySelector('#rm-delete-btn')?.addEventListener('click', () => {
      const delId = room.roomId;
      this.editingRoomDraft = null;
      this.editingIsNewRoom = false;
      this.actions.onDeleteCustomRoom(delId);
      this.openMainMenu();
    });
  }

  /* =========================================================================
     TAB: ULTRA-MINIMAL 2-TIER CONTROLS (`操控`)
     ========================================================================= */
  private fillControlsTab(
    body: HTMLElement,
    s: NonNullable<StudioHUDController['stateSnapshot']>
  ): void {
    const erg = { ...s.ergonomics };
    const speedLocks = [
      { cap: 0, label: '关闭' },
      { cap: 0.8, label: '0.8 m/s' },
      { cap: 1.6, label: '1.6 m/s' },
      { cap: 2.7, label: '2.7 m/s' },
      { cap: 4.2, label: '4.2 m/s' },
      { cap: 6.0, label: '6.0 m/s' },
    ];

    body.innerHTML = `
      <div class="settings-list">
        <div class="slider-row">
          <span class="slider-row-label">视角灵敏度</span>
          <input type="range" id="s-yaw" min="0.15" max="2.60" step="0.05" value="${erg.aimYawSensitivity}" />
          <span class="slider-row-val" id="v-yaw">${erg.aimYawSensitivity.toFixed(2)}x</span>
        </div>

        <div class="slider-row">
          <span class="slider-row-label">出杆力度 <span class="slider-row-key">(S)</span></span>
          <input type="range" id="s-strk" min="0.30" max="2.40" step="0.05" value="${erg.strokeSpeedSensitivity}" />
          <span class="slider-row-val" id="v-strk">${erg.strokeSpeedSensitivity.toFixed(2)}x</span>
        </div>

        <div class="slider-row">
          <span class="slider-row-label">移动速度 <span class="slider-row-key">(V)</span></span>
          <input type="range" id="s-look" min="0.30" max="2.40" step="0.05" value="${erg.freeLookSensitivity}" />
          <span class="slider-row-val" id="v-look">${erg.freeLookSensitivity.toFixed(2)}x</span>
        </div>

        <label class="toggle-row">
          <span>反转垂直视角</span>
          <input type="checkbox" id="s-invy" ${erg.invertAimY ? 'checked' : ''} />
        </label>
      </div>

      ${renderUnifiedKeybindGridHTML()}

      <details class="advanced-drawer">
        <summary><span class="drawer-arrow">${SVG_ICON_CHEVRON}</span><span>高级设置</span></summary>
        <div class="advanced-drawer-body">
          <div class="settings-grid-2">
            <div class="slider-row">
              <span class="slider-row-label">精细微调减速 <span class="slider-row-key">(Shift)</span></span>
              <input type="range" id="s-fine" min="0.05" max="0.50" step="0.01" value="${erg.fineAimMultiplier}" />
              <span class="slider-row-val" id="v-fine">${erg.fineAimMultiplier.toFixed(2)}x</span>
            </div>

            <div class="slider-row">
              <span class="slider-row-label">垂直俯仰灵敏度</span>
              <input type="range" id="s-pitch" min="0.00" max="1.80" step="0.05" value="${erg.aimPitchSensitivity}" />
              <span class="slider-row-val" id="v-pitch">${erg.aimPitchSensitivity.toFixed(2)}x</span>
            </div>

            <div class="slider-row">
              <span class="slider-row-label">打点灵敏度 <span class="slider-row-key">(E)</span></span>
              <input type="range" id="s-spin" min="0.25" max="2.40" step="0.05" value="${erg.spinAdjustSensitivity}" />
              <span class="slider-row-val" id="v-spin">${erg.spinAdjustSensitivity.toFixed(2)}x</span>
            </div>

            <div class="slider-row">
              <span class="slider-row-label">抬杆灵敏度 <span class="slider-row-key">(B)</span></span>
              <input type="range" id="s-elev" min="0.25" max="2.40" step="0.05" value="${erg.elevationAdjustSensitivity}" />
              <span class="slider-row-val" id="v-elev">${erg.elevationAdjustSensitivity.toFixed(2)}x</span>
            </div>

            <div class="slider-row">
              <span class="slider-row-label">发力曲线指数</span>
              <input type="range" id="s-gam" min="0.45" max="1.35" step="0.02" value="${erg.strokePowerCurveGamma}" />
              <span class="slider-row-val" id="v-gam">${erg.strokePowerCurveGamma.toFixed(2)}</span>
            </div>

            <div class="option-row">
              <span class="slider-row-label">定速出杆锁</span>
              <select id="s-lockcap">
                ${speedLocks
                  .map(
                    (sl) =>
                      `<option value="${sl.cap}" ${Math.abs(s.speedLockCapMs - sl.cap) < 0.05 ? 'selected' : ''}>${sl.label}</option>`
                  )
                  .join('')}
              </select>
            </div>

            <div class="slider-row">
              <span class="slider-row-label">视线高度</span>
              <input type="range" id="ri-chin" min="4.5" max="20.0" step="0.5" value="${Math.max(4.5, erg.chinHeightCm)}" />
              <span class="slider-row-val" id="rv-chin">${Math.max(4.5, erg.chinHeightCm).toFixed(1)}cm</span>
            </div>

            <div class="slider-row">
              <span class="slider-row-label">主视眼偏置</span>
              <input type="range" id="ri-eye" min="-25" max="25" step="1" value="${erg.dominantEyeOffsetMm}" />
              <span class="slider-row-val" id="rv-eye">${erg.dominantEyeOffsetMm}mm</span>
            </div>

            <div class="slider-row">
              <span class="slider-row-label">默认视野 <span class="slider-row-key">(FOV)</span></span>
              <input type="range" id="ri-fov" min="36" max="55" step="1" value="${erg.stanceFovDeg}" />
              <span class="slider-row-val" id="rv-fov">${erg.stanceFovDeg}°</span>
            </div>

            <div class="slider-row">
              <span class="slider-row-label">界面透明度</span>
              <input type="range" id="s-opac" min="0.0" max="1.0" step="0.05" value="${erg.hudMinimalOpacity}" />
              <span class="slider-row-val" id="v-opac">${Math.round(erg.hudMinimalOpacity * 100)}%</span>
            </div>

            <label class="toggle-row">
              <span>锁定垂直视角</span>
              <input type="checkbox" id="s-lockp" ${erg.lockPitchInStance ? 'checked' : ''} />
            </label>

            <label class="toggle-row">
              <span>反转拉杆方向 <span class="slider-row-key">(S)</span></span>
              <input type="checkbox" id="s-invs" ${erg.invertPullDirection ? 'checked' : ''} />
            </label>

            <label class="toggle-row">
              <span>反转左键推拉方向</span>
              <input type="checkbox" id="s-invlmb" ${erg.invertLmbDolly ? 'checked' : ''} />
            </label>

            <label class="toggle-row">
              <span>反转抬杆方向 <span class="slider-row-key">(B)</span></span>
              <input type="checkbox" id="s-invb" ${erg.invertElevationB ? 'checked' : ''} />
            </label>

            <label class="toggle-row">
              <span>出杆歪斜惩罚</span>
              <input type="checkbox" id="s-strict" ${erg.strictStrokeDeviation ? 'checked' : ''} />
            </label>
          </div>
        </div>
      </details>
    `;

    const sync = () => {
      erg.aimYawSensitivity = parseFloat((body.querySelector('#s-yaw') as HTMLInputElement).value);
      erg.strokeSpeedSensitivity = parseFloat((body.querySelector('#s-strk') as HTMLInputElement).value);
      erg.freeLookSensitivity = parseFloat((body.querySelector('#s-look') as HTMLInputElement).value);
      erg.zoomSensitivity = erg.freeLookSensitivity;
      erg.invertAimY = (body.querySelector('#s-invy') as HTMLInputElement).checked;

      erg.fineAimMultiplier = parseFloat((body.querySelector('#s-fine') as HTMLInputElement).value);
      erg.aimPitchSensitivity = parseFloat((body.querySelector('#s-pitch') as HTMLInputElement).value);
      erg.spinAdjustSensitivity = parseFloat((body.querySelector('#s-spin') as HTMLInputElement).value);
      erg.elevationAdjustSensitivity = parseFloat((body.querySelector('#s-elev') as HTMLInputElement).value);
      erg.strokePowerCurveGamma = parseFloat((body.querySelector('#s-gam') as HTMLInputElement).value);
      erg.chinHeightCm = parseFloat((body.querySelector('#ri-chin') as HTMLInputElement).value);
      erg.dominantEyeOffsetMm = parseInt((body.querySelector('#ri-eye') as HTMLInputElement).value, 10);
      erg.stanceFovDeg = parseInt((body.querySelector('#ri-fov') as HTMLInputElement).value, 10);
      erg.hudMinimalOpacity = parseFloat((body.querySelector('#s-opac') as HTMLInputElement).value);
      erg.lockPitchInStance = (body.querySelector('#s-lockp') as HTMLInputElement).checked;
      erg.invertPullDirection = (body.querySelector('#s-invs') as HTMLInputElement).checked;
      erg.invertLmbDolly = (body.querySelector('#s-invlmb') as HTMLInputElement).checked;
      erg.invertElevationB = (body.querySelector('#s-invb') as HTMLInputElement).checked;
      erg.strictStrokeDeviation = (body.querySelector('#s-strict') as HTMLInputElement).checked;

      (body.querySelector('#v-yaw') as HTMLElement).textContent = `${erg.aimYawSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-strk') as HTMLElement).textContent = `${erg.strokeSpeedSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-look') as HTMLElement).textContent = `${erg.freeLookSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-fine') as HTMLElement).textContent = `${erg.fineAimMultiplier.toFixed(2)}x`;
      (body.querySelector('#v-pitch') as HTMLElement).textContent = `${erg.aimPitchSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-spin') as HTMLElement).textContent = `${erg.spinAdjustSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-elev') as HTMLElement).textContent = `${erg.elevationAdjustSensitivity.toFixed(2)}x`;
      (body.querySelector('#v-gam') as HTMLElement).textContent = erg.strokePowerCurveGamma.toFixed(2);
      (body.querySelector('#rv-chin') as HTMLElement).textContent = `${erg.chinHeightCm.toFixed(1)}cm`;
      (body.querySelector('#rv-eye') as HTMLElement).textContent = `${erg.dominantEyeOffsetMm}mm`;
      (body.querySelector('#rv-fov') as HTMLElement).textContent = `${erg.stanceFovDeg}°`;
      (body.querySelector('#v-opac') as HTMLElement).textContent = `${Math.round(erg.hudMinimalOpacity * 100)}%`;

      this.actions.onUpdateErgonomics({ ...erg });
    };

    for (const sel of [
      '#s-yaw',
      '#s-strk',
      '#s-look',
      '#s-invy',
      '#s-fine',
      '#s-pitch',
      '#s-spin',
      '#s-elev',
      '#s-gam',
      '#ri-chin',
      '#ri-eye',
      '#ri-fov',
      '#s-opac',
      '#s-lockp',
      '#s-invs',
      '#s-invlmb',
      '#s-invb',
      '#s-strict',
    ]) {
      body.querySelector(sel)!.addEventListener('input', sync);
    }

    body.querySelector('#s-lockcap')!.addEventListener('change', (e) => {
      this.actions.onSetSpeedLockCap(parseFloat((e.target as HTMLSelectElement).value));
    });
  }

  private renderFoulModal(): void {
    this.modalHostEl.innerHTML = `
      <div class="sim-menu-backdrop hud-interactive">
        <div style="background:var(--panel-bg);border:1px solid rgba(255,255,255,0.16);border-radius:12px;padding:20px;width:min(380px,90vw);display:flex;flex-direction:column;gap:8px;">
          <div style="font-size:14px;font-weight:700;">犯规裁决</div>
          ${this.pendingFoulDecisions
            .map(
              (d) => `
            <div class="choice-card" data-fdec="${d.id}">
              <div style="font-weight:700;font-size:13px;color:#fff;">${d.labelZh}</div>
            </div>`
            )
            .join('')}
        </div>
      </div>
    `;
    this.modalHostEl.querySelectorAll('[data-fdec]').forEach((el) =>
      el.addEventListener('click', () => {
        const id = (el as HTMLElement).dataset.fdec as 'play_on' | 'replay_opponent' | 'free_ball';
        this.closeModal();
        this.actions.onSnookerFoulDecision(id);
        this.actions.onResumePlay();
      })
    );
  }

  private renderFrameOverModal(s: NonNullable<StudioHUDController['stateSnapshot']>): void {
    const canUndo =
      (s.rules.isRulelessMode() || s.mode === 'drill') && s.shotHistory.length > 0;
    this.modalHostEl.innerHTML = `
      <div class="sim-menu-backdrop hud-interactive">
        <div style="background:var(--panel-bg);border:1px solid rgba(255,255,255,0.16);border-radius:12px;padding:24px;width:min(410px,92vw);text-align:center;display:flex;flex-direction:column;gap:12px;align-items:center;">
          <div style="font-size:16px;font-weight:800;color:#fde047;">${escapeHtml(this.frameSummaryTitle)}</div>
          ${this.frameSummaryDetail ? `<div style="font-size:12.5px;color:#cbd5e1;">${escapeHtml(this.frameSummaryDetail)}</div>` : ''}
          <div style="display:flex;gap:8px;margin-top:4px;flex-wrap:wrap;justify-content:center;">
            <button class="hud-btn" id="btn-fr-menu">主菜单</button>
            ${canUndo ? `<button class="hud-btn" id="btn-fr-undo">重打上杆</button>` : ''}
            <button class="hud-btn" id="btn-fr-rep">回放</button>
            <button class="hud-btn primary" id="btn-fr-next">${s.rules.matchOver || s.rules.isRulelessMode() ? '再来一局' : '下一局'}</button>
          </div>
        </div>
      </div>
    `;
    this.modalHostEl.querySelector('#btn-fr-menu')!.addEventListener('click', () => {
      this.openMainMenu();
    });
    this.modalHostEl.querySelector('#btn-fr-undo')?.addEventListener('click', () => {
      this.actions.onUndoLastShotFromModal?.();
      this.actions.onResumePlay();
    });
    this.modalHostEl.querySelector('#btn-fr-rep')!.addEventListener('click', () => {
      this.closeModal();
      this.actions.onOpenReplay();
    });
    this.modalHostEl.querySelector('#btn-fr-next')!.addEventListener('click', () => {
      this.closeModal();
      this.actions.onNextFrameOrRematch();
      this.actions.onResumePlay();
    });
  }
}
