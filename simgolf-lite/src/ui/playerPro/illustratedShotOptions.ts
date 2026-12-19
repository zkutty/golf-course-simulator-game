import type { ShotStyleId } from "../../game/rules/shotStyles";
import type { ShotClubId } from "../../game/rules/dispersionRegistry";

export interface IllustratedShotOption {
  id: ShotStyleId;
  label: string;
  hint: string;
  reason: string | null;
}

/** Keep the current shot visible; offer useful alternatives for this club. */
export function primaryShotOptions(options: readonly IllustratedShotOption[], club: ShotClubId, selected: ShotStyleId): IllustratedShotOption[] {
  const preferred: ShotStyleId[] = club === "putter" ? ["putt"] : club === "chip" ? ["chip", "straight_run", "punch"]
    : club === "pitching_wedge" || club === "sand_wedge" ? ["straight_run", "pitch", "flop", "high_spin", "punch"]
    : club === "driver" ? ["straight_run", "draw", "fade", "high_spin", "punch"]
    : ["straight_run", "punch", "high_spin", "draw", "fade"];
  const primary = preferred.flatMap(id => {
    const option = options.find(candidate => candidate.id === id);
    return option && !option.reason ? [option] : [];
  }).slice(0, 3);
  const current = options.find(option => option.id === selected);
  if (current && !primary.some(option => option.id === selected)) {
    if (primary.length === 3) primary[2] = current;
    else primary.push(current);
  }
  return primary;
}
