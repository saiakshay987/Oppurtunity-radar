# 3D restyle agent: "Nothing OS" dot-matrix galaxy

Scope: `frontend/src/three/**` and this file only. No git commands. `lib/theme.ts` is not imported anywhere in `three/`
(palette, fonts and glyph shapes live in `three/constants.ts`). The public props of `<OpportunityGalaxy>` are unchanged.

## Status
- **Done:** all 10 items of the brief. `npx tsc --noEmit` has no errors in `src/three` (the three remaining project errors are
  `TYPE_STYLE` imports in `CommandPalette` / `ProfilePage` / `SourcesPage`, from the UI agent's in-flight re-skin).
  `npx vitest run src/three`: 23/23 pass (5 layout, 18 new in `pixel.test.ts`).
- **Not measured:** real-GPU frame rate. The only WebGL here was software (SwiftShader in headless Edge), which also trips the
  quality watchdog, so I pinned tiers with `?galaxyq=` for the screenshots. By design the scene is cheaper than before (see Performance).
- **Not verified visually:** the Doto face. It is not loaded in the isolated demo page I used, so the tooltip countdown rendered in the
  mono fallback. The font stack is `"Doto", "Space Mono", "JetBrains Mono", monospace`, so it switches to Doto once the UI agent's `@fontsource` CSS is on the page.
- I removed the throw-away demo page (`demo.html`/`demo.tsx`) after verifying, as the polish pass had done before. To look at the galaxy use the real Home page.

## What changed (by brief item)
1. **Low-res render + nearest upscale.** The scene renders into a `WebGLRenderTarget` of ~canvas/3 (`PIXEL_SIZE = 3`), never narrower than
   160 art pixels. A fullscreen pass reads it with `texelFetch` (nearest). The cell size is an **integer number of device pixels**
   (`pixel.ts: computeGrid`), so art pixels never straddle device pixels, also at DPR 1.5 / 2. At 1440 px the target is 472x146, at 375 px it is 175x219 (2 px cells).
   Opaque pixel art with a depth buffer on the target, so near glyphs occlude far ones.
2. **Bloom is gone.** `shaders.ts: POST_FRAG` does a Bayer 4x4 ordered dither of the luminance to black / mid grey (`#7a7a7a`) / white
   (`TWO_TONE` in constants turns the mid grey off). Where cells are >= 3 device px the art pixels are drawn as round dots (`DOT_MASK_MIN_CELL`).
   The only colour that survives is the exact red `#D71921` (detected by chroma in the post pass).
3. **Shape per type, one instanced draw call:** hackathon = diamond, internship = filled circle, job = square, event = triangle
   (`TYPE_SHAPE`). The fragment shader draws them on the pixel grid (tie-free integer tests, mirrored in `pixel.ts: shapeContains`).
   Match score = luminance (dithered) + size; urgency = orbit radius, as before.
4. **Colour rules:** nodes are white/grey only. Hover inverts: black glyph on a white plate with chamfered corners. Selected = red ring that
   blinks in steps (0.9 s cycle, on for 62 %). Due in 0..3 days = red centre dot. The tooltip is a square 1px white-bordered black box, mono small-caps labels,
   countdown in `FONT_DOT` (Doto, else mono). No glass, blur, shadow. Red is only a small square marker beside the countdown, never red text (contrast rule in CLAUDE.md).
5. **Core:** a dithered sphere (Lambert shading, dithered by the post pass) with three dotted rings; the pulse runs in stepped keyframes
   (sphere grows one pixel at the peak, the bright ring hops outward one ring per step, rings spin in steps). Orbits are single-pixel
   dotted lines (inner/outer edge and rolling band); the 3 / 14 / 45-day guides are dashed pixel circles.
6. **Starfield:** 520 single-pixel dots (white or grey); ~14 % blink on/off in steps. Time-frozen stars when still.
7. **Intro:** nodes jump out of the core in 6 radial waves, each node in 4 `steps()` jumps (`INTRO_WAVES`, `INTRO_STEPS`, 2.2 s). Camera glides stay smooth;
   when one ends the camera does a 4-step quantised snap (`SETTLE_STEPS`, +3 % / -2.2 % / +1.2 % / 0 of the distance, 70 ms apart), skipped on user input and in reduced motion.
8. **No-WebGL fallback:** black with a 12 px dot grid, the same art-pixel grid (canvas at 1/3 res, `image-rendering: pixelated`), the same glyphs
   (shared `shapeContains`), Bayer-dithered greys, dotted guide circles, a dithered core, red centre dots / red selection ring. Caption and
   reset button are square, 1px border, mono. Vignette is pure black.
9. **Performance kept.** Instancing (one draw call), uniform-only hover/select/filter/intro (zero buffer uploads), CPU picking (now using the same
   half-size formula as the vertex shader), `frameloop="demand"` when hidden / off-screen / still, lazy chunk + idle load untouched (the idle load lives in `HomePage`/`useIdleReady`).
   **Quality tiers** (checked by the same two 1.5 s windows < 38 fps rule, never steps back up):
   | tier | what it is |
   |---|---|
   | 2 | dithered pixel pass, art pixel = 3 css px, dpr up to 2 |
   | 1 | the same pass on a smaller target (art pixel x 1.6, ~5 css px), dpr 1 |
   | 0 | static: `frameloop="demand"`, no idle animation / blinking / auto-rotate, instant camera moves; the (cheap) pixel pass stays |
   Reduced motion = the tier-0 behaviour from the start (static layout, no intro, no blinking, ring always on).
10. **Tests:** `pixel.test.ts` covers the shape-per-type mapping (incl. that the shader implements the same four ids), glyph pixel rows, palette rules
   (only greys + one red), grid size / 160 px minimum / DPR, Bayer thresholds + dither, node radius, urgent flag, orbit points.

## Screenshots (headless Edge + SwiftShader, 1440 and 375 wide, all reviewed; browser sessions are closed)
- *Default:* black field, sparse white stars, dotted + dashed orbits, a dithered grey core, glyph nodes that read as diamonds / circles / squares /
  triangles in grey and white. Chunky 3 px dots at 1440, 2 px cells at 375.
- *Hover:* node becomes a white plate with a black glyph; square 1px mono tooltip (type glyph + label, `MATCH n`, title, org, `CLOSES IN 13D 9H`). On a phone the tooltip clamps inside the canvas or sits above the node.
- *Selected:* camera glides in, red pixel ring (blinks), core behind it as a big dithered sphere.
- *Filter = hackathon:* other types shrink and fade to sparse grey speckle (stepped fade), diamonds stay.
- *No WebGL (`--disable-3d-apis`):* dot grid, glyphs, dithered core, dotted guides, red selection ring, mono caption.
- Also checked: tiers 1 and 0 (`data-galaxy-quality`, `data-galaxy-frameloop=demand` at tier 0 and with reduced motion), 1500 synthetic nodes (a solid mass, as expected; the app loads 200), mid-intro frames. No console errors or shader warnings.

## How to run / diagnose
- Normal app: Home page. Tests: `cd frontend; npx vitest run src/three`.
- Dev builds only (`import.meta.env.DEV`, tree-shaken from production): `?galaxyq=0|1|2` on any page that shows the galaxy pins the quality tier.
- The canvas wrapper has `data-galaxy-quality` and `data-galaxy-frameloop`; the `<canvas>` has `data-galaxy-rt="472x146@3"` (art pixels @ device px per art pixel).

## Files (all under `frontend/src/three/`)
`constants.ts` palette, fonts, pixel/shape/node constants · `pixel.ts` grid, shape, node-radius and dither maths (+ `pixel.test.ts`) ·
`pixelContext.ts` shared uniforms/grid · `GalaxyCanvas.tsx` Canvas + low-res target + dither pass + tiers · `GalaxyScene.tsx` camera, picking,
auto-rotate, stepped settle · `Nodes.tsx` the InstancedMesh · `Core.tsx` · `Rings.tsx` · `Starfield.tsx` · `HoverTooltip.tsx` · `TypeGlyph.tsx` ·
`GalaxyFallback.tsx` · `OpportunityGalaxy.tsx` wrapper · `shaders.ts` · `picking.ts` · `format.ts` · `layout.ts` (+ `urgent` flag) · `env.ts` · `anim.ts` · `ErrorBoundary.tsx`.
Deleted: `SelectionRing.tsx` (the ring is now drawn by the node shader), `FadeSlots` in `anim.ts`.

## Deps added
None.

## Requests / notes for the UI agent
- **Legend glyphs:** `import { TypeGlyph, ShapeGlyph, TYPE_SHAPE } from "@/three"` gives the exact shapes the scene draws (inline SVG, `currentColor`, no three.js in the main bundle).
  `<TypeGlyph type="hackathon" size={12} />` etc. Use it for the filter chips / a legend so chips match the scene. I did not put a legend inside the galaxy to avoid colliding with the Home overlay.
- **Home fallback gradient:** `HomePage.tsx` has its own `GalaxyFallback` (violet/cyan radial gradients) shown while the 3D chunk loads. Swap it for black with a dot grid, or import `GALAXY_BACKDROP` from `@/three/GalaxyFallback` (black + 12 px dot grid).
- **White theme:** the galaxy is always black with white dots. If the white theme should invert it, a CSS `filter: invert(1)` on the container would turn the red ring cyan; use `invert(1) hue-rotate(180deg)` to keep red.
  The "desaturate the canvas" filter mentioned in CLAUDE.md is no longer needed (the canvas has no colour besides red) and `grayscale()` would not hurt, but would dull the red.
- **Home overlay:** the wrapper now draws a 1px `#333` square border (`border-[#333]`); `HomePage` already strips it with `[&>div]:border-0` and `rounded-none`, which still works.
- **Fonts:** the tooltip countdown uses `font-family: "Doto"` and labels `"Space Mono"`; make sure those families are registered by the `@fontsource` imports (names as published by `@fontsource`).
- Leftover processes: all four headless-Edge debug ports I used are closed and the dev server I started on port 5199 was stopped by PID. I could not enumerate any leftover Edge child processes (the process listing command was blocked), so check Task Manager for stray `msedge.exe` if memory looks high.
