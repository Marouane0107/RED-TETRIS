// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Leaderboard } from "../src/components/Leaderboard";

it("renders loading, ordered scores, empty and unavailable states across filters", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let complete!: (value: Response) => void;
  const fetcher = vi.fn().mockReturnValueOnce(new Promise<Response>((resolve) => { complete = resolve; }))
    .mockResolvedValueOnce(Response.json({ entries: [] }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", fetcher);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  async function select(index: number, value: string) {
    const field = container.querySelectorAll("select")[index]!;
    await act(async () => {
      field.value = value;
      field.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  try {
    await act(async () => root.render(<Leaderboard />));
    expect(container.textContent).toContain("Loading scores");
    await act(async () => complete(Response.json({ entries: [
      { playerName: "Ada", score: 800, roundId: "first" }, { playerName: "Grace", score: 300, roundId: "second" },
    ] })));
    expect([...container.querySelectorAll("ol li")].map((item) => item.textContent)).toEqual(["Ada800", "Grace300"]);
    expect(container.textContent).toContain("not verified identities");
    await select(0, "invisible");
    expect(container.textContent).toContain("No scores in this bracket yet");
    await select(1, "multiplayer");
    expect(container.textContent).toContain("Leaderboard unavailable");
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      "/api/bonus/leaderboard?ruleset=speed&mode=solo",
      "/api/bonus/leaderboard?ruleset=invisible&mode=solo",
      "/api/bonus/leaderboard?ruleset=invisible&mode=multiplayer",
    ]);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});