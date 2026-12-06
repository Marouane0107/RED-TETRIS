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
        <h1 id="entry-heading">Red Tetris</h1>
        <p className="entry-subtitle">Enter a room name and player name to open the game room.</p>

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
      <Leaderboard />
    </main>
  );
}
