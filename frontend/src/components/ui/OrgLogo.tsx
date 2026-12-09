import { useState } from "react";
import { hueOf, initials } from "@/lib/format";

const SIZES = { sm: "size-8 text-[11px] rounded-lg", md: "size-10 text-xs rounded-xl", lg: "size-14 text-base rounded-2xl" };

/** Org logo with a deterministic initials fallback (also used when the image 404s). */
export function OrgLogo({ org, src, size = "md" }: { org: string; src: string | null; size?: keyof typeof SIZES }) {
  const [broken, setBroken] = useState(false);
  const hue = hueOf(org);
  const box = `${SIZES[size]} shrink-0 overflow-hidden border border-line`;
  if (src && !broken) {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className={`${box} bg-white object-contain p-1`}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={`${box} grid place-items-center font-semibold tracking-wide`}
      style={{
        background: `linear-gradient(135deg, hsl(${hue} 70% 32% / .55), hsl(${(hue + 50) % 360} 70% 22% / .55))`,
        color: `hsl(${hue} 90% 82%)`,
      }}
    >
      {initials(org)}
    </span>
  );
}
