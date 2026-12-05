import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";
import { buildRoomPath, isValidRoomName, isValidSegment, validateEntryForm } from "../src/routing/roomRoute";

function renderRoute(initialEntry: string): string {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[initialEntry]}>
      <App />
    </MemoryRouter>,
  );
}

describe("routing and URL handling", () => {
  it("validates room and player segments according to server rules", () => {
    expect(isValidSegment("Ada")).toBe(true);
    expect(isValidSegment("  Ada  ")).toBe(true);
    expect(isValidSegment("")).toBe(false);
    expect(isValidSegment("   ")).toBe(false);
    expect(isValidSegment(".")).toBe(false);
    expect(isValidSegment("..")).toBe(false);
    expect(isValidSegment("a/b")).toBe(false);
    expect(isValidSegment("a\\b")).toBe(false);
    expect(isValidSegment("\nAda")).toBe(false);
    expect(isValidSegment("a".repeat(33))).toBe(false);

    expect(isValidRoomName("practice")).toBe(true);
    expect(isValidRoomName("assets")).toBe(false);
    expect(isValidRoomName("ASSETS")).toBe(false);
    expect(isValidRoomName("socket.io")).toBe(false);
  });

  it("validates entry form submissions and builds encoded room paths", () => {
    expect(validateEntryForm("assets", "Ada")).toMatchObject({ ok: false });
    expect(validateEntryForm("practice", "a/b")).toMatchObject({ ok: false });
    expect(validateEntryForm(" room 1 ", " Ada Lovelace ")).toEqual({
      ok: true,
      path: "/room%201/Ada%20Lovelace",
    });
  });

  it("encodes room and player names once when building paths", () => {
    expect(buildRoomPath(" room 1 ", " Ada Lovelace ")).toBe("/room%201/Ada%20Lovelace");
    expect(buildRoomPath("100%", "Ada%20")).toBe("/100%25/Ada%2520");
  });

  it("renders the entry form on /", () => {
    const html = renderRoute("/");
    expect(html).toContain("Red Tetris");
    expect(html).toContain('name="room"');
    expect(html).toContain('name="playerName"');
    expect(html).toContain("Open Room");
  });

  it("renders the game room layout on /:room/:playerName", () => {
    const html = renderRoute("/practice/Ada");
    expect(html).toContain("Room: practice");
    expect(html).toContain("Player: Ada");
    expect(html).toContain("Playfield");
  });

  it("decodes encoded room and player names without double-decoding", () => {
    const spaced = renderRoute("/room%20one/Ada%20Lovelace");
    expect(spaced).toContain("Room: room one");
    expect(spaced).toContain("Player: Ada Lovelace");

    const literalPercent = renderRoute("/room%2520one/Ada%2520Lovelace");
    expect(literalPercent).toContain("Room: room%20one");
    expect(literalPercent).toContain("Player: Ada%20Lovelace");
  });

  it("renders recovery UI for reserved room URLs and unknown routes", () => {
    expect(renderRoute("/assets/Ada")).toContain("Invalid Room URL");
    expect(renderRoute("/unknown")).toContain("Page Not Found");
    expect(renderRoute("/a/b/c")).toContain("Page Not Found");
  });
});
