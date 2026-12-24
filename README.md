# Treasure Island Dizzy — 2026 HD Storybook Remaster

A faithful 2026 High-Definition web & mobile remaster of the classic 1989 Commodore Amiga adventure **Treasure Island Dizzy** (Oliver Twins / Codemasters), built directly from a full 68000 binary reverse-engineering of the original Amiga disk image (`Treasure Island Dizzy.adf`).

## Highlights

- **100% Authentic 68000 World & Logic**: Every room layout (61 playable island rooms / 66 original screens), 1-bit pixel collision mask, 30 gold coins (including hidden coins and wasp-dropped coins), 23 key items, 63 dynamic objects, 18 puzzle triggers, 14 signposts, 32 scrolls, Abyssal Trench 8-bit wraparound (`$11 → $F1`), Official Pogo Place launch (`$30 → $50 → $70`), and all 3 secret 1989 Amiga cheats (`EGGSONLEGS`, `EGGONASPRING`, `ICANFLY`).
- **2026 Hand-Painted Storybook Graphics + Instant 1989 Amiga Toggle (`Tab`)**:
  - Hand-painted British storybook cartoon artwork for Dizzy (8 expressive poses), swaying palms, thatched huts, pirate chests, critters (Anglerfish, Crabs, Jellyfish, Turtles, Wasps, Rolling Temple Boulder, Shopkeeper, Motorboat), parallax biome backdrops, sunlit sand, sculpted boulders, ancient temple masonry, and glowing altar sunbeams.
  - Press **`Tab`** (or tap **HD / 1989**) anytime to switch instantaneously to pixel-accurate 1989 Amiga 16-color graphics with optional CRT scanlines.
- **Dual-Mode BP SoundMon V2 Audio Engine**: Parses Allister Brimble's original 1989 `DIZZYMUSIC2.bp` module directly in the browser, playable as either a **2026 HD Stereo Tropical Remaster** or **Authentic 1989 4-Channel Amiga Paula** playback (including original `ST-06:THUNDER` and `ST-06:BUBBLE` PCM samples).
- **Modern 2026 & Classic 1989 Gameplay Modes**:
  - **Modern 2026** (default): 3 Hearts, Room Checkpoints, Smart 3-Slot Selectable Satchel (with underwater Snorkel drop-guard), Coyote Time & Jump Buffering, Interactive Fog-of-War Island Map & Pirate Compass Hints, and automatic `localStorage` Save/Continue.
  - **Classic 1989**: Original 1-Life rules and authentic FIFO inventory queue.
- **Desktop, Gamepad & Mobile Phone Ready**: Full responsive layouts for Desktop (`16:10`), Mobile Portrait (docked 2-row teakwood HUD + handheld thumb deck), and Mobile Landscape (side-gutter touch controls with zero playfield overlap).

## Controls

| Action | Keyboard | Mobile / Touch |
|---|---|---|
| Move Left / Right | `←` `→` or `A` `D` | `◀` `▶` |
| Jump / Swim | `Space`, `↑`, `W`, `Z` | `JUMP` |
| Pick Up / Read Sign / Talk | `E`, `Enter`, `Shift`, `F` | `ACT` |
| Drop / Use Selected Item | `Q`, `X`, `C`, `↓`, `S` | `DROP` |
| Select Satchel Slot | `1` `2` `3` (or click slot) | Tap slot (tap again to drop) |
| Island Map & Compass Hint | `M` | `Map` button |
| Toggle 2026 HD / 1989 Amiga | `Tab` | `HD` / `1989` button |
| Pause / Settings | `Esc` or `P` | `Menu` button |

## Local Development

```bash
npm install
npm run dev      # Start Vite dev server at http://localhost:5173
npm test         # Run 68000 physics, puzzle, wraparound & victory unit tests
npm run build    # Type-check & build production bundle into dist/
```
