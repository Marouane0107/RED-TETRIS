import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ScoreStore, type RecordedScore } from "../src/scores.ts";
import { createServer } from "../src/app.ts";

let directory: string;
const entry = (index: number, overrides: Partial<RecordedScore> = {}): RecordedScore => ({
  roundId: `round-${index}`, playerId: "player", playerName: "Ada", score: index + 1,
  ruleset: "speed", mode: "solo", finishedAt: "2026-12-06T00:00:00.000Z", ...overrides,
});

beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), "red-tetris-scores-")); });
afterEach(async () => { await rm(directory, { recursive: true, force: true }); });

it("serializes concurrent writes, keeps the first duplicate and ranks each bracket independently after restart", async () => {
  const store = new ScoreStore(directory);
  await Promise.all([
    store.record(Array.from({ length: 60 }, (_, index) => entry(index))),
    store.record([entry(59, { score: 900 }), entry(60, { ruleset: "invisible" }), entry(61, { mode: "multiplayer" })]),
  ]);
  const restarted = new ScoreStore(directory);
  const { entries } = await restarted.list("speed", "solo");
  expect(entries.map(({ score }) => score)).toEqual(Array.from({ length: 50 }, (_, index) => 60 - index));
  expect(entries[0]).not.toHaveProperty("playerId");
  expect((await restarted.list("invisible", "solo")).entries.map(({ score }) => score)).toEqual([61]);
  expect((await restarted.list("speed", "multiplayer")).entries.map(({ score }) => score)).toEqual([62]);
});

it.each(["not json", '{"entries":[]}', '[{"score":-1}]'])("does not overwrite a corrupt score file: %s", async (contents) => {
  const path = join(directory, "scores.json");
  await writeFile(path, contents);
  const store = new ScoreStore(directory);
  await expect(store.list("speed", "solo")).rejects.toThrow();
  await expect(store.record([entry(0)])).rejects.toThrow();
  expect(await readFile(path, "utf8")).toBe(contents);
  await rm(path);
  await store.record([entry(0)]);
  expect((await store.list("speed", "solo")).entries).toHaveLength(1);
});

it("validates the read-only API, drains writes on close, and reports unavailable storage", async () => {
  const store = new ScoreStore(directory);
  const server = createServer(undefined, undefined, store);
  const listening = once(server.httpServer, "listening");
  server.httpServer.listen(0, "127.0.0.1");
  await listening;
  const address = server.httpServer.address();
  if (!address || typeof address === "string") throw new Error("Expected TCP address");
  const url = `http://127.0.0.1:${address.port}/api/bonus/leaderboard`;
  try {
    for (const query of ["", "?ruleset=classic&mode=solo", "?ruleset=speed&mode=duo", "?ruleset=speed&ruleset=invisible&mode=solo"]) {
      expect((await fetch(url + query)).status).toBe(400);
    }
    const bracket = `${url}?ruleset=speed&mode=solo`;
    expect(await (await fetch(bracket)).json()).toEqual({ ruleset: "speed", mode: "solo", entries: [] });
    expect((await fetch(bracket, { method: "POST", body: JSON.stringify(entry(1)) })).status).toBe(404);
    await writeFile(join(directory, "scores.json"), "corrupt");
    expect((await fetch(bracket)).status).toBe(503);
    await rm(join(directory, "scores.json"));
    const pending = store.record([entry(1)]);
    await server.close();
    await pending;
    expect((await new ScoreStore(directory).list("speed", "solo")).entries[0]?.score).toBe(2);
  } finally {
    await server.close();
  }
});

it("rejects an unavailable directory without replacing it", async () => {
  const blocked = join(directory, "blocked");
  await writeFile(blocked, "keep this file");
  const store = new ScoreStore(blocked);
  await expect(store.list("speed", "solo")).rejects.toThrow();
  await expect(store.record([entry(0)])).rejects.toThrow();
  expect(await readFile(blocked, "utf8")).toBe("keep this file");
});