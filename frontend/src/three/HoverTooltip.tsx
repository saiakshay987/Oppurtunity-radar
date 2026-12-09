// Tooltip anchored to a node in 3D space (owner: 3D agent).
// Square, 1px-bordered mono box: no glass, no blur, no shadow. Countdown in the dot-matrix face (Doto) when it
// is loaded, otherwise mono. Red is only a small square marker for items closing in < 3 days (never red text).
import { Html } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { useMemo, type CSSProperties } from "react";
import { Vector3 } from "three";
import type { OpportunityWithMatch } from "@/api/types";
import { COLORS, FONT_DOT, FONT_MONO, TYPE_LABEL } from "./constants";
import { countdownParts } from "./format";
import { TypeGlyph } from "./TypeGlyph";

interface Props {
  item: OpportunityWithMatch;
  position: [number, number, number];
}

const WIDTH = 232;
const GAP = 18;

const box: CSSProperties = {
  width: WIDTH,
  background: COLORS.bg,
  color: COLORS.fg,
  border: `1px solid ${COLORS.fg}`,
  borderRadius: 0,
  padding: "8px 10px 9px",
  fontFamily: FONT_MONO,
  textAlign: "left",
  boxShadow: "none",
};
const label: CSSProperties = { fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: COLORS.dim };

export function HoverTooltip({ item, position }: Props) {
  const cd = useMemo(() => countdownParts(item.deadline, Date.now()), [item.deadline]);
  const camera = useThree((s) => s.camera);
  const canvasW = useThree((s) => s.size.width);
  const canvasH = useThree((s) => s.size.height);
  const w = Math.min(WIDTH, canvasW - 12);
  // Beside the node, flipped to its left near the right edge, clamped inside the canvas; when it is too narrow
  // for either side (phones) it sits above / below the node instead.
  const transform = useMemo(() => {
    const v = new Vector3(...position).project(camera);
    const x = (v.x * 0.5 + 0.5) * canvasW;
    const y = (0.5 - v.y * 0.5) * canvasH;
    let left = x + GAP;
    if (left + w > canvasW - 6) left = x - GAP - w;
    left = Math.max(6, Math.min(left, canvasW - w - 6));
    const overlapsNode = x > left - 10 && x < left + w + 10;
    if (!overlapsNode) return `translate(${left - x}px, -50%)`;
    return y > 150 ? `translate(${left - x}px, calc(-100% - 16px))` : `translate(${left - x}px, 16px)`;
  }, [position, camera, canvasW, canvasH, w]);

  return (
    <Html position={position} zIndexRange={[40, 0]} style={{ pointerEvents: "none" }}>
      <div role="tooltip" style={{ ...box, width: w, transform }}>
        <div style={{ ...label, display: "flex", alignItems: "center", gap: 6, color: COLORS.fg }}>
          <TypeGlyph type={item.type} size={10} />
          <span>{TYPE_LABEL[item.type]}</span>
          <span style={{ marginLeft: "auto", color: COLORS.dim }}>MATCH {Math.round(item.match.score)}</span>
        </div>
        <div
          style={{
            margin: "7px 0 3px",
            fontSize: 12,
            fontWeight: 700,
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
          <span style={{ marginLeft: "auto", fontFamily: FONT_DOT, fontSize: 18, lineHeight: 1, letterSpacing: "0.04em" }}>{cd.value}</span>
        </div>
      </div>
    </Html>
  );
}
