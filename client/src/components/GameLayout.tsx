import { Link } from "react-router";
import type { Ruleset } from "@red-tetris/shared";
import type { ClientState } from "../state/gameReducer";
import { Board } from "./Board";
import { ConnectionStatus } from "./ConnectionStatus";
import { Spectrum } from "./Spectrum";

interface GameLayoutProps {
  readonly roomName: string;
  readonly playerName: string;
  readonly state: ClientState;
  readonly onStart: () => void;
  readonly onRestart: () => void;
  readonly onSelectRuleset: (ruleset: Ruleset) => void;
}

const rulesetLabels = { classic: "Classic", speed: "Speed", invisible: "Invisible" } as const satisfies Record<Ruleset, string>;

export function GameLayout({ roomName, playerName, state, onStart, onRestart, onSelectRuleset }: GameLayoutProps) {
  const { gameplay, ui } = state;
  const phase = gameplay.room?.phase ?? "lobby";
  const mode = gameplay.room?.mode ?? null;
  const players = gameplay.room?.players ?? [];
  const hostId = gameplay.room?.hostId ?? null;
  const isHost = gameplay.player !== null && hostId === gameplay.player.id;
  const admitted = ui.admission === "admitted";
  const pending = ui.pendingCommand;
  const canStart = admitted && isHost && phase === "lobby" && pending === null;
  const canRestart = admitted && isHost && phase === "finished" && pending === null;
  const roundRuleset = gameplay.room && gameplay.room.phase !== "lobby" ? gameplay.room.ruleset ?? "classic" : null;
  const selectedRuleset = phase === "running" ? roundRuleset ?? "classic" : gameplay.room?.nextRuleset ?? "classic";
  const result = gameplay.result;
  const outcome = result ? result.mode === "solo" ? "solo" : result.winner.id === gameplay.player?.id ? "winner" : "eliminated" : undefined;

  return (
    <div className="room-shell" data-ruleset={roundRuleset ?? selectedRuleset}>
      <header className="room-header">
        <div className="brand-group">
          <Link to="/" className="brand-link">
            Red Tetris
          </Link>
          <span className="room-badge">Room: {roomName}</span>
          <span className="player-badge">Player: {playerName}</span>
        </div>
        <ConnectionStatus status={ui.connectionStatus} error={ui.connectionError} />
      </header>

      {ui.admission === "rejected" && (
        <div className="error-banner" role="alert">
          {ui.admissionTimedOut ? (
            <span>Timed out joining the room. Check the server and try again.</span>
          ) : (
            <span>
              <strong>{ui.admissionError?.code ?? "INVALID_REQUEST"}:</strong>{" "}
              {ui.admissionError?.message ?? "Unable to join the room."}
            </span>
          )}
        </div>
      )}

      {ui.commandTimedOut && (
        <div className="error-banner" role="alert">
          <span>The server did not acknowledge the command in time.</span>
        </div>
      )}

      {ui.requestError && (
        <div className="error-banner" role="alert">
          <strong>{ui.requestError.code}:</strong> {ui.requestError.message}
        </div>
      )}

      <main className="room-grid">
        <section className="panel board-panel" aria-labelledby="board-heading">
          <div className="panel-header">
            <h1 id="board-heading">Playfield</h1>
            <span className="phase-pill">Phase: {phase}</span>
          </div>
          <div className="board-frame">
            <Board
              board={gameplay.playerState?.board ?? null}
              activePiece={gameplay.playerState?.activePiece ?? null}
            />
            {phase === "lobby" && (
              <div className="board-wait" role="status">
                <strong>{admitted ? "Ready to play" : ui.admission === "rejected" ? "Unable to join" : "Joining the arena"}</strong>
                <span>{admitted ? isHost ? "Start solo or wait for others to join." : "Waiting for the host to start." : ui.admission === "rejected" ? "Check the room message above." : "Waiting for room admission."}</span>
              </div>
            )}
          </div>
          {phase !== "lobby" && gameplay.playerState === null && (
            <p className="panel-note" role="status">Waiting for the playfield.</p>
          )}
        </section>

        <aside className="room-sidebar">
          {result && (
            <section className="panel result-panel" data-result={outcome} aria-labelledby="result-heading">
              <h2 id="result-heading">Game Result</h2>
              <p className="result-copy" role="status">
                {result.mode === "solo" ? "Solo round finished." : outcome === "winner" ? `Winner: ${result.winner.name}` : `Eliminated. Winner: ${result.winner.name}`}
              </p>
            </section>
          )}
          <section className="panel" aria-labelledby="room-info-heading">
            <h2 id="room-info-heading">Room Info</h2>
            <dl className="info-list">
              <div className="info-row">
                <dt>Room</dt>
                <dd>{gameplay.room?.room ?? roomName}</dd>
              </div>
              <div className="info-row">
                <dt>Player</dt>
                <dd>{gameplay.player?.name ?? playerName}</dd>
              </div>
              <div className="info-row">
                <dt>Mode</dt>
                <dd>{mode ?? "—"}</dd>
              </div>
              {roundRuleset && <div className="info-row"><dt>Round Ruleset</dt><dd>{rulesetLabels[roundRuleset]}</dd></div>}
              {roundRuleset && roundRuleset !== "classic" && gameplay.playerState?.score !== undefined && (
                <div className="info-row score-row"><dt>Score</dt><dd key={gameplay.playerState.score}>{gameplay.playerState.score}</dd></div>
              )}
            </dl>
          </section>

          <section className="panel" aria-labelledby="members-heading">
            <h2 id="members-heading">Members</h2>
            {players.length === 0 ? (
              <p className="panel-note">No members yet.</p>
            ) : (
              <ul className="member-list">
                {players.map((player) => (
                  <li key={player.id} className="member-row" data-host={player.id === hostId ? "true" : undefined}>
                    <span className="member-name">{player.name}</span>
                    {player.id === hostId && <span className="host-badge">Host</span>}
                    <span className={`member-status status-${player.status}`} data-status={player.status}>
                      {player.status}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel host-panel" aria-labelledby="host-controls-heading">
            <h2 id="host-controls-heading">Host Controls</h2>
            <p className="panel-note">
              {isHost
                ? "You are the room host."
                : "Start and restart controls are reserved for the room host."}
            </p>
            <div className="controls-row">
              <label>
                Ruleset{" "}
                <select
                  value={selectedRuleset}
                  disabled={ui.connectionStatus !== "connected" || !(canStart || canRestart)}
                  onChange={(event) => onSelectRuleset(event.currentTarget.value as Ruleset)}
                >
                  <option value="classic">Classic</option>
                  <option value="speed">Speed</option>
                  <option value="invisible">Invisible</option>
                </select>
              </label>
              <button type="button" className="primary-button" onClick={onStart} disabled={!canStart}>
                {pending === "start" ? "Starting…" : "Start Game"}
              </button>
              <button type="button" className="primary-button" onClick={onRestart} disabled={!canRestart}>
                {pending === "restart" ? "Restarting…" : "Restart Game"}
              </button>
            </div>
          </section>

          <section className="panel" aria-labelledby="controls-heading">
            <h2 id="controls-heading">Keyboard Controls</h2>
            <dl className="info-list">
              <div className="info-row">
                <dt><kbd>←</kbd> <kbd>→</kbd></dt>
                <dd>Move left / right</dd>
              </div>
              <div className="info-row">
                <dt><kbd>↑</kbd></dt>
                <dd>Rotate clockwise</dd>
              </div>
              <div className="info-row">
                <dt><kbd>↓</kbd></dt>
                <dd>Soft drop</dd>
              </div>
              <div className="info-row">
                <dt><kbd>Space</kbd></dt>
                <dd>Hard drop</dd>
              </div>
            </dl>
          </section>

          <section className="panel spectra-panel" aria-labelledby="spectra-heading">
            <h2 id="spectra-heading">Opponent Spectra</h2>
            <Spectrum opponents={gameplay.opponents} mode={gameplay.room?.mode ?? null} />
          </section>

        </aside>
      </main>
    </div>
  );
}
