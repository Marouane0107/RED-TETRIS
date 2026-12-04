import { BOARD_WIDTH, type OpponentSpectrum } from "@red-tetris/shared";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OpponentSpectrumCard, Spectrum, normalizeColumnHeights } from "../src/components/Spectrum";

describe("Spectrum", () => {
  it("normalizes heights to 10 columns clamped between 0 and 20", () => {
    expect(normalizeColumnHeights([0, 5, 20, 25, -3, Number.NaN])).toEqual([
      0, 5, 20, 20, 0, 0, 0, 0, 0, 0,
    ]);
  });

  it("renders a 10-column spectrum with empty, partial, and maximum heights", () => {
    const opponent: OpponentSpectrum = {
      id: "p2",
      name: "Grace",
      heights: [0, 4, 10, 20, 0, 1, 2, 3, 15, 0],
    };

    const html = renderToStaticMarkup(<OpponentSpectrumCard opponent={opponent} />);
    const columnMatches = html.match(/class="spectrum-column"/g) ?? [];

    expect(html).toContain("Grace");
    expect(columnMatches).toHaveLength(BOARD_WIDTH);
    expect(html).toContain('data-col="0" data-height="0"');
    expect(html).toContain("block-size:0%");
    expect(html).toContain('data-col="2" data-height="10"');
    expect(html).toContain("block-size:50%");
    expect(html).toContain('data-col="3" data-height="20"');
    expect(html).toContain("block-size:100%");
    expect(html).not.toMatch(/<(canvas|svg|table)\b/i);
  });

  it("renders multiple opponents and handles solo mode empty list", () => {
    const multiHtml = renderToStaticMarkup(
      <Spectrum
        mode="multiplayer"
        opponents={[
          { id: "p2", name: "Grace", heights: [0, 2, 0, 0, 0, 0, 0, 0, 0, 0] },
          { id: "p3", name: "Linus", heights: [20, 19, 18, 0, 0, 0, 0, 0, 0, 0] },
        ]}
      />,
    );

    expect(multiHtml).toContain("Grace");
    expect(multiHtml).toContain("Linus");
    expect(multiHtml.match(/class="spectrum-column"/g) ?? []).toHaveLength(20);

    const soloHtml = renderToStaticMarkup(<Spectrum mode="solo" opponents={[]} />);
    expect(soloHtml).toContain("Solo mode — no opponent spectra.");
  });
});
