import { Link, useParams } from "react-router";
import { GameLayout } from "../components/GameLayout";
import { useConnectionState } from "../hooks/useConnectionState";
import { isValidRoomName, isValidSegment } from "../routing/roomRoute";

export function RoomPage() {
  const { room = "", playerName = "" } = useParams();
  const state = useConnectionState();

  if (!isValidRoomName(room) || !isValidSegment(playerName)) {
    return (
      <main className="entry-shell">
        <section className="entry-card" aria-labelledby="invalid-room-heading">
          <h1 id="invalid-room-heading">Invalid Room URL</h1>
          <p className="entry-subtitle">
            The room or player name in this URL is invalid or reserved.
          </p>
          <Link to="/" className="primary-link">
            Return to Lobby Entry
          </Link>
        </section>
      </main>
    );
  }

  return <GameLayout roomName={room.trim()} playerName={playerName.trim()} state={state} />;
}
