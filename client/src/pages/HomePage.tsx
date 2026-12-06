import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { Leaderboard } from "../components/Leaderboard";
import { validateEntryForm } from "../routing/roomRoute";

export function HomePage() {
  const navigate = useNavigate();
  const [room, setRoom] = useState("");
  const [playerName, setPlayerName] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = validateEntryForm(room, playerName);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    navigate(result.path);
  }

  return (
    <main className="entry-shell">
      <section className="entry-card" aria-labelledby="entry-heading">
        <p className="eyebrow entry-kicker"><span className="arcade-mark" aria-hidden="true" />The competitive block game</p>
        <h1 id="entry-heading">Red Tetris</h1>
        <p className="entry-subtitle">Find your rhythm. Clear your lines. Own the board.</p>

        <form className="entry-form" onSubmit={handleSubmit} noValidate>
          <label className="field">
            <span>Room Name</span>
            <input
              type="text"
              name="room"
              value={room}
              onChange={(event) => setRoom(event.target.value)}
              placeholder="practice"
              maxLength={32}
              autoComplete="off"
              required
            />
          </label>

          <label className="field">
            <span>Player Name</span>
            <input
              type="text"
              name="playerName"
              value={playerName}
              onChange={(event) => setPlayerName(event.target.value)}
              placeholder="Ada"
              maxLength={32}
              autoComplete="off"
              required
            />
          </label>

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="primary-button">
            Open Room
          </button>
        </form>
      </section>
      <section className="ruleset-guide" aria-labelledby="rulesets-heading">
        <p className="eyebrow">Choose your challenge</p>
        <h2 id="rulesets-heading">Three ways to play</h2>
        <div className="ruleset-list">
          <div className="ruleset-item" data-ruleset="classic"><strong>Classic <small>Standard</small></strong><span>The original pace.</span></div>
          <div className="ruleset-item" data-ruleset="speed"><strong>Speed <small>Bonus</small></strong><span>Faster gravity. Score your clears.</span></div>
          <div className="ruleset-item" data-ruleset="invisible"><strong>Invisible <small>Bonus</small></strong><span>Falling pieces hidden. Trust your timing.</span></div>
        </div>
      </section>
      <Leaderboard />
    </main>
  );
}
