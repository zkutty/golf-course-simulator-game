import { useMemo } from "react";
import type { Course, Estate } from "../game/models/types";
import { decodeParcelMap } from "../game/estate/estate";
import { courseForLayout } from "../game/models/courseLayouts";
import { scoreCourseHoles } from "../game/sim/holes";
import { useI18n } from "../i18n/useI18n";

/** Use the surveyed row runs, including irregular edges, rather than parcel bounding boxes. */
function surveyPaths(estate: Estate, width: number, height: number, parcelId: string) {
  const map = decodeParcelMap(estate, width * height);
  if (!map) return null;
  const selected = estate.parcels.findIndex((parcel) => parcel.id === parcelId);
  const owned = new Set(estate.parcels.flatMap((parcel, index) => estate.ownedParcelIds.includes(parcel.id) ? [index] : []));
  const fills = estate.parcels.map(() => "");
  let boundary = "";
  for (let y = 0; y < height; y++) {
    let start = 0;
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      const id = map[index];
      if (x === width - 1 || map[index + 1] !== id) {
        fills[id] += `M${start} ${y}H${x + 1}v1H${start}Z`;
        start = x + 1;
      }
      if (id !== selected || owned.has(id)) continue;
      if (x > 0 && owned.has(map[index - 1])) boundary += `M${x} ${y}v1`;
      if (x + 1 < width && owned.has(map[index + 1])) boundary += `M${x + 1} ${y}v1`;
      if (y > 0 && owned.has(map[index - width])) boundary += `M${x} ${y}h1`;
      if (y + 1 < height && owned.has(map[index + width])) boundary += `M${x} ${y + 1}h1`;
    }
  }
  return { fills, boundary, owned, selected };
}

export function ParcelSurvey({ course, parcelId, name }: { course: Course; parcelId: string; name: string }) {
  const { t } = useI18n();
  const { estate, width, height } = course;
  const paths = useMemo(() => estate && surveyPaths(estate, width, height, parcelId), [estate, width, height, parcelId]);
  const holes = useMemo(() => {
    const route = courseForLayout(course);
    return scoreCourseHoles(route, "overview").holes.flatMap((score, index) => {
      const hole = route.holes[index];
      return score.isValid && score.isComplete && hole.tee && hole.green
        ? [{ id: hole.id, number: index + 1, tee: hole.tee, green: hole.green, turns: hole.waypoints ?? [] }]
        : [];
    });
  }, [course]);
  if (!paths) return null;
  const last = holes[holes.length - 1];
  const label = last ? t("land.surveyLast", { hole: last.number }) : t("land.surveyEmpty");
  return <figure className="cc-land-office__survey">
    <svg role="img" aria-label={t("land.surveyAria", { name, detail: label })} viewBox={`0 0 ${width} ${height}`}>
      {paths.fills.map((d, i) => <path key={i} d={d} shapeRendering="crispEdges"
        fill={paths.selected === i ? "#ebbc5c" : paths.owned.has(i) ? "#87b985" : "#dbd5bd"} />)}
      <path d={paths.boundary} stroke="#6d450e" strokeWidth="2.4" strokeLinecap="square"/>
      {holes.map(({ id, tee, green, turns }) => <g key={id}>
        <polyline points={[tee, ...turns, green].map(({ x, y }) => `${x + .5},${y + .5}`).join(" ")}
          stroke="#153d2d" strokeWidth="1.8" fill="none" />
        <circle cx={green.x + .5} cy={green.y + .5} r="2.5" fill="#fffce5" stroke="#153d2d"/>
      </g>)}
      {last && <g transform={`translate(${last.green.x + .5},${last.green.y + .5})`}>
        <path d="M0 0V-15" stroke="#20251e" strokeWidth="2"/>
        <path d="M0 -16L12 -12L0 -8Z" fill="#ad3721" stroke="#fff" strokeWidth="1"/>
      </g>}
    </svg>
    <figcaption>{t("land.surveyKey")} {label}</figcaption>
  </figure>;
}
