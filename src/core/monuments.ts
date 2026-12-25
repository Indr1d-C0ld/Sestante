/**
 * Churches, towers and castles: what the map says of them, and the little that can be presumed. Pure code.
 *
 * The laser says how far a presumption may go. Of 114 places of worship in 37 European centres half have a tower or a
 * spire, from 1.6 to 3 times as tall as the body, at the west end in two cases out of three: nothing here adds one that
 * neither the map nor a survey shows.
 */
import { insideRings } from "./roofs.ts";

export type Monument = "culto" | "torre" | "fortezza";
type Tags = Record<string, string>;

const WORSHIP = new Set(["church", "cathedral", "basilica", "chapel", "monastery", "abbey", "convent", "mosque", "synagogue", "temple", "religious", "shrine"]);
const TOWERS = new Set(["tower", "bell_tower", "campanile", "minaret"]);
const FORTS = new Set(["castle", "fort", "city_gate", "gatehouse"]);
/** Buildings of which the map says no more than that they stand. */
const plain = (kind: string) => kind === "" || kind === "yes";
/** Masts, chimneys and lookouts are towers to the map and nothing like a belfry. */
const MODERN = /communication|observation|cooling|lighting|radar|power|monitoring|siren|hose|diving|climbing/;
/** Castles to the map, houses with windows to whoever walks past: French town mansions above all. */
const LIVED_IN = /manor|stately|palace|residence|hotel/;

export function monumentOf(tags: Tags): Monument | null {
  const kind = tags.building ?? "";
  const part = tags["building:part"] ?? "";
  const tower = tags["tower:type"] ?? "";
  const historic = tags.historic ?? "";
  if (MODERN.test(tower)) return null;
  if (TOWERS.has(kind) || TOWERS.has(part) || ["tower", "campanile"].includes(tags.man_made ?? "") || tower) return "torre";
  if (WORSHIP.has(kind)) return "culto";
  if (FORTS.has(kind)) return "fortezza";
  if (!plain(kind)) return null;
  if (historic === "tower") return "torre";
  if (tags.amenity === "place_of_worship" || ["church", "chapel", "monastery"].includes(historic)) return "culto";
  if (["fort", "city_gate"].includes(historic) || (historic === "castle" && !LIVED_IN.test(tags.castle_type ?? ""))) return "fortezza";
  return null;
}

/** A tower that carries bells, as against one built to be defended: tall openings, not blank walls. */
export const belfry = (tags: Tags) => /bell|church|campanile|minaret/.test(`${tags["tower:type"] ?? ""} ${tags.building ?? ""} ${tags["building:part"] ?? ""} ${tags.man_made ?? ""}`) || WORSHIP.has(tags.building ?? "");

const WALLS: Record<string, number> = {
  brick: 0x9c5b45, bricks: 0x9c5b45, stone: 0xc2b59a, limestone: 0xcfc3a6, marble: 0xd9d4c8, sandstone: 0xb99a74, portland_stone: 0xd2cdbd, masonry: 0xb8ab92,
  granite: 0x9b9891, glass: 0x9fb2b8, mirror: 0x9fb2b8, concrete: 0xa9a59b, metal: 0x98a0a4, wood: 0x8e6c4a, timber_framing: 0xd8ccb2, plaster: 0xd8c9a7,
};
const ROOFS: Record<string, number> = {
  slate: 0x4a4e55, lead: 0x7c8085, zinc: 0x8b9196, metal: 0x7f868a, copper: 0x6f9c86, gold: 0xc79a3a, tile: 0x9a5a42, tiles: 0x9a5a42, roof_tiles: 0x9a5a42,
  stone: 0xa89d87, concrete: 0x9a978f, wood: 0x6f5840, tar_paper: 0x4b4a48,
};
/** The first of the materials a tag lists. */
const first = (value: string | undefined) => (value ?? "").split(";")[0]!.trim().toLowerCase();

export const wallMaterial = (tags: Tags) => first(tags["building:material"] ?? tags["building:facade:material"]);
export const materialColour = (tags: Tags): number | null => WALLS[wallMaterial(tags)] ?? null;
export const roofMaterialColour = (tags: Tags): number | null => ROOFS[first(tags["roof:material"])] ?? null;

/**
 * The body of a place of worship from its plan: 18.5 m on 1,000 m2, rising with the area to the power 0.3. Fitted on the
 * laser over 114 of them, leaving out the city being judged; nine out of ten stand between 0.57 and 1.45 times this. As a
 * surface with a pitched roof it is 4.3 m from the laser, where what was drawn before was 5.7 m from it.
 */
export const worshipBody = (area: number) => 18.5 * (Math.max(20, area) / 1000) ** 0.3;
/** The ridge stands a little above the level most of the roof has. */
export const WORSHIP_RIDGE = 1.1;
/** Rise of its roof for a metre inwards from the eave. */
export const WORSHIP_SLOPE = 0.8;

/**
 * Whether a shadow can be the body's. A nave is not four metres tall: that shadow was a buttress's, or fell on the
 * cloister's roof. And one far longer than the plan warrants is the tower's.
 */
export const worshipShadow = (height: number, area: number) => height >= worshipBody(area) * 0.5 && height <= worshipBody(area) * 1.6;

/**
 * Which body of a church the one height its map gives belongs to, when the laser sees a nave and a tower: the nearer in
 * proportion, within a quarter. Neither, and one of the two has changed or is wrong: nothing is told apart.
 */
export function heightBelongsTo(mapped: number, nave: number, tower: number): "navata" | "torre" | null {
  const off = (seen: number) => Math.abs(Math.log(mapped / seen));
  const [near, far] = [off(nave), off(tower)];
  if (Math.min(near, far) > Math.log(1.25)) return null;
  return near <= far ? "navata" : "torre";
}

type Body = { rings: number[][]; area: number; tagHeight: number | null; minHeight: number };

const middle = (ring: number[]) => {
  let x = 0;
  let z = 0;
  for (let i = 0; i < ring.length; i += 2) {
    x += ring[i]!;
    z += ring[i + 1]!;
  }
  return [x / (ring.length / 2), z / (ring.length / 2)] as const;
};
const within = (part: Body, whole: Body) => insideRings(...middle(part.rings[0]!), whole.rings) || insideRings(...middle(part.rings[0]!), [whole.rings[0]!]);

/** Share of the whole's plan that the bodies stacked on it must cover, for it to end where they begin. */
const STACKED = 0.2;

/**
 * Where a part ends when the map gives it the height of everything standing on it: the Dom tower of Utrecht is mapped
 * 112 m tall, and inside it are an octagon from 38.6 m to 68, a spire to 107 and a cross to 112. Drawn whole, the first
 * is a block that hides the others. Null when nothing is stacked on it.
 */
export function stackedAt(whole: Body, others: Body[]): number | null {
  if (whole.tagHeight == null) return null;
  const on = others.filter((part) => part !== whole && part.tagHeight != null && part.area < whole.area * 0.98 && part.minHeight > whole.minHeight + 2 && part.minHeight < whole.tagHeight! - 0.5 && within(part, whole));
  if (!on.length || Math.max(...on.map((part) => part.tagHeight!)) < whole.tagHeight - 1) return null;
  const start = Math.min(...on.map((part) => part.minHeight));
  const covered = on.filter((part) => part.minHeight <= start + 1).reduce((sum, part) => sum + part.area, 0);
  return covered >= whole.area * STACKED ? start : null;
}

/**
 * Share of an outline's plan under parts that reach the ground. Where they cover most of it the outline gives way to them;
 * a church of which only the tower is drawn as a part has to keep its nave.
 */
export function partsCover(whole: Body, parts: Body[]) {
  const ring = whole.rings[0]!;
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < ring.length; i += 2) {
    x0 = Math.min(x0, ring[i]!);
    x1 = Math.max(x1, ring[i]!);
    z0 = Math.min(z0, ring[i + 1]!);
    z1 = Math.max(z1, ring[i + 1]!);
  }
  const step = Math.max(0.5, Math.sqrt(((x1 - x0) * (z1 - z0)) / 900));
  const low = parts.filter((part) => part.minHeight < 3);
  let all = 0;
  let hit = 0;
  for (let z = z0 + step / 2; z < z1; z += step) {
    for (let x = x0 + step / 2; x < x1; x += step) {
      if (!insideRings(x, z, whole.rings)) continue;
      all++;
      if (low.some((part) => insideRings(x, z, part.rings))) hit++;
    }
  }
  return all ? hit / all : 1;
}
/** An outline less covered than this stays, with its parts standing in it. */
export const COVERED = 0.6;
