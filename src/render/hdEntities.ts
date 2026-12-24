import { ITEM, type DizzyEngine } from '../engine/engine';
import type { BiomeType, NearbyPrompt } from '../engine/types';
import type { HdArtPack } from './hdAssets';

const S = 4; // 4x HD scale (320x200 -> 1280x800)

/**
 * Draws the REAL HAND-PAINTED 2026 HD DIZZY hero from our official-style storybook artwork!
 * Selects the exact pose (idle, walk1/walk2, leap, 360° somersault ball, snorkel+flippers swim,
 * hurt, victory cheer), flips cleanly for left/right, and adds dynamic squash-and-stretch,
 * contact shadow, Fire-Proof shield, Bible halo, Pogo stick, Dizzy stars, and O2 ring!
 */
export function drawHdDizzy(
  ctx: CanvasRenderingContext2D,
  engine: DizzyEngine,
  art: HdArtPack,
  x: number,
  y: number,
  time: number
): void {
  const cx = (x + 13) * S;
  const feetY = (y + 2) * S;
  const centerY = (y - 10) * S;

  ctx.save();
  if (engine.invulnTimer > 0 && Math.floor(engine.invulnTimer * 18) % 2 === 0) {
    ctx.globalAlpha = 0.45;
  }

  const underwater = engine.isUnderwater();
  const hasSnorkel = engine.hasSnorkel();
  const hasFireSuit = engine.hasItemType(ITEM.FIRE_PROOF_SUIT);
  const hasBible = engine.hasItemType(ITEM.BIBLE);

  // Soft warm ground contact shadow
  if (engine.onGround) {
    ctx.save();
    ctx.fillStyle = 'rgba(28, 16, 8, 0.30)';
    ctx.beginPath();
    ctx.ellipse(cx, feetY + 1, 34 * engine.squashX, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Fire-Proof Suit golden heat-shield aura
  if (hasFireSuit) {
    const pulse = 0.24 + Math.sin(time * 7) * 0.08;
    const g = ctx.createRadialGradient(cx, centerY, 16, cx, centerY, 64);
    g.addColorStop(0, `rgba(255, 210, 75, ${pulse})`);
    g.addColorStop(0.7, `rgba(255, 115, 35, ${pulse * 0.5})`);
    g.addColorStop(1, 'rgba(255, 90, 20, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, centerY, 64, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bible golden protective halo in Hookjaw's Graveyard
  if (hasBible && engine.room === 0x69) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 240, 140, 0.9)';
    ctx.lineWidth = 4;
    ctx.shadowColor = '#ffe066';
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.ellipse(cx, centerY - 56, 26, 7, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Coiled Pogo Stick ready at Official Pogo Place!
  if (engine.pogoReady && engine.onGround) {
    ctx.save();
    const bounce = Math.sin(time * 14) * 3;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(cx, centerY + 14);
    ctx.lineTo(cx, feetY + 10 + bounce);
    ctx.stroke();
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - 20, centerY + 12);
    ctx.lineTo(cx + 20, centerY + 12);
    ctx.moveTo(cx - 12, feetY - 2 + bounce);
    ctx.lineTo(cx + 12, feetY - 2 + bounce);
    ctx.stroke();
    ctx.restore();
  }

  const st = engine.animState;
  const isRollingLeft = st === 4;
  const isRollingRight = st === 5;
  const isJumpUp = st === 3;
  const isWalking = st === 1 || st === 2;
  const isSwimming = st === 8 || st === 9 || (underwater && hasSnorkel && !engine.onGround);
  const isDying = st === 6 || st === 7;
  const isVictory = engine.phase === 'victory';

  const faceLeft =
    st === 1 || st === 4 || st === 8
      ? true
      : st === 2 || st === 5 || st === 9
      ? false
      : engine.facing < 0;

  // Choose the exact hand-painted Dizzy sprite pose!
  let spriteImg = art.dizzy.idle;
  let rollAngle = 0;
  let bobY = Math.sin(time * 3.8) * 1.8;
  let drawH = 104;

  if (isVictory) {
    spriteImg = art.dizzy.cheer;
    bobY = Math.abs(Math.sin(time * 8)) * -10;
    drawH = 110;
  } else if (isDying) {
    spriteImg = art.dizzy.hurt;
    rollAngle = Math.sin(time * 15) * 0.32;
    drawH = 106;
  } else if (isSwimming && hasSnorkel) {
    spriteImg = art.dizzy.swim;
    bobY = Math.sin(time * 7) * 4;
    rollAngle = Math.sin(time * 8) * 0.08;
    drawH = 102;
  } else if (isRollingLeft || isRollingRight) {
    // Classic Dizzy 360° somersault spin using his hand-painted tucked ball pose!
    spriteImg = art.dizzy.roll;
    const dir = isRollingLeft ? -1 : 1;
    rollAngle = dir * ((engine.animFrame / 8) * Math.PI * 2);
    bobY = 0;
    drawH = 92;
  } else if (isJumpUp) {
    spriteImg = engine.vy < 15 ? art.dizzy.jump : art.dizzy.roll;
    if (spriteImg === art.dizzy.roll) {
      rollAngle = ((engine.animFrame / 8) * Math.PI * 2) * (faceLeft ? -1 : 1);
      drawH = 92;
    } else {
      drawH = 108;
    }
    bobY = 0;
  } else if (isWalking) {
    // Alternate between lively painted walk stride frames with bouncy hop!
    const stepIdx = Math.floor(time * 11) % 3;
    spriteImg = stepIdx === 0 ? art.dizzy.walk1 : stepIdx === 1 ? art.dizzy.walk2 : art.dizzy.idle;
    bobY = -Math.abs(Math.sin(time * 16)) * 6;
    drawH = 105;
  }

  // Somersault airy motion-arc trail!
  if (isRollingLeft || isRollingRight) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 253, 235, 0.42)';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, centerY, 46, rollAngle - 1.35, rollAngle - 0.15);
    ctx.stroke();
    ctx.restore();
  }

  const aspect = spriteImg.naturalWidth / Math.max(1, spriteImg.naturalHeight);
  const drawW = drawH * aspect;

  ctx.save();
  // Anchor feet cleanly when standing/walking, center cleanly when spinning/swimming!
  const isCenteredPose = spriteImg === art.dizzy.roll || spriteImg === art.dizzy.swim;
  if (isCenteredPose) {
    ctx.translate(cx, centerY + bobY);
    ctx.rotate(rollAngle);
    ctx.scale((faceLeft ? -1 : 1) * engine.squashX, engine.squashY);
    ctx.drawImage(spriteImg, -drawW / 2, -drawH / 2, drawW, drawH);
  } else {
    ctx.translate(cx, feetY + bobY);
    ctx.rotate(rollAngle);
    ctx.scale((faceLeft ? -1 : 1) * engine.squashX, engine.squashY);
    ctx.drawImage(spriteImg, -drawW / 2, -drawH + 4, drawW, drawH);
  }
  ctx.restore();

  // Dizzy orbiting stars when stung by Purple Wasp!
  if (engine.drunkTimer > 0) {
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const a = time * 6 + (i * Math.PI * 2) / 3;
      const sx = cx + Math.cos(a) * 38;
      const sy = centerY - 56 + Math.sin(a) * 9;
      drawStar(ctx, sx, sy, 9, '#fde047', '#b45309');
    }
    ctx.restore();
  }

  // Modern Oxygen Ring Meter when underwater without Snorkel
  if (engine.mode === 'modern' && underwater && engine.oxygen < 0.99 && engine.dyingTimer <= 0) {
    ctx.save();
    const ox = cx;
    const oy = centerY - 64;
    ctx.fillStyle = 'rgba(10, 22, 42, 0.78)';
    ctx.beginPath();
    ctx.arc(ox, oy, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = engine.oxygen < 0.35 ? '#ef4444' : '#38bdf8';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(ox, oy, 13, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * engine.oxygen);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px Outfit, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('O₂', ox, oy + 0.5);
    ctx.restore();
  }

  ctx.restore();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fill: string,
  stroke: string
): void {
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const ang = (i * Math.PI) / 5 - Math.PI / 2;
    const px = x + Math.cos(ang) * rad;
    const py = y + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

/**
 * Gleaming 3D-spinning 2026 HD Pirate Gold Doubloon!
 */
export function drawHdCoin(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  time: number,
  seed: number
): void {
  const cx = (x + 10) * S;
  const bob = Math.sin(time * 4.2 + seed) * 5;
  const cy = (y + 8) * S + bob;
  const spin = Math.cos(time * 3.4 + seed);
  const rx = Math.max(8, Math.abs(spin) * 26);
  const ry = 26;

  ctx.save();
  const halo = ctx.createRadialGradient(cx, cy, 4, cx, cy, 46);
  halo.addColorStop(0, 'rgba(255, 224, 90, 0.48)');
  halo.addColorStop(1, 'rgba(255, 195, 30, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, 46, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#b45309';
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.ellipse(cx + (spin >= 0 ? 3 : -3), cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  const grad = ctx.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry);
  grad.addColorStop(0, '#fffbeb');
  grad.addColorStop(0.35, '#fde047');
  grad.addColorStop(0.75, '#f59e0b');
  grad.addColorStop(1, '#d97706');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (rx > 12) {
    ctx.strokeStyle = 'rgba(255, 250, 210, 0.8)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.66, ry * 0.66, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  const glint = Math.sin(time * 5 + seed * 3);
  if (glint > 0.62) {
    const gr = (glint - 0.62) * 32;
    drawStar(ctx, cx + rx * 0.55, cy - ry * 0.55, gr, '#ffffff', '#fde047');
  }
  ctx.restore();
}

export function drawHdHiddenGlint(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  time: number,
  seed: number
): void {
  const pulse = Math.sin(time * 2.4 + seed * 1.9);
  if (pulse < 0.72) return;
  const strength = (pulse - 0.72) / 0.28;
  ctx.save();
  ctx.globalAlpha = strength * 0.9;
  drawStar(ctx, (x + 10) * S, (y + 8) * S, 4 + strength * 12, '#fffef0', '#facc15');
  ctx.restore();
}

export function drawHdTorch(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  time: number,
  seed: number
): void {
  const cx = (x + 5) * S;
  const cy = (y + 9) * S;
  const flick = Math.sin(time * 17 + seed) * 4 + Math.cos(time * 29 + seed * 2) * 2.5;

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const radius = 165 + flick * 4;
  const light = ctx.createRadialGradient(cx, cy - 10, 6, cx, cy - 10, radius);
  light.addColorStop(0, 'rgba(255, 205, 95, 0.52)');
  light.addColorStop(0.45, 'rgba(255, 125, 32, 0.22)');
  light.addColorStop(1, 'rgba(255, 80, 10, 0)');
  ctx.fillStyle = light;
  ctx.beginPath();
  ctx.arc(cx, cy - 10, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';

  ctx.fillStyle = '#78350f';
  ctx.strokeStyle = '#291304';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(cx - 6, cy + 4, 12, 26, 4);
  ctx.fill();
  ctx.stroke();

  const flameH = 38 + flick;
  const sway = Math.sin(time * 13 + seed) * 5;
  ctx.fillStyle = '#f97316';
  ctx.beginPath();
  ctx.moveTo(cx - 14, cy + 6);
  ctx.quadraticCurveTo(cx - 16, cy - 12, cx + sway, cy - flameH);
  ctx.quadraticCurveTo(cx + 16, cy - 12, cx + 14, cy + 6);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.moveTo(cx - 9, cy + 4);
  ctx.quadraticCurveTo(cx - 9, cy - 8, cx + sway * 0.6, cy - flameH * 0.72);
  ctx.quadraticCurveTo(cx + 9, cy - 8, cx + 9, cy + 4);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#fffbeb';
  ctx.beginPath();
  ctx.ellipse(cx, cy - 4, 4.5, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Draws our REAL HAND-PAINTED 2026 HD STORYBOOK BIOME BACKDROPS with gentle
 * player-driven horizontal parallax, sunlit god-rays, and underwater shimmer!
 */
export function drawHdBiomeBackdrop(
  ctx: CanvasRenderingContext2D,
  art: HdArtPack,
  biome: BiomeType,
  _roomId: number,
  waterline: number,
  dizzyX: number,
  time: number
): void {
  const topY = 49 * S;
  const playH = 142 * S;
  const W = 320 * S;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, topY, W, playH);
  ctx.clip();

  // Gentle parallax horizontal pan (±26px) as Dizzy walks across the room!
  const pxOffset = -26 - ((dizzyX / 320) * 52 - 26);

  if (biome === 'belly') {
    const pulse = 0.5 + Math.sin(time * 2.2) * 0.5;
    const g = ctx.createRadialGradient(W * 0.5, topY + playH * 0.5, 40, W * 0.5, topY + playH * 0.5, 760);
    g.addColorStop(0, `rgb(${76 + pulse * 22}, 14, ${42 + pulse * 16})`);
    g.addColorStop(1, '#1a040e');
    ctx.fillStyle = g;
    ctx.fillRect(0, topY, W, playH);
  } else {
    let img = art.bgTropical;
    if (biome === 'forest') img = art.bgForest;
    else if (biome === 'underwater' || biome === 'abyss') img = art.bgUnderwater;
    else if (biome === 'cave' || biome === 'temple' || biome === 'cave_water') img = art.bgCave;

    // Cover-fit painted 16:9 backdrop smoothly across 1280x568 playfield with parallax margin!
    const drawW = W + 80;
    const drawH = Math.max(playH + 30, (drawW * img.naturalHeight) / Math.max(1, img.naturalWidth));
    const drawY = biome === 'sky' ? topY - 12 : topY - (drawH - playH) * 0.42;
    ctx.drawImage(img, pxOffset - 14, drawY, drawW, drawH);

    // Biome-specific atmospheric color grades so every region feels distinct!
    if (biome === 'graveyard') {
      const tw = ctx.createLinearGradient(0, topY, 0, topY + playH);
      tw.addColorStop(0, 'rgba(30, 22, 68, 0.52)');
      tw.addColorStop(0.55, 'rgba(88, 42, 108, 0.30)');
      tw.addColorStop(1, 'rgba(217, 119, 6, 0.22)');
      ctx.fillStyle = tw;
      ctx.fillRect(0, topY, W, playH);
      // Storybook crescent moon
      ctx.fillStyle = '#fef9c3';
      ctx.beginPath();
      ctx.arc(W * 0.82, topY + 76, 32, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2d265a';
      ctx.beginPath();
      ctx.arc(W * 0.82 - 12, topY + 68, 28, 0, Math.PI * 2);
      ctx.fill();
    } else if (biome === 'abyss') {
      ctx.fillStyle = 'rgba(2, 12, 36, 0.62)';
      ctx.fillRect(0, topY, W, playH);
    } else if (biome === 'sky') {
      const sk = ctx.createLinearGradient(0, topY, 0, topY + playH);
      sk.addColorStop(0, 'rgba(56, 189, 248, 0.22)');
      sk.addColorStop(1, 'rgba(255, 252, 230, 0.34)');
      ctx.fillStyle = sk;
      ctx.fillRect(0, topY, W, playH);
    } else if (biome === 'mine') {
      ctx.fillStyle = 'rgba(120, 62, 18, 0.14)';
      ctx.fillRect(0, topY, W, playH);
    }

    // Subtle animated shimmering caustic rays underwater
    if (biome === 'underwater' || biome === 'abyss') {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 4; i++) {
        const bx = ((i * 340 + Math.sin(time * 0.6 + i * 1.6) * 55) % (W + 200)) - 100;
        const rg = ctx.createLinearGradient(bx, topY, bx + 110, topY + playH);
        rg.addColorStop(0, 'rgba(140, 235, 255, 0.16)');
        rg.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.moveTo(bx, topY);
        ctx.lineTo(bx + 75, topY);
        ctx.lineTo(bx + 210, topY + playH);
        ctx.lineTo(bx + 120, topY + playH);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // Translucent turquoise Caribbean water basin for partial-waterline rooms (beaches, pier, air pocket)
  if (waterline > 3 && waterline < 255) {
    const wy = waterline * S;
    const wg = ctx.createLinearGradient(0, wy, 0, topY + playH);
    wg.addColorStop(0, 'rgba(16, 168, 224, 0.72)');
    wg.addColorStop(0.5, 'rgba(10, 108, 196, 0.84)');
    wg.addColorStop(1, 'rgba(6, 56, 138, 0.92)');
    ctx.fillStyle = wg;
    ctx.fillRect(0, wy, W, topY + playH - wy);
  }

  ctx.restore();
}

/**
 * Draws continuous seamless animated 2026 HD wave spans (merges adjacent tiles so ZERO gaps appear!).
 */
export function drawHdWaterWaveSpans(
  ctx: CanvasRenderingContext2D,
  waves: [number, number][],
  time: number
): void {
  if (waves.length === 0) return;
  // Sort by y then x and merge contiguous spans within 4px!
  const sorted = [...waves].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const merged: { x: number; y: number; w: number }[] = [];
  for (const [wx, wy] of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(prev.y - wy) <= 3 && wx <= prev.x + prev.w + 6) {
      prev.w = Math.max(prev.w, wx + 40 - prev.x);
    } else {
      merged.push({ x: wx, y: wy, w: 40 });
    }
  }

  for (const span of merged) {
    const sx = (span.x - 1) * S;
    const sy = span.y * S;
    const sw = (span.w + 2) * S;

    ctx.save();
    const g = ctx.createLinearGradient(0, sy - 6, 0, sy + 24);
    g.addColorStop(0, 'rgba(165, 243, 252, 0.88)');
    g.addColorStop(0.45, 'rgba(14, 154, 220, 0.76)');
    g.addColorStop(1, 'rgba(10, 108, 196, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(sx, sy + 22);
    const segs = Math.max(10, Math.round(sw / 14));
    for (let i = 0; i <= segs; i++) {
      const px = sx + (i / segs) * sw;
      const py = sy + Math.sin(px * 0.042 + time * 4.2) * 4.2 + Math.cos(px * 0.022 - time * 2.5) * 2;
      ctx.lineTo(px, py);
    }
    ctx.lineTo(sx + sw, sy + 22);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i <= segs; i++) {
      const px = sx + (i / segs) * sw;
      const py = sy + Math.sin(px * 0.042 + time * 4.2) * 4.2 + Math.cos(px * 0.022 - time * 2.5) * 2;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }
}

export function drawHdPromptPill(
  ctx: CanvasRenderingContext2D,
  prompt: NearbyPrompt,
  time: number
): void {
  const bob = Math.sin(time * 5.2) * 4;
  const cx = Math.max(195, Math.min(1085, prompt.x * S));
  const cy = Math.max(49 * S + 34, prompt.y * S - 28 + bob);

  ctx.save();
  ctx.font = '700 20px Fredoka, Outfit, sans-serif';
  const padX = 20;
  const textW = ctx.measureText(prompt.label).width;
  const pillW = textW + padX * 2;
  const pillH = 38;

  const borderCol =
    prompt.kind === 'pogo' || prompt.kind === 'exit'
      ? '#4ade80'
      : prompt.kind === 'puzzle' || prompt.kind === 'shop' || prompt.kind === 'boat'
      ? '#facc15'
      : prompt.kind === 'hidden'
      ? '#f472b6'
      : '#38bdf8';

  ctx.fillStyle = 'rgba(42, 22, 8, 0.90)';
  ctx.strokeStyle = borderCol;
  ctx.lineWidth = 3.5;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.48)';
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.roundRect(cx - pillW / 2, cy - pillH / 2, pillW, pillH, 19);
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fffef0';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(prompt.label, cx, cy + 1);
  ctx.restore();
}
