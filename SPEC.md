# Breakout Hardcore — Design Specification

## Overview

A harder, high-tension tactical Breakout variant built as a standalone web application. Instead of sequential board levels, players configure each run upfront using difficulty presets, speed/resistance dials, and hazard toggles, competing to **Clear the Board** while outpacing dynamic resistance mechanics.

## Tech Stack

- **Runtime / Build**: TypeScript + Vite + HTML5 Canvas (2D)
- **Audio**: Procedural Web Audio API synthesizer (zero external audio asset dependencies)
- **Persistence**: `localStorage` for top high-score runs (score, multiplier, clear time, settings summary)

## Core Gameplay Loop

- **Goal**: **Clear the Board** — destroy every active brick on the playfield to win.
- **Lives**: Configurable starting lives (default 3). Dropping the ball below the playfield costs one life; remaining bricks, current speed, and score persist while the ball resets onto the paddle for the next serve.
- **Ball Physics**:
  - Fixed-timestep simulation (1/240s substeps, matching the crisp feel of the original Breakout) decoupled from render frame rate.
  - Ball speed starts at the configured **Starting Speed** and ramps up slightly with each brick hit up to a playable cap.
  - Paddle bounce angle varies cleanly based on hit offset from paddle center, with anti-horizontal-stall clamping.

## Start Screen & Configuration

Players configure a run before launching:

- **Quick Presets**:
  - **Standard** — Moderate speed, low resistance, balanced hazards (1.0x base)
  - **Volatile** — Fast speed, medium-high resistance, all hazards active
  - **Nightmare** — Very fast speed, maximum resistance, 2 lives, all hazards active
- **Custom Dials**:
  - **Starting Speed**: 4 tiers (`Cruise`, `Fast`, `Overdrive`, `Hyper`)
  - **Resistance**: 0–5 slider scaling frequency and intensity of enabled hazards
  - **Lives**: 1–5
- **Individual Hazard Toggles**:
  - Regenerating Bricks (On/Off)
  - Falling Debris (On/Off)
  - Armored & Shifting Bricks (On/Off)
  - Surprise Events: Shark + UFO (On/Off) — adds `0.12 + 0.05 × Resistance` to the score multiplier
- **Live Score Multiplier**: Dynamically calculated from Starting Speed, Resistance, Lives, and enabled hazards, displayed prominently on the start screen and HUD.

## Unexpected Elements & Counterplay

1. **Regenerating Bricks**
   - Destroyed brick cells periodically begin regenerating at a rate scaled by Resistance.
   - **Telegraphing**: A pulsing ghost outline with a radial/border charge-up warns the player for ~2.2 seconds before the brick solidifies.
   - **Fairness Safeguard**: A regenerating brick pauses final materialization if the ball overlaps its cell, preventing unfair trapping.
2. **Falling Debris**
   - Destroyed bricks have a Resistance-scaled chance to release jagged crimson/amber debris shards that fall with gravity and rotation.
   - **Impact**: If a shard hits the paddle, it narrows the paddle (e.g. -16px per hit, down to a safe minimum width of 48px) with sparks, sound, and brief screen-shake.
3. **Armored & Shifting Bricks**
   - **Armored Bricks**: Upper/strategic rows spawn with 2–3 HP, rendered with metallic plating, rivet/bevel highlights, and progressive crack overlays as they take damage.
   - **Shifting Bricks**: Periodically (scaled by Resistance), bricks adjacent to empty horizontal gaps telegraph briefly and slide smoothly into the gap to seal off ball tunnels.
4. **Surprise Events — one slot shared by the Shark and the UFO**
   - A single cooldown fills one surprise slot; each time it fires, a coin flip decides whether a shark or a UFO attacks. Attacks never stack.
   - **Frequency** scales with Resistance: roughly every 46s at R1, 33s at R3, 20s at R5 (the same for both events, and each surprise is an even 50/50 coin flip between shark and UFO).
   - **Shark (from below)**
     - The shark targets the plank's column and telegraphs for 1.4s (R1) down to 0.8s (R5): a dorsal fin races along the waterline to the breach point while brackets close in and a `SHARK` label pulses. The breach column is fixed when the telegraph starts, so the attack is always dodgeable.
     - **Bite by overlap**: a bite fully inside the plank leaves a 70px hole — the plank survives as two pieces for 8 seconds, and the ball, debris, and capsules fall straight through it. A bite that only clips an edge trims the plank by the overlap (never below the 48px minimum). A plank that moved out of the column is missed entirely.
     - **Counterplay**: move out of the column, or catch a Repair Capsule to re-knit the hole immediately; otherwise it re-knits by itself after 8 seconds. A breaching shark also swallows debris and capsules in its column.
   - **UFO (from the side)**
     - The craft slides in from the nearer edge (0.6s) and hovers over the plank's column, then charges its tractor beam for 0.88s (R1) down to 0.60s (R5). The hover column is fixed on arrival, and brackets on the plank row mark the catch zone.
     - **Beam**: if the plank's center is still inside that column when the charge completes, the plank is lifted 70px and held for 3 seconds. Steering still works, but the ball has far less room to fall, and the beam follows the plank.
     - **Cloak**: while approaching and charging, the craft is cloaked — the ball passes straight through it and cannot hurt it, and falling debris never affects it. The beam is therefore decided by the dodge alone.
     - **Counterplay**: steer the plank's center out of the column (the beam then misses and the craft leaves), or hit the hull with the ball once the beam has locked. The first hit only cracks the hull; the second stuns the craft, drops the plank back, awards `250 × multiplier` and knocks out a Repair Capsule.
   - **Fairness**: no surprise in the first 25 seconds of a run, never while the ball is waiting to be served, never while another surprise or an open hole is active, and no warning opens while the ball is descending toward the plank. Losing a life restores a whole plank on the waterline.
5. **Repair Capsules (Counterplay)**
   - Destroying armored or high-value bricks occasionally drops a clearly marked glowing cyan/emerald **Repair Capsule** (`+W`).
   - Catching it restores paddle width (+24px up to default max) and awards bonus points, creating a constant risk-reward decision between dodging debris and catching repairs.

## Controls

- **Mouse**: Pointer position inside/over the canvas directly steers the paddle (clamped to playfield walls).
- **Keyboard**: `A` / `D` or `Left` / `Right` arrow keys move the paddle smoothly.
- **Serve / Start**: `Click`, `Space`, or `Enter`.
- **Pause / Resume**: `P` or `Esc`.
- **Mute Audio**: `M` (plus HUD mute button).

## Visual & Audio Direction

- **Aesthetic**: **Tactical Neon Arcade** — deep obsidian/slate playfield with subtle tactical grid lines, crisp glowing brick palette, distinct metallic armor & crack lines, pulsing ghost-outline regen telegraphs, jagged fiery debris, glowing cyan repair capsules, velocity ball trail, impact particles, and subtle screen-shake.
- **Audio**: Procedural Web Audio API effects for paddle thock, wall tick, brick shatter (pitch-scaled by combo), armor clang, brick shift whoosh, brick regen hum, debris crunch, repair chime, shark warning pulse, shark bite, shark miss, plank re-knit, UFO warning warble, tractor hum, UFO stun zap, life lost, and victory fanfare.
