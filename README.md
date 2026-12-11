# Breakout // Hardcore

A tactical, harder Breakout variant with configurable starting speed, resistance level, and unexpected elements instead of sequential board levels.

## Run locally

```powershell
cd e:\apps\breakout\hardcore
npm install
npm run dev
```

Then open the local URL printed by Vite (default `http://localhost:5173`).

## Build for production

```powershell
npm run build
npm run preview
```

## Run tests

```powershell
npm test
```

## Controls

- **Move Paddle**: Mouse cursor (over playfield) or `A` / `D` / `←` / `→`
- **Serve Ball**: `Click`, `Space`, or `Enter`
- **Pause / Resume**: `P` or `Esc`
- **Toggle Sound**: `M`

![Hardcore](hardcore.png)

## Design Spec

See [SPEC.md](SPEC.md) for the full design specification.
