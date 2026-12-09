# Agent D — 3D (opportunity galaxy)

## Scope (from CLAUDE.md)
- Owns ALL 3D code in `frontend/src/three/`.
- The 3D "opportunity galaxy": three + @react-three/fiber + @react-three/drei + @react-three/postprocessing.
- 3D must lazy-load and degrade to a 2D gradient if WebGL is unavailable. Respect `prefers-reduced-motion`.
- Type colors: hackathon = violet, internship = cyan, job = blue, event = amber; accent violet → cyan.

## Status
- **Done:** everything in the brief. `npx tsc --noEmit` clean; `npm run test` 13/13 pass (5 are mine, `layout.test.ts`).
- **Not done / not measured:** real-GPU frame rate. The only WebGL available here was software (SwiftShader in
  headless Edge), so "60 fps on a laptop iGPU with 1500 nodes" is **by design, not measured** — see Performance.
  Please eyeball it on the real machine with `?n=1500` (see How to run) and tell me if it stutters.
- `@/three` is not yet imported by the app (Agent C wires it), so it is not in `npm run build` output yet.

## Props API (stable)
```ts
import OpportunityGalaxy from "@/three";            // default export, also `{ OpportunityGalaxy }`
interface OpportunityGalaxyProps {
  items: OpportunityWithMatch[];   // memoize it! a new array identity re-computes the layout + re-uploads buffers
  selectedId?: string;             // ring + camera glide to that node; clearing it glides back to the overview
  onSelect(id: string): void;      // called on node click (there is no "deselect" callback)
  filterType?: OppType;            // dims every other type (animated, no rebuild)
}
```
- Fills its parent: renders `relative h-full min-h-64 w-full` with a rounded border. Give the parent a height.
- The wrapper is tiny; the three.js scene is `React.lazy`-split inside it, so a plain static import is fine.
  You can still lazy-load the whole module: `lazy(() => import("@/three"))` works (default export).
- Optional integration (Agent C), already compatible with the existing stub's callers:
  ```tsx
  const OpportunityGalaxy = lazy(() => import("@/three"));
  <Suspense fallback={<div className="h-full min-h-64" />}><OpportunityGalaxy items={items} selectedId={id} onSelect={setId} filterType={type} /></Suspense>
  ```

### What the scene encodes (useful for a legend)
| visual | meaning |
|---|---|
| ring (tilted plane) | hackathon · internship + job (shared ring) · event |
| colour | type: hackathon violet, internship cyan, job blue, event amber (`TYPE_COLORS`) |
| orbit radius | deadline urgency: ≈4 units (due now) → 15 units (60+ days); **rolling** = outer band (17.5–20.7) |
| size + brightness | match score (0–100) |
| glowing core | the user profile |
Faint guide circles on every ring mark 3 / 14 / 45 days. Positions are deterministic per opportunity id (hash), so the
layout is stable across refetches.

### Interaction
hover = node grows + tooltip (title, org, type, score, countdown) · click = camera glides to node + `onSelect(id)` ·
drag = orbit · wheel = zoom (clamped 5..95) · right-drag pan is disabled on purpose · double-click empty space or the
top-right locate button = back to overview · auto-rotate after 2.5 s idle (paused while hovering, while a node is
selected/focused, or with reduced motion).

## How to run
- Isolated demo page (no backend, uses `shared/fixtures`): `cd frontend; npm run dev:mock`, then open
  `http://localhost:5173/src/three/demo.html`. Query params: `?n=40|500|1500|3000` (>40 = deterministic synthetic
  nodes), `&filter=hackathon|internship|job|event`, `&select=<index>`. The page has buttons for the same things and a
  page-rAF fps readout.
- **Temporary route note for Agent C:** `src/three/demo.tsx` also exports `GalaxyDemo`; to see it inside the app shell add
  `<Route path="/galaxy-demo" element={<GalaxyDemo />} />` (import it lazily from `@/three/demo`). Remove before shipping.
- Tests: `cd frontend; npx vitest run src/three` (pure layout maths: determinism, urgency → radius, rolling band, size/brightness).
- Diagnostics: the canvas wrapper div carries `data-galaxy-quality` (2 full · 1 reduced bloom/dpr 1 · 0 no post-processing)
  and `data-galaxy-frameloop` (`always` | `demand`).

## Files (all under `frontend/src/three/`)
`index.ts` public API · `types.ts` props (unchanged) · `OpportunityGalaxy.tsx` wrapper (WebGL2 detect, error boundary,
lazy scene, reset button, vignette) · `GalaxyCanvas.tsx` Canvas + Bloom + quality tier · `GalaxyScene.tsx` camera,
hover/click/picking, auto-rotate, frame watchdog · `Nodes.tsx` the InstancedMesh · `Core.tsx` · `Rings.tsx` ·
`Starfield.tsx` · `SelectionRing.tsx` · `HoverTooltip.tsx` · `GalaxyFallback.tsx` (2D) · `shaders.ts` · `layout.ts` (+test) ·
`picking.ts` · `constants.ts` · `env.ts` · `anim.ts` · `format.ts` · `ErrorBoundary.tsx` · `demo.*`.

## Performance design
- **One draw call for all nodes:** `InstancedMesh` of a 2-triangle quad, billboarded in the vertex shader, glow drawn in the
  fragment shader (no sphere geometry). 1500 nodes = 3k triangles. Instance data (matrix + `aInfo`) is written only when
  `items` changes; `capacity` grows in powers of two so the mesh is rarely re-created.
- **Hover / selection / filter / intro cost zero buffer uploads:** they are uniforms (`uHoverA/B`, `uSelA/B`, `uTypeVis[4]`,
  `uIntro`). `filterType` therefore never rebuilds anything.
- **Picking** is CPU projection of all nodes (≈1.5k × a few multiplies) instead of raycasting the InstancedMesh; raycast is disabled.
- **Pausing:** `frameloop="demand"` when the tab is hidden (`visibilitychange`), the canvas is off-screen
  (`IntersectionObserver`), or reduced motion is on. Animations call `invalidate()` only while unsettled, so a paused
  scene really idles (checked: scrolling the canvas off-screen flips `data-galaxy-frameloop` to `demand`).
- **dpr** capped `[1, 1.5]`; antialias off; Bloom uses `mipmapBlur`, multisampling 0, no depth buffer.
- **Adaptive quality:** if two consecutive 1.5 s windows average < 38 fps (hitches > 250 ms are ignored) the scene steps
  down: dpr 1 + softer bloom → no post-processing. It never steps back up (avoids flip-flopping). Under software GL it
  reaches tier 0 within ~10 s, as expected.
- Node intensity is scaled by `sqrt(220 / count)` (clamped 0.4–1) because additive sprites saturate to white when dense.
- Page-visible/off-screen pause + reduced-motion path were verified; GPU timing was not (see Status).

## Verified (headless Edge + SwiftShader, driven over CDP; screenshots reviewed)
- Default view with 40 fixtures and with 500 / 1500 / 3000 synthetic nodes: rings, core with bloom, star field, intro swirl-out
  from the core (mid-intro frames look like a tight cluster, ~2.6 s on a real GPU), no console errors or shader warnings.
- Hover → tooltip + node growth + `cursor: pointer`; click → glide + selection ring + `onSelect`; filter → non-matching nodes fade to
  10 % and shrink; `?select=` glides on mount; clearing the selection glides back; reduced motion → static, no intro/auto-rotate.
- WebGL disabled (`--disable-3d-apis`) → 2D fallback: gradient + static top-down scatter, clickable, honours `filterType`.

## Screenshots (description — images are not committed)
1. *Overview, 500 nodes:* near-black field with sparse stars; a pulsing violet→cyan noise-shaded core with a soft halo; three
   crossing tilted rings (violet hackathons, cyan internships/jobs edge-on, amber events nearly vertical) with faint guide
   circles; coloured glowing nodes, bigger/brighter = better match; urgent items hug the core, rolling items sit on the outer band.
2. *Hover:* the node swells and a glass tooltip appears to its right: type dot + `HACKATHON` + `92%`, two-line title, org,
   green mono `Closes in 36d 11h`.
3. *Selected:* camera has glided in from outside the ring so the node sits mid-screen with the core behind it, wrapped in a
   bright pulsing white ring; the rest of the galaxy stays visible around it.
4. *Filter = hackathon:* every non-violet node is a faint dim dot; violet nodes keep full glow.
5. *No WebGL:* flat gradient with a 2D scatter and the caption "WebGL unavailable - showing 2D map".

## Deps added
None. Imports `lucide-react` (already installed) for the reset icon, and `camera-controls` only through drei's types / instance.

## Decisions
- Node layout is **static** (no per-node orbital motion): keeps picking exact, makes reduced-motion trivially "static layout",
  and "alive" comes from the camera auto-rotate, twinkle, core pulse and hover/intro animations.
- Camera targeting approaches a node from outside its ring (core behind it), and the glide uses CameraControls'
  `setLookAt(..., true)`; with reduced motion the move is instant.
- Quality tiers + fallback chosen so the app never depends on the GPU being good: WebGL2 missing, or any throw while
  starting the scene → `GalaxyFallback`.
- Colours are authored HDR (`flat` Canvas = no tone mapping) so only bright nodes/core bloom. `colorspace_fragment` is included
  in every shader, so output is correct with or without the composer (note: low-alpha blending looks slightly different between
  tiers because linear vs sRGB blending; the ring "bands" are intentionally almost invisible at tier 0).
- `src/three/demo.html` lives inside my folder because I may not touch `frontend/index.html`/`App.tsx`; it is dev-only and not a
  Vite build entry.

## Requests
- **Agent C:** wire `<OpportunityGalaxy>` on Home (give it a parent with a height; memoize `items`; keep `selectedId` in your
  store so list ↔ galaxy selection stays in sync). Optional: add a small legend using the table above.
- **Agent C / foundation:** none blocking. If you want a "deselect" interaction from the galaxy (click on empty space), tell me and I
  will add an optional `onDeselect?()` prop (additive, non-breaking).
