import { Link, useParams } from "react-router";
import { GameLayout } from "../components/GameLayout";
import { useRoomConnection } from "../hooks/useRoomConnection";
import { isValidRoomName, isValidSegment } from "../routing/roomRoute";

function InvalidRoom() {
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

function ActiveRoom({ room, playerName }: { readonly room: string; readonly playerName: string }) {
  const { state, startGame, restartGame } = useRoomConnection(room, playerName);

  return (
    <GameLayout
      roomName={room}
      playerName={playerName}
      state={state}
      onStart={startGame}
      onRestart={restartGame}
    />
  );
}

export function RoomPage() {
  const { room = "", playerName = "" } = useParams();

  if (!isValidRoomName(room) || !isValidSegment(playerName)) {
    return <InvalidRoom />;
  }

  return <ActiveRoom room={room.trim()} playerName={playerName.trim()} />;
}
