import { useEffect, useReducer } from "react";
import { createGameSocket } from "../socket/socketClient";
import { clientReducer, initialClientState, type ClientState } from "../state/gameReducer";

export function useConnectionState(): ClientState {
  const [state, dispatch] = useReducer(clientReducer, initialClientState);

  useEffect(() => {
    const socket = createGameSocket();
    dispatch({ type: "connection:connecting" });

    socket.on("connect", () => {
      dispatch({ type: "connection:connected" });
    });
    socket.on("disconnect", (reason) => {
      dispatch({ type: "connection:disconnected", error: reason });
    });
    socket.on("connect_error", (error) => {
      dispatch({ type: "connection:disconnected", error: error.message });
    });

    socket.connect();

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, []);

  return state;
}
