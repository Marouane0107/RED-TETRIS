import type { ConnectionStatus as ConnectionState } from "../state/gameReducer";

interface ConnectionStatusProps {
  readonly status: ConnectionState;
  readonly error: string | null;
}

const LABELS: Record<ConnectionState, string> = {
  connecting: "Connecting to the arena",
  connected: "Online",
  disconnected: "Offline",
};

export function ConnectionStatus({ status, error }: ConnectionStatusProps) {
  return (
    <div className={`connection-status status-${status}`} role="status" aria-live="polite">
      <span className="status-dot" aria-hidden="true" />
      <span>{LABELS[status]}</span>
      {error && status === "disconnected" && <span className="status-detail">({error})</span>}
    </div>
  );
}
