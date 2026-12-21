import { hasCartVacancy } from "../game/livingClub/staffTerms";
import { PublicShotKeepsake } from "./PublicShotKeepsake";
import type { PublicShot } from "../game/retention/publicShot";
import { refreshmentNote, sharedShotNote, snackNote } from "./courseEncounterNotes";
import { useId, useMemo, useState } from "react";
import type { Course, StaffRole, World } from "../game/models/types";
import type { AppProfile } from "../game/onboarding/profile";
import { layoutById } from "../game/models/courseLayouts";
import { MIN_PLEASED, CLUB_FAVORITE_SAMPLE_SIZE, favoriteLocation, type ClubFavorite } from "../game/livingClub/clubFavorite";
import { loadOpeningKeepsake, openingKeepsakeLocation, removeOpeningKeepsake } from "../game/livingClub/openingKeepsake";
import { STORY_DEFINITION_BY_ID } from "../game/livingClub/content";
import { livingPersonName, normalizeLivingClub, normalizeStaffCharacter, type StaffCommand } from "../game/livingClub/livingClub";
import type { StoryEventInstance } from "../game/livingClub/types";
import { useI18n } from "../i18n/useI18n";
import type { MessageKey } from "../i18n/catalog";

import { IconUi } from "../assets/icons/IconUi";
import { GameTabs } from "./gameui/GameTabs";
import { useFocusTrap } from "./accessibility/useFocusTrap";
import { formatCurrency, formatDateTime, formatNumber } from "../i18n/format";
import "./LivingClubPanel.css";

type Tab = "people" | "staff" | "stories" | "visits";

function Portrait(props: { name: string; palette: number; accent: number; staff?: boolean }) {
  const colors = ["#6f8a58", "#a66e45", "#617fa3", "#986f91", "#9b8b4f", "#4f8d86"];
  return <div aria-hidden="true" style={{ width: 42, height: 42, borderRadius: "50%", display: "grid", placeItems: "center", color: "white", fontWeight: 900, background: `linear-gradient(145deg,${colors[props.palette % colors.length]},${colors[props.accent % colors.length]})`, border: "3px solid #f3ddb2" }}>{props.staff ? <IconUi name="people" /> : props.name.slice(0, 1).toUpperCase()}</div>;
}

function PendingStory(props: {
  world: World;
  instance: StoryEventInstance;
  onChoose: (instanceId: string, choiceId: string) => void;
  onDefer: (instanceId: string) => void;
}) {
  const { t, locale } = useI18n();
  const definition = STORY_DEFINITION_BY_ID.get(props.instance.definitionId);
  if (!definition) return null;
  return <article data-testid="story-choice-card" style={{ border: `2px solid ${definition.priority === "major" ? "#a24b35" : "#9c8354"}`, borderRadius: 12, background: "#fffaf0", padding: 13 }}>
    <small>{t(`story.priority.${definition.priority}` as MessageKey)} · {t(`story.category.${definition.category}` as MessageKey)}</small>
    <h3 style={{ margin: "4px 0" }}>{t(definition.titleKey as MessageKey)}</h3>
    <p>{t(definition.bodyKey as MessageKey)}</p>
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 9 }}>{props.instance.participantIds.map((id) => <span key={id} style={{ borderRadius: 20, padding: "4px 8px", background: "#e8ddc7" }}><IconUi name="player" /> {livingPersonName(props.world, id)}</span>)}</div>
    <dl style={{ fontSize: ".75rem", display: "grid", gridTemplateColumns: "auto 1fr", gap: "3px 8px" }}>{Object.entries(props.instance.facts.facts).flatMap(([key, value]) => [
      <dt key={`${key}-dt`}>{t(`story.fact.${key}` as MessageKey)}</dt>,
      <dd key={`${key}-dd`} style={{ margin: 0 }}>{formatNumber(Math.round((value ?? 0) * 10) / 10, locale)}</dd>,
    ])}</dl>
    <div style={{ display: "grid", gap: 7 }}>{definition.choices.map((choice) => <button key={choice.id} data-testid={`story-choice-${choice.id}`} onClick={() => props.onChoose(props.instance.id, choice.id)} style={{ textAlign: "left", padding: 9 }}>
      <strong>{t(choice.labelKey as MessageKey)}</strong><small style={{ display: "block" }}>{t(choice.previewKey as MessageKey)} {choice.uncertain ? t("story.uncertain") : t("story.known")}</small>
    </button>)}</div>
    <button onClick={() => props.onDefer(props.instance.id)} style={{ marginTop: 7 }}>{t("story.defer")}</button>
  </article>;
}

export function ClubFavoriteEntry(props: {
  course: Course;
  favorite: ClubFavorite;
  onAcknowledge?: (nickname?: string) => void;
  onInspect?: (courseId: string, holeId: string) => void;
}) {
  const { t, locale } = useI18n();
  const { favorite } = props;
  const [nickname, setNickname] = useState("");
  const current = favoriteLocation(props.course, favorite);
  const original = t("livingClub.signature.location", { course: favorite.courseName, hole: favorite.holeNumber });
  const location = current && t("livingClub.signature.location", { course: current.courseName, hole: current.holeNumber });
  const name = current?.holeName?.trim();
  const visitLabel = current && name && name !== t("live.hole", { hole: current.holeNumber })
    ? `${location} · ${name}` : location;
  return <article className="cc-living-club__visit" data-testid="club-favorite">
    <small>{t("livingClub.weekDay", { week: formatNumber(favorite.week, locale), day: formatNumber(favorite.day + 1, locale) })} · {original}</small>
    <h3>{[t("livingClub.signature.title"), favorite.nickname || favorite.holeName].filter(Boolean).join(" · ")}</h3>
    <p>{t("livingClub.signature.reason", { count: favorite.pleased, total: CLUB_FAVORITE_SAMPLE_SIZE })}</p>
    {current && props.onInspect
      ? <button type="button" onClick={() => props.onInspect?.(current.courseId, current.holeId)}>
          {t("livingClub.signature.inspect", { location: visitLabel ?? "" })}
        </button>
      : !current && <small>{t("livingClub.signature.retired")}</small>}
    {!favorite.acknowledged && props.onAcknowledge && <>
      <label>{t("livingClub.signature.nickname")}
        <input type="text" maxLength={36} value={nickname} onChange={(e) => setNickname(e.target.value)} />
      </label>
      <div>
        <button type="button" disabled={!nickname.trim()} onClick={() => props.onAcknowledge?.(nickname)}>
          {t("livingClub.signature.name")}
        </button>
        <button type="button" onClick={() => props.onAcknowledge?.()}>{t("livingClub.signature.decline")}</button>
      </div>
    </>}
  </article>;
}

export function LivingClubPanel(props: {
  publicShot?: PublicShot;
  openRecordBook?: boolean;
  course: Course;
  world: World;
  profile: AppProfile;
  activeGolferPersonIds: Array<{ id: number; personId?: string }>;
  onProfile: (profile: AppProfile) => void;
  onFollow: (golferId: number) => void;
  onStaffCommand: (command: StaffCommand) => string | null;
  onChooseStory: (instanceId: string, choiceId: string) => void;
  onDeferStory: (instanceId: string) => void;
  onClose: () => void;
  previewEvidenceId?: string;
  onAcknowledgeFavorite?: (nickname?: string) => void;
  onRevisitOpeningHole?: (courseId: string, holeId: string) => void;
}) {
  const { t, locale } = useI18n();
  const modalRef = useFocusTrap<HTMLDivElement>(true, props.onClose);
  const tabsId = useId();
  const tabs = ["people", "staff", "stories", "visits"] as const;
  const living = normalizeLivingClub(props.world.livingClub);
  const staff = (props.world.staffRoster ?? []).map((item, index) => normalizeStaffCharacter(item, index, props.world.week));
  const unresolved = living.story.instances.filter((instance) => ["pending", "presented", "deferred"].includes(instance.status));
  const newFavorite = living.clubFavorite?.acknowledged === false;
  const tabLabels = tabs.map(item => item === "visits" ? t("opening.keepsake.book") + (newFavorite ? " · 1" : "") : t(`livingClub.tab.${item}`) + (item === "stories" && unresolved.length ? ` · ${formatNumber(unresolved.length, locale)}` : ""));
  const [tab, setTab] = useState<Tab>(props.openRecordBook && props.publicShot ? "visits" : unresolved.length ? "stories" : newFavorite ? "visits" : "people");
  const [selectedId, setSelectedId] = useState(living.regulars[0]?.id ?? "");
  const [hireRole, setHireRole] = useState<StaffRole>("groundskeeper");
  const [staffMessage, setStaffMessage] = useState("");
  const [keptVisit, setKeptVisit] = useState(loadOpeningKeepsake);
  const [keepsakeRemovalFailed, setKeepsakeRemovalFailed] = useState(false);
  const keptLocation = keptVisit && openingKeepsakeLocation(keptVisit, props.course, props.world, props.previewEvidenceId);
  const selected = living.regulars.find((regular) => regular.id === selectedId) ?? living.regulars[0];
  const route = selected?.favoriteCourseId ? layoutById(props.course, selected.favoriteCourseId) : undefined;
  const holeId = selected?.favoriteHoleId;
  const position = route && holeId ? route.publishedHoleIds.indexOf(holeId) : -1;
  const favoriteHole = position >= 0 ? props.course.holes.find(h => h.id === holeId) : undefined;
  const activeMap = useMemo(() => new Map(props.activeGolferPersonIds.filter((item) => item.personId).map((item) => [item.personId!, item.id])), [props.activeGolferPersonIds]);
  const toggleFavorite = (id: string) => {
    const favorite = props.profile.favoritePersonIds.includes(id);
    props.onProfile({ ...props.profile, favoritePersonIds: favorite ? props.profile.favoritePersonIds.filter((item) => item !== id) : [...props.profile.favoritePersonIds, id].slice(-100) });
  };
  const hireRoles: StaffRole[] = ["groundskeeper", "marshal", "club_pro", "food_service"];
  const cartOpen = hasCartVacancy(props.world, props.course.activeCourseId);
  if (cartOpen || hireRole === "cart_attendant") hireRoles.push("cart_attendant");
  const run = (command: StaffCommand) => {
    const reason = props.onStaffCommand(command);
    setStaffMessage(reason ? t(`staff.command.error.${reason}` as MessageKey) : t("staff.command.done"));
  };
  return <div ref={modalRef} className="cc-living-club-overlay" role="dialog" aria-modal="true" aria-labelledby="living-club-title" data-testid="living-club-panel"  onClick={props.onClose}>
    <section className="cc-tycoon-panel cc-living-club" onClick={(event) => event.stopPropagation()}>
      <header style={{ padding: 16, background: "#3d4a3e", color: "white", display: "flex", justifyContent: "space-between", gap: 12 }}>
        <div><div id="living-club-title" style={{ fontSize: "1.4375rem", fontWeight: 900 }}>{t("livingClub.title")}</div><small>{t("livingClub.subtitle")}</small></div>
        <button type="button" className="cc-living-club__close" aria-label={t("common.close")} onClick={props.onClose}><IconUi name="close" /></button>
      </header>
      <nav aria-label={t("livingClub.tabs")} className="cc-living-club__tabs"><GameTabs id={tabsId} panelId={`${tabsId}-panel`} tabs={tabLabels} activeTab={tabLabels[tabs.indexOf(tab)]} onTabChange={label => setTab(tabs[tabLabels.indexOf(label)])} /></nav>
      <div id={`${tabsId}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-tab-${tabs.indexOf(tab)}`} className="cc-living-club__body">
        {tab === "people" && <div className="cc-living-club__people">
          <div style={{ display: "grid", alignContent: "start", gap: 7 }}>{living.regulars.length ? living.regulars.map((regular) => <button key={regular.id} data-testid={`regular-${regular.id}`} onClick={() => setSelectedId(regular.id)} aria-current={regular.id === selected?.id ? "true" : undefined} style={{ display: "grid", gridTemplateColumns: "44px minmax(0,1fr) auto", gap: 9, textAlign: "left", alignItems: "center", background: regular.id === selected?.id ? "#deead8" : "#fffdf6" }}>
            <Portrait name={regular.name} palette={regular.appearance.palette} accent={regular.appearance.accent}/>
            <span><strong>{regular.name}</strong><small style={{ display: "block" }}>{t(`livingClub.relationship.${regular.relationship.tier}` as MessageKey)} · {formatNumber(regular.rounds, locale)} {t("livingClub.rounds")}</small></span>
            <span className="cc-living-club__favorite">{props.profile.favoritePersonIds.includes(regular.id) && <><IconUi name="progression" /><span>{t("livingClub.favoriteState")}</span></>}</span>
          </button>) : <p>{t("livingClub.people.empty")}</p>}</div>
          {selected && <article style={{ background: "#fffdf6", border: "1px solid #b9aa91", borderRadius: 12, padding: 14 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}><Portrait name={selected.name} palette={selected.appearance.palette} accent={selected.appearance.accent}/><div><h3 style={{ margin: 0 }}>{selected.name}</h3><small>{t(`livingClub.archetype.${selected.archetype}` as MessageKey)} · {t("livingClub.loyalty", { value: formatNumber(Math.round(selected.loyalty), locale) })}</small></div></div>
            <p>{t("livingClub.person.summary", { course: route?.name ?? "—", hole: favoriteHole?.name || (position >= 0 ? formatNumber(position + 1, locale) : "—"), score: formatNumber(selected.bestToPar, locale, { signDisplay: "exceptZero" }) })}</p>
            <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
              <button aria-pressed={props.profile.favoritePersonIds.includes(selected.id)} data-testid="favorite-regular" onClick={() => toggleFavorite(selected.id)}>{props.profile.favoritePersonIds.includes(selected.id) ? t("livingClub.unfavorite") : t("livingClub.favorite")}</button>
              <button disabled={!activeMap.has(selected.id)} onClick={() => { const liveId = activeMap.get(selected.id); if (liveId != null) props.onFollow(liveId); }}>{activeMap.has(selected.id) ? t("livingClub.follow") : t("livingClub.offCourse")}</button>
            </div>
            <h4>{t("livingClub.relationship")}</h4><progress aria-label={t("livingClub.relationship")} max={100} value={Math.max(0, selected.relationship.score + 50)} style={{ width: "100%" }}/><small>{t(`livingClub.relationship.${selected.relationship.tier}` as MessageKey)} · {formatNumber(selected.relationship.score, locale, { signDisplay: "exceptZero" })}</small>
            <h4>{t("livingClub.memories")}</h4><div style={{ display: "grid", gap: 6 }}>{selected.memories.slice().reverse().map((memory) => <div key={memory.id} style={{ borderLeft: "3px solid #b89052", paddingLeft: 8 }}><b>{t(`livingClub.memory.${memory.kind}` as MessageKey)}</b><small style={{ display: "block" }}>{memory.summary.startsWith("story.") ? t(memory.summary as MessageKey) : memory.summary}</small></div>)}</div>
            <h4>{t("livingClub.history")}</h4><div style={{ display: "grid", gap: 4 }}>{selected.history.slice().reverse().map((visit) => <div key={visit.id} className="cc-living-club__history-row" style={{ display: "flex", justifyContent: "space-between" }}><span>{t("livingClub.weekDay", { week: formatNumber(visit.week, locale), day: formatNumber(visit.day + 1, locale) })} · {visit.courseName}
              {visit.sharedShot && <small style={{ display: "block" }}>{sharedShotNote(visit.sharedShot)}</small>}
              {visit.refreshment && <small style={{ display: "block" }}>{refreshmentNote(visit.refreshment)}</small>}
              {visit.snack && <small style={{ display: "block" }}>{snackNote(visit.snack)}</small>}
              {visit.needs && <small style={{ display: "block" }}>{t("golfer.needs.finish", {
                hunger: Math.round(visit.needs.hunger), thirst: Math.round(visit.needs.thirst),
              })}</small>}
            </span><b>{formatNumber(visit.scoreToPar, locale, { signDisplay: "exceptZero" })}</b></div>)}</div>
          </article>}
        </div>}

        {tab === "visits" && props.publicShot && <PublicShotKeepsake key={props.publicShot.shotId}
          shot={props.publicShot} course={props.course} reduced={props.profile.accessibility.reducedMotion} />}
        {tab === "visits" && !living.clubFavorite && <article className="cc-living-club__visit">
          <h3>{t("livingClub.signature.title")}</h3>
          <p>{t("livingClub.signature.how", { count: MIN_PLEASED, total: CLUB_FAVORITE_SAMPLE_SIZE })}</p>
        </article>}
        {tab === "visits" && living.clubFavorite && <ClubFavoriteEntry
          favorite={living.clubFavorite} course={props.course} onAcknowledge={props.onAcknowledgeFavorite} onInspect={props.onRevisitOpeningHole}
        />}
        {tab === "visits" && (keptVisit ? <article className="cc-living-club__visit" data-testid="opening-keepsake-entry">
          <time dateTime={new Date(keptVisit.savedAt).toISOString()}>{formatDateTime(keptVisit.savedAt, locale)}</time>
          <h3>{t("opening.keepsake.entry", { name: keptVisit.golferName, course: keptVisit.courseName, hole: keptVisit.holeNumber })}</h3>
          {keptVisit.finishBefore && keptVisit.finishAfter && <p>{t(keptVisit.finishBefore.penaltyStrokes || keptVisit.finishAfter.penaltyStrokes
            ? "opening.retestPenaltyFinish" : keptVisit.finishBefore.lie === keptVisit.finishAfter.lie ? "opening.sameFinish" : "opening.retestFinish", {
            name: keptVisit.golferName, shot: keptVisit.finishBefore.shotNumber,
            before: t(`opening.lie.${keptVisit.finishBefore.lie}`), after: t(`opening.lie.${keptVisit.finishAfter.lie}`),
          })}</p>}
          <p>{t(keptVisit.strokesBefore === keptVisit.strokesAfter ? "opening.sameStrokes" : "opening.retestStrokes", {
            before: keptVisit.strokesBefore, after: keptVisit.strokesAfter,
          })} {t(`opening.keepsake.${keptVisit.outcome}`)}</p>
          {!keptLocation && <p>{t("opening.keepsake.noHole")}</p>}
          <div>
            {keptLocation && props.onRevisitOpeningHole && <button type="button" data-testid="opening-keepsake-revisit" onClick={() =>
              props.onRevisitOpeningHole?.(keptLocation.courseId, keptLocation.holeId)}>{t("opening.keepsake.revisit")}</button>}
            <button type="button" data-testid="opening-keepsake-remove" onClick={() => {
              if (removeOpeningKeepsake()) {
                setKeptVisit(null);
                setKeepsakeRemovalFailed(false);
              } else setKeepsakeRemovalFailed(true);
            }}>{t("opening.keepsake.remove")}</button>
          </div>
          {keepsakeRemovalFailed && <p role="status">{t("opening.keepsake.removeFailed")}</p>}
        </article> : !living.clubFavorite && <p role="status">{t("opening.keepsake.empty")}</p>)}

        {tab === "staff" && <div>
          <div style={{ display: "flex", gap: 7, flexWrap: "wrap", marginBottom: 10 }}>
            <label>{t("staff.hire")}<select id="staff-hire-role" value={hireRole} onChange={event => setHireRole(event.target.value as StaffRole)}>{hireRoles.map((role) => <option disabled={role === "cart_attendant" && !cartOpen} key={role} value={role}>{t(`livingClub.staffRole.${role}` as MessageKey)}</option>)}</select></label>
            <button disabled={hireRole === "cart_attendant" && !cartOpen} onClick={() => run({ type: "hire", role: hireRole, courseId: props.course.activeCourseId })}>{t("staff.hireCost")}</button>
            {staffMessage && <span role="status">{staffMessage}</span>}
          </div>
          <div className="cc-living-club__staff">{staff.map((member) => <article key={member.id} data-testid={`staff-${member.id}`} style={{ background: "#fffdf6", border: "1px solid #b9aa91", borderRadius: 12, padding: 12 }}>
            <div style={{ display: "flex", gap: 9, alignItems: "center" }}><Portrait staff name={member.name} palette={member.appearance?.palette ?? 0} accent={member.appearance?.accent ?? 1}/><div><strong>{member.name}</strong><small style={{ display: "block" }}>{t(`livingClub.staffRole.${member.role}` as MessageKey)} · {t("staff.tenure", { week: formatNumber(member.tenureStartWeek ?? 1, locale) })}</small></div></div>
            <p>{member.traits?.map((trait) => t(`staff.trait.${trait}` as MessageKey)).join(" · ")}</p>
            <label>{t("staff.proficiency")}<progress aria-label={`${member.name}: ${t("staff.proficiency")}`} max={100} value={member.proficiency ?? 50}/></label>
            <label>{t("staff.morale")}<progress aria-label={`${member.name}: ${t("staff.morale")}`} max={100} value={member.morale ?? 70}/></label>
            <p>{t("livingClub.weeklyWage", { amount: formatCurrency(member.weeklyWage, locale) })}</p>
            <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}><button onClick={() => run({ type: "train", staffId: member.id })}>{t("staff.train")}</button><button onClick={() => run({ type: "compensate", staffId: member.id, raise: 50 })}>{t("staff.raise")}</button><button onClick={() => run({ type: "dismiss", staffId: member.id })}>{t("staff.dismiss")}</button></div>
          </article>)}</div>
        </div>}

        {tab === "stories" && <div style={{ display: "grid", gap: 12 }}>
          {unresolved.length ? unresolved.map((instance) => <PendingStory key={instance.id} world={props.world} instance={instance} onChoose={props.onChooseStory} onDefer={props.onDeferStory}/>) : <p>{t("story.nonePending")}</p>}
          <h3>{t("story.journal")}</h3>
          <div style={{ display: "grid", gap: 7 }}>{living.story.journal.slice().reverse().map((entry) => {
            const definition = STORY_DEFINITION_BY_ID.get(entry.definitionId);
            return <article key={entry.id} data-testid="living-club-journal-entry" style={{ background: "#fffdf6", border: "1px solid #b9aa91", borderRadius: 10, padding: 10 }}><small>{t("story.week", { week: formatNumber(entry.week, locale) })}</small><strong style={{ display: "block" }}>{definition ? t(definition.titleKey as MessageKey) : entry.definitionId}</strong><span>{t(`story.choice.${entry.choiceId}` as MessageKey)} · {entry.participantIds.map((id) => livingPersonName(props.world, id)).join(", ")}</span></article>;
          })}</div>
        </div>}
      </div>
    </section>
  </div>;
}
