# NOTHING-UI — "Nothing OS" restyle (black / white / dot-matrix)

Agent: UI-RESTYLE. Owns `frontend/**` except `frontend/src/three/**`. No git commands were run.
Visual change only: routes, layout structure, props, API calls, aria labels, test ids and keyboard behaviour are unchanged.

## What changed
- **CLAUDE.md**: the "UI direction" section is replaced with the new direction.
- **Tokens / themes** (`styles/index.css`): every colour is a CSS variable behind the same Tailwind tokens
  (`bg-bg bg-surface text-fg text-fg-muted text-fg-subtle border-line border-line-strong bg-red`). Dark is the default;
  `[data-theme="light"]` swaps the values. `[data-theme="dark"]` also works as a scope (the dashboard galaxy stays a black
  "screen" inside the white theme). Theme store: `store/theme.ts` (zustand, `localStorage` in try/catch, sets
  `<html data-theme>`, `color-scheme` and `meta[name=theme-color]`); `index.html` applies the saved theme before first paint.
  Toggle: `components/ThemeToggle.tsx` in the top bar.
- **Palette**: `#000 #111 #1a1a1a #333 #666 #999 #ccc #fff`; light theme `#fff #f4f4f4 #e9e9e9 #ccc #888 #666 #333 #000`.
  One accent, `#D71921`: urgent (< 3 d) badge fill, the selected/active dot (nav, toggles, stepper, drag-over column,
  unsaved bar), error markers/borders. No gradients, glass, blur, shadows or glow remain in `src/` outside `three/`.
- **Shapes**: radius 0 everywhere except chips, pills and dots. Dotted dividers. Hover = invert: buttons use `hover:bg-fg
  hover:text-bg`; whole cards use the `flip` class, which swaps the token set inside the card on hover so every child inverts.
  Card tilt/glare/springs were removed (replaced by the invert hover).
- **Fonts**: Doto Variable (`@fontsource-variable/doto/wght.css`) for the logo, page titles, big numbers, countdowns and
  score numbers; Space Mono 400/700 (`@fontsource/space-mono`, latin + latin-ext for `₹`) for everything else.
  Both self-hosted, `font-display: swap`; the Google Fonts links are gone from `index.html`.
- **Type without colour**: `TYPE_GLYPH` (◆ ● ■ ▲) in `lib/theme.ts`; `ui/TypeGlyph.tsx` draws them as inline SVG; `TypeChip`
  is glyph + label. Used in cards, Kanban cards, Feed/Dashboard/Profile filters, timeline dots + legend, palette, Sources.
- **Match score**: `MatchRing` is a 20-dot ring (score/5 dots filled) with a Doto number; below 40 px it becomes a 10-dot bar.
- **Deadline badge**: urgent = red fill + white text; soon = white outline + blinking dot; ok = outline; rolling = dotted
  outline; expired = faint outline. Countdown digits in Doto. It exposes `data-level`.
- **Texture/loading**: faint 24 px dot grid on the page; blinking dot-grid `skeleton`; 3x3 chasing-dot `DotSpinner`
  (refresh button, "loading more", notes saving, resume upload, Sources refresh); segmented block progress bar for upload.
- **Empty/error states**: dot-matrix `PixelArt` illustrations (radar, search, board, calendar, database, upload, alert);
  `EmptyState` takes an `art` prop (the old `icon` prop still works as an override).
- **Motion**: `lib/motion.ts` (`stepEase`, `STEP`, `STEP_SLIDE`); framer springs removed (drawer, profile bar, card enter,
  count-up now steps). Nothing longer than 150 ms; reduced-motion rule kept.
- **Restyled**: top bar, rail (vertical OPPRADAR wordmark + red dot; active item = outline + red dot), mobile tab bar,
  cards, skeletons, Dashboard (hero, stats, rails), Feed (filters, switches, slider), drawer + stepper, Tracker, Timeline
  (strip, month grid, agenda), Profile (chips, language bar in greys, dropzone), Sources (filled/hollow status dots), 404,
  error boundary, command palette, toasts (`ThemedToaster`).
- **Dashboard galaxy**: the canvas is desaturated with a CSS `grayscale` filter on its wrapper (HomePage), since `three/` is
  not mine to edit. The 2D fallback is a black dot grid.
- Favicon `public/radar.svg` redrawn as a black dot-matrix tile with a red centre dot.
- `lib/meta.ts`: `TYPE_STYLE`, `TYPE_ICON` and `BOARD_COLUMNS[].tone` removed (colour coding); `DEADLINE_STYLE` is now
  `{ box, dot }`. `lib/theme.ts` still exports `TYPE_COLORS` (neutral greys) and `deadlineLevel()`; also `TYPE_GLYPH`, `RED`.

## Contrast
- Text is >= 4.5:1 in both themes: muted `#ccc`/`#999` on black, `#333`/`#666` on white (`#666` on `#e9e9e9` is 4.9:1).
- **Red `#D71921` is only 4.05:1 on black**, so it is never small text on dark. It is used for fills (white text on it is
  5.2:1), dots and borders. Error text is normal foreground with a red marker.
- Input/button borders use `line-strong` (3.7:1 dark, 3.5:1 light, >= 3:1); decorative card borders use `line`.
- Automated audit (blends every text node with its real background, incl. alpha and `color-mix`): **0 failures** on all 7
  pages + drawer (top and bottom) + palette, both themes, 1440 and 375 px.

## Screenshots reviewed
Headless Edge via puppeteer-core (installed outside the repo, in the scratchpad), mock-mode production build served from `dist`.
Every page (Dashboard, Feed, Tracker, Timeline strip, Timeline month, Profile, Sources, 404), the drawer (top and scrolled),
and the command palette, in dark and light, at 1440 px and 375 px (device emulation, deviceScaleFactor 2). Also a toast, and a
3x zoom of a card. Checked for horizontal overflow (**none** in any of the 44 captures), clipped text, contrast, console errors
(0 from the app). Things the screenshots changed: score-ring number was too thin at small sizes (weight 900 now).
Screenshots are in the session scratchpad only (`shots/`), not committed.

## Verification
- `npx tsc --noEmit`: clean. `npm run test`: 74/74 (was 70 after the restyle; +4 new: theme store toggle/persist/blocked storage,
  glyph + neutral-grey TYPE_COLORS). `npm run build`: OK.
- Tests changed: the six deadline-badge tests in `OpportunityCard.test.tsx` asserted the old red/amber/green class names. They
  now assert the same 3-day / 7-day boundaries through `data-level`, the red fill (urgent only) and the blinking dot (soon
  only); Rolling and Closed tests assert the new classes. Same cases, same coverage. No other test needed changes.
- Lighthouse 12, dashboard `/`, mock build (`dist`), Edge headless, desktop preset, 3 runs:
  **perf 97 / 97 / 97, accessibility 100, best-practices 100**; TBT 0-70 ms, LCP 1.0 s, CLS 0.005.
  (The first run flagged `label-content-name-mismatch` on the new theme button; fixed, the button's visible text now matches
  its accessible name.)
- Lighthouse mobile preset, one run: perf **53** (LCP 5.1 s, TBT 680 ms), a11y 100, BP 100. The machine was busy: the CPU
  benchmark read 994 (idle is ~2300+; POLISH.md saw the same 61-67 band at ~930). It is **not** a clean mobile number and I did
  not re-run on an idle machine, so mobile performance after the restyle is unconfirmed. Re-run it idle before relying on it.

## Deps added
- `@fontsource-variable/doto` ^5.3.1, `@fontsource/space-mono` ^5.3.1 (font files only; no JS at runtime). Both verified on npm.

## Not done / notes
- **`three/` is not restyled.** The scene still builds violet/cyan materials internally (`Core.tsx`, shaders); the dashboard
  hides that with a CSS grayscale filter. Types in the galaxy are therefore told apart by brightness only (and by the tooltip,
  which now shows neutral greys from `TYPE_COLORS`). `three/` also still uses the old `glass`/`glass-strong` utilities (kept as
  flat bordered surfaces) and `bg-[#07080c]`-style constants (`BG_COLOR`, `GALAXY_BACKDROP`): near-black rather than `#000`.
- The brief says the 3D agent does not import `lib/theme.ts`; it does (`three/constants.ts`, `three/HoverTooltip.tsx` import
  `TYPE_COLORS`). That still works, they just get greys now.
- Space Mono is wider than Inter: some titles clamp to two lines earlier than before (Kanban columns especially).
- `git status` also shows modified/deleted files under `frontend/src/three/`. I did not touch them (the 3D agent is editing).
- Doto is hard to read below ~15 px, so it is only used at >= 15 px (badges 17 px, ring numbers 16-20 px, titles 26-44 px).

## Requests
- **3D agent**: switch the scene to white/grey on `#000` (no violet/cyan; use `TYPE_COLORS` or per-type shapes), and use `#000`
  for `BG_COLOR`/the 2D fallback, then the CSS `grayscale` wrapper in `HomePage.tsx` can go. Replace the `glass*` classes with
  `panel`/`panel-2`, and replace the tooltip's glow `boxShadow` and `${color}55` border.
- **Owner**: `docs/progress/POLISH.md` numbers (Inter/JetBrains Mono, violet focus ring, etc.) describe the old skin.

## How to run
`cd frontend; npm run dev` (needs the backend) or `npm run dev:mock`. Theme toggle is in the top bar; the choice is stored
in `localStorage["oppradar-theme"]`.
