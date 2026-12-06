import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { GameLayout } from "../src/components/GameLayout";
import { initialClientState, type ClientState, type PendingCommand } from "../src/state/gameReducer";

function makeState(overrides: Partial<ClientState> = {}): ClientState {
  return {
    gameplay: {
      player: null,
      room: null,
      roundId: null,
      playerState: null,
      opponents: [],
      result: null,
      ...overrides.gameplay,
    },
    ui: {
      connectionStatus: "connected",
      connectionError: null,
      admission: "admitted",
      admissionError: null,
      admissionTimedOut: false,
      requestError: null,
      commandTimedOut: false,
      pendingCommand: null,
      ...overrides.ui,
    },
  };
}

function renderLayout(state: ClientState): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <GameLayout
        roomName="practice"
        playerName="Ada"
        state={state}
        onSelectRuleset={() => {}}
        onStart={() => {}}
        onRestart={() => {}}
      />
    </MemoryRouter>,
  );
}

const lobbyHost = makeState({
  gameplay: {
    player: { id: "p1", name: "Ada" },
    room: {
      room: "practice",
      hostId: "p1",
      players: [
        { id: "p1", name: "Ada", status: "waiting" },
        { id: "p2", name: "Grace", status: "waiting" },
      ],
      phase: "lobby",
      mode: null,
      roundId: null,
    },
    roundId: null,
  },
});

const finishedHost = makeState({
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
    result: { roundId: "round-1", mode: "multiplayer", winner: { id: "p1", name: "Ada" } },
  },
});

const pendingStart = makeState({
  ...lobbyHost,
  ui: { ...lobbyHost.ui, pendingCommand: "start" as PendingCommand },
});

describe("GameLayout", () => {
  it("renders zero and earned scores from private snapshots only in bonus rounds", () => {
    const room = finishedHost.gameplay.room!;
    if (room.phase === "lobby") throw new Error("Expected a round");
    for (const ruleset of ["classic", "speed", "invisible"] as const) {
      for (const score of [0, 300]) {
        const html = renderLayout({ ...finishedHost, gameplay: { ...finishedHost.gameplay,
          room: { ...room, ruleset },
          playerState: { roundId: room.roundId, playerId: "p1", board: [], activePiece: null, pieceIndex: 1, status: "won", score },
        } });
        if (ruleset === "classic") expect(html).not.toContain("<dt>Score</dt>");
        else expect(html).toContain(`<dt>Score</dt><dd>${score}</dd>`);
      }
    }
  });

  it("defaults to Classic and restricts selection to the connected host between rounds", () => {
    expect(renderLayout(lobbyHost)).toMatch(/<select><option value="classic" selected="">Classic/);
    expect(renderLayout(initialClientState)).toMatch(/<select disabled="">/);
    const guest = { ...lobbyHost, gameplay: { ...lobbyHost.gameplay, player: { id: "p2", name: "Grace" } } };
    expect(renderLayout(guest)).toMatch(/<select disabled="">/);
    const room = finishedHost.gameplay.room!;
    if (room.phase === "lobby") throw new Error("Expected a round");
    const running = { ...finishedHost, gameplay: { ...finishedHost.gameplay, room: { ...room, phase: "running", ruleset: "invisible" } as const } };
    expect(renderLayout(running)).toMatch(/<select disabled="">.*<option value="invisible" selected="">Invisible/);
    const finished = { ...finishedHost, gameplay: { ...finishedHost.gameplay, room: { ...room, ruleset: "invisible", nextRuleset: "speed" } as const } };
    expect(renderLayout(finished)).toMatch(/<select>.*<option value="speed" selected="">Speed/);
  });

  it("renders all foundation layout sections", () => {
    const html = renderLayout(initialClientState);

    expect(html).toContain("Red Tetris");
    expect(html).toContain("Connecting to the arena");
    expect(html).toContain("Playfield");
    expect(html).toContain("Room Info");
    expect(html).toContain("Members");
    expect(html).toContain("Host Controls");
    expect(html).toContain("Keyboard Controls");
    expect(html).toContain("Opponent Spectra");
    expect(html).toContain("Joining the arena");
    expect(html).not.toContain("Game Result");
    expect(html).not.toContain("Round ID");
  });

  it("renders the keyboard controls reference", () => {
    const html = renderLayout(initialClientState);

    expect(html).toContain("Move left / right");
    expect(html).toContain("Rotate clockwise");
    expect(html).toContain("Soft drop");
    expect(html).toContain("Hard drop");
    expect(html).toContain("Space");
  });

  it("displays request error banner when present", () => {
    const stateWithError = makeState({
      ui: {
        connectionStatus: "connecting",
        requestError: { code: "ROUND_RUNNING", message: "Wait for the current round to finish." },
      },
    });

    const html = renderLayout(stateWithError);

    expect(html).toContain("ROUND_RUNNING");
    expect(html).toContain("Wait for the current round to finish.");
  });

  it("renders host role, opponents, game result, and disconnected status detail", () => {
    const html = renderLayout(finishedHost);

    expect(html).toContain("You are the room host.");
    expect(html).toContain("Game Result");
    expect(html).toContain("Winner: Ada");
    expect(html).not.toMatch(/<(canvas|svg|table)\b/i);
  });

  it("renders membership with host identification and player statuses", () => {
    const html = renderLayout(finishedHost);

    expect(html).toContain('data-host="true"');
    expect(html).toContain("Host");
    expect(html).toContain('data-status="won"');
    expect(html).toContain('data-status="eliminated"');
    expect(html).toContain("Ada");
    expect(html).toContain("Grace");
  });

  it("enables Start only for the host in the lobby phase", () => {
    const html = renderLayout(lobbyHost);

    expect(/<button[^>]*disabled[^>]*>\s*Start Game/.test(html)).toBe(false);
    expect(/<button[^>]*disabled[^>]*>\s*Restart Game/.test(html)).toBe(true);
  });

  it("enables Restart only for the host in the finished phase", () => {
    const html = renderLayout(finishedHost);

    expect(/<button[^>]*disabled[^>]*>\s*Start Game/.test(html)).toBe(true);
    expect(/<button[^>]*disabled[^>]*>\s*Restart Game/.test(html)).toBe(false);
  });

  it("disables both controls for a non-host member", () => {
    const nonHost = makeState({
      gameplay: {
        player: { id: "p2", name: "Grace" },
        room: {
          room: "practice",
          hostId: "p1",
          players: [
            { id: "p1", name: "Ada", status: "waiting" },
            { id: "p2", name: "Grace", status: "waiting" },
          ],
          phase: "lobby",
          mode: null,
          roundId: null,
        },
        roundId: null,
      },
    });

    const html = renderLayout(nonHost);

    expect(html).toContain("Start and restart controls are reserved for the room host.");
    expect(/<button[^>]*disabled[^>]*>\s*Start Game/.test(html)).toBe(true);
    expect(/<button[^>]*disabled[^>]*>\s*Restart Game/.test(html)).toBe(true);
  });

  it("disables controls until admission succeeds and while a command is pending", () => {
    const joining = renderLayout(makeState({ ui: { admission: "joining" } }));
    expect(/<button[^>]*disabled[^>]*>\s*Start Game/.test(joining)).toBe(true);

    const pending = renderLayout(pendingStart);
    expect(/<button[^>]*disabled[^>]*>\s*Starting/.test(pending)).toBe(true);
    expect(/<button[^>]*disabled[^>]*>\s*Restart Game/.test(pending)).toBe(true);
    expect(pending).toContain("Starting…");
  });

  it("renders admission rejection and command timeout banners", () => {
    const rejected = renderLayout(
      makeState({
        ui: {
          admission: "rejected",
          admissionError: { code: "NAME_TAKEN", message: "That player name is already in use." },
        },
      }),
    );
    expect(rejected).toContain("NAME_TAKEN");
    expect(rejected).toContain("That player name is already in use.");

    const timedOut = renderLayout(makeState({ ui: { admission: "rejected", admissionTimedOut: true } }));
    expect(timedOut).toContain("Timed out joining the room.");

    const commandTimeout = renderLayout(makeState({ ui: { commandTimedOut: true } }));
    expect(commandTimeout).toContain("The server did not acknowledge the command in time.");
  });
});
