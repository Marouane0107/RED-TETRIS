# Red Tetris

Red Tetris implements the 42/1337 v5.2 subject. Classic is the mandatory, score-free game: play solo or share a room, receive the same piece sequence independently, and compete with live opponent spectra and indestructible penalty lines. The host starts and restarts rounds; the last remaining multiplayer player wins.

**Speed** doubles gravity, **Invisible** hides the falling piece, and both award points for line clears. The home page includes a persistent bonus leaderboard; the arcade UI respects reduced-motion preferences.

TypeScript npm workspaces share protocol types and piece geometry. React, React Router and Vite render the HTML/CSS SPA. Node.js, Express and Socket.IO serve the app and manage authoritative gameplay. The client sends actions; the server publishes private board snapshots, room state, opponent spectra and results. Vitest covers the engine, client, HTTP and Socket.IO.

## Run locally

Use Node.js 22.22.2+ on the 22 line, 24.15+ on the 24 line, or 26+. From the repository root:

```sh
npm ci
npm run dev
```

Open <http://localhost:5173>. Vite proxies leaderboard and Socket.IO requests to the backend on port 3000. For production:

```sh
npm run build
npm start
```

Open <http://localhost:3000>. `PORT` overrides the backend port for either workflow.

## Run with Docker

No host Node.js, npm dependencies, or build output is needed. For live development, run `docker compose up --build` and open <http://localhost:5173>. Source files are mounted read-only; dependencies, Vite cache and generated builds stay inside the container. Rebuild after changing dependencies or configuration. Stop with `docker compose down` without `-v` to keep scores.

If the default host ports are busy, run `RED_TETRIS_PORT=3001 RED_TETRIS_VITE_PORT=5174 docker compose up --build` and open <http://localhost:5174>.

For a production evaluation, stop the dev container first if it uses port 3000:

```sh
docker build -t red-tetris .
docker run --rm --init -p 3000:3000 -e SCORES_DIR=/data/scores \
  --mount type=volume,source=red-tetris-scores,target=/data/scores \
  red-tetris sh -c 'npm run build && exec node server/dist/index.js'
```

Open <http://localhost:3000>. Use `-p 3001:3000` if the host port is busy. Do not run two servers against the same score volume at once.

## Play

- **Solo:** Open `/practice/Ada` and click **Start Game**. The round finishes when the next piece cannot enter the board. The host can restart.
- **Multiplayer:** Before starting, open `/practice/Grace` in another tab or browser. The first player is host. Clearing `n` lines sends `n - 1` penalty rows to opponents. New players must wait until the round ends. If the host leaves, a remaining player takes over.
- **Keyboard:** Left/Right move, Up rotates clockwise, Down soft drops, and Space hard drops. Click the playfield heading or move focus away from the form controls before playing.

## Leaderboard

Only positive scores from completed Speed and Invisible rounds are eligible. Connected eliminated players can qualify; forfeits and abandoned rounds do not. The server deduplicates by round and player and retains the top 50 per ruleset and solo/multiplayer bracket. Read-only API: `GET /api/bonus/leaderboard?ruleset=speed&mode=solo`. Names are unverified display labels.

Serialized writes atomically replace the JSON file under `SCORES_DIR` (default: `.scores/` at the repository root). Docker uses `/data/scores` on the `red-tetris-scores` volume. Graceful shutdown drains queued writes. Keep the volume to retain scores across container replacement.

## Checks

```sh
npm run typecheck
npm run lint
npm test
npm run test:coverage
npm audit
npm audit --omit=dev
git diff --check
```

Coverage is reported in `coverage/index.html`; the global gates are 70% statements, functions and lines, and 50% branches. Do not commit real `.env` files, credentials, or generated score data.

**Contributors:** Marouane and Oussama.