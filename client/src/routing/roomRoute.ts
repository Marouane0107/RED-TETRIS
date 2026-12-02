export const RESERVED_ROOMS = new Set(["assets", "socket.io"]);

export function isValidSegment(value: string): boolean {
  if (/[\\/\p{Cc}]/u.test(value)) return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 32) return false;
  return trimmed !== "." && trimmed !== "..";
}

export function isValidRoomName(room: string): boolean {
  if (!isValidSegment(room)) return false;
  return !RESERVED_ROOMS.has(room.trim().toLowerCase());
}

export function buildRoomPath(room: string, playerName: string): string {
  return `/${encodeURIComponent(room.trim())}/${encodeURIComponent(playerName.trim())}`;
}

export type EntryValidationResult =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly error: string };

export function validateEntryForm(room: string, playerName: string): EntryValidationResult {
  if (!isValidRoomName(room)) {
    return {
      ok: false,
      error: "Enter a valid room name (1-32 chars, no slashes, not 'assets' or 'socket.io').",
    };
  }
  if (!isValidSegment(playerName)) {
    return {
      ok: false,
      error: "Enter a valid player name (1-32 chars, no slashes).",
    };
  }
  return { ok: true, path: buildRoomPath(room, playerName) };
}
