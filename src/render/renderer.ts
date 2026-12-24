import { ITEM, type DizzyEngine } from '../engine/engine';
import type { GameData, VisualStyle } from '../engine/types';
import type { HdArtPack } from './hdAssets';
import {
  drawHdBiomeBackdrop,
  drawHdCoin,
  drawHdDizzy,
  drawHdHiddenGlint,
  drawHdPromptPill,
  drawHdTorch,
  drawHdWaterWaveSpans,
} from './hdEntities';
import { HdTerrainCache } from './hdTerrain';

export const CANVAS_W = 1280; // 4x Amiga 320
export const CANVAS_H = 800; // 4x Amiga 200
const S = 4;

export class GameRenderer {
  private readonly amigaImg: HTMLImageElement;
  private readonly hdImg: HTMLImageElement;
  private readonly art: HdArtPack;
  private readonly terrainCache: HdTerrainCache;
  public visualStyle: VisualStyle = 'hd';
  public crtScanlines = false;

  private _hdRects?: Record<string, [number, number, number, number]>;
  private _amigaRects?: Record<string, [number, number, number, number]>;
  private lastPrewarmRoom = -1;
  private prewarmCountdown = 0;

  constructor(
    amigaImg: HTMLImageElement,
    hdImg: HTMLImageElement,
    art: HdArtPack,
    data: GameData
  ) {
    this.amigaImg = amigaImg;
    this.hdImg = hdImg;
    this.art = art;
    this.terrainCache = new HdTerrainCache(art, hdImg, data);
    this._amigaRects = data.amigaAtlas.rects;
    this._hdRects = data.hdAtlas.rects;
  }

  public render(ctx: CanvasRenderingContext2D, engine: DizzyEngine, alpha: number): void {
    const time = engine.waterAnimTime;
    const isHd = this.visualStyle === 'hd';

    ctx.save();
    ctx.imageSmoothingEnabled = isHd;
    ctx.imageSmoothingQuality = 'high';

    if (engine.screenShake > 0.1) {
      const mag = engine.screenShake * 1.4;
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }

    const interpX = engine.prevX + (engine.x - engine.prevX) * alpha;
    const interpY = engine.prevY + (engine.y - engine.prevY) * alpha;

    if (isHd) {
      this.renderHdFrame(ctx, engine, interpX, interpY, alpha, time);
    } else {
      this.renderAmigaClassicFrame(ctx, engine, interpX, interpY, alpha, time);
    }

    if (engine.screenFlashTimer > 0) {
      ctx.save();
      if (engine.screenFlashType === 'lightning') {
        ctx.fillStyle = `rgba(180, 240, 255, ${Math.min(0.85, engine.screenFlashTimer * 1.4)})`;
      } else if (engine.screenFlashType === 'teleport') {
        const a = Math.sin(engine.screenFlashTimer * Math.PI * 6) * 0.35 + 0.35;
        ctx.fillStyle = `rgba(255, 224, 102, ${a})`;
      } else if (engine.screenFlashType === 'explosion') {
        ctx.fillStyle = `rgba(255, 196, 80, ${Math.min(0.9, engine.screenFlashTimer * 2)})`;
      } else if (engine.screenFlashType === 'hurt') {
        ctx.fillStyle = `rgba(239, 68, 68, ${engine.screenFlashTimer * 1.1})`;
      }
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      ctx.restore();
    }

    ctx.restore();
  }

  private renderHdFrame(
    ctx: CanvasRenderingContext2D,
    engine: DizzyEngine,
    dzX: number,
    dzY: number,
    alpha: number,
    time: number
  ): void {
    // On Title Screen in HD Mode, showcase our GORGEOUS FULL-BLEED HAND-PAINTED DIZZY COVER ART!
    if (engine.phase === 'title') {
      const img = this.art.titleArt;
      const scale = Math.max(CANVAS_W / img.naturalWidth, CANVAS_H / img.naturalHeight) * (1.02 + Math.sin(time * 0.45) * 0.015);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      const dx = (CANVAS_W - dw) / 2 + Math.sin(time * 0.35) * 10;
      const dy = (CANVAS_H - dh) / 2;
      ctx.drawImage(img, dx, dy, dw, dh);
      // Gentle magical floating sunlit sparkles over the title beach!
      for (let i = 0; i < 16; i++) {
        const sx = ((i * 97 + time * 14) % CANVAS_W);
        const sy = ((i * 61 + Math.sin(time * 1.5 + i) * 28) % (CANVAS_H * 0.72)) + 40;
        const al = 0.25 + Math.max(0, Math.sin(time * 3 + i * 1.7)) * 0.65;
        ctx.fillStyle = `rgba(255, 250, 200, ${al})`;
        ctx.beginPath();
        ctx.arc(sx, sy, 2.5 + (i % 3), 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }

    const room = engine.getCurrentRoom();
    const topY = 49 * S;
    const playH = 142 * S;

    // 1. Warm storybook dark wood shell background
    ctx.fillStyle = '#241409';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // 2. Hand-Painted Storybook Biome Parallax Backdrop!
    drawHdBiomeBackdrop(
      ctx,
      this.art,
      room?.biome ?? 'tropical',
      engine.room,
      room?.waterline ?? 255,
      dzX,
      time
    );

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, topY, CANVAS_W, playH);
    ctx.clip();

    // 3. Cached Hand-Painted Terrain + Animated Gently Swaying Palm Trees!
    const cached = room ? this.terrainCache.getRoom(room) : null;
    if (room) {
      if (this.lastPrewarmRoom !== room.id) {
        this.lastPrewarmRoom = room.id;
        this.prewarmCountdown = 12; // wait 12 frames after entering before pre-warming 1 neighbor
      } else if (this.prewarmCountdown > 0) {
        this.prewarmCountdown--;
        if (this.prewarmCountdown === 0) {
          this.terrainCache.prewarmNeighbors(room.id);
          this.prewarmCountdown = 20; // warm remaining neighbors gradually!
        }
      }
    }
    if (cached) {
      // Swaying hand-painted coconut palm trees behind sand & rocks (aspect-ratio preserved!)
      for (let i = 0; i < cached.palms.length; i++) {
        const pm = cached.palms[i];
        const sway = Math.sin(time * 1.8 + i * 1.3) * 0.032;
        const pImg = this.art.props.palm;
        const pH = pm.h * 1.16;
        const pW = pH * (pImg.naturalWidth / Math.max(1, pImg.naturalHeight));
        ctx.save();
        ctx.translate(pm.x + pm.w * 0.5, pm.y + pm.h + 6);
        ctx.rotate(sway);
        if (pm.flip) ctx.scale(-1, 1);
        ctx.drawImage(pImg, -pW * 0.5, -pH, pW, pH);
        ctx.restore();
      }
      // Static hand-painted terrain composite (sand, grass, boulders, huts, oaks, caves, bridges!)
      ctx.drawImage(cached.staticCanvas, 0, 0);
    }

    // 4. Hand-Painted Wooden Scroll Signposts (aspect-ratio preserved!)
    for (const sp of engine.data.signposts) {
      if (sp.room !== engine.room || sp.hidden) continue;
      const sImg = this.art.props.sign;
      const sH = 98;
      const sW = sH * (sImg.naturalWidth / Math.max(1, sImg.naturalHeight));
      ctx.drawImage(sImg, (sp.x + 11) * S - sW / 2, (sp.y + 19) * S - sH + 4, sW, sH);
    }

    // 5. Background Dynamic Objects (layers 0..3: placed chest, shopkeeper, pulley, cave rocks)
    this.drawHdDynamicObjects(ctx, engine, alpha, time, 0, 3);

    // 6. Collectible Items & 3D Spinning Gold Doubloons!
    for (const it of engine.items) {
      if (it.room !== engine.room) continue;
      if (it.hidden) {
        if (engine.mode === 'modern') {
          drawHdHiddenGlint(ctx, it.x, it.y, time, it.index);
        }
        continue;
      }
      if (it.type === ITEM.COIN) {
        drawHdCoin(ctx, it.x, it.y, time, it.index);
      } else {
        const bob = Math.sin(time * 3.4 + it.index) * 1.5;
        const meta = engine.data.maskMeta[it.spriteId];
        const sw = meta ? meta[0] : 18;
        const sh = meta ? meta[1] : 16;
        const gx = (it.x + sw / 2) * S;
        const gy = (it.y + sh / 2 + bob) * S;
        const glow = ctx.createRadialGradient(gx, gy, 4, gx, gy, 50);
        glow.addColorStop(0, 'rgba(255, 250, 205, 0.46)');
        glow.addColorStop(1, 'rgba(255, 250, 205, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(gx, gy, 50, 0, Math.PI * 2);
        ctx.fill();

        // Use our hand-painted Pirate Chest for Empty Chest & Hookjaw's Treasure!
        if (it.type === ITEM.EMPTY_CHEST || it.type === ITEM.HOOKJAWS_TREASURE) {
          const cImg = this.art.props.chest;
          const cH = 82;
          const cW = cH * (cImg.naturalWidth / Math.max(1, cImg.naturalHeight));
          ctx.drawImage(cImg, (it.x + 10) * S - cW / 2, (it.y + 16 + bob) * S - cH + 6, cW, cH);
        } else {
          this.drawHdSprite(ctx, it.spriteId, it.x, it.y + bob);
        }
      }
    }

    // 7. Hand-Painted 2026 HD DIZZY HERO!
    drawHdDizzy(ctx, engine, this.art, dzX, dzY, time);

    // 8. Foreground Dynamic Objects (Anglerfish, Crabs, Jellyfish, Turtles, Wasps, Boulder, Boat, Torches, Ghost!)
    this.drawHdDynamicObjects(ctx, engine, alpha, time, 4, 9);

    // 9. Continuous Seamless HD Water Wave Crests & Glossy Bubbles
    if (cached) {
      drawHdWaterWaveSpans(ctx, cached.waterWaves, time);
    }

    for (const b of engine.bubbles) {
      const bx = b.x * S;
      const by = b.y * S;
      const br = b.size * S;
      ctx.save();
      ctx.fillStyle = `rgba(186, 240, 255, ${b.alpha * 0.38})`;
      ctx.strokeStyle = `rgba(224, 248, 255, ${b.alpha * 0.92})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.beginPath();
      ctx.arc(bx - br * 0.32, by - br * 0.32, Math.max(1.5, br * 0.28), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 10. FX Particles
    for (const p of engine.particles) {
      const t = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = t;
      ctx.fillStyle = p.color;
      if (p.kind === 'confetti') {
        ctx.translate(p.x * S, p.y * S);
        ctx.rotate(time * 8 + p.x);
        ctx.fillRect(-p.size * 2, -p.size, p.size * 4, p.size * 2);
      } else {
        ctx.beginPath();
        ctx.arc(p.x * S, p.y * S, p.size * 2 * (0.4 + t * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 10b. Floating Arcade Score & Discovery Popups (+500, +1000, SECRET!)
    for (const ft of engine.floatingTexts) {
      const t = Math.max(0, Math.min(1, ft.life / ft.maxLife));
      const fx = ft.x * S;
      const fy = ft.y * S;
      ctx.save();
      ctx.globalAlpha = Math.min(1, t * 1.6);
      ctx.font = '700 24px Fredoka, Outfit, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#3b1906';
      ctx.strokeText(ft.text, fx, fy);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, fx, fy);
      ctx.restore();
    }

    // 11. Subtle Ambient Underwater & Cave Vignette (+ gentle Low-O2 warning pulse!)
    if (engine.mode === 'modern' && engine.isUnderwater() && !engine.hasSnorkel() && engine.oxygen < 0.48 && engine.dyingTimer <= 0) {
      const warnPulse = (0.48 - engine.oxygen) * 0.95 * (0.65 + Math.sin(time * 12) * 0.35);
      const wg = ctx.createRadialGradient(CANVAS_W / 2, topY + playH / 2, 260, CANVAS_W / 2, topY + playH / 2, 740);
      wg.addColorStop(0, 'rgba(239, 68, 68, 0)');
      wg.addColorStop(1, `rgba(239, 68, 68, ${Math.min(0.48, warnPulse)})`);
      ctx.fillStyle = wg;
      ctx.fillRect(0, topY, CANVAS_W, playH);
    } else if (room && (room.biome === 'underwater' || room.biome === 'abyss')) {
      const vg = ctx.createRadialGradient(CANVAS_W / 2, topY + playH / 2, 240, CANVAS_W / 2, topY + playH / 2, 760);
      vg.addColorStop(0, 'rgba(0, 40, 90, 0)');
      vg.addColorStop(1, 'rgba(2, 16, 48, 0.34)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, topY, CANVAS_W, playH);
    } else if (room && (room.biome === 'cave' || room.biome === 'temple')) {
      const vg = ctx.createRadialGradient(
        (dzX + 13) * S,
        (dzY - 10) * S,
        155,
        (dzX + 13) * S,
        (dzY - 10) * S,
        680
      );
      vg.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vg.addColorStop(1, 'rgba(8, 10, 20, 0.38)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, topY, CANVAS_W, playH);
    }

    // 12. Contextual floating prompt pill
    if (engine.phase === 'playing' && engine.nearbyPrompt) {
      drawHdPromptPill(ctx, engine.nearbyPrompt, time);
    }

    ctx.restore(); // end playfield clip

    // 13. Warm Storybook Carved-Wood Header Strip Backdrop (echoing 1989 tropical floral border!)
    this.drawStorybookHeaderBackdrop(ctx);

    // Bottom carved wood & brass gold trim footer bar
    const footGrad = ctx.createLinearGradient(0, 191 * S, 0, CANVAS_H);
    footGrad.addColorStop(0, '#4a2511');
    footGrad.addColorStop(1, '#261207');
    ctx.fillStyle = footGrad;
    ctx.fillRect(0, 191 * S, CANVAS_W, CANVAS_H - 191 * S);

    const trimGrad = ctx.createLinearGradient(0, 0, CANVAS_W, 0);
    trimGrad.addColorStop(0, '#92400e');
    trimGrad.addColorStop(0.25, '#fde047');
    trimGrad.addColorStop(0.5, '#f59e0b');
    trimGrad.addColorStop(0.75, '#fde047');
    trimGrad.addColorStop(1, '#92400e');
    ctx.fillStyle = trimGrad;
    ctx.fillRect(0, 191 * S, CANVAS_W, 4);
    ctx.fillRect(0, 49 * S - 4, CANVAS_W, 4);

    if (room) {
      ctx.save();
      ctx.font = '700 19px Fredoka, Outfit, sans-serif';
      ctx.fillStyle = '#fef3c7';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const sub =
        engine.drunkTimer > 0
          ? `😵 DIZZY WASP STING — CONTROLS REVERSED (${Math.ceil(engine.drunkTimer)}s)  •  ${room.name}`
          : room.name;
      ctx.fillText(sub, CANVAS_W / 2, 196 * S);
      ctx.restore();
    }
  }

  private drawStorybookHeaderBackdrop(ctx: CanvasRenderingContext2D): void {
    const h = 49 * S;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#3e1f0d');
    g.addColorStop(0.5, '#592e14');
    g.addColorStop(1, '#2f1608');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, CANVAS_W, h);

    // Subtle rich tropical wood & blossom decorative weave from the original Amiga HUD!
    ctx.save();
    ctx.globalAlpha = 0.28;
    this.drawHdSprite(ctx, 0x114, 0, 0);
    this.drawHdSprite(ctx, 0x115, 160, 0);
    ctx.restore();
  }

  private drawHdDynamicObjects(
    ctx: CanvasRenderingContext2D,
    engine: DizzyEngine,
    alpha: number,
    time: number,
    minLayer: number,
    maxLayer: number
  ): void {
    for (let i = 0; i < engine.dynObjects.length; i++) {
      const o = engine.dynObjects[i];
      if (!o.active || o.room !== engine.room) continue;
      const def = engine.data.dynamicObjects[i];
      if (def.layer < minLayer || def.layer > maxLayer) continue;

      const ox = o.prevX + (o.x - o.prevX) * alpha;
      const oy = o.prevY + (o.y - o.prevY) * alpha;

      // 1. Torches -> Real glowing animated HD flames!
      if (def.animType === 8) {
        drawHdTorch(ctx, ox, oy, time, i);
        continue;
      }

      // 2. Placed Stepping Chest (animType 1) -> Hand-Painted Pirate Chest!
      if (def.animType === 1) {
        const cImg = this.art.props.chest;
        const cH = 80;
        const cW = cH * (cImg.naturalWidth / Math.max(1, cImg.naturalHeight));
        ctx.drawImage(cImg, (ox + 10) * S - cW / 2, (oy + 17) * S - cH + 6, cW, cH);
        continue;
      }

      // 3. Shopkeeper / Taxman (animType 16) -> Hand-Painted Smiling Pirate Shopkeeper!
      if (def.animType === 16) {
        const breathe = Math.sin(time * 2.6 + i) * 2;
        const kImg = this.art.critters.shopkeeper;
        const kH = 148 - breathe;
        const kW = kH * (kImg.naturalWidth / Math.max(1, kImg.naturalHeight));
        ctx.drawImage(kImg, (ox + 12) * S - kW / 2, (oy + 32) * S - kH + 4, kW, kH);
        continue;
      }

      // 4. Giant Anglerfish (animType 3) -> Hand-Painted Anglerfish + Glowing Lantern Halo!
      if (def.animType === 3) {
        const flip = o.speed < 0;
        const bob = Math.sin(time * 4 + i) * 4;
        const cx = (ox + 16) * S;
        const cy = (oy + 12) * S + bob;
        const aImg = this.art.critters.angler;
        const aH = 114;
        const aW = aH * (aImg.naturalWidth / Math.max(1, aImg.naturalHeight));
        const lureX = cx + (flip ? -aW * 0.42 : aW * 0.42);
        const lureY = cy - aH * 0.24;
        const lg = ctx.createRadialGradient(lureX, lureY, 4, lureX, lureY, 64);
        lg.addColorStop(0, 'rgba(255, 250, 140, 0.85)');
        lg.addColorStop(1, 'rgba(255, 220, 60, 0)');
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.arc(lureX, lureY, 64, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.translate(cx, cy);
        if (flip) ctx.scale(-1, 1);
        ctx.drawImage(aImg, -aW / 2, -aH / 2, aW, aH);
        ctx.restore();
        continue;
      }

      // 5. Cheeky Orange Crab (animType 7) -> Hand-Painted Crab!
      if (def.animType === 7) {
        const tilt = Math.sin(time * 7 + i) * 0.08;
        const crImg = this.art.critters.crab;
        const crH = 98;
        const crW = crH * (crImg.naturalWidth / Math.max(1, crImg.naturalHeight));
        ctx.save();
        ctx.translate((ox + 16) * S, (oy + 11) * S);
        ctx.rotate(tilt);
        ctx.drawImage(crImg, -crW / 2, -crH / 2, crW, crH);
        ctx.restore();
        continue;
      }

      // 6. Translucent Orchid Jellyfish (animType 5) -> Hand-Painted Jellyfish!
      if (def.animType === 5) {
        const pulse = 1 + Math.sin(time * 5 + i) * 0.08;
        const jImg = this.art.critters.jelly;
        const jH = 132;
        const jW = jH * (jImg.naturalWidth / Math.max(1, jImg.naturalHeight));
        ctx.save();
        ctx.translate((ox + 12) * S, (oy + 16) * S);
        ctx.scale(pulse, 2 - pulse);
        ctx.drawImage(jImg, -jW / 2, -jH / 2, jW, jH);
        ctx.restore();
        continue;
      }

      // 7. Smiling Emerald Sea Turtle (animType 6) -> Hand-Painted Turtle!
      if (def.animType === 6) {
        const flip = o.speed < 0;
        const bob = Math.sin(time * 4.5 + i) * 3;
        const tImg = this.art.critters.turtle;
        const tH = 82;
        const tW = tH * (tImg.naturalWidth / Math.max(1, tImg.naturalHeight));
        ctx.save();
        ctx.translate((ox + 13) * S, (oy + 9) * S + bob);
        if (flip) ctx.scale(-1, 1);
        ctx.drawImage(tImg, -tW / 2, -tH / 2, tW, tH);
        ctx.restore();
        continue;
      }

      // 8. Buzzing Jungle Wasps (animType 22 purple dizzy, animType 23 red coin!) -> Hand-Painted Wasp!
      if (def.animType === 22 || def.animType === 23) {
        const flip = o.speed < 0;
        const buzz = Math.sin(time * 28 + i) * 4;
        const cx = (ox + 10) * S;
        const cy = (oy + 11) * S + buzz;
        const wImg = this.art.critters.wasp;
        const wH = 92;
        const wW = wH * (wImg.naturalWidth / Math.max(1, wImg.naturalHeight));
        const aura = ctx.createRadialGradient(cx, cy, 4, cx, cy, 52);
        aura.addColorStop(0, def.animType === 22 ? 'rgba(192, 84, 255, 0.48)' : 'rgba(255, 215, 60, 0.50)');
        aura.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(cx, cy, 52, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.translate(cx, cy);
        if (flip) ctx.scale(-1, 1);
        ctx.drawImage(wImg, -wW / 2, -wH / 2, wW, wH);
        ctx.restore();
        continue;
      }

      // 9. Varnished Wooden Motorboat (animType 17) -> Hand-Painted Boat!
      if (def.animType === 17) {
        const bob = Math.sin(time * 3.2) * 3;
        const bImg = this.art.critters.boat;
        const bH = 128;
        const bW = bH * (bImg.naturalWidth / Math.max(1, bImg.naturalHeight));
        ctx.drawImage(bImg, (ox + 30) * S - bW / 2, (oy + 22) * S - bH + 10 + bob, bW, bH);
        continue;
      }

      // 10. Giant Temple Rolling Boulder (animType 25) -> Smoothly Spinning Hand-Painted Boulder!
      if (def.animType === 25) {
        const cx = (ox + 24.5) * S;
        const cy = (oy + 24.5) * S;
        const rot = -((290 - ox) * 0.08);
        const rImg = this.art.critters.boulder;
        const rH = 204;
        const rW = rH * (rImg.naturalWidth / Math.max(1, rImg.naturalHeight));
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rot);
        ctx.drawImage(rImg, -rW / 2, -rH / 2, rW, rH);
        ctx.restore();
        continue;
      }

      // 11. Carved Mayan Sandstone Golden Egg Pedestal (animType 26, room $37)
      if (def.animType === 26) {
        const px = ox * S;
        const py = oy * S;
        const pw = 24 * S;
        const ph = 24 * S;
        ctx.save();
        const g = ctx.createLinearGradient(px, py, px, py + ph);
        g.addColorStop(0, '#b89a74');
        g.addColorStop(0.5, '#8c704e');
        g.addColorStop(1, '#5c462e');
        ctx.fillStyle = g;
        ctx.strokeStyle = '#2b1d12';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.roundRect(px + 2, py + 2, pw - 4, ph - 4, 8);
        ctx.fill();
        ctx.stroke();
        // Top carved gold-trimmed altar cap
        ctx.fillStyle = '#d4b483';
        ctx.beginPath();
        ctx.roundRect(px - 4, py, pw + 8, 18, 6);
        ctx.fill();
        ctx.stroke();
        // Gold Mayan relief trim
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 3;
        ctx.strokeRect(px + 14, py + 28, pw - 28, ph - 42);
        ctx.restore();
        continue;
      }

      // Dropping spiked cage rope segments (animType 2)
      if (def.animType === 2 && o.ropePoints.length > 0) {
        ctx.save();
        ctx.strokeStyle = '#9a6530';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo((ox + 15.5) * S, 49 * S);
        ctx.lineTo((ox + 15.5) * S, oy * S);
        ctx.stroke();
        ctx.restore();
      }

      let fIdx = o.frame & 3;
      if (o.speed < 0 && def.dirFrames) fIdx += 4;
      const sprId = engine.data.animTable[def.animType]?.[fIdx] ?? 0;

      if (def.animType === 20) {
        ctx.save();
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 30;
        this.drawHdSprite(ctx, sprId, ox, oy);
        ctx.restore();
        continue;
      }

      this.drawHdSprite(ctx, sprId, ox, oy);
    }
  }

  private drawHdSprite(ctx: CanvasRenderingContext2D, sprId: number, x: number, y: number): void {
    const rect = this._hdRects?.[String(sprId)];
    if (!rect) return;
    const [sx, sy, sw, sh] = rect;
    ctx.drawImage(this.hdImg, sx, sy, sw, sh, Math.round(x * S), Math.round(y * S), sw, sh);
  }

  /**
   * 100% AUTHENTIC 1989 AMIGA CLASSIC MODE (with fixed 8px bitmap font crop — ZERO cyan artifacts!)
   */
  private renderAmigaClassicFrame(
    ctx: CanvasRenderingContext2D,
    engine: DizzyEngine,
    dzX: number,
    dzY: number,
    alpha: number,
    time: number
  ): void {
    const room = engine.getCurrentRoom();
    ctx.imageSmoothingEnabled = false;

    ctx.fillStyle = '#00ccff';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 49 * S, CANVAS_W, 142 * S);
    ctx.clip();

    const waveFrame = 0x37 + (Math.floor(time * 8) & 3);
    if (room) {
      for (const [sprId, rx, ry] of room.tiles) {
        const sid = sprId === 0x37 ? waveFrame : sprId;
        this.drawAmigaSprite(ctx, sid, rx, ry);
      }
    }

    for (const sp of engine.data.signposts) {
      if (sp.room !== engine.room || sp.hidden) continue;
      this.drawAmigaSprite(ctx, 0xe7, sp.x, sp.y);
    }

    for (const it of engine.items) {
      if (it.room !== engine.room || it.hidden) continue;
      this.drawAmigaSprite(ctx, it.spriteId, it.x, it.y);
    }

    for (let i = 0; i < engine.dynObjects.length; i++) {
      const o = engine.dynObjects[i];
      if (!o.active || o.room !== engine.room) continue;
      const def = engine.data.dynamicObjects[i];
      const ox = o.prevX + (o.x - o.prevX) * alpha;
      const oy = o.prevY + (o.y - o.prevY) * alpha;
      if (def.animType === 2) {
        for (const [rx, ry] of o.ropePoints) {
          this.drawAmigaSprite(ctx, 0x113, rx, ry);
        }
      }
      let fIdx = o.frame & 3;
      if (def.animType === 25) fIdx = o.frame & 7;
      else if (o.speed < 0 && def.dirFrames) fIdx += 4;
      const sprId = engine.data.animTable[def.animType]?.[fIdx] ?? 0;
      this.drawAmigaSprite(ctx, sprId, ox, oy);
    }

    for (const b of engine.bubbles) {
      this.drawAmigaSprite(ctx, 0x22, b.x, b.y);
    }

    const da = engine.data.dizzyAnims[engine.animState] ?? engine.data.dizzyAnims[0];
    const dizzySpr = da.sprites[engine.animFrame & 7] ?? 0xac;
    if (engine.invulnTimer <= 0 || Math.floor(engine.invulnTimer * 18) % 2 === 1) {
      this.drawAmigaSprite(ctx, dizzySpr, dzX, dzY - 20);
    }

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = S;
    ctx.strokeRect(S / 2, 48.5 * S, CANVAS_W - S, 143 * S);
    ctx.restore();

    // Original 1989 Floral Wooden HUD ($114 & $115)
    this.drawAmigaSprite(ctx, 0x114, 0, 0);
    this.drawAmigaSprite(ctx, 0x115, 160, 0);

    // Exact 8px-cropped Amiga bitmap font (fixes cyan 16px right-padding artifact!)
    this.drawAmigaText(ctx, engine, String(engine.score).padStart(6, '0'), 16, 23);
    this.drawAmigaText(ctx, engine, String(engine.coins).padStart(2, '0'), 280, 23);

    const carried = engine.getCarriedItems();
    const slotYs = [8, 18, 28];
    for (let s = 0; s < 3; s++) {
      const name = carried[s]?.name ?? 'NOTHING';
      const padded = name.padStart(Math.floor((17 + name.length) / 2)).padEnd(17);
      if (engine.mode === 'modern' && s === engine.selectedSlot) {
        ctx.fillStyle = 'rgba(255, 255, 0, 0.28)';
        ctx.fillRect(92 * S, (slotYs[s] - 1) * S, 142 * S, 10 * S);
      }
      this.drawAmigaText(ctx, engine, padded, 96, slotYs[s]);
    }

    if (this.crtScanlines) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
      for (let y = 0; y < CANVAS_H; y += 4) {
        ctx.fillRect(0, y, CANVAS_W, 1.5);
      }
    }
  }

  private drawAmigaSprite(ctx: CanvasRenderingContext2D, sprId: number, x: number, y: number): void {
    const rect = this._amigaRects?.[String(sprId)];
    if (!rect) return;
    const [sx, sy, sw, sh] = rect;
    ctx.drawImage(this.amigaImg, sx, sy, sw, sh, Math.round(x) * S, Math.round(y) * S, sw * S, sh * S);
  }

  private drawAmigaText(
    ctx: CanvasRenderingContext2D,
    engine: DizzyEngine,
    text: string,
    x: number,
    y: number
  ): void {
    let cx = x;
    const up = text.toUpperCase();
    for (let i = 0; i < up.length; i++) {
      const code = up.charCodeAt(i) - 0x20;
      const sprId = code >= 0 && code < engine.data.fontMap.length ? engine.data.fontMap[code] : 0x135;
      const rect = this._amigaRects?.[String(sprId)];
      if (rect) {
        // Amiga $057C0 blits exactly 8px (1 byte) per glyph! Cropping to width=8 removes the cyan right pad!
        const [sx, sy, sw, sh] = rect;
        const gw = Math.min(8, sw);
        ctx.drawImage(this.amigaImg, sx, sy, gw, sh, cx * S, y * S, gw * S, sh * S);
      }
      cx += 8;
    }
  }
}
