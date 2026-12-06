import { Link, useParams } from "react-router";
import { GameLayout } from "../components/GameLayout";
import { useKeyboardControls } from "../hooks/useKeyboardControls";
import { useRoomConnection } from "../hooks/useRoomConnection";
import { isValidRoomName, isValidSegment } from "../routing/roomRoute";
import { canPlay } from "../state/gameReducer";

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
  const { state, startGame, restartGame, selectRuleset, sendAction } = useRoomConnection(room, playerName);
  useKeyboardControls(canPlay(state), sendAction);

  return (
    <GameLayout
      roomName={room}
      playerName={playerName}
      state={state}
      onStart={startGame}
      onRestart={restartGame}
      onSelectRuleset={selectRuleset}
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
