import { ITEM, type DizzyEngine } from '../engine/engine';

const MIN_COL = 2;
const MAX_COL = 25;
const COLS = MAX_COL - MIN_COL + 1;
const CELL_W = 28;
const CELL_H = 19;
const PAD_X = 16;
const PAD_Y = 14;
const VISUAL_ROWS = 10; // rows 5 down to -4 (including Abyssal Trench $F1/$D1/$B1/$91)

const NON_PLAYABLE = new Set([0x08, 0x09, 0x0a, 0x27, 0x28]);

const LANDMARKS: Record<number, string> = {
  0x56: 'S', // Shopkeeper
  0x58: 'B', // Boat Pier
  0x37: 'E', // Golden Egg Temple
  0x30: 'P', // Official Pogo Place
};

function roomToVisualPos(id: number, col: number, row: number): [number, number] | null {
  if (NON_PLAYABLE.has(id)) return null;
  let vRow = row;
  if (id === 0xf1) vRow = -1;
  else if (id === 0xd1) vRow = -2;
  else if (id === 0xb1) vRow = -3;
  else if (id === 0x91) vRow = -4;
  const x = PAD_X + (col - MIN_COL) * CELL_W;
  const y = PAD_Y + (5 - vRow) * CELL_H;
  return [x, y];
}

/**
 * Hit-tests a pointer coordinate (in CSS pixels over the map canvas) to find a discovered room!
 */
export function hitTestIslandMapRoom(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
  engine: DizzyEngine
): number | null {
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const mx = ((clientX - rect.left) / rect.width) * canvas.width;
  const my = ((clientY - rect.top) / rect.height) * canvas.height;

  for (const rm of Object.values(engine.data.rooms)) {
    const pos = roomToVisualPos(rm.id, rm.col, rm.row);
    if (!pos) continue;
    const visited = engine.visitedRooms.has(rm.id) || engine.cheats.godWarp;
    if (!visited) continue;
    const [x, y] = pos;
    if (mx >= x && mx <= x + CELL_W && my >= y && my <= y + CELL_H) {
      return rm.id;
    }
  }
  return null;
}

/**
 * Renders the interactive fog-of-war Pirate Island Chart showing:
 * - Warm cartographic sea-chart background + discovered biome rooms
 * - Landmark initials (S=Store, B=Boat Pier, E=Egg Temple, P=Pogo Place)
 * - Gold dots for uncollected visible coins & aqua dots for key items
 * - Highlighted hovered/tapped room + Dizzy's current location
 */
export function renderIslandMapCanvas(
  canvas: HTMLCanvasElement,
  engine: DizzyEngine,
  selectedRoomId: number | null = null
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  canvas.width = COLS * CELL_W + PAD_X * 2;
  canvas.height = VISUAL_ROWS * CELL_H + PAD_Y * 2;

  // Warm deep cartographer ocean-chart background
  const bg = ctx.createLinearGradient(0, 0, 0, canvas.height);
  bg.addColorStop(0, '#132438');
  bg.addColorStop(0.55, '#0e1c2e');
  bg.addColorStop(1, '#081220');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle compass chart gridlines
  ctx.strokeStyle = 'rgba(253, 224, 71, 0.07)';
  ctx.lineWidth = 1;
  for (let c = 0; c <= COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(PAD_X + c * CELL_W, PAD_Y);
    ctx.lineTo(PAD_X + c * CELL_W, PAD_Y + VISUAL_ROWS * CELL_H);
    ctx.stroke();
  }
  for (let r = 0; r <= VISUAL_ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(PAD_X, PAD_Y + r * CELL_H);
    ctx.lineTo(PAD_X + COLS * CELL_W, PAD_Y + r * CELL_H);
    ctx.stroke();
  }

  // Sea-level reference line between surface (row 2) and underwater/caves (row 1)
  const seaY = PAD_Y + 4 * CELL_H;
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(PAD_X, seaY);
  ctx.lineTo(PAD_X + COLS * CELL_W, seaY);
  ctx.stroke();
  ctx.setLineDash([]);

  const biomeColors: Record<string, string> = {
    tropical: '#38bdf8',
    village: '#60a5fa',
    forest: '#22c55e',
    graveyard: '#7c6f9f',
    mine: '#b45309',
    sky: '#bae6fd',
    underwater: '#1d4ed8',
    cave: '#57534e',
    cave_water: '#0284c7',
    temple: '#ca8a04',
    belly: '#db2777',
    abyss: '#312e81',
  };

  for (const rm of Object.values(engine.data.rooms)) {
    const pos = roomToVisualPos(rm.id, rm.col, rm.row);
    if (!pos) continue;
    const [x, y] = pos;
    const visited = engine.visitedRooms.has(rm.id) || engine.cheats.godWarp;
    const isCurrent = rm.id === engine.room;
    const isSelected = rm.id === selectedRoomId;

    if (!visited) {
      ctx.fillStyle = 'rgba(255, 240, 200, 0.06)';
      ctx.fillRect(x + 2, y + 2, CELL_W - 4, CELL_H - 4);
      continue;
    }

    ctx.fillStyle = biomeColors[rm.biome] ?? '#38bdf8';
    ctx.globalAlpha = isCurrent || isSelected ? 1.0 : 0.68;
    ctx.beginPath();
    ctx.roundRect(x + 1.5, y + 1.5, CELL_W - 3, CELL_H - 3, 4);
    ctx.fill();
    ctx.globalAlpha = 1;

    if (isSelected && !isCurrent) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1.5, y + 1.5, CELL_W - 3, CELL_H - 3);
    }
    if (isCurrent) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x + 1.5, y + 1.5, CELL_W - 3, CELL_H - 3);
    }

    const roomItems = engine.items.filter((it) => it.room === rm.id);
    const hasCoin = roomItems.some((it) => it.type === ITEM.COIN && !it.hidden);
    const hasKeyItem = roomItems.some((it) => it.type !== ITEM.COIN);

    if (hasCoin) {
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(x + CELL_W - 5.5, y + 5.5, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    if (hasKeyItem) {
      ctx.fillStyle = '#67e8f9';
      ctx.beginPath();
      ctx.arc(x + 5.5, y + 5.5, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    const mark = LANDMARKS[rm.id];
    if (mark && !isCurrent) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.font = 'bold 9px Outfit, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(mark, x + CELL_W / 2, y + CELL_H / 2 + 1);
    }

    if (isCurrent) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x + CELL_W / 2, y + CELL_H / 2, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
