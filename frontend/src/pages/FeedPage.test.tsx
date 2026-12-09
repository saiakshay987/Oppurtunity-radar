// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { installFakeApi, makeOpp, renderWithProviders } from "@/test/utils";
import FeedPage from "./FeedPage";

function setup(route = "/feed") {
  const items = [
    makeOpp({ title: "Hack the Planet", type: "hackathon" }),
    makeOpp({ title: "Backend Intern", type: "internship" }),
    makeOpp({ title: "Platform Engineer", type: "job" }),
  ];
  const api = installFakeApi(items);
  renderWithProviders(<FeedPage />, { route });
  return { api, items };
}

const location = () => screen.getByTestId("location").textContent ?? "";
const urlParams = () => new URLSearchParams(location().split("?")[1] ?? "");
/** Waits until the latest list request satisfies `check`. */
const lastRequest = (api: ReturnType<typeof installFakeApi>, check: (p: URLSearchParams) => void) =>
  waitFor(() => check(api.lastListParams()));

describe("Feed filters", () => {
  it("defaults to India-or-remote, best match, no other filters", async () => {
    const { api } = setup();
    expect(await screen.findByText("Hack the Planet")).toBeInTheDocument();
    const p = api.lastListParams();
    expect(p.get("country")).toBe("IN");
    expect(p.get("sort")).toBe("score");
    for (const k of ["type", "remote", "min_score", "due_within_days", "status", "q"]) expect(p.has(k)).toBe(false);
    expect(screen.getByRole("button", { name: /india or remote/i })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("3 opportunities")).toBeInTheDocument();
  });

  it("type segment filters the list and writes ?type= to the URL", async () => {
    const { api } = setup();
    await screen.findByText("Hack the Planet");
    const group = screen.getByRole("group", { name: "Type" });
    await userEvent.click(screen.getByRole("button", { name: "Hackathons" }));

    await lastRequest(api, (p) => expect(p.get("type")).toBe("hackathon"));
    expect(urlParams().get("type")).toBe("hackathon");
    expect(group.querySelector('[aria-pressed="true"]')).toHaveTextContent("Hackathons");
    await waitFor(() => expect(screen.queryByText("Backend Intern")).not.toBeInTheDocument());
    expect(screen.getByText("Hack the Planet")).toBeInTheDocument();
  });

  it("remote switch, due-in chips, min score, status and sort reach the API and the URL", async () => {
    const { api } = setup();
    await screen.findByText("Hack the Planet");

    await userEvent.click(screen.getByRole("switch", { name: "Remote only" }));
    await lastRequest(api, (p) => expect(p.get("remote")).toBe("true"));

    await userEvent.click(screen.getByRole("button", { name: "7d" }));
    await lastRequest(api, (p) => expect(p.get("due_within_days")).toBe("7"));
    expect(screen.getByRole("button", { name: "7d" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.change(screen.getByRole("slider"), { target: { value: "60" } });
    await lastRequest(api, (p) => expect(p.get("min_score")).toBe("60"));

    await userEvent.selectOptions(screen.getByLabelText("Status"), "applied");
    await lastRequest(api, (p) => {
      expect(p.get("status")).toBe("applied");
      expect(p.get("include_expired")).toBe("true"); // explicit status views include old items
    });

    await userEvent.selectOptions(screen.getByLabelText("Sort by"), "deadline");
    await lastRequest(api, (p) => expect(p.get("sort")).toBe("deadline"));

    const u = urlParams();
    expect(Object.fromEntries(u)).toEqual({ remote: "1", due: "7", min: "60", status: "applied", sort: "deadline" });
  });

  it("clicking an active due chip again clears it", async () => {
    const { api } = setup();
    await screen.findByText("Hack the Planet");
    await userEvent.click(screen.getByRole("button", { name: "3d" }));
    await lastRequest(api, (p) => expect(p.get("due_within_days")).toBe("3"));
    await userEvent.click(screen.getByRole("button", { name: "3d" }));
    await lastRequest(api, (p) => expect(p.has("due_within_days")).toBe(false));
    expect(urlParams().has("due")).toBe(false);
  });

  it("country: toggling India-or-remote off means anywhere (?country=any), a picked country is sent as-is", async () => {
    const { api } = setup();
    await screen.findByText("Hack the Planet");
    await userEvent.click(screen.getByRole("button", { name: /india or remote/i }));
    await lastRequest(api, (p) => expect(p.has("country")).toBe(false));
    expect(urlParams().get("country")).toBe("any");

    await userEvent.selectOptions(screen.getByLabelText("Country"), "US");
    await lastRequest(api, (p) => expect(p.get("country")).toBe("US"));
    expect(urlParams().get("country")).toBe("US");
  });

  it("restores filters from a deep link and Reset clears them (keeping sort)", async () => {
    const { api } = setup("/feed?type=hackathon&remote=1&min=60&due=7&sort=deadline&q=ml&id=opp-x");
    await lastRequest(api, (p) => {
      expect(p.get("type")).toBe("hackathon");
      expect(p.get("remote")).toBe("true");
      expect(p.get("min_score")).toBe("60");
      expect(p.get("due_within_days")).toBe("7");
      expect(p.get("sort")).toBe("deadline");
      expect(p.get("q")).toBe("ml");
    });
    expect(screen.getByRole("switch", { name: "Remote only" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("slider")).toHaveValue("60");

    await userEvent.click(screen.getByRole("button", { name: "Reset" }));
    await lastRequest(api, (p) => {
      for (const k of ["type", "remote", "min_score", "due_within_days", "q"]) expect(p.has(k)).toBe(false);
      expect(p.get("country")).toBe("IN");
      expect(p.get("sort")).toBe("deadline");
    });
    // unrelated params (the open drawer) survive filter changes
    expect(Object.fromEntries(urlParams())).toEqual({ sort: "deadline", id: "opp-x" });
  });

  it("ignores junk URL values instead of sending them", async () => {
    const { api } = setup("/feed?type=party&min=500&due=-3&status=ghosted&sort=random");
    await screen.findByText("Hack the Planet");
    const p = api.lastListParams();
    expect(p.has("type")).toBe(false);
    expect(p.get("min_score")).toBe("100"); // clamped
    expect(p.has("due_within_days")).toBe(false);
    expect(p.has("status")).toBe(false);
    expect(p.get("sort")).toBe("score");
  });

  it("shows the empty state with Clear filters when nothing matches", async () => {
    const { api } = setup("/feed?type=event");
    expect(await screen.findByText("No opportunities match")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /clear filters/i }));
    await lastRequest(api, (p) => expect(p.has("type")).toBe(false));
    expect(await screen.findByText("Hack the Planet")).toBeInTheDocument();
  });
});
