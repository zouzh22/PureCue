import {
  getDefaultRulesForDiscipline,
  getDefaultTableConditions,
} from './equipment';
import {
  AIDifficulty,
  CustomRuleConfig,
  DisciplineId,
  GameMode,
  HallThemeId,
  TableConditionSpec,
} from './types';

export type SeatOccupantType = 'local_human' | 'ai_bot';
export type RoomRuleMode = 'official_match' | 'free_table';
export type BreakOrderPolicy = 'winner_breaks' | 'alternate_breaks';

export const AI_DIFFICULTY_ZH: Record<AIDifficulty, string> = {
  novice: '新手',
  amateur: '进阶',
  semipro: '高手',
  master: '宗师',
};

/**
 * Network-ready seat descriptor (JSON-serializable for future WebSocket/WebRTC lobby sync).
 */
export interface RoomSeatConfig {
  seatIndex: 0 | 1;
  occupantType: SeatOccupantType;
  playerName: string;
  aiDifficulty: AIDifficulty;
  avatarHex: string;
}

/**
 * First-class Billiard Room configuration encapsulating venue, table discipline,
 * seat roster, break order, match format, ruleset, and physical cloth/pocket conditions.
 */
export interface BilliardRoomConfig {
  roomId: string;
  roomName: string;
  isCustom?: boolean;
  discipline: DisciplineId;
  venueTheme: HallThemeId;
  ruleMode: RoomRuleMode;
  breakOrder: BreakOrderPolicy;
  firstBreaker: 0 | 1;
  seats: [RoomSeatConfig, RoomSeatConfig];
  rules: CustomRuleConfig;
  conditions: TableConditionSpec;
}

export function cloneRoomConfig(room: BilliardRoomConfig): BilliardRoomConfig {
  return {
    ...room,
    seats: [{ ...room.seats[0] }, { ...room.seats[1] }],
    rules: { ...room.rules },
    conditions: { ...room.conditions, hallTheme: room.venueTheme },
  };
}

export function sanitizePlayerDisplayName(rawName: string, seatIndex: 0 | 1): string {
  const trimmed = (rawName ?? '').trim();
  const defaultName = seatIndex === 0 ? 'Alice' : 'Bob';
  if (!trimmed) return defaultName;
  if (
    trimmed === '邹卓恒' ||
    trimmed === '玩家 1 (邹卓恒)' ||
    trimmed === '选手 1' ||
    trimmed === '选手1' ||
    trimmed === '玩家 1'
  ) {
    return 'Alice';
  }
  if (trimmed === '选手 2' || trimmed === '选手2' || trimmed === '玩家 2') {
    return 'Bob';
  }
  return trimmed;
}

export function formatSeatDisplayName(seat: RoomSeatConfig): string {
  if (seat.occupantType === 'ai_bot') {
    const trimmed = seat.playerName.trim();
    if (
      trimmed &&
      !trimmed.startsWith('选手') &&
      trimmed !== '邹卓恒' &&
      trimmed !== 'Alice' &&
      trimmed !== 'Bob'
    ) {
      return trimmed;
    }
    return `AI · ${AI_DIFFICULTY_ZH[seat.aiDifficulty]}`;
  }
  return sanitizePlayerDisplayName(seat.playerName, seat.seatIndex);
}

export function deriveRuleEngineMode(room: BilliardRoomConfig): GameMode {
  if (room.ruleMode === 'free_table') {
    return 'free_sandbox';
  }
  if (
    room.seats[0].occupantType === 'ai_bot' ||
    room.seats[1].occupantType === 'ai_bot'
  ) {
    return 'vs_ai';
  }
  return 'solo_match';
}

export function resolveNextFrameBreaker(
  room: BilliardRoomConfig,
  framesWon: [number, number],
  lastFrameWinner: number | null
): 0 | 1 {
  if (
    room.breakOrder === 'winner_breaks' &&
    (lastFrameWinner === 0 || lastFrameWinner === 1)
  ) {
    return lastFrameWinner;
  }
  return ((room.firstBreaker + framesWon[0] + framesWon[1]) % 2) as 0 | 1;
}

export function createRoomForDiscipline(
  opts: {
    roomId: string;
    roomName: string;
    discipline: DisciplineId;
    venueTheme?: HallThemeId;
    ruleMode?: RoomRuleMode;
    breakOrder?: BreakOrderPolicy;
    seat0?: Partial<RoomSeatConfig>;
    seat1?: Partial<RoomSeatConfig>;
    raceTo?: number;
    isCustom?: boolean;
  }
): BilliardRoomConfig {
  const conditions = getDefaultTableConditions(opts.discipline);
  if (opts.venueTheme) {
    conditions.hallTheme = opts.venueTheme;
  }
  const rules = getDefaultRulesForDiscipline(opts.discipline);
  if (opts.raceTo !== undefined) {
    rules.raceTo = opts.raceTo;
  }

  const s0: RoomSeatConfig = {
    seatIndex: 0,
    occupantType: 'local_human',
    playerName: 'Alice',
    aiDifficulty: 'semipro',
    avatarHex: '#38bdf8',
    ...opts.seat0,
  };
  const s1: RoomSeatConfig = {
    seatIndex: 1,
    occupantType: 'local_human',
    playerName: 'Bob',
    aiDifficulty: 'semipro',
    avatarHex: '#f59e0b',
    ...opts.seat1,
  };

  return {
    roomId: opts.roomId,
    roomName: opts.roomName,
    isCustom: opts.isCustom,
    discipline: opts.discipline,
    venueTheme: conditions.hallTheme,
    ruleMode: opts.ruleMode ?? 'official_match',
    breakOrder: opts.breakOrder ?? 'alternate_breaks',
    firstBreaker: 0,
    seats: [s0, s1],
    rules,
    conditions,
  };
}

export function buildDefaultPresetRooms(): BilliardRoomConfig[] {
  return [
    createRoomForDiscipline({
      roomId: 'room_heyball_club',
      roomName: '1号厅 · 中式八球标准房',
      discipline: 'heyball',
      venueTheme: 'classic_club',
      breakOrder: 'alternate_breaks',
      raceTo: 7,
    }),
    createRoomForDiscipline({
      roomId: 'room_heyball_ai',
      roomName: '2号厅 · 中式八球挑战房',
      discipline: 'heyball',
      venueTheme: 'crucible_arena',
      breakOrder: 'winner_breaks',
      raceTo: 7,
      seat1: {
        occupantType: 'ai_bot',
        playerName: 'AI · 高手',
        aiDifficulty: 'semipro',
        avatarHex: '#ef4444',
      },
    }),
    createRoomForDiscipline({
      roomId: 'room_snooker_crucible',
      roomName: '3号厅 · 克鲁斯堡斯诺克',
      discipline: 'snooker15',
      venueTheme: 'crucible_arena',
      breakOrder: 'alternate_breaks',
      raceTo: 5,
    }),
    createRoomForDiscipline({
      roomId: 'room_nineball_studio',
      roomName: '4号厅 · 美式九球现代厅',
      discipline: 'american9',
      venueTheme: 'modern_studio',
      breakOrder: 'winner_breaks',
      raceTo: 9,
    }),
    createRoomForDiscipline({
      roomId: 'room_eightball_club',
      roomName: '5号厅 · 美式八球俱乐部',
      discipline: 'american8',
      venueTheme: 'classic_club',
      breakOrder: 'alternate_breaks',
      raceTo: 7,
    }),
    createRoomForDiscipline({
      roomId: 'room_snooker6_fast',
      roomName: '6号厅 · 六红球快局房',
      discipline: 'snooker6',
      venueTheme: 'crucible_arena',
      breakOrder: 'alternate_breaks',
      raceTo: 5,
    }),
    createRoomForDiscipline({
      roomId: 'room_pyramid_hall',
      roomName: '7号厅 · 俄式金字塔赛厅',
      discipline: 'pyramid',
      venueTheme: 'classic_club',
      breakOrder: 'alternate_breaks',
      raceTo: 3,
    }),
    createRoomForDiscipline({
      roomId: 'room_carom3_umb',
      roomName: '8号厅 · 三库开伦恒温厅',
      discipline: 'carom3',
      venueTheme: 'modern_studio',
      breakOrder: 'alternate_breaks',
      raceTo: 15,
    }),
  ];
}
