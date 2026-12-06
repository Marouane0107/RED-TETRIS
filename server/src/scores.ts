import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BonusRuleset, LeaderboardEntry, LeaderboardResponse, RoomMode } from "@red-tetris/shared";

export interface RecordedScore extends LeaderboardEntry {
  readonly playerId: string;
  readonly ruleset: BonusRuleset;
  readonly mode: RoomMode;
}

function isRecordedScore(value: unknown): value is RecordedScore {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (entry.ruleset === "speed" || entry.ruleset === "invisible")
    && (entry.mode === "solo" || entry.mode === "multiplayer")
    && typeof entry.playerId === "string" && entry.playerId.length > 0
    && typeof entry.playerName === "string" && entry.playerName.length > 0 && entry.playerName.length <= 32
    && typeof entry.roundId === "string" && entry.roundId.length > 0
    && typeof entry.finishedAt === "string" && Number.isFinite(Date.parse(entry.finishedAt))
    && typeof entry.score === "number" && Number.isSafeInteger(entry.score) && entry.score > 0;
}

function rank(entries: readonly RecordedScore[]): RecordedScore[] {
  const seen = new Set<string>();
  const counts = new Map<string, number>();
  return entries.filter((entry) => {
    const id = JSON.stringify([entry.roundId, entry.playerId]);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  }).sort((first, second) => second.score - first.score
    || Date.parse(first.finishedAt) - Date.parse(second.finishedAt)
    || first.roundId.localeCompare(second.roundId) || first.playerId.localeCompare(second.playerId)
  ).filter(({ ruleset, mode }) => {
    const bracket = `${ruleset}:${mode}`;
    const count = (counts.get(bracket) ?? 0) + 1;
    counts.set(bracket, count);
    return count <= 50;
  });
}

export class ScoreStore {
  readonly #directory: string;
  readonly #file: string;
  #pending: Promise<void> = Promise.resolve();

  constructor(directory: string) {
    this.#directory = directory;
    this.#file = join(directory, "scores.json");
  }

  record(entries: readonly RecordedScore[]): Promise<void> {
    const write = this.#pending.then(async () => {
      const scores = rank([...await this.#read(), ...entries]);
      await mkdir(this.#directory, { recursive: true });
      const temporary = join(this.#directory, `scores-${randomUUID()}.tmp`);
      try {
        await writeFile(temporary, `${JSON.stringify(scores)}\n`, { flag: "wx", mode: 0o600 });
        await rename(temporary, this.#file);
      } finally {
        await rm(temporary, { force: true });
      }
    });
    this.#pending = write.catch(() => {});
    return write;
  }

  flush(): Promise<void> {
    return this.#pending;
  }

  async list(ruleset: BonusRuleset, mode: RoomMode): Promise<LeaderboardResponse> {
    await this.flush();
    const entries = rank(await this.#read()).filter((entry) => entry.ruleset === ruleset && entry.mode === mode)
      .map(({ playerName, score, roundId, finishedAt }) => ({ playerName, score, roundId, finishedAt }));
    return { ruleset, mode, entries };
  }

  async #read(): Promise<RecordedScore[]> {
    let raw: string;
    try {
      raw = await readFile(this.#file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.every(isRecordedScore)) throw new Error("Invalid score file");
    return parsed;
  }
}