import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SHOT_STYLES } from "../../game/rules/shotStyles";
import { IllustratedShotPicker, ShotPathIllustration } from "./IllustratedShotPicker";
import { primaryShotOptions, type IllustratedShotOption } from "./illustratedShotOptions";

const options: IllustratedShotOption[] = SHOT_STYLES.map(style => ({ id: style.id, label: style.label, hint: `${style.label} hint`, reason: null }));
const ids = (club: Parameters<typeof primaryShotOptions>[1], selected: Parameters<typeof primaryShotOptions>[2], choices = options) => primaryShotOptions(choices, club, selected).map(option => option.id);

function picker(club: Parameters<typeof primaryShotOptions>[1], selected: Parameters<typeof primaryShotOptions>[2], choices = options) {
  return renderToStaticMarkup(<IllustratedShotPicker options={choices} club={club} selected={selected}
    label="Shot style" moreLabel="More shots & loft" selectedLabel="Selected shot explanation" onSelect={vi.fn()}>
    <div data-testid="loft">Loft control</div>
  </IllustratedShotPicker>);
}

describe("illustrated shot choices", () => {
  it("keeps each primary slot stable when selecting within that row", () => {
    for (const selected of ["straight_run", "punch", "high_spin"] as const) expect(ids("seven_iron", selected)).toEqual(["straight_run", "punch", "high_spin"]);
    for (const selected of ["straight_run", "pitch", "flop"] as const) expect(ids("sand_wedge", selected)).toEqual(["straight_run", "pitch", "flop"]);
    expect(ids("driver", "fade")).toEqual(["straight_run", "draw", "fade"]);
  });

  it("replaces only slot three for a secondary shot and never duplicates it", () => {
    expect(ids("seven_iron", "stinger")).toEqual(["straight_run", "punch", "stinger"]);
    const markup = picker("seven_iron", "stinger");
    expect(markup.match(/data-testid="player-shot-style-stinger"/g)).toHaveLength(1);
    expect(markup).toMatch(/data-testid="player-shot-style-stinger"[^>]*aria-pressed="true"/);
    for (const option of options) expect(markup).toContain(`data-testid="player-shot-style-${option.id}"`);
  });

  it("avoids unavailable options in the picker and retains the selected shot if unavailable", () => {
    const choices = options.map(option => ({ ...option, reason: option.id === "high_spin" || option.id === "pitch" ? "Unavailable" : null }));
    const markup = picker("seven_iron", "straight_run", choices);
    expect(markup).not.toContain('data-testid="player-shot-style-high_spin"');
    expect(markup).not.toContain('data-testid="player-shot-style-pitch"');
    expect(picker("seven_iron", "high_spin", choices)).toMatch(/data-testid="player-shot-style-high_spin"[^>]*aria-disabled="true"/);
  });

  it("uses accessible labelled buttons and a closed disclosure, with no extra putter menu", () => {
    const markup = picker("seven_iron", "straight_run");
    expect(markup).toContain('aria-label="Shot style"');
    expect(markup).toContain('data-testid="player-shot-more-shots"><summary>');
    expect(markup).not.toContain('<details class="cc-shot-alternatives" data-testid="player-shot-more-shots" open');
    const putterOptions = options.map(option => ({ ...option, reason: option.id === "putt" ? null : "Unavailable" }));
    const putter = picker("putter", "putt", putterOptions);
    expect(putter).toContain('data-testid="player-shot-style-putt"');
    expect(putter).not.toContain('player-shot-more-shots');
    expect(putter).not.toContain('data-testid="loft"');
  });

  it("gives all shot types different illustrations and mirrors shape shots from the same origin", () => {
    const images = options.map(option => renderToStaticMarkup(<ShotPathIllustration style={option.id} />));
    expect(new Set(images).size).toBe(options.length);
    const draw = renderToStaticMarkup(<ShotPathIllustration style="draw" />);
    const fade = renderToStaticMarkup(<ShotPathIllustration style="fade" />);
    for (const markup of [draw, fade]) {
      expect(markup).toContain('M43 30 C43 18');
      expect(markup).toContain('cx="43" cy="30"');
      expect(markup).toContain('aria-hidden="true"');
    }
  });
});
