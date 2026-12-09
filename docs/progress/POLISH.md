# POLISH — visual / a11y / performance pass

## Scope
Owns `frontend/src/**` except tests, plus `frontend/index.html` for the font-loading change only (approved by the owner).
No git commands were run.

## How this was checked
- Mock-mode production build (`vite build --mode mock`, served by `vite preview`; the backend was not running).
- Each route at 1440 px and at 375 px, using real DevTools device emulation (headless `--window-size` cannot go
  below ~500 px, so those captures were misleading). The check also measured layout width to catch horizontal overflow.
- A contrast check that blends every text node's real background (glass panels included) over `#07080c`. axe skips
  most of these because of the translucent layers. It ran on all 6 pages, the detail drawer and the command palette.
- Lighthouse 12 (`npx lighthouse@12`, run outside the repo; nothing added to package.json), dashboard `/`, desktop and mobile presets.

## Results (dashboard)
| | before | after |
|---|---|---|
| Desktop perf / a11y / best-practices | 73 / 100 / 100 (TBT 570 ms) | **97 / 100 / 100** (TBT 0–20 ms, LCP 1.0 s) |
| Mobile perf (Moto G, 4x CPU, slow 4G) | 47 (TBT 2.2 s, LCP 5.0 s) | **91, 91** at normal machine load (TBT 120–160 ms, LCP 2.9–3.0 s) |
| Mobile, all three closing runs | | 61–67. Lighthouse's CPU benchmark read ~930 in those runs (normal is 2300–2900): the machine was busy. Same build, same code paths |
| Startup JS | cmdk + 200-item list query + three.js/GalaxyCanvas, all fetched on load | none of these until needed |

Mobile scores follow machine load closely: every run with a benchmark near 1000 lands at 61–67, every run near 2300+
lands at 91. **Re-run Lighthouse mobile on an idle machine** (close other apps and headless Chrome windows) to confirm.
Desktop holds at 97 even when the machine is busy.

## Changes
### Performance / bundle
- **Galaxy loads later** (`hooks/useIdleReady.ts`, `pages/HomePage.tsx`). three.js still loads lazily, and now mounts only
  after `load`, an idle slot, and the first user interaction (mouse move, touch, key, wheel or scroll), or after 8 s with no input.
  Checked: the canvas appears ~0.5 s after the first mouse move, and on its own with no input. Until then the 2D gradient
  holds the hero. The canvas then fades in (`animate-fade-in`). Reason: a test build with the galaxy switched off showed
  three.js setup alone was costing ~15 mobile points, even when started at idle.
- The 200-item `/opportunities` request for the galaxy now waits for that same gate (`useOpportunities(q, { enabled })`,
  an optional second argument; existing callers are unchanged).
- **Command palette loads on first open** (`layout/CommandPaletteHost.tsx`). The shell keeps only the Ctrl/⌘+K listener.
  Effects: cmdk (51 kB) is gone from startup, and so is the 200-item query the palette fired on every page load.
- `MatchRing` animates with a CSS keyframe and transition instead of a framer-motion component per card
  (`.match-arc` in `styles/index.css`). The global reduced-motion rule makes it instant.
- The "Closing soon" rail now shows 8 cards instead of 12 (about 4 are visible at 1440 px; "View all" covers the rest).
  That removes ~280 DOM nodes.
- Production build: the galaxy code (`three` 175 kB gz + `GalaxyCanvas` 76 kB gz) and `cmdk` (17.6 kB gz) are
  separate lazy chunks. None of them is preloaded by `index.html`.

### Layout bugs (375 px)
- **Sources page overflow**: the page was 685 px wide on phones. The table's `sr-only` header labels are
  `position:absolute` with no positioned ancestor, so they escaped the `overflow-x-auto` scroller. Fixed by making
  the scroller `relative`.
- **Tracker board**: `snap-mandatory` without scroll padding snapped the first column against the screen edge.
  Added `scroll-px-*` to match the page gutter (CardRail already did this).
- **Timeline agenda**: titles were cut to ~6 characters ("Full-Sta…"). The title now has a minimum width, and the
  status chip and countdown wrap to a second line on narrow screens.
- **Dashboard hero**: the galaxy's own border and corner radius sat inside the section's (a double border); now dropped.
  The "synced …" pill overlapped the galaxy's Reset-view button; now moved clear of it.

### Accessibility / contrast
- `--color-fg-subtle` `#5f6478` → `#7d8399`. The old value was 3.4:1, below AA for the small hint text it is used for.
  The new value is ~5.2:1 on the page background and ~4.7:1 on surface-2, and still reads dimmer than `fg-muted`.
- Hero type-filter counts used `opacity-70` (4.2:1) → `text-fg-subtle`.
- Rejected/hidden cards were dimmed with `opacity-60`, which took their text below AA. They now use
  `opacity-80 saturate-[.35]`, so the "inactive" look comes mostly from desaturation. Disabled source rows: `opacity-55` → `opacity-75`.
- The ⌘K button's accessible name now contains its visible text ("Ctrl K, open command palette"). Lighthouse
  `label-content-name-mismatch` (WCAG 2.5.3) now passes.
- Text fields: new shared `field-focus` utility (hover border, plus a 3 px violet focus ring on the field or its wrapper).
  Previously most fields had `focus:outline-none` and only a faint border tint. Applied to: top-bar search, notes,
  ChipInput, GitHub username, stipend, graduation year.
- Contrast check after the changes: 0 failures on all pages, the drawer and the palette. (The only remaining flag is
  the gradient-clipped hero number, a false positive.)

### States and micro-interactions
- Press (`active:`) feedback on Contact, Save, Refresh, ⌘K, Segmented, Switch and the gradient CTAs; consistent `transition-*`
  on hover. The gradient CTAs also brighten on hover, matching the card Apply button.
- Already in good shape, left as is: card hover lift, tilt and glare; stat count-up; drawer spring
  (380/38, opacity-only under reduced motion); skeletons on every data page.

### Copy (toasts and empty states)
- Toasts now follow one pattern: a short title saying what happened, with the detail or next step in the description.
  The raw server `detail` is no longer the whole title. "Couldn't" is used throughout (it was mixed with "Could not"),
  and " - " is no longer used as a dash.
  Examples: "Couldn't update status" / "Couldn't reach the backend. Is it running?"; "You're up to date" /
  "No new opportunities this time."; "N new opportunities" / "Ranked and waiting in your feed.";
  "2 sources failed — details on the Sources page.".
  The test-asserted strings ("Moved to …", "Undo", and the server detail text) are unchanged.
- 404: no longer says "use the rail" (on phones it's a bottom tab bar); now has a "Back to dashboard" button.
- Timeline with a day selected: "Pick another day on the strip, or show the full agenda." Sources with none registered:
  tells you to start `scripts\dev.ps1`.

## Verification
- `npx tsc --noEmit`: clean. `npm run test`: 52/52 passed. `npm run build`: OK.
- All 12 route × width combinations lay out at exactly the viewport width (no horizontal overflow).

## Not done / notes
- DOM on the dashboard is ~1,500 nodes (14 cards × ~90, half of it Lucide SVG paths). Lighthouse treats this as a
  diagnostic with no score weight, and TBT is fine, so it was left alone.
- framer-motion (59 kB gz) remains on the startup path (rail `layoutId`, cards). Removing it would mean rewriting the motion layer.

## Requests
- ~~**`frontend/index.html`:** the Google Fonts stylesheet blocks rendering.~~ **Done** (the owner approved editing
  `index.html` for this one change). See "Font loading (index.html)" below.

### Font loading (index.html)
- The render-blocking `<link rel="stylesheet">` for Inter and JetBrains Mono is now `<link rel="preload" as="style">`.
  Its `onload` handler swaps it to a stylesheet once the CSS arrives. A `<noscript>` stylesheet covers browsers with
  JS off. The `preconnect` hints and `display=swap` are unchanged, so text paints at once in the fallback font and
  switches when the web fonts arrive. Lighthouse had estimated 0.3–0.6 s off FCP on the throttled mobile profile.
  This is an estimate only: mobile Lighthouse was not re-run after this change.
- Checked after the change: `npx tsc --noEmit` clean, `npm run test` 52/52, `npm run build` OK. The built
  `dist/index.html` keeps the preload and noscript links. In headless Chrome on a mock build at 1440 px and 375 px:
  - The link's `rel` became `stylesheet`.
  - `document.fonts` reports Inter 400/500/600/700 and JetBrains Mono 400/500/600 as loaded.
  - The body computes to Inter and the numbers to JetBrains Mono.
  - The screenshots show both faces: Inter UI text, and mono stat numbers with slashed zeros.

## Deps added
None. (Lighthouse ran through `npx` from the npm cache and is not a project dependency.)
