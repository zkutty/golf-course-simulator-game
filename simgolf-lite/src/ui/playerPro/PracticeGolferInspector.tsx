import { useEffect, useId, useRef, useState } from "react";
import type { MessageKey } from "../../i18n/catalog";
import type { Translator } from "../../i18n/context";
import { useI18n } from "../../i18n/useI18n";
import { GolferNeedsDisplay, GolferMemories } from "../GolferLife";
import type { GolferNeeds, serviceHint } from "../../game/live/golferNeeds";
import "./PracticeGolferInspector.css";

// The renderer supplies only observed shots and holes. No plan or projected
// score crosses this boundary, even when a visitor is waiting for a partner.
export type PracticeGolferDetail = {
  id: string;
  name: string;
  status: "member" | "regular" | "visitor";
  partner: string;
  hole: number;
  par: number;
  shot: number;
  strokes: number;
  club?: string;
  lie?: string;
  finished?: boolean;
  pickedUp?: boolean;
  walkingToTee?: boolean;
  completed: readonly { hole: number; par: number; strokes: number }[];
  events?: readonly { hole: number; shot: number; text: string }[];
  skill?: number;
  handicap?: number;
  archetype?: string;
  mood?: number;
  visits?: number;
  best?: number;
  favoriteHole?: number;
  thought?: string;
  needs?: GolferNeeds;
  hint?: ReturnType<typeof serviceHint>;
  activity?: string;
  trip?: string;
  memories?: readonly string[];
  color?: string;
  skin?: string;
  cap?: string;
};

type Props = {
  bounds?: { panel?: { right: number; bottom: number } };
  golfers: readonly PracticeGolferDetail[];
  selectedId: string | null;
  following: boolean;
  onSelect: (id: string | null) => void;
  onFollow: (following: boolean) => void;
};

const archetypes: Record<string, MessageKey> = {
  casual: "livingClub.archetype.casual", lowHandicap: "livingClub.archetype.lowHandicap",
  junior: "livingClub.archetype.junior", senior: "livingClub.archetype.senior",
  tourist: "livingClub.archetype.tourist", pro: "livingClub.archetype.pro",
};

function Portrait({ golfer }: { golfer: PracticeGolferDetail }) {
  return <svg className="cc-practice-face" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
    <circle cx="20" cy="20" r="20" fill="#caddc0" />
    <path d="M0 31Q12 21 20 25Q33 13 40 19V40H0Z" fill="#89aa7d" />
    <g stroke="#263e32" strokeLinejoin="round" strokeWidth="1.4">
      <path d="M4 42V38Q5 29 15 28H25Q36 29 37 38V42" fill={golfer.color ?? "#32757c"} />
      <path d="M14 28L20 34L26 28L22 26H17Z" fill="#fff6d6" />
      <path d="M11 13Q8 13 9 19L12 21Q13 28 21 28Q29 27 29 16V12Z" fill={golfer.skin ?? "#efc298"} />
      <path d="M11 15Q9 9 15 6Q24 2 29 12L34 14Q33 16 24 15L17 13Z" fill={golfer.cap ?? "#fff7dd"} />
      <path d="M20 23Q22 25 25 22" strokeLinecap="round" fill="none" />
    </g>
    <path d="M17 17H19V20H17ZM25 17H27V20H25Z" fill="#263e32" />
  </svg>;
}

function score(value: number, t: Translator) {
  return value === 0 ? t("golfer.score.even") : value > 0 ? "+" + value : String(value);
}

function GolferCard({ golfer: g, following, onFollow }: Pick<Props, "following" | "onFollow"> & { golfer: PracticeGolferDetail }) {
  const { t } = useI18n();
  const arch = g.archetype && archetypes[g.archetype];
  const facts = [
    arch && t(arch),
    g.skill != null && t("practice.people.skill", { skill: Math.round(g.skill * 100) }),
    g.handicap != null && t("practice.people.handicap", { handicap: g.handicap }),
  ].filter(Boolean);
  const history = [
    g.visits != null && t("practice.people.visits", { count: g.visits }),
    g.best != null && t("practice.people.best", { score: score(g.best, t) }),
    g.favoriteHole != null && t("practice.people.favorite", { hole: g.favoriteHole }),
    g.mood != null && t("practice.people.mood", { mood: t(g.mood >= .8 ? "golfer.mood.delighted"
      : g.mood >= .6 ? "golfer.mood.happy" : g.mood >= .4 ? "golfer.mood.okay"
        : g.mood >= .2 ? "golfer.mood.frustrated" : "golfer.mood.fedUp") }),
  ].filter(Boolean);
  const action = g.trip ?? (g.walkingToTee ? t("practice.people.walking") : g.pickedUp ? t("practice.pickup")
    : g.finished ? t("practice.people.done")
    : [g.shot > 0 && t("practice.people.shot", { shot: g.shot }), g.club, g.lie].filter(Boolean).join(" · "));
  const holes = g.finished && !g.pickedUp && !g.completed.some(h => h.hole === g.hole)
    ? [...g.completed, { hole: g.hole, par: g.par, strokes: g.strokes }] : g.completed;
  const recent = g.events?.slice(-3).reverse();
  return <section aria-label={t("golfer.inspector", { name: g.name })} data-testid="practice-golfer-inspector" data-golfer-id={g.id}>
    <div className="cc-practice-bio">
      <Portrait golfer={g} />
      <div><h2>{g.name}</h2><strong>{t(`practice.people.${g.status}`)}</strong></div>
      <button type="button" data-testid="practice-golfer-follow" aria-pressed={following}
        aria-label={t(following ? "live.stopFollowing" : "live.followGolfer")} onClick={() => onFollow(!following)}>
        <span>{t(following ? "live.following" : "live.follow")}</span>
        {following && <svg width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="7" /><path d="M12 2v4m0 12v4M2 12h4m12 0h4M3 3l18 18" />
        </svg>}
      </button>
    </div>
    {facts.length > 0 && <p>{facts.join(" · ")}</p>}
    <p>{t("practice.people.partner", { name: g.partner })}</p>
    <div className="cc-practice-situation" role="status" aria-atomic="true">
      <div><b>{t("live.hole", { hole: g.hole })} · {t("playerPro.scorecard.par", { par: g.par })}</b>
        <b>{t("practice.people.strokes", { count: g.strokes })}</b></div>
      {action}
    </div>
    <GolferNeedsDisplay needs={g.needs} hint={g.hint} activity={g.activity} />
    {holes.length > 0 && <details data-testid="practice-golfer-scorecard">
      <summary>{t("practice.people.card", { count: holes.length, score: score(holes.reduce((n, h) => n + h.strokes - h.par, 0), t) })}</summary>
      <ol>{holes.map(h => <li key={h.hole}>{t("golfer.scorecard.entry", { ...h, score: score(h.strokes - h.par, t) })}</li>)}</ol>
    </details>}
    {recent && recent.length > 0 && <div className="cc-practice-recent">
      <h3>{t("practice.people.lastShots")}</h3>
      <ol>{recent.map(e => <li key={e.hole + "-" + e.shot}>
        <span>{t("practice.people.event", { hole: e.hole, shot: e.shot })}</span><b>{e.text}</b>
      </li>)}</ol>
    </div>}
    <GolferMemories lines={g.memories} />
    {history.length > 0 && <p className="cc-practice-history">{history.join(" · ")}</p>}
    {g.thought && <blockquote aria-label={t("practice.people.thought")}>{g.thought}</blockquote>}
  </section>;
}

export function PracticeGolferInspector({ bounds, golfers, selectedId, onSelect, ...follow }: Props) {
  const { t } = useI18n();
  const id = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const [choosingFor, setChoosingFor] = useState<string | null>();
  const selected = golfers.find(g => g.id === selectedId);
  const choosing = choosingFor === selectedId;
  const visible = choosing || !!selected;
  const selection = selected?.id;
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = panel.current;
    if (!node || !bounds || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      bounds.panel = { right: node.offsetLeft + node.offsetWidth, bottom: node.offsetTop + node.offsetHeight };
    });
    observer.observe(node);
    return () => { observer.disconnect(); delete bounds.panel; };
  }, [bounds]);
  useEffect(() => {
    if (panel.current) panel.current.scrollTop = 0;
  }, [selection, choosing]);
  if (!golfers.length) return null;

  function dismiss() {
    setChoosingFor(undefined);
    if (!choosing) onSelect(null);
    toggle.current?.focus({ preventScroll: true });
  }

  return <div className="cc-practice-people" data-following={follow.following} onKeyDown={event => {
    if (event.key === "Escape" && visible) {
      event.stopPropagation();
      event.preventDefault();
      dismiss();
    }
  }}>
    <div className="cc-practice-window" data-open={visible} ref={panel}>
      <div className="cc-practice-bar">
        <button type="button" data-testid="practice-golfers-toggle" ref={toggle} aria-expanded={choosing}
          aria-controls={choosing ? id : undefined} onClick={() => setChoosingFor(choosing ? undefined : selectedId)}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="9" cy="8" r="3.5" /><path d="M2 20V18Q2 14 9 14T16 18V20M16 5A3.5 3.5 0 0 1 16 12M18 15Q22 15 22 20" />
          </svg>
          <span className="cc-practice-picker-label">{t(visible ? "practice.people.list" : "practice.people.open")}</span>
        </button>
        {follow.following && <button type="button" data-testid="practice-back-to-shot" onClick={() => {
          setChoosingFor(undefined);
          onSelect(null);
          toggle.current?.focus({ preventScroll: true });
        }}>{t("practice.people.return")}</button>}
        {visible && <button type="button" data-testid="practice-golfer-close" aria-label={t(choosing && selected ? "practice.people.back" : "practice.people.close")} onClick={dismiss}>
          <span aria-hidden="true">{choosing && selected ? "←" : "×"}</span>
        </button>}
      </div>
      {choosing ? <ul id={id} data-testid="practice-golfers-list" aria-label={t("practice.people.list")}>
        {golfers.map(g => <li key={g.id}>
          <button type="button" data-testid="practice-golfer-option" data-golfer-id={g.id}
            aria-current={g.id === selectedId ? "true" : undefined}
            onClick={() => { setChoosingFor(undefined); onSelect(g.id); toggle.current?.focus({ preventScroll: true }); }}>
            <Portrait golfer={g} />
            <span><b>{g.name}</b><small>{t(`practice.people.${g.status}`)}</small></span>
            <strong>{t("live.hole", { hole: g.hole })}</strong>
          </button>
        </li>)}
      </ul> : selected && <GolferCard key={selected.id} golfer={selected} {...follow} />}
    </div>
  </div>;
}
