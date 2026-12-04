# Red Tetris — pinned to Node 22 so the host Node version never matters.
FROM node:22-bookworm-slim

WORKDIR /app

# Install dependencies first for better layer caching. npm ci needs the root
# lockfile plus every workspace package.json to resolve the workspace graph.
COPY package.json package-lock.json ./
COPY client/package.json ./client/package.json
COPY server/package.json ./server/package.json
COPY shared/package.json ./shared/package.json

RUN npm ci

# Copy the application source. node_modules/, dist/, coverage/ and .git are
# excluded via .dockerignore so the host's Node-12 node_modules never enters.
COPY . .

EXPOSE 3000 5173

# Default: the dev workflow (Vite on 5173 proxying /socket.io to Node on 3000).
CMD ["npm", "run", "dev"]
