import type { ReactNode, Ref } from "react";
import type { ShotStyleId } from "../../game/rules/shotStyles";
import type { ShotClubId } from "../../game/rules/dispersionRegistry";

import { primaryShotOptions, type IllustratedShotOption } from "./illustratedShotOptions";

// Side-on flight and rollout, with a plan-view curve for draw/fade.
const SHOT_PATHS: Record<ShotStyleId, { flight: string; roll: string; end: [number, number] }> = {
  straight_run: { flight: "M5 30 Q28 -6 55 30", roll: "M55 30h23", end: [78, 30] },
  high_spin: { flight: "M5 30 Q37 -20 68 30", roll: "M68 30h4", end: [72, 30] },
  pitch: { flight: "M5 30 Q25 0 45 30", roll: "M45 30h13", end: [58, 30] },
  draw: { flight: "M43 30 C43 18 68 15 60 6", roll: "M60 6l-4 -3", end: [56, 3] },
  fade: { flight: "M43 30 C43 18 18 15 26 6", roll: "M26 6l4 -3", end: [30, 3] },
  chip: { flight: "M5 30 Q17 16 29 30", roll: "M29 30h49", end: [78, 30] },
  punch: { flight: "M5 30 Q29 13 53 30", roll: "M53 30h25", end: [78, 30] },
  stinger: { flight: "M5 30 Q36 19 67 30", roll: "M67 30h13", end: [80, 30] },
  flop: { flight: "M5 30 C14 -8 35 -8 41 30", roll: "M41 30h5", end: [46, 30] },
  putt: { flight: "", roll: "M5 30h73", end: [78, 30] },
};

export function ShotPathIllustration({ style }: { style: ShotStyleId }) {
  const path = SHOT_PATHS[style];
  return <svg viewBox="0 0 86 36" width="86" height="36" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M4 33h78" strokeWidth="1" opacity=".18" />
    <path d={path.flight} />
    <path d={path.roll} strokeDasharray="2 3" />
    <circle cx={path.end[0]} cy={path.end[1]} r="2.5" fill="currentColor" stroke="none" />
    <circle cx={style === "draw" || style === "fade" ? 43 : 5} cy="30" r="2" fill="currentColor" stroke="none" />
  </svg>;
}

export function IllustratedShotPicker({ moreRef, ...props }: {
  options: readonly IllustratedShotOption[];
  club: ShotClubId;
  selected: ShotStyleId;
  label: string;
  moreLabel: string;
  selectedLabel: string;
  onSelect: (id: ShotStyleId) => void;
  children: ReactNode;
  moreRef?: Ref<HTMLDetailsElement>;
}) {
  const primary = primaryShotOptions(props.options, props.club, props.selected);
  const alternatives = props.options.filter(option => !option.reason && !primary.some(candidate => candidate.id === option.id));
  const renderOption = (option: IllustratedShotOption) => <button type="button" key={option.id}
    data-testid={`player-shot-style-${option.id}`} data-shot-style={option.id}
    aria-pressed={props.selected === option.id} aria-disabled={option.reason ? true : undefined}
    aria-describedby={option.reason ? `shot-unavailable-${option.id}` : undefined}
    title={option.reason ?? option.hint}
    onClick={event => {
      if (option.reason) return;
      const more = event.currentTarget.closest("details");
      if (more) {
        more.open = false;
        more.querySelector("summary")?.focus({ preventScroll: true });
      }
      props.onSelect(option.id);
    }}>
    <ShotPathIllustration style={option.id} />
    <span>{option.label}</span>
    {option.reason && <small id={`shot-unavailable-${option.id}`}>{option.reason}</small>}
  </button>;
  return <fieldset className="cc-illustrated-picker" data-testid="player-shot-style-controls" aria-label={props.label}>
    <div className="cc-shot-illustrations" style={{ gridTemplateColumns: `repeat(${primary.length}, minmax(0, 1fr))` }} role="group" data-testid="player-shot-style" aria-label={props.label} aria-describedby="player-shot-style-hint">{primary.map(renderOption)}</div>
    {props.club !== "putter" && <details ref={moreRef} className="cc-shot-alternatives" data-testid="player-shot-more-shots">
      <summary>{props.moreLabel}<span aria-hidden="true">⌄</span></summary>
      <div className="cc-shot-illustrations cc-shot-extra-options" role="group" aria-label={props.moreLabel}>{alternatives.map(renderOption)}</div>
      {props.children}
      <small className="cc-shot-current-hint" role="status">{props.selectedLabel}</small>
    </details>}
  </fieldset>;
}
