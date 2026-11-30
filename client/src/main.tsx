import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes, useParams } from "react-router";
import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@red-tetris/shared";
import "./style.css";

function ConnectionStatus() {
  const [status, setStatus] = useState("Connecting");

  useEffect(() => {
    const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io({ autoConnect: false });
    socket.on("connect", () => setStatus("Connected"));
    socket.on("disconnect", () => setStatus("Disconnected"));
    socket.on("connect_error", () => setStatus("Disconnected"));
    socket.connect();
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, []);

  return <p role="status">Socket.IO: {status}</p>;
}

function FoundationScreen() {
  const { room, playerName } = useParams();

  return (
    <main>
      <h1>Red Tetris</h1>
      {room && playerName && <p>{room} / {playerName}</p>}
      <ConnectionStatus />
    </main>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing React root");

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<FoundationScreen />} />
        <Route path="/:room/:playerName" element={<FoundationScreen />} />
        <Route path="*" element={<main><h1>Not found</h1></main>} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
