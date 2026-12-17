import { useEffect, useMemo, useState } from "react";
import type { Course } from "../game/models/types";
import { publicShotStatus, type PublicShot } from "../game/retention/publicShot";
import { sampleRetainedShotMotion, type RetainedShotMotionV1 } from "../game/rules/shotMotion";
import { useI18n } from "../i18n/useI18n";
import { formatNumber } from "../i18n/format";

// Side elevation along the recorded start-to-rest axis. Each frame samples
// the original clock, including contact and roll, with no terrain or solver.
function profile(motion: RetainedShotMotionV1) {
  const start = motion.from.point, end = motion.physicalRest.point;
  const dx = end.x - start.x, dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  const poses = Array.from({ length: 121 }, (_, i) => sampleRetainedShotMotion(motion, i / 120)!);
  const yards = poses.map(({ point }) => ((point.x - start.x) * dx + (point.y - start.y) * dy) / length * motion.units.yardsPerTile);
  const heights = poses.map(p => p.heightYards);
  const left = Math.min(...yards), bottom = Math.min(...heights);
  const scale = Math.min(364 / (Math.max(...yards) - left), 92 / Math.max(1, Math.max(...heights) - bottom));
  return poses.map((_, i) => ({ x: 18 + (yards[i] - left) * scale, y: 110 - (heights[i] - bottom) * scale }));
}

function Replay({ motion, reduced }: { motion: RetainedShotMotionV1; reduced: boolean }) {
  const { t } = useI18n();
  const frames = useMemo(() => profile(motion), [motion]);
  const [running, setRunning] = useState(!reduced);
  const [index, setIndex] = useState(reduced ? 120 : 0);
  useEffect(() => {
    if (!running || reduced) return;
    let frame = 0;
    const start = performance.now();
    const advance = (now: number) => {
      const tick = Math.min(120, Math.max(0, Math.floor((now - start) / 30)));
      setIndex(tick);
      if (tick < 120) frame = requestAnimationFrame(advance);
      else setRunning(false);
    };
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [running, reduced]);
  const ball = frames[index];
  return <section data-testid="public-shot-profile">
    <svg viewBox="0 0 400 130" role="img" aria-label={t("publicShot.profile")}
      style={{ display: "block", width: "100%", maxWidth: 540, borderRadius: 10, background: "#1c423a" }}>
      <polyline points={frames.slice(0, index + 1).map(p => p.x + "," + p.y).join(" ")} fill="none" stroke="#ffd883" strokeWidth="2"/>
      <circle cx={frames[0].x} cy={frames[0].y} r="3" fill="#fff1c4" />
      <circle cx={ball.x} cy={ball.y} r="5" fill="#fff" stroke="#172b25" strokeWidth="1.5" />
    </svg>
    <input aria-label={t("publicShot.scrub")} type="range" min="0" max="120" value={index}
      style={{ width: "100%", maxWidth: 540 }} onChange={e => { setRunning(false); setIndex(e.currentTarget.valueAsNumber); }} />
    {!reduced && !running && <button type="button" onClick={() => { setIndex(0); setRunning(true); }}>{t("publicShot.play")}</button>}
  </section>;
}

export function PublicShotKeepsake({ course, shot, reduced }: { course: Course; shot: PublicShot; reduced: boolean }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const status = useMemo(() => publicShotStatus(course, shot), [course, shot]);
  return <article className="cc-living-club__visit" data-testid="public-shot-keepsake">
    <small>{t("livingClub.weekDay", { week: shot.week, day: shot.day + 1 })} · {shot.courseName}</small>
    <h3>{t("publicShot.title", { golfer: shot.golfer, score: formatNumber(shot.scoreToPar, locale, { signDisplay: "exceptZero" }) })}</h3>
    <p>{t("publicShot.detail", { hole: shot.hole, shot: shot.shot, club: shot.club, lie: t(`opening.lie.${shot.lie}`),
      yards: formatNumber(shot.yards, locale), result: t(`opening.lie.${shot.finish}`) })}</p>
    {shot.witness && <small>{t("publicShot.witness", { name: shot.witness })}</small>}
    {status === "ready" && shot.motion ? <>
      <div><button type="button" data-testid="public-shot-replay" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t(open ? "publicShot.hide" : reduced ? "publicShot.profile" : "publicShot.play")}
      </button></div>
      {open && <Replay motion={shot.motion} reduced={reduced} />}
    </> : <small>{t(status === "changed" ? "publicShot.changed" : "publicShot.expired")}</small>}
  </article>;
}
