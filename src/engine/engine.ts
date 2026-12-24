import { CollisionMap, PLAY_BOTTOM, PLAY_TOP } from './collision';
import type {
  ActiveMessage,
  BubbleParticle,
  CheatFlags,
  FloatingText,
  FxParticle,
  GameData,
  GameMode,
  GamePhase,
  InputState,
  NearbyPrompt,
  RoomDef,
  RuntimeDynObj,
  RuntimeItem,
  SaveStateV1,
  SoundEvent,
} from './types';

// Item type constants verified from Amiga $05A78 table
export const ITEM = {
  AXE: 0,
  BAG_OF_GOLD: 1,
  BIBLE: 2,
  DEHYDRATED_BOAT: 3,
  EMPTY_CHEST: 4,
  COIN: 5,
  SALTWATER_CROWBAR: 6,
  HOOKJAWS_TREASURE: 7,
  REMOTE_DETONATOR: 8,
  DYNAMITE: 9,
  FIRE_PROOF_SUIT: 10,
  FLIPPERS: 11,
  SNORKEL_1: 12,
  SPADE: 13,
  BRASS_KEY: 14,
  IGNITION_KEY: 15,
  MAGIC_STONE: 16,
  OUTBOARD_MOTOR: 17,
  PETROL: 18,
  POGO_STICK: 19,
  SCROLL: 20,
  HEAVY_WEIGHT: 21,
  VINTAGE_BRANDY: 22,
  GOLD_EGG: 23,
  SNORKEL_2: 24,
} as const;

export const START_ROOM = 0x4d;
export const START_X = 0x1d * 5; // 145
export const START_Y = 0x7e; // 126 (feetY = y + 1, sprite top = y - 20)
export const TITLE_ROOM = 0x27;
export const TITLE_X = 0x28 * 5; // 200
export const TITLE_Y = 0x7a; // 122

// Exact 1989 Amiga 25Hz physics calibrated smoothly to 50Hz fixed sub-steps ($044BE: cmpi.b #2)
export const FIXED_DT = 1 / 50;
const WALK_SPEED = 118; // px/sec (Amiga 25Hz * 5px = 125px/s — crisp, snappy & responsive!)
const GRAVITY = 600; // px/sec^2 (Amiga 25Hz +1/tick = 625px/s^2 — zero floaty moon gravity!)
const FALL_GRAVITY = 660; // px/sec^2 (tight modern landing feel!)
const MAX_FALL = 265; // px/sec
const NORMAL_JUMP_VY = -205; // Apex ~35px in 0.66s round-trip (matches Amiga 28-31px + modern grace!)
const POGO_JUMP_VY = -496; // Apex ~205px (launches cleanly $30 -> $50 -> $70 Island in the Sky!)
const SWIM_GRAVITY = 260; // px/sec^2 (fluid underwater buoyancy)
const SWIM_MAX_FALL = 140; // px/sec
const SWIM_JUMP_VY = -148; // Flippers underwater stroke
const SWIM_POGO_VY = -235;
const STEP_UP_MAX = 9; // Smoothly climbs up to 9px steep canopy & lagoon rope-bridge logs (matches Amiga feetY - 10 wall probe!)

const SAVE_KEY = 'tid_hd_save_v1';

export class DizzyEngine {
  public readonly data: GameData;
  public readonly collision: CollisionMap;

  public mode: GameMode = 'modern';
  public phase: GamePhase = 'title';

  // Dizzy state (x = left edge of 26px Dizzy body; y = Amiga $ADD feet reference, sprite top = y - 20)
  public room = TITLE_ROOM;
  public x = TITLE_X;
  public y = TITLE_Y;
  public prevX = TITLE_X;
  public prevY = TITLE_Y;
  public vx = 0;
  public vy = 0;
  public facing: -1 | 0 | 1 = 0;
  public onGround = false;
  public animState = 0; // 0=idle, 1=walkL, 2=walkR, 3=jumpUp, 4=jumpL, 5=jumpR, 6=drown, 7=die, 8=swimL, 9=swimR
  public animFrame = 0;
  private animTimer = 0;
  public squashX = 1;
  public squashY = 1;

  // Modern gameplay polish timers
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private prevActionDown = false;
  private prevDropDown = false;
  private prevJumpDown = false;
  private messageLockTimer = 0;
  private justRevealedIdx = -1;
  private justRevealedTimer = 0;
  public invulnTimer = 0;
  public oxygen = 1.0; // 1.0 full, drains when underwater without snorkel in Modern Mode
  public hearts = 3;
  public maxHearts = 3;
  public safeRoom = START_ROOM;
  public safeX = START_X;
  public safeY = START_Y;
  private stepSoundAccum = 0;
  private wasUnderwater = false;
  public playTimeSec = 0;

  // Game progress
  public score = 0;
  public coins = 0;
  public inventory: (number | null)[] = [null, null, null]; // stores item.index (0..52)
  public selectedSlot = 0; // in Modern mode, player can pick which slot to drop!
  public visitedRooms = new Set<number>();

  // Runtime world state
  public items: RuntimeItem[] = [];
  public dynObjects: RuntimeDynObj[] = [];
  public triggersActive: boolean[] = [];

  // Special event flags (exact equivalents of Amiga RAM vars!)
  public shopTradeCount = 0; // $142A-$142D (0..4)
  public shopGreetedInRoom = false; // $142C
  public boatPartsPlaced = 0; // $1544 (0..4)
  public taxmanWarned = false; // $AFF
  public spadeGraveWarned = false; // $B00
  public drunkTimer = 0; // $AFB (seconds remaining of reversed controls!)
  public pogoReady = false; // $AFD (standing at Official Pogo Place with Pogo Stick!)
  public teleportTimer = 0; // $B01
  public frozen = false; // $AED
  public dyingTimer = 0; // $AEF
  public screenFlashType: 'none' | 'lightning' | 'teleport' | 'hurt' | 'explosion' = 'none';
  public screenFlashTimer = 0;
  public screenShake = 0;

  // Golden Egg boulder state ($F60, $F61, $1800, $1802)
  public boulderTriggered = false;
  public boulderCountdown = -1;
  public boulderX = 290;
  public boulderY = 64;

  // Attract mode demo state ($40D6, $40D7)
  private attractIdx = 0;
  private attractTicksLeft = 0;
  private attractSubAccum = 0;

  // Visual particles & ambient FX
  public bubbles: BubbleParticle[] = [];
  public particles: FxParticle[] = [];
  public floatingTexts: FloatingText[] = [];
  public floatingNotice: { text: string; timer: number; color: string } | null = null;
  public nearbyPrompt: NearbyPrompt | null = null;
  public activeMessage: ActiveMessage | null = null;
  public cheats: CheatFlags = { godWarp: false, superJump: false, flyAnywhere: false };
  private cheatBuffer = '';

  // Dynamic object timing counters matching Amiga $6900 (speed dividers 0..3)
  private dynDivCounters = [0, 0, 0, 0];
  public waterAnimTime = 0;

  // Sound event queue consumed by Audio engine
  public soundQueue: SoundEvent[] = [];

  // Pre-victory return coords
  private preVictoryX = 140;
  private preVictoryY = 130;
  public victoryComplete = false;
  public deathReason = '';

  constructor(data: GameData, maskBytes: Uint8Array) {
    this.data = data;
    this.collision = new CollisionMap(data, maskBytes);
    this.resetWorldState();
    this.enterTitleAttract();
  }

  public getCurrentRoom(): RoomDef | undefined {
    return this.data.rooms[String(this.room)];
  }

  public getWaterline(): number {
    const rm = this.getCurrentRoom();
    return rm ? rm.waterline : 255;
  }

  public isUnderwater(): boolean {
    const wl = this.getWaterline();
    if (wl >= 255) return false;
    // Matches Amiga $044CC: (y - 11) >= waterline
    return this.y - 11 >= wl;
  }

  public hasItemType(itemType: number): boolean {
    for (const idx of this.inventory) {
      if (idx !== null && this.items[idx]?.type === itemType) return true;
    }
    return false;
  }

  public hasSnorkel(): boolean {
    return this.hasItemType(ITEM.SNORKEL_1) || this.hasItemType(ITEM.SNORKEL_2);
  }

  public getCarriedItems(): (RuntimeItem | null)[] {
    return this.inventory.map((idx) => (idx !== null ? this.items[idx] : null));
  }

  public resetWorldState(): void {
    this.score = 0;
    this.coins = 0;
    this.hearts = this.mode === 'modern' ? 3 : 1;
    this.maxHearts = this.mode === 'modern' ? 3 : 1;
    this.oxygen = 1.0;
    this.invulnTimer = 0;
    this.playTimeSec = 0;
    this.inventory = [null, null, null];
    this.selectedSlot = 0;
    this.visitedRooms.clear();
    this.shopTradeCount = 0;
    this.shopGreetedInRoom = false;
    this.boatPartsPlaced = 0;
    this.taxmanWarned = false;
    this.spadeGraveWarned = false;
    this.drunkTimer = 0;
    this.pogoReady = false;
    this.teleportTimer = 0;
    this.frozen = false;
    this.dyingTimer = 0;
    this.boulderTriggered = false;
    this.boulderCountdown = -1;
    this.boulderX = 290;
    this.boulderY = 64;
    this.activeMessage = null;
    this.floatingNotice = null;
    this.nearbyPrompt = null;
    this.victoryComplete = false;
    this.deathReason = '';
    this.screenFlashType = 'none';
    this.screenFlashTimer = 0;
    this.screenShake = 0;
    this.bubbles = [];
    this.particles = [];
    this.floatingTexts = [];

    // Copy 53 items
    this.items = this.data.items.map((it) => ({
      index: it.index,
      room: it.room,
      type: it.type,
      name: it.name,
      spriteId: it.spriteId,
      hidden: it.hidden,
      x: it.x,
      y: it.y,
    }));

    // Copy 63 dynamic objects
    this.dynObjects = this.data.dynamicObjects.map((d) => ({
      index: d.index,
      room: d.room,
      animType: d.animType,
      x: d.x,
      y: d.y,
      prevX: d.x,
      prevY: d.y,
      speed: d.speed,
      active: d.activeInitially,
      frame: 0,
      ropePoints: [],
    }));

    // Copy 18 triggers
    this.triggersActive = this.data.triggers.map((t) => t.active);
    this.dynDivCounters = [0, 0, 0, 0];
  }

  public enterTitleAttract(): void {
    this.resetWorldState();
    this.phase = 'title';
    this.room = TITLE_ROOM;
    this.x = TITLE_X;
    this.y = TITLE_Y;
    this.prevX = this.x;
    this.prevY = this.y;
    this.vx = 0;
    this.vy = 0;
    this.onGround = true;
    this.animState = 0;
    this.attractIdx = 0;
    this.attractTicksLeft = this.data.attractScript[0]?.[1] ?? 20;
    this.attractSubAccum = 0;
    this.collision.buildForRoom(this.getCurrentRoom());
  }

  public startNewGame(mode: GameMode): void {
    this.mode = mode;
    this.resetWorldState();
    this.phase = 'playing';
    this.enterRoom(START_ROOM, START_X, START_Y, true);
    this.saveCheckpoint();
    this.emitSound('start');
    this.showNotice('Escape Treasure Island — Find 30 Gold Coins!', '#ffe066');
  }

  public setMode(mode: GameMode): void {
    this.mode = mode;
    if (mode === 'classic') {
      this.maxHearts = 1;
      this.hearts = Math.min(this.hearts, 1);
    } else {
      this.maxHearts = 3;
      if (this.hearts < 1) this.hearts = 3;
    }
  }

  public enterRoom(roomId: number, nx: number, ny: number, markSafe = false): void {
    const wrapped = roomId & 0xff;
    this.room = wrapped;
    this.x = nx;
    this.y = ny;
    this.prevX = nx;
    this.prevY = ny;
    this.bubbles = [];
    this.particles = [];
    this.floatingTexts = [];
    this.shopGreetedInRoom = false;
    this.collision.buildForRoom(this.getCurrentRoom());

    // Automatic room-edge floor clearance nudge (fixes rooms whose floor heights step up 4-15px at screen borders!)
    if (
      this.collision.isSpanSolid(this.x + 6, this.x + 19, this.y - 1, this.dynObjects, this.data, this.room) ||
      this.collision.isSpanSolid(this.x + 6, this.x + 19, this.y - 5, this.dynObjects, this.data, this.room)
    ) {
      for (let up = 1; up <= 16; up++) {
        const testY = this.y - up;
        if (testY < PLAY_TOP + 18) break;
        if (
          !this.collision.isSpanSolid(this.x + 6, this.x + 19, testY - 1, this.dynObjects, this.data, this.room) &&
          !this.collision.isSpanSolid(this.x + 6, this.x + 19, testY - 16, this.dynObjects, this.data, this.room)
        ) {
          this.y = testY;
          this.prevY = testY;
          break;
        }
      }
    }

    this.wasUnderwater = this.isUnderwater();

    // Award 1,000 points for discovering a new room (matches Amiga $05A46!)
    if (this.phase === 'playing' && !this.visitedRooms.has(wrapped)) {
      this.visitedRooms.add(wrapped);
      if (wrapped !== 0x09 && wrapped !== 0x0a) {
        this.score += 1000;
        if (this.visitedRooms.size > 1) {
          this.spawnFloatingText(this.x + 12, Math.max(PLAY_TOP + 16, this.y - 24), '+1000', '#7dd3fc');
        }
      }
    }

    // Record safe checkpoint when entering a non-lethal room state
    if (markSafe || (this.phase === 'playing' && (!this.isUnderwater() || this.hasSnorkel()) && this.room !== 0x59)) {
      this.saveCheckpoint();
    }

    if (this.phase === 'playing' && this.mode === 'modern') {
      this.persistSave();
    }
  }

  private saveCheckpoint(): void {
    this.safeRoom = this.room;
    this.safeX = Math.max(14, Math.min(280, this.x));
    this.safeY = this.y;
  }

  public emitSound(type: SoundEvent['type']): void {
    if (this.phase === 'title') return;
    this.soundQueue.push({ type });
  }

  public showNotice(text: string, color = '#fff7d6'): void {
    this.floatingNotice = { text, timer: 2.8, color };
  }

  public spawnFloatingText(x: number, y: number, text: string, color = '#fde047'): void {
    if (this.phase !== 'playing' && this.phase !== 'victory') return;
    this.floatingTexts.push({ x, y, text, color, life: 0.95, maxLife: 0.95 });
  }

  public openMessage(msgId: number, speaker?: string): void {
    const rawLines = this.data.messages[msgId];
    if (!rawLines) return;
    const lines = rawLines.map((l) => l[1]);
    let title = speaker || 'ISLAND SCROLL';
    if (!speaker) {
      if (msgId >= 2 && msgId <= 11) title = 'THE ISLAND SHOPKEEPER';
      else if (msgId === 12 || msgId === 13) title = 'THE BOAT TAXMAN';
      else if (msgId === 25 || msgId === 26) title = 'CONGRATULATIONS!';
      else if (msgId === 23 || msgId === 24) title = 'GULP!!';
      else if (msgId >= 29) title = 'ORIGINAL 1989 AMIGA CREDITS';
    }
    this.activeMessage = { id: msgId, title, lines, speaker: title };
    if (this.phase === 'playing') {
      this.phase = 'message';
      this.messageLockTimer = 0.16;
      this.prevActionDown = true;
      this.prevJumpDown = true;
      this.emitSound('scroll');
    }
  }

  public dismissMessage(): void {
    if (this.phase === 'message') {
      this.activeMessage = null;
      this.phase = 'playing';
      // Debounce action key so closing a message doesn't re-trigger immediately
      this.prevActionDown = true;
    } else if (this.phase === 'victory') {
      // Matches Amiga $04FC6: return to harbor $59 if not 30 coins, or keep celebrating
      if (!this.victoryComplete) {
        this.activeMessage = null;
        this.phase = 'playing';
        this.enterRoom(0x59, this.preVictoryX, this.preVictoryY, false);
        this.prevActionDown = true;
      }
    }
  }

  public handleKeyTyped(key: string): void {
    if (key.length !== 1) return;
    const ch = key.toUpperCase();
    if (ch < 'A' || ch > 'Z') return;
    this.cheatBuffer = (this.cheatBuffer + ch).slice(-16);
    if (this.cheatBuffer.endsWith('EGGSONLEGS')) {
      this.cheats.godWarp = !this.cheats.godWarp;
      this.showNotice(
        this.cheats.godWarp ? 'CHEAT: EGGSONLEGS (Invincible + Pause Warp!)' : 'CHEAT OFF: EGGSONLEGS',
        '#7ef9ff'
      );
      this.emitSound('puzzle');
    } else if (this.cheatBuffer.endsWith('EGGONASPRING')) {
      this.cheats.superJump = !this.cheats.superJump;
      this.showNotice(
        this.cheats.superJump ? 'CHEAT: EGGONASPRING (Super Jump!)' : 'CHEAT OFF: EGGONASPRING',
        '#7ef9ff'
      );
      this.emitSound('puzzle');
    } else if (this.cheatBuffer.endsWith('ICANFLY')) {
      this.cheats.flyAnywhere = !this.cheats.flyAnywhere;
      this.showNotice(
        this.cheats.flyAnywhere ? 'CHEAT: ICANFLY (Swim/Fly Anywhere!)' : 'CHEAT OFF: ICANFLY',
        '#7ef9ff'
      );
      this.emitSound('puzzle');
    }
  }

  public warpDirection(dx: number, dy: number): void {
    if (!this.cheats.godWarp) return;
    const nextRoom = (this.room + dx + dy * 0x20) & 0xff;
    if (this.data.rooms[String(nextRoom)]) {
      this.enterRoom(nextRoom, 145, 110, false);
      this.showNotice(`Warped to ${this.getCurrentRoom()?.name ?? nextRoom.toString(16)}`, '#7ef9ff');
    }
  }

  public selectInventorySlot(slot: number): void {
    if (slot >= 0 && slot < 3) {
      this.selectedSlot = slot;
    }
  }

  public cycleInventorySlot(dir = 1): void {
    this.selectedSlot = (this.selectedSlot + dir + 3) % 3;
  }

  /**
   * Main fixed-timestep simulation step (50 Hz).
   */
  public step(input: InputState): void {
    this.waterAnimTime += FIXED_DT;
    this.prevX = this.x;
    this.prevY = this.y;
    for (const o of this.dynObjects) {
      o.prevX = o.x;
      o.prevY = o.y;
    }

    // Relax squash & stretch smoothly back to (1, 1)
    this.squashX += (1 - this.squashX) * 0.24;
    this.squashY += (1 - this.squashY) * 0.24;

    if (this.screenFlashTimer > 0) {
      this.screenFlashTimer = Math.max(0, this.screenFlashTimer - FIXED_DT);
      if (this.screenFlashTimer === 0) this.screenFlashType = 'none';
    }
    if (this.screenShake > 0) {
      this.screenShake = Math.max(0, this.screenShake - FIXED_DT * 24);
    }
    if (this.floatingNotice) {
      this.floatingNotice.timer -= FIXED_DT;
      if (this.floatingNotice.timer <= 0) this.floatingNotice = null;
    }

    this.updateParticles();

    if (this.phase === 'paused' || this.phase === 'gameover') {
      return;
    }

    if (this.phase === 'message') {
      if (this.messageLockTimer > 0) {
        this.messageLockTimer = Math.max(0, this.messageLockTimer - FIXED_DT);
      } else if ((input.action && !this.prevActionDown) || (input.jump && !this.prevJumpDown)) {
        this.dismissMessage();
      }
      this.prevActionDown = input.action;
      this.prevJumpDown = input.jump;
      this.prevDropDown = input.drop;
      return;
    }

    if (this.phase === 'victory') {
      // Bounce happily on the victory shore (matches Amiga $041C6)
      this.stepPhysics({ left: false, right: false, jump: true, action: false, drop: false, up: false, down: false });
      this.updateDynamicObjects();
      if (input.action && !this.prevActionDown && !this.victoryComplete) {
        this.dismissMessage();
      }
      this.prevActionDown = input.action;
      return;
    }

    if (this.phase === 'title') {
      this.stepAttractMode();
      return;
    }

    // Active playing state
    this.playTimeSec += FIXED_DT;
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - FIXED_DT);
    if (this.drunkTimer > 0) this.drunkTimer = Math.max(0, this.drunkTimer - FIXED_DT);
    if (this.justRevealedTimer > 0) {
      this.justRevealedTimer = Math.max(0, this.justRevealedTimer - FIXED_DT);
      if (this.justRevealedTimer === 0) this.justRevealedIdx = -1;
    }

    // Handle Magic Stone teleport sequence ($041D8)
    if (this.teleportTimer > 0) {
      this.teleportTimer -= FIXED_DT;
      if (this.teleportTimer <= 0) {
        this.frozen = false;
        // Teleport to Cloud ($75, x=$34*5=260, y=$4b=75)
        this.enterRoom(0x75, 0x34 * 5, 0x4b, true);
        this.spawnBurst(this.x + 12, this.y - 10, '#7ef9ff', 22, 'sparkle');
        this.showNotice('Teleported to the Sky Clouds!', '#7ef9ff');
      }
      return;
    }

    // Handle dying animation
    if (this.dyingTimer > 0) {
      this.dyingTimer -= FIXED_DT;
      this.stepDyingAnimation();
      if (this.dyingTimer <= 0) {
        this.finishDeathOrRespawn();
      }
      this.updateDynamicObjects();
      return;
    }

    // Normal gameplay update
    this.stepPhysics(input);
    if (this.phase !== 'playing') {
      this.prevActionDown = input.action;
      this.prevDropDown = input.drop;
      this.prevJumpDown = input.jump;
      return;
    }
    this.updateBubbles();
    this.updateDynamicObjects();
    if (this.phase !== 'playing') {
      this.prevActionDown = input.action;
      this.prevDropDown = input.drop;
      this.prevJumpDown = input.jump;
      return;
    }
    this.checkWaterDrowning();
    this.updateSignpostsAndPogo(input);
    if (this.phase !== 'playing') {
      this.prevActionDown = input.action;
      this.prevDropDown = input.drop;
      this.prevJumpDown = input.jump;
      return;
    }
    this.autoCollectVisibleCoins();
    this.handleItemPickupOrDrop(input);
    this.checkPuzzleTriggers();
    this.updateSafeGroundCheckpoint();
    this.computeNearbyPrompt();

    this.prevActionDown = input.action;
    this.prevDropDown = input.drop;
    this.prevJumpDown = input.jump;
  }

  private stepAttractMode(): void {
    const entry = this.data.attractScript[this.attractIdx];
    if (!entry) {
      this.enterTitleAttract();
      return;
    }
    const [bits] = entry;
    const demoInput: InputState = {
      action: (bits & 1) !== 0,
      jump: (bits & 2) !== 0,
      right: (bits & 4) !== 0,
      left: (bits & 8) !== 0,
      drop: false,
      up: false,
      down: false,
    };

    this.stepPhysics(demoInput);
    this.updateBubbles();
    this.updateDynamicObjects();

    // Advance attract script at Amiga 12.5 Hz rate
    this.attractSubAccum += FIXED_DT;
    if (this.attractSubAccum >= 0.08) {
      this.attractSubAccum -= 0.08;
      this.attractTicksLeft--;
      if (this.attractTicksLeft <= 0) {
        this.attractIdx++;
        if (this.attractIdx >= this.data.attractScript.length) {
          this.enterTitleAttract();
          return;
        }
        const [nextBits, nextDur] = this.data.attractScript[this.attractIdx];
        if (nextBits === 0xfe) {
          // Demo jumps to Castaway Beach $4D!
          this.enterRoom(START_ROOM, START_X, START_Y, false);
          this.attractIdx++;
          this.attractTicksLeft = this.data.attractScript[this.attractIdx]?.[1] ?? 10;
        } else if (nextBits === 0xff) {
          this.enterTitleAttract();
          return;
        } else {
          this.attractTicksLeft = nextDur;
        }
      }
    }
  }

  private stepPhysics(rawInput: InputState): void {
    if (this.frozen) {
      this.vx = 0;
      this.vy = 0;
      this.animState = 0;
      return;
    }

    // Reversed left/right when wasp-stung ($AFB)
    const left = this.drunkTimer > 0 ? rawInput.right : rawInput.left;
    const right = this.drunkTimer > 0 ? rawInput.left : rawInput.right;
    const jumpPressed = rawInput.jump && !this.prevJumpDown;
    const jumpHeld = rawInput.jump;

    if (jumpPressed) {
      this.jumpBufferTimer = 0.14;
    } else if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - FIXED_DT);
    }

    const underwater = this.isUnderwater();
    const canSwim = this.cheats.flyAnywhere || (underwater && this.hasItemType(ITEM.FLIPPERS));

    // Splash FX when crossing water surface!
    if (underwater !== this.wasUnderwater) {
      this.wasUnderwater = underwater;
      const wl = this.getWaterline();
      if (wl > 20 && wl < 200) {
        this.spawnBurst(this.x + 12, wl, '#b8f0ff', 10, 'splash');
        this.emitSound('splash');
      }
    }

    // Coyote time on ground (120ms modern grace; 0 in Classic mode)
    if (this.onGround) {
      this.coyoteTimer = this.mode === 'modern' ? 0.12 : 0.02;
    } else if (this.coyoteTimer > 0) {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - FIXED_DT);
    }

    // Horizontal movement
    const wantDir: -1 | 0 | 1 = left && !right ? -1 : right && !left ? 1 : 0;

    if (this.onGround || canSwim || this.mode === 'modern') {
      // Crisp, snappy ground/swim response + responsive Modern air control over ledges!
      const speedMul = underwater && !canSwim ? 0.8 : 1.0;
      if (this.onGround || canSwim) {
        this.vx = wantDir * WALK_SPEED * speedMul;
      } else if (this.mode === 'modern') {
        const targetVx = wantDir * WALK_SPEED * speedMul;
        this.vx += (targetVx - this.vx) * 0.44;
      }
    }

    // Jump / Swim stroke (matches Amiga $04610: grounded jump ALWAYS takes priority so Pogo works WITH Flippers!)
    const wantsJump = this.mode === 'modern' ? this.jumpBufferTimer > 0 || (canSwim && jumpHeld) : jumpHeld;
    if (wantsJump) {
      if (this.coyoteTimer > 0) {
        const isMega = this.pogoReady || this.cheats.superJump;
        this.vy = isMega ? POGO_JUMP_VY : NORMAL_JUMP_VY;
        this.vx = wantDir * WALK_SPEED;
        this.onGround = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.animFrame = 0;
        this.animState = wantDir < 0 ? 4 : wantDir > 0 ? 5 : 3;
        this.squashX = 0.78;
        this.squashY = 1.26;
        this.emitSound(isMega ? 'pogo' : 'jump');
        this.spawnBurst(this.x + 12, this.y, isMega ? '#ffe066' : '#ffffff', isMega ? 14 : 6, 'dust');
      } else if (canSwim && (jumpPressed || (jumpHeld && this.vy > -35))) {
        const isMega = this.pogoReady || this.cheats.superJump;
        this.vy = isMega ? SWIM_POGO_VY : SWIM_JUMP_VY;
        this.onGround = false;
        this.jumpBufferTimer = 0;
        this.animState = wantDir < 0 ? 8 : wantDir > 0 ? 9 : this.facing < 0 ? 8 : 9;
        if (underwater && Math.random() < 0.65) this.spawnBubble();
      }
    }

    // Apply gravity (snappier descent on land; smooth buoyancy + optional Down-dive underwater!)
    if (underwater) {
      this.vy = Math.min(SWIM_MAX_FALL, this.vy + SWIM_GRAVITY * FIXED_DT);
      if (canSwim && rawInput.down) {
        this.vy = Math.min(SWIM_MAX_FALL * 1.35, this.vy + 280 * FIXED_DT);
      }
    } else {
      const grav = this.vy > 0 ? FALL_GRAVITY : GRAVITY;
      this.vy = Math.min(MAX_FALL, this.vy + grav * FIXED_DT);
    }

    // Move horizontally with leading-edge validated slope step-up (NEVER wedges Dizzy when walking away from a wall!)
    if (Math.abs(this.vx) > 0.01) {
      const dx = this.vx * FIXED_DT;
      const nextX = this.x + dx;
      const probeX = dx < 0 ? nextX + 2 : nextX + 22;

      if (!this.collision.isWallSolid(probeX, this.y, this.dynObjects, this.data, this.room, this.onGround)) {
        if (this.onGround) {
          // Only check leading half + core foot span so brushing a wall behind Dizzy NEVER blocks walking away!
          const leadLeft = dx < 0 ? nextX + 6 : nextX + 11;
          const leadRight = dx < 0 ? nextX + 14 : nextX + 19;
          let climbedY = this.y;
          let clear = false;
          for (let up = 0; up <= STEP_UP_MAX; up++) {
            const tryY = this.y - up;
            if (
              !this.collision.isSpanSolid(leadLeft, leadRight, tryY - 1, this.dynObjects, this.data, this.room) &&
              !this.collision.isSpanSolid(leadLeft, leadRight, tryY - 18, this.dynObjects, this.data, this.room)
            ) {
              climbedY = tryY;
              clear = true;
              break;
            }
          }
          if (clear) {
            this.x = nextX;
            this.y = climbedY;
          } else {
            this.vx = 0;
          }
        } else {
          this.x = nextX;
        }
      } else if (this.onGround) {
        this.vx = 0;
      }
    }

    // Unconditional room Left / Right edge transitions (works even while riding moving boats/platforms!)
    if (this.x <= 5) {
      const target = (this.room - 1) & 0xff;
      if (this.data.rooms[String(target)]) {
        this.enterRoom(target, 278, this.y);
        return;
      } else {
        this.x = 6;
        this.vx = 0;
      }
    } else if (this.x >= 285) {
      const target = (this.room + 1) & 0xff;
      if (this.data.rooms[String(target)]) {
        this.enterRoom(target, 12, this.y);
        return;
      } else {
        this.x = 284;
        this.vx = 0;
      }
    }

    // Move vertically pixel-by-pixel for 100% tunnel-free collision!
    const dy = this.vy * FIXED_DT;
    const steps = Math.max(1, Math.ceil(Math.abs(dy)));
    const stepY = dy / steps;
    const wasOnGround = this.onGround;
    this.onGround = false;

    for (let s = 0; s < steps; s++) {
      if (stepY < 0) {
        // Use round egg crown (x+8..x+17) for ceiling checks + Modern corner-nudge forgiveness!
        const nextY = this.y + stepY;
        const leftHit = this.collision.isSolid(this.x + 8, nextY - 19, this.dynObjects, this.data, this.room);
        const midHit = this.collision.isSolid(this.x + 12, nextY - 19, this.dynObjects, this.data, this.room);
        const rightHit = this.collision.isSolid(this.x + 17, nextY - 19, this.dynObjects, this.data, this.room);
        if (leftHit || midHit || rightHit) {
          let nudged = false;
          if (this.mode === 'modern' && !midHit && leftHit !== rightHit) {
            const dir = leftHit ? 1 : -1;
            for (let shift = 1; shift <= 4; shift++) {
              const nx = this.x + dir * shift;
              if (!this.collision.isSpanSolid(nx + 8, nx + 17, nextY - 19, this.dynObjects, this.data, this.room)) {
                this.x = nx;
                nudged = true;
                break;
              }
            }
          }
          if (!nudged) {
            this.vy = 0;
            break;
          }
        }
        this.y = nextY;
        if (this.y < 66) {
          const target = (this.room + 0x20) & 0xff;
          if (this.data.rooms[String(target)]) {
            this.enterRoom(target, this.x, Math.min(176, this.y + 114));
            return;
          } else {
            this.y = 66;
            this.vy = 0;
            break;
          }
        }
      } else {
        const nextY = this.y + stepY;
        if (this.collision.isSpanSolid(this.x + 6, this.x + 19, nextY, this.dynObjects, this.data, this.room)) {
          if (!wasOnGround && this.vy > 85) {
            this.squashX = 1.2;
            this.squashY = 0.82;
            this.spawnBurst(this.x + 12, this.y, '#e8dfc5', 4, 'dust');
          }
          this.vy = 0;
          this.onGround = true;
          break;
        }
        this.y = nextY;
        if (this.y >= 182) {
          const target = (this.room - 0x20) & 0xff;
          if (this.data.rooms[String(target)]) {
            this.enterRoom(target, this.x, Math.max(70, this.y - 114));
            return;
          } else {
            this.y = 181;
            this.vy = 0;
            this.onGround = true;
            break;
          }
        }
      }
    }

    // Directional Top / Bottom transition check (supports riding elevators while preventing vertical room ping-pong!)
    if (this.y < 66 && this.vy <= 0) {
      const target = (this.room + 0x20) & 0xff;
      if (this.data.rooms[String(target)]) {
        this.enterRoom(target, this.x, Math.min(176, this.y + 114));
        return;
      }
    } else if (this.y >= 182 && this.vy >= 0) {
      const target = (this.room - 0x20) & 0xff;
      if (this.data.rooms[String(target)]) {
        this.enterRoom(target, this.x, Math.max(70, this.y - 114));
        return;
      }
    }

    // Follow downward slopes smoothly when walking on ground
    if (!this.onGround && wasOnGround && this.vy >= 0) {
      for (let d = 1; d <= 6; d++) {
        if (this.collision.isSpanSolid(this.x + 6, this.x + 19, this.y + d, this.dynObjects, this.data, this.room)) {
          this.y += d;
          this.vy = 0;
          this.onGround = true;
          break;
        }
      }
    }

    // Update facing & animation state (matches Amiga $046AA-$04754)
    if (wantDir !== 0) this.facing = wantDir;
    if (this.onGround) {
      if (Math.abs(this.vx) > 4) {
        this.animState = this.vx < 0 ? 1 : 2;
        this.stepSoundAccum += FIXED_DT;
        if (this.stepSoundAccum >= 0.2) {
          this.stepSoundAccum = 0;
          this.emitSound(this.room === 0x0d ? 'step_belly' : 'step');
        }
      } else {
        this.animState = 0;
        this.stepSoundAccum = 0.14;
      }
    } else if (canSwim) {
      this.animState = this.vx < -2 ? 8 : this.vx > 2 ? 9 : this.animState === 8 ? 8 : 9;
    } else {
      if (this.animState < 3 || this.animState > 5) {
        this.animState = this.vx < -4 ? 4 : this.vx > 4 ? 5 : 3;
      }
    }

    // Advance 8-frame Dizzy animation cycle crisply (~21fps somersault roll matching 25Hz Amiga tempo!)
    this.animTimer += FIXED_DT;
    const frameDur = this.animState === 0 ? 0.18 : 0.048;
    if (this.animTimer >= frameDur) {
      this.animTimer -= frameDur;
      this.animFrame = (this.animFrame + 1) & 7;
    }
  }

  private stepDyingAnimation(): void {
    const underwater = this.isUnderwater();
    this.animState = underwater ? 6 : 7;
    if (underwater) {
      // Float upwards slowly while drowning (Amiga $044FE: adf = -2)
      this.y = Math.max(PLAY_TOP + 12, this.y - 22 * FIXED_DT);
    }
    this.animTimer += FIXED_DT;
    if (this.animTimer >= 0.1) {
      this.animTimer = 0;
      this.animFrame = (this.animFrame + 1) & 7;
    }
  }

  private triggerHazardHit(reason: string, instantKillInClassic = true): void {
    if (this.cheats.godWarp || this.dyingTimer > 0) return;
    if (this.mode === 'modern' && this.invulnTimer > 0) return;

    this.deathReason = reason;
    if (this.mode === 'modern' && this.hearts > 1) {
      this.hearts--;
      this.invulnTimer = 2.4;
      this.screenFlashType = 'hurt';
      this.screenFlashTimer = 0.28;
      this.screenShake = 6;
      this.oxygen = 1.0;
      this.emitSound('hurt');
      this.spawnBurst(this.x + 12, this.y - 10, '#ff5555', 14, 'sparkle');
      this.showNotice(`${reason}! (${this.hearts} ♥ left — returned to safe spot)`, '#ff9b9b');
      // Respawn cleanly at safe checkpoint!
      this.enterRoom(this.safeRoom, this.safeX, this.safeY, false);
      this.vy = 0;
      this.vx = 0;
      this.frozen = false;
      this.persistSave();
      return;
    }

    // Final heart lost (or 1989 Classic instant death!)
    if (instantKillInClassic || this.hearts <= 1) {
      this.hearts = 0;
      this.dyingTimer = 1.9;
      this.frozen = false;
      this.vx = 0;
      this.vy = 0;
      this.animFrame = 0;
      this.screenFlashType = 'hurt';
      this.screenFlashTimer = 0.35;
      this.screenShake = 8;
      this.emitSound('die');
    }
  }

  private finishDeathOrRespawn(): void {
    this.phase = 'gameover';
  }

  private checkWaterDrowning(): void {
    if (this.dyingTimer > 0 || this.cheats.godWarp) return;
    const underwater = this.isUnderwater();

    if (!underwater) {
      this.oxygen = Math.min(1.0, this.oxygen + FIXED_DT * 1.6);
      return;
    }

    // Pier danger zone ($58 x > 110, or $59): NO SWIMMING OFF THIS PIER — even with snorkel! (Amiga $04F26-$04F5C)
    const forbiddenWater = this.room === 0x59 || (this.room === 0x58 && this.x > 110);

    if (forbiddenWater || !this.hasSnorkel()) {
      if (this.mode === 'classic') {
        this.triggerHazardHit(forbiddenWater ? 'Swept away off the Pier!' : 'Drowned without a Snorkel!');
      } else {
        // Modern Mode: generous 4.5s oxygen grace meter in shallows (or 1.2s in forbidden pier riptide)
        const drainRate = forbiddenWater ? 0.85 : 0.22;
        this.oxygen = Math.max(0, this.oxygen - FIXED_DT * drainRate);
        if (this.oxygen <= 0) {
          this.triggerHazardHit(forbiddenWater ? 'Swept out by the Pier Riptide!' : 'Ran out of air! Bring a Snorkel');
        }
      }
    } else {
      // Safe with Snorkel!
      this.oxygen = Math.min(1.0, this.oxygen + FIXED_DT * 1.2);
    }
  }

  private updateBubbles(): void {
    const wl = this.getWaterline();
    // Spawn bubbles from Dizzy when submerged (matches Amiga $04C14-$04C38)
    if (this.isUnderwater() && this.bubbles.length < 18 && Math.random() < 0.14) {
      this.spawnBubble();
    }
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.y -= b.speed * FIXED_DT;
      b.wobble += FIXED_DT * 5;
      b.x += Math.sin(b.wobble) * 8 * FIXED_DT;
      if (b.y <= Math.max(PLAY_TOP, wl) || this.collision.isStaticSolid(b.x, b.y)) {
        this.bubbles.splice(i, 1);
      }
    }
  }

  private spawnBubble(): void {
    this.bubbles.push({
      x: this.x + 8 + Math.random() * 10,
      y: this.y - 16,
      speed: 22 + Math.random() * 26,
      size: 1.5 + Math.random() * 2.5,
      alpha: 0.75 + Math.random() * 0.25,
      wobble: Math.random() * Math.PI * 2,
    });
  }

  public spawnBurst(
    x: number,
    y: number,
    color: string,
    count: number,
    kind: FxParticle['kind']
  ): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = kind === 'splash' ? 28 + Math.random() * 50 : 18 + Math.random() * 65;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (kind === 'splash' ? 40 : 18),
        life: 0.35 + Math.random() * 0.45,
        maxLife: 0.8,
        size: 2 + Math.random() * 3,
        color,
        kind,
      });
    }
  }

  private updateParticles(): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= FIXED_DT;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * FIXED_DT;
      p.y += p.vy * FIXED_DT;
      if (p.kind === 'splash' || p.kind === 'confetti') {
        p.vy += 120 * FIXED_DT;
      } else if (p.kind === 'ember') {
        p.vy -= 25 * FIXED_DT;
      }
    }
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= FIXED_DT;
      ft.y -= 20 * FIXED_DT;
      if (ft.life <= 0) this.floatingTexts.splice(i, 1);
    }
  }

  /**
   * Updates all 63 dynamic objects (enemies, moving platforms, dropping cages,
   * Indiana Jones rolling boulder, Hookjaw's ghost, torches, boats) faithfully matching Amiga $0677E-$06D6C!
   */
  private updateDynamicObjects(): void {
    // Authentic 50Hz PAL Amiga divider table ($06922: div0=25Hz, div1=12.5Hz, div2=8.33Hz, div3=6.25Hz)
    const mods = [2, 4, 6, 8];
    for (let k = 0; k < 4; k++) {
      this.dynDivCounters[k] = (this.dynDivCounters[k] + 1) % mods[k];
    }

    for (let i = 0; i < this.dynObjects.length; i++) {
      const o = this.dynObjects[i];
      if (!o.active || o.room !== this.room) continue;
      const def = this.data.dynamicObjects[i];

      // Special: Indiana Jones Rolling Boulder (index 49, room $37, runs at 25Hz -> 80px/s, fair vs Dizzy 118px/s!)
      if (i === 49) {
        if (this.boulderTriggered && this.dynDivCounters[0] === 0) {
          if (this.boulderCountdown > 0) {
            this.boulderCountdown--;
          } else if (this.boulderCountdown === 0) {
            if (this.boulderX >= 0xb0 - 0x100) {
              this.boulderX -= 3.2;
              this.boulderY += 0.8;
              this.screenShake = Math.max(this.screenShake, 2.5);
              if (Math.random() < 0.35) {
                this.spawnBurst(this.boulderX + 24, this.boulderY + 42, '#b9a88b', 2, 'dust');
              }
            }
            o.x = this.boulderX;
            o.y = this.boulderY + ((Math.floor(this.boulderX) & 2) ? 2 : 0);
            o.frame = Math.abs(Math.floor(this.boulderY)) & 7;
          }
        }
        this.checkDynamicCollision(o, def);
        continue;
      }

      // Advance movement & frame according to speed divider
      if (this.dynDivCounters[def.speedDiv] === 0) {
        // Move along X or Y (speed 100/-100 in Amiga means animate-in-place stationary, e.g. torches & crabs!)
        const effSpeed = o.speed === 100 || o.speed === -100 ? 0 : o.speed;
        if (effSpeed !== 0) {
          const prevVal = def.vertical ? o.y : o.x;
          const nextVal = prevVal + effSpeed;
          if (def.vertical) o.y = nextVal;
          else o.x = nextVal;

          // If this is a dropping spiked cage (animType 2), leave rope trail segments (Amiga $06A3E)
          if (def.animType === 2 && o.ropePoints.length < 40) {
            const last = o.ropePoints[o.ropePoints.length - 1];
            if (!last || Math.abs(o.y - last[1]) >= 8) {
              o.ropePoints.push([o.x + 11, o.y - 1]);
            }
          }

          // Check bounds (Amiga $06856-$068FE)
          if (nextVal <= def.minBound || nextVal >= def.maxBound) {
            const wrapVal = nextVal <= def.minBound ? def.maxBound : def.minBound;
            if (def.edgeMode === 0) {
              o.speed = -o.speed;
            } else if (def.edgeMode === 1) {
              o.speed = 0;
              // Unfreeze Dizzy if cage trap finished falling!
              if (def.animType === 2) this.frozen = false;
            } else if (def.edgeMode === 2) {
              o.active = false;
              if (i === 41) this.frozen = false; // Ghost finished pass
            } else if (def.edgeMode === 3) {
              if (def.vertical) o.y = wrapVal;
              else o.x = wrapVal;
            }
          }

          // Carry Dizzy along if standing on a solid moving platform (boat, bubble lift, pulley!)
          if (def.isSolidPlatform && this.onGround) {
            const meta = this.data.maskMeta[this.data.animTable[def.animType][0]];
            if (meta) {
              const [sw] = meta;
              if (
                this.x + 20 >= o.x &&
                this.x + 5 <= o.x + sw &&
                Math.abs(this.y - (o.y - 1)) <= 6
              ) {
                if (def.vertical) this.y += effSpeed;
                else this.x += effSpeed;
              }
            }
          }
        }

        // Advance animation frame
        const fc = Math.max(1, def.frameCount);
        o.frame = (o.frame + 1) % fc;
      }

      // Torch ember particles in HD mode
      if (def.animType === 8 && Math.random() < 0.12) {
        this.particles.push({
          x: o.x + 5 + (Math.random() - 0.5) * 4,
          y: o.y + 4,
          vx: (Math.random() - 0.5) * 10,
          vy: -14 - Math.random() * 14,
          life: 0.45,
          maxLife: 0.45,
          size: 2,
          color: Math.random() < 0.5 ? '#ffae2b' : '#ffe86b',
          kind: 'ember',
        });
      }

      // Check collision with Dizzy
      if (this.phase === 'playing') {
        this.checkDynamicCollision(o, def);
      }
    }
  }

  private getDizzyHitbox(): { x1: number; y1: number; x2: number; y2: number } {
    const h = 20;
    return {
      x1: this.x + 3,
      x2: this.x + 23,
      y1: this.y - h,
      y2: this.y,
    };
  }

  private boxesOverlap(
    ax1: number,
    ay1: number,
    ax2: number,
    ay2: number,
    bx1: number,
    by1: number,
    bx2: number,
    by2: number
  ): boolean {
    return ax1 < bx2 && ax2 > bx1 && ay1 < by2 && ay2 > by1;
  }

  private checkDynamicCollision(o: RuntimeDynObj, def: (typeof this.data.dynamicObjects)[number]): void {
    if (!def.lethal || this.dyingTimer > 0) return;

    // Stationary cages (anim 2 with speed == 0) don't kill until falling (Amiga $06B4E)
    if (def.animType === 2 && o.speed === 0) return;

    // Torches/Flames (anim 8): Fire-Proof Suit protects Dizzy! (Amiga $06B62)
    if (def.animType === 8 && this.hasItemType(ITEM.FIRE_PROOF_SUIT)) return;

    // Rolling boulder only kills once countdown reaches 0 (Amiga $06BFE)
    if (def.animType === 25 && (!this.boulderTriggered || this.boulderCountdown > 0)) return;

    const sprId = this.data.animTable[def.animType][o.frame & 7] ?? 0;
    const meta = this.data.maskMeta[sprId];
    if (!meta) return;
    const [sw, sh] = meta;

    // Slightly forgiving sprite inset matching Amiga $05414 (+5 x, +6 y, -10 w, -12 h)
    const ox1 = o.x + 5;
    const oy1 = o.y + 6;
    const ox2 = o.x + sw - 5;
    const oy2 = o.y + sh - 6;
    const dz = this.getDizzyHitbox();

    if (!this.boxesOverlap(dz.x1, dz.y1, dz.x2, dz.y2, ox1, oy1, ox2, oy2)) return;

    // Special collisions (Amiga $06B9A-$06D6C)!
    if (def.specialCollision) {
      // Anim 22: Purple Wasp -> reverses controls ($AFB = 120 ticks ~ 10 sec)
      if (def.animType === 22) {
        o.active = false;
        this.drunkTimer = 9.0;
        this.emitSound('wasp');
        this.spawnBurst(o.x + 10, o.y + 10, '#c864ff', 14, 'sparkle');
        this.showNotice('Stung by a Dizzy Wasp! Controls reversed briefly!', '#df9eff');
        return;
      }

      // Anim 23: Red Coin Wasps (#45 in $6B, #46 in $68) -> knock loose hidden coins!
      if (def.animType === 23) {
        o.active = false;
        this.emitSound('reveal');
        this.spawnBurst(o.x + 10, o.y + 10, '#ffe066', 16, 'sparkle');
        if (o.index === 45) {
          // Reveals item #32 in room $6A and launches coin sprite #47
          this.items[32].room = 0x6a;
          this.dynObjects[47].x = o.x;
          this.dynObjects[47].active = true;
          this.showNotice('A Gold Coin flew off toward the Bridge!', '#ffe066');
        } else if (o.index === 46) {
          // Reveals item #44 in room $67 and launches coin sprite #48
          this.items[44].room = 0x67;
          this.dynObjects[48].x = o.x;
          this.dynObjects[48].active = true;
          this.showNotice('A Gold Coin flew off toward the Treehouse!', '#ffe066');
        }
        return;
      }

      // Index 19: THE BIG FISH in room $31 -> Swallows Dizzy into Fish's Belly ($0D)! (Amiga $06C3C-$06D6C)
      if (o.index === 19) {
        this.preVictoryX = this.x;
        this.preVictoryY = this.y;
        this.enterRoom(0x0d, 0x10 * 5, 0x82, false);
        this.openMessage(24);
        return;
      }

      // Anim 8: Fire / Torch
      if (def.animType === 8) {
        this.emitSound('fire');
        this.triggerHazardHit('Scorched by flames! Find the Fire-Proof Suit');
        return;
      }
    }

    // Standard lethal enemy / trap
    const labels: Record<number, string> = {
      0: 'Bitten by a Tropical Fish',
      2: 'Crushed by a Spiked Trap Cage',
      3: 'Chomped by a Giant Anglerfish',
      4: 'Nipped by a Sea Fish',
      5: 'Stung by a Deep-Sea Jellyfish',
      6: 'Bumped by a Snapping Turtle',
      7: 'Pinched by a Giant Crab',
      13: 'Hit by flying Dynamite Debris',
      20: "Struck by Hookjaw's Pirate Ghost! Carry the Bible",
      25: 'Flattened by the Giant Rolling Boulder',
      27: 'Hit by falling Temple Debris',
    };
    this.triggerHazardHit(labels[def.animType] ?? 'Ouch! Watch out for island hazards');
  }

  /**
   * Signposts + Official Pogo Place + Victory Boat Board (Amiga $02F8A-$03098).
   */
  private updateSignpostsAndPogo(input: InputState): void {
    this.pogoReady = false;
    const actionPressed = input.action && !this.prevActionDown;
    const dz = this.getDizzyHitbox();

    for (const sp of this.data.signposts) {
      if (sp.room !== this.room) continue;
      // Signpost sprite $E7 is ~18x18
      if (!this.boxesOverlap(dz.x1, dz.y1, dz.x2, dz.y2, sp.x - 4, sp.y - 4, sp.x + 22, sp.y + 22)) {
        continue;
      }

      // Signpost #9: THE OFFICIAL POGO PLACE ($30)! Carrying Pogo Stick activates Mega Jump!
      if (sp.index === 9 && this.hasItemType(ITEM.POGO_STICK)) {
        this.pogoReady = true;
      }

      if (actionPressed && (this.onGround || this.mode === 'modern')) {
        // Signpost #8 in $59 (msgId 23 = $17): triggers Victory Escape Screen ($0A)!
        if (sp.msgId === 23) {
          this.triggerEscapeVictory();
          return;
        }
        this.openMessage(sp.msgId);
        return;
      }
    }
  }

  private triggerEscapeVictory(): void {
    this.preVictoryX = this.x;
    this.preVictoryY = this.y;
    this.victoryComplete = this.coins >= 30;
    this.phase = 'victory';
    this.enterRoom(0x0a, 0x29 * 5, 0xaa, false);
    this.openMessage(this.victoryComplete ? 26 : 25);
    this.emitSound('victory');
    this.spawnBurst(160, 110, '#ffe066', 32, 'confetti');
    this.spawnBurst(120, 90, '#7ef9ff', 24, 'confetti');
    this.spawnBurst(200, 90, '#ff6b9d', 24, 'confetti');
  }

  /**
   * Modern 2026 QoL: walking or swimming over any VISIBLE Gold Coin collects it immediately!
   * (Hidden coins still require pressing Action to uncover; Classic 1989 mode still requires Action.)
   */
  private autoCollectVisibleCoins(): void {
    if (this.mode !== 'modern' || this.phase !== 'playing' || this.dyingTimer > 0) return;
    const dz = this.getDizzyHitbox();
    for (const it of this.items) {
      if (it.room !== this.room || it.hidden || it.type !== ITEM.COIN) continue;
      if (it.index === this.justRevealedIdx && this.justRevealedTimer > 0) continue;
      const meta = this.data.maskMeta[it.spriteId];
      const sw = meta ? meta[0] : 18;
      const sh = meta ? meta[1] : 16;
      if (this.boxesOverlap(dz.x1 - 3, dz.y1 - 3, dz.x2 + 3, dz.y2 + 3, it.x, it.y, it.x + sw, it.y + sh)) {
        it.room = 0xff;
        this.coins++;
        this.score += 500;
        this.emitSound('coin');
        this.spawnBurst(it.x + 10, it.y + 8, '#ffd700', 18, 'sparkle');
        this.spawnFloatingText(it.x + 10, it.y - 4, '+500', '#fde047');
        this.showNotice(`Gold Coin collected! (${this.coins}/30)`, '#ffd700');
        this.persistSave();
      }
    }
  }

  /**
   * Continuously keeps Modern checkpoint pinned to safe solid ground (never mid-air over hazards!).
   */
  private updateSafeGroundCheckpoint(): void {
    if (this.mode !== 'modern' || this.phase !== 'playing' || !this.onGround) return;
    if (this.isUnderwater() && !this.hasSnorkel()) return;
    if (this.room === 0x59 || (this.room === 0x58 && this.x > 110)) return;
    for (let i = 0; i < this.dynObjects.length; i++) {
      const o = this.dynObjects[i];
      if (!o.active || o.room !== this.room) continue;
      const def = this.data.dynamicObjects[i];
      if (!def.lethal) continue;
      if (Math.hypot(this.x + 12 - o.x, this.y - 10 - o.y) < 38) return;
    }
    this.saveCheckpoint();
  }

  /**
   * Finds a matching carried item slot if Dizzy is standing inside an active puzzle/shop/boat trigger (Modern QoL).
   */
  private findContextUsableSlot(): number {
    const puzzlePairs: [number, number[]][] = [
      [0, [ITEM.EMPTY_CHEST]],
      [3, [ITEM.AXE]],
      [4, [ITEM.DYNAMITE]],
      [5, [ITEM.REMOTE_DETONATOR]],
      [6, [ITEM.HEAVY_WEIGHT]],
      [7, [ITEM.SALTWATER_CROWBAR]],
      [8, [ITEM.BAG_OF_GOLD, ITEM.HOOKJAWS_TREASURE, ITEM.GOLD_EGG, ITEM.VINTAGE_BRANDY]],
      [9, [ITEM.DEHYDRATED_BOAT, ITEM.OUTBOARD_MOTOR, ITEM.PETROL, ITEM.IGNITION_KEY]],
      [11, [ITEM.SPADE]],
      [14, [ITEM.BRASS_KEY]],
      [15, [ITEM.MAGIC_STONE]],
    ];
    for (const [trIdx, itemTypes] of puzzlePairs) {
      if (!this.triggersActive[trIdx] || this.data.triggers[trIdx].room !== this.room) continue;
      if (!this.isDizzyInTrigger(trIdx)) continue;
      for (let s = 0; s < 3; s++) {
        const idx = this.inventory[s];
        if (idx !== null && itemTypes.includes(this.items[idx].type)) return s;
      }
    }
    return -1;
  }

  /**
   * Item Pickup, Hidden Coin Reveal & Smart Drop (Amiga $053CC-$056FA + Modern QoL!).
   */
  private handleItemPickupOrDrop(input: InputState): void {
    const actionPressed = input.action && !this.prevActionDown;
    const dropPressed = input.drop && !this.prevDropDown;
    if (!actionPressed && !dropPressed) return;
    if (!this.onGround && this.mode === 'classic') return;

    const dz = this.getDizzyHitbox();

    // 1. Check nearby items on ground in current room (Action key picks up or reveals hidden coins)
    if (actionPressed) {
      let bestItem: RuntimeItem | null = null;
      let bestDist = Infinity;

      for (const it of this.items) {
        if (it.room !== this.room) continue;
        const meta = this.data.maskMeta[it.spriteId];
        const sw = meta ? meta[0] : 18;
        const sh = meta ? meta[1] : 16;
        if (this.boxesOverlap(dz.x1 - 4, dz.y1 - 4, dz.x2 + 4, dz.y2 + 4, it.x, it.y, it.x + sw, it.y + sh)) {
          const d = Math.hypot(this.x + 12 - (it.x + sw / 2), this.y - 10 - (it.y + sh / 2));
          if (d < bestDist) {
            bestDist = d;
            bestItem = it;
          }
        }
      }

      if (bestItem) {
        // Hidden coin behind scenery? First press reveals it (Amiga $05532)!
        if (bestItem.hidden) {
          bestItem.hidden = false;
          this.justRevealedIdx = bestItem.index;
          this.justRevealedTimer = 0.45;
          this.emitSound('reveal');
          this.spawnBurst(bestItem.x + 10, bestItem.y + 8, '#ffe066', 14, 'sparkle');
          this.spawnFloatingText(bestItem.x + 10, bestItem.y - 4, 'SECRET!', '#fde047');
          this.showNotice('Secret Gold Coin uncovered!', '#ffe066');
          return;
        }

        // Gold Coin? Collect immediately without using an inventory slot! (Amiga $055D0)
        if (bestItem.type === ITEM.COIN) {
          bestItem.room = 0xff;
          this.coins++;
          this.score += 500;
          this.emitSound('coin');
          this.spawnBurst(bestItem.x + 10, bestItem.y + 8, '#ffd700', 18, 'sparkle');
          this.spawnFloatingText(bestItem.x + 10, bestItem.y - 4, '+500', '#fde047');
          this.showNotice(`Gold Coin collected! (${this.coins}/30)`, '#ffd700');
          if (this.mode === 'modern') this.persistSave();
          return;
        }

        // Regular Inventory Item!
        this.pickupInventoryItem(bestItem);
        return;
      }

      // Modern QoL: if standing inside a puzzle/shop/boat zone carrying the matching item, Action uses it directly!
      if (this.mode === 'modern') {
        const ctxSlot = this.findContextUsableSlot();
        if (ctxSlot !== -1) {
          this.dropItemFromInventory(ctxSlot);
          return;
        }
      }

      // If pressing Action in Classic mode (single fire button) with nothing nearby -> drop oldest item!
      if (this.mode === 'classic') {
        this.dropItemFromInventory(0);
      }
      return;
    }

    // 2. Explicit Drop/Use button (Modern Mode: prefers context-matching item if standing in puzzle zone!)
    if (dropPressed) {
      let slot = this.mode === 'modern' ? this.findContextUsableSlot() : -1;
      if (slot === -1) slot = this.selectedSlot;
      if (this.inventory[slot] === null) {
        const firstFilled = this.inventory.findIndex((s) => s !== null);
        if (firstFilled === -1) {
          this.showNotice('Your pockets are empty!', '#cbd5e1');
          return;
        }
        slot = firstFilled;
        this.selectedSlot = slot;
      }
      this.dropItemFromInventory(slot);
    }
  }

  private pickupInventoryItem(item: RuntimeItem): void {
    // Check if there's an empty slot
    const emptySlot = this.inventory.findIndex((s) => s === null);
    if (emptySlot !== -1) {
      item.room = 0xff;
      if (this.mode === 'classic') {
        // Classic FIFO pushes at slot 2, shifting down
        this.inventory[0] = this.inventory[1];
        this.inventory[1] = this.inventory[2];
        this.inventory[2] = item.index;
      } else {
        this.inventory[emptySlot] = item.index;
        this.selectedSlot = emptySlot;
      }
      this.emitSound('pickup');
      this.spawnBurst(item.x + 10, item.y + 8, '#a5f3fc', 12, 'sparkle');
      this.showNotice(`Picked up: ${item.name}`, '#a5f3fc');
      if (this.mode === 'modern') this.persistSave();
      return;
    }

    // Inventory full (3/3): swap out slot 0 (Classic) or selectedSlot (Modern)
    let dropSlot = this.mode === 'classic' ? 0 : this.selectedSlot;

    // Modern QoL Snorkel Guard: prevent accidentally dropping your only Snorkel while underwater!
    if (this.mode === 'modern' && this.isUnderwater()) {
      const candidate = this.inventory[dropSlot];
      if (
        candidate !== null &&
        (this.items[candidate].type === ITEM.SNORKEL_1 || this.items[candidate].type === ITEM.SNORKEL_2)
      ) {
        const alt = this.inventory.findIndex(
          (idx, s) =>
            s !== dropSlot &&
            idx !== null &&
            this.items[idx].type !== ITEM.SNORKEL_1 &&
            this.items[idx].type !== ITEM.SNORKEL_2
        );
        if (alt !== -1) {
          dropSlot = alt;
          this.selectedSlot = alt;
        } else {
          this.showNotice("Can't swap your Snorkel underwater!", '#ff9b9b');
          return;
        }
      }
    }

    const oldIdx = this.inventory[dropSlot];
    if (oldIdx !== null) {
      this.placeItemAtDizzy(this.items[oldIdx]);
    }
    item.room = 0xff;
    if (this.mode === 'classic') {
      this.inventory[0] = this.inventory[1];
      this.inventory[1] = this.inventory[2];
      this.inventory[2] = item.index;
    } else {
      this.inventory[dropSlot] = item.index;
    }
    this.emitSound('pickup');
    this.spawnBurst(item.x + 10, item.y + 8, '#a5f3fc', 12, 'sparkle');
    this.showNotice(`Picked up: ${item.name}`, '#a5f3fc');
    if (this.mode === 'modern') this.persistSave();
  }

  public dropItemFromInventory(slot: number): void {
    const idx = this.inventory[slot];
    if (idx === null) return;
    const item = this.items[idx];

    // Modern QoL Snorkel Guard underwater
    if (
      this.mode === 'modern' &&
      this.isUnderwater() &&
      (item.type === ITEM.SNORKEL_1 || item.type === ITEM.SNORKEL_2)
    ) {
      this.showNotice("Hold onto your Snorkel while underwater!", '#ff9b9b');
      return;
    }

    this.placeItemAtDizzy(item);
    if (this.mode === 'classic') {
      this.inventory[0] = this.inventory[1];
      this.inventory[1] = this.inventory[2];
      this.inventory[2] = null;
    } else {
      this.inventory[slot] = null;
      const nextFilled = this.inventory.findIndex((s) => s !== null);
      if (nextFilled !== -1) this.selectedSlot = nextFilled;
    }
    this.emitSound('drop');
    this.showNotice(`Dropped: ${item.name}`, '#fde68a');
    if (this.mode === 'modern') this.persistSave();
  }

  private placeItemAtDizzy(item: RuntimeItem): void {
    item.room = this.room;
    item.hidden = false;
    const meta = this.data.maskMeta[item.spriteId];
    const sw = meta ? meta[0] : 18;
    const sh = meta ? meta[1] : 16;
    item.x = Math.max(8, Math.min(294, Math.round(this.x + 3)));
    let dropY = Math.max(PLAY_TOP + 2, Math.min(PLAY_BOTTOM - sh, Math.round(this.y - sh + 1)));

    // If dropped mid-jump (and not directly inside an active puzzle zone), settle gently onto floor below!
    if (!this.onGround && !this.isUnderwater() && this.findContextUsableSlot() === -1) {
      const floorY = this.collision.findFloorBelow(item.x, sw, this.y, 48, this.dynObjects, this.data, this.room);
      if (floorY !== null) {
        dropY = Math.max(PLAY_TOP + 2, Math.min(PLAY_BOTTOM - sh, floorY - sh + 1));
      }
    }
    item.y = dropY;
  }

  private giveItemToDizzy(itemIndex: number): void {
    const item = this.items[itemIndex];
    const emptySlot = this.inventory.findIndex((s) => s === null);
    if (emptySlot !== -1) {
      item.room = 0xff;
      this.inventory[emptySlot] = itemIndex;
      this.selectedSlot = emptySlot;
    } else {
      // Drop oldest/selected item cleanly at feet and take reward
      const slot = this.mode === 'classic' ? 0 : this.selectedSlot;
      const oldIdx = this.inventory[slot];
      if (oldIdx !== null) this.placeItemAtDizzy(this.items[oldIdx]);
      item.room = 0xff;
      this.inventory[slot] = itemIndex;
    }
  }

  /**
   * Checks if a dropped item of `itemType` sits inside trigger box `tr` (Amiga $00FB8).
   */
  private isItemInTrigger(itemType: number, trIndex: number): RuntimeItem | null {
    const tr = this.data.triggers[trIndex];
    const pad = this.mode === 'modern' ? 10 : 6;
    for (const it of this.items) {
      if (it.type !== itemType || it.room !== this.room) continue;
      const meta = this.data.maskMeta[it.spriteId];
      const sw = meta ? meta[0] : 18;
      const sh = meta ? meta[1] : 16;
      if (this.boxesOverlap(it.x, it.y, it.x + sw, it.y + sh, tr.x1 - pad, tr.y1 - pad, tr.x2 + pad, tr.y2 + pad)) {
        return it;
      }
    }
    return null;
  }

  private isDizzyInTrigger(trIndex: number): boolean {
    const tr = this.data.triggers[trIndex];
    const pad = this.mode === 'modern' ? 6 : 0;
    const dz = this.getDizzyHitbox();
    return this.boxesOverlap(dz.x1, dz.y1, dz.x2, dz.y2, tr.x1 - pad, tr.y1 - pad, tr.x2 + pad, tr.y2 + pad);
  }

  /**
   * ALL 18 PUZZLE TRIGGERS — verified line-by-line against Amiga $00E0C / $01216–$01852!
   */
  private checkPuzzleTriggers(): void {
    for (let i = 0; i < this.data.triggers.length; i++) {
      if (!this.triggersActive[i]) continue;
      const tr = this.data.triggers[i];
      if (tr.room !== this.room) continue;

      switch (i) {
        case 0: {
          // $01216 (Room $4C): Drop EMPTY CHEST -> creates permanent stepping chest (dynObj #1)
          const it = this.isItemInTrigger(ITEM.EMPTY_CHEST, i);
          if (it) {
            it.room = 0xff;
            this.triggersActive[i] = false;
            this.dynObjects[1].active = true;
            // Smoothly pop Dizzy right onto top of the stepping chest if standing in its footprint (prevents ever embedding!)
            if (this.x + 19 >= 80 && this.x + 6 <= 100 && this.y > 94) {
              this.y = 94;
              this.prevY = 94;
              this.x = Math.max(this.x, 78);
              this.prevX = this.x;
              this.vy = 0;
              this.onGround = true;
            }
            this.emitSound('puzzle');
            this.spawnBurst(88, 102, '#ffe066', 18, 'sparkle');
            this.showNotice('Placed Chest as a stepping block!', '#ffe066');
          }
          break;
        }
        case 1: {
          // $01234 (Room $66): Walk under Spiked Cage #2 -> drops cage!
          if (this.isDizzyInTrigger(i)) {
            this.triggersActive[i] = false;
            this.dynObjects[2].speed = 2;
            this.emitSound('wasp');
            this.showNotice('Watch out! Falling trap cage!', '#ff9b9b');
          }
          break;
        }
        case 2: {
          // $01272 (Room $64): Walk under Spiked Cage #10 -> drops cage!
          if (this.isDizzyInTrigger(i)) {
            this.triggersActive[i] = false;
            this.dynObjects[10].speed = 2;
            this.emitSound('wasp');
            this.showNotice('Watch out! Falling trap cage!', '#ff9b9b');
          }
          break;
        }
        case 3: {
          // $012B0 (Room $6A): Drop AXE on bridge -> chops down plank #15 into lagoon!
          const it = this.isItemInTrigger(ITEM.AXE, i);
          if (it) {
            it.room = 0xff;
            this.triggersActive[i] = false;
            this.dynObjects[15].speed = 2;
            this.emitSound('puzzle');
            this.spawnBurst(155, 138, '#d99a54', 18, 'dust');
            this.showNotice('Bridge chopped open! Dive into the lagoon!', '#ffe066');
          }
          break;
        }
        case 4: {
          // $012D2 (Room $62): Drop DYNAMITE -> arms dynamite (#55) & unlocks detonator trigger #5!
          const it = this.isItemInTrigger(ITEM.DYNAMITE, i);
          if (it) {
            it.room = 0xff;
            this.triggersActive[i] = false;
            this.dynObjects[55].active = true;
            this.triggersActive[5] = true;
            this.emitSound('puzzle');
            this.showNotice('Dynamite planted! Step right & use the Remote Detonator!', '#ffbb55');
          }
          break;
        }
        case 5: {
          // $012F8 (Room $62): Drop REMOTE DETONATOR -> KA-BOOM! Blasts boulder wall #54!
          const it = this.isItemInTrigger(ITEM.REMOTE_DETONATOR, i);
          if (it) {
            it.room = 0xff;
            this.triggersActive[i] = false;
            this.dynObjects[54].active = false; // boulder wall destroyed!
            this.dynObjects[55].active = false; // dynamite consumed!
            for (const deb of [20, 21, 22, 23, 24]) this.dynObjects[deb].active = true;
            this.screenShake = 14;
            this.screenFlashType = 'explosion';
            this.screenFlashTimer = 0.45;
            this.emitSound('explosion');
            this.spawnBurst(115, 148, '#ffae2b', 34, 'ember');
            this.spawnBurst(115, 148, '#d6dce6', 24, 'dust');
            this.showNotice('KA-BOOM!! The mine wall is blown wide open!', '#ffe066');
          }
          break;
        }
        case 6: {
          // $01356 (Room $85): Hang HEAVY WEIGHT on hook -> lowers pulley bridge #16!
          const it = this.isItemInTrigger(ITEM.HEAVY_WEIGHT, i);
          if (it) {
            it.room = 0xff;
            this.triggersActive[i] = false;
            this.dynObjects[18].active = true;
            this.dynObjects[18].speed = 1;
            this.dynObjects[16].speed = 1;
            this.dynObjects[17].speed = 1;
            this.emitSound('puzzle');
            this.spawnBurst(244, 142, '#ffe066', 16, 'sparkle');
            this.showNotice('10-Ton Weight attached! The pulley bridge is lowering!', '#ffe066');
          }
          break;
        }
        case 7: {
          // $01396 (Room $31): Use SALTWATER CROWBAR on reef rock #25 -> releases giant bubble lift #27!
          const it = this.isItemInTrigger(ITEM.SALTWATER_CROWBAR, i);
          if (it) {
            it.room = 0xff;
            this.triggersActive[i] = false;
            this.dynObjects[25].active = false; // remove plug rock
            this.dynObjects[26].active = true; // shifted rock
            this.dynObjects[27].active = true; // rising giant air bubble elevator!
            this.emitSound('puzzle');
            this.spawnBurst(230, 168, '#b8f0ff', 22, 'splash');
            this.showNotice('Rock pried open! Giant bubbles & Air Pocket revealed!', '#7ef9ff');
          }
          break;
        }
        case 8: {
          // $013BE (Room $56): THE ISLAND SHOPKEEPER!
          // Accept any of the 4 treasures (BAG_OF_GOLD, HOOKJAWS_TREASURE, GOLD_EGG, VINTAGE_BRANDY)
          const treasures = [ITEM.BAG_OF_GOLD, ITEM.HOOKJAWS_TREASURE, ITEM.GOLD_EGG, ITEM.VINTAGE_BRANDY];
          for (const tType of treasures) {
            const it = this.isItemInTrigger(tType, i);
            if (it && this.shopTradeCount < 4) {
              it.room = 0xff;
              const rewardItemIndex = 6 + this.shopTradeCount; // #6 Boat, #7 Motor, #8 Petrol, #9 Ignition Key!
              const tradeMsgId = 8 + this.shopTradeCount; // messages 8, 9, 10, 11
              this.shopTradeCount++;
              this.shopGreetedInRoom = true;
              this.giveItemToDizzy(rewardItemIndex);
              this.emitSound('puzzle');
              this.spawnBurst(140, 145, '#ffd700', 24, 'sparkle');
              this.openMessage(tradeMsgId);
              return;
            }
          }
          // Greet when walking up to shopkeeper (skip greeting if player is holding a treasure ready to trade!)
          const holdingTreasure = treasures.some((t) => this.hasItemType(t));
          if (
            this.isDizzyInTrigger(i) &&
            !this.shopGreetedInRoom &&
            !holdingTreasure &&
            Math.abs(this.vx) < 10 &&
            this.onGround
          ) {
            const hasBoatItem =
              this.hasItemType(ITEM.DEHYDRATED_BOAT) ||
              this.hasItemType(ITEM.OUTBOARD_MOTOR) ||
              this.hasItemType(ITEM.PETROL) ||
              this.hasItemType(ITEM.IGNITION_KEY);
            if (!hasBoatItem) {
              this.shopGreetedInRoom = true;
              this.openMessage(Math.min(6, 2 + this.shopTradeCount));
            }
          }
          break;
        }
        case 9: {
          // $014F2 (Room $58): THE ESCAPE PIER — assemble Boat, Motor, Petrol, Ignition Key!
          const parts = [ITEM.DEHYDRATED_BOAT, ITEM.OUTBOARD_MOTOR, ITEM.PETROL, ITEM.IGNITION_KEY];
          for (const pType of parts) {
            const it = this.isItemInTrigger(pType, i);
            if (it) {
              it.room = 0xff;
              this.applyBoatAssemblyStep();
              break;
            }
          }
          break;
        }
        case 10: {
          // $015CE (Room $59): THE BOAT TAXMAN — checks 30 Gold Coins!
          if (this.isDizzyInTrigger(i)) {
            if (this.coins >= 30) {
              this.triggersActive[i] = false;
              this.openMessage(13);
            } else if (!this.taxmanWarned) {
              this.taxmanWarned = true;
              this.openMessage(12);
            }
          }
          break;
        }
        case 11: {
          // $01600 (Room $53): Use GRAVEDIGGER SPADE to clear Smugglers' Cave entrance (#56)
          const it = this.isItemInTrigger(ITEM.SPADE, i);
          if (it) {
            it.room = 0xff;
            this.triggersActive[i] = false;
            this.dynObjects[56].active = false;
            this.emitSound('puzzle');
            this.spawnBurst(130, 155, '#c2b280', 22, 'dust');
            this.showNotice("Tunnel dug into Smugglers' Cave!", '#ffe066');
          }
          break;
        }
        case 12: {
          // $0161C (Room $86): Walk under Spiked Cage #39 -> drops cage!
          if (this.isDizzyInTrigger(i)) {
            this.triggersActive[i] = false;
            this.dynObjects[39].speed = 2;
            this.emitSound('wasp');
            this.showNotice('Watch out! Falling trap cage!', '#ff9b9b');
          }
          break;
        }
        case 13: {
          // $0165A (Room $69): HOOKJAW'S GRAVE!
          // Using Spade reveals lore message #19
          const spade = this.isItemInTrigger(ITEM.SPADE, i);
          if (spade && !this.spadeGraveWarned) {
            this.spadeGraveWarned = true;
            this.openMessage(19);
          }
          // Passing with Hookjaw's Treasure WITHOUT the Bible summons Hookjaw's lethal Ghost (#41)!
          if (
            this.isDizzyInTrigger(i) &&
            this.hasItemType(ITEM.HOOKJAWS_TREASURE) &&
            !this.hasItemType(ITEM.BIBLE)
          ) {
            this.triggersActive[i] = false;
            this.dynObjects[41].speed = 10;
            this.screenFlashType = 'lightning';
            this.screenFlashTimer = 0.65;
            this.screenShake = 10;
            this.emitSound('ghost');
            this.showNotice("Hookjaw's Ghost strikes!! You needed the Bible!", '#7ef9ff');
          }
          break;
        }
        case 14: {
          // $016EA (Room $35): Use LARGE BRASS KEY -> unlocks trapdoor #43 to Blackbeard's Kitchen!
          const it = this.isItemInTrigger(ITEM.BRASS_KEY, i);
          if (it) {
            it.room = 0xff;
            this.triggersActive[i] = false;
            this.dynObjects[43].speed = 1;
            this.emitSound('puzzle');
            this.spawnBurst(164, 174, '#ffd700', 18, 'sparkle');
            this.showNotice("Trapdoor unlocked! Blackbeard's Kitchen lies below!", '#ffe066');
          }
          break;
        }
        case 15: {
          // $0170C (Room $55): Drop MAGIC STONE at Totem Altar -> Teleport to Sky Clouds ($75)!
          const it = this.isItemInTrigger(ITEM.MAGIC_STONE, i);
          if (it) {
            // Reset Magic Stone back to its original home ($63) so player can reuse it! (Amiga $0171E)
            const orig = this.data.items[it.index];
            it.room = orig.room;
            it.x = orig.x;
            it.y = orig.y;
            this.teleportTimer = 1.05;
            this.frozen = true;
            this.screenFlashType = 'teleport';
            this.screenFlashTimer = 1.05;
            this.emitSound('teleport');
            this.spawnBurst(this.x + 12, this.y - 10, '#f59e0b', 28, 'sparkle');
            this.showNotice('The Magic Stone glows with ancient power...', '#fde047');
          }
          break;
        }
        case 16: {
          // $017DA (Room $0D): Exit Big Fish's Belly -> spits Dizzy back to $31!
          if (this.isDizzyInTrigger(i)) {
            this.enterRoom(0x31, 0x1d * 5, 0xaa, false);
            this.spawnBurst(this.x + 12, this.y - 10, '#b8f0ff', 18, 'splash');
            this.showNotice("Escaped the Big Fish's Belly!", '#7ef9ff');
          }
          break;
        }
        case 17: {
          // $01804 (Room $37): INDIANA JONES GOLDEN EGG BOULDER TRAP!
          // Triggers as soon as the Solid Gold Egg (item 23) is picked up off the pedestal!
          if (!this.boulderTriggered && !this.isItemInTrigger(ITEM.GOLD_EGG, i)) {
            this.boulderTriggered = true;
            this.boulderCountdown = 40;
            this.boulderX = 290;
            this.boulderY = 64;
            this.dynObjects[49].speed = 1;
            this.dynObjects[50].speed = 1; // Pedestal sinks!
            this.dynObjects[51].active = true; // Falling rock in room $36 activates!
            this.screenShake = 8;
            this.emitSound('explosion');
            this.showNotice('RUMBLE!! RUN FOR YOUR LIFE!!', '#ff7b54');
          }
          break;
        }
      }
    }
  }

  private applyBoatAssemblyStep(): void {
    const step = this.boatPartsPlaced;
    this.boatPartsPlaced++;
    this.emitSound('puzzle');
    this.spawnBurst(230, 148, '#7ef9ff', 22, 'splash');

    if (step === 0) {
      this.dynObjects[33].active = true;
      this.showNotice('Boat part 1/4 placed on the water!', '#7ef9ff');
    } else if (step === 1) {
      this.dynObjects[61].active = true;
      this.showNotice('Boat part 2/4 fitted!', '#7ef9ff');
    } else if (step === 2) {
      this.dynObjects[33].active = false;
      this.dynObjects[35].active = true;
      this.dynObjects[61].y += 3;
      this.showNotice('Boat part 3/4 ready! One more part to go!', '#ffe066');
    } else if (step === 3) {
      // ALL 4 PARTS COMPLETE — LAUNCH THE BOAT! (Amiga $01596-$015C6)
      this.dynObjects[35].speed = 1;
      this.dynObjects[61].speed = 1;
      this.dynObjects[62].active = true;
      this.dynObjects[36].active = true;
      this.showNotice('THE BOAT IS READY! Hop aboard to sail east!', '#4ade80');
    }
  }

  private computeNearbyPrompt(): void {
    this.nearbyPrompt = null;
    if (this.phase !== 'playing') return;
    const dz = this.getDizzyHitbox();

    // Check Pogo Place
    if (this.pogoReady) {
      this.nearbyPrompt = { kind: 'pogo', label: 'POGO BOOST READY! Press JUMP!', x: this.x + 12, y: this.y - 26 };
      return;
    }

    // Check nearby ground items or hidden coins
    for (const it of this.items) {
      if (it.room !== this.room) continue;
      const meta = this.data.maskMeta[it.spriteId];
      const sw = meta ? meta[0] : 18;
      const sh = meta ? meta[1] : 16;
      if (this.boxesOverlap(dz.x1 - 5, dz.y1 - 5, dz.x2 + 5, dz.y2 + 5, it.x, it.y, it.x + sw, it.y + sh)) {
        this.nearbyPrompt = {
          kind: it.hidden ? 'hidden' : 'item',
          label: it.hidden ? 'Search Secret Spot' : it.type === ITEM.COIN ? 'Collect Gold Coin' : `Take ${it.name}`,
          x: it.x + sw / 2,
          y: it.y - 6,
        };
        return;
      }
    }

    // Check nearby signposts
    for (const sp of this.data.signposts) {
      if (sp.room !== this.room) continue;
      if (this.boxesOverlap(dz.x1, dz.y1, dz.x2, dz.y2, sp.x - 4, sp.y - 4, sp.x + 22, sp.y + 22)) {
        this.nearbyPrompt = {
          kind: sp.msgId === 23 ? 'exit' : 'signpost',
          label: sp.msgId === 23 ? '⛵ Escape Treasure Island! (Press E / ACT)' : 'Read Scroll (E / ACT)',
          x: sp.x + 9,
          y: sp.y - 6,
        };
        return;
      }
    }

    // Modern subtle puzzle hint when holding the right item right inside a puzzle zone!
    if (this.mode === 'modern') {
      const hintMap: [number, number, string][] = [
        [0, ITEM.EMPTY_CHEST, 'Press E or Q — Place Empty Chest here'],
        [3, ITEM.AXE, 'Press E or Q — Chop bridge with Axe'],
        [4, ITEM.DYNAMITE, 'Press E or Q — Plant Dynamite here'],
        [5, ITEM.REMOTE_DETONATOR, 'Press E or Q — Detonate Dynamite!'],
        [6, ITEM.HEAVY_WEIGHT, 'Press E or Q — Hang 10T Weight on hook'],
        [7, ITEM.SALTWATER_CROWBAR, 'Press E or Q — Pry reef rock with Crowbar'],
        [11, ITEM.SPADE, 'Press E or Q — Dig Smugglers’ tunnel'],
        [14, ITEM.BRASS_KEY, 'Press E or Q — Unlock Trapdoor'],
        [15, ITEM.MAGIC_STONE, 'Press E or Q — Activate Magic Stone'],
      ];
      for (const [trIdx, itemType, hint] of hintMap) {
        if (this.triggersActive[trIdx] && this.data.triggers[trIdx].room === this.room && this.hasItemType(itemType)) {
          if (this.isDizzyInTrigger(trIdx)) {
            this.nearbyPrompt = { kind: 'puzzle', label: hint, x: this.x + 12, y: this.y - 26 };
            return;
          }
        }
      }
      // Shopkeeper or Pier drop hint
      if (
        this.room === 0x56 &&
        this.isDizzyInTrigger(8) &&
        (this.hasItemType(ITEM.BAG_OF_GOLD) ||
          this.hasItemType(ITEM.HOOKJAWS_TREASURE) ||
          this.hasItemType(ITEM.GOLD_EGG) ||
          this.hasItemType(ITEM.VINTAGE_BRANDY))
      ) {
        this.nearbyPrompt = { kind: 'shop', label: 'Press E or Q — Trade Treasure with Shopkeeper', x: 140, y: 126 };
      } else if (
        this.room === 0x58 &&
        this.isDizzyInTrigger(9) &&
        (this.hasItemType(ITEM.DEHYDRATED_BOAT) ||
          this.hasItemType(ITEM.OUTBOARD_MOTOR) ||
          this.hasItemType(ITEM.PETROL) ||
          this.hasItemType(ITEM.IGNITION_KEY))
      ) {
        this.nearbyPrompt = { kind: 'boat', label: 'Press E or Q — Place Boat Part at Pier', x: this.x + 12, y: this.y - 26 };
      }
    }
  }

  /**
   * Spoiler-free dynamic Adventure Hint based on current game progress!
   */
  public getSmartHint(): string {
    if (this.triggersActive[0]) {
      return 'Pick up the Empty Chest on Castaway Beach and drop it by the rocky cliff to the west so you can climb up!';
    }
    if (!this.hasSnorkel() && this.items[20].room === 0xa4) {
      return "Explore Snoggles' Treehouse Complex to the west! Hang the 10-Ton Heavy Weight on the pulley hook to reach the Rubber Snorkel & Spade in the upper canopy.";
    }
    if (this.triggersActive[15] && !this.hasItemType(ITEM.FLIPPERS) && this.items[18].room === 0x76) {
      return 'Find the Magic Stone near the Mine Entrance and drop it at the Totem Altar in the village to teleport to the Sky Clouds for the Pair of Flippers!';
    }
    if (this.triggersActive[11]) {
      return "Bring the Gravedigger Spade from the treehouse canopy to Gravedigger Knoll (east of the sea) to dig into Smugglers' Cave.";
    }
    if (this.triggersActive[3]) {
      return 'Drop the Axe in the middle of the Lagoon Rope Bridge to chop through to the blue lagoon below — remember to carry the Bible past Hookjaw’s Grave!';
    }
    if (this.triggersActive[4] || this.triggersActive[5]) {
      return 'Plant Dynamite in the Mine Blasting Area (far west), step right, and use the Remote Detonator to uncover the Bag of Gold Coins!';
    }
    if (this.triggersActive[14]) {
      return "Take the Large Brass Key from the Escape Pier down into Smugglers' Cave to unlock Blackbeard's Secret Kitchen and claim the Vintage Brandy.";
    }
    if (this.items[21].room === 0x70) {
      return 'Carry the Pogo Stick (from the sky clouds above the treehouse) + Flippers + Snorkel to The Official Pogo Place on the sunken ship deck and jump straight up to The Island in the Sky for the Fire-Proof Suit!';
    }
    if (this.shopTradeCount < 4) {
      return `Trade all 4 Island Treasures (Bag of Gold, Hookjaw's Treasure, Vintage Brandy, Solid Gold Egg) with the Shopkeeper (${this.shopTradeCount}/4 traded so far) to get all boat parts!`;
    }
    if (this.boatPartsPlaced < 4) {
      return `Bring your boat parts to the Escape Pier on the far east (${this.boatPartsPlaced}/4 assembled) to launch the DIZZY motorboat!`;
    }
    if (this.coins < 30) {
      return `The boat is ready! You have ${this.coins}/30 Gold Coins — search bushes & dark corners for hidden coins, bump the 2 red treehouse wasps, visit the Big Fish's Belly, and dive down the Abyssal Trench under the Air Pocket!`;
    }
    return 'All 30 Gold Coins collected! Sail east from the Pier to pay the Boat Taxman and escape Treasure Island!';
  }

  public exportSave(): SaveStateV1 {
    return {
      version: 1,
      mode: this.mode,
      room: this.room,
      x: this.x,
      y: this.y,
      safeRoom: this.safeRoom,
      safeX: this.safeX,
      safeY: this.safeY,
      score: this.score,
      coins: this.coins,
      hearts: this.hearts,
      maxHearts: this.maxHearts,
      inventory: [...this.inventory],
      selectedSlot: this.selectedSlot,
      visitedRooms: Array.from(this.visitedRooms),
      triggersActive: [...this.triggersActive],
      shopTradeCount: this.shopTradeCount,
      boatPartsPlaced: this.boatPartsPlaced,
      boulderTriggered: this.boulderTriggered,
      boulderCountdown: this.boulderCountdown,
      boulderX: this.boulderX,
      boulderY: this.boulderY,
      taxmanWarned: this.taxmanWarned,
      spadeGraveWarned: this.spadeGraveWarned,
      items: this.items.map((it) => ({
        index: it.index,
        room: it.room,
        hidden: it.hidden,
        x: it.x,
        y: it.y,
      })),
      dynObjects: this.dynObjects.map((o) => ({
        index: o.index,
        active: o.active,
        x: o.x,
        y: o.y,
        speed: o.speed,
      })),
      playTimeSec: this.playTimeSec,
    };
  }

  public importSave(s: SaveStateV1): boolean {
    if (!s || s.version !== 1) return false;
    this.resetWorldState();
    this.mode = s.mode;
    this.score = s.score;
    this.coins = s.coins;
    this.hearts = Math.max(1, s.hearts);
    this.maxHearts = s.maxHearts;
    this.inventory = [...s.inventory];
    this.selectedSlot = s.selectedSlot;
    this.visitedRooms = new Set(s.visitedRooms);
    this.triggersActive = [...s.triggersActive];
    this.shopTradeCount = s.shopTradeCount;
    this.boatPartsPlaced = s.boatPartsPlaced;
    this.boulderTriggered = s.boulderTriggered;
    this.boulderCountdown = s.boulderCountdown;
    this.boulderX = s.boulderX;
    this.boulderY = s.boulderY;
    this.taxmanWarned = s.taxmanWarned;
    this.spadeGraveWarned = s.spadeGraveWarned;
    this.playTimeSec = s.playTimeSec || 0;

    for (const saved of s.items) {
      const it = this.items[saved.index];
      if (it) {
        it.room = saved.room;
        it.hidden = saved.hidden;
        it.x = saved.x;
        it.y = saved.y;
      }
    }
    for (const saved of s.dynObjects) {
      const o = this.dynObjects[saved.index];
      if (o) {
        o.active = saved.active;
        o.x = saved.x;
        o.y = saved.y;
        o.prevX = saved.x;
        o.prevY = saved.y;
        o.speed = saved.speed;
      }
    }
    this.phase = 'playing';
    this.enterRoom(s.room, s.x, s.y, false);
    this.safeRoom = s.safeRoom;
    this.safeX = s.safeX;
    this.safeY = s.safeY;
    return true;
  }

  public persistSave(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(SAVE_KEY, JSON.stringify(this.exportSave()));
      }
    } catch {
      // ignore storage quota errors
    }
  }

  public static hasSavedGame(): boolean {
    try {
      return typeof localStorage !== 'undefined' && Boolean(localStorage.getItem(SAVE_KEY));
    } catch {
      return false;
    }
  }

  public loadSavedGame(): boolean {
    try {
      if (typeof localStorage === 'undefined') return false;
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      return this.importSave(JSON.parse(raw) as SaveStateV1);
    } catch {
      return false;
    }
  }
}
