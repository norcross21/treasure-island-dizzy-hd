import './styles/main.css';
import { DizzyAudioEngine } from './audio/soundmon';
import { DizzyEngine, FIXED_DT, ITEM } from './engine/engine';
import type { AudioStyle, GameData, GameMode, InputState, VisualStyle } from './engine/types';
import { loadHdArtPack, type HdArtPack } from './render/hdAssets';
import { CANVAS_H, CANVAS_W, GameRenderer } from './render/renderer';
import { hitTestIslandMapRoom, renderIslandMapCanvas } from './ui/mapModal';

const NON_PLAYABLE_ROOMS = new Set([0x08, 0x09, 0x0a, 0x27, 0x28]);

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

// Render crisp HD item icon DataURLs (using our hand-painted pirate chest for chest items!)
function buildItemIconCache(
  hdImg: HTMLImageElement,
  hdArt: HdArtPack,
  data: GameData
): Map<number, string> {
  const cache = new Map<number, string>();
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  if (!ctx) return cache;

  const chestSprites = new Set<number>([
    data.itemSprites[ITEM.EMPTY_CHEST],
    data.itemSprites[ITEM.HOOKJAWS_TREASURE],
  ]);

  for (const sprId of new Set(data.itemSprites)) {
    if (chestSprites.has(sprId)) {
      cache.set(sprId, hdArt.props.chest.src);
      continue;
    }
    const rect = data.hdAtlas.rects[String(sprId)];
    if (!rect) continue;
    const [sx, sy, sw, sh] = rect;
    c.width = sw;
    c.height = sh;
    ctx.clearRect(0, 0, sw, sh);
    ctx.drawImage(hdImg, sx, sy, sw, sh, 0, 0, sw, sh);
    cache.set(sprId, c.toDataURL('image/png'));
  }
  return cache;
}

async function boot(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) return;

  app.innerHTML = `
    <div class="game-shell">
      <div class="loading-card">
        <div class="title-eyebrow">1989 Amiga Classic • 2026 HD Remaster</div>
        <h2 class="loading-title">Setting Sail for Treasure Island...</h2>
        <p class="loading-sub">Loading hand-painted storybook art, 68000 maps &amp; SoundMon V2 soundtrack</p>
      </div>
    </div>
  `;

  const [gameData, maskBuf, musicBuf, amigaImg, hdImg, hdArt] = await Promise.all([
    fetch('./assets/game_data.json').then((r) => r.json() as Promise<GameData>),
    fetch('./assets/collision_masks.bin').then((r) => r.arrayBuffer()),
    fetch('./assets/DIZZYMUSIC2.bp').then((r) => r.arrayBuffer()),
    loadImage('./assets/amiga_atlas.png'),
    loadImage('./assets/hd_atlas.png'),
    loadHdArtPack(),
  ]);

  const playableRoomCount = Object.keys(gameData.rooms).filter(
    (k) => !NON_PLAYABLE_ROOMS.has(Number(k))
  ).length;
  const totalScreenCount = Object.keys(gameData.rooms).length;

  const engine = new DizzyEngine(gameData, new Uint8Array(maskBuf));
  const renderer = new GameRenderer(amigaImg, hdImg, hdArt, gameData);

  const audio = new DizzyAudioEngine();
  audio.loadModule(new Uint8Array(musicBuf));

  const iconCache = buildItemIconCache(hdImg, hdArt, gameData);

  const isTouchDevice =
    typeof window !== 'undefined' &&
    ('ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      window.matchMedia('(pointer: coarse)').matches);

  let touchControlsEnabled = isTouchDevice;
  let showMapModal = false;
  let showHintInMap = false;

  app.innerHTML = `
    <div class="game-shell" id="game-shell">
      <div class="viewport-frame" id="viewport-frame">
        <!-- 2026 HD Storybook Carved-Wood Top HUD -->
        <div class="hd-hud hidden" id="hd-hud">
          <div class="hud-card hud-score-card">
            <div class="hud-label">
              <span>Score</span>
              <span class="hud-mode-pill" id="hud-mode-tag">MODERN</span>
            </div>
            <div class="hud-score-row">
              <div class="hud-score-val" id="hud-score">000000</div>
              <div class="hud-hearts" id="hud-hearts"></div>
            </div>
          </div>

          <div class="hud-card hud-inv-card">
            <div class="hud-label">
              <span>Yolkfolk Satchel</span>
              <span id="hud-inv-hint">1-3 Select • Q Drop</span>
            </div>
            <div class="inv-slots" id="inv-slots"></div>
          </div>

          <div class="hud-card hud-right-card">
            <div class="hud-coins-row">
              <div class="coin-counter">
                <span class="coin-dot"></span>
                <span id="hud-coins">00/30</span>
              </div>
            </div>
            <div class="hud-tools">
              <button class="hud-btn" id="btn-map" title="Island Map &amp; Hint (M)">Map</button>
              <button class="hud-btn" id="btn-visual" title="Toggle 2026 HD / 1989 Amiga (Tab)">HD</button>
              <button class="hud-btn" id="btn-audio" title="Switch Music: HD / Amiga / Off">♪ HD</button>
              <button class="hud-btn" id="btn-pause" title="Pause / Menu (Esc)">Menu</button>
            </div>
          </div>
        </div>

        <!-- Main 16:10 Stage Canvas -->
        <div class="stage-wrap" id="stage-wrap">
          <canvas id="game-canvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>

          <!-- Floating Status Toast -->
          <div class="toast-banner hidden" id="toast-banner"></div>

          <!-- Compact bottom bar shown ONLY in 1989 Amiga Classic View (tucked cleanly below white border!) -->
          <div class="amiga-mini-bar hidden" id="amiga-mini-bar">
            <button class="hud-btn" id="btn-amiga-to-hd">2026 HD (Tab)</button>
            <button class="hud-btn" id="btn-amiga-crt">CRT</button>
            <button class="hud-btn" id="btn-amiga-map">Map</button>
            <button class="hud-btn" id="btn-amiga-pause">Menu</button>
          </div>
        </div>

        <!-- TITLE SCREEN OVERLAY (Left-anchored on wide screens so Dizzy & chest shine unobstructed!) -->
        <div class="overlay title-overlay" id="title-overlay">
          <div class="title-content">
            <div class="title-header">
              <div class="title-eyebrow">1989 Amiga Classic • 2026 Storybook Remaster</div>
              <h1 class="title-logo">TREASURE ISLAND<br/>DIZZY</h1>
              <p class="title-subtitle">
                ${playableRoomCount} Playable Island Rooms (${totalScreenCount} Original Screens) • 18 Puzzles • 30 Gold Coins • SoundMon V2 Score
              </p>
            </div>
            <div class="title-panel">
              <div class="btn-row">
                <button class="btn btn-primary" id="btn-play-new">▶ Play New Adventure</button>
                <button class="btn btn-secondary" id="btn-continue" style="display:none;">↺ Continue Saved Game</button>
              </div>
              <div class="toggle-grid">
                <button class="toggle-chip" id="toggle-mode">
                  <small>Gameplay</small>
                  <strong id="lbl-mode">Modern 2026 (3 ♥)</strong>
                </button>
                <button class="toggle-chip" id="toggle-visual">
                  <small>Graphics</small>
                  <strong id="lbl-visual">2026 HD Storybook</strong>
                </button>
                <button class="toggle-chip" id="toggle-audio">
                  <small>Soundtrack</small>
                  <strong id="lbl-audio">2026 HD Stereo</strong>
                </button>
              </div>
              <div class="controls-strip">
                <kbd>←</kbd><kbd>→</kbd>/<kbd>A</kbd><kbd>D</kbd> Move &nbsp;•&nbsp;
                <kbd>Space</kbd>/<kbd>↑</kbd> Jump/Swim &nbsp;•&nbsp;
                <kbd>E</kbd> Act/Use &nbsp;•&nbsp;
                <kbd>Q</kbd> Drop &nbsp;•&nbsp;
                <kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> Slot &nbsp;•&nbsp;
                <kbd>M</kbd> Map &nbsp;•&nbsp;
                <kbd>Tab</kbd> 1989 Mode
              </div>
            </div>
          </div>
        </div>

        <!-- SCROLL / DIALOGUE MESSAGE OVERLAY -->
        <div class="overlay hidden" id="message-overlay">
          <div class="scroll-modal">
            <h2 id="msg-title">ISLAND SCROLL</h2>
            <div class="scroll-lines" id="msg-lines"></div>
            <button class="btn btn-primary" id="btn-msg-close">Continue</button>
          </div>
        </div>

        <!-- PAUSE / SETTINGS OVERLAY -->
        <div class="overlay hidden" id="pause-overlay">
          <div class="modal-card" style="max-width:540px;">
            <div class="modal-header">
              <h2>Captain's Log — Paused</h2>
              <button class="btn btn-primary" id="btn-resume">Resume</button>
            </div>
            <div class="toggle-grid">
              <button class="toggle-chip" id="pause-toggle-mode">
                <small>Gameplay</small>
                <strong id="pause-lbl-mode">Modern 2026</strong>
              </button>
              <button class="toggle-chip" id="pause-toggle-visual">
                <small>Graphics</small>
                <strong id="pause-lbl-visual">2026 HD</strong>
              </button>
              <button class="toggle-chip" id="pause-toggle-audio">
                <small>Music &amp; SFX</small>
                <strong id="pause-lbl-audio">HD Stereo</strong>
              </button>
            </div>
            <div class="btn-row">
              <button class="btn btn-secondary" id="btn-toggle-touch">Touch Controls: Auto</button>
              <button class="btn btn-ghost" id="btn-toggle-music">Music: ON</button>
              <button class="btn btn-ghost" id="btn-pause-map">Island Map &amp; Hint</button>
            </div>
            <div class="btn-row">
              <button class="btn btn-ghost" id="btn-restart">Restart Adventure</button>
              <button class="btn btn-ghost" id="btn-to-title">Title Screen</button>
            </div>
            <div class="controls-strip">
              Secret 1989 Amiga cheats work anytime! Try typing <strong>EGGSONLEGS</strong>, <strong>EGGONASPRING</strong>, or <strong>ICANFLY</strong>.
            </div>
          </div>
        </div>

        <!-- ISLAND MAP & ADVENTURER'S JOURNAL OVERLAY -->
        <div class="overlay hidden" id="map-overlay">
          <div class="modal-card">
            <div class="modal-header">
              <h2>🗺️ Treasure Island Map &amp; Journal</h2>
              <button class="btn btn-primary" id="btn-map-close">Back to Island</button>
            </div>
            <div class="journal-stats" id="journal-stats"></div>
            <div class="map-canvas-wrap">
              <canvas id="map-canvas"></canvas>
            </div>
            <div class="controls-strip" style="text-align:left;">
              <span style="color:#fff;">● White</span> = Dizzy &nbsp;•&nbsp;
              <span style="color:#fde047;">● Gold</span> = Coin &nbsp;•&nbsp;
              <span style="color:#67e8f9;">● Cyan</span> = Item &nbsp;•&nbsp;
              <strong style="color:#fde047;">S/B/E/P</strong> = Store / Boat / Egg / Pogo
            </div>
            <div class="map-inspect-bar" id="map-inspect-bar">
              Hover or tap any explored room on the chart — Current: <strong id="map-room-name" style="color:#fde047;"></strong>
            </div>
            <div class="treasure-strip" id="map-treasure-strip"></div>
            <div id="map-dropped-items" class="controls-strip" style="text-align:left;color:#fde68a;"></div>
            <div class="btn-row" style="justify-content:flex-start;">
              <button class="btn btn-secondary" id="btn-ask-hint">🧭 Ask Pirate Compass for Next Hint</button>
            </div>
            <div class="hint-box hidden" id="map-hint-box"></div>
          </div>
        </div>

        <!-- GAME OVER OVERLAY -->
        <div class="overlay hidden" id="gameover-overlay">
          <div class="modal-card" style="max-width:480px;text-align:center;">
            <h2 style="margin:0;font-family:'Fredoka',sans-serif;font-size:34px;color:#fb7185;">Yolk's Over!</h2>
            <p id="gameover-reason" style="margin:0;color:#fecdd3;font-size:16px;font-weight:600;"></p>
            <div class="journal-stats" id="gameover-stats" style="grid-template-columns:repeat(3,1fr);"></div>
            <div class="btn-row">
              <button class="btn btn-primary" id="btn-retry-checkpoint" style="display:none;">↺ Retry Room (Modern)</button>
              <button class="btn btn-secondary" id="btn-gameover-new">▶ Start Fresh</button>
              <button class="btn btn-ghost" id="btn-gameover-title">Title</button>
            </div>
          </div>
        </div>
      </div>

      <!-- MOBILE / TOUCH VIRTUAL CONTROLS -->
      <div class="touch-controls ${touchControlsEnabled ? 'visible' : ''}" id="touch-controls">
        <div class="touch-dpad" id="touch-dpad">
          <button class="t-btn t-dir" id="t-left" aria-label="Move Left">◀</button>
          <button class="t-btn t-dir" id="t-right" aria-label="Move Right">▶</button>
        </div>
        <div class="touch-actions">
          <div class="touch-sub-actions">
            <button class="t-btn t-drop" id="t-drop" aria-label="Drop or Use Item">DROP</button>
            <button class="t-btn t-act" id="t-act" aria-label="Pick Up or Read">ACT</button>
          </div>
          <button class="t-btn t-jump" id="t-jump" aria-label="Jump or Swim">JUMP</button>
        </div>
      </div>
    </div>
  `;

  // DOM References
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  const gameShell = document.getElementById('game-shell')!;
  const viewportFrame = document.getElementById('viewport-frame')!;
  const stageWrap = document.getElementById('stage-wrap')!;
  const hdHud = document.getElementById('hd-hud')!;
  const amigaMiniBar = document.getElementById('amiga-mini-bar')!;
  const hudScore = document.getElementById('hud-score')!;
  const hudHearts = document.getElementById('hud-hearts')!;
  const hudModeTag = document.getElementById('hud-mode-tag')!;
  const hudInvHint = document.getElementById('hud-inv-hint')!;
  const invSlotsEl = document.getElementById('inv-slots')!;
  const hudCoins = document.getElementById('hud-coins')!;
  const toastBanner = document.getElementById('toast-banner')!;

  const titleOverlay = document.getElementById('title-overlay')!;
  const messageOverlay = document.getElementById('message-overlay')!;
  const pauseOverlay = document.getElementById('pause-overlay')!;
  const mapOverlay = document.getElementById('map-overlay')!;
  const gameoverOverlay = document.getElementById('gameover-overlay')!;
  const touchControlsEl = document.getElementById('touch-controls')!;

  const btnContinue = document.getElementById('btn-continue') as HTMLButtonElement;
  const btnRetryCheckpoint = document.getElementById('btn-retry-checkpoint') as HTMLButtonElement;

  let selectedMode: GameMode = 'modern';

  // Input state + zero-miss latched press queues (captures even <16ms taps cleanly!)
  const keys = new Set<string>();
  const touchInput: InputState = {
    left: false,
    right: false,
    jump: false,
    action: false,
    drop: false,
    up: false,
    down: false,
  };
  const latched = {
    jump: false,
    action: false,
    drop: false,
  };

  function getMergedInput(): InputState {
    let gpLeft = false;
    let gpRight = false;
    let gpJump = false;
    let gpAct = false;
    let gpDrop = false;
    try {
      const gps = navigator.getGamepads ? navigator.getGamepads() : [];
      const gp = gps[0];
      if (gp) {
        if ((gp.axes[0] ?? 0) < -0.35 || gp.buttons[14]?.pressed) gpLeft = true;
        if ((gp.axes[0] ?? 0) > 0.35 || gp.buttons[15]?.pressed) gpRight = true;
        if (gp.buttons[0]?.pressed || gp.buttons[12]?.pressed) gpJump = true;
        if (gp.buttons[2]?.pressed || gp.buttons[1]?.pressed) gpAct = true;
        if (gp.buttons[3]?.pressed || gp.buttons[4]?.pressed || gp.buttons[5]?.pressed) gpDrop = true;
      }
    } catch {
      // ignore
    }

    return {
      left: keys.has('ArrowLeft') || keys.has('KeyA') || touchInput.left || gpLeft,
      right: keys.has('ArrowRight') || keys.has('KeyD') || touchInput.right || gpRight,
      jump:
        keys.has('Space') ||
        keys.has('ArrowUp') ||
        keys.has('KeyW') ||
        keys.has('KeyZ') ||
        touchInput.jump ||
        gpJump,
      action:
        keys.has('KeyE') ||
        keys.has('Enter') ||
        keys.has('ShiftLeft') ||
        keys.has('ShiftRight') ||
        keys.has('KeyF') ||
        touchInput.action ||
        gpAct,
      drop:
        keys.has('KeyQ') ||
        keys.has('KeyX') ||
        keys.has('KeyC') ||
        touchInput.drop ||
        gpDrop,
      up: keys.has('ArrowUp') || keys.has('KeyW'),
      down: keys.has('ArrowDown') || keys.has('KeyS'),
    };
  }

  function syncSettingsLabels(): void {
    const modeTxt = selectedMode === 'modern' ? 'Modern 2026 (3 ♥)' : 'Classic 1989 (1 Life)';
    const visTxt = renderer.visualStyle === 'hd' ? '2026 HD Storybook' : '1989 Amiga Pixel';
    const audTxt =
      audio.audioStyle === 'hd' ? '2026 HD Stereo' : audio.audioStyle === 'amiga' ? '1989 SoundMon' : 'Muted';

    document.getElementById('lbl-mode')!.textContent = modeTxt;
    document.getElementById('lbl-visual')!.textContent = visTxt;
    document.getElementById('lbl-audio')!.textContent = audTxt;
    document.getElementById('pause-lbl-mode')!.textContent = modeTxt;
    document.getElementById('pause-lbl-visual')!.textContent = visTxt;
    document.getElementById('pause-lbl-audio')!.textContent = audTxt;
    document.getElementById('btn-visual')!.textContent = renderer.visualStyle === 'hd' ? 'HD' : '1989';
    document.getElementById('btn-audio')!.textContent =
      audio.audioStyle === 'hd' ? '♪ HD' : audio.audioStyle === 'amiga' ? '♪ 89' : '♪ Off';
    document.getElementById('btn-toggle-touch')!.textContent = `Touch Controls: ${touchControlsEnabled ? 'ON' : 'OFF'}`;
    document.getElementById('btn-toggle-music')!.textContent = `Music: ${audio.musicEnabled ? 'ON' : 'SFX Only'}`;

    const isAmiga = renderer.visualStyle === 'amiga';
    const isPlayingHd = !isAmiga && engine.phase !== 'title';
    stageWrap.classList.toggle('amiga-mode', isAmiga);
    stageWrap.classList.toggle('hd-cropped', isPlayingHd);
    viewportFrame.classList.toggle('amiga-mode', isAmiga);
    gameShell.classList.toggle('title-active', engine.phase === 'title');
    touchControlsEl.classList.toggle('visible', touchControlsEnabled && engine.phase === 'playing');
    btnContinue.style.display = DizzyEngine.hasSavedGame() ? 'inline-flex' : 'none';
  }

  function cycleVisualStyle(): void {
    const next: VisualStyle = renderer.visualStyle === 'hd' ? 'amiga' : 'hd';
    renderer.visualStyle = next;
    engine.showNotice(
      next === 'hd' ? 'Graphics: 2026 HD Storybook Remaster' : 'Graphics: Authentic 1989 Amiga Pixel Art',
      '#fde047'
    );
    syncSettingsLabels();
  }

  function cycleAudioStyle(): void {
    audio.unlock();
    const order: AudioStyle[] = ['hd', 'amiga', 'off'];
    const next = order[(order.indexOf(audio.audioStyle) + 1) % order.length];
    audio.setAudioStyle(next);
    engine.showNotice(
      next === 'hd'
        ? 'Audio: 2026 HD Stereo Remastered Score'
        : next === 'amiga'
        ? 'Audio: Original 1989 Amiga SoundMon V2'
        : 'Audio: Muted',
      '#fde047'
    );
    syncSettingsLabels();
  }

  function toggleGameplayMode(): void {
    selectedMode = selectedMode === 'modern' ? 'classic' : 'modern';
    engine.setMode(selectedMode);
    syncSettingsLabels();
  }

  let inspectedMapRoom: number | null = null;

  function openMap(): void {
    if (engine.phase !== 'playing' && engine.phase !== 'paused') return;
    showMapModal = true;
    showHintInMap = false;
    inspectedMapRoom = engine.room;
    engine.phase = 'paused';
    document.getElementById('map-hint-box')!.classList.add('hidden');
    updateMapModalContents();
    syncOverlays();
  }

  function closeMap(): void {
    showMapModal = false;
    inspectedMapRoom = null;
    if (engine.phase === 'paused') engine.phase = 'playing';
    syncOverlays();
  }

  function updateMapModalContents(): void {
    const mapCanvas = document.getElementById('map-canvas') as HTMLCanvasElement;
    renderIslandMapCanvas(mapCanvas, engine, inspectedMapRoom);

    const viewId = inspectedMapRoom ?? engine.room;
    const viewRoom = gameData.rooms[String(viewId)];
    const viewItems = engine.items.filter((it) => it.room === viewId && !it.hidden);
    const coinsHere = viewItems.filter((it) => it.type === ITEM.COIN).length;
    const keyHere = viewItems.filter((it) => it.type !== ITEM.COIN).map((it) => it.name);
    const details: string[] = [];
    if (coinsHere > 0) details.push(`${coinsHere} Gold Coin${coinsHere > 1 ? 's' : ''}`);
    if (keyHere.length > 0) details.push(keyHere.join(', '));
    const prefix = viewId === engine.room ? 'Current Location' : 'Chart Room';
    const inspectBar = document.getElementById('map-inspect-bar')!;
    inspectBar.innerHTML = `${prefix}: <strong id="map-room-name" style="color:#fde047;">${viewRoom?.name ?? 'Unknown'}</strong>${
      details.length > 0 ? ` &nbsp;•&nbsp; <span style="color:#7dd3fc;">${details.join(' • ')}</span>` : ''
    }`;

    // 4-Treasure progress tracker
    const treasureList: [number, string][] = [
      [10, 'Bag of Gold'],
      [11, "Hookjaw's Treasure"],
      [12, 'Vintage Brandy'],
      [13, 'Solid Gold Egg'],
    ];
    document.getElementById('map-treasure-strip')!.innerHTML = treasureList
      .map(([idx, label]) => {
        const it = engine.items[idx];
        const carried = engine.inventory.includes(idx);
        const traded = it.room === 0xff && !carried;
        const cls = traded ? 'done' : carried ? 'carried' : '';
        const badge = traded ? '✓ Traded' : carried ? '★ Carrying' : 'Hidden';
        return `<div class="treasure-chip ${cls}"><span>${label}</span><small>${badge}</small></div>`;
      })
      .join('');

    const statsEl = document.getElementById('journal-stats')!;
    statsEl.innerHTML = `
      <div class="stat-pill"><small>Gold Coins</small><strong>${engine.coins} / 30</strong></div>
      <div class="stat-pill"><small>Shop Trades</small><strong>${engine.shopTradeCount} / 4</strong></div>
      <div class="stat-pill"><small>Boat Built</small><strong>${engine.boatPartsPlaced} / 4</strong></div>
      <div class="stat-pill"><small>Explored</small><strong>${engine.visitedRooms.size} / ${playableRoomCount}</strong></div>
    `;

    const foundItems = engine.items.filter(
      (it) => it.type !== ITEM.COIN && it.room !== 0xff && engine.visitedRooms.has(it.room)
    );
    const droppedEl = document.getElementById('map-dropped-items')!;
    if (foundItems.length > 0) {
      const list = foundItems
        .slice(0, 8)
        .map((it) => `${it.name} (${gameData.rooms[String(it.room)]?.name ?? '?'})`)
        .join('  •  ');
      droppedEl.textContent = `Items spotted on map: ${list}`;
    } else {
      droppedEl.textContent = '';
    }

    if (showHintInMap) {
      const hb = document.getElementById('map-hint-box')!;
      hb.textContent = `🧭 Pirate Compass: ${engine.getSmartHint()}`;
      hb.classList.remove('hidden');
    }
  }

  let lastHudSig = '';
  let lastPhase = '';

  function syncHudAndOverlays(): void {
    const isHd = renderer.visualStyle === 'hd';
    const showHdHud = isHd && engine.phase !== 'title';
    hdHud.classList.toggle('hidden', !showHdHud);
    amigaMiniBar.classList.toggle('hidden', isHd || engine.phase === 'title');
    stageWrap.classList.toggle('hd-cropped', showHdHud);
    touchControlsEl.classList.toggle('visible', touchControlsEnabled && engine.phase === 'playing');

    if (engine.phase === 'title') audio.setTrack('title');
    else if (engine.phase === 'playing' || engine.phase === 'message' || engine.phase === 'victory') {
      audio.setTrack('game');
    }

    if (engine.floatingNotice && engine.phase === 'playing') {
      toastBanner.textContent = engine.floatingNotice.text;
      toastBanner.style.borderColor = engine.floatingNotice.color;
      toastBanner.classList.remove('hidden');
    } else {
      toastBanner.classList.add('hidden');
    }

    if (lastPhase !== engine.phase) {
      lastPhase = engine.phase;
      syncOverlays();
    }

    const invSig = engine.inventory.map((i) => (i === null ? '-' : i)).join(',');
    const hudSig = `${engine.score}|${engine.coins}|${engine.hearts}|${engine.maxHearts}|${engine.mode}|${engine.selectedSlot}|${invSig}`;
    if (hudSig !== lastHudSig) {
      lastHudSig = hudSig;
      hudScore.textContent = String(engine.score).padStart(6, '0');
      hudCoins.textContent = `${String(engine.coins).padStart(2, '0')}/30`;
      hudModeTag.textContent = engine.mode === 'modern' ? 'MODERN' : '1989';
      hudInvHint.textContent = engine.mode === 'modern' ? '1-3 Select • Q Drop' : '1989 FIFO Queue';

      if (engine.mode === 'modern') {
        let hHtml = '';
        for (let i = 0; i < engine.maxHearts; i++) {
          hHtml += `<span class="${i < engine.hearts ? 'heart-full' : 'heart-empty'}">♥</span>`;
        }
        hudHearts.innerHTML = hHtml;
      } else {
        hudHearts.innerHTML = `<span class="classic-badge">1-LIFE</span>`;
      }

      const carried = engine.getCarriedItems();
      invSlotsEl.innerHTML = carried
        .map((it, s) => {
          const sel = engine.mode === 'modern' && s === engine.selectedSlot ? 'selected' : '';
          const emp = !it ? 'empty' : '';
          const iconSrc = it ? iconCache.get(it.spriteId) : null;
          return `
            <button class="inv-slot ${sel} ${emp}" data-slot="${s}" title="${it ? it.name : 'Empty slot'}">
              <span class="inv-slot-key">${s + 1}</span>
              ${iconSrc ? `<img class="inv-slot-icon" src="${iconSrc}" alt="${it!.name}" />` : ''}
              <span class="inv-slot-name">${it ? it.name : 'EMPTY'}</span>
            </button>
          `;
        })
        .join('');
    }
  }

  function syncOverlays(): void {
    titleOverlay.classList.toggle('hidden', engine.phase !== 'title');
    pauseOverlay.classList.toggle('hidden', engine.phase !== 'paused' || showMapModal);
    mapOverlay.classList.toggle('hidden', !showMapModal);

    const showMsg = (engine.phase === 'message' || engine.phase === 'victory') && Boolean(engine.activeMessage);
    messageOverlay.classList.toggle('hidden', !showMsg);
    if (showMsg && engine.activeMessage) {
      document.getElementById('msg-title')!.textContent = engine.activeMessage.title;
      document.getElementById('msg-lines')!.innerHTML = engine.activeMessage.lines
        .map((l) => `<div>${l}</div>`)
        .join('');
      const closeBtn = document.getElementById('btn-msg-close') as HTMLButtonElement;
      closeBtn.textContent =
        engine.phase === 'victory' && engine.victoryComplete
          ? '🎉 Play Again from Start'
          : engine.phase === 'victory'
          ? 'Return to Harbor for Remaining Coins'
          : 'Continue';
    }

    const showOver = engine.phase === 'gameover';
    gameoverOverlay.classList.toggle('hidden', !showOver);
    if (showOver) {
      document.getElementById('gameover-reason')!.textContent = engine.deathReason || 'Your adventure ended!';
      document.getElementById('gameover-stats')!.innerHTML = `
        <div class="stat-pill"><small>Score</small><strong>${engine.score}</strong></div>
        <div class="stat-pill"><small>Coins</small><strong>${engine.coins}/30</strong></div>
        <div class="stat-pill"><small>Rooms</small><strong>${engine.visitedRooms.size}</strong></div>
      `;
      btnRetryCheckpoint.style.display = engine.mode === 'modern' ? 'inline-flex' : 'none';
    }
    syncSettingsLabels();
  }

  // Inventory slot tap/click handler
  invSlotsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('.inv-slot');
    if (!btn || engine.phase !== 'playing') return;
    const slot = Number(btn.dataset.slot);
    if (engine.mode === 'modern') {
      if (engine.selectedSlot === slot && engine.inventory[slot] !== null) {
        engine.dropItemFromInventory(slot);
      } else {
        engine.selectInventorySlot(slot);
      }
    }
  });

  // Button event bindings
  document.getElementById('btn-play-new')!.addEventListener('click', () => {
    audio.unlock();
    engine.startNewGame(selectedMode);
    syncOverlays();
  });
  btnContinue.addEventListener('click', () => {
    audio.unlock();
    if (engine.loadSavedGame()) {
      selectedMode = engine.mode;
      engine.showNotice('Welcome back to Treasure Island!', '#fde047');
      syncOverlays();
    } else {
      engine.startNewGame(selectedMode);
    }
  });

  document.getElementById('toggle-mode')!.addEventListener('click', toggleGameplayMode);
  document.getElementById('pause-toggle-mode')!.addEventListener('click', toggleGameplayMode);
  document.getElementById('toggle-visual')!.addEventListener('click', cycleVisualStyle);
  document.getElementById('pause-toggle-visual')!.addEventListener('click', cycleVisualStyle);
  document.getElementById('btn-visual')!.addEventListener('click', cycleVisualStyle);
  document.getElementById('btn-amiga-to-hd')!.addEventListener('click', cycleVisualStyle);
  document.getElementById('btn-amiga-crt')!.addEventListener('click', () => {
    renderer.crtScanlines = !renderer.crtScanlines;
    engine.showNotice(`CRT Scanlines: ${renderer.crtScanlines ? 'ON' : 'OFF'}`, '#fde047');
  });

  document.getElementById('toggle-audio')!.addEventListener('click', cycleAudioStyle);
  document.getElementById('pause-toggle-audio')!.addEventListener('click', cycleAudioStyle);
  document.getElementById('btn-audio')!.addEventListener('click', cycleAudioStyle);

  document.getElementById('btn-map')!.addEventListener('click', openMap);
  document.getElementById('btn-amiga-map')!.addEventListener('click', openMap);
  document.getElementById('btn-pause-map')!.addEventListener('click', openMap);
  document.getElementById('btn-map-close')!.addEventListener('click', closeMap);
  document.getElementById('btn-ask-hint')!.addEventListener('click', () => {
    showHintInMap = true;
    updateMapModalContents();
  });

  const openPause = () => {
    if (engine.phase === 'playing') {
      showMapModal = false;
      engine.phase = 'paused';
      syncOverlays();
    } else if (engine.phase === 'paused') {
      showMapModal = false;
      engine.phase = 'playing';
      syncOverlays();
    }
  };
  document.getElementById('btn-pause')!.addEventListener('click', openPause);
  document.getElementById('btn-amiga-pause')!.addEventListener('click', openPause);
  document.getElementById('btn-resume')!.addEventListener('click', openPause);
  document.getElementById('btn-toggle-touch')!.addEventListener('click', () => {
    touchControlsEnabled = !touchControlsEnabled;
    syncSettingsLabels();
  });
  document.getElementById('btn-toggle-music')!.addEventListener('click', () => {
    audio.unlock();
    audio.setMusicEnabled(!audio.musicEnabled);
    syncSettingsLabels();
  });

  // Interactive hover & tap room inspector on Pirate Island Chart!
  const mapCanvasEl = document.getElementById('map-canvas') as HTMLCanvasElement;
  const handleMapPointer = (e: PointerEvent) => {
    if (!showMapModal) return;
    const hit = hitTestIslandMapRoom(mapCanvasEl, e.clientX, e.clientY, engine);
    if (hit !== null && hit !== inspectedMapRoom) {
      inspectedMapRoom = hit;
      updateMapModalContents();
    }
  };
  mapCanvasEl.addEventListener('pointermove', handleMapPointer);
  mapCanvasEl.addEventListener('pointerdown', handleMapPointer);

  // Suspend audio cleanly when tab is hidden or phone screen locks!
  document.addEventListener('visibilitychange', () => {
    audio.setSuspendedByVisibility(document.hidden);
  });
  document.getElementById('btn-restart')!.addEventListener('click', () => {
    showMapModal = false;
    engine.startNewGame(selectedMode);
    syncOverlays();
  });
  document.getElementById('btn-to-title')!.addEventListener('click', () => {
    showMapModal = false;
    engine.enterTitleAttract();
    syncOverlays();
  });

  document.getElementById('btn-msg-close')!.addEventListener('click', () => {
    if (engine.phase === 'victory' && engine.victoryComplete) {
      engine.startNewGame(selectedMode);
    } else {
      engine.dismissMessage();
    }
    syncOverlays();
  });

  btnRetryCheckpoint.addEventListener('click', () => {
    engine.hearts = engine.maxHearts;
    engine.oxygen = 1;
    engine.dyingTimer = 0;
    engine.invulnTimer = 2.0;
    engine.phase = 'playing';
    engine.enterRoom(engine.safeRoom, engine.safeX, engine.safeY, false);
    syncOverlays();
  });
  document.getElementById('btn-gameover-new')!.addEventListener('click', () => {
    engine.startNewGame(selectedMode);
    syncOverlays();
  });
  document.getElementById('btn-gameover-title')!.addEventListener('click', () => {
    engine.enterTitleAttract();
    syncOverlays();
  });

  // Keyboard bindings with zero-miss press latching & full 1989 cheat code support
  let recentTyped = '';
  window.addEventListener('keydown', (e) => {
    audio.unlock();
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Tab'].includes(e.code)) {
      e.preventDefault();
    }
    keys.add(e.code);

    if (!e.repeat) {
      // Feed cheat detector BEFORE KeyP so EGGONASPRING never accidentally pauses!
      const wasEggonas = recentTyped.endsWith('EGGONAS');
      if (e.key.length === 1 && /^[a-zA-Z]$/.test(e.key)) {
        recentTyped = (recentTyped + e.key.toUpperCase()).slice(-16);
      }
      engine.handleKeyTyped(e.key);

      if (e.code === 'Tab') {
        cycleVisualStyle();
        return;
      }
      if (e.code === 'Escape' || (e.code === 'KeyP' && !wasEggonas)) {
        if (showMapModal) closeMap();
        else if (engine.phase === 'message') {
          engine.dismissMessage();
          syncOverlays();
        } else if (engine.phase === 'playing' || engine.phase === 'paused') openPause();
        return;
      }
      if (e.code === 'KeyM' && (engine.phase === 'playing' || showMapModal)) {
        if (showMapModal) closeMap();
        else openMap();
        return;
      }
      if (e.code === 'Digit1') engine.selectInventorySlot(0);
      if (e.code === 'Digit2') engine.selectInventorySlot(1);
      if (e.code === 'Digit3') engine.selectInventorySlot(2);

      // Pause-screen cheat room warp when EGGSONLEGS is enabled (matches Amiga $01CDE!)
      if (engine.phase === 'paused' && engine.cheats.godWarp) {
        if (e.code === 'ArrowLeft') engine.warpDirection(-1, 0);
        if (e.code === 'ArrowRight') engine.warpDirection(1, 0);
        if (e.code === 'ArrowUp') engine.warpDirection(0, 1);
        if (e.code === 'ArrowDown') engine.warpDirection(0, -1);
      }

      if (engine.phase === 'title' && (e.code === 'Space' || e.code === 'Enter')) {
        engine.startNewGame(selectedMode);
        syncOverlays();
        return;
      }

      // Latch rising edges so even <16ms rapid taps are ALWAYS processed on the next 50Hz step!
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'KeyZ') {
        latched.jump = true;
      }
      if (
        e.code === 'KeyE' ||
        e.code === 'Enter' ||
        e.code === 'ShiftLeft' ||
        e.code === 'ShiftRight' ||
        e.code === 'KeyF'
      ) {
        latched.action = true;
      }
      if (e.code === 'KeyQ' || e.code === 'KeyX' || e.code === 'KeyC') {
        latched.drop = true;
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  window.addEventListener('blur', () => {
    keys.clear();
    touchInput.left = false;
    touchInput.right = false;
    touchInput.jump = false;
    touchInput.action = false;
    touchInput.drop = false;
    latched.jump = false;
    latched.action = false;
    latched.drop = false;
  });

  // Unified Multi-Touch Thumb-Slide D-Pad (slide thumb seamlessly Left <-> Right without lifting!)
  const dpadEl = document.getElementById('touch-dpad')!;
  const tLeftEl = document.getElementById('t-left')!;
  const tRightEl = document.getElementById('t-right')!;
  let dpadPointerId: number | null = null;

  const updateDpadFromClientX = (clientX: number) => {
    const rect = dpadEl.getBoundingClientRect();
    const mid = rect.left + rect.width / 2;
    const goLeft = clientX < mid;
    touchInput.left = goLeft;
    touchInput.right = !goLeft;
    tLeftEl.classList.toggle('pressed', goLeft);
    tRightEl.classList.toggle('pressed', !goLeft);
  };

  const clearDpad = () => {
    dpadPointerId = null;
    touchInput.left = false;
    touchInput.right = false;
    tLeftEl.classList.remove('pressed');
    tRightEl.classList.remove('pressed');
  };

  dpadEl.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    audio.unlock();
    dpadPointerId = e.pointerId;
    dpadEl.setPointerCapture(e.pointerId);
    updateDpadFromClientX(e.clientX);
  });
  dpadEl.addEventListener('pointermove', (e) => {
    if (dpadPointerId !== e.pointerId) return;
    e.preventDefault();
    updateDpadFromClientX(e.clientX);
  });
  dpadEl.addEventListener('pointerup', (e) => {
    if (dpadPointerId !== e.pointerId) return;
    e.preventDefault();
    clearDpad();
  });
  dpadEl.addEventListener('pointercancel', clearDpad);

  // Ergonomic Action / Drop / Jump Touch Controls (with latched press guarantee!)
  const bindTouchBtn = (id: string, field: keyof InputState) => {
    const el = document.getElementById(id)!;
    const set = (v: boolean) => {
      touchInput[field] = v;
      el.classList.toggle('pressed', v);
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      audio.unlock();
      el.setPointerCapture(e.pointerId);
      set(true);
      if (field === 'jump') latched.jump = true;
      if (field === 'action') latched.action = true;
      if (field === 'drop') latched.drop = true;
    });
    el.addEventListener('pointerup', (e) => {
      e.preventDefault();
      set(false);
    });
    el.addEventListener('pointercancel', () => set(false));
  };

  bindTouchBtn('t-jump', 'jump');
  bindTouchBtn('t-act', 'action');
  bindTouchBtn('t-drop', 'drop');

  // Debug / verification hook
  (window as unknown as Record<string, unknown>).__DIZZY__ = {
    engine,
    renderer,
    audio,
    cycleVisualStyle,
    openMap,
    closeMap,
    setTouchControls: (v: boolean) => {
      touchControlsEnabled = v;
      syncSettingsLabels();
    },
  };

  syncSettingsLabels();
  syncOverlays();

  // Fixed-timestep 50Hz simulation + smooth 60/120fps interpolated rendering loop!
  let lastTs = performance.now();
  let accum = 0;

  function frame(now: number): void {
    const dt = Math.min(0.1, (now - lastTs) / 1000);
    lastTs = now;
    accum += dt;

    const liveInput = getMergedInput();
    while (accum >= FIXED_DT) {
      const stepInput: InputState = {
        ...liveInput,
        jump: liveInput.jump || latched.jump,
        action: liveInput.action || latched.action,
        drop: liveInput.drop || latched.drop,
      };
      latched.jump = false;
      latched.action = false;
      latched.drop = false;
      engine.step(stepInput);
      accum -= FIXED_DT;
    }

    while (engine.soundQueue.length > 0) {
      const ev = engine.soundQueue.shift()!;
      audio.playSfx(ev.type);
      if (touchControlsEnabled && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        if (ev.type === 'coin' || ev.type === 'pickup') navigator.vibrate?.(10);
        else if (ev.type === 'puzzle' || ev.type === 'explosion') navigator.vibrate?.([16, 24, 16]);
        else if (ev.type === 'hurt' || ev.type === 'die') navigator.vibrate?.(45);
      }
    }

    const alpha = accum / FIXED_DT;
    renderer.render(ctx, engine, alpha);
    syncHudAndOverlays();

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error('Failed to boot Treasure Island Dizzy HD:', err);
  const app = document.getElementById('app');
  if (app) {
    app.innerHTML = `<div style="padding:32px;color:#fecdd3;font-family:sans-serif;">
      <h2>Failed to load game assets</h2><pre>${String(err)}</pre></div>`;
  }
});
