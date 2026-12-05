import type { ConnectionStatus as ConnectionState } from "../state/gameReducer";

interface ConnectionStatusProps {
  readonly status: ConnectionState;
  readonly error: string | null;
}

const LABELS: Record<ConnectionState, string> = {
  connecting: "Connecting",
  connected: "Connected",
  disconnected: "Disconnected",
};

export function ConnectionStatus({ status, error }: ConnectionStatusProps) {
  return (
    <div className={`connection-status status-${status}`} role="status" aria-live="polite">
      <span className="status-dot" aria-hidden="true" />
      <span>Socket.IO: {LABELS[status]}</span>
      {error && status === "disconnected" && <span className="status-detail">({error})</span>}
    </div>
  );
}
