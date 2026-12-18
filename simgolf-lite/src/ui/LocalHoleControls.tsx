import { translateCurrent as t } from "../i18n/core";
import "./LocalHoleControls.css";

export interface LocalStatus {
  holeIndex: number;
  open: boolean;
  playing: boolean;
  playingNames?: readonly string[];
  visits: number;
  lastScores: readonly { name: string; strokes: number }[];
  reason?: string;
}

export function LocalHoleControls({ session, index, admission, onOpen, onClose, onBuild }: {
  index: number;
  session: LocalStatus | null;
  admission: { canOpen: boolean; blockers: string[]; advice: string[] };
  onOpen: () => void;
  onClose: () => void;
  onBuild?: () => void;
}) {
  const here = session?.holeIndex === index;
  const busy = !!session?.playing && !here;
  const open = here && session.open;
  return <div className="cc-local-hole" data-testid="local-hole">
    <div role="status">
      {busy ? t("localHole.busy", { hole: session.holeIndex + 1 }) :
        !admission.canOpen ? admission.blockers[0] :
        open ? t("localHole.finish") :
        admission.advice.length ? t("localHole.mow") : t("localHole.fees")}
    </div>
    <div>
      {open ? <button onClick={onClose}>{t("localHole.close")}</button>
        : <button disabled={busy || !admission.canOpen} onClick={onOpen}>{t("localHole.open")}</button>}
      {onBuild && <button onClick={onBuild}>{t("localHole.build")}</button>}
    </div>
  </div>;
}

export function LocalScore({ session, onClose, onReview, onInvite, publicProgress, onNext }: {
  publicProgress?: string; onNext?: () => void;
  session: LocalStatus; onClose: () => void; onReview: () => void; onInvite?: () => void;
}) {
  const label = session.playingNames?.join(" · ") || session.lastScores.map(s => `${s.name} ${s.strokes}`).join(" · ");
  return <aside className="cc-practice" aria-label={t("localHole.practice")}>
    <button onClick={onReview}>{t("localHole.number", { hole: session.holeIndex + 1, status: t(session.open ? "localHole.free" : session.playing ? "localHole.finishing" : "localHole.closed") })}</button>
    {session.reason || label ? <small>{session.reason || label}</small> : null}
    {session.open && <button onClick={onClose}>{t("localHole.close")}</button>}
    {publicProgress && <div className="cc-practice-progress" data-testid="practice-progress">
      <span>{publicProgress}</span>
      {onNext && <button type="button" onClick={onNext}>{t("flag.next")}</button>}
    </div>}
    {onInvite && !session.playing && !session.open && <button onClick={onInvite}>{t("tutorial.preview.invite.action")}</button>}
  </aside>;
}
