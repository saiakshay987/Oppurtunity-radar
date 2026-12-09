export type ArtName = "radar" | "search" | "board" | "calendar" | "database" | "alert" | "upload";

// '#' = dot, 'r' = signal-red dot (errors only), '.' = empty
const ART: Record<Exclude<ArtName, "radar">, string[]> = {
  search: [
    "...#####.....",
    "..#.....#....",
    ".#.......#...",
    ".#.......#...",
    ".#.......#...",
    ".#.......#...",
    "..#.....#....",
    "...#####.#...",
    ".........##..",
    "..........##.",
    "...........##",
  ],
  board: [
    "###..###..###",
    "###..###..###",
    ".............",
    "###..###.....",
    "###..###.....",
    ".............",
    "###..........",
    "###..........",
  ],
  calendar: [
    ".###########.",
    ".#.........#.",
    ".###########.",
    ".#.#.#.#.#.#.",
    ".#.........#.",
    ".#.#.#.#.#.#.",
    ".#.........#.",
    ".#.#.#.#.#.#.",
    ".#.........#.",
    ".###########.",
  ],
  database: [
    "..#######..",
    ".#.......#.",
    ".#.......#.",
    "..#######..",
    ".#.......#.",
    ".#.......#.",
    "..#######..",
    ".#.......#.",
    ".#.......#.",
    "..#######..",
  ],
  upload: [
    "......#......",
    ".....###.....",
    "....#####....",
    ".....###.....",
    ".....###.....",
    ".....###.....",
    ".............",
    "#############",
  ],
  alert: [
    "......#......",
    ".....#.#.....",
    ".....#r#.....",
    "....#.r.#....",
    "....#.r.#....",
    "...#..r..#...",
    "...#.....#...",
    "..#...r...#..",
    "..#.......#..",
    ".###########.",
  ],
};

/** Radar: two rings, a crosshair dot and a sweep line, generated on a 13x13 grid. */
function radar(): string[] {
  const n = 13;
  const c = 6;
  return Array.from({ length: n }, (_, y) =>
    Array.from({ length: n }, (_, x) => {
      const d = Math.hypot(x - c, y - c);
      if (d < 0.6) return "#";
      if (Math.abs(d - 6) < 0.55 || Math.abs(d - 3) < 0.5) return "#";
      // sweep: the up-right diagonal
      if (x > c && y < c && x - c === c - y && d < 5.8) return "#";
      return ".";
    }).join(""),
  );
}

/** Dot-matrix pixel-art illustration (round dots on a square grid). Decorative. */
export function PixelArt({ name = "radar", cell = 6, className = "" }: { name?: ArtName; cell?: number; className?: string }) {
  const rows = name === "radar" ? radar() : ART[name];
  const w = rows[0]?.length ?? 0;
  return (
    <svg
      width={w * cell}
      height={rows.length * cell}
      viewBox={`0 0 ${w} ${rows.length}`}
      className={className}
      aria-hidden
      focusable="false"
    >
      {rows.flatMap((row, y) =>
        [...row].map((ch, x) =>
          ch === "." ? null : <circle key={`${x}-${y}`} cx={x + 0.5} cy={y + 0.5} r={0.36} fill={ch === "r" ? "var(--color-red)" : "currentColor"} />,
        ),
      )}
    </svg>
  );
}
