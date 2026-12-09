// Scene graph + interaction (hover, click, camera, auto-rotate) (owner: 3D agent).
import { CameraControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Vector3 } from "three";
import type { OppType } from "@/api/types";
import { Core } from "./Core";
import { HoverTooltip } from "./HoverTooltip";
import { Nodes } from "./Nodes";
import { Rings } from "./Rings";
import { Starfield } from "./Starfield";
import { DEFAULT_CAMERA, MAX_DISTANCE, MIN_DISTANCE, TYPE_INDEX } from "./constants";
import type { GalaxyLayout } from "./layout";
import { pickNode } from "./picking";
import { usePixel } from "./pixelContext";

const IDLE_BEFORE_ROTATE_MS = 2500;
const AUTO_ROTATE_RAD_PER_S = 0.05;
const CLICK_MAX_MOVE_PX = 6;
const CLICK_MAX_MS = 600;
/** Quantised snap at the end of a camera glide: fractions of the final distance, applied in discrete jumps. */
const SETTLE_STEPS = [0.03, -0.022, 0.012, 0] as const;
const SETTLE_STEP_MS = 70;

interface Props {
  layout: GalaxyLayout;
  selectedId?: string;
  onSelect(id: string): void;
  filterType?: OppType;
  reducedMotion: boolean;
  /** Incremented by the parent to request "back to overview". */
  resetToken: number;
  /** Called once per measured slow window; the parent lowers quality. */
  onSlow(): void;
}

export function GalaxyScene({ layout, selectedId, onSelect, filterType, reducedMotion, resetToken, onSlow }: Props) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const pixel = usePixel();

  const controls = useRef<CameraControls>(null);
  const intro = useRef(reducedMotion ? 1 : 0);
  const [hover, setHover] = useState(-1);
  const hoverRef = useRef(-1);
  const focusedId = useRef<string | null>(null);

  const selectedIdx = selectedId ? (layout.indexById.get(selectedId) ?? -1) : -1;

  // Latest values for the long-lived DOM listeners / frame loop (avoids re-subscribing).
  const live = useRef({ layout, filterType, size, onSelect, reducedMotion, selectedIdx });
  live.current = { layout, filterType, size, onSelect, reducedMotion, selectedIdx };

  const pointer = useRef({ x: 0, y: 0, inside: false, down: false, dx: 0, dy: 0, t: 0 });
  const interacting = useRef(false);
  const lastInteraction = useRef(performance.now());

  const isActive = useCallback((typeIdx: number) => {
    const f = live.current.filterType;
    return f === undefined || TYPE_INDEX[f] === typeIdx;
  }, []);

  const pickAt = useCallback(
    (x: number, y: number) => {
      if (intro.current < 0.98) return -1;
      const { layout: l, size: s } = live.current;
      return pickNode(l, camera, s.width, s.height, x, y, isActive, pixel.grid.current.cellCss);
    },
    [camera, isActive, pixel],
  );

  const setHoverIdx = useCallback((idx: number) => {
    if (hoverRef.current === idx) return;
    hoverRef.current = idx;
    setHover(idx);
    invalidate();
  }, [invalidate]);

  // ---- camera moves -------------------------------------------------------------------------
  // Glides stay smooth (they are UX); when one ends the camera does a short quantised snap (3 stepped jumps).
  const moveToken = useRef(0);
  const settleTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(settleTimer.current), []);

  const settle = useCallback(
    (token: number) => {
      const c = controls.current;
      if (!c || live.current.reducedMotion) return;
      const d0 = c.distance;
      let i = 0;
      const tick = () => {
        if (token !== moveToken.current || interacting.current || !controls.current) return;
        void c.dollyTo(d0 * (1 - SETTLE_STEPS[i]!), false);
        invalidate();
        if (++i < SETTLE_STEPS.length) settleTimer.current = window.setTimeout(tick, SETTLE_STEP_MS);
      };
      tick();
    },
    [invalidate],
  );

  const glideTo = useCallback(
    (c: CameraControls, pos: readonly [number, number, number], target: readonly [number, number, number]) => {
      const animate = !live.current.reducedMotion;
      const token = ++moveToken.current;
      window.clearTimeout(settleTimer.current);
      const done = c.setLookAt(pos[0], pos[1], pos[2], target[0], target[1], target[2], animate);
      if (animate) void done.then(() => settle(token));
    },
    [settle],
  );

  const flyToOverview = useCallback((animate: boolean) => {
    const c = controls.current;
    if (!c) return;
    const p = DEFAULT_CAMERA.position;
    const t = DEFAULT_CAMERA.target;
    // Narrow / portrait canvases need the camera further back to keep the whole galaxy in view.
    const { width, height } = live.current.size;
    const k = Math.min(1.7, Math.max(1, 1.3 / Math.max(0.2, width / Math.max(1, height))));
    const pos = [t[0] + (p[0] - t[0]) * k, t[1] + (p[1] - t[1]) * k, t[2] + (p[2] - t[2]) * k] as const;
    if (animate) glideTo(c, pos, t);
    else {
      moveToken.current++;
      void c.setLookAt(pos[0], pos[1], pos[2], t[0], t[1], t[2], false);
    }
    focusedId.current = null;
  }, [glideTo]);

  const flyToNode = useCallback((idx: number) => {
    const c = controls.current;
    const { layout: l } = live.current;
    if (!c || idx < 0 || idx >= l.count) return;
    const x = l.positions[idx * 3]!;
    const y = l.positions[idx * 3 + 1]!;
    const z = l.positions[idx * 3 + 2]!;
    // Approach from the outside of the ring (core behind the node), slightly raised.
    const dir = new Vector3(x, y, z);
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, 1);
    dir.normalize().multiplyScalar(8.5);
    glideTo(c, [x + dir.x, y + dir.y + 2.5, z + dir.z], [x, y, z]);
    focusedId.current = l.items[idx]!.id;
  }, [glideTo]);

  // Initial camera: dolly in from far away (or jump when reduced motion is on).
  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    const A = (c.constructor as unknown as { ACTION: Record<string, number> }).ACTION;
    c.mouseButtons.right = A.NONE as typeof c.mouseButtons.right; // keep the galaxy centred; "reset" recentres
    c.minDistance = MIN_DISTANCE;
    c.maxDistance = MAX_DISTANCE;
    c.smoothTime = 0.45;
    c.draggingSmoothTime = 0.12;
    const s = DEFAULT_CAMERA.introPosition;
    if (!live.current.reducedMotion) void c.setLookAt(s[0], s[1], s[2], 0, 0, 0, false);
    flyToOverview(true);
  }, [flyToOverview]);

  // External selection (e.g. clicking a card in the list) -> glide there; deselect -> back to overview.
  useEffect(() => {
    if (selectedId && selectedIdx >= 0 && focusedId.current !== selectedId) flyToNode(selectedIdx);
    else if (!selectedId && focusedId.current) flyToOverview(true);
  }, [selectedId, selectedIdx, flyToNode, flyToOverview]);

  useEffect(() => {
    if (resetToken > 0) flyToOverview(true);
  }, [resetToken, flyToOverview]);

  // ---- pointer input (listeners on the canvas element; no R3F raycasting needed) -------------
  useEffect(() => {
    const el = gl.domElement;
    const local = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top] as const;
    };
    const onMove = (e: PointerEvent) => {
      const [x, y] = local(e);
      const p = pointer.current;
      p.x = x;
      p.y = y;
      p.inside = true;
      if (e.buttons !== 0) setHoverIdx(-1); // dragging the camera
      else invalidate(); // let the next frame re-pick
    };
    const onLeave = () => {
      pointer.current.inside = false;
      setHoverIdx(-1);
    };
    const onDown = (e: PointerEvent) => {
      const [x, y] = local(e);
      Object.assign(pointer.current, { down: true, dx: x, dy: y, t: performance.now(), x, y, inside: true });
    };
    const onUp = (e: PointerEvent) => {
      const p = pointer.current;
      const [x, y] = local(e);
      const wasClick = p.down && e.button === 0 && Math.hypot(x - p.dx, y - p.dy) <= CLICK_MAX_MOVE_PX && performance.now() - p.t <= CLICK_MAX_MS;
      p.down = false;
      if (e.pointerType === "touch") {
        p.inside = false;
        setHoverIdx(-1);
      }
      if (!wasClick) return;
      const idx = pickAt(x, y);
      if (idx >= 0) {
        flyToNode(idx);
        live.current.onSelect(live.current.layout.items[idx]!.id);
      }
    };
    const onDouble = (e: MouseEvent) => {
      const r = el.getBoundingClientRect();
      if (pickAt(e.clientX - r.left, e.clientY - r.top) < 0) flyToOverview(true);
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("pointercancel", onLeave);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("dblclick", onDouble);
    return () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("pointercancel", onLeave);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("dblclick", onDouble);
    };
  }, [gl, invalidate, pickAt, setHoverIdx, flyToNode, flyToOverview]);

  useEffect(() => {
    gl.domElement.style.cursor = hover >= 0 ? "pointer" : "";
  }, [gl, hover]);

  // Keep hover valid when the data or filter changes underneath the pointer.
  useEffect(() => {
    if (hoverRef.current >= layout.count || (hoverRef.current >= 0 && !isActive(layout.types[hoverRef.current]!))) setHoverIdx(-1);
  }, [layout, filterType, isActive, setHoverIdx]);

  // ---- per-frame: hover picking, idle auto-rotate, slow-frame detection ----------------------
  const perf = useRef({ acc: 0, frames: 0, slowWindows: 0 });
  useFrame((_, delta) => {
    const p = pointer.current;
    if (p.inside && !p.down) setHoverIdx(pickAt(p.x, p.y));

    const c = controls.current;
    const l = live.current;
    const idle = !interacting.current && performance.now() - lastInteraction.current > IDLE_BEFORE_ROTATE_MS;
    // Auto-rotate when idle; paused while hovering a node or while one is selected/focused.
    if (c && idle && !l.reducedMotion && hoverRef.current < 0 && l.selectedIdx < 0 && !focusedId.current && intro.current >= 1) {
      void c.rotate(Math.min(delta, 0.1) * AUTO_ROTATE_RAD_PER_S, 0, false);
    }

    // Quality watchdog (only meaningful in the continuous loop): ~1.5 s windows, ignoring hitches.
    const pf = perf.current;
    if (delta > 0.25 || l.reducedMotion) {
      pf.acc = 0;
      pf.frames = 0;
    } else {
      pf.acc += delta;
      pf.frames++;
      if (pf.acc >= 1.5) {
        const fps = pf.frames / pf.acc;
        pf.slowWindows = fps < 38 ? pf.slowWindows + 1 : 0;
        pf.acc = 0;
        pf.frames = 0;
        if (pf.slowWindows >= 2) {
          pf.slowWindows = 0;
          onSlow();
        }
      }
    }
  });

  const hovered = hover >= 0 && hover < layout.count ? layout.items[hover] : undefined;
  const hoverPos = useMemo<[number, number, number] | null>(
    () => (hovered ? [layout.positions[hover * 3]!, layout.positions[hover * 3 + 1]!, layout.positions[hover * 3 + 2]!] : null),
    [hovered, hover, layout],
  );

  return (
    <>
      <CameraControls
        ref={controls}
        makeDefault
        onStart={() => {
          interacting.current = true;
        }}
        onEnd={() => {
          interacting.current = false;
          lastInteraction.current = performance.now();
        }}
      />
      <Starfield reducedMotion={reducedMotion} />
      <Rings />
      <Core />
      <Nodes layout={layout} filterType={filterType} hoverIdx={hover} selectedIdx={selectedIdx} intro={intro} reducedMotion={reducedMotion} />
      {hovered && hoverPos ? <HoverTooltip item={hovered} position={hoverPos} /> : null}
    </>
  );
}
