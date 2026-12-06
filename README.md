# Red Tetris

This project follows the 42/1337 Red Tetris subject, version 5.2. The React SPA plays authoritative solo and multiplayer rounds over Socket.IO.

## Run locally

Use Node.js 22.22.2+ on the 22 LTS line (or 24.15+ on the 24 line, or 26+) and npm 10+. From the repository root:

```sh
npm ci
npm run dev
```

Open `http://localhost:5173/practice/Ada`, then use **Start Game** to play solo. For multiplayer, join the same room as another player in a separate tab before starting. Vite proxies `/socket.io` to Node on port 3000. To use a different backend port, run `PORT=3001 npm run dev`.

```sh
npm run build
npm start
```

Open `http://localhost:3000/practice/Ada`. Express serves the same HTML for `/` and `/:room/:playerName`, serves Vite's hashed JS/CSS assets from `client/dist`, and leaves `/socket.io` to Socket.IO on the same origin. Build before starting production. Never commit credentials or real `.env` files.

```sh
npm run typecheck
npm run lint
npm test
npm run test:coverage
```

Vitest tracks all JS/TS application source under `client/src`, `server/src`, and `shared/src`, including files no test imports. The HTML report is `coverage/index.html`. The coverage command enforces 70% statements, functions, and lines, and 50% branches globally. HTTP and Socket.IO integration tests run on an ephemeral port without a production build.

## Run with Docker

For development with live reload, run `docker compose up --build` and open `http://localhost:5173/practice/Ada`. Stop it with `docker compose down` before using port 3000 for production.

For evaluation, build and serve the production SPA without mounting the checkout:

```sh
docker build --pull -t red-tetris .
docker run --rm -p 3000:3000 red-tetris sh -c 'npm run build && exec npm start'
```

Open `http://localhost:3000/practice/Ada` for solo play, or open `/practice/Grace` in a second tab before starting to play multiplayer. Docker installs from the lockfile and builds inside the container; no host Node.js, `node_modules`, or build output is required. If port 3000 is busy, use `-p 3001:3000` and open port 3001 instead.

To keep scores across production container recreation, build as above and run:

```sh
docker run --rm --init -p 3000:3000 -e SCORES_DIR=/data/scores \
	--mount type=volume,source=red-tetris-scores,target=/data/scores \
	red-tetris sh -c 'npm run build && exec node server/dist/index.js'
```

Compose uses the same named volume. Run only one server per score directory and stop it gracefully before recreating the container. Removing the volume deletes the scores.

## Subject requirements and decisions

**Required by v5.2:** JavaScript or TypeScript throughout; a modern browser SPA with functional code (no `this` except custom Error subclasses); pure board/piece logic; Node.js with Socket.IO, server-side `Player`, `Piece`, and `Game` classes, and HTTP serving the built SPA. Use Grid or Flexbox, never tables, Canvas, SVG, or DOM manipulation libraries. Support solo and multiple concurrent rooms, shared piece order and spawn coordinates, constant gravity, deferred locking, opponent names and spectra, penalties, host start/restart and transfer, no late joins, and last-survivor wins. No scoring or bonuses. Meet the four unit-test coverage thresholds above.

**Stack and ownership:** React, Vite, React Router and Hooks (`useReducer` once gameplay state exists) on the client; Express and Socket.IO on one Node HTTP server; npm workspaces and in-memory state. Redux is a subject recommendation, not mandatory. The [official boilerplate](https://github.com/redpelicans/red_tetris_boilerplate) uses legacy Webpack, Babel, Redux and Mocha/nyc. We retain its split development workflow, server-served production build and real socket verification, using Vite and Vitest instead. The subject's `bundle.js` is the browser bundle; Vite names it with a content hash.

**Gameplay conventions chosen for this project:** The subject illustrates the original seven pieces but does not specify a full rotation/kick algorithm, a gravity interval, a randomizer, or disconnect policy. The following decisions are not extra subject requirements:

| Area | Decision |
| --- | --- |
| Coordinates | 10 columns by 20 rows. Zero-based `[row][column]`, origin at top left; row increases downward. Cells are `0`, a shape letter for a settled block, or `"penalty"`. Active piece is separate. |
| Pieces | `I`, `J`, `L`, `O`, `S`, `T`, `Z`. Use the subject's illustrated spawn silhouettes in fixed 4x4 local masks; spawn each shape at mask origin `(column: 3, row: 0)`, rotation `0`. Up rotates clockwise through four quarter-turn indices. Use the half-cell pivot `(1.5, 1.5)` for `I`, a fixed `O`, and `(1, 1)` for the others. No kicks: reject rotations that collide or leave the field. |
| Gravity and locking | Classic and Invisible tick every 500 ms; Speed ticks every 250 ms. Advance one row when possible. First floor/pile contact arms locking for the next gravity tick. Successful horizontal moves or rotations that lift a piece clear it; grounded adjustments do not reset the deadline. Floor and pile use the same rule. |
| Input | Left/right move one column, up rotates, down soft-drops one row, and space hard-drops to the lowest legal row. A drop does not lock in the input handler; the same next-tick rule applies. |
| Sequence | One server-generated round sequence, extended as needed with shuffled seven-piece bags. Each player starts at index `0` and advances independently on spawn. Pass sequence entries to pure engine functions rather than sampling randomness in them. |
| Penalties | Clear only destructible full lines. When clearing $n$ lines, every other active player receives $\max(0,n-1)$ solid, indestructible bottom lines. Shift their stack and active piece up together; overflow above the board is a top-out. Apply on the server before the next transition. |
| Spectra | Publish each connected opponent's settled-column heights in real time, including penalties but not the falling piece. Each array has 10 entries, from `0` for empty to `20` for a block at the top. No opponent boards are sent. |
| Elimination | A blocked spawn or penalty top-out eliminates the player. Solo ends upon elimination. In multiplayer, process transitions in stable join order and finish as soon as one active participant remains; stop remaining transitions for that round. |

The server owns room membership, the round clock and sequence, all transitions, penalties, spectra, elimination and results. `Game` owns the round, shared sequence, and timer; `Player` binds a socket to a room and owns per-round board/index state; `Piece` provides immutable spawn data from the engine. Keep the transition and spectrum functions deterministic under `server/`, without sockets, timestamps, or mutable inputs. The client renders snapshots and sends keyboard intentions; it neither simulates gravity nor computes game outcomes.

## Pure engine

Import the per-player API from `server/src/engine/index.ts`:

| Operation | Behavior |
| --- | --- |
| `createBoard()`, `createGame()` | Create an empty board or an engine state awaiting its first piece. |
| `spawnPiece(state, shape)` | Accept a caller-selected shape only while awaiting a piece. A blocked spawn enters `gameOver`. The caller owns piece indices and sequence generation. |
| `applyAction(state, action)` | Apply one legal action. Blocked actions, `O` rotation and hard drop at the lowest legal row return the same state. |
| `tickGravity(state)` | Advance one row or lock an already grounded piece. Locking places the piece, clears lines, and returns `{ state, clearedLines, penaltyLines }` with the state awaiting the next piece. The caller schedules ticks and distributes outgoing penalties. |
| `insertPenaltyLines(state, count)` | Shift the settled board and active piece up before appending solid rows. Overflow of either settled or active cells ends the game and retains the shifted final board. Counts above board height top out; nonpositive or noninteger counts are ignored. |
| `getPieceCells(piece)`, `getSpectrum(board)` | Project occupied cells into board coordinates or measure settled heights from the bottom. |

Only occupied cells must fit inside the board, so an empty part of a piece's mask may extend past an edge. Rotation follows the diagram's occupied cells, not its pivot markers. A legal spawn, move, rotation, or drop that leaves no room below arms the next gravity tick for locking. Moving or rotating into a position with room below disarms it. Hard drop stops at contact and does not bypass this rule. Inputs are read-only; new states may share unchanged rows. The next shape is not spawned implicitly, so the caller must spawn it after processing the lock result.

## Shared Socket.IO protocol

Import the contracts from `@red-tetris/shared`. `ClientToServerEvents` and `ServerToClientEvents` type the same events on both sides. Room names and player names are decoded, case-sensitive URL segments, trimmed at admission, 1-32 characters, without slash, backslash, or control characters; reject `.` and `..`. Reserve `assets` and `socket.io` as room names, case-insensitively, for HTTP and Socket.IO routing. `PlayerId` and `RoundId` are opaque server-issued strings. One socket may join at most one room; the server uses that socket's membership, never a caller-supplied player ID, to authorize commands. TypeScript is not wire validation: validate incoming payloads and check that the ack callback exists before executing a command.

### Client to server

| Event | Payload | Success acknowledgement |
| --- | --- | --- |
| `room:join` | `{ room, playerName }` | `{ ok: true, player: { id, name }, room: RoomState, result: GameResult \| null }` |
| `room:ruleset` | `{ ruleset }`; host only in lobby or after a round | `{ ok: true }`, then an updated `room:state` |
| `game:start` | None | `{ ok: true, roundId }` |
| `game:restart` | None | `{ ok: true, roundId }` |
| `player:action` | `{ roundId, action }`; action is `moveLeft`, `moveRight`, `rotate`, `softDrop` or `hardDrop` | `{ ok: true }` |

Reply exactly once per well-formed request with an ack callback, after validation and acceptance, before sending the resulting snapshots to that client. Rejections use `{ ok: false, error: { code, message } }` and do not mutate state. There is no separate rejection broadcast. Illegal input with no callable ack is ignored. Clients should apply a bounded ack timeout, not retry timed-out commands automatically (a timeout does not prove the command failed), and use authoritative snapshots for reconciliation.

| Error code | Meaning |
| --- | --- |
| `INVALID_REQUEST` | Invalid payload shape, names, action, or round ID format. |
| `ALREADY_JOINED`, `NAME_TAKEN`, `ROUND_RUNNING` | Socket already joined; name already in the room; or room is not accepting new members while playing. |
| `NOT_JOINED`, `NOT_HOST` | No room membership; or start/restart attempted by a non-host. |
| `INVALID_PHASE`, `STALE_ROUND` | Command not allowed in the current phase; or action targets a different round. |
| `PLAYER_ELIMINATED`, `ACTION_BLOCKED` | Eliminated player cannot act; or the requested movement/rotation would be illegal or make no change. |

### Server to client

| Event | Payload and audience |
| --- | --- |
| `room:state` | Room-wide `{ room, hostId, players, phase, mode, roundId }`; each player is `{ id, name, status }`, with status `waiting`, `playing`, `eliminated` or `won`. Lobby has null mode and round ID. Emit after membership, host, player status, or phase changes. |
| `player:state` | Private `{ roundId, playerId, board, activePiece, pieceIndex, status }` at round start and after the player's state changes. The active piece is null or `{ shape, rotation, column, row }`. |
| `opponents:spectra` | Per recipient `{ roundId, opponents: [{ id, name, heights }] }`; full list excluding self, empty in solo. Emit at start and on spectrum or opponent-list changes, not on falling-piece movement alone. |
| `game:result` | Room-wide once per finish: `{ roundId, mode: "solo", eliminatedPlayerId }` or `{ roundId, mode: "multiplayer", winner: { id, name } }`. Final snapshots and `room:state` precede this event. |

All messages are complete snapshots of their own payload, not deltas. After start/restart, `room:state` carries the new ID before any private snapshots; clients discard round-scoped messages for other IDs and clear old gameplay state on round change. `pieceIndex` is zero-based and advances after a successful spawn, not when the player drops a piece. The final snapshot has no active piece and retains the last successful index.

`room:state` can carry `nextRuleset` for the next round and `ruleset` for the current or finished round. Missing fields mean Classic. The server freezes the ruleset at start or restart independently of solo/multiplayer mode. In Invisible, private snapshots omit falling-piece data (`activePiece: null`) even while the player is `playing`; the server still accepts actions and sends settled cells, penalties, and spectra normally.

Start/restart freezes the connected membership in join order: one player means solo, two or more means multiplayer, and mode stays fixed even if players leave. A gravity tick processes living participants in join order. For each participant, resolve the engine tick and next spawn first. If the round is still running, apply that lock's outgoing penalties once, in join order, to each other living participant. Each recipient takes its penalty before any later turn; a recipient eliminated before its turn cannot lock or send a penalty. Penalty insertion itself never generates penalties.

After each elimination or forfeit, check for a survivor before the next transition. In multiplayer the first transition leaving one survivor ends the round, so two pending same-tick knockouts cannot produce a draw. Socket disconnects are processed individually. An empty room is deleted without a result. A nonempty round sends final private snapshots, finished `room:state`, and final spectra before the single `game:result`; a winner's final private status is `won`. Intermediate states within a gravity tick are not broadcast. Spectra include connected round participants (including eliminated ones with frozen boards) but not waiting members who joined after the finish.

### Lifecycle and disconnection

1. A successful `room:join` creates a lobby if needed. The first player is host. Later joins add waiting players and broadcast updated membership. Names must be unique within the current room.
2. The host uses `game:start` in a lobby. Existing participants play until elimination or disconnect. New players cannot join a running round, even when someone has left. Eliminated participants stay in the room to see results and can take part next round.
3. Finishing cancels the round clock and freezes the final state. The room accepts new waiting members again; the join ack includes the retained result, not a previous player's private state. The host uses `game:restart` from `finished` to start a fresh round with new boards, indices, sequence and ID. Active rounds cannot be restarted.
4. Use native Socket.IO `connect`, `connect_error` and `disconnect` lifecycle events. No separate leave or resume event: going to another room URL requires ending the previous connection. A server-observed disconnect removes membership and counts as a forfeit if playing. Transfer the host to the earliest remaining member, then recompute the result if needed. Delete empty rooms and cancel their timers. An empty room publishes no result.
5. On reconnect, join using the current URL as a new participant. There is no session recovery or reserved name. The running-round rule still applies. While offline, do not emit/buffer player actions. Wait for a fresh join ack before sending further commands.

## Play and test

Open `/practice/Ada` and `/practice/Grace` in separate tabs, then start from the first tab. For solo play, use a room with only one member. Use Left and Right to move, Up to rotate, Down to soft drop, and Space to hard drop. The current host can restart after the result appears.

Classic is the default. The host can choose Speed for faster gravity or Invisible to hide falling pieces. The choice applies to the next round; it cannot change during play.

Speed and Invisible award 100, 300, 500, or 800 points for clearing one through four lines in a single lock. The server awards points before attempting the next spawn, so a clear still counts if that spawn causes top-out. Points are sent only in the player's private snapshot as `score`, reset each round, and never decide the winner. Classic has no score.

Completed bonus rounds record positive scores for players still in the room, including eliminated players. Forfeited players and abandoned rounds are not recorded. `SCORES_DIR` defaults to `.scores/` at the repository root. The server keeps the top 50 per ruleset and format, sorted by descending score, then earliest finish, with round/player IDs breaking ties. Corrupt data is never automatically overwritten. Names are display labels, not verified identities.

`GET /api/bonus/leaderboard?ruleset=speed&mode=solo` returns `{ ruleset, mode, entries }`, where entries contain `playerName`, `score`, `roundId`, and `finishedAt`. Use `speed` or `invisible` for `ruleset` and `solo` or `multiplayer` for `mode`. Invalid filters return `400`; unavailable storage returns `503`. No score submission API is exposed.

Marouane owns the server and engine, Oussama owns the React client, and both maintain the shared contracts. Unit and integration tests live in each workspace's `test` directory.
