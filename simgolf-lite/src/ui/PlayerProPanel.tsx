import { lieLabel } from "./playerPro/lieLabel";
import { partnerCard } from "../game/playerPro/practicePartner";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { playerStrokeTimeline } from "../game/playerPro/shotPlayback";
import { IconUi } from "../assets/icons";
import "./PlayerProPanel.css";
import "./PlayerShotHud.css";
import { clubForLanding } from "./playerPro/landingClub";
import { IllustratedShotPicker } from "./playerPro/IllustratedShotPicker";
import { createCaddieGuidanceSelector } from "./playerPro/caddieGuidanceSelector";
import type { Course, PinRotation, TeeSet, World } from "../game/models/types";
import {
  PLAYER_PRO_SKILLS,
  type PlayerPlayableRound,
  type PlayerProAppearance,
  type PlayerProBackground,
  type PlayerProCareer,
  type PlayerProHandedness,
  type PlayerProPoint,
  type PlayerProSkill,
  type PlayerShotTrace,
  type PlayerShotTechnique,
} from "../game/models/playerProTypes";
import {
  availablePlayerClubs,
  checkPlayerShotCenterline,
  estimatePlayerRoll,
  flightProfileForTechnique,
  previewPlayableShot,
  withPlayerShotPath,
  type PlayerOpponent,
  type PlayerShotSelection,
  type PlayerShotPreview,
  type PlayerTrainingOption,
} from "../game/playerPro/playerPro";
import { eligiblePlayerOpponents, playerProTournamentEntries, playerTechniqueCatalog, playerTrainingOptions } from "../game/playerPro/playerProPanelAuthority";
import { PlayerTournamentEvents } from "./PlayerTournamentEvents";
import type { ShotClearanceEvidence, ShotCollision, ShotFlightProfile, ShotRuling } from "../game/rules/contracts";
import { practiceSetupBlocker } from "../game/playerPro/practiceSetup";
import { normalizeCourseLayouts } from "../game/models/courseLayouts";
import type { TournamentEvent } from "../game/tournaments/types";
import { formatCurrency } from "../i18n/format";
import type { Translator } from "../i18n/context";
import { useI18n } from "../i18n/useI18n";
import { registerPlayerProSocialCatalog } from "../i18n/playerProSocialCatalog";
import type { MessageKey } from "../i18n/catalog";
import { formatHandicapIndex } from "../game/competition/persistence";
import { courseHandicap, playingHandicapFromUnrounded, strokesByHole } from "../game/competition/handicap";
import { authoredEquipmentModifiers, mentorTechniqueDefinition, mentorTechniqueEligibility, startEquippedPlayableRound } from "../game/competition/equipmentMentor";
import { DISPERSION_CLUBS, dispersionClubIdForLabel } from "../game/rules/dispersionRegistry";
import { calculateShotStyleEffects, defaultShotStyle, lieSpinRetention, SHOT_STYLES, shotStyleForTechnique, type ShotStyleId } from "../game/rules/shotStyles";
import { usesClubShotModel } from "../game/rules/shotModelSnapshot";
import { plannerDistanceProfile, projectPlannerClubCarries } from "../game/rules/plannerClubProjection";
import type { ShotLie } from "../game/rules/contracts";
import { appliedWindCues } from "../game/render/shotTruthCues";
import { projectCommittedShot } from "../game/rules/shotTruth";
import type { EquipmentLoadout } from "../game/competition/types";
import type { ChallengeGroupRound } from "../game/competition/challengeGroupRound";
import {
  applyGroupAction,
  groupView,
  playerChallengeContractRivals,
  previewPlayerChallengeContract,
  type ChallengeGroupAction,
  type PlayerChallengeContractDraft,
  type PlayerChallengeSideBetDraft,
} from "../game/playerPro/challengePlayerProAdapter";
import {
  buildPlayerProSocialPresentation,
  type PlayerProSocialSurface,
  type SocialItemPresentation,
} from "../game/playerPro/socialPresentation";

registerPlayerProSocialCatalog();

type ProTab = "career" | "play" | "training" | "matches" | "tournaments" | PlayerProSocialSurface;

const PRO_TAB_ORDER: readonly ProTab[] = ["career", "play", "training", "matches", "tournaments", "people", "challenges", "teamBuilder", "equipment", "wardrobe", "collection", "custody"];

function labelKey(skill: PlayerProSkill): MessageKey {
  return `playerPro.skill.${skill}` as MessageKey;
}

function techniqueKey(technique: PlayerShotTechnique): MessageKey {
  return `playerPro.technique.${technique}` as MessageKey;
}

const FLIGHT_PROFILES: readonly ShotFlightProfile[] = ["low", "standard", "high"];

function styleKey(style: ShotStyleId): MessageKey {
  return `playerPro.shot.style.${style}` as MessageKey;
}

function constrainedFlight(technique: PlayerShotTechnique): ShotFlightProfile | null {
  return technique === "punch" ? "low" : technique === "flop" ? "high" : null;
}

function pointLabel(point: PlayerProPoint | null | undefined): string {
  return point ? `(${point.x.toFixed(1)}, ${point.y.toFixed(1)})` : "—";
}

function rulingLabel(ruling: ShotRuling | null | undefined, t: Translator, trace?: PlayerShotTrace): string {
  if (!ruling) {
    if (trace?.penaltyStrokes) return t("playerPro.shot.ruling.legacyPenalty", { strokes: trace.penaltyStrokes });
    return t(trace?.holed ? "playerPro.shot.ruling.holed" : "playerPro.shot.ruling.none");
  }
  if (ruling.status === "holed") return t("playerPro.shot.ruling.holed");
  if (ruling.status === "in_play") return t("playerPro.shot.ruling.inPlay");
  const kind = t(ruling.penaltyKind === "out_of_bounds" ? "playerPro.shot.penaltyKind.out_of_bounds" : "playerPro.shot.penaltyKind.penalty_area");
  return t("playerPro.shot.ruling.penalty", { kind, strokes: ruling.penaltyStrokes });
}

function collisionLabel(collision: ShotCollision | null | undefined, t: Translator): string {
  if (!collision) return t("playerPro.shot.collision.unknown");
  if (collision.kind === "none") return t("playerPro.shot.route.clear");
  if (collision.kind === "terrain") return t("playerPro.shot.route.terrain", { point: pointLabel(collision.point), terrain: lieLabel(collision.terrain, t) });
  return t("playerPro.shot.route.obstacle", {
    obstacle: t(`playerPro.shot.obstacle.${collision.obstacleType}`),
    point: pointLabel(collision.point),
    relationship: t(`playerPro.shot.relationship.${collision.clearance.relationship ?? "through"}`),
  });
}

function clearanceLabel(clearance: readonly ShotClearanceEvidence[], t: Translator): string | null {
  if (clearance.length === 0) return null;
  const nearest = clearance.slice().sort((a, b) => {
    const aDistance = a.horizontalClearanceYards ?? Math.abs(a.clearanceYards);
    const bDistance = b.horizontalClearanceYards ?? Math.abs(b.clearanceYards);
    return aDistance - bDistance;
  })[0]!;
  const distance = nearest.horizontalClearanceYards ?? Math.abs(nearest.clearanceYards);
  return t(clearance.length === 1 ? "playerPro.shot.clearance.single" : "playerPro.shot.clearance.plural", {
    count: clearance.length,
    obstacle: nearest.obstacleType ?? "terrain",
    relationship: nearest.relationship ?? "over",
    distance: distance.toFixed(1),
    point: pointLabel(nearest.point),
  });
}

function riskLabel(risk: "low" | "medium" | "high", t: Translator): string {
  return t(`playerPro.shot.risk.${risk}` as MessageKey);
}

function slopeDirection(adjustmentYards: number, t: Translator): string {
  return t(adjustmentYards > 0 ? "playerPro.shot.slope.uphill" : adjustmentYards < 0 ? "playerPro.shot.slope.downhill" : "playerPro.shot.slope.level");
}

function sidehillLabel(sidehill: "flat" | "ball_above_feet" | "ball_below_feet", t: Translator): string {
  return t(`playerPro.shot.sidehill.${sidehill}` as MessageKey);
}

function curveDirection(curveTiles: number, t: Translator): string {
  return t(curveTiles < 0 ? "playerPro.shot.curve.left" : curveTiles > 0 ? "playerPro.shot.curve.right" : "playerPro.shot.curve.straight");
}

function centerlineLabel(route: NonNullable<ReturnType<typeof checkPlayerShotCenterline>>, yardsPerTile: number, t: Translator): string {
  const { collision, clearance } = route;
  if (collision.kind === "terrain") return t("playerPro.shot.expectedContact.terrain", {
    terrain: lieLabel(collision.terrain, t), yards: Math.round(collision.distanceFromStartYards),
  });
  if (collision.kind === "obstacle") return t("playerPro.shot.expectedContact.obstacle", {
    obstacle: t(`playerPro.shot.obstacle.${collision.obstacleType}`), yards: Math.round(collision.distanceFromStartYards),
  });
  const nearby = clearance.filter((entry) => entry.obstacleType && entry.relationship && entry.relationship !== "through"
    && (entry.horizontalClearanceYards ?? 0) <= yardsPerTile)
    .sort((a, b) => (a.horizontalClearanceYards ?? 0) - (b.horizontalClearanceYards ?? 0))[0];
  return nearby?.obstacleType && nearby.relationship
    ? t("playerPro.shot.expectedClearance", {
      obstacle: t(`playerPro.shot.obstacle.${nearby.obstacleType}`), relationship: t(`playerPro.shot.relationship.${nearby.relationship}`),
    })
    : t("playerPro.shot.expectedClear");
}

function SkillGrid(props: { career: PlayerProCareer }) {
  const { t } = useI18n();
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 7 }}>
      {PLAYER_PRO_SKILLS.map((skill) => {
        const value = props.career.skills[skill];
        const xp = props.career.skillXp[skill] % 12;
        return (
          <div key={skill} style={{ padding: 8, borderRadius: 8, background: "rgba(255,255,255,.58)", border: "1px solid rgba(67,52,25,.14)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 850 }}>
              <span>{t(labelKey(skill))}</span><strong>{Math.round(value)}</strong>
            </div>
            <div role="progressbar" aria-label={t(labelKey(skill))} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)} style={{ height: 6, marginTop: 5, borderRadius: 999, background: "rgba(56,49,30,.15)", overflow: "hidden" }}>
              <div style={{ width: `${value}%`, height: "100%", background: "#4f743e" }} />
            </div>
            <small style={{ opacity: .68 }}>{t("playerPro.skillXp", { xp: xp.toFixed(1) })}</small>
          </div>
        );
      })}
    </div>
  );
}

const cardStyle = { display: "grid", gap: 6, padding: 9, borderRadius: 8, background: "rgba(255,255,255,.58)", border: "1px solid rgba(67,52,25,.14)", fontSize: 12 } as const;
const scoreLabel = (value: number | null | undefined) => value == null ? "—" : value.toFixed(1);

function HandicapSummary({ career }: { career: PlayerProCareer }) {
  const { t } = useI18n();
  const profile = career.handicapProfile;
  const records = profile.scoreRecords.slice(-6).reverse();
  const latest = records[0];
  return <section data-testid="player-handicap-summary" aria-label={t("playerPro.handicap.title")} style={cardStyle}>
    <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><strong>{t("playerPro.handicap.title")}</strong><strong data-testid="player-handicap-index">{formatHandicapIndex(profile.handicapIndex)}</strong></div>
    <div>{t(profile.confidence.status === "established" ? "playerPro.handicap.established" : "playerPro.handicap.provisional", { count: profile.confidence.eligibleRoundCount })}</div>
    {latest?.calculation && <small>{t("playerPro.handicap.movement", { before: formatHandicapIndex(latest.calculation.indexBefore), after: formatHandicapIndex(latest.calculation.indexAfter), candidate: formatHandicapIndex(latest.calculation.candidateIndex), capped: latest.calculation.movementCapped ? t("playerPro.handicap.capped") : t("playerPro.handicap.uncapped") })}</small>}
    <details>
      <summary>{t("playerPro.handicap.history", { count: profile.scoreRecords.length })}</summary>
      {records.length === 0 ? <small>{t("playerPro.handicap.noHistory")}</small> : <ol aria-label={t("playerPro.handicap.history", { count: profile.scoreRecords.length })} style={{ paddingLeft: 20, marginBottom: 0 }}>
        {records.map((record) => <li key={record.id}>{record.snapshot.course.name} · {t("playerPro.handicap.record", { gross: record.evidence.grossScore, adjusted: record.evidence.adjustedGrossScore ?? "—", differential: scoreLabel(record.evidence.differential), state: record.postingState })}</li>)}
      </ol>}
    </details>
  </section>;
}

function SnapshotScorecard({ round }: { round: PlayerPlayableRound }) {
  const { t } = useI18n();
  const snapshot = round.handicapSnapshot;
  const course = snapshot?.course;
  const handicap = course?.courseRating != null && course.slopeRating != null
    ? courseHandicap(snapshot!.handicapIndex, { courseRating: course.courseRating, slopeRating: course.slopeRating, par: course.par }) : null;
  const playing = handicap ? playingHandicapFromUnrounded(handicap.unrounded) : null;
  const owed = playing && course && (course.holes.length === 9 || course.holes.length === 18) && course.holes.every((hole) => hole.strokeIndex != null)
    ? strokesByHole(playing.rounded, course.holes.map((hole) => ({ id: hole.id, par: hole.par, strokeIndex: hole.strokeIndex! }))) : [];
  return <section data-testid="player-round-scorecard" aria-label={t("playerPro.scorecard") } style={cardStyle}>
    <strong>{t("playerPro.scorecard")}</strong>
    {snapshot ? <>
      <div>{t("playerPro.scorecard.setup", { tee: course!.teeSet, rating: course!.courseRating ?? "—", slope: course!.slopeRating ?? "—", par: course!.par, index: formatHandicapIndex(snapshot.handicapIndex), courseHandicap: handicap?.rounded ?? "—", playingHandicap: playing?.rounded ?? "—", allowance: "100%" })}</div>
      <small>{snapshot.eligibility.eligible ? t("playerPro.scorecard.valid") : t("playerPro.scorecard.invalid", { reason: snapshot.eligibility.reasons.join(" ") })}</small>
    </> : <small>{t("playerPro.scorecard.legacy")}</small>}
    <div>{t("playerPro.scorecard.format", { format: round.kind, state: round.phase === "conceded" ? t("playerPro.scorecard.conceded") : t("playerPro.scorecard.active") })}</div>
    <div role="table" aria-label={t("playerPro.scorecard.holes")} style={{ display: "grid", gap: 3 }}>
      {round.scorecard.map((row, index) => <div role="row" key={row.holeId} style={{ display: "grid", gridTemplateColumns: "auto 1fr repeat(5,auto)", gap: 6 }}><span role="cell">{index + 1}</span><span role="cell">{row.name}</span><span role="cell">{t("playerPro.scorecard.par", { par: row.par })}</span><span role="cell">{t("playerPro.scorecard.index", { index: course?.holes[index]?.strokeIndex ?? "—" })}</span><span role="cell">{t("playerPro.scorecard.owed", { strokes: owed[index] ?? 0 })}</span><span role="cell">{t("playerPro.scorecard.gross", { score: row.strokes + row.penalties })}</span><span role="cell">{t("playerPro.scorecard.net", { score: row.strokes + row.penalties - (owed[index] ?? 0) })}</span></div>)}
    </div>
  </section>;
}

function CompetitionScorecard({ career }: { career: PlayerProCareer }) {
  const { t } = useI18n();
  const round = career.activeChallengeGroupRound;
  if (!round) return null;
  return <section data-testid="competition-scorecard" aria-label={t("playerPro.competition.title")} style={cardStyle}>
    <strong>{t("playerPro.competition.title")}</strong>
    <div>{t("playerPro.competition.setup", { tee: round.teeSet, rating: round.course.rating?.courseRating ?? "—", slope: round.course.rating?.slope ?? "—", par: round.course.holes.reduce((total, hole) => total + hole.par, 0), format: round.match.scoringMode })}</div>
    <small>{t("playerPro.competition.status", { phase: round.phase, concessions: round.match.concessions.length, withdrawals: round.match.withdrawals.length })}</small>
    {round.golfers.map((golfer) => <details key={golfer.id}><summary>{t("playerPro.competition.player", { name: golfer.name, index: formatHandicapIndex(golfer.handicap.handicapIndex), course: golfer.handicap.courseHandicap, playing: golfer.handicap.playingHandicap, withdrawn: golfer.withdrawn ? t("playerPro.competition.withdrawn") : t("playerPro.competition.playing") })}</summary>
      <small>{t("playerPro.scorecard.setup", { tee: golfer.setup.teeSet, rating: golfer.setup.rating.courseRating, slope: golfer.setup.rating.slope, par: golfer.scorecard.reduce((sum, score) => sum + score.par, 0), index: formatHandicapIndex(golfer.handicap.handicapIndex), courseHandicap: golfer.handicap.courseHandicap, playingHandicap: golfer.handicap.playingHandicap, allowance: `${Math.round(golfer.handicap.allowance * 100)}%` })} · {t("courseSetup.pin", { rotation: golfer.setup.pinRotation })}</small>
      <div role="table" aria-label={t("playerPro.competition.card", { name: golfer.name })} style={{ display: "grid", gap: 3, marginTop: 5 }}>
        {golfer.scorecard.map((score, index) => <div role="row" key={score.holeId} style={{ display: "grid", gridTemplateColumns: "repeat(6,auto)", justifyContent: "space-between", gap: 5 }}><span role="cell">{index + 1}</span><span role="cell">{t("playerPro.scorecard.par", { par: score.par })}</span><span role="cell">{t("playerPro.scorecard.index", { index: score.strokeIndex })}</span><span role="cell">{t("playerPro.scorecard.owed", { strokes: score.handicapStrokes })}</span><span role="cell">{t("playerPro.scorecard.gross", { score: score.gross ?? "—" })}</span><span role="cell">{t("playerPro.scorecard.net", { score: score.net ?? "—" })}</span></div>)}
      </div>
    </details>)}
  </section>;
}

function ItemCard({ item, onToggle, toggleDisabled = false }: { item: SocialItemPresentation; onToggle?: (itemId: string) => void; toggleDisabled?: boolean }) {
  const { t } = useI18n();
  const warningId = `social-item-${item.id}-warnings`;
  const actionLabel = item.equipped ? t("playerPro.social.unequip") : t("playerPro.social.equip");
  const warnings = item.transferWarnings.map((warning) => warning === "unique-high-prestige"
    ? t("playerPro.social.transfer.unique")
    : t("playerPro.social.transfer.default"));
  return <article data-testid={`social-item-${item.id}`} style={cardStyle}>
    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "start" }}>
      <div><strong>{item.name}</strong><small style={{ display: "block" }}>{item.category} · {formatCurrency(item.value)} · {t("playerPro.social.prestige", { prestige: item.prestige })}</small></div>
      {item.equipped && <span aria-hidden="true">✓</span>}
    </div>
    {item.escrowed && <strong>{t("playerPro.social.escrowed")}</strong>}
    {warnings.length > 0 && <div id={warningId}>{warnings.map((warning, index) => <small key={item.transferWarnings[index]} style={{ display: "block" }}>{warning}</small>)}</div>}
    {onToggle && <button type="button" aria-label={`${actionLabel} · ${item.name}`} aria-describedby={warnings.length > 0 ? warningId : undefined} aria-pressed={item.equipped} disabled={item.escrowed || toggleDisabled} onClick={() => onToggle(item.id)}>{actionLabel}</button>}
  </article>;
}

function EmptySocial({ message }: { message: string }) {
  return <p style={{ padding: 10, borderRadius: 8, background: "rgba(255,255,255,.48)" }}>{message}</p>;
}

const CHALLENGE_FORMATS = ["individual", "four-ball", "alternate-shot", "scramble"] as const;
const CHALLENGE_SCORING = ["gross-stroke", "net-stroke", "gross-match", "net-match", "net-stableford"] as const;
const CHALLENGE_SIDE_BETS = ["skins", "nassau", "closest-to-pin", "longest-drive"] as const;

function ParticipantChallengeSetup(props: {
  label: string;
  testId: string;
  value: { teeSet: TeeSet; pinRotation: PinRotation };
  onChange: (value: { teeSet: TeeSet; pinRotation: PinRotation }) => void;
}) {
  const { t } = useI18n();
  return <fieldset style={{ margin: 0, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 5 }}><legend>{props.label}</legend>
    <label>{t("playerPro.play.tee")}<select data-testid={`${props.testId}-tee`} value={props.value.teeSet} onChange={(event) => props.onChange({ ...props.value, teeSet: event.target.value as TeeSet })} style={{ display: "block", width: "100%" }}>{(["forward", "member", "championship"] as const).map((value) => <option key={value}>{value}</option>)}</select></label>
    <label>{t("playerPro.play.pin")}<select data-testid={`${props.testId}-pin`} value={props.value.pinRotation} onChange={(event) => props.onChange({ ...props.value, pinRotation: event.target.value as PinRotation })} style={{ display: "block", width: "100%" }}>{(["A", "B", "C"] as const).map((value) => <option key={value}>{value}</option>)}</select></label>
  </fieldset>;
}

function ChallengeContractBuilder(props: {
  career: PlayerProCareer;
  course: Course;
  world: World;
  day: number;
  onChallenge: (draft: PlayerChallengeContractDraft) => Promise<string | null>;
  onCancel: () => Promise<string | null>;
  onNotice: (notice: string) => void;
}) {
  const { t } = useI18n();
  const rivals = useMemo(() => playerChallengeContractRivals(props.world), [props.world]);
  const layouts = normalizeCourseLayouts(props.course).layouts ?? [];
  const playable = layouts.filter((layout) => layout.state === "open" && layout.publishedHoleIds.length >= 3);
  const [opponentId, setOpponentId] = useState(rivals[0]?.id ?? "");
  const [layoutId, setLayoutId] = useState(playable[0]?.id ?? layouts[0]?.id ?? "");
  const [teamFormat, setTeamFormat] = useState<PlayerChallengeContractDraft["teamFormat"]>("individual");
  const [scoring, setScoring] = useState<PlayerChallengeContractDraft["scoring"]>("net-match");
  const defaultSetup = { teeSet: "member" as const, pinRotation: props.course.activePinRotation ?? "A" as PinRotation };
  const [participantSetups, setParticipantSetups] = useState<PlayerChallengeContractDraft["participantSetups"]>({
    player: defaultSetup,
    rival: defaultSetup,
    playerPartner: defaultSetup,
    rivalPartner: defaultSetup,
  });
  const [playerPartnerId, setPlayerPartnerId] = useState("");
  const [rivalPartnerId, setRivalPartnerId] = useState("");
  const [playerCash, setPlayerCash] = useState(100);
  const [rivalCash, setRivalCash] = useState(100);
  const [playerItemIds, setPlayerItemIds] = useState<string[]>([]);
  const [rivalItemIds, setRivalItemIds] = useState<string[]>([]);
  const [ownerTransfersConfirmed, setOwnerTransfersConfirmed] = useState(false);
  const [prestigeTransfersConfirmed, setPrestigeTransfersConfirmed] = useState(false);
  const [rivalTransfersConfirmed, setRivalTransfersConfirmed] = useState(false);
  const [sideBets, setSideBets] = useState<PlayerChallengeSideBetDraft[]>(CHALLENGE_SIDE_BETS.map((kind) => ({ kind, stake: 25, enabled: false })));
  const [rematchChallengeId, setRematchChallengeId] = useState("");
  const rival = rivals.find((candidate) => candidate.id === opponentId) ?? rivals[0];
  const draft: PlayerChallengeContractDraft = {
    ...(rematchChallengeId ? { rematchChallengeId } : {}),
    opponentId: rival?.id ?? opponentId,
    layoutId,
    teamFormat,
    scoring,
    participantSetups,
    ...(playerPartnerId ? { playerPartnerId } : {}),
    ...(rivalPartnerId ? { rivalPartnerId } : {}),
    playerCash,
    rivalCash,
    playerItemIds,
    rivalItemIds,
    sideBets,
    ownerTransfersConfirmed,
    prestigeTransfersConfirmed,
    rivalTransfersConfirmed,
  };
  const preview = (() => {
    try {
      return { value: previewPlayerChallengeContract({ course: props.course, world: props.world, day: props.day, draft }), error: null };
    } catch (error) {
      return { value: null, error: error instanceof Error ? error.message : "Challenge terms are invalid." };
    }
  })();
  const toggleItem = (id: string, selected: readonly string[], update: (ids: string[]) => void) => update(selected.includes(id) ? selected.filter((candidate) => candidate !== id) : [...selected, id]);
  const active = props.career.activeChallengeRuntime;
  const history = props.career.challenges.filter((challenge) => challenge.challengeContractId || challenge.challengeSettlement).slice(-8).reverse();
  return <section data-testid="challenge-contract-builder" style={{ ...cardStyle, gap: 9 }}>
    <strong>{t("playerPro.match.title")}</strong>
    {active ? <>
      <div role="status" data-testid="challenge-contract-status">{active.phase} · {active.contract.terms.format.teamFormat} · {active.contract.terms.format.scoring}</div>
      {active.phase === "escrowed" && <button data-testid="cancel-challenge-contract" onClick={() => void props.onCancel().then((message) => props.onNotice(message ?? `✓ ${t("challenge.cancel")}`))}>{t("challenge.cancel")}</button>}
    </> : <>
      {rivals.length === 0 && <div role="alert">{t("playerPro.match.none")}</div>}
      <>
        <label>{t("challenge.rival")}<select data-testid="challenge-rival" value={rival?.id ?? ""} onChange={(event) => { setOpponentId(event.target.value); setRivalItemIds([]); setRematchChallengeId(""); }} style={{ display: "block", width: "100%" }}>{rivals.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}</select></label>
        {rematchChallengeId && <div role="status">{t("challenge.rematchReady")}</div>}
        <label>{t("playerPro.play.route")}<select data-testid="challenge-route" value={layoutId} onChange={(event) => setLayoutId(event.target.value)} style={{ display: "block", width: "100%" }}>{layouts.map((layout) => <option key={layout.id} value={layout.id} disabled={layout.state !== "open" || layout.publishedHoleIds.length < 3}>{layout.name}</option>)}</select></label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          <label>{t("challenge.format")}<select data-testid="challenge-format" value={teamFormat} onChange={(event) => setTeamFormat(event.target.value as typeof teamFormat)} style={{ display: "block", width: "100%" }}>{CHALLENGE_FORMATS.map((value) => <option key={value}>{value}</option>)}</select></label>
          <label>{t("challenge.scoring")}<select data-testid="challenge-scoring" value={scoring} onChange={(event) => setScoring(event.target.value as typeof scoring)} style={{ display: "block", width: "100%" }}>{CHALLENGE_SCORING.map((value) => <option key={value}>{value}</option>)}</select></label>
        </div>
        <ParticipantChallengeSetup label={t("challenge.setup", { name: props.career.identity.name })} testId="challenge-player" value={participantSetups.player} onChange={(value) => setParticipantSetups({ ...participantSetups, player: value })} />
        <ParticipantChallengeSetup label={t("challenge.setup", { name: rival?.name ?? t("challenge.rival") })} testId="challenge-rival" value={participantSetups.rival} onChange={(value) => setParticipantSetups({ ...participantSetups, rival: value })} />
        {teamFormat !== "individual" && <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          <label>{t("challenge.partner", { name: props.career.identity.name })}<select data-testid="challenge-player-partner" value={playerPartnerId} onChange={(event) => setPlayerPartnerId(event.target.value)} style={{ display: "block", width: "100%" }}><option value="">{t("challenge.select")}</option>{rivals.filter((candidate) => candidate.id !== rival?.id).map((candidate) => <option key={candidate.id}>{candidate.id}</option>)}</select></label>
          <label>{t("challenge.partner", { name: rival?.name ?? t("challenge.rival") })}<select data-testid="challenge-rival-partner" value={rivalPartnerId} onChange={(event) => setRivalPartnerId(event.target.value)} style={{ display: "block", width: "100%" }}><option value="">{t("challenge.select")}</option>{rivals.filter((candidate) => candidate.id !== rival?.id && candidate.id !== playerPartnerId).map((candidate) => <option key={candidate.id}>{candidate.id}</option>)}</select></label>
        </div>}
        {teamFormat !== "individual" && <>
          <ParticipantChallengeSetup label={t("challenge.setup", { name: rivals.find((candidate) => candidate.id === playerPartnerId)?.name ?? t("challenge.select") })} testId="challenge-player-partner" value={participantSetups.playerPartner ?? participantSetups.player} onChange={(value) => setParticipantSetups({ ...participantSetups, playerPartner: value })} />
          <ParticipantChallengeSetup label={t("challenge.setup", { name: rivals.find((candidate) => candidate.id === rivalPartnerId)?.name ?? t("challenge.select") })} testId="challenge-rival-partner" value={participantSetups.rivalPartner ?? participantSetups.rival} onChange={(value) => setParticipantSetups({ ...participantSetups, rivalPartner: value })} />
        </>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}><label>{t("challenge.cash", { name: props.career.identity.name })}<input data-testid="challenge-player-cash" type="number" min={0} step={25} value={playerCash} onChange={(event) => setPlayerCash(Math.max(0, Math.floor(Number(event.target.value))))} style={{ width: "100%" }} /></label><label>{t("challenge.cash", { name: rival?.name ?? t("challenge.rival") })}<input data-testid="challenge-rival-cash" type="number" min={0} step={25} value={rivalCash} onChange={(event) => setRivalCash(Math.max(0, Math.floor(Number(event.target.value))))} style={{ width: "100%" }} /></label></div>
        <details><summary>{t("challenge.items", { name: props.career.identity.name, count: playerItemIds.length })}</summary>{props.career.inventory.items.filter((item) => item.transferable && item.ownerId === props.career.identity.id && item.custodianId === props.career.identity.id && !props.career.inventory.escrowItemIds.includes(item.id)).map((item) => <label key={item.id} style={{ display: "block" }}><input data-testid={`challenge-player-item-${item.id}`} type="checkbox" checked={playerItemIds.includes(item.id)} onChange={() => toggleItem(item.id, playerItemIds, setPlayerItemIds)} /> {item.name} · {formatCurrency(item.remainingValue)}</label>)}</details>
        <details><summary>{t("challenge.items", { name: rival?.name ?? t("challenge.rival"), count: rivalItemIds.length })}</summary>{rival?.holdings.map((item) => <label key={item.id} style={{ display: "block" }}><input data-testid={`challenge-rival-item-${item.id}`} type="checkbox" checked={rivalItemIds.includes(item.id)} onChange={() => toggleItem(item.id, rivalItemIds, setRivalItemIds)} /> {item.name} · {formatCurrency(item.remainingValue)}</label>)}</details>
        <details><summary>{t("challenge.sideBets")}</summary>{sideBets.map((sideBet, index) => <div key={sideBet.kind} style={{ display: "grid", gridTemplateColumns: "1fr 90px", gap: 5 }}><label><input data-testid={`challenge-sidebet-${sideBet.kind}`} type="checkbox" checked={sideBet.enabled} onChange={(event) => setSideBets(sideBets.map((candidate, candidateIndex) => candidateIndex === index ? { ...candidate, enabled: event.target.checked } : candidate))} /> {sideBet.kind}</label><input aria-label={`${sideBet.kind} ${t("stat.cash")}`} type="number" min={1} step={25} value={sideBet.stake} onChange={(event) => setSideBets(sideBets.map((candidate, candidateIndex) => candidateIndex === index ? { ...candidate, stake: Math.max(1, Math.floor(Number(event.target.value))) } : candidate))} /></div>)}</details>
        <label><input data-testid="challenge-confirm-owner" type="checkbox" checked={ownerTransfersConfirmed} onChange={(event) => setOwnerTransfersConfirmed(event.target.checked)} /> {t("challenge.confirmOwner")}</label>
        <label><input data-testid="challenge-confirm-prestige" type="checkbox" checked={prestigeTransfersConfirmed} onChange={(event) => setPrestigeTransfersConfirmed(event.target.checked)} /> {t("challenge.confirmPrestige")}</label>
        <label><input data-testid="challenge-confirm-rival" type="checkbox" checked={rivalTransfersConfirmed} onChange={(event) => setRivalTransfersConfirmed(event.target.checked)} /> {t("challenge.confirmRival")}</label>
        <div role="note" data-testid="challenge-stakes-warning" style={{ padding: 8, borderRadius: 7, background: "#f5e5b8" }}>{t("challenge.accept")}. {t("challenge.cancel")}. {t("challenge.warning")} {t("challenge.rematchReady")}</div>
        {preview.value ? <div data-testid="challenge-value-preview">{t("challenge.values", { player: formatCurrency(preview.value.evaluation.valueComparison.playerValue), rival: formatCurrency(preview.value.evaluation.valueComparison.rivalValue), difference: preview.value.evaluation.valueComparison.valueDifferencePercent.toFixed(1), status: preview.value.evaluation.valueComparison.withinTolerance ? t("challenge.withinTolerance") : t("challenge.addCash", { amount: formatCurrency(preview.value.evaluation.valueComparison.cashBalancingAmount) }) })}</div> : <div role="alert">{preview.error}</div>}
        <button data-testid="accept-challenge-contract" disabled={!preview.value?.evaluation.appraisalEligible} onClick={() => void props.onChallenge(draft).then((message) => props.onNotice(message ?? `✓ ${t("challenge.accept")}`))}>{t("challenge.accept")}</button>
      </>
    </>}
    {props.career.rivalCustody.length > 0 && <details open><summary>{t("challenge.custody")}</summary>{props.career.rivalCustody.map((entry) => {
      const rematch = props.career.challenges.find((challenge) => challenge.id === entry.rematchChallengeId && challenge.status === "offered");
      return <div key={entry.id}>{entry.itemSnapshot.name} · {entry.status} · {entry.rivalName}{rematch && <button data-testid={`prepare-rematch-${entry.id}`} onClick={() => {
        setRematchChallengeId(rematch.id);
        setOpponentId(rematch.opponentId);
        setTeamFormat("individual");
        setPlayerCash(0);
        setRivalCash(0);
        setPlayerItemIds([]);
        setRivalItemIds([]);
        setSideBets(CHALLENGE_SIDE_BETS.map((kind) => ({ kind, stake: 25, enabled: false })));
      }}>{t("challenge.prepareRematch")}</button>}</div>;
    })}</details>}
    {history.length > 0 && <details><summary>{t("challenge.history")}</summary>{history.map((entry) => <div key={entry.id}>{entry.opponentName} · {entry.status} · {entry.result ?? entry.challengeSettlement?.evidence.kind ?? "pending"}</div>)}</details>}
  </section>;
}

export function PlayerProPanel(props: {
  career: PlayerProCareer;
  course: Course;
  world: World;
  day: number;
  onUpdateIdentity: (identity: PlayerProCareer["identity"]) => void;
  initialHoleId?: string;
  onPractice?: (layoutId: string, holeId: string, tee: TeeSet, pin: PinRotation, partnerId?: string) => Promise<string | null>;
  onStartRound: (layoutId: string, teeSet: TeeSet, pinRotation: PinRotation) => Promise<string | null>;
  onTrain: (option: PlayerTrainingOption) => Promise<string | null>;
  onChallenge: (draft: PlayerChallengeContractDraft | null) => Promise<string | null>;
  onMentorChallenge: (opponent: PlayerOpponent) => Promise<string | null>;
  onLoadout: (loadout: EquipmentLoadout) => Promise<string | null>;
  onTournament: (event: TournamentEvent) => Promise<string | null>;
  onResume: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<ProTab>(props.career.activeRound ? "play" : "career");
  const layouts = normalizeCourseLayouts(props.course).layouts ?? [];
  const playable = layouts.filter((layout) => layout.state === "open" && layout.publishedHoleIds.length >= 3);
  const [layoutId, setLayoutId] = useState(playable[0]?.id ?? layouts[0]?.id ?? "");
  const [teeSet, setTeeSet] = useState<TeeSet>("member");
  const [pinRotation, setPinRotation] = useState<PinRotation>(props.course.activePinRotation ?? "A");
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState(props.career.identity.name);
  const [appearance, setAppearance] = useState<PlayerProAppearance>(props.career.identity.appearance);
  const [handedness, setHandedness] = useState<PlayerProHandedness>(props.career.identity.handedness);
  const [background, setBackground] = useState<PlayerProBackground>(props.career.identity.background);
  const options = useMemo(() => playerTrainingOptions(props.course, props.world, props.day), [props.course, props.day, props.world]);
  const opponents = useMemo(() => eligiblePlayerOpponents(props.world), [props.world]);
  const events = playerProTournamentEntries(props.world, props.career);
  const social = useMemo(() => buildPlayerProSocialPresentation(props.world, props.career), [props.career, props.world]);
  const functionalItems = props.career.inventory.items.filter((item) => authoredEquipmentModifiers(item).length > 0);
  const equippedItemIds = new Set([...
    props.career.equipmentLoadout.clubItemIds,
    props.career.equipmentLoadout.bagItemId,
    props.career.equipmentLoadout.outfitItemId,
    props.career.equipmentLoadout.watchItemId,
  ].filter((id): id is string => typeof id === "string"));
  const toggleEquipment = (itemId: string) => {
    const item = props.career.inventory.items.find((candidate) => candidate.id === itemId);
    if (!item) return;
    const current = props.career.equipmentLoadout;
    let next: EquipmentLoadout = current;
    if (item.category === "club") next = { ...current, clubItemIds: equippedItemIds.has(item.id) ? current.clubItemIds.filter((id) => id !== item.id) : [...current.clubItemIds, item.id] };
    else if (item.category === "bag") next = { ...current, bagItemId: equippedItemIds.has(item.id) ? undefined : item.id };
    else if (item.category === "outfit") next = { ...current, outfitItemId: equippedItemIds.has(item.id) ? undefined : item.id };
    else if (item.category === "watch") next = { ...current, watchItemId: equippedItemIds.has(item.id) ? undefined : item.id };
    void props.onLoadout(next).then((message) => setNotice(message ?? `✓ ${t("playerPro.equipmentMentor.updated")}`));
  };
  const [chosenHole, chooseHole] = useState(props.initialHoleId);
  const [partner, setPartner] = useState("");
  const layout = layouts.find(l => l.id === layoutId);
  const byId = new Map(props.course.holes.map(h => [h.id, h]));
  const routed = layout?.publishedHoleIds.map(id => byId.get(id)) ?? [];
  const missing = routed.findIndex(h => !h?.tee || !h.green);
  const practiceIds = [...new Set([...(layout?.publishedHoleIds ?? []), ...(layout?.draftHoleIds ?? [])])];
  const practiceId = chosenHole && practiceIds.includes(chosenHole) ? chosenHole : practiceIds[0];
  const selectedHole = byId.get(practiceId);
  const practiceBlocker = practiceSetupBlocker(props.course, selectedHole, teeSet, pinRotation);
  const roundPreview = useMemo(() => {
    const selectedLayoutPlayable = (normalizeCourseLayouts(props.course).layouts ?? [])
      .some((layout) => layout.id === layoutId && layout.state === "open" && layout.publishedHoleIds.length >= 3);
    if (!selectedLayoutPlayable) return null;
    const started = startEquippedPlayableRound({ course: props.course, world: props.world, layoutId, teeSet, pinRotation, day: props.day });
    return started.ok ? started.round : null;
  }, [layoutId, pinRotation, props.course, props.day, props.world, teeSet]);

  const tabRefs = useRef<Partial<Record<ProTab, HTMLButtonElement | null>>>({});
  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, candidate: ProTab) => {
    const current = PRO_TAB_ORDER.indexOf(candidate);
    let next: number;
    switch (event.key) {
      case "ArrowRight": next = (current + 1) % PRO_TAB_ORDER.length; break;
      case "ArrowLeft": next = (current - 1 + PRO_TAB_ORDER.length) % PRO_TAB_ORDER.length; break;
      case "Home": next = 0; break;
      case "End": next = PRO_TAB_ORDER.length - 1; break;
      default: return;
    }
    event.preventDefault();
    const selected = PRO_TAB_ORDER[next];
    setTab(selected);
    tabRefs.current[selected]?.focus();
  };
  return (
    <aside className="cc-player-pro-panel" role="dialog" aria-modal="false" aria-labelledby="player-pro-title" data-testid="player-pro-panel">
      <header className="cc-player-pro-header">
        <div className="cc-player-pro-avatar" aria-hidden="true"><IconUi name="player" /></div>
        <div className="cc-player-pro-heading"><small>{t("playerPro.title")}</small><h2 id="player-pro-title">{props.career.identity.name}</h2></div>
        <button className="cc-player-pro-close" type="button" aria-label={t("playerPro.close")} onClick={props.onClose}><IconUi name="close" /></button>
      </header>

      <nav className="cc-player-pro-tabs" role="tablist" aria-orientation="horizontal" aria-label={t("playerPro.title")}>
        {PRO_TAB_ORDER.map((candidate) => <button
          key={candidate}
          id={`player-pro-tab-${candidate}`}
          data-testid={`player-pro-tab-${candidate}`}
          type="button"
          role="tab"
          aria-selected={tab === candidate}
          aria-controls={`player-pro-surface-${candidate}`}
          tabIndex={tab === candidate ? 0 : -1}
          ref={(element) => { tabRefs.current[candidate] = element; }}
          onClick={() => setTab(candidate)}
          onKeyDown={(event) => handleTabKeyDown(event, candidate)}
        >{t(`playerPro.tab.${candidate}` as MessageKey)}</button>)}
      </nav>

      <div className="cc-player-pro-body" id={`player-pro-surface-${tab}`} role="tabpanel" aria-labelledby={`player-pro-tab-${tab}`} tabIndex={0}>
        {notice && <div role="status" style={{ padding: 8, borderRadius: 8, background: notice.startsWith("✓") ? "#dfeeda" : "#f7dfd7", color: "#492b20" }}>{notice}</div>}

        {tab === "career" && <>
          <section style={{ display: "grid", gap: 8 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 7 }}>
              <input aria-label={t("playerPro.creation.name")} value={name} maxLength={30} onChange={(event) => setName(event.target.value)} />
              <select aria-label={t("playerPro.creation.appearance")} value={appearance} onChange={(event) => setAppearance(event.target.value as PlayerProAppearance)}>
                {(["classic", "sport", "heritage"] as const).map((value) => <option key={value} value={value}>{t(`playerPro.appearance.${value}` as MessageKey)}</option>)}
              </select>
              <select aria-label={t("playerPro.creation.handedness")} value={handedness} onChange={(event) => setHandedness(event.target.value as PlayerProHandedness)}>
                {(["right", "left"] as const).map((value) => <option key={value} value={value}>{t(`playerPro.handedness.${value}` as MessageKey)}</option>)}
              </select>
              <select aria-label={t("playerPro.creation.background")} value={background} onChange={(event) => setBackground(event.target.value as PlayerProBackground)}>
                {(["architect", "operator", "host"] as const).map((value) => <option key={value} value={value}>{t(`playerPro.background.${value}` as MessageKey)}</option>)}
              </select>
            </div>
            <small>{t(`playerPro.background.${background}.benefit` as MessageKey)}</small>
            <button onClick={() => props.onUpdateIdentity({ ...props.career.identity, name: name.trim() || props.career.identity.name, appearance, handedness, background })}>{t("playerPro.profile.save")}</button>
          </section>
          <section><h3 style={{ margin: "0 0 8px" }}>{t("playerPro.skills")}</h3><SkillGrid career={props.career} /></section>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <strong>{t("playerPro.careerPoints", { points: props.career.careerPoints })}</strong>
            <strong>{t("playerPro.earnings", { amount: formatCurrency(props.career.earnings) })}</strong>
          </div>
          <HandicapSummary career={props.career} />
          <CompetitionScorecard career={props.career} />
          <section data-testid="player-equipment-mentor" style={cardStyle}>
            <strong>{t("playerPro.equipmentMentor.title")}</strong>
            <div>{t("playerPro.equipmentMentor.loadout", { count: props.career.equipmentLoadout.clubItemIds.length + Number(Boolean(props.career.equipmentLoadout.bagItemId)) + Number(Boolean(props.career.equipmentLoadout.outfitItemId)) + Number(Boolean(props.career.equipmentLoadout.watchItemId)) })}</div>
            <small>{props.career.equipmentLoadout.techniqueId
              ? t("playerPro.equipmentMentor.selected", { name: mentorTechniqueDefinition(props.career.equipmentLoadout.techniqueId).name })
              : t("playerPro.equipmentMentor.noTechnique")}</small>
            <div>{props.career.learnedTechniques.length
              ? props.career.learnedTechniques.map((id) => mentorTechniqueDefinition(id).name).join(" · ")
              : t("playerPro.equipmentMentor.noneLearned")}</div>
            {functionalItems.map((item) => <button key={item.id} type="button" aria-pressed={equippedItemIds.has(item.id)} disabled={Boolean(props.career.activeRound || props.career.activeChallengeGroupRound)} onClick={() => toggleEquipment(item.id)}>{equippedItemIds.has(item.id) ? "✓ " : ""}{item.name}</button>)}
            <label>{t("playerPro.equipmentMentor.techniqueLabel")}<select disabled={Boolean(props.career.activeRound || props.career.activeChallengeGroupRound)} value={props.career.equipmentLoadout.techniqueId ?? ""} onChange={(event) => { void props.onLoadout({ ...props.career.equipmentLoadout, techniqueId: event.target.value ? event.target.value as EquipmentLoadout["techniqueId"] : undefined }).then((message) => setNotice(message ?? `✓ ${t("playerPro.equipmentMentor.updated")}`)); }} style={{ display: "block", width: "100%", padding: 7 }}><option value="">{t("playerPro.equipmentMentor.noTechnique")}</option>{props.career.learnedTechniques.map((id) => <option key={id} value={id}>{mentorTechniqueDefinition(id).name}</option>)}</select></label>
            {props.career.activeMentorTechniqueChallenge && <div role="status"><strong>{t("playerPro.equipmentMentor.objective", { name: mentorTechniqueDefinition(props.career.activeMentorTechniqueChallenge.techniqueId).name })}</strong><br /><small>{props.career.activeMentorTechniqueChallenge.objective}</small></div>}
            {props.career.activeRound?.performanceLoadout && <small>{t("playerPro.equipmentMentor.frozen", { count: props.career.activeRound.performanceLoadout.itemIds.length })}</small>}
          </section>
          {props.career.rewardEntitlements.entitlements.length > 0 && <section data-testid="player-reward-entitlements" style={cardStyle}>
            {props.career.rewardEntitlements.entitlements.slice().reverse().map((reward) => <div key={reward.id} style={{ borderTop: "1px solid rgba(60,50,30,.14)", paddingTop: 6 }}>
                <div><strong>{reward.name}</strong> · {reward.status}</div>
                <small>{reward.kind === "service-credit" ? formatCurrency(reward.remainingValue) : reward.remainingQuantity}</small>
              </div>)}
          </section>}
          <section>
            <h3 style={{ margin: "0 0 7px" }}>{t("playerPro.techniques")}</h3>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
              {playerTechniqueCatalog(props.career.skills).map((item) => <span key={item.technique} style={{ padding: "4px 7px", borderRadius: 999, background: item.unlocked ? "#dbead2" : "rgba(70,65,50,.1)", opacity: item.unlocked ? 1 : .62 }}>{item.unlocked ? "✓" : "🔒"} {t(techniqueKey(item.technique))}</span>)}
            </div>
          </section>
          <section>
            <h3 style={{ margin: "0 0 7px" }}>{t("playerPro.recentRounds")}</h3>
            {props.career.rounds.length === 0 ? <p>{t("playerPro.noRounds")}</p> : props.career.rounds.slice(-6).reverse().map((round) => <div key={round.id} style={{ padding: "7px 0", borderTop: "1px solid rgba(60,50,30,.14)" }}>{t("playerPro.roundLine", { course: round.courseName, score: round.scoreToPar > 0 ? `+${round.scoreToPar}` : round.scoreToPar, result: round.result })}<br /><small>{Object.entries(round.skillGains).map(([skill, gain]) => `+${gain} ${t(labelKey(skill as PlayerProSkill))}`).join(" · ")}</small></div>)}
          </section>
        </>}

        {tab === "play" && <section style={{ display: "grid", gap: 9 }}>
          <h3 style={{ margin: 0 }}>{t("playerPro.play.title")}</h3>
          <p style={{ margin: 0, fontSize: 12 }}>{t("playerPro.play.help")}</p>
          {props.career.activeRound ? <>
            <div style={{ padding: 10, borderRadius: 8, background: "#e2eedb" }}><strong>{props.career.activeRound.course.courseName}</strong><div>{t("playerPro.shot.hole", { hole: props.career.activeRound.currentHoleIndex + 1, count: props.career.activeRound.course.holes.length, name: props.career.activeRound.course.holes[props.career.activeRound.currentHoleIndex].name })}</div></div>
            <SnapshotScorecard round={props.career.activeRound} />
            <button data-testid="resume-player-round" onClick={props.onResume}>{t("playerPro.play.resume")}</button>
          </> : <>
            <label>{t("playerPro.play.route")}<select data-testid="player-pro-route" value={layoutId} onChange={(event) => setLayoutId(event.target.value)} style={{ display: "block", width: "100%", padding: 8 }}>{layouts.map((layout) => <option key={layout.id} value={layout.id} disabled={layout.state !== "open" || layout.publishedHoleIds.length < 3}>{layout.name} · {layout.publishedHoleIds.length}</option>)}</select></label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <label>{t("playerPro.play.tee")}<select value={teeSet} onChange={(event) => setTeeSet(event.target.value as TeeSet)} style={{ display: "block", width: "100%", padding: 8 }}><option value="forward">{t("playerPro.play.tee.forward")}</option><option value="member">{t("playerPro.play.tee.member")}</option><option value="championship">{t("playerPro.play.tee.championship")}</option></select></label>
              <label>{t("playerPro.play.pin")}<select value={pinRotation} onChange={(event) => setPinRotation(event.target.value as PinRotation)} style={{ display: "block", width: "100%", padding: 8 }}><option value="A">{t("playerPro.play.pinOption", { rotation: "A" })}</option><option value="B">{t("playerPro.play.pinOption", { rotation: "B" })}</option><option value="C">{t("playerPro.play.pinOption", { rotation: "C" })}</option></select></label>
            </div>
            {roundPreview && <SnapshotScorecard round={roundPreview} />}
            <button data-testid="start-player-round" disabled={!roundPreview} onClick={() => { void props.onStartRound(layoutId, teeSet, pinRotation).then((message) => setNotice(message ?? `✓ ${t("playerPro.play.resume")}`)); }}>{t("playerPro.play.start")}</button>
            {playable.length === 0 && <div role="alert">{t("playerPro.play.blocked")}</div>}
            {missing >= 0 && <div role="status" data-testid="practice-blocker">
              {t("practice.route", { ready: routed.filter(h => h?.tee && h.green).length, total: routed.length })} · {t("practice.missing", { number: missing + 1, part: t(routed[missing]?.tee ? "practice.pin" : "practice.tee") })}
            </div>}
            {props.onPractice && practiceIds.length > 0 && <div style={{ display: "grid", gap: 7, background: "#edf1df", borderRadius: 8, padding: 10 }}>
              <label>{t("practice.select")} <select data-testid="practice-hole" value={practiceId} onChange={event => chooseHole(event.target.value)}>
                {practiceIds.map((id, index) => <option key={id} value={id}>{index + 1} · {byId.get(id)?.name || id}</option>)}
              </select></label>
              {!!props.world.livingClub?.regulars.length && <label>{t("practice.partner")} <select data-testid="practice-partner" value={partner} onChange={e => setPartner(e.target.value)}>
                <option value="">{t("practice.solo")}</option>
                {props.world.livingClub.regulars.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select></label>}
              <small>{t("practice.help")}</small>
              {practiceBlocker && <small role="status">{t(practiceBlocker)}</small>}
              <button data-testid="play-this-hole" disabled={!!practiceBlocker} onClick={() => {
                void props.onPractice?.(layoutId, practiceId, teeSet, pinRotation, partner || undefined).then(setNotice);
              }}>{t("practice.single")}</button>
            </div>}
          </>}
        </section>}

        {tab === "training" && <section>
          <h3 style={{ margin: 0 }}>{t("playerPro.training.title")}</h3><p style={{ fontSize: 12 }}>{t("playerPro.training.help")}</p>
          {options.length === 0 ? <p>{t("playerPro.training.none")}</p> : <div style={{ display: "grid", gap: 7 }}>{options.map((option) => <div key={option.id} style={{ display: "grid", gridTemplateColumns: "1fr auto", alignItems: "center", gap: 8, padding: 8, borderRadius: 8, background: "rgba(255,255,255,.55)" }}><div><strong>{t("playerPro.training.session", { facility: option.facilityName, skill: t(labelKey(option.skill)) })}</strong><br /><small>{t("playerPro.training.meta", { minutes: option.minutes, cost: formatCurrency(option.cost) })}</small>{option.blocker && <div style={{ color: "#873324", fontSize: 11 }}>{t("playerPro.training.blocked", { reason: option.blocker })}</div>}</div><button disabled={!option.available || props.world.cash < option.cost} onClick={() => { void props.onTrain(option).then((message) => setNotice(message ?? `✓ ${t("playerPro.training.start")}`)); }}>{t("playerPro.training.start")}</button></div>)}</div>}
        </section>}

        {tab === "matches" && <section>
          <h3 style={{ margin: 0 }}>{t("playerPro.match.title")}</h3><p style={{ fontSize: 12 }}>{t("playerPro.match.help")}</p>
          <ChallengeContractBuilder career={props.career} course={props.course} world={props.world} day={props.day} onChallenge={props.onChallenge} onCancel={() => props.onChallenge(null)} onNotice={setNotice} />
          {opponents.length > 0 && <details><summary>{t("playerPro.equipmentMentor.title")}</summary><div style={{ display: "grid", gap: 7 }}>{opponents.map((opponent) => {
            const mentor = mentorTechniqueEligibility(props.world, opponent.id);
            return <div key={opponent.id} style={{ padding: 8, borderRadius: 8, background: "rgba(255,255,255,.55)" }}><strong>{opponent.name}</strong>{mentor.techniqueId && !props.career.learnedTechniques.includes(mentor.techniqueId) && <button data-testid={`start-mentor-${opponent.id}`} disabled={!mentor.eligible} title={mentor.blockers.join(" ")} onClick={() => { void props.onMentorChallenge(opponent).then((message) => setNotice(message ?? `✓ ${t("playerPro.play.resume")}`)); }}>{t("playerPro.equipmentMentor.startObjective")}</button>}</div>;
          })}</div></details>}
        </section>}

        {tab === "people" && social && <section data-testid="player-pro-people" style={{ display: "grid", gap: 9 }}>
          <h3 style={{ margin: 0 }}>{t("playerPro.tab.people")}</h3>
          {social.people.length === 0 ? <EmptySocial message={t("livingClub.people.empty")} /> : social.people.map((person) => <article key={person.id} data-testid={`player-pro-person-${person.id}`} style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}><strong>{person.name}</strong><span>{person.relationship.tier} · {person.relationship.score}</span></div>
            {person.biography && <p style={{ margin: 0 }}>{person.biography}</p>}
            {person.occupation && <small>{person.occupation} · {person.communityRole}</small>}
            <div>{t("retention.roundCount", { count: person.rounds })} · {t("playerPro.handicap.title")} {person.handicap ?? "—"}</div>
            {person.preferredFormats.length > 0 && <div>{t("challenge.format")}: {person.preferredFormats.join(" · ")}</div>}
            {person.revealedHistory.length > 0 && <details><summary>{t("livingClub.history")} ({person.revealedHistory.length})</summary>{person.revealedHistory.map((fact) => <div key={fact.id}>{fact.text} <small>· {fact.revealedBy}</small></div>)}</details>}
            {person.knownHoldings.length > 0 && <details><summary>{t("playerPro.social.people.holdings", { count: person.knownHoldings.length })}</summary>{person.knownHoldings.map((item) => <ItemCard key={item.id} item={item} />)}</details>}
            {person.pastMatches.length > 0 && <details><summary>{t("playerPro.tab.matches")} ({person.pastMatches.length})</summary>{person.pastMatches.map((match) => <div key={match.id}>{match.kind} · {match.status} · {match.result ?? "—"}</div>)}</details>}
            {person.grantedRewardConnections.length > 0 && <details><summary>{t("playerPro.social.people.rewards", { count: person.grantedRewardConnections.length })}</summary>{person.grantedRewardConnections.map((reward) => <div key={reward.id}>{reward.name} · {reward.kind} · {reward.status}</div>)}</details>}
          </article>)}
        </section>}

        {tab === "challenges" && social && <section data-testid="player-pro-challenges" style={{ display: "grid", gap: 9 }}>
          <h3 style={{ margin: 0 }}>{t("playerPro.tab.challenges")}</h3>
          {social.challenge.runtime ? <article data-testid="social-challenge-runtime" style={cardStyle}>
            <strong>{social.challenge.runtime.phase} · {social.challenge.runtime.format.teamFormat} · {social.challenge.runtime.format.scoring}</strong>
            {social.challenge.runtime.escrow && <div data-testid="social-challenge-escrow">{t("playerPro.social.challenges.escrow", { status: social.challenge.runtime.escrow.status, cash: formatCurrency(social.challenge.runtime.escrow.player?.reservedCash ?? 0), items: social.challenge.runtime.escrow.player?.itemIds.length ?? 0 })}</div>}
            <div>{social.challenge.runtime.firstShot ? t("playerPro.social.locked", { shot: social.challenge.runtime.firstShot.shotId }) : t("challenge.cancel")}</div>
          </article> : <EmptySocial message={t("playerPro.social.noContract")} />}
          {social.challenge.history.length > 0 && <details><summary>{t("challenge.history")} ({social.challenge.history.length})</summary>{social.challenge.history.slice().reverse().map((entry) => <div key={entry.id} style={{ padding: "6px 0", borderTop: "1px solid rgba(60,50,30,.14)" }}>{entry.opponentName} · {entry.status} · {entry.result ?? "—"}{entry.settlement && <small style={{ display: "block" }}>{entry.settlement.kind} · {entry.settlement.transferredItemIds.length}</small>}</div>)}</details>}
          <ChallengeContractBuilder career={props.career} course={props.course} world={props.world} day={props.day} onChallenge={props.onChallenge} onCancel={() => props.onChallenge(null)} onNotice={setNotice} />
        </section>}

        {tab === "teamBuilder" && social && <section data-testid="player-pro-team-builder" style={{ display: "grid", gap: 9 }}>
          <h3 style={{ margin: 0 }}>{t("playerPro.tab.teamBuilder")}</h3>
          {social.teamBuilder.activeGroup && <article data-testid="social-active-group" style={cardStyle}>
            <strong>{social.teamBuilder.activeGroup.golfers.length} · {social.teamBuilder.activeGroup.match.scoringMode} · {social.teamBuilder.activeGroup.phase}</strong>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(135px,1fr))", gap: 7 }}>
              {social.teamBuilder.activeGroup.golfers.map((golfer) => <div key={golfer.id} style={{ padding: 7, borderRadius: 7, background: "rgba(255,255,255,.62)" }}><strong>{golfer.name}</strong><small style={{ display: "block" }}>{golfer.teamId || t("golfer.none")} · {t("playerPro.handicap.title")} {formatHandicapIndex(golfer.handicap.handicapIndex)}</small><small>{golfer.setup.teeSet} / {golfer.setup.pinRotation} · {golfer.controller}</small></div>)}
            </div>
          </article>}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 7 }}>
            {social.teamBuilder.candidates.map((candidate) => <article key={candidate.id} style={cardStyle}><strong>{candidate.name}</strong><small>{candidate.relationship.tier} · {t("playerPro.handicap.title")} {candidate.handicap == null ? "—" : formatHandicapIndex(candidate.handicap)}</small><small>{candidate.preferredFormats.join(" · ") || t("golfer.none")}</small></article>)}
          </div>
        </section>}

        {tab === "equipment" && social && <section data-testid="player-pro-equipment" style={{ display: "grid", gap: 9 }}>
          <h3 style={{ margin: 0 }}>{t("playerPro.tab.equipment")}</h3>
          {social.equipment.items.length === 0 ? <EmptySocial message={t("playerPro.social.items.empty")} /> : social.equipment.items.map((item) => <ItemCard key={item.id} item={item} onToggle={toggleEquipment} toggleDisabled={Boolean(props.career.activeRound || props.career.activeChallengeGroupRound)} />)}
          <label>{t("playerPro.equipmentMentor.techniqueLabel")}<select disabled={Boolean(props.career.activeRound || props.career.activeChallengeGroupRound)} value={props.career.equipmentLoadout.techniqueId ?? ""} onChange={(event) => { void props.onLoadout({ ...props.career.equipmentLoadout, techniqueId: event.target.value ? event.target.value as EquipmentLoadout["techniqueId"] : undefined }).then((message) => setNotice(message ?? `✓ ${t("playerPro.equipmentMentor.updated")}`)); }} style={{ display: "block", width: "100%", padding: 7 }}><option value="">{t("playerPro.equipmentMentor.noTechnique")}</option>{props.career.learnedTechniques.map((id) => <option key={id} value={id}>{mentorTechniqueDefinition(id).name}</option>)}</select></label>
        </section>}

        {tab === "wardrobe" && social && <section data-testid="player-pro-wardrobe" style={{ display: "grid", gap: 9 }}>
          <h3 style={{ margin: 0 }}>{t("playerPro.tab.wardrobe")}</h3>
          {social.wardrobe.items.length === 0 ? <EmptySocial message={t("playerPro.social.items.empty")} /> : social.wardrobe.items.map((item) => <ItemCard key={item.id} item={item} onToggle={toggleEquipment} toggleDisabled={Boolean(props.career.activeRound || props.career.activeChallengeGroupRound)} />)}
        </section>}

        {tab === "collection" && social && <section data-testid="player-pro-collection" style={{ display: "grid", gap: 9 }}>
          <h3 style={{ margin: 0 }}>{t("playerPro.tab.collection")}</h3>
          {social.collection.items.map((item) => <ItemCard key={item.id} item={item} />)}
          {social.collection.careerTrophies.map((trophy) => <article key={trophy.id} style={cardStyle}><strong>{trophy.name}</strong><small>{t("playerPro.social.collection.trophyMeta", { course: trophy.courseName, week: trophy.week })}</small></article>)}
          {social.collection.rewards.map((reward) => <article key={reward.id} style={cardStyle}><strong>{reward.name}</strong><small>{reward.kind} · {reward.status} · {reward.grantingPersonName}</small><small>{reward.remainingQuantity} · {formatCurrency(reward.remainingValue)}</small></article>)}
          {social.collection.items.length + social.collection.careerTrophies.length + social.collection.rewards.length === 0 && <EmptySocial message={t("retention.emptyHall")} />}
        </section>}

        {tab === "custody" && social && <section data-testid="player-pro-custody" style={{ display: "grid", gap: 9 }}>
          <h3 style={{ margin: 0 }}>{t("playerPro.tab.custody")}</h3>
          {social.custody.length === 0 ? <EmptySocial message={t("playerPro.social.noCustody")} /> : social.custody.map((entry) => <article key={entry.id} style={cardStyle}><strong>{entry.item.name} · {entry.status}</strong><div>{entry.rivalName} · {t("property.ledger.when", { week: entry.acquiredWeek, day: entry.acquiredDay + 1 })}</div>{entry.rematchChallengeId && <small>{t("challenge.rematchReady")}</small>}</article>)}
        </section>}

        {tab === "tournaments" && <PlayerTournamentEvents world={props.world} career={props.career} day={props.day} entryEvents={events}
          onEnter={(event) => { void props.onTournament(event).then((message) => setNotice(message ?? `✓ ${t("playerPro.play.resume")}`)); }} />}
      </div>
    </aside>
  );
}

function PlayerShotResult({ shot, nextLieYards }: { shot: PlayerShotTrace; nextLieYards: number | null }) {
  const { t, locale } = useI18n();
  const truth = projectCommittedShot(shot);
  const outcome = shot.sharedOutcome;
  const relief = outcome?.relief ?? shot.relief;
  const ruling = rulingLabel(outcome?.ruling ?? shot.ruling, t, shot);
  const contact = outcome?.collision?.kind !== "none" ? outcome?.collision : undefined;
  const postContact = outcome?.motion?.postCollisionPath;
  const impact = postContact?.[0];
  const ground = postContact?.at(-1);
  const droppedAtContact = impact && ground && impact.heightYards > ground.heightYards
    && impact.point.x === ground.point.x && impact.point.y === ground.point.y;
  const resolvedRelief = relief?.status === "resolved" ? t(`shotTruth.relief.${relief.type}`) : null;
  const reliefText = relief?.status === "unavailable" ? t("shotTruth.reliefUnavailable")
    : relief ? t(`shotTruth.relief.${relief.type}`) : t("playerPro.shot.legacyRelief");
  const nextLie = nextLieYards === null || relief?.status === "unavailable" ? null : {
    lie: lieLabel(truth.lieAfter, t), yards: nextLieYards,
  };
  const windCues = appliedWindCues(truth.appliedWind, locale);
  return <section data-testid="player-shot-ruling" data-shot-id={truth.id} aria-label={t("playerPro.shot.latestRuling")} style={{ display: "grid", gap: 3, marginTop: 10, padding: 9, borderRadius: 8, background: "#f5e5b8", border: "1px solid rgba(117,88,36,.35)", fontSize: 12 }}>
    <div role="status">
      <strong>{t("playerPro.shot.committedClub", { shot: truth.shotNumber, club: truth.club })}</strong>
      <div>{t("playerPro.shot.ruling", { ruling })}</div>
      {contact && <div>{t("playerPro.shot.collision", { collision: t("playerPro.shot.resultContact", {
        surface: contact.kind === "terrain" ? lieLabel(contact.terrain, t) : t(`playerPro.shot.obstacle.${contact.obstacleType}`),
        yards: Math.round(contact.distanceFromStartYards),
      }) })}</div>}
      {nextLie ? <div data-testid="player-shot-next-lie">{resolvedRelief
        ? t("playerPro.shot.reliefAndNextLie", { relief: resolvedRelief, ...nextLie })
        : t("playerPro.shot.nextLie", nextLie)}</div>
        : relief?.status === "unavailable" && <div>{reliefText}</div>}
    </div>
    <details>
      <summary>{t("playerPro.shot.resultDetails")}</summary>
      <div>{truth.club === "Putter"
        ? t("playerPro.shot.resultRoll", { roll: shot.rollYards.toFixed(1) })
        : t("playerPro.shot.resultTravel", { carry: shot.carryYards.toFixed(1), roll: shot.rollYards.toFixed(1) })}</div>
      {contact ? <>
        <div>{t("playerPro.shot.resultContactPoint", { point: pointLabel(contact.point) })}</div>
        {droppedAtContact && <div>{t("playerPro.shot.resultContactDrop")}</div>}
      </> : <div>{t("playerPro.shot.collision", {
        collision: outcome ? t("shotTruth.collision.none") : t("playerPro.shot.collision.unknown"),
      })}</div>}
      <div>{t("playerPro.shot.relief", { relief: reliefText })}</div>
      {resolvedRelief && truth.physicalRest && <div>{t("playerPro.shot.physicalRest", { position: pointLabel(truth.physicalRest) })}</div>}
      <div>{t("playerPro.shot.finalPosition", { position: pointLabel(truth.finalPosition) })}</div>
      {windCues.length > 0 && <div data-testid="player-shot-wind-result" style={{ display: "grid", gap: 2 }}>{windCues.map((cue) => <span key={cue}>{cue}</span>)}</div>}
      {shot.greenRollout && <div data-testid="player-shot-green-rollout-result">{t("playerPro.shot.greenRollout", { pace: shot.greenRollout.pace, speed: shot.greenRollout.evidence.realizedSpeedFeet.toFixed(1), roll: shot.greenRollout.rollYards.toFixed(1), break: shot.greenRollout.breakTiles.toFixed(2), lie: lieLabel(shot.greenRollout.lieAfter, t) })}</div>}
      {shot.greenPutting?.fallback && <div>{t("playerPro.shot.pickup")}</div>}
      {shot.greenPutting && <div data-testid="player-shot-auto-putt-result">{t("playerPro.shot.autoPuttingResult", { putts: shot.greenPutting.putts, distance: shot.greenPutting.leaveDistanceYards.toFixed(1), break: shot.greenPutting.breakTiles.toFixed(2), speed: shot.greenPutting.realizedSpeedFeet.toFixed(1) })}</div>}
    </details>
  </section>;
}

function PracticePairCard({ round, contacts }: { round: PlayerPlayableRound; contacts: number }) {
  const { t } = useI18n();
  const { opponent, practicePartner } = round;
  if (!opponent) return null;
  // Historical saves had no second ball. Retain their explicitly labelled projection.
  if (!practicePartner) return <strong>{t("practice.with", { name: opponent.name, strokes: opponent.projectedStrokes })}</strong>;
  const partner = partnerCard(practicePartner.shots);
  const player = partnerCard(round.shots);
  // Only completed traces are on the card. Count visible strikes in the shared
  // pending shot without disclosing its eventual penalties, result or winner.
  const partnerPlaying = practicePartner.status === "playing";
  const pickedUp = practicePartner.status === "picked_up";
  const compare = partner.holed && player.holed && round.phase !== "conceded";
  return <section data-testid="practice-pair" data-status={practicePartner.status} aria-live="polite"
    style={{ marginTop: 8, padding: "7px 9px", borderRadius: 7, background: "#fffdf4", display: "grid", gap: 3 }}>
    <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 5 }}>
      <strong>{t("practice.card", { name: t("practice.you"), score: player.total + (partnerPlaying ? 0 : contacts) })}</strong>
      <strong style={{ color: "#225778" }}>{t("practice.card", { name: opponent.name, score: pickedUp ? "—" : partner.total + (partnerPlaying ? contacts : 0) })}</strong>
    </div>
    {(compare || player.penalties > 0) && <small>{t("practice.detail", {
      name: t("practice.you"), lie: lieLabel(player.lie, t), putts: player.putts, penalties: player.penalties,
    })}</small>}
    <small style={{ color: "#225778" }}>{pickedUp ? t("practice.pickup")
      : t("practice.detail", { name: opponent.name, lie: lieLabel(partner.lie, t), putts: partner.putts, penalties: partner.penalties })}</small>
    {compare && <strong>{player.total === partner.total ? t("practice.tie")
      : player.total < partner.total ? t("practice.win") : t("practice.loss", { name: opponent.name })}</strong>}
  </section>;
}

export function PlayerShotHud(props: {
  career: PlayerProCareer;
  round: PlayerPlayableRound;
  aim: PlayerProPoint;
  onAim: (point: PlayerProPoint) => void;
  onCommit: (selection: PlayerShotSelection) => void;
  onAdvance: () => void;
  onAutoFinish: () => void;
  onConcede: () => void;
  onReturnToDesign: () => void;
  onSkipShot?: () => void;
  puttCloseUp?: boolean;
  onPuttCloseUpChange?: (enabled: boolean) => void;
  onPreview?: (preview: PlayerShotPreview) => void;
}) {
  const { t, locale } = useI18n();
  const isPractice = props.round.kind === "exhibition" && props.round.course.holes.length === 1;
  const readCaddie = useMemo(() => createCaddieGuidanceSelector(), []);
  const caddie = readCaddie(props.round, props.career.skills);
  const baseClubs = availablePlayerClubs(props.round.lie);
  const distanceProfile = plannerDistanceProfile(props.round.course);
  const clubs = distanceProfile ? projectPlannerClubCarries(distanceProfile, baseClubs) : baseClubs;
  const [manualClub, setClub] = useState(caddie.selection.club);
  const [manualPower, setPower] = useState(caddie.selection.power);
  const [manual, setManual] = useState(false);
  const [powerOpen, setPowerOpen] = useState(false);
  const moreShots = useRef<HTMLDetailsElement>(null);
  const [initialAim] = useState(props.aim);
  const [technique, setTechnique] = useState<PlayerShotTechnique>("normal");
  const [flightProfile, setFlightProfile] = useState<ShotFlightProfile>(() => flightProfileForTechnique(caddie.selection.technique, caddie.selection.flightProfile));
  const [flightNotice, setFlightNotice] = useState<string | null>(null);
  const newModel = usesClubShotModel(props.round.course.shotModel);
  const [styleChoice, setStyleChoice] = useState(() => ({ club: caddie.selection.club,
    style: caddie.selection.style ?? shotStyleForTechnique(dispersionClubIdForLabel(caddie.selection.club) ?? "pitching_wedge", caddie.selection.technique) }));
  const hole = props.round.course.holes[props.round.currentHoleIndex];
  const { aim, round, career: { skills } } = props;
  const onCaddieLine = aim.x === caddie.selection.aim.x && aim.y === caddie.selection.aim.y;
  const onOpeningLine = aim.x === initialAim.x && aim.y === initialAim.y;
  const suggestion = useMemo(() => newModel && !manual && !onOpeningLine && !onCaddieLine
    ? clubForLanding(round, skills, aim) : null, [newModel, manual, onOpeningLine, onCaddieLine, round, skills, aim]);
  const club = suggestion?.club ?? manualClub;
  const power = suggestion?.power ?? manualPower;
  const selectedClub = clubs.some((candidate) => candidate.name === club) ? club : clubs[0]?.name ?? "Pitching Wedge";
  const clubId = dispersionClubIdForLabel(selectedClub) ?? "pitching_wedge";
  const selectedStyle = !suggestion && styleChoice.club === selectedClub ? styleChoice.style : defaultShotStyle(clubId);
  const styleDefinition = SHOT_STYLES.find((candidate) => candidate.id === selectedStyle)!;
  const selectedTechnique = newModel ? styleDefinition.technique : technique;
  const requiredFlight = newModel ? styleDefinition.flightProfile : constrainedFlight(technique);
  const selectedFlight = requiredFlight ?? (suggestion ? "standard" : flightProfile);
  const selection: PlayerShotSelection = {
    club: selectedClub, aim: props.aim, power, technique: selectedTechnique, flightProfile: selectedFlight,
    ...(newModel ? { style: selectedStyle } : {}),
  };
  const preview = previewPlayableShot(props.round, props.career.skills, selection);
  const { onPreview } = props;
  const aiming = props.round.phase === "awaiting_shot";
  const centerline = aiming && newModel ? checkPlayerShotCenterline(props.round.course, preview) : null;
  const expectedFlight = aiming && newModel ? preview.expectedFlight : null;
  const expectedRoll = aiming && newModel ? estimatePlayerRoll(props.round, preview, centerline) : null;
  const expectedContactYards = centerline && centerline.collision.kind !== "none" ? centerline.collision.distanceFromStartYards : null;
  useEffect(() => { onPreview?.(withPlayerShotPath(preview, centerline, expectedRoll)); }, [preview, centerline, expectedRoll, onPreview]);
  const yardsPerTile = props.round.course.yardsPerTile;
  const aimDx = props.aim.x - props.round.ball.x;
  const aimDy = props.aim.y - props.round.ball.y;
  const aimLength = Math.hypot(aimDx, aimDy);
  const landingDx = (expectedFlight?.landing.x ?? props.round.ball.x) - props.round.ball.x;
  const landingDy = (expectedFlight?.landing.y ?? props.round.ball.y) - props.round.ball.y;
  const offProperty = expectedFlight && (expectedFlight.landing.x < 0 || expectedFlight.landing.y < 0
    || expectedFlight.landing.x >= props.round.course.width || expectedFlight.landing.y >= props.round.course.height);
  const expectedLie = lieLabel(offProperty ? "out_of_bounds" : preview.landingTerrain, t);
  const expectedLandingYards = Math.round(Math.hypot(landingDx, landingDy) * yardsPerTile);
  const landingOffsetYards = aimLength > 0 ? Math.round((aimDx * landingDy - aimDy * landingDx) / aimLength * yardsPerTile) : 0;
  const isPutter = clubId === "putter";
  const lieEffects = preview.shotEffects?.lieEffect;
  const sourceLieSpin = newModel && lieEffects ? lieSpinRetention(lieEffects.sourceLie, preview.shotEffects!.recoverySkill) : null;
  const carryLoss = lieEffects ? Math.round((1 - lieEffects.carryMultiplier) * 100) : 0;
  const restrictedClubs = newModel ? DISPERSION_CLUBS.filter((candidate) => !baseClubs.some((option) => option.name === candidate.label)) : [];
  const previewRouteEvidence = !newModel && preview.sharedOutcome ? clearanceLabel(preview.sharedOutcome.flight.clearance, t) : null;
  const techniques = playerTechniqueCatalog(props.career.skills);
  const styleOptions = SHOT_STYLES.map((style) => {
    const calculated = calculateShotStyleEffects({ clubId, lie: props.round.lie as ShotLie, style: style.id,
      power, recoverySkill: props.career.skills.recovery, shortGameSkill: props.career.skills.shortGame });
    const gate = techniques.find((candidate) => candidate.technique === style.technique);
    const [skill, value] = gate?.requirement?.split(":") ?? [];
    const reason = !calculated.ok ? t("playerPro.shot.style.incompatible", { club: selectedClub, lie: lieLabel(props.round.lie, t) })
      : gate?.requirement ? t("playerPro.technique.locked", { skill: t(labelKey(skill as PlayerProSkill)), value }) : null;
    return { ...style, reason };
  });
  const yards = Math.round(Math.hypot(hole.pin.x - props.round.ball.x, hole.pin.y - props.round.ball.y) * yardsPerTile);
  const latestShot = props.round.shots.at(-1);
  const pendingShot = props.round.pendingShot;
  const timeline = useMemo(() => pendingShot ? playerStrokeTimeline(pendingShot, props.round.course, props.round) : null,
    [pendingShot, props.round]);
  const progress = props.round.shotPresentation?.progress ?? 0;
  const pendingStroke = timeline?.strokes[timeline.indexAt(progress)]?.identity ?? pendingShot;
  const transition = timeline?.transitionAt(progress);
  const outcome = timeline?.outcomeAt(progress);
  const playbackMessage = outcome?.kind === "holed" ? "playerPro.shot.ruling.holed"
    : outcome?.kind === "near_miss" ? "playerPro.shot.nearMiss"
    : outcome?.kind === "approach" ? "playerPro.shot.onGreen"
    : outcome?.kind === "bunker" ? "playerPro.shot.inBunker"
    : outcome?.kind === "penalty_area" ? "playerPro.shot.inPenaltyArea"
    : outcome?.kind === "out_of_bounds" ? "playerPro.shot.beyondBoundary"
    : timeline?.fairwayAt(progress) ? "playerPro.shot.pairWalk"
    : transition ? (transition.phase === "walk" ? "playerPro.shot.walkToPutt" : "playerPro.shot.lineUpPutt")
    : pendingStroke?.club === "Putter" ? "playerPro.shot.putting" : "playerPro.shot.animation";
  const previewWindCues = appliedWindCues(newModel ? preview.expectedWind : preview.sharedOutcome?.appliedWind, locale);

  // Once the player adjusts a control, keep the chosen setup while re-aiming.
  const keepSetup = () => {
    setManual(true);
    if (!suggestion) return;
    setClub(selectedClub);
    setPower(power);
    setStyleChoice({ club: selectedClub, style: selectedStyle });
    setFlightProfile(selectedFlight);
  };

  const useCaddie = () => {
    setManual(false);
    setPowerOpen(false);
    if (moreShots.current) moreShots.current.open = false;
    const next = caddie.selection;
    setClub(next.club);
    setStyleChoice({ club: next.club, style: next.style ?? shotStyleForTechnique(dispersionClubIdForLabel(next.club) ?? "pitching_wedge", next.technique) });
    setPower(next.power);
    setTechnique(next.technique);
    setFlightProfile(flightProfileForTechnique(next.technique, next.flightProfile));
    setFlightNotice(null);
    props.onAim(next.aim);
  };

  const chooseTechnique = (next: PlayerShotTechnique) => {
    keepSetup();
    setTechnique(next);
    const forced = constrainedFlight(next);
    if (forced) {
      setFlightProfile(forced);
      setFlightNotice(t("playerPro.shot.flightLocked", { technique: t(techniqueKey(next)), flight: forced }));
    } else {
      setFlightNotice(null);
    }
  };

  const chooseFlight = (next: ShotFlightProfile) => {
    if (requiredFlight && next !== requiredFlight) {
      setFlightNotice(t("playerPro.shot.flightChoose", { technique: newModel ? t(styleKey(selectedStyle)) : t(techniqueKey(technique)), flight: requiredFlight, next }));
      return;
    }
    keepSetup();
    setFlightProfile(next);
    setFlightNotice(null);
  };

  const chooseClub = (next: string) => {
    keepSetup();
    setClub(next);
    if (newModel) {
      setStyleChoice({ club: next, style: defaultShotStyle(dispersionClubIdForLabel(next) ?? "pitching_wedge") });
      setFlightProfile("standard");
      setFlightNotice(null);
    }
  };
  const chooseStyle = (next: ShotStyleId) => {
    if (styleOptions.find((candidate) => candidate.id === next)?.reason) return;
    keepSetup();
    setStyleChoice({ club: selectedClub, style: next });
    const definition = SHOT_STYLES.find((candidate) => candidate.id === next)!;
    if (definition.flightProfile) setFlightProfile(definition.flightProfile);
    setFlightNotice(null);
  };

  const compact = aiming && newModel;
  const scorecard = <details style={{ marginTop: 10 }}><summary>{t("playerPro.scorecard")}</summary>{compact && <SnapshotScorecard round={props.round} />}<ol style={{ paddingLeft: 22 }}>{props.round.scorecard.map((row) => <li key={row.holeId}>{row.name}: {row.strokes}+{row.penalties} / {row.par}{row.complete ? " ✓" : ""}</li>)}</ol><strong>{t("playerPro.scorecard.total", { strokes: props.round.strokes, penalties: props.round.penalties })}</strong></details>;
  const obstructed = centerline && centerline.collision.kind !== "none";
  const closeUpControl = props.onPuttCloseUpChange && (aiming || props.round.phase === "flight") &&
    <label className="cc-putt-close-up" title={t("settings.puttCloseUpHint")}>
      <input type="checkbox" data-testid="putt-close-up" checked={!!props.puttCloseUp}
        onChange={(event) => props.onPuttCloseUpChange?.(event.currentTarget.checked)} />
      {t(props.round.practicePartner ? "playerPro.shot.pairCloseUp" : "settings.puttCloseUp")}
    </label>;
  const previousShot = latestShot && props.round.phase !== "flight" &&
    <PlayerShotResult shot={latestShot} nextLieYards={aiming && latestShot.holeId === hole.id ? yards : null} />;
  const showFlightStrip = props.round.phase === "flight" && (isPractice || Boolean(props.onSkipShot || (props.puttCloseUp && props.onPuttCloseUpChange)));
  const flightControls = (
        <fieldset className="cc-shot-loft" style={{ margin: 0, padding: 8, border: "1px solid rgba(73,55,23,.28)", borderRadius: 8 }}>
          <legend style={{ fontSize: 12, fontWeight: 800 }}>{t(newModel ? "playerPro.shot.loft" : "playerPro.shot.flight")}</legend>
          <div role="group" aria-label={t("playerPro.shot.flightProfile")} style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 5 }}>
            {FLIGHT_PROFILES.map((profile) => {
              const blocked = requiredFlight !== null && profile !== requiredFlight;
              return <button key={profile} type="button" data-testid={`player-shot-flight-${profile}`} aria-pressed={selectedFlight === profile} aria-disabled={newModel && blocked ? true : undefined} aria-describedby={blocked ? "player-shot-flight-constraint" : undefined} onClick={() => chooseFlight(profile)} style={{ padding: "6px 3px", borderRadius: 6, border: selectedFlight === profile ? "2px solid #426143" : "1px solid rgba(73,55,23,.28)", background: blocked ? "rgba(73,55,23,.08)" : selectedFlight === profile ? "#dcebd5" : "#fff9e7", opacity: blocked ? .64 : 1, textTransform: "capitalize" }}>
                {newModel && <svg viewBox="0 0 46 18" width="46" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <path d={profile === "high" ? "M2 15 Q20 -11 36 15" : profile === "low" ? "M2 15 Q14 6 25 15" : "M2 15 Q17 -2 31 15"} />
                  <path strokeDasharray="1 3" d={profile === "high" ? "M36 15h5" : profile === "low" ? "M25 15h17" : "M31 15h11"} />
                  <circle cx="43" cy="15" r="1.1" fill="currentColor" />
                </svg>}
                {newModel ? t(`playerPro.shot.loft.${profile}` as MessageKey) : profile}
              </button>;
            })}
          </div>
          <small id="player-shot-flight-constraint" hidden={newModel && !flightNotice} role="status" style={{ display: "block", marginTop: 5 }}>{flightNotice ?? (requiredFlight ? t("playerPro.shot.flightLocked", { technique: newModel ? t(styleKey(selectedStyle)) : t(techniqueKey(technique)), flight: requiredFlight }) : t("playerPro.shot.flightHint"))}</small>
        </fieldset>
  );
  return (
    <section role="region" aria-label={t("playerPro.shot.title")} data-testid="player-shot-hud" data-shot-aiming={aiming || undefined} data-quick-shot={compact || undefined} data-tooltip-skip={compact || undefined} data-practice-flight={showFlightStrip || undefined} style={{ position: "absolute", zIndex: 215, right: 14, bottom: 78, width: "min(370px,calc(100% - 28px))", maxHeight: "calc(100% - 150px)", overflow: "auto", border: "2px solid #755824", borderRadius: 13, background: "linear-gradient(150deg,#fff9e7,#e9cd8c)", color: "#302819", boxShadow: "0 16px 38px rgba(0,0,0,.4)", padding: 12, boxSizing: "border-box", overflowWrap: "anywhere" }}>
      {!showFlightStrip && <header style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <div>{!compact && <small>{t("playerPro.shot.title")}</small>}
          <h2 style={{ margin: 0, fontSize: 18 }} title={hole.name}>{compact
            ? t("playerPro.shot.quickHole", { hole: props.round.currentHoleIndex + 1, yards })
            : t("playerPro.shot.hole", { hole: props.round.currentHoleIndex + 1, count: props.round.course.holes.length, name: hole.name })}</h2>
          {!compact && <div>{t("playerPro.shot.lie", { lie: lieLabel(props.round.lie, t), yards })}</div>}
        </div>
        {compact ? <strong className="cc-quick-lie">{lieLabel(props.round.lie, t)}</strong>
          : <strong title={t("playerPro.shot.roundScore", { score: props.round.strokes + props.round.penalties })}>{props.round.strokes + props.round.penalties}</strong>}
      </header>}

      {compact && !manual && onOpeningLine && props.round.lie !== "green" && !latestShot &&
        <small data-testid="player-shot-aim-hint">{t("playerPro.shot.tapToAim")}</small>}
      {isPractice && props.round.opponent && <PracticePairCard round={props.round}
        contacts={showFlightStrip && timeline ? timeline.spans.filter(span => progress >= span.contact).length : 0} />}
      {!compact && <>{closeUpControl}{previousShot}</>}
      {aiming && <div className="cc-shot-form" style={{ display: "grid", gap: 8, marginTop: 10 }}>
        {newModel && lieEffects && sourceLieSpin !== null && (carryLoss > 0 || sourceLieSpin < 1) &&
          <small data-testid="player-shot-lie-effects" className="cc-shot-lie" data-penalized="true">
            {t("playerPro.shot.lieCarryLoss", { loss: carryLoss })} · {t("playerPro.shot.lieSpinRetained", { spin: Math.round(sourceLieSpin * 100) })}
          </small>}
        {newModel ? <>
          <IllustratedShotPicker options={styleOptions.map(option => ({ id: option.id, reason: option.reason,
            label: t(styleKey(option.id)), hint: t(`playerPro.shot.style.${option.id}Hint` as MessageKey) }))}
            club={clubId} selected={selectedStyle} label={t("playerPro.shot.style.label")}
            moreLabel={t("playerPro.shot.moreShots")} selectedLabel={t(`playerPro.shot.style.${selectedStyle}Hint` as MessageKey)}
            onSelect={chooseStyle} moreRef={moreShots}>
            {flightControls}
          </IllustratedShotPicker>
          <div className="cc-shot-setup">
            <label className="cc-shot-club-label">
              <select data-testid="player-shot-club" aria-label={t("playerPro.shot.club")} aria-describedby={restrictedClubs.length > 0 ? "player-shot-club-restrictions" : undefined}
                value={selectedClub} onChange={(event) => chooseClub(event.target.value)}>
                {clubs.map(candidate => <option key={candidate.name} value={candidate.name}>{t("playerPro.shot.clubOption", { club: candidate.name, yards: Math.round(candidate.carryYards) })}</option>)}
              </select>
            </label>
            <button type="button" className="cc-shot-power-toggle" data-testid="player-shot-power-toggle"
              aria-label={t(manual ? "playerPro.shot.manualPower" : "playerPro.shot.autoPower", { power: Math.round(power * 100) })}
              aria-expanded={powerOpen} aria-controls="player-shot-manual-power" onClick={() => setPowerOpen(!powerOpen)}>
              <span>{t("playerPro.shot.power", { power: Math.round(power * 100) })}</span><span aria-hidden="true">{powerOpen ? "⌃" : "⌄"}</span>
            </button>
          </div>
          {powerOpen && <label id="player-shot-manual-power" className="cc-shot-power"><span>{t("playerPro.shot.power", { power: Math.round(power * 100) })}</span><input data-testid="player-shot-power" type="range" min={25} max={115} value={Math.round(power * 100)} onChange={(event) => { keepSetup(); setPower(Number(event.target.value) / 100); }} style={{ width: "100%" }} /></label>}
        </> : <>
          <div className="cc-shot-choices">
            <label>{t("playerPro.shot.club")}<select data-testid="player-shot-club" value={selectedClub} onChange={(event) => chooseClub(event.target.value)}>{clubs.map(candidate => <option key={candidate.name} value={candidate.name}>{t("playerPro.shot.clubOption", { club: candidate.name, yards: Math.round(candidate.carryYards) })}</option>)}</select></label>
            <label>{t("playerPro.shot.technique")}<select value={technique} onChange={(event) => chooseTechnique(event.target.value as PlayerShotTechnique)}>{techniques.map(item => <option key={item.technique} value={item.technique} disabled={!item.unlocked}>{t(techniqueKey(item.technique))}{item.requirement ? ` · ${item.requirement}` : ""}</option>)}</select></label>
          </div>
          {flightControls}
          <label className="cc-shot-power"><span>{t("playerPro.shot.power", { power: Math.round(power * 100) })}</span><input data-testid="player-shot-power" type="range" min={25} max={115} value={Math.round(power * 100)} onChange={(event) => { keepSetup(); setPower(Number(event.target.value) / 100); }} style={{ width: "100%" }} /></label>
        </>}
        {obstructed && <strong role="status" className="cc-shot-warning">{centerlineLabel(centerline, yardsPerTile, t)}</strong>}
        {newModel && !obstructed && preview.available && ["water", "wetland", "out_of_play"].includes(preview.landingTerrain) &&
          <strong role="status" className="cc-shot-warning">{t("playerPro.shot.expectedLanding", { lie: expectedLie, yards: expectedLandingYards })}</strong>}
          {preview.blocker && <div role="alert">{t("playerPro.shot.blocked", { reason: newModel ? styleOptions.find((style) => style.id === selectedStyle)?.reason ?? preview.blocker : preview.blocker })}</div>}
        <div className="cc-shot-actions" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}><button onClick={useCaddie}>{t("playerPro.shot.caddie")}</button><button data-testid="commit-player-shot" disabled={!preview.available} onClick={() => props.onCommit(selection)} style={{ flex: 1, background: "#426143", color: "white", fontWeight: 900 }}>{t("playerPro.shot.confirm")}</button></div>
        <div className="cc-shot-disclosures">
        <details data-testid="player-shot-details" className="cc-shot-details" open={!compact || undefined}>
          <summary>{t("playerPro.shot.more")}</summary>
          <small>{t("playerPro.round.editLocked")}</small>
          {compact && <>{closeUpControl}{previousShot}</>}
          {newModel && <>
            <small id="player-shot-style-hint" role="status" style={{ display: "block", marginTop: 5 }}>{t(`playerPro.shot.style.${selectedStyle}Hint` as MessageKey)}</small>
            <details className="cc-shot-availability"><summary>{t("playerPro.shot.style.availability")}</summary>{styleOptions.filter((style) => style.reason).map((style) => <div key={style.id}>{t(styleKey(style.id))}: {style.reason}</div>)}</details>
            {restrictedClubs.length > 0 && <small id="player-shot-club-restrictions">{t("playerPro.shot.clubsRestricted", {
              lie: lieLabel(props.round.lie, t), clubs: new Intl.ListFormat(locale === "pseudo" ? "en" : locale).format(restrictedClubs.map((candidate) => candidate.label)),
            })}</small>}
            {lieEffects && carryLoss === 0 && sourceLieSpin === 1 && <small data-testid="player-shot-lie-effects">
              {t("playerPro.shot.lieCarryFull")} · {t("playerPro.shot.lieSpinRetained", { spin: 100 })}
            </small>}
            {lieEffects && lieEffects.dispersionMultiplier > 1 && <small>{t("playerPro.shot.lieSpread", { spread: Math.round((lieEffects.dispersionMultiplier - 1) * 100) })}</small>}
          </>}
          <div data-testid="player-shot-preview" style={{ padding: 8, borderRadius: 8, background: preview.risk === "high" ? "#f4d5c8" : preview.risk === "medium" ? "#f4e4b8" : "#dcebd5" }}>
            {newModel && <strong data-testid="player-shot-selected">{t("playerPro.shot.selected", { club: selectedClub, style: t(styleKey(selectedStyle)), power: Math.round(power * 100) })}</strong>}
            {!newModel && <strong>{t("playerPro.shot.aim", { x: Math.round(props.aim.x), y: Math.round(props.aim.y) })}</strong>}
            {newModel && preview.available && !isPutter && preview.impact && <dl className="cc-shot-metrics" data-testid="player-shot-metrics">
              <div><dt>{t(expectedContactYards !== null ? "playerPro.shot.metric.contact" : "playerPro.shot.metric.carry")}</dt><dd data-testid="player-shot-carry">{t("playerPro.shot.metric.yards", { yards: Math.round(expectedContactYards ?? (expectedFlight ? expectedLandingYards : preview.carryYards)) })}</dd></div>
              <div><dt>{t("playerPro.shot.metric.launch")}</dt><dd data-testid="player-shot-launch">{t("playerPro.shot.metric.degrees", { degrees: preview.impact.launchAngleDegrees.toFixed(0) })}</dd></div>
              <div><dt>{t("playerPro.shot.metric.spin")}</dt><dd data-testid="player-shot-spin-control">{t("playerPro.shot.metric.percent", { percent: Math.round(preview.impact.spinControl * 100) })}</dd></div>
              <div><dt>{t(expectedRoll ? "playerPro.shot.metric.groundRoll" : "playerPro.shot.metric.roll")}</dt><dd data-testid={expectedRoll ? "player-shot-ground-roll" : "player-shot-roll-potential"}>{t("playerPro.shot.metric.yards", { yards: (expectedRoll?.rollYards ?? preview.impact.forwardRollPotentialYards).toFixed(1) })}</dd></div>
            </dl>}
            {newModel && preview.available && !isPutter && preview.impact && <small className="cc-shot-metric-hint">{t(expectedRoll ? "playerPro.shot.metric.groundHint" : "playerPro.shot.metric.hint")}</small>}
            {preview.available && (newModel ? <div>{isPutter
              ? t("playerPro.shot.expectedPutt", { yards: expectedLandingYards, lie: expectedLie, risk: riskLabel(preview.risk, t) })
              : t("playerPro.shot.expectedCarry", { club: selectedClub, carry: Math.round(preview.carryYards), risk: riskLabel(preview.risk, t) })}</div>
              : <div>{t("playerPro.shot.preview", { carry: Math.round(preview.carryYards), dispersion: preview.dispersionTiles.toFixed(1), risk: riskLabel(preview.risk, t) })}</div>)}
            {props.round.course.weather && <div data-testid="player-shot-weather">{t("season.shot.weather", {
              kind: props.round.course.weather.kind.replaceAll("_", " "),
              wind: props.round.course.weather.windMph,
              carry: Math.round((props.round.course.weather.carryMultiplier - 1) * 100),
              dispersion: Math.round((props.round.course.weather.dispersionMultiplier - 1) * 100),
            })}</div>}
            {preview.available && <small>{newModel
              ? t("playerPro.shot.expectedTarget", { yards: Math.round(preview.targetYards), dispersion: preview.dispersionTiles.toFixed(1) })
              : t("playerPro.shot.target", { yards: Math.round(preview.targetYards), penalty: preview.expectedPenalty.toFixed(2) })}</small>}
            {!newModel && preview.available && preview.shotEffects && <div data-testid="player-shot-lie-effects" style={{ marginTop: 6, fontSize: 12 }}>{t("playerPro.shot.effectiveLie", { source: lieLabel(preview.shotEffects.lieEffect.sourceLie, t), effective: lieLabel(preview.shotEffects.lieEffect.effectiveLie, t), carry: preview.shotEffects.lieEffect.carryMultiplier.toFixed(2), dispersion: preview.shotEffects.lieEffect.dispersionMultiplier.toFixed(2) })}</div>}
            {newModel && preview.available && !isPutter && preview.shotEffects && <div data-testid="player-shot-expected-style" style={{ display: "grid", gap: 4, marginTop: 6, fontSize: 12 }}>
              <div>{t("playerPro.shot.style.expected")}</div>
              {expectedFlight && centerline?.collision.kind === "none" && <>
                <div>{t("playerPro.shot.expectedLanding", { lie: expectedLie, yards: expectedLandingYards })}</div>
                <div>{landingOffsetYards ? t("playerPro.shot.expectedOffset", {
                  yards: Math.abs(landingOffsetYards), direction: curveDirection(landingOffsetYards, t),
                }) : t("playerPro.shot.expectedOnLine")}</div>
              </>}
              {centerline && <strong data-testid="player-shot-centerline">{centerlineLabel(centerline, yardsPerTile, t)}</strong>}
              <details><summary>{t("playerPro.shot.flightDetails")}</summary>
              <div>{t("playerPro.shot.flightEvidence", { profile: selectedFlight, launch: preview.shotEffects.flight.launchAngleDegrees.toFixed(0), apex: preview.shotEffects.flight.apexHeightYards.toFixed(1) })}</div>
              {preview.impact && <div>{t("playerPro.shot.style.stopping", { potential: t(preview.impact.stoppingPotential >= .6 ? "playerPro.shot.style.stop.high" : preview.impact.stoppingPotential >= .3 ? "playerPro.shot.style.stop.moderate" : "playerPro.shot.style.stop.low"), roll: preview.impact.forwardRollPotentialYards.toFixed(1) })}</div>}
              </details>
            </div>}
            {newModel && expectedFlight && (!isPutter || expectedRoll || expectedContactYards !== null) && <small data-testid="player-shot-path-key" className="cc-shot-path-key">
              {!isPutter && <span>{t("playerPro.shot.path.flight")}</span>}
              {expectedRoll && <span>{t("playerPro.shot.path.roll")}</span>}
              {centerline && centerline.collision.kind !== "none" && <span>{t("playerPro.shot.path.blocked")}</span>}
            </small>}
            {newModel && previewWindCues.length > 0 && <div data-testid="player-shot-wind-preview" style={{ display: "grid", gap: 2 }}>{previewWindCues.map((cue) => <span key={cue}>{cue}</span>)}</div>}
            {!newModel && preview.automaticPuttingEstimate && <div data-testid="player-shot-auto-putt-preview" style={{ marginTop: 6, fontSize: 12 }}>{t("playerPro.shot.autoPuttingPreview", { expected: preview.automaticPuttingEstimate.expectedPutts.toFixed(1), distance: preview.automaticPuttingEstimate.leaveDistanceYards.toFixed(1), break: preview.automaticPuttingEstimate.breakTiles.toFixed(2), speed: preview.automaticPuttingEstimate.realizedSpeedFeet.toFixed(1) })}</div>}
            {!newModel && preview.sharedOutcome && <div data-testid="player-shot-rules-preview" style={{ display: "grid", gap: 3, marginTop: 7, paddingTop: 7, borderTop: "1px solid rgba(73,55,23,.2)", fontSize: 12 }}>
              <div>{t("playerPro.shot.flightEvidence", { profile: preview.sharedOutcome.flight.profile, launch: preview.sharedOutcome.flight.launchAngleDegrees.toFixed(0), apex: preview.sharedOutcome.flight.apexHeightYards.toFixed(1) })}</div>
              <div>{t("playerPro.shot.route", { route: collisionLabel(preview.sharedOutcome.collision, t) })}</div>
              {previewRouteEvidence && <div>{t("playerPro.shot.routeEvidence", { evidence: previewRouteEvidence })}</div>}
              <div>{t("playerPro.shot.penaltyRisk", { ruling: rulingLabel(preview.sharedOutcome.ruling, t) })}</div>
              <div>{t("playerPro.shot.reliefPreview", { type: preview.sharedOutcome.relief.type.replaceAll("_", " "), position: pointLabel(preview.sharedOutcome.finalPosition) })}</div>
              {previewWindCues.length > 0 && <div data-testid="player-shot-wind-preview" style={{ display: "grid", gap: 2 }}>{previewWindCues.map((cue) => <span key={cue}>{cue}</span>)}</div>}
              {preview.greenRollout && <div data-testid="player-shot-green-rollout-preview">{t("playerPro.shot.greenRollout", { pace: preview.greenRollout.pace, speed: preview.greenRollout.evidence.realizedSpeedFeet.toFixed(1), roll: preview.greenRollout.rollYards.toFixed(1), break: preview.greenRollout.breakTiles.toFixed(2), lie: preview.greenRollout.lieAfter.replaceAll("_", " ") })}</div>}
            </div>}
          </div>
          <section data-testid="player-shot-caddie-guidance" role="status" aria-live="polite" aria-label={t("playerPro.shot.caddieGuidance.title")} style={{ display: "grid", gap: 3, padding: 8, borderRadius: 8, border: "1px solid rgba(66,97,67,.35)", background: "#e4efdb", fontSize: 12 }}>
            <strong>{t("playerPro.shot.caddieGuidance.title")}</strong>
            <div>{t("playerPro.shot.caddieGuidance.line", { club: caddie.selection.club, power: Math.round(caddie.selection.power * 100), risk: riskLabel(caddie.preview.risk, t) })}</div>
            {caddie.shotSlope && <>
              <div>{t("playerPro.shot.caddieGuidance.distance", { playsLike: Math.round(caddie.shotSlope.playsLikeDistanceYards), adjustment: Math.abs(Math.round(caddie.shotSlope.playsLikeDistanceYards - caddie.shotSlope.flatDistanceYards)), direction: slopeDirection(caddie.shotSlope.playsLikeDistanceYards - caddie.shotSlope.flatDistanceYards, t) })}</div>
              <div>{t("playerPro.shot.caddieGuidance.sidehill", { sidehill: sidehillLabel(caddie.shotSlope.sidehill, t), curve: Math.abs(caddie.shotSlope.naturalCurveBiasTiles).toFixed(1), direction: curveDirection(caddie.shotSlope.naturalCurveBiasTiles, t) })}</div>
            </>}
            <small>{t("playerPro.shot.caddieGuidance.risk", { penalty: caddie.preview.expectedPenalty.toFixed(2) })}</small>
          </section>
        </details>
        {compact && scorecard}
        </div>
      </div>}
      {props.round.phase === "flight" && <div role="status" data-testid="player-shot-playback" data-shot-id={pendingStroke && "shotId" in pendingStroke ? pendingStroke.shotId : pendingShot?.id} style={{ marginTop: 10, padding: 12, borderRadius: 8, background: "#dcebd5" }}>
        {props.round.practicePartner?.status === "playing" && props.round.opponent &&
          <div data-testid="practice-partner-turn" style={{ color: "#225778", fontWeight: 800 }}>{t("practice.turn", { name: props.round.opponent.name })}</div>}
        {pendingStroke && <strong>{t("playerPro.shot.committedClub", { shot: pendingStroke.shotNumber, club: pendingStroke.club })}</strong>}
        <div data-testid="player-shot-action">{t(playbackMessage)}</div>
        {props.onSkipShot && <button type="button" data-testid="skip-player-shot" onClick={props.onSkipShot} style={{ display: "block", marginTop: 8 }}>{t("playerPro.shot.skipAnimation")}</button>}
      </div>}
      {props.round.phase === "hole_complete" && <button data-testid="next-player-hole" onClick={props.onAdvance} style={{ width: "100%", marginTop: 10 }}>{t(isPractice ? "practice.finish" : "playerPro.shot.next")}</button>}
      {(props.round.phase === "round_complete" || props.round.phase === "conceded") && <div style={{ marginTop: 10, display: "grid", gap: 7 }}><strong>{t("playerPro.round.complete")}</strong><small>{t(isPractice ? "practice.done" : "playerPro.round.settled")}</small><button data-testid="return-to-design" onClick={props.onReturnToDesign}>{t("playerPro.shot.returnDesign")}</button></div>}
      {!showFlightStrip && <>{!compact && <SnapshotScorecard round={props.round} />}
      {!compact && scorecard}
      {props.round.phase !== "round_complete" && props.round.phase !== "conceded" && <div className="cc-round-actions" style={{ display: "flex", gap: 6, marginTop: 10 }}><button onClick={props.onAutoFinish}>{t("playerPro.shot.auto")}</button><button onClick={props.onConcede}>{t("playerPro.shot.concede")}</button></div>}</>}
    </section>
  );
}

export function ChallengeScrambleChoiceHud(props: { round: ChallengeGroupRound; onChoose: (playerId: string) => void }) {
  const { t } = useI18n();
  const player = props.round.golfers.find((golfer) => golfer.id === props.round.playerGolferId);
  const ball = props.round.teamAuthority?.balls.find((candidate) => candidate.teamId === player?.teamId);
  return <section role="dialog" aria-label={t("challenge.scramble")} data-testid="challenge-scramble-choice" style={{ position: "absolute", zIndex: 215, right: 14, bottom: 78, width: "min(370px,calc(100% - 28px))", border: "2px solid #755824", borderRadius: 13, background: "linear-gradient(150deg,#fff9e7,#e9cd8c)", color: "#302819", boxShadow: "0 16px 38px rgba(0,0,0,.4)", padding: 12 }}>
    <strong>{t("challenge.scramble")}</strong>
    <div style={{ display: "grid", gap: 6 }}>{ball?.candidates.map((candidate) => {
      const golfer = props.round.golfers.find((entry) => entry.id === candidate.playerId);
      return <button key={candidate.shotId} type="button" onClick={() => props.onChoose(candidate.playerId)}>{golfer?.name ?? candidate.playerId} · {candidate.distanceToPin.toFixed(1)}</button>;
    })}</div>
  </section>;
}

export function ChallengeGroupHud(props: {
  career: PlayerProCareer;
  world: World;
  day: number;
  aim: PlayerProPoint;
  onAim: (point: PlayerProPoint) => void;
  onWorld: (source: World, next: World) => void;
}) {
  const group = props.career.activeChallengeGroupRound;
  if (!group) return null;
  const act = (action: ChallengeGroupAction) => props.onWorld(props.world, applyGroupAction(props.world, props.day, action));
  if (group.phase === "awaiting_ball_choice") return <ChallengeScrambleChoiceHud round={group} onChoose={(playerId) => act({ kind: "choose", playerId })} />;
  const view = groupView(props.career);
  if (!view) return null;
  return <PlayerShotHud
    career={{ ...props.career, skills: view.skills }}
    round={view.round}
    aim={props.aim}
    onAim={props.onAim}
    onCommit={(selection) => act({ kind: "shot", selection })}
    onAdvance={() => undefined}
    onAutoFinish={() => act({ kind: "auto" })}
    onConcede={() => act({ kind: "concede" })}
    onReturnToDesign={() => undefined}
  />;
}
