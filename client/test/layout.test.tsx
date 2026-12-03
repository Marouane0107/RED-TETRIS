import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { GameLayout } from "../src/components/GameLayout";
import { initialClientState, type ClientState } from "../src/state/gameReducer";

describe("GameLayout", () => {
  it("renders all foundation layout sections", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <GameLayout roomName="practice" playerName="Ada" state={initialClientState} />
      </MemoryRouter>,
    );

    expect(html).toContain("Red Tetris");
    expect(html).toContain("Socket.IO: Connecting");
    expect(html).toContain("Playfield");
    expect(html).toContain("Room Info");
    expect(html).toContain("Host Controls");
    expect(html).toContain("Opponent Spectra");
    expect(html).toContain("Game Result");
  });

  it("displays request error banner when present", () => {
    const stateWithError: ClientState = {
      ...initialClientState,
      ui: {
        ...initialClientState.ui,
        requestError: { code: "ROUND_RUNNING", message: "Wait for the current round to finish." },
      },
    };

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <GameLayout roomName="practice" playerName="Ada" state={stateWithError} />
      </MemoryRouter>,
    );

    expect(html).toContain("ROUND_RUNNING");
    expect(html).toContain("Wait for the current round to finish.");
  });

  it("renders host role, opponents, game result, and disconnected status detail", () => {
    const hostState: ClientState = {
      gameplay: {
        player: { id: "p1", name: "Ada" },
        room: {
          room: "practice",
          hostId: "p1",
          players: [
            { id: "p1", name: "Ada", status: "won" },
            { id: "p2", name: "Grace", status: "eliminated" },
          ],
          phase: "finished",
          mode: "multiplayer",
          roundId: "round-1",
        },
        roundId: "round-1",
        playerState: null,
        opponents: [{ id: "p2", name: "Grace", heights: [0, 2, 0, 0, 0, 0, 0, 0, 0, 0] }],
        result: { roundId: "round-1", mode: "multiplayer", winner: { id: "p1", name: "Ada" } },
      },
      ui: {
        connectionStatus: "disconnected",
        connectionError: "io server disconnect",
        requestError: null,
      },
    };

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <GameLayout roomName="practice" playerName="Ada" state={hostState} />
      </MemoryRouter>,
    );

    expect(html).toContain("You are the room host.");
    expect(html).toContain("Grace");
    expect(html).toContain("Winner: Ada");
    expect(html).toContain("Socket.IO: Disconnected");
    expect(html).toContain("(io server disconnect)");
    expect(html.match(/class="board-cell /g) ?? []).toHaveLength(200);
    expect(html.match(/class="spectrum-column"/g) ?? []).toHaveLength(10);
    expect(html).not.toMatch(/<(canvas|svg|table)\b/i);
  });
});
