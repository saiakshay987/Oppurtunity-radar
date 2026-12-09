import { useState } from "react";
import { initials } from "@/lib/format";

const SIZES = { sm: "size-8 text-[11px]", md: "size-10 text-[13px]", lg: "size-14 text-lg" };

/** Org logo in a square frame (greyscale), with an initials fallback in the dot-matrix font (also used when the image 404s). */
export function OrgLogo({ org, src, size = "md" }: { org: string; src: string | null; size?: keyof typeof SIZES }) {
  const [broken, setBroken] = useState(false);
  const box = `${SIZES[size]} shrink-0 overflow-hidden border border-line-strong`;
  if (src && !broken) {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className={`${box} bg-[#e8e8e8] object-contain p-1 grayscale contrast-125`}
      />
    );
  }
  return (
    <span aria-hidden className={`${box} dm grid place-items-center bg-surface tracking-wider text-fg`}>
      {initials(org)}
    </span>
  );
}
