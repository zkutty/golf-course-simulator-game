import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_COURSE } from "../../game/models/defaults";
import { I18nContext } from "../../i18n/context";
import { translate } from "../../i18n/core";
import { CourseMilestoneNotice } from "./CourseMilestoneNotice";

function markup(existingRoute = false, watch = false) {
  return renderToStaticMarkup(<I18nContext.Provider value={{ locale: "en", setLocale: () => {}, t: (key, params) => translate("en", key, params) }}>
    <CourseMilestoneNotice holes={9} course={DEFAULT_COURSE} preview={false} existingRoute={existingRoute}
      onInspect={() => {}} onDismiss={() => {}} onWatch={watch ? () => {} : undefined} />
  </I18nContext.Provider>);
}

describe("course milestone notice", () => {
  it("celebrates new construction without claiming public admission", () => {
    const html = markup();
    expect(html).toContain("Your first nine, complete");
    expect(html).toContain("no public starts");
    expect(html).not.toContain("Watch a group");
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-label="Dismiss milestone"');
    expect(html).toContain('aria-hidden="true"');
  });
  it("does not call a closed existing route ready", () => {
    const html = markup(true, true);
    expect(html).not.toContain("Your course is ready");
    expect(html).toContain("no public starts");
    expect(html.match(/Watch a group/g)).toHaveLength(1);
  });
});
