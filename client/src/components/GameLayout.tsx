import { Link } from "react-router";
import type { ClientState } from "../state/gameReducer";
import { ConnectionStatus } from "./ConnectionStatus";

interface GameLayoutProps {
  readonly roomName: string;
  readonly playerName: string;
  readonly state: ClientState;
}

export function GameLayout({ roomName, playerName, state }: GameLayoutProps) {
  const { gameplay, ui } = state;
  const phase = gameplay.room?.phase ?? "lobby";
  const mode = gameplay.room?.mode ?? "pending";
  const players = gameplay.room?.players ?? [];
  const isHost = gameplay.player !== null && gameplay.room?.hostId === gameplay.player.id;

  return (
    <div className="room-shell">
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
          <div className="board-placeholder">
            <p className="placeholder-title">Board Foundation Ready</p>
            <p className="placeholder-note">
              Gameplay rendering, Tetriminos, and keyboard input will be connected in the next phase.
            </p>
          </div>
        </section>

        <aside className="room-sidebar">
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
                <dd>{mode}</dd>
              </div>
              <div className="info-row">
                <dt>Round ID</dt>
                <dd>{gameplay.roundId ?? "None"}</dd>
              </div>
              <div className="info-row">
                <dt>Members</dt>
                <dd>{players.length}</dd>
              </div>
            </dl>
          </section>

          <section className="panel" aria-labelledby="host-controls-heading">
            <h2 id="host-controls-heading">Host Controls</h2>
            <p className="panel-note">
              {isHost
                ? "You are the room host."
                : "Start and restart controls are reserved for the room host."}
            </p>
            <div className="controls-row">
              <button type="button" disabled>
                Start Game
              </button>
              <button type="button" disabled>
                Restart Game
              </button>
            </div>
          </section>

          <section className="panel" aria-labelledby="spectra-heading">
            <h2 id="spectra-heading">Opponent Spectra</h2>
            {gameplay.opponents.length === 0 ? (
              <p className="panel-note">No opponent spectra available yet.</p>
            ) : (
              <ul className="opponent-list">
                {gameplay.opponents.map((opponent) => (
                  <li key={opponent.id}>{opponent.name}</li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel" aria-labelledby="result-heading">
            <h2 id="result-heading">Game Result</h2>
            {gameplay.result ? (
              <p className="panel-note">
                {gameplay.result.mode === "solo"
                  ? "Solo round finished."
                  : `Winner: ${gameplay.result.winner.name}`}
              </p>
            ) : (
              <p className="panel-note">No round result yet.</p>
            )}
          </section>
        </aside>
      </main>
    </div>
  );
}
