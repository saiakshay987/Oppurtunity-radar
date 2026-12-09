import { animate, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { stepEase } from "@/lib/motion";

/** Counts an integer from its previous value to `value` in ~12 discrete steps (mechanical, like a counter). Instant under reduced motion. */
export function CountUp({ value, duration = 0.6 }: { value: number; duration?: number }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(reduce ? value : 0);
  const from = useRef(0);

  useEffect(() => {
    if (reduce) {
      setShown(value);
      from.current = value;
      return;
    }
    const controls = animate(from.current, value, {
      duration,
      ease: stepEase(12),
      onUpdate: (v) => setShown(Math.round(v)),
      onComplete: () => {
        from.current = value;
      },
    });
    return () => controls.stop();
  }, [value, duration, reduce]);

  return <span className="tabular-nums">{shown}</span>;
}
