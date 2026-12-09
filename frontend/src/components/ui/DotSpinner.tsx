// outer ring clockwise from the top-left cell: grid positions 0,1,2,5,8,7,6,3
const RING = [0, 1, 2, 5, 8, 7, 6, 3];

/** 3x3 dot matrix; the eight outer dots light up in turn. Inherits the text colour.
 *  Decorative unless `label` is given (then it is a status region with that name). */
export function DotSpinner({ className = "", label }: { className?: string; label?: string }) {
  const a11y = label ? ({ role: "status", "aria-label": label } as const) : ({ "aria-hidden": true } as const);
  return (
    <span className={`dot-spinner ${className}`} {...a11y}>
      {Array.from({ length: 9 }, (_, cell) => {
        const i = RING.indexOf(cell);
        return i === -1 ? <i key={cell} className="core" /> : <i key={cell} style={{ "--i": i } as React.CSSProperties} />;
      })}
    </span>
  );
}
