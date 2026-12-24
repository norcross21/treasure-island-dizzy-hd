import { ITEM, type DizzyEngine } from '../engine/engine';

/**
 * Renders the interactive fog-of-war Island Mini-Map showing:
 * - Every discovered room colored by biome
 * - Dizzy's pulsing cyan marker
 * - Gold dots for uncollected visible coins in discovered rooms
 * - Aqua dots for dropped/uncollected key items in discovered rooms
 * - Special Abyssal Trench below The Air Pocket ($11 -> $F1 -> $D1 -> $B1 -> $91)
 */
export function renderIslandMapCanvas(canvas: HTMLCanvasElement, engine: DizzyEngine): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Grid spans cols 2..25 (24 cols), visual rows:
  // row 5 (canopy), 4, 3, 2 (sea level), 1 (underwater/caves), 0 (kitchen/air pocket), -1..-4 (abyss $F1,$D1,$B1,$91)
  const minCol = 2;
  const maxCol = 25;
  const cols = maxCol - minCol + 1;
  const cellW = 28;
  const cellH = 19;
  const padX = 16;
  const padY = 14;
  const visualRows = 10; // rows 5 down to -4

  canvas.width = cols * cellW + padX * 2;
  canvas.height = visualRows * cellH + padY * 2;

  ctx.fillStyle = '#040c18';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle gridlines
  ctx.strokeStyle = 'rgba(148, 210, 255, 0.06)';
  ctx.lineWidth = 1;
  for (let c = 0; c <= cols; c++) {
    ctx.beginPath();
    ctx.moveTo(padX + c * cellW, padY);
    ctx.lineTo(padX + c * cellW, padY + visualRows * cellH);
    ctx.stroke();
  }
  for (let r = 0; r <= visualRows; r++) {
    ctx.beginPath();
    ctx.moveTo(padX, padY + r * cellH);
    ctx.lineTo(padX + cols * cellW, padY + r * cellH);
    ctx.stroke();
  }

  const roomToVisualPos = (id: number, col: number, row: number): [number, number] | null => {
    // Skip title/menu/victory/fish-belly special non-grid rooms except belly!
    if (id === 0x08 || id === 0x09 || id === 0x0a || id === 0x27 || id === 0x28) return null;
    let vRow = row;
    // Remap wrapped abyssal trench rooms ($F1, $D1, $B1, $91) neatly below $11 (row 0)!
    if (id === 0xf1) vRow = -1;
    else if (id === 0xd1) vRow = -2;
    else if (id === 0xb1) vRow = -3;
    else if (id === 0x91) vRow = -4;
    const x = padX + (col - minCol) * cellW;
    const y = padY + (5 - vRow) * cellH;
    return [x, y];
  };

  const biomeColors: Record<string, string> = {
    tropical: '#38bdf8',
    village: '#60a5fa',
    forest: '#22c55e',
    graveyard: '#64748b',
    mine: '#a16207',
    sky: '#bae6fd',
    underwater: '#1d4ed8',
    cave: '#475569',
    cave_water: '#0284c7',
    temple: '#ca8a04',
    belly: '#db2777',
    abyss: '#1e1b4b',
  };

  for (const rm of Object.values(engine.data.rooms)) {
    const pos = roomToVisualPos(rm.id, rm.col, rm.row);
    if (!pos) continue;
    const [x, y] = pos;
    const visited = engine.visitedRooms.has(rm.id) || engine.cheats.godWarp;
    const isCurrent = rm.id === engine.room;

    if (!visited) {
      ctx.fillStyle = 'rgba(30, 41, 59, 0.25)';
      ctx.fillRect(x + 2, y + 2, cellW - 4, cellH - 4);
      continue;
    }

    ctx.fillStyle = biomeColors[rm.biome] ?? '#38bdf8';
    ctx.globalAlpha = isCurrent ? 1.0 : 0.62;
    ctx.beginPath();
    ctx.roundRect(x + 1.5, y + 1.5, cellW - 3, cellH - 3, 4);
    ctx.fill();
    ctx.globalAlpha = 1;

    if (isCurrent) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x + 1.5, y + 1.5, cellW - 3, cellH - 3);
    }

    // Show dots for items & uncollected coins inside discovered rooms
    const roomItems = engine.items.filter((it) => it.room === rm.id);
    const hasCoin = roomItems.some((it) => it.type === ITEM.COIN && !it.hidden);
    const hasKeyItem = roomItems.some((it) => it.type !== ITEM.COIN);

    if (hasCoin) {
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(x + cellW - 6, y + 6, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (hasKeyItem) {
      ctx.fillStyle = '#67e8f9';
      ctx.beginPath();
      ctx.arc(x + 6, y + 6, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (isCurrent) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x + cellW / 2, y + cellH / 2, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
