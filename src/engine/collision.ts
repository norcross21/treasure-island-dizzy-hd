import type { GameData, RoomDef, RuntimeDynObj } from './types';

export const SCREEN_W = 320;
export const SCREEN_H = 200;
export const PLAY_TOP = 49; // Amiga $131 - $100
export const PLAY_BOTTOM = 191; // Amiga $1bf - $100

/**
 * Exact 1-bit pixel collision map matching Amiga $6E000 collision buffer.
 * Solid room tiles stamp their exact 1-bit sprite mask into `pixels[y * 320 + x]`.
 * Active solid dynamic platforms (placed chest, bridge plank, pulley lift, boulder plug,
 * trapdoor, boats) are checked alongside the static bitmask exactly like Amiga $06B0E.
 */
export class CollisionMap {
  private readonly pixels = new Uint8Array(SCREEN_W * SCREEN_H);
  private readonly masks: Uint8Array;
  private readonly maskMeta: [number, number, number][];

  constructor(data: GameData, maskBytes: Uint8Array) {
    this.masks = maskBytes;
    this.maskMeta = data.maskMeta;
  }

  public buildForRoom(room: RoomDef | undefined): void {
    this.pixels.fill(0);
    if (!room) return;

    for (const [sprId, rx, ry, solid] of room.tiles) {
      if (!solid) continue;
      const meta = this.maskMeta[sprId];
      if (!meta) continue;
      const [sw, sh, byteOff] = meta;

      const yStart = Math.max(PLAY_TOP, ry);
      const yEnd = Math.min(PLAY_BOTTOM, ry + sh);
      const xStart = Math.max(0, rx);
      const xEnd = Math.min(SCREEN_W, rx + sw);

      for (let ty = yStart; ty < yEnd; ty++) {
        const sy = ty - ry;
        const dstRow = ty * SCREEN_W;
        const srcRow = sy * sw;
        for (let tx = xStart; tx < xEnd; tx++) {
          const sx = tx - rx;
          const bitIdx = srcRow + sx;
          if ((this.masks[byteOff + (bitIdx >> 3)] >> (bitIdx & 7)) & 1) {
            this.pixels[dstRow + tx] = 1;
          }
        }
      }
    }
  }

  public isStaticSolid(x: number, y: number): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || ix >= SCREEN_W || iy < 0 || iy >= SCREEN_H) return false;
    return this.pixels[iy * SCREEN_W + ix] === 1;
  }

  public isSolid(
    x: number,
    y: number,
    dynObjs: RuntimeDynObj[],
    data: GameData,
    roomId: number
  ): boolean {
    if (this.isStaticSolid(x, y)) return true;

    // Check active solid dynamic objects in current room (matches Amiga $06AAE-$06B44)
    for (let i = 0; i < dynObjs.length; i++) {
      const o = dynObjs[i];
      if (!o.active || o.room !== roomId) continue;
      const def = data.dynamicObjects[i];
      if (!def.isSolidPlatform) continue;
      const anim = data.animTable[def.animType];
      const sprId = anim ? anim[o.frame & 7] : 0;
      const meta = this.maskMeta[sprId];
      if (!meta) continue;
      const [sw, sh] = meta;
      // Amiga $06ACC: top = y - 1, bottom = y - 1 + h, left = x, right = x + w
      if (x >= o.x && x <= o.x + sw && y >= o.y - 1 && y < o.y - 1 + sh) {
        return true;
      }
    }
    return false;
  }

  /**
   * Checks a horizontal span (feet or head) matching Amiga $0491E (width ~15-16px inside Dizzy's 25px body).
   */
  public isSpanSolid(
    leftX: number,
    rightX: number,
    y: number,
    dynObjs: RuntimeDynObj[],
    data: GameData,
    roomId: number
  ): boolean {
    const step = 3;
    for (let x = leftX; x <= rightX; x += step) {
      if (this.isSolid(x, y, dynObjs, data, roomId)) return true;
    }
    return this.isSolid(rightX, y, dynObjs, data, roomId);
  }

  /**
   * Checks a vertical wall slice matching Amiga $0489E / $048D4.
   * When grounded, leaves the bottom 6px clear for smooth slope step-up while blocking 7px+ ledges.
   * When airborne, probes down to feetY - 3 so Dizzy never clips sideways into platform edges mid-jump.
   */
  public isWallSolid(
    x: number,
    feetY: number,
    dynObjs: RuntimeDynObj[],
    data: GameData,
    roomId: number,
    onGround = true
  ): boolean {
    if (onGround) {
      // Exact Amiga $0489E/$048D4 probes (feetY - 10, -14, -18) so steep 8px rope-bridge logs are smoothly walkable!
      return (
        this.isSolid(x, feetY - 10, dynObjs, data, roomId) ||
        this.isSolid(x, feetY - 14, dynObjs, data, roomId) ||
        this.isSolid(x, feetY - 18, dynObjs, data, roomId)
      );
    }
    return (
      this.isSolid(x, feetY - 4, dynObjs, data, roomId) ||
      this.isSolid(x, feetY - 9, dynObjs, data, roomId) ||
      this.isSolid(x, feetY - 14, dynObjs, data, roomId) ||
      this.isSolid(x, feetY - 18, dynObjs, data, roomId)
    );
  }

  /**
   * Finds the nearest solid floor Y below (x, startY) within maxDist pixels for snapping dropped items.
   */
  public findFloorBelow(
    x: number,
    w: number,
    startY: number,
    maxDist: number,
    dynObjs: RuntimeDynObj[],
    data: GameData,
    roomId: number
  ): number | null {
    const limit = Math.min(PLAY_BOTTOM, Math.floor(startY + maxDist));
    for (let y = Math.floor(startY); y <= limit; y++) {
      if (this.isSpanSolid(x + 2, x + Math.max(4, w - 2), y, dynObjs, data, roomId)) {
        return y;
      }
    }
    return null;
  }
}
