// Scene graph + interaction (hover, click, camera, time scale) (owner: FINAL-UI agent).
//
// Time: orbs move with scene time (sim.time). Hovering an orb eases the time scale to HOVER_TIME_SCALE so it is easy to
// click; while an orb is selected the scale eases to 0 and the camera glides to the orb's resting position; clearing the
// selection resumes the motion. The camera never auto-rotates: it drifts a few degrees back and forth when idle.
import { CameraControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useRef, useState } from "react";
import { Vector3 } from "three";
import type { OppType } from "@/api/types";
import { Core } from "./Core";
import { HoverTooltip } from "./HoverTooltip";
import { Nodes } from "./Nodes";
import { Orbits } from "./Orbits";
import { Starfield } from "./Starfield";
import {
  CAMERA_ELEVATION_DEG,
  DEFAULT_TARGET,
  HOVER_TIME_SCALE,
  MAX_DISTANCE,
  MIN_DISTANCE,
  TIME_SCALE_RATE,
  TYPE_INDEX,
} from "./constants";
import { fitDistance } from "./fit";
import { layoutPosition, type GalaxyLayout } from "./layout";
import { pickNode, projectToScreen } from "./picking";
import { settledTime, useSim } from "./sim";

const IDLE_BEFORE_DRIFT_MS = 2500;
const CLICK_MAX_MOVE_PX = 6;
const CLICK_MAX_MS = 600;
const REPICK_MS = 150;
const DEG = Math.PI / 180;

interface Props {
  layout: GalaxyLayout;
  selectedId?: string;
  onSelect(id: string): void;
  filterType?: OppType;
  /** Static scene: no motion, no drift, instant camera moves. */
  reducedMotion: boolean;
  /** Extra glow in the shaders when Bloom is off. */
  glow: number;
  /** Incremented by the parent to request "back to overview". */
  resetToken: number;
  /** Called once per measured slow window; the parent lowers quality. */
  onSlow(): void;
}

/** Camera distance that fits the whole system (perspective included) for a canvas of this size. */
export function overviewDistance(width: number, height: number): number {
  return fitDistance(width, height, CAMERA_ELEVATION_DEG * DEG, 0.94, 0.82, 22, MAX_DISTANCE - 5);
}

export function GalaxyScene({ layout, selectedId, onSelect, filterType, reducedMotion, glow, resetToken, onSlow }: Props) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const sim = useSim();

  const controls = useRef<CameraControls>(null);
  const intro = useRef(reducedMotion ? 1 : 0);
  const [hover, setHover] = useState(-1);
  const hoverRef = useRef(-1);
  const focusedId = useRef<string | null>(null);

  const selectedIdx = selectedId ? (layout.indexById.get(selectedId) ?? -1) : -1;

  // Latest values for the long-lived DOM listeners / frame loop (avoids re-subscribing).
  const live = useRef({ layout, filterType, size, onSelect, reducedMotion, selectedIdx });
  live.current = { layout, filterType, size, onSelect, reducedMotion, selectedIdx };
  sim.still = reducedMotion;

  const pointer = useRef({ x: 0, y: 0, inside: false, down: false, dx: 0, dy: 0, t: 0, dirty: false, lastPick: 0 });
  const interacting = useRef(false);
  const lastInteraction = useRef(performance.now());

  const isActive = useCallback((typeIdx: number) => {
    const f = live.current.filterType;
    return f === undefined || TYPE_INDEX[f] === typeIdx;
  }, []);

  const pickAt = useCallback(
    (x: number, y: number) => {
      if (intro.current < 0.9) return -1;
      const { layout: l, size: s } = live.current;
      return pickNode(l, camera, s.width, s.height, x, y, { time: sim.time, isActive });
    },
    [camera, isActive, sim],
  );

  const setHoverIdx = useCallback(
    (idx: number) => {
      if (hoverRef.current === idx) return;
      hoverRef.current = idx;
      setHover(idx);
      invalidate();
    },
    [invalidate],
  );

  // ---- camera moves ---------------------------------------------------------------------------
  const glideTo = useCallback(
    (c: CameraControls, pos: readonly [number, number, number], target: readonly [number, number, number]) => {
      void c.setLookAt(pos[0], pos[1], pos[2], target[0], target[1], target[2], !live.current.reducedMotion);
    },
    [],
  );

  const overviewPosition = useCallback((): [number, number, number] => {
    const { width, height } = live.current.size;
    const d = overviewDistance(width, height);
    const e = CAMERA_ELEVATION_DEG * DEG;
    const t = DEFAULT_TARGET;
    return [t[0], t[1] + d * Math.sin(e), t[2] + d * Math.cos(e)];
  }, []);

  const flyToOverview = useCallback(
    (animate: boolean) => {
      const c = controls.current;
      if (!c) return;
      const t = DEFAULT_TARGET;
      const pos = overviewPosition();
      if (animate) glideTo(c, pos, t);
      else void c.setLookAt(pos[0], pos[1], pos[2], t[0], t[1], t[2], false);
      focusedId.current = null;
    },
    [glideTo, overviewPosition],
  );

  const flyToNode = useCallback(
    (idx: number) => {
      const c = controls.current;
      const { layout: l } = live.current;
      if (!c || idx < 0 || idx >= l.count) return;
      // The orb is about to stop: aim for where it will be at rest, not where it is now.
      const p = new Float32Array(3);
      layoutPosition(l, idx, settledTime(sim, TIME_SCALE_RATE), p);
      const orb = new Vector3(p[0], p[1], p[2]);
      const radial = orb.clone().normalize();
      const towardCam = camera.position.clone().sub(orb).normalize();
      const dir = radial.multiplyScalar(0.5).add(towardCam.multiplyScalar(0.5)).normalize();
      glideTo(c, [orb.x + dir.x * 17, orb.y + dir.y * 17 + 2.5, orb.z + dir.z * 17], [orb.x, orb.y, orb.z]);
      focusedId.current = l.items[idx]!.id;
    },
    [camera, glideTo, sim],
  );

  // Initial camera: dolly in from far away (or jump when reduced motion is on).
  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    const A = (c.constructor as unknown as { ACTION: Record<string, number> }).ACTION;
    c.mouseButtons.right = A.NONE as typeof c.mouseButtons.right; // keep the system centred; "reset" recentres
    c.minDistance = MIN_DISTANCE;
    c.maxDistance = MAX_DISTANCE;
    c.smoothTime = 0.5;
    c.draggingSmoothTime = 0.12;
    if (!live.current.reducedMotion) {
      const p = overviewPosition();
      void c.setLookAt(p[0], p[1] + 14, p[2] * 1.9, 0, 0, 0, false);
    }
    flyToOverview(!live.current.reducedMotion);
  }, [flyToOverview, overviewPosition]);

  // Re-fit when the canvas is resized (only while the user has not moved the camera).
  const lastFit = useRef({ w: size.width, h: size.height });
  useEffect(() => {
    const prev = lastFit.current;
    lastFit.current = { w: size.width, h: size.height };
    if (prev.w === size.width && prev.h === size.height) return;
    if (!focusedId.current && !interacting.current) flyToOverview(false);
  }, [size.width, size.height, flyToOverview]);

  // External selection (e.g. clicking a card in the list) -> glide there; deselect -> back to overview.
  useEffect(() => {
    if (selectedId && selectedIdx >= 0 && focusedId.current !== selectedId) flyToNode(selectedIdx);
    else if (!selectedId && focusedId.current) flyToOverview(true);
  }, [selectedId, selectedIdx, flyToNode, flyToOverview]);

  useEffect(() => {
    if (resetToken > 0) flyToOverview(true);
  }, [resetToken, flyToOverview]);

  // ---- pointer input (listeners on the canvas element; picking is by projection, not raycasting) ----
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
      p.dirty = true; // re-pick on the next frame (picking is throttled to pointer moves)
      if (e.buttons !== 0) setHoverIdx(-1); // dragging the camera
      else invalidate();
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

  // Dev only: lets the screenshot / perf scripts find an orb on screen and read the scene time.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const p = new Float32Array(3);
    (window as unknown as Record<string, unknown>).__galaxy = {
      count: layout.count,
      time: () => sim.time,
      timeScale: () => sim.timeScale,
      hover: () => hoverRef.current,
      project: (i: number): [number, number] | null => {
        layoutPosition(layout, i, sim.time, p);
        const s = live.current.size;
        return projectToScreen(camera, s.width, s.height, p[0]!, p[1]!, p[2]!);
      },
      item: (i: number) => ({ id: layout.items[i]!.id, orbit: layout.orbit[i], urgent: layout.urgent[i], score: layout.items[i]!.match.score, type: layout.items[i]!.type }),
    };
  }, [layout, camera, sim]);

  // ---- per-frame -------------------------------------------------------------------------------
  const lastCalls = useRef(0);
  // Scene clock first (priority -2), so every other frame callback sees one consistent `sim.time`.
  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const l = live.current;
    sim.still = l.reducedMotion;
    sim.uCamDist.value = state.camera.position.length();
    if (sim.still) {
      sim.time = 0;
      sim.clock = 0;
      sim.timeScale = 1;
    } else {
      sim.timeTarget = l.selectedIdx >= 0 ? 0 : hoverRef.current >= 0 ? HOVER_TIME_SCALE : 1;
      const k = 1 - Math.exp(-TIME_SCALE_RATE * dt);
      sim.timeScale += (sim.timeTarget - sim.timeScale) * k;
      if (Math.abs(sim.timeTarget - sim.timeScale) < 0.001) sim.timeScale = sim.timeTarget;
      sim.time += dt * sim.timeScale;
      sim.clock = state.clock.elapsedTime;
    }
    sim.uTime.value = sim.time;
    sim.uClock.value = sim.clock;
    // diagnostics: draw calls of the previous frame (autoReset is off, see GalaxyCanvas), then reset for this one
    lastCalls.current = state.gl.info.render.calls;
    state.gl.info.reset();
  }, -2);

  const perf = useRef({ acc: 0, frames: 0, slowWindows: 0 });
  useFrame((state, delta) => {
    const p = pointer.current;
    const now = performance.now();
    // Picking is throttled to pointer moves (plus a slow refresh so an orb that drifted away from a still pointer lets go).
    if (p.inside && !p.down && (p.dirty || now - p.lastPick > REPICK_MS)) {
      p.dirty = false;
      p.lastPick = now;
      setHoverIdx(pickAt(p.x, p.y));
    }

    // Gentle camera drift (not a rotation): a few degrees of azimuth / elevation back and forth while idle.
    const c = controls.current;
    const l = live.current;
    const idle = !interacting.current && now - lastInteraction.current > IDLE_BEFORE_DRIFT_MS;
    if (c && idle && !l.reducedMotion && hoverRef.current < 0 && l.selectedIdx < 0 && !focusedId.current && intro.current >= 1) {
      const dt = Math.min(delta, 0.1);
      const t = state.clock.elapsedTime;
      void c.rotate(dt * 0.016 * Math.cos(t * 0.12), dt * 0.006 * Math.cos(t * 0.083 + 1), false);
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
        const ds = state.gl.domElement.dataset;
        ds.galaxyFps = fps.toFixed(1); // diagnostics
        ds.galaxyCalls = String(lastCalls.current);
        ds.galaxyTimescale = sim.timeScale.toFixed(2);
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

  const shown = hover >= 0 && hover < layout.count ? hover : selectedIdx;
  const shownItem = shown >= 0 && shown < layout.count ? layout.items[shown] : undefined;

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
      <Starfield />
      <Orbits selectedOrbit={selectedIdx >= 0 ? layout.orbit[selectedIdx]! : -1} />
      <Core glow={glow} />
      <Nodes layout={layout} filterType={filterType} hoverIdx={hover} selectedIdx={selectedIdx} intro={intro} reducedMotion={reducedMotion} glow={glow} />
      {shownItem ? <HoverTooltip key={shownItem.id} layout={layout} index={shown} item={shownItem} /> : null}
    </>
  );
}
