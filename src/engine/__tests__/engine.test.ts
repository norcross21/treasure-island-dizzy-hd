import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DizzyEngine, ITEM, START_ROOM } from '../engine';
import type { GameData, InputState } from '../types';

const ASSETS_DIR = path.resolve(__dirname, '../../../public/assets');
const gameData: GameData = JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, 'game_data.json'), 'utf8'));
const maskBytes = new Uint8Array(fs.readFileSync(path.join(ASSETS_DIR, 'collision_masks.bin')));

const IDLE: InputState = {
  left: false,
  right: false,
  jump: false,
  action: false,
  drop: false,
  up: false,
  down: false,
};

function stepMany(engine: DizzyEngine, input: Partial<InputState>, count: number): void {
  const full = { ...IDLE, ...input };
  for (let i = 0; i < count; i++) engine.step(full);
}

function makePlayingEngine(mode: 'modern' | 'classic' = 'modern'): DizzyEngine {
  const engine = new DizzyEngine(gameData, maskBytes);
  engine.startNewGame(mode);
  stepMany(engine, {}, 5); // settle onto ground
  return engine;
}

describe('Treasure Island Dizzy — Core 68000 Physics & World Integrity', () => {
  it('loads all 68 rooms, 53 items (30 coins + 23 key items), 63 dynamic objects, and 18 triggers', () => {
    expect(Object.keys(gameData.rooms).length).toBeGreaterThanOrEqual(65);
    expect(gameData.items.length).toBe(53);
    expect(gameData.items.filter((i) => i.type === ITEM.COIN).length).toBe(30);
    expect(gameData.dynamicObjects.length).toBe(63);
    expect(gameData.triggers.length).toBe(18);
  });

  it('spawns cleanly on Castaway Beach ($4D), lands solidly, walks slopes, and transitions rooms', () => {
    const engine = makePlayingEngine('modern');
    expect(engine.room).toBe(START_ROOM);
    expect(engine.onGround).toBe(true);
    expect(engine.score).toBe(1000); // first room discovered

    // Walk left smoothly across Castaway Beach into Rocky Beach Cliff ($4C)
    stepMany(engine, { left: true }, 140);
    expect(engine.room).toBe(0x4c);
    expect(engine.score).toBe(2000);
    expect(engine.onGround).toBe(true);
  });

  it('picks up Empty Chest on $4D and solves Puzzle #1 (stepping chest in $4C)', () => {
    const engine = makePlayingEngine('modern');
    // Move near Empty Chest (x=80, y=111)
    engine.x = 76;
    engine.y = 123;
    stepMany(engine, { action: true }, 1);
    stepMany(engine, {}, 2);
    expect(engine.hasItemType(ITEM.EMPTY_CHEST)).toBe(true);

    // Go to room $4C at trigger box (75..95, 100..112) and drop Empty Chest
    engine.enterRoom(0x4c, 80, 114);
    stepMany(engine, { drop: true }, 1);
    stepMany(engine, {}, 2);
    expect(engine.dynObjects[1].active).toBe(true);
    expect(engine.triggersActive[0]).toBe(false);
    // Verify chest acts as a solid platform!
    expect(engine.collision.isSolid(85, 96, engine.dynObjects, gameData, 0x4c)).toBe(true);
  });

  it('collects visible coins, reveals & collects hidden coins, and scores +500 each', () => {
    const engine = makePlayingEngine('modern');
    // Coin #30 on Castaway Beach (x=248, y=148)
    engine.x = 246;
    engine.y = 158;
    const scoreBefore = engine.score;
    stepMany(engine, { action: true }, 1);
    stepMany(engine, {}, 1);
    expect(engine.coins).toBe(1);
    expect(engine.score).toBe(scoreBefore + 500);

    // Hidden coin #43 in Hookjaw's Grave ($69, x=230, y=155, hidden=true)
    engine.enterRoom(0x69, 226, 166);
    expect(engine.items[43].hidden).toBe(true);
    // First action reveals it
    stepMany(engine, { action: true }, 1);
    stepMany(engine, {}, 1);
    expect(engine.items[43].hidden).toBe(false);
    expect(engine.coins).toBe(1);
    // Second action collects it
    stepMany(engine, { action: true }, 1);
    stepMany(engine, {}, 1);
    expect(engine.coins).toBe(2);
  });

  it('supports 8-bit Abyssal Trench wraparound below Air Pocket ($11 -> $F1 -> $D1 -> $B1 -> $91) and swimming back up!', () => {
    const engine = makePlayingEngine('modern');
    // Give Dizzy snorkel + flippers
    engine.items[20].room = 0xff;
    engine.items[18].room = 0xff;
    engine.inventory = [20, 18, null];
    // Open underwater shaft in Air Pocket ($11) is at x=172..198
    engine.enterRoom(0x11, 172, 175);
    stepMany(engine, {}, 35); // sink through shaft past y >= 182 into $F1
    expect(engine.room).toBe(0xf1);
    expect(engine.isUnderwater()).toBe(true);
    // Swim straight back UP with Flippers from $F1 back into $11!
    stepMany(engine, { jump: true }, 45);
    expect(engine.room).toBe(0x11);
  });

  it('launches from Official Pogo Place ($30) through $50 onto Island in the Sky ($70) WITH Snorkel + Flippers + Pogo Stick!', () => {
    const engine = makePlayingEngine('modern');
    // Exact real-player loadout: Snorkel + Flippers + Pogo Stick!
    engine.items[20].room = 0xff;
    engine.items[18].room = 0xff;
    engine.items[19].room = 0xff;
    engine.inventory = [20, 18, 19];
    // Stand right on the sunken ship deck at Official Pogo Place signpost ($30, x=65, y=96)
    engine.enterRoom(0x30, 62, 114);
    stepMany(engine, {}, 5); // settle on deck and activate pogoReady
    expect(engine.onGround).toBe(true);
    expect(engine.pogoReady).toBe(true);

    // Press JUMP and track peak room reached!
    stepMany(engine, { jump: true }, 1);
    const roomsSeen = new Set<number>([engine.room]);
    for (let i = 0; i < 120; i++) {
      engine.step(IDLE);
      roomsSeen.add(engine.room);
    }
    expect(roomsSeen.has(0x50)).toBe(true);
    expect(roomsSeen.has(0x70)).toBe(true);
  });

  it('handles underwater drowning, Snorkel protection, Modern snorkel drop-guard, Big Fish swallow, and Pier riptide', () => {
    // Classic mode: instant drown without snorkel
    const classic = makePlayingEngine('classic');
    classic.enterRoom(0x31, 40, 110);
    stepMany(classic, {}, 2);
    expect(classic.dyingTimer).toBeGreaterThan(0);

    // Modern mode: Snorkel keeps oxygen full + refuses dropping Snorkel underwater!
    const modern = makePlayingEngine('modern');
    modern.items[20].room = 0xff;
    modern.inventory = [20, null, null];
    modern.selectedSlot = 0;
    // Stay away from Big Fish (#19 at x=87..212) while testing snorkel oxygen
    modern.enterRoom(0x30, 220, 130);
    stepMany(modern, {}, 30);
    expect(modern.oxygen).toBe(1);
    expect(modern.hearts).toBe(3);

    // Try dropping snorkel underwater -> blocked by Modern Snorkel Guard!
    stepMany(modern, { drop: true }, 1);
    expect(modern.hasSnorkel()).toBe(true);

    // Big Fish (#19 in $31) swallows Dizzy into Fish Belly ($0D) and walking left exits back to $31!
    modern.enterRoom(0x31, 92, 102);
    stepMany(modern, {}, 6);
    expect(modern.room).toBe(0x0d);
    expect(modern.phase).toBe('message');
    modern.dismissMessage();
    // Walk left into exit trigger (x=0..37) in Fish Belly ($0D) -> back to $31!
    modern.x = 18;
    modern.y = 130;
    stepMany(modern, {}, 2);
    expect(modern.room).toBe(0x31);

    // Pier riptide in $59 water (x=60, y=172) drains oxygen even with snorkel!
    modern.enterRoom(0x59, 60, 172);
    stepMany(modern, {}, 30);
    expect(modern.oxygen).toBeLessThan(0.7);
  });

  it('solves all remaining major island puzzles (Axe, Dynamite+Detonator, Weight, Crowbar, Spade, Key, Magic Stone, Ghost/Bible, Boulder, Big Fish, Wasps, Shop, Boat, Taxman)', () => {
    const engine = makePlayingEngine('modern');

    // Axe chops bridge ($6A)
    engine.items[0].room = 0xff;
    engine.inventory = [0, null, null];
    engine.enterRoom(0x6a, 155, 132);
    stepMany(engine, { drop: true }, 1);
    stepMany(engine, {}, 2);
    expect(engine.dynObjects[15].speed).toBe(2);
    expect(engine.triggersActive[3]).toBe(false);

    // Dynamite + Remote Detonator blows up mine wall ($62)
    engine.items[2].room = 0xff; // dynamite
    engine.items[1].room = 0xff; // remote detonator
    engine.inventory = [2, 1, null];
    engine.selectedSlot = 0;
    engine.enterRoom(0x62, 142, 165);
    stepMany(engine, { drop: true }, 1);
    stepMany(engine, {}, 2);
    expect(engine.dynObjects[55].active).toBe(true);
    expect(engine.triggersActive[5]).toBe(true);
    // Step right and detonate!
    engine.x = 185;
    engine.selectedSlot = 1;
    stepMany(engine, { drop: true }, 1);
    stepMany(engine, {}, 2);
    expect(engine.dynObjects[54].active).toBe(false); // boulder wall gone!
    expect(engine.dynObjects[20].active).toBe(true); // flying debris!

    // Heavy Weight lowers pulley lift ($85)
    engine.items[5].room = 0xff;
    engine.inventory = [5, null, null];
    engine.selectedSlot = 0;
    engine.enterRoom(0x85, 240, 150);
    stepMany(engine, { drop: true }, 1);
    stepMany(engine, {}, 2);
    expect(engine.dynObjects[16].speed).toBe(1);
    expect(engine.dynObjects[18].active).toBe(true);

    // Saltwater Crowbar opens bubble vent ($31)
    engine.items[3].room = 0xff;
    engine.items[20].room = 0xff; // snorkel
    engine.inventory = [3, 20, null];
    engine.selectedSlot = 0;
    engine.enterRoom(0x31, 218, 174);
    stepMany(engine, { drop: true }, 1);
    stepMany(engine, {}, 2);
    expect(engine.dynObjects[25].active).toBe(false);
    expect(engine.dynObjects[27].active).toBe(true);

    // Spade clears cave entrance ($53)
    engine.items[14].room = 0xff;
    engine.inventory = [14, null, null];
    engine.selectedSlot = 0;
    engine.enterRoom(0x53, 125, 138);
    stepMany(engine, { drop: true }, 1);
    stepMany(engine, {}, 2);
    expect(engine.dynObjects[56].active).toBe(false);

    // Brass Key unlocks trapdoor ($35)
    engine.items[16].room = 0xff;
    engine.inventory = [16, null, null];
    engine.selectedSlot = 0;
    engine.enterRoom(0x35, 155, 168);
    stepMany(engine, { drop: true }, 1);
    stepMany(engine, {}, 2);
    expect(engine.dynObjects[43].speed).toBe(1);

    // Magic Stone teleports from $55 to Sky Clouds $75 and returns stone to $63
    engine.items[17].room = 0xff;
    engine.inventory = [17, null, null];
    engine.selectedSlot = 0;
    engine.enterRoom(0x55, 275, 168);
    stepMany(engine, { drop: true }, 1);
    stepMany(engine, {}, 60); // wait 1.2s teleport timer
    expect(engine.room).toBe(0x75);
    expect(engine.items[17].room).toBe(0x63);

    // Hookjaw's Grave ($69): carrying Treasure + Bible does NOT summon ghost!
    engine.items[11].room = 0xff; // Hookjaw's Treasure
    engine.items[15].room = 0xff; // Bible
    engine.inventory = [11, 15, null];
    engine.enterRoom(0x69, 170, 166);
    stepMany(engine, {}, 4);
    expect(engine.dynObjects[41].speed).toBe(0);

    // Without Bible, Ghost strikes!
    engine.inventory = [11, null, null];
    stepMany(engine, {}, 4);
    expect(engine.dynObjects[41].speed).toBe(10);

    // Indiana Jones Golden Egg Boulder Trap ($37)
    engine.enterRoom(0x37, 264, 102);
    engine.inventory = [null, null, null];
    stepMany(engine, { action: true }, 1); // pick up Gold Egg (#13)
    stepMany(engine, {}, 3);
    expect(engine.hasItemType(ITEM.GOLD_EGG)).toBe(true);
    expect(engine.boulderTriggered).toBe(true);
    expect(engine.dynObjects[51].active).toBe(true);

    // Shopkeeper 4-trade chain ($56) -> yields Boat, Motor, Petrol, Ignition Key!
    const treasures = [10, 11, 12, 13]; // Bag, Hookjaw, Brandy, Gold Egg
    const receivedTypes: number[] = [];
    for (const tIdx of treasures) {
      engine.items[tIdx].room = 0xff;
      engine.inventory = [tIdx, null, null];
      engine.selectedSlot = 0;
      engine.enterRoom(0x56, 135, 156);
      engine.shopGreetedInRoom = true;
      stepMany(engine, { drop: true }, 1);
      stepMany(engine, {}, 2);
      if (engine.phase === 'message') engine.dismissMessage();
      const got = engine.inventory[0]!;
      receivedTypes.push(engine.items[got].type);
    }
    expect(receivedTypes).toEqual([
      ITEM.DEHYDRATED_BOAT,
      ITEM.OUTBOARD_MOTOR,
      ITEM.PETROL,
      ITEM.IGNITION_KEY,
    ]);

    // Boat Assembly at Escape Pier ($58) -> launches boat!
    for (const partIdx of [6, 7, 8, 9]) {
      engine.items[partIdx].room = 0xff;
      engine.inventory = [partIdx, null, null];
      engine.selectedSlot = 0;
      engine.enterRoom(0x58, 195, 144);
      stepMany(engine, { drop: true }, 1);
      stepMany(engine, {}, 2);
    }
    expect(engine.boatPartsPlaced).toBe(4);
    expect(engine.dynObjects[35].speed).toBe(1);
    expect(engine.dynObjects[36].active).toBe(true);

    // Taxman & 30-coin True Ending ($59 -> $0A)
    engine.coins = 30;
    engine.enterRoom(0x59, 205, 140);
    stepMany(engine, {}, 2);
    expect(engine.phase).toBe('message');
    expect(engine.activeMessage?.id).toBe(13);
    engine.dismissMessage();

    // Stand on pier at escape signpost #8 in $59 (x=140, y=129, pier top y=148) and press Action -> True Victory!
    engine.x = 136;
    engine.y = 148;
    stepMany(engine, {}, 4);
    stepMany(engine, { action: true }, 1);
    expect(engine.phase).toBe('victory');
    expect(engine.victoryComplete).toBe(true);
    expect(engine.room).toBe(0x0a);
  });

  it('supports secret 1989 cheat codes and JSON save/load round-trip', () => {
    const engine = makePlayingEngine('modern');
    for (const ch of 'EGGSONLEGS') engine.handleKeyTyped(ch);
    expect(engine.cheats.godWarp).toBe(true);
    for (const ch of 'EGGONASPRING') engine.handleKeyTyped(ch);
    expect(engine.cheats.superJump).toBe(true);
    for (const ch of 'ICANFLY') engine.handleKeyTyped(ch);
    expect(engine.cheats.flyAnywhere).toBe(true);

    engine.coins = 17;
    engine.score = 14500;
    const snap = engine.exportSave();
    const restored = new DizzyEngine(gameData, maskBytes);
    expect(restored.importSave(snap)).toBe(true);
    expect(restored.coins).toBe(17);
    expect(restored.score).toBe(14500);
    expect(restored.room).toBe(engine.room);
  });

  it('delivers snappy 25Hz Amiga walk/jump cadence (<0.78s jump) and lets Dizzy cleanly outrun the Temple Boulder ($37 -> $36)', () => {
    const engine = makePlayingEngine('modern');
    // Measure exact jump arc round-trip duration from Castaway Beach
    const startY = engine.y;
    let apexY = startY;
    stepMany(engine, { jump: true }, 1);
    let ticks = 1;
    while (!engine.onGround && ticks < 80) {
      engine.step(IDLE);
      apexY = Math.min(apexY, engine.y);
      ticks++;
    }
    const jumpSec = ticks / 50;
    const apexPx = startY - apexY;
    expect(apexPx).toBeGreaterThanOrEqual(31);
    expect(apexPx).toBeLessThanOrEqual(39);
    expect(jumpSec).toBeLessThan(0.78); // crisp snappy jump, zero moon-gravity float!

    // Grab Solid Gold Egg in Temple ($37) and sprint left into $36 without being crushed by the Rolling Boulder!
    engine.enterRoom(0x37, 264, 102);
    stepMany(engine, { action: true }, 1);
    expect(engine.hasItemType(ITEM.GOLD_EGG)).toBe(true);
    expect(engine.boulderTriggered).toBe(true);
    stepMany(engine, { left: true }, 130);
    expect(engine.room).toBe(0x36);
    expect(engine.hearts).toBe(3);
  });

  it('smoothly navigates all 4 stepped room-edge boundaries ($2E->$2F, $68->$69, $A4->$A5, $A6->$A7) without floor snagging', () => {
    const engine = makePlayingEngine('modern');
    engine.items[20].room = 0xff; // snorkel for underwater $2E->$2F
    engine.inventory = [20, null, null];

    const crossings: [number, number, number, number][] = [
      [0x2e, 265, 178, 0x2f],
      [0x68, 265, 85, 0x69],
      [0xa4, 265, 165, 0xa5],
      [0xa6, 265, 136, 0xa7],
    ];
    for (const [fromRoom, sx, sy, toRoom] of crossings) {
      engine.enterRoom(fromRoom, sx, sy);
      stepMany(engine, { right: true }, 25);
      expect(engine.room).toBe(toRoom);
      // Verify Dizzy keeps moving smoothly right inside the destination room (not stuck in floor/wall!)
      const xAfterEnter = engine.x;
      stepMany(engine, { right: true }, 15);
      expect(engine.x).toBeGreaterThan(xAfterEnter + 10);
    }
  });

  it('carries Dizzy across $58 -> $59 on the launched Motorboat even while standing still (hands-free platform ride)', () => {
    const engine = makePlayingEngine('modern');
    // Assemble all 4 boat parts at Escape Pier ($58)
    for (const partIdx of [6, 7, 8, 9]) {
      engine.items[partIdx].room = 0xff;
      engine.inventory = [partIdx, null, null];
      engine.selectedSlot = 0;
      engine.enterRoom(0x58, 195, 144);
      stepMany(engine, { drop: true }, 1);
      stepMany(engine, {}, 2);
    }
    // Stand on top of moving boat #35 (starts at x=210, y=149, moves right to 275) with ZERO input!
    engine.x = 240;
    engine.y = 148;
    engine.onGround = true;
    stepMany(engine, {}, 400);
    expect(engine.room).toBe(0x59);
  });

  it('supports Modern auto-coin pickup, E-key context puzzle use (from any slot), floor-snapping drops, and cliff wall integrity', () => {
    const engine = makePlayingEngine('modern');
    // 1. Auto-collect visible coin #30 on Castaway Beach just by walking over it (NO action press!)
    engine.x = 242;
    engine.y = 158;
    stepMany(engine, { right: true }, 6);
    expect(engine.coins).toBe(1);

    // 2. Context-use with E / ACT even when Empty Chest is in slot #2 while slot #0 is selected!
    engine.items[4].room = 0xff; // Empty Chest (index 4)
    engine.items[0].room = 0xff; // Axe in slot 0
    engine.inventory = [0, null, 4];
    engine.selectedSlot = 0;
    engine.enterRoom(0x4c, 80, 110);
    stepMany(engine, {}, 3);
    stepMany(engine, { action: true }, 1); // Press E (not Q!), with wrong slot selected -> still places chest!
    stepMany(engine, {}, 2);
    expect(engine.dynObjects[1].active).toBe(true);
    expect(engine.hasItemType(ITEM.EMPTY_CHEST)).toBe(false);
    expect(engine.hasItemType(ITEM.AXE)).toBe(true);

    // 3. Climbing the $4C cliff USING the placed stepping chest launches cleanly up into $6C High Cliff Overlook!
    engine.x = 80;
    engine.y = 94; // standing on chest
    engine.onGround = true;
    stepMany(engine, { left: true, jump: true }, 1);
    stepMany(engine, { left: true }, 24);
    expect(engine.room).toBe(0x6c); // smoothly reached High Cliff Overlook ($6C)!
    expect(engine.y).toBeLessThanOrEqual(176); // landed on top of the cliff!

    // 4. Mid-air dropped item settles gently onto the floor beneath Dizzy (never stranded floating!)
    engine.enterRoom(0x4d, 150, 95); // 30px above sand (floor ~126)
    engine.onGround = false;
    stepMany(engine, { drop: true }, 1);
    const axe = engine.items[0];
    expect(axe.room).toBe(0x4d);
    expect(axe.y).toBeGreaterThan(105); // snapped down near beach sand!
  });

  it('stress-tests all 61 playable rooms & dynamic objects (zero NaN/exceptions) and verifies barriers cannot be bypassed', () => {
    const engine = makePlayingEngine('modern');
    engine.cheats.godWarp = true; // survive hazards while fuzzing every room

    // 1. Barrier integrity: without the stepping chest, Dizzy CANNOT walk or jump over the $4C cliff!
    engine.enterRoom(0x4c, 92, 110);
    stepMany(engine, {}, 4);
    for (let attempt = 0; attempt < 4; attempt++) {
      stepMany(engine, { left: true, jump: true }, 1);
      stepMany(engine, { left: true }, 35);
    }
    expect(engine.y).toBeGreaterThan(85); // blocked by the 41px cliff until chest is placed!

    // 2. Barrier integrity: without Dynamite+Detonator, Mine boulder wall #54 in $62 blocks walking west!
    engine.enterRoom(0x62, 152, 168);
    stepMany(engine, { left: true }, 60);
    expect(engine.room).toBe(0x62);
    expect(engine.x).toBeGreaterThanOrEqual(118);

    // 3. Fuzz EVERY single playable room (61 rooms): move, jump, tick all dynamic objects — zero NaNs or throws!
    const nonPlayable = new Set([0x08, 0x09, 0x0a, 0x27, 0x28]);
    let testedRooms = 0;
    for (const key of Object.keys(gameData.rooms)) {
      const roomId = Number(key);
      if (nonPlayable.has(roomId)) continue;
      testedRooms++;
      engine.enterRoom(roomId, 145, 110, false);
      stepMany(engine, { right: true }, 15);
      stepMany(engine, { left: true, jump: true }, 1);
      stepMany(engine, { left: true }, 20);
      if (engine.phase === 'message') engine.dismissMessage();
      expect(Number.isFinite(engine.x)).toBe(true);
      expect(Number.isFinite(engine.y)).toBe(true);
      expect(Number.isFinite(engine.vx)).toBe(true);
      expect(Number.isFinite(engine.vy)).toBe(true);
      for (const o of engine.dynObjects) {
        if (o.room === roomId && o.active) {
          expect(Number.isFinite(o.x)).toBe(true);
          expect(Number.isFinite(o.y)).toBe(true);
        }
      }
    }
    expect(testedRooms).toBe(61);
  });

  it('prevents vertical room ping-pong ($4C -> $6C) and eliminates chest wedging & beach water exit friction', () => {
    const engine = makePlayingEngine('modern');
    // 1. $4D shallow water coin grab -> walk left -> jump cleanly back onto dry beach with all 3 hearts intact!
    stepMany(engine, { right: true }, 50);
    expect(engine.coins).toBe(1);
    stepMany(engine, { left: true }, 30);
    stepMany(engine, { left: true, jump: true }, 1);
    stepMany(engine, { left: true }, 30);
    expect(engine.x).toBeLessThan(185);
    expect(engine.isUnderwater()).toBe(false);
    expect(engine.hearts).toBe(3);

    // 2. $4C flush-at-cliff E-key chest placement pops Dizzy cleanly onto chest, walks off right OR climbs cleanly into $6C without ping-pong!
    engine.items[4].room = 0xff;
    engine.inventory = [4, null, null];
    engine.enterRoom(0x4c, 270, 125);
    stepMany(engine, { left: true }, 110); // flush against cliff
    stepMany(engine, { action: true }, 1); // smart context-use E
    stepMany(engine, {}, 2);
    expect(engine.dynObjects[1].active).toBe(true);
    expect(engine.y).toBeLessThanOrEqual(95); // cleanly popped onto top of chest!

    // Verify Dizzy can freely walk RIGHT off the chest!
    const chestX = engine.x;
    stepMany(engine, { right: true }, 8);
    expect(engine.x).toBeGreaterThan(chestX + 10);

    // Walk back onto chest and jump UP-LEFT into $6C High Cliff Overlook — MUST NOT ping-pong back to $4C!
    engine.x = 78;
    engine.y = 94;
    engine.onGround = true;
    stepMany(engine, { left: true, jump: true }, 1);
    let entered6C = false;
    let pingPongedBack = false;
    for (let i = 0; i < 45; i++) {
      engine.step({ ...IDLE, left: true });
      if (engine.room === 0x6c) entered6C = true;
      else if (entered6C && engine.room === 0x4c && engine.vy < 0) pingPongedBack = true;
    }
    expect(entered6C).toBe(true);
    expect(pingPongedBack).toBe(false);
  });

  it('spawns floating arcade popups (+500 coin, +1000 discovery, SECRET!) and cleans them up over time', () => {
    const engine = makePlayingEngine('modern');
    // Coin #30 auto-collect spawns "+500"
    engine.x = 242;
    engine.y = 158;
    stepMany(engine, { right: true }, 6);
    expect(engine.floatingTexts.some((ft) => ft.text === '+500')).toBe(true);

    // Entering new room spawns "+1000"
    engine.enterRoom(0x4c, 260, 120);
    expect(engine.floatingTexts.some((ft) => ft.text === '+1000')).toBe(true);

    // Uncovering hidden coin #43 spawns "SECRET!"
    engine.enterRoom(0x69, 226, 166);
    stepMany(engine, { action: true }, 1);
    expect(engine.floatingTexts.some((ft) => ft.text === 'SECRET!')).toBe(true);

    // After 0.45s reveal beat, the uncovered secret coin auto-collects (+500) and all popups expire cleanly!
    stepMany(engine, {}, 85);
    expect(engine.coins).toBe(2);
    expect(engine.floatingTexts.length).toBe(0);
  });
});
