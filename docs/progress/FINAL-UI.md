# FINAL-UI: orrery galaxy + calmer contrast

Agent: FINAL-UI. Owns `frontend/**` (including `src/three`). No git commands were run. Props, routes, behaviour, data flow and the
existing tests are unchanged (`<OpportunityGalaxy items selectedId onSelect filterType>`).

## Part 1: the galaxy (`src/three`)
The low-res render target, the Bayer dither / dot-mask pass and the glyph-per-type nodes are gone (`pixel.ts`, `pixelContext.ts`,
`pixel.test.ts`, `Rings.tsx` deleted). New look: a clean white orrery on near-black (`#070707`).

- **Centre orb** (`Core.tsx`): sphere with a fresnel rim + a layered additive halo sprite, radius 3x the sphere. Smooth sine pulse
  (+/-6 % scale, +/-10 % glow, 4.6 s). Static in reduced motion.
- **Orbits** (`Orbits.tsx`): six `THREE.LineLoop`s, 256 segments, 1px white, opacity 0.5 (inner) to 0.25 (outer). By deadline: < 3 d, < 7 d,
  < 14 d, < 30 d, < 60 d, rolling / 60+ (outermost; expired items also go out there so they are not shown as urgent). Planes are tilted
  ~60 degrees from the screen plane, each one 3-7 degrees off the shared tilt and roll, so the system reads as 3D. The orbit of the selected orb brightens.
- **Orbs** (`Nodes.tsx`, `shaders.ts`): one `InstancedMesh`, one draw call. Position is computed in the vertex shader from
  `(phase, orbit, uTime)`, so animation costs no CPU and no buffer uploads. Start angle = `hash(id)`. Angular speed = K / sqrt(radius), inner orbit
  40 s per revolution (outermost ~73 s). Size and brightness = match score. Due in < 3 days = small red `#D71921` core dot (a premultiplied
  blend lets the dot and ring replace the glow instead of adding to it).
- **One position function** (`layout.ts: orbitPosition / layoutPosition`). The vertex shader's `orbitPos` (text exported as `ORBIT_POS_GLSL`) is a
  transcription fed by `orbitUniforms()`. `layout.test.ts` extracts that GLSL, turns it into JS, runs it on the same uniform tables and checks it equals the
  CPU function for 400 random (orbit, phase, time) triples. Orbit line vertices and the camera glide use the same function.
- **Picking** (`picking.ts`): projects the orbs using the same function at the same scene time (`sim.time` is the value uploaded as `uTime`). Runs on pointer
  move (+ a 150 ms refresh while the pointer rests), skips orbs hidden behind the centre orb. 77 us per call at 300 orbs (node).
- **Time**: hover eases the time scale to 0.15; selection eases it to 0 and the camera glides to where the orb will be at rest; clearing resumes. Verified in the
  browser: hover 0.15-ish (still easing at software-GL frame rates), selected 0.000, after Esc back to ~0.9 and rising.
- **Hover / selection**: hovered orb grows (smooth, +70 %); tooltip (square, 1px border, mono) follows the orb, flips / clamps inside the canvas, and carries the
  type glyph (diamond / circle / square / triangle) + label. Selected = blinking red ring (0.9 s) + pinned tooltip. Legend and type filter unchanged (filter dims other types).
- **Bloom** is back (`@react-three/postprocessing`, intensity 0.6, threshold 0.78, mipmapBlur). **Tiers**: 2 = bloom + dpr 1.5; 1 = no bloom, the shaders
  draw extra additive glow, dpr 1; 0 = static (`frameloop="demand"`). Same watchdog as before (two 1.5 s windows < 38 fps, never steps back up).
- **Cap** (`select.ts`): top 250 by score + items due within 7 days (best score first) up to 300. `OpportunityGalaxy` applies it itself. HomePage fetches
  two score pages (API max 200 per page) + a "due in 7 days" page and shows **"TOP 300 OF 1498"** (real numbers, 1498 in the 1500-item stress mock).
- **Starfield**: 360 tiny grey static stars, ~10 % twinkle slowly. **Camera**: no auto-rotation; a few degrees of azimuth / elevation drift when idle (paused on hover
  / selection). Wheel zoom limits, drag orbit and double-click reset kept. The fit distance is computed from the real projected orbits (`fit.ts`), so the near
  side of the outer orbit is not clipped at 1440 or 375.
- **No WebGL / scene error / reduced motion** (`GalaxyFallback.tsx`): SVG with the same six orbits and orbs (top-down, concentric: a squash-free way to
  keep circular orbs). Where motion is allowed each orbit `<g>` rotates with a CSS animation (period = 2 PI / speed, so inner orbits are faster). Reduced motion:
  no animation. WebGL + reduced motion: static layout (time 0, start angles), no pulse, `frameloop="demand"`.
- Kept: lazy loading, idle-load (`useIdleReady`), `frameloop` `always` only when visible + motion allowed + tab active (checked: scrolled away = `demand`,
  scrolled back = `always`), props API, error boundary.
- Diagnostics (on the `<canvas>` / wrapper): `data-galaxy-quality`, `-frameloop`, `-orbs`, `-fps`, `-calls` (draw calls per frame incl. Bloom passes), `-timescale`.
  Dev builds only: `?galaxyq=0|1|2` pins the tier, `window.__galaxy` exposes project / time / hover for scripts.
- Mock-only stress switch: `?mockn=N` in mock mode pads the dataset to N items (`api/mocks.ts`).

## Part 2: calmer contrast (`styles/index.css` + components)
- **Dark**: page `#0a0a0a`, panel `#101010`, raised `#161616`, border `#262626`, strong `#3a3a3a`, text `#e8e8e8` / `#a0a0a0` / `#8a8a8a`, big numerals `#f2f2f2`
  (`text-display`), dot grid 3.5 %. **Light**: page `#f3f3f1`, panel `#fafaf8`, border `#d4d4d0`, text `#1a1a1a` / `#555` / **`#686868`**.
  Deviation: you asked for `#6e6e6e`; that is only 4.3:1 on the raised `#ededea`, so muted is `#686868` (4.75:1 there, 5.0:1 on the page).
- No pure `#fff` / `#000` anywhere in the app: Tailwind's `white` / `black` are remapped to `#f5f5f5` / `#0a0a0a` (`text-white` on the red badge is 4.76:1, `#e8e8e8` would be 4.2).
- Hover is a soft invert (`flip` and `hover:bg-fg hover:text-bg` resolve to `#e8e8e8` / `#0a0a0a` in dark, `#1a1a1a` / `#f3f3f1` in light). APPLY = `#e8e8e8` fill, `#0a0a0a` text.
- Weights: `font-bold` -> `font-medium` everywhere (Space Mono ships 400 / 700, so medium renders as regular), headings 500. Doto 600; Doto at <= 20px gets
  `dm-sm` (850) because thin dots wash out in the light theme (checked zoomed). Letter-spacing: caps 0.14em -> 0.07em, buttons 0.1 -> 0.05em, long labels 0.12 -> 0.06em.
- `CountUp` no longer forces Space Mono (stat numbers and the hero total are Doto now).
- **Hero**: copy card bottom-left at 70 % black with a 1px border, filters bottom-right; at 375px the copy and filters stack under the canvas. Orbs are always at the
  canvas centre, the card never overlaps the centre orb at 1440 or 375 (checked in screenshots).
- Panels: `panel` = raised-from-page surface (`#101010` on `#0a0a0a`), `panel-2` = `#161616`.

## Contrast verification
- `src/styles/contrast.test.ts` (new, runs in `npm run test`): parses the real CSS and checks every text token on page / panel / raised in dark, light and both
  hover-invert sets (>= 4.5:1), no pure white / black, palette values, on-red text.
- DOM audit (puppeteer-core + Edge, outside the repo): blends every visible text node with its real ancestors' backgrounds, alpha and opacity included; also input
  values and placeholders. Pages: `/`, feed, tracker, timeline (strip + month), profile, sources, 404, drawer (top + scrolled), command palette. **0 failures in all four
  combinations** (1440 / 375 x dark / light, ~2650 text nodes each). Self-test: it flags 3/3 injected bad pairs and none of the good one. Disabled controls are exempt.
- Lowest pair: light `#686868` on raised `#ededea` 4.75:1; dark `#8a8a8a` on raised `#161616` 5.24:1.
- Borders are decorative (`#262626` on `#0a0a0a` is ~1.3:1, strong `#3a3a3a` ~1.7:1), as you specified. The old rule "control borders >= 3:1" no longer holds;
  controls are identified by their text and the focus ring (2px `#e8e8e8`).

## Numbers
- `npx tsc --noEmit` clean. `npm run test`: **77/77** (was 74: removed 18 pixel tests, `layout.test.ts` rewritten, new `select.test.ts`, new `contrast.test.ts`). `npm run build` OK.
- Lighthouse 12, dashboard, mock production build, Edge headless, desktop preset, 3 runs: **performance 99 / 99 / 100, accessibility 100, best-practices 100**; LCP 0.7-0.8 s,
  TBT 60-70 ms, CLS 0.001. (A first set of runs hit a stale old build on port 4173 that is not mine; discarded, the served bundle hash was checked on the rerun.)
  Mobile preset not run.
- Galaxy bundle (lazy, loads after idle): 945 kB / 248 kB gzip (was ~686 / ~175; +Bloom). `chunkSizeWarningLimit` raised to 1000. Main bundle unchanged.
- 300 orbs, software GL (SwiftShader, no GPU), 1440 wide: main-thread time per frame 1.1-2.1 ms (rAF callback time: scene logic + GL command submission), 10 draw calls
  without Bloom (stars 1, orbits 6, sphere 1, halo 1, orbs 1) and 27 with Bloom's passes, picking 77 us.
- **Could not measure on a real GPU.** The only WebGL here is SwiftShader (2-7 fps, which also trips the quality watchdog, so tiers were pinned with `?galaxyq`).
  Per-frame GPU cost is one instanced draw of 300 small quads plus a mip-chain Bloom at dpr <= 1.5; expected to be smooth, but unverified. Use `data-galaxy-fps` on a real machine.

## Screenshots reviewed (headless Edge, scratchpad `shots/`, not committed; processes closed)
Dashboard: default, hover, selected (drawer open), filter = hackathon, 1440 dark (+ light default / selected, 375 dark default / hover, no-WebGL SVG at 1440 and 375,
WebGL + reduced motion). Feed, Tracker, Timeline (strip + month), Profile, Sources, drawer, in dark and light at 1440 and 375.
Things the review changed: orbs were too big and merged into blobs (size -40 %); the near side of the outer orbit was clipped (numeric camera fit);
small Doto was washed out in the light theme (heavier `dm-sm`); the 2D fallback caption sat under the hero card (centred, padded SVG); the total in the hero
rendered in Space Mono (`CountUp`); the selected-orb camera was too close (13 -> 17).

## Not done / notes
- Real-GPU frame rate, mobile Lighthouse, and a real-device check of the 375px galaxy touch behaviour are unverified.
- The 2D fallback is a flat top-down map (circular orbits), not a tilted one, so the CSS-rotated orbs stay round.
- Orbs on the same orbit can overlap when phases collide (hash start angles); at 300 orbs it is occasional, not a blob.
- `docs/progress/NOTHING-3D.md` and `NOTHING-UI.md` describe the old skin (pixel pass, `#000` / `#fff` palette).
- Leftover processes: I stopped my dev server (5173) and preview (4291). Two stale Vite preview processes that are not mine remain (ports 4173 and 4180, old builds). The
  Edge instances from my scripts were closed by puppeteer; I could not tell them apart from your own Edge windows in the process list.

## Requests
- **Owner / CLAUDE.md**: the "UI direction" section still lists `#000` / `#fff` / `#111...#ccc`, "no glow", "Doto 800" and the pixel / dither galaxy. Suggested replacement:
  tokens above, galaxy = orrery with Bloom (glow is allowed inside the galaxy canvas only), `frontend/src/three` described as in Part 1.

## How to run
`cd frontend; npm run dev:mock` (or `npm run dev` with the backend). Stress: `http://localhost:5173/?mockn=1500&galaxyq=2`. Tests: `npm run test`.
