// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Status } from "@/api/types";
import { installFakeApi, makeOpp, renderWithProviders } from "@/test/utils";
import TrackerPage from "./TrackerPage";

// jsdom has no layout. Give every column a box (columns side by side, 300 px apart, in BOARD_COLUMNS
// order) and every card the top part of its column's box, so dnd-kit's collision detection works.
const COL_W = 200;
const COL_GAP = 100;
// Elements outside every column (the <DragOverlay> clone, whose rect dnd-kit uses for collisions)
// get the box of the card being dragged: its grip carries aria-pressed="true" during a drag.
function fakeRect(this: Element): DOMRect {
  const sections = Array.from(document.querySelectorAll("section[aria-label]"));
  const dragging = document.querySelector('[aria-roledescription="draggable"][aria-pressed="true"]');
  const col = this.closest("section[aria-label]") ?? dragging?.closest("section[aria-label]");
  const i = col ? sections.indexOf(col) : -1;
  if (i < 0) return new DOMRect(0, 0, 0, 0);
  const x = i * (COL_W + COL_GAP);
  return this === col ? new DOMRect(x, 0, COL_W, 600) : new DOMRect(x, 40, COL_W, 100);
}

beforeEach(() => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(fakeRect);
});
afterEach(() => vi.restoreAllMocks());

const column = (title: string) => screen.getByRole("region", { name: new RegExp(`^${title}, \\d+ items?$`) });

/** Keyboard drag: Space on the grip picks up, each ArrowRight moves 25 px (dnd-kit default), Space drops. */
async function keyboardDrag(title: string, columnsRight: number) {
  const grip = screen.getByRole("button", { name: new RegExp(`^Drag ${title}\\.`) });
  grip.focus();
  await act(async () => {
    fireEvent.keyDown(grip, { key: " ", code: "Space" });
    // dnd-kit's KeyboardSensor attaches its document keydown listener in a setTimeout after pick-up
    await new Promise((r) => setTimeout(r, 0));
  });
  expect(grip).toHaveAttribute("aria-pressed", "true"); // drag is active
  const steps = ((COL_W + COL_GAP) / 25) * columnsRight;
  for (let s = 0; s < steps; s++) {
    await act(async () => {
      fireEvent.keyDown(document, { key: "ArrowRight", code: "ArrowRight" });
    });
  }
  await act(async () => {
    fireEvent.keyDown(document, { key: " ", code: "Space" });
  });
}

function setup() {
  const st = (status: Status) => ({ status, notes: "", updated_at: null });
  const items = [
    makeOpp({ id: "a", title: "Alpha Intern", state: st("saved") }),
    makeOpp({ id: "b", title: "Beta Hackathon", type: "hackathon", state: st("applied") }),
    makeOpp({ id: "c", title: "Gamma Role", type: "job", state: st("new") }), // not on the board
  ];
  const api = installFakeApi(items);
  renderWithProviders(<TrackerPage />, { route: "/tracker" });
  return { api };
}

describe("Tracker Kanban", () => {
  it("asks only for board statuses and places cards in their columns", async () => {
    const { api } = setup();
    await screen.findByText("Alpha Intern");
    expect(api.lastListParams().get("status")).toBe("saved,applied,oa,interview,offer,rejected");
    expect(within(column("Saved")).getByText("Alpha Intern")).toBeInTheDocument();
    expect(within(column("Applied")).getByText("Beta Hackathon")).toBeInTheDocument();
    expect(screen.queryByText("Gamma Role")).not.toBeInTheDocument();
    expect(screen.getByText(/2 tracked · 1 past the application stage/)).toBeInTheDocument();
  });

  it("dragging a card to another column PATCHes the new status and moves it optimistically", async () => {
    const { api } = setup();
    await screen.findByText("Alpha Intern");

    await keyboardDrag("Alpha Intern", 1); // Saved -> Applied

    await waitFor(() => expect(api.patches).toEqual([{ id: "a", body: { status: "applied" } }]));
    await waitFor(() => expect(within(column("Applied")).getByText("Alpha Intern")).toBeInTheDocument());
    expect(within(column("Saved")).queryByText("Alpha Intern")).not.toBeInTheDocument();
    expect(await screen.findByText("Moved to Applied")).toBeInTheDocument();
  });

  it("Undo in the toast moves the card back", async () => {
    const { api } = setup();
    await screen.findByText("Alpha Intern");
    await keyboardDrag("Alpha Intern", 2); // Saved -> Online assessment
    await waitFor(() => expect(api.patches.at(-1)).toEqual({ id: "a", body: { status: "oa" } }));

    const toastEl = (await screen.findByText("Moved to Online assessment")).closest("li") as HTMLElement;
    await userEvent.click(within(toastEl).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(api.patches.at(-1)).toEqual({ id: "a", body: { status: "saved" } }));
    await waitFor(() => expect(within(column("Saved")).getByText("Alpha Intern")).toBeInTheDocument());
  });

  it("dropping back on the same column sends nothing", async () => {
    const { api } = setup();
    await screen.findByText("Alpha Intern");
    await keyboardDrag("Alpha Intern", 0);
    await new Promise((r) => setTimeout(r, 50));
    expect(api.patches).toEqual([]);
    expect(within(column("Saved")).getByText("Alpha Intern")).toBeInTheDocument();
  });

  it("rolls back when the server rejects the change", async () => {
    const { api } = setup();
    await screen.findByText("Alpha Intern");
    api.failPatches = 500;
    await keyboardDrag("Alpha Intern", 1);
    expect(await screen.findByText("Server error")).toBeInTheDocument();
    expect(api.patches).toEqual([{ id: "a", body: { status: "applied" } }]);
    await waitFor(() => expect(within(column("Saved")).getByText("Alpha Intern")).toBeInTheDocument());
  });
});
