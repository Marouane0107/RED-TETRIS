import type { PlayerAction, Ruleset } from "@red-tetris/shared";
import { useCallback, useEffect, useReducer, useRef } from "react";
import { connectToRoom, type RoomConnectionController } from "../socket/roomConnection";
import { createGameSocket } from "../socket/socketClient";
import { clientReducer, initialClientState, type ClientState } from "../state/gameReducer";

export interface RoomConnection {
  readonly state: ClientState;
  readonly startGame: () => void;
  readonly restartGame: () => void;
  readonly selectRuleset: (ruleset: Ruleset) => void;
  readonly sendAction: (action: PlayerAction) => void;
}

/**
 * Owns one Socket.IO connection for the mounted room route. Creates a socket
 * once per route change, registers listeners before connecting, and tears the
 * connection down on unmount. Commands delegate to the active controller so a
 * stale ack can never mutate a newer session.
 */
export function useRoomConnection(room: string, playerName: string): RoomConnection {
  const [state, dispatch] = useReducer(clientReducer, initialClientState);
  const controllerRef = useRef<RoomConnectionController | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    dispatch({ type: "session:reset" });
    const socket = createGameSocket();
    const controller = connectToRoom({ socket, room, playerName, dispatch });
    controllerRef.current = controller;

    return () => {
      controller.dispose();
      if (controllerRef.current === controller) controllerRef.current = null;
    };
  }, [room, playerName, dispatch]);

  const startGame = useCallback(() => {
    controllerRef.current?.start();
  }, []);

  const restartGame = useCallback(() => {
    controllerRef.current?.restart();
  }, []);

  const selectRuleset = useCallback((ruleset: Ruleset) => {
    controllerRef.current?.selectRuleset(ruleset);
  }, []);

  const sendAction = useCallback((action: PlayerAction) => {
    const roundId = stateRef.current.gameplay.roundId;
    if (roundId === null) return;
    controllerRef.current?.act(roundId, action);
  }, []);

  return { state, startGame, restartGame, selectRuleset, sendAction };
}
