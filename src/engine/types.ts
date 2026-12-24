export type GameMode = 'modern' | 'classic';
export type VisualStyle = 'hd' | 'amiga';
export type AudioStyle = 'hd' | 'amiga' | 'off';
export type GamePhase = 'title' | 'playing' | 'paused' | 'message' | 'gameover' | 'victory';

export type BiomeType =
  | 'tropical'
  | 'underwater'
  | 'cave'
  | 'cave_water'
  | 'forest'
  | 'village'
  | 'graveyard'
  | 'mine'
  | 'sky'
  | 'temple'
  | 'belly'
  | 'abyss'
  | 'menu';

export interface RoomDef {
  id: number;
  col: number;
  row: number;
  name: string;
  biome: BiomeType;
  waterline: number; // 255 = no water, 3 = full water, else y in [49..190]
  tiles: [number, number, number, number][]; // [sprId, x, y, solid]
}

export interface SignpostDef {
  index: number;
  room: number;
  msgId: number;
  x: number;
  y: number;
  hidden: boolean;
}

export interface ItemDef {
  index: number;
  room: number;
  type: number;
  name: string;
  spriteId: number;
  hidden: boolean;
  x: number;
  y: number;
}

export interface DynamicObjDef {
  index: number;
  room: number;
  animType: number;
  x: number;
  y: number;
  speed: number;
  flags: number;
  lethal: boolean;
  dirFrames: boolean;
  activeInitially: boolean;
  vertical: boolean;
  edgeMode: number; // 0=bounce, 1=stop, 2=vanish, 3=wrap
  frameCount: number;
  minBound: number;
  maxBound: number;
  speedDiv: number;
  isSolidPlatform: boolean;
  specialCollision: boolean;
  layer: number;
}

export interface TriggerDef {
  index: number;
  room: number;
  active: boolean;
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  handler: string;
}

export interface DizzyAnimDef {
  state: number;
  indices: number[];
  sprites: number[];
}

export interface AtlasDef {
  width: number;
  height: number;
  rects: Record<string, [number, number, number, number]>;
}

export interface GameData {
  amigaPalette: [number, number, number][];
  hdPalette: [number, number, number][];
  itemNames: string[];
  itemSprites: number[];
  messages: [number, string][][];
  signposts: SignpostDef[];
  items: ItemDef[];
  dynamicObjects: DynamicObjDef[];
  animTable: number[][];
  triggers: TriggerDef[];
  rooms: Record<string, RoomDef>;
  waterRooms: number[];
  dizzyAnims: DizzyAnimDef[];
  dizzyHeights: number[];
  fontMap: number[];
  attractScript: [number, number][];
  maskMeta: [number, number, number][]; // [w, h, byteOffset]
  amigaAtlas: AtlasDef;
  hdAtlas: AtlasDef;
}

export interface RuntimeItem {
  index: number;
  room: number; // 0xff = carried or not spawned yet
  type: number;
  name: string;
  spriteId: number;
  hidden: boolean;
  x: number;
  y: number;
}

export interface RuntimeDynObj {
  index: number;
  room: number;
  animType: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  speed: number;
  active: boolean;
  frame: number;
  ropePoints: [number, number][]; // for animType 2 dropping cages
}

export interface BubbleParticle {
  x: number;
  y: number;
  speed: number;
  size: number;
  alpha: number;
  wobble: number;
}

export interface FxParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: 'sparkle' | 'splash' | 'dust' | 'ember' | 'confetti' | 'ring';
}

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface InputState {
  left: boolean;
  right: boolean;
  jump: boolean;
  action: boolean;
  drop: boolean;
  up: boolean;
  down: boolean;
}

export interface NearbyPrompt {
  kind: 'item' | 'hidden' | 'signpost' | 'shop' | 'boat' | 'pogo' | 'puzzle' | 'exit';
  label: string;
  x: number;
  y: number;
}

export interface ActiveMessage {
  id: number;
  title: string;
  lines: string[];
  speaker?: string;
}

export interface SoundEvent {
  type:
    | 'jump'
    | 'pogo'
    | 'step'
    | 'step_belly'
    | 'pickup'
    | 'drop'
    | 'coin'
    | 'reveal'
    | 'puzzle'
    | 'explosion'
    | 'ghost'
    | 'teleport'
    | 'wasp'
    | 'fire'
    | 'hurt'
    | 'die'
    | 'splash'
    | 'start'
    | 'victory'
    | 'scroll';
}

export interface CheatFlags {
  godWarp: boolean; // EGGSONLEGS
  superJump: boolean; // EGGONASPRING
  flyAnywhere: boolean; // ICANFLY
}

export interface SaveStateV1 {
  version: 1;
  mode: GameMode;
  room: number;
  x: number;
  y: number;
  safeRoom: number;
  safeX: number;
  safeY: number;
  score: number;
  coins: number;
  hearts: number;
  maxHearts: number;
  inventory: (number | null)[];
  selectedSlot: number;
  visitedRooms: number[];
  triggersActive: boolean[];
  shopTradeCount: number;
  boatPartsPlaced: number;
  boulderTriggered: boolean;
  boulderCountdown: number;
  boulderX: number;
  boulderY: number;
  taxmanWarned: boolean;
  spadeGraveWarned: boolean;
  items: { index: number; room: number; hidden: boolean; x: number; y: number }[];
  dynObjects: { index: number; active: boolean; x: number; y: number; speed: number }[];
  playTimeSec: number;
}
