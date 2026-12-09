// Which opportunities the galaxy draws (owner: FINAL-UI agent). Pure, no three.js: HomePage imports it for the hero copy.
//
// Thousands of nodes turn any scatter into a blob, so only the top GALAXY_TOP by match score are drawn, plus anything
// due within GALAXY_DUE_DAYS days (highest scores first) until GALAXY_MAX orbs are on screen.
import type { OpportunityWithMatch } from "@/api/types";

export const GALAXY_TOP = 250;
export const GALAXY_MAX = 300;
export const GALAXY_DUE_DAYS = 7;

const DAY = 86_400_000;

const score = (o: OpportunityWithMatch) => (Number.isFinite(o.match?.score) ? o.match.score : 0);

export function selectGalaxyItems<T extends OpportunityWithMatch>(items: readonly T[], now: number = Date.now()): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const o of items) {
    if (seen.has(o.id)) continue;
    seen.add(o.id);
    unique.push(o);
  }
  unique.sort((a, b) => score(b) - score(a) || (a.id < b.id ? -1 : 1));
  const out = unique.slice(0, GALAXY_TOP);
  for (let i = GALAXY_TOP; i < unique.length && out.length < GALAXY_MAX; i++) {
    const o = unique[i]!;
    if (!o.deadline) continue;
    const days = (Date.parse(o.deadline) - now) / DAY;
    if (days >= 0 && days <= GALAXY_DUE_DAYS) out.push(o);
  }
  return out;
}
