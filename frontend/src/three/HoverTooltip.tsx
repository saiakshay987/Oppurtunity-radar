// Tooltip that follows an orb (owner: FINAL-UI agent). Square, 1px-bordered mono box: no glass, no blur, no shadow.
// The type glyph (diamond / circle / square / triangle) lives here because every orb is a circle. The anchor group is moved
// every frame to the orb's current position (same function as the shader), and the box is flipped / clamped by a direct DOM
// write, so following the orb costs no React renders.
import { Html } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef, type CSSProperties } from "react";
import type { Group } from "three";
import { Vector3 } from "three";
import type { OpportunityWithMatch } from "@/api/types";
import { COLORS, FONT_DOT, FONT_MONO, TYPE_LABEL } from "./constants";
import { countdownParts } from "./format";
import { layoutPosition, type GalaxyLayout } from "./layout";
import { useSim } from "./sim";
import { TypeGlyph } from "./TypeGlyph";

interface Props {
  layout: GalaxyLayout;
  index: number;
  item: OpportunityWithMatch;
}

const WIDTH = 232;
const GAP = 22;
const v = new Vector3();
const pos = new Float32Array(3);

const box: CSSProperties = {
  background: COLORS.panel,
  color: COLORS.fg,
  border: `1px solid ${COLORS.dim}`,
  borderRadius: 0,
  padding: "8px 10px 9px",
  fontFamily: FONT_MONO,
  textAlign: "left",
  boxShadow: "none",
  position: "absolute",
  left: 0,
  top: 0,
};
const label: CSSProperties = { fontSize: 10, letterSpacing: "0.06em", textTransform: "uppercase", color: COLORS.dim };

export function HoverTooltip({ layout, index, item }: Props) {
  const sim = useSim();
  const camera = useThree((s) => s.camera);
  const canvasW = useThree((s) => s.size.width);
  const canvasH = useThree((s) => s.size.height);
  const group = useRef<Group>(null);
  const el = useRef<HTMLDivElement>(null);
  const cd = useMemo(() => countdownParts(item.deadline, Date.now()), [item.deadline]);
  const w = Math.min(WIDTH, canvasW - 12);

  useFrame(() => {
    const g = group.current;
    const box = el.current;
    if (!g || !box) return;
    layoutPosition(layout, index, sim.time, pos);
    g.position.set(pos[0]!, pos[1]!, pos[2]!);
    // Beside the orb, flipped to its left near the right edge and clamped inside the canvas; when neither side fits
    // (phones) it sits above / below the orb instead.
    v.set(pos[0]!, pos[1]!, pos[2]!).project(camera);
    const x = (v.x * 0.5 + 0.5) * canvasW;
    const y = (0.5 - v.y * 0.5) * canvasH;
    const h = box.offsetHeight || 110;
    let left = x + GAP;
    if (left + w > canvasW - 6) left = x - GAP - w;
    left = Math.max(6, Math.min(left, canvasW - w - 6));
    let top = y - h / 2;
    if (x > left - 12 && x < left + w + 12) top = y > h + 30 ? y - h - 18 : y + 18;
    top = Math.max(6, Math.min(top, canvasH - h - 6));
    box.style.transform = `translate(${Math.round(left - x)}px, ${Math.round(top - y)}px)`;
  });

  return (
    <group ref={group}>
      <Html zIndexRange={[40, 0]} style={{ pointerEvents: "none", width: 0, height: 0 }}>
        <div ref={el} role="tooltip" style={{ ...box, width: w }}>
          <div style={{ ...label, display: "flex", alignItems: "center", gap: 6, color: COLORS.fg }}>
            <TypeGlyph type={item.type} size={10} />
            <span>{TYPE_LABEL[item.type]}</span>
            <span style={{ marginLeft: "auto", color: COLORS.dim }}>MATCH {Math.round(item.match.score)}</span>
          </div>
          <div
            style={{
              margin: "7px 0 3px",
              fontSize: 12,
              fontWeight: 400,
              lineHeight: 1.3,
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {item.title}
          </div>
          <div style={{ ...label, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.org}</div>
          <div style={{ marginTop: 8, paddingTop: 7, borderTop: `1px dotted ${COLORS.line}`, display: "flex", alignItems: "baseline", gap: 8 }}>
            {cd.urgent ? <span aria-hidden style={{ width: 6, height: 6, background: COLORS.red, alignSelf: "center" }} /> : null}
            <span style={label}>{cd.label}</span>
            <span style={{ marginLeft: "auto", fontFamily: FONT_DOT, fontSize: 18, fontWeight: 500, lineHeight: 1, letterSpacing: "0.04em", color: "#f2f2f2" }}>{cd.value}</span>
          </div>
        </div>
      </Html>
    </group>
  );
}
