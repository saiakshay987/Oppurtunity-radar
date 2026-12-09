// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { Contact, OpportunityWithMatch } from "@/api/types";
import { inDays, installFakeApi, makeOpp, renderWithProviders } from "@/test/utils";
import { OpportunityCard } from "./OpportunityCard";

function renderCard(over: Partial<OpportunityWithMatch> = {}) {
  const item = makeOpp(over);
  const api = installFakeApi([item]);
  const utils = renderWithProviders(<OpportunityCard item={item} />, { route: "/feed" });
  const card = screen.getByRole("article", { name: `${item.title} at ${item.org}` });
  return { item, api, card, ...utils };
}

/** The visible badge pill (the element carrying the colour classes). */
function badge(card: HTMLElement): HTMLElement {
  return within(card).getByLabelText(/deadline/i);
}

const contact = (c: Partial<Contact>): Contact => ({ email: null, website: null, linkedin: null, person: null, ...c });

describe("OpportunityCard deadline badge", () => {
  // urgent = red fill + white text, soon = white outline + blinking dot, ok = plain outline (same 3 / 7 day boundaries as before)
  it.each([
    ["urgent (red fill) when under 3 days", 1.5, "urgent", ["bg-red", "text-white"]],
    ["urgent just before the 3-day boundary", 2.9, "urgent", ["bg-red", "text-white"]],
    ["soon (outline + blinking dot) from 3 to under 7 days", 3.1, "soon", ["border-fg", "text-fg"]],
    ["soon at 6.5 days", 6.5, "soon", ["border-fg", "text-fg"]],
    ["ok (plain outline) at 7 days and beyond", 7.2, "ok", ["border-line-strong", "text-fg"]],
    ["ok far out", 40, "ok", ["border-line-strong", "text-fg"]],
  ])("is %s", (_name, days, level, classes) => {
    const { card } = renderCard({ deadline: inDays(days) });
    const el = badge(card);
    expect(el).toHaveAttribute("data-level", level);
    expect(el).toHaveClass(...(classes as string[]));
    expect(el).toHaveTextContent(/left$/);
    // only the urgent badge is red; only the soon badge blinks
    expect(el.className.includes("bg-red")).toBe(level === "urgent");
    expect(!!el.querySelector(".animate-blink")).toBe(level === "soon");
  });

  it("is a dotted-outline 'Rolling' when there is no deadline", () => {
    const { card } = renderCard({ deadline: null, deadline_source: "none" });
    const el = within(card).getByLabelText("Rolling deadline");
    expect(el).toHaveTextContent("Rolling");
    expect(el).toHaveAttribute("data-level", "rolling");
    expect(el).toHaveClass("border-dotted", "text-fg-muted");
    expect(el.className).not.toMatch(/bg-red/);
  });

  it("says Closed for a past deadline", () => {
    const { card } = renderCard({ deadline: inDays(-1) });
    expect(badge(card)).toHaveTextContent("Closed");
    expect(badge(card)).toHaveAttribute("data-level", "expired");
    expect(badge(card)).toHaveClass("text-fg-subtle");
  });

  it("marks an inferred deadline as approximate", () => {
    const { card } = renderCard({ deadline: inDays(5), deadline_source: "inferred" });
    expect(badge(card).textContent).toMatch(/^~\d+d \d+h left$/);
    expect(within(card).getByRole("tooltip")).toHaveTextContent("(estimated)");
  });
});

describe("OpportunityCard Contact button", () => {
  const contactLink = (card: HTMLElement) => within(card).queryByRole("link", { name: /^contact/i });

  it("is hidden when the opportunity has no contact", () => {
    const { card } = renderCard({ contact: null });
    expect(contactLink(card)).toBeNull();
  });

  it("is hidden when the contact object has no usable route (person only)", () => {
    const { card } = renderCard({ contact: contact({ person: "Priya" }) });
    expect(contactLink(card)).toBeNull();
  });

  it("prefers email (mailto, same tab) over LinkedIn and website", () => {
    const { card } = renderCard({
      contact: contact({ email: "jobs@acme.ai", linkedin: "https://linkedin.com/company/acme", website: "https://acme.ai" }),
    });
    const a = contactLink(card)!;
    expect(a).toHaveAttribute("href", "mailto:jobs@acme.ai");
    expect(a).not.toHaveAttribute("target");
  });

  it("falls back to LinkedIn, then website, opening in a new tab", () => {
    const { card } = renderCard({ contact: contact({ linkedin: "https://linkedin.com/company/acme", website: "https://acme.ai" }) });
    const a = contactLink(card)!;
    expect(a).toHaveAttribute("href", "https://linkedin.com/company/acme");
    expect(a).toHaveAttribute("target", "_blank");
    expect(a).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("uses the website when it is the only route", () => {
    const { card } = renderCard({ contact: contact({ website: "https://acme.ai/careers" }) });
    expect(contactLink(card)).toHaveAttribute("href", "https://acme.ai/careers");
  });
});

describe("OpportunityCard Apply link", () => {
  it("points at the opportunity URL and opens safely in a new tab", () => {
    const { card, item } = renderCard({ url: "https://jobs.lever.co/acme/123?utm_source=x" });
    const apply = within(card).getByRole("link", { name: /^apply/i });
    expect(apply).toHaveAttribute("href", item.url);
    expect(apply).toHaveAttribute("target", "_blank");
    expect(apply).toHaveAttribute("rel", "noopener noreferrer");
    expect(apply).toHaveAccessibleName(`Apply (opens in a new tab) for ${item.title}`);
  });

  it("is always rendered, even without contact or deadline", () => {
    const { card } = renderCard({ contact: null, deadline: null, deadline_source: "none" });
    expect(within(card).getByRole("link", { name: /^apply/i })).toBeInTheDocument();
  });
});

describe("OpportunityCard actions", () => {
  it("Save sends a PATCH with status=saved", async () => {
    const { card, item, api } = renderCard();
    await userEvent.click(within(card).getByRole("button", { name: `Save ${item.title}` }));
    await waitFor(() => expect(api.patches).toEqual([{ id: item.id, body: { status: "saved" } }]));
  });

  it("a saved card offers Unsave, which returns it to new", async () => {
    const { card, item, api } = renderCard({ state: { status: "saved", notes: "", updated_at: null } });
    const btn = within(card).getByRole("button", { name: `Unsave ${item.title}` });
    expect(btn).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(btn);
    await waitFor(() => expect(api.patches).toEqual([{ id: item.id, body: { status: "new" } }]));
  });

  it("the status select PATCHes the chosen status", async () => {
    const { card, item, api } = renderCard();
    await userEvent.selectOptions(within(card).getByLabelText(`Status for ${item.title}`), "interview");
    await waitFor(() => expect(api.patches).toEqual([{ id: item.id, body: { status: "interview" } }]));
  });

  it("clicking the title opens the detail drawer via ?id=", async () => {
    const { card, item } = renderCard();
    await userEvent.click(within(card).getByRole("button", { name: item.title }));
    expect(screen.getByTestId("location")).toHaveTextContent(`/feed?id=${item.id}`);
  });
});
