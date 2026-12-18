import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ContextualInspectorPanel } from "./ContextualInspectorPanel";

const noop = () => undefined;

describe("inspector grid control", () => {
  it.each(["COZY", "ARCHITECT"] as const)("shows an accessible grid checkbox for persisted %s state", (viewMode) => {
    const html = renderToStaticMarkup(<ContextualInspectorPanel
      courseName="Test course"
      selectedTerrain="Fairway"
      validHoles={1}
      condition={1}
      cash="$100"
      reputation={0}
      week={1}
      golfers={0}
      openComplaints={0}
      playerRound="None"
      onOpenCourses={noop}
      onOpenLive={noop}
      onOpenProperty={noop}
      onOpenPeople={noop}
      onOpenLegacy={noop}
      viewMode={viewMode}
      onSetViewMode={noop}
      onSetPacePreset={noop}
      onClose={noop}
    />);

    expect(html).toMatch(/<label[^>]*><input type="checkbox"[^>]*\/>Show grid<\/label>/);
    expect(html.includes('checked=""')).toBe(viewMode === "ARCHITECT");
    expect(html).not.toMatch(/Cozy|Architect|view preset/);
    expect(html).toContain("Built holes");
  });
});
