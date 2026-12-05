import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  type OpponentSpectrum,
  type RoomMode,
} from "@red-tetris/shared";

export interface OpponentSpectrumProps {
  readonly opponent: OpponentSpectrum;
}

export interface SpectrumProps {
  readonly opponents: readonly OpponentSpectrum[];
  readonly mode?: RoomMode | null;
}

export function normalizeColumnHeights(heights: readonly number[]): readonly number[] {
  return Array.from({ length: BOARD_WIDTH }, (_, column) => {
    const raw = heights[column] ?? 0;
    if (!Number.isFinite(raw)) {
      return 0;
    }
    return Math.min(BOARD_HEIGHT, Math.max(0, Math.trunc(raw)));
  });
}

export function OpponentSpectrumCard({ opponent }: OpponentSpectrumProps) {
  const columnHeights = normalizeColumnHeights(opponent.heights);

  return (
    <article className="spectrum-card" aria-label={`Spectrum for ${opponent.name}`}>
      <header className="spectrum-header">
        <span className="spectrum-name">{opponent.name}</span>
      </header>
      <div
        className="spectrum-columns"
        aria-label={`${opponent.name} column heights`}
        data-columns={BOARD_WIDTH}
      >
        {columnHeights.map((height, column) => {
          const fillPercent = (height / BOARD_HEIGHT) * 100;
          return (
            <div
              key={column}
              className="spectrum-column"
              data-col={column}
              data-height={height}
            >
              <div
                className={height > 0 ? "spectrum-fill" : "spectrum-fill spectrum-fill-empty"}
                style={{ blockSize: `${fillPercent}%` }}
              />
            </div>
          );
        })}
      </div>
    </article>
  );
}

export function Spectrum({ opponents, mode = null }: SpectrumProps) {
  if (opponents.length === 0) {
    return (
      <p className="panel-note">
        {mode === "solo"
          ? "Solo mode — no opponent spectra."
          : "No opponent spectra available yet."}
      </p>
    );
  }

  return (
    <div className="spectrum-list">
      {opponents.map((opponent) => (
        <OpponentSpectrumCard key={opponent.id} opponent={opponent} />
      ))}
    </div>
  );
}
