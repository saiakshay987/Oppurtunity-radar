import type { Opportunity } from "@/api/types";

export type ContactKind = "email" | "linkedin" | "website";
export interface ContactLink {
  kind: ContactKind;
  href: string;
  label: string;
}

/** Every contact route that exists, best first: email > LinkedIn > website. */
export function contactLinks(o: Pick<Opportunity, "contact">): ContactLink[] {
  const c = o.contact;
  if (!c) return [];
  const out: ContactLink[] = [];
  if (c.email) out.push({ kind: "email", href: `mailto:${c.email}`, label: c.email });
  if (c.linkedin) out.push({ kind: "linkedin", href: c.linkedin, label: "LinkedIn" });
  if (c.website) out.push({ kind: "website", href: c.website, label: c.website.replace(/^https?:\/\//, "").replace(/\/$/, "") });
  return out;
}

export function primaryContact(o: Pick<Opportunity, "contact">): ContactLink | null {
  return contactLinks(o)[0] ?? null;
}
