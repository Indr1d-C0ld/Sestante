import type { Bbox } from "./geo.ts";
import type { TreeModel } from "../vision/laser.ts";

import type { Candidate } from "../vision/anomalies.ts";
import type { RouteMode } from "./routes.ts";
export type Capture = {
  date: string | null;
  sensor: string | null;
  provider: string | null;
  product: string | null;
  resolution: number | null;
  accuracy: number | null;
  block: string | null;
};

export type PlateVersion = { release: number; published: string; oldest: string; count: number; capture: Capture | null };

export type PlateRef =
  | { kind: "wayback"; release: number; published: string; capture: Capture | null }
  | { kind: "tiles"; source: string; label: string; attribution: string; date?: string }
  | { kind: "upload"; url: string; label: string; capture: Capture | null; manualSun: { azimuth: number; altitude: number } | null };

/** The exact point the user asked for: the centre of the box when it was set, a landmark after any crop. */
export type FocusPoint = { lat: number; lon: number; format: string; precision: number | null };

export type FieldSpec = { id: string; name: string; bbox: Bbox; zoom: number; plate: PlateRef; focus?: FocusPoint };

export type NoteKind = "manuale" | "foto" | "misura" | "strumento" | "confronto" | "tappa" | "sistema";

export type Note = {
  id: string;
  created: string;
  simTime: string;
  kind: NoteKind;
  instrument?: string;
  title: string;
  text: string;
  values?: Record<string, string>;
  lat: number;
  lon: number;
  elev: number;
  heading: number;
  plate: string;
  weather?: string;
  photo?: string;
  attachments?: string[];
  tags?: string[];
};

/** A volume someone proposes: a tower that fell, a wall under a field. Ring in local metres, x east, z south. */
export type EvidenceStance = "a favore" | "contro" | "neutra";
export type Evidence = { id: string; stance: EvidenceStance; source: string; text: string; created: string; auto: boolean; photo?: string; noteId?: string };
export type Hypothesis = { id: string; name: string; ring: number[]; height: number; color: string; note: string; created: string; verdict?: string; evidence?: Evidence[]; skipped?: string[]; conclusion?: string };

export type SourceUse = { name: string; state: "usata" | "saltata"; detail: string };
export type Investigation = { at: string; plate: string; candidates: Candidate[]; sources: SourceUse[] };

/** An old map or drawing pinned to the plate by control points: a·u + b·v + c, d·u + e·v + f. */
export type MapOverlay = { id: string; name: string; url: string; points: { u: number; v: number; x: number; z: number }[]; transform: [number, number, number, number, number, number]; rms: number };

export type PhotoPlacement = { photoId: string; title: string; url: string; x: number; y: number; z: number; azimuth: number; fov: number; pano: boolean; mix: number; range: number };

export type StrataSummary = {
  at: string;
  shots: { date: string; sensor: string | null; resolution: number | null; sunAzimuth: number; altitude: number; confidence: number; method: string; instant: string | null }[];
  heights: Record<string, { h: number; low: number; high: number; n: number; samples: { date: string; h: number; c: number }[] }>;
  presence: Record<string, { firstSeen: string | null; lastAbsent: string | null; confidence: number; absent: string[]; checked: number }>;
};

/** Heights read by comparing several plates, with the common factor taken from their shadows (vision/stereo.ts). */
export type StereoSummary = {
  at: string;
  /** Whether the world is using them. */
  applied: boolean;
  /** Metres to the middle of the roof, and half the band that holds four buildings out of five. */
  heights: Record<string, number[]>;
  /** Roofs tried, clear or not. */
  roofs: number;
  plates: {
    key: string;
    date: string | null;
    sensor: string | null;
    leanX: number;
    leanZ: number;
    /** Metres the plate is off the map at ground level. */
    shift: number;
    ratio: number | null;
    state: "usata" | "senza bordo" | "lunga" | "discorde" | "data" | "senza data";
    /** Date under which the same photograph was published again. */
    twin: string | null;
    altitude: number | null;
  }[];
  scale: number | null;
  shadowScale: number | null;
  floorScale: number | null;
  floorCount: number;
  clear: number;
  sound: boolean;
  agree: number;
  scatter: number;
  reason: string | null;
  window: { x: number; z: number; width: number; depth: number };
};

/** A mass measured on the surface models: what the register and the Laboratory keep of it. */
export type MassReport = {
  id: string;
  name: string;
  ring: number[];
  area: number;
  nativeCells: number;
  fill: { value: number; low: number; high: number };
  cut: { value: number; low: number; high: number };
  peak: number;
  pit: number;
  rimRoughness: number;
  sources: string;
  warning: string;
  /** Fill read on each surface model, to show when they disagree. */
  models: { name: string; fill: number; peak: number }[];
  /** What the map's own solids inside the outline add up to, for comparison. */
  mapVolume: number;
  change: { net: number; low: number; high: number; significant: boolean; noise: number } | null;
  created: string;
};

/** A view to come back to: where, looking where, when, under what sky, with which plate and layer. */
export type SavedStudy = {
  id: string;
  name: string;
  created: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  drone: boolean;
  simTime: number;
  weather: { mode: string; target: Record<string, unknown> };
  release: unknown;
  plateLabel: string;
  drape?: { url: string; label: string; source: string };
  photo?: string;
};

export type SavedRoute = {
  id: string;
  name: string;
  created: string;
  mode: RouteMode;
  water: string;
  points: { x: number; z: number }[];
  seconds: number;
  length: number;
  ascent: number;
  descent: number;
  straight: number;
  straightSeconds: number | null;
  corridorShare: number;
  color: string;
};

export type PhotoFindRow = {
  id: string;
  title: string;
  url: string;
  at: string;
  verdict: string;
  relief: number;
  region: number;
  uniqueness: number;
  best: { lat: number; lon: number; azimuth: number; hfov: number; rmse: number } | null;
  exifLat: number | null;
  exifLon: number | null;
};

export type SavedVideo = { id: string; name: string; url: string; poster: string; created: string; seconds: number };

export type LidarReport = {
  provider: string;
  name: string;
  at: string;
  seen: number;
  changed: number;
  bySource: { label: string; n: number; bias: number; typical: number; within3: number }[];
  tallest: { name: string; measured: number; mapped: number; source: string }[];
  /** Trees: heights taken from the survey, and trees read from the plate where the survey sees nothing above 3 m. */
  trees?: { measured: number; removed: number };
  /** Outlines split into the parts the survey sees at different heights, and how many parts they gave. */
  parts?: { outlines: number; parts: number };
};

type MaskScoreRow = { cells: number; found: number; expected: number; precision: number; recall: number; iou: number };

/** The reconstruction of one box scored against an airborne laser survey. */
export type BenchReport = {
  provider: string;
  name: string;
  at: string;
  cell: number;
  plateDate: string | null;
  heights: { label: string; n: number; bias: number; typical: number; within3: number }[];
  /** Heights read from shadows alone, whatever source the building ended up with. */
  shadowHeights: { label: string; n: number; bias: number; typical: number; within3: number } | null;
  /** The same readings against the roof's middle level: a shadow is cast by the eaves, and the survey's top is the ridge. */
  shadowRoof?: { label: string; n: number; bias: number; typical: number; within3: number } | null;
  /** How many floors left by stopped shadows stay under the surveyed top. */
  shadowFloors?: { n: number; held: number } | null;
  /** Median, over buildings, of the mean distance between the model's roof surface and the survey's; and a flat top's. */
  /** Trees read from the plate, and the share that stands on something the survey sees taller than 3 m. */
  trees?: { n: number; onTall: number } | null;
  roofSurface?: { n: number; model: number; flat: number; byFrom?: Record<string, { n: number; model: number; flat: number }> } | null;
  shadow: MaskScoreRow;
  canopy: MaskScoreRow;
  /** The same, only four metres or more from any mapped building, where what stands tall is mostly trees. */
  canopyClear?: MaskScoreRow;
  /** `reliable` is false when the plate's shadows cannot say which sun fits them: weak shadows, or a fit at the end of the search. */
  sun: { used: number; method: string; best: number; iouUsed: number; iouBest: number; reliable?: boolean };
};

/** A copy of the explorer left standing somewhere, as a scale bar in the world. */
export type PosedFigure = { id: string; x: number; z: number; yaw: number };

export type Pin = { id: string; x: number; z: number; y: number; label: string; color: string; created: string };

export type SheetStroke = { color: string; width: number; pts: number[]; route?: string };
export type SheetLabel = { x: number; z: number; text: string; color: string };
export type Sheet = { strokes: SheetStroke[]; labels: SheetLabel[] };

/** Shift of the plate per metre of height, east (x) and south (z), measured on a survey, found by comparing plates, or set by hand. */
export type PlateLean = { x: number; z: number; source: "LiDAR" | "a mano" | "parallasse"; detail: string; plate: string; at: string };

/** One plate, named so that a lean set on it is not applied to another. */
export const plateKey = (ref: PlateRef) =>
  ref.kind === "wayback" ? `wayback:${ref.release}` : ref.kind === "tiles" ? `tiles:${ref.source}:${ref.date ?? ""}` : `upload:${ref.url}`;

/** `source` is the laser whose ground set it; older saves without it came from GEDI. */
export type TerrainShift = { metres: number; shots: number; at: string; source?: "GEDI" | "ICESat-2" };

export type Expedition = {
  spec: FieldSpec;
  notes: Note[];
  pins: Pin[];
  sheet: Sheet;
  track: number[];
  counters: { steps: number; distance: number };
  hypotheses?: Hypothesis[];
  overlays?: MapOverlay[];
  placement?: PhotoPlacement | null;
  strata?: StrataSummary | null;
  stereo?: StereoSummary | null;
  laserApplied?: boolean;
  /** Metres taken off the terrain model at load, measured on GEDI's ground against the geoid. Not with a laser survey's terrain. */
  terrainShift?: TerrainShift | null;
  treeModel?: TreeModel | null;
  masses?: MassReport[];
  studies?: SavedStudy[];
  figures?: PosedFigure[];
  investigation?: Investigation;
  routes?: SavedRoute[];
  photoFinds?: PhotoFindRow[];
  videos?: SavedVideo[];
  lidarReport?: LidarReport | null;
  benchReport?: BenchReport | null;
  /** The satellite's lean for the plate named by `plate`: where it came from, and how well it lines up. */
  lean?: PlateLean | null;
  thumb?: string;
  status?: "aperta" | "conclusa";
  /** Observations made in the Studio before anyone went down to the field. */
  studioFindings?: { title: string; text: string }[];
};

export const newExpedition = (spec: FieldSpec): Expedition => ({
  spec,
  notes: [],
  pins: [],
  sheet: { strokes: [], labels: [] },
  track: [],
  counters: { steps: 0, distance: 0 },
});

export function plateLabel(ref: PlateRef) {
  if (ref.kind === "wayback") return ref.capture?.date ? `scatto ${ref.capture.date}` : `archivio ${ref.published}`;
  return ref.label;
}

export type TileSourceInfo = {
  id: string;
  label: string;
  group: "ripresa" | "carta" | "storico" | "quota" | "tuo";
  template: string;
  maxZoom: number;
  ext: string;
  attribution: string;
  note?: string;
  bulkLimit?: number;
};

export type DownloadJob = {
  id: string;
  name: string;
  source: string;
  format: "directory" | "mbtiles" | "stitched";
  state: "running" | "done" | "failed" | "cancelled";
  total: number;
  done: number;
  failed: number;
  fromCache: number;
  output: string;
  message: string;
};
