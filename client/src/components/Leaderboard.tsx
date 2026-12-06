import type { BonusRuleset, LeaderboardResponse, RoomMode } from "@red-tetris/shared";
import { useEffect, useState } from "react";

type LoadState = LeaderboardResponse | "unavailable" | null;

function Bracket({ ruleset, mode }: { readonly ruleset: BonusRuleset; readonly mode: RoomMode }) {
  const [result, setResult] = useState<LoadState>(null);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ ruleset, mode });
    async function load(): Promise<void> {
      try {
        const response = await fetch(`/api/bonus/leaderboard?${query}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Leaderboard request failed");
        const data: LeaderboardResponse = await response.json();
        if (!controller.signal.aborted) setResult(data);
      } catch {
        if (!controller.signal.aborted) setResult("unavailable");
      }
    }
    void load();
    return () => controller.abort();
  }, [ruleset, mode]);

  if (result === null) return <p role="status">Loading scores...</p>;
  if (result === "unavailable") return <p role="status">Leaderboard unavailable.</p>;
  if (!result.entries.length) return (
    <div className="leaderboard-empty" role="status">
      <strong>No scores in this bracket yet.</strong>
      <p>Finish a round with a positive score to claim the first spot.</p>
    </div>
  );

  return (
    <ol className="leaderboard-list" aria-label="Ranked scores">
      {result.entries.map(({ playerName, score, roundId }, index) => (
        <li key={`${roundId}:${index}`}>
          <div className="leaderboard-entry"><span>{playerName}</span><strong>{score}</strong></div>
        </li>
      ))}
    </ol>
  );
}

export function Leaderboard() {
  const [ruleset, setRuleset] = useState<BonusRuleset>("speed");
  const [mode, setMode] = useState<RoomMode>("solo");

  return (
    <section className="entry-card" aria-labelledby="leaderboard-heading">
      <h2 id="leaderboard-heading">Bonus Leaderboard</h2>
      <p className="entry-subtitle">Player names are display labels, not verified identities.</p>
      <div className="controls-row">
        <label className="field">Ruleset
          <select value={ruleset} onChange={(event) => setRuleset(event.currentTarget.value === "invisible" ? "invisible" : "speed")}>
            <option value="speed">Speed</option><option value="invisible">Invisible</option>
          </select>
        </label>
        <label className="field">Format
          <select value={mode} onChange={(event) => setMode(event.currentTarget.value === "multiplayer" ? "multiplayer" : "solo")}>
            <option value="solo">Solo</option><option value="multiplayer">Multiplayer</option>
          </select>
        </label>
      </div>
      <Bracket key={`${ruleset}:${mode}`} ruleset={ruleset} mode={mode} />
    </section>
  );
}