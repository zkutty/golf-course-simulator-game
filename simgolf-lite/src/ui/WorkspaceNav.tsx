import { useEffect, useRef, useState } from "react";
import { IconUi, type UiIconName } from "../assets/icons";
import { useI18n } from "../i18n/useI18n";

export type WorkspaceId = "design" | "operate" | "legacy";

export type WorkspaceActionId =
  | "architecture"
  | "courses"
  | "land"
  | "player"
  | "tournaments"
  | "property"
  | "people"
  | "seasons"
  | "campaign"
  | "progression"
  | "records"
  | "content"
  | "photo";

const ACTION_WORKSPACE: Record<WorkspaceActionId, WorkspaceId> = {
  architecture: "design",
  courses: "design",
  land: "design",
  player: "operate",
  tournaments: "operate",
  property: "operate",
  people: "legacy",
  seasons: "legacy",
  campaign: "legacy",
  progression: "legacy",
  records: "legacy",
  content: "legacy",
  photo: "legacy",
};

const ACTION_TEST_ID: Partial<Record<WorkspaceActionId, string>> = {
  architecture: "open-architecture-review",
  courses: "open-course-manager",
  land: "open-land-office",
  player: "open-player-pro",
  tournaments: "open-tournaments",
  property: "open-property-management",
  people: "open-living-club",
  seasons: "open-seasons-legacy",
  campaign: "open-campaign",
  progression: "open-progression",
};

export function WorkspaceNav(props: {
  workspace: WorkspaceId;
  onWorkspace: (workspace: WorkspaceId) => void;
  onInspect?: () => void;
  inspectorOpen?: boolean;
  active: Partial<Record<WorkspaceActionId, boolean>>;
  alerts?: Partial<Record<WorkspaceActionId, boolean>>;
  disabled?: Partial<Record<WorkspaceActionId, boolean>>;
  onAction: (action: WorkspaceActionId) => void;
}) {
  const { t } = useI18n();
  const [advanced, setAdvanced] = useState(false);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 600px)").matches);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(max-width: 600px)");
    const update = () => setPhone(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const compactPlayNavigation = phone && props.workspace === "operate" && props.alerts?.player === true;
  const stripRef = useRef<HTMLDivElement>(null);
  const navigationRef = useRef<HTMLElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!compactPlayNavigation || !navigationOpen) return;
    navigationRef.current?.querySelector<HTMLButtonElement>(".cc-workspace-secondary button")?.focus();
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !navigationRef.current?.contains(event.target)) setNavigationOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setNavigationOpen(false);
      moreRef.current?.focus();
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [compactPlayNavigation, navigationOpen]);
  const actions = (Object.keys(ACTION_WORKSPACE) as WorkspaceActionId[]).filter((id) => ACTION_WORKSPACE[id] === props.workspace);
  const scrollNavigation = () => {
    if (compactPlayNavigation) {
      setNavigationOpen((open) => !open);
      return;
    }
    const strip = stripRef.current;
    if (!strip) return;
    strip.scrollBy({ left: Math.max(180, strip.clientWidth * 0.7), behavior: "smooth" });
  };
  return (
    <nav ref={navigationRef} className="cc-workspace-nav" aria-label={t("workspace.nav")}
      data-compact-play={compactPlayNavigation || undefined}
      data-tooltip-skip={compactPlayNavigation || undefined}
      data-navigation-open={compactPlayNavigation && navigationOpen || undefined}>
      <div className="cc-workspace-nav-strip" ref={stripRef}>
      <div className="cc-workspace-tabs">
        {(["design", "operate", "legacy"] as WorkspaceId[]).map((id) => (
          <button
            key={id}
            data-testid={`workspace-${id}`}
            aria-current={props.workspace === id ? "page" : undefined}
            onClick={() => { props.onWorkspace(id); setNavigationOpen(false); }}
          >
            <IconUi name={id as UiIconName} />
            <span>{t(`workspace.${id}`)}</span>
          </button>
        ))}
      </div>
      <div id="workspace-secondary-navigation" className="cc-workspace-secondary">
      {props.onInspect && (
        <button
          className="cc-workspace-inspect"
          data-testid="open-contextual-inspector"
          aria-pressed={props.inspectorOpen === true}
          onClick={() => { props.onInspect?.(); setNavigationOpen(false); }}
        >
          <IconUi name="inspect" />
          <span>{t("workspace.action.inspect")}</span>
        </button>
      )}
      <div className="cc-workspace-actions" aria-label={t(`workspace.${props.workspace}.actions`)}>
        {actions.slice(0, 3).map((id) => (
          <button
            key={id}
            data-testid={ACTION_TEST_ID[id] ?? `workspace-action-${id}`}
            aria-pressed={props.active[id] === true}
            disabled={props.disabled?.[id] === true}
            onClick={() => { props.onAction(id); setNavigationOpen(false); }}
          >
            <IconUi name={id as UiIconName} />
            <span>{t(`workspace.action.${id}`)}</span>
            {props.alerts?.[id] && <span aria-label={t("workspace.alert")} className="cc-workspace-alert" />}
          </button>
        ))}
        {actions.length > 3 && (
          <div className="cc-workspace-more">
            <button aria-expanded={advanced} onClick={() => setAdvanced((value) => !value)}>
              <span>{t("workspace.more")}</span>
            </button>
            {advanced && (
              <div role="menu">
                {actions.slice(3).map((id) => (
                  <button key={id} role="menuitem" data-testid={ACTION_TEST_ID[id] ?? `workspace-action-${id}`} onClick={() => { props.onAction(id); setAdvanced(false); setNavigationOpen(false); }}>
                    <IconUi name={id as UiIconName} />
                    <span>{t(`workspace.action.${id}`)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      </div>
      </div>
      <button
        ref={moreRef}
        className="cc-workspace-scroll-cue"
        aria-label={t("workspace.moreNavigation")}
        aria-expanded={compactPlayNavigation ? navigationOpen : undefined}
        aria-controls={compactPlayNavigation ? "workspace-secondary-navigation" : undefined}
        onClick={scrollNavigation}
        type="button"
      >{t("workspace.more")} <span aria-hidden="true">→</span></button>
    </nav>
  );
}
