import { fromUrl } from "geotiff";
import proj4Module from "proj4";

/**
 * British National Grid, exactly. The usual seven-parameter formula is off by up to a few metres, more or less in one
 * direction over a whole town: 1.8 m in London, 1.7 in Leeds and Manchester, enough to read the street beside a wall. The
 * Ordnance Survey defines the grid through OSTN15, a table of shifts from GPS coordinates about every kilometre. The PROJ
 * project serves it as a tiled file: the few nodes around a box are read without downloading the rest.
 */
const proj4 = proj4Module as (from: string, to: string) => { forward: (point: [number, number]) => [number, number] };

const URL = "https://cdn.proj.org/uk_os_OSTN15_NTv2_OSGBtoETRS.tif";
/** Read by blocks: asked value by value, one node costs dozens of requests. */
const BLOCKS = { blockSize: 65536, cacheSize: 32 } as object;
const AIRY = "+proj=longlat +ellps=airy +no_defs";
const GRID = "+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +units=m +no_defs";

type Box = { s: number; w: number; n: number; e: number };
/** Shifts from the British datum to GPS coordinates, arc seconds, on nodes from the north-west corner. */
export type Shifts = { lon0: number; lat0: number; dLon: number; dLat: number; cols: number; rows: number; lat: ArrayLike<number>; lon: ArrayLike<number> };

/** Longitude and latitude to easting and northing through a table of shifts. */
export function britishGrid(t: Shifts) {
  const plane = proj4(AIRY, GRID);
  const at = (values: ArrayLike<number>, lon: number, lat: number) => {
    const fx = Math.max(0, Math.min(t.cols - 1.000001, (lon - t.lon0) / t.dLon));
    const fy = Math.max(0, Math.min(t.rows - 1.000001, (t.lat0 - lat) / t.dLat));
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const [u, v] = [fx - i, fy - j];
    const k = j * t.cols + i;
    return (values[k]! * (1 - u) * (1 - v) + values[k + 1]! * u * (1 - v) + values[k + t.cols]! * (1 - u) * v + values[k + t.cols + 1]! * u * v) / 3600;
  };
  return ([lon, lat]: [number, number]): [number, number] => {
    // The table is laid on the British datum: the point there is found by going round twice more than needed.
    let [a, b] = [lon, lat];
    for (let pass = 0; pass < 4; pass++) [a, b] = [lon - at(t.lon, a, b), lat - at(t.lat, a, b)];
    return plane.forward([a, b]);
  };
}

/** The table's nodes around a box, two beyond its edges. */
export async function shiftsAround(box: Box): Promise<Shifts> {
  const image = await (await fromUrl(URL, BLOCKS, AbortSignal.timeout(30_000))).getImage();
  // Values sit on the nodes, the first at the origin itself.
  const [lon0, lat0] = image.getOrigin() as [number, number];
  const [dLon, down] = image.getResolution() as [number, number];
  const dLat = -down;
  const i0 = Math.max(0, Math.floor((box.w - lon0) / dLon) - 2);
  const i1 = Math.min(image.getWidth(), Math.ceil((box.e - lon0) / dLon) + 3);
  const j0 = Math.max(0, Math.floor((lat0 - box.n) / dLat) - 2);
  const j1 = Math.min(image.getHeight(), Math.ceil((lat0 - box.s) / dLat) + 3);
  if (i1 - i0 < 2 || j1 - j0 < 2) throw new Error("fuori dalla griglia britannica");
  const [lat, lon] = (await image.readRasters({ window: [i0, j0, i1, j1], samples: [0, 1], interleave: false, signal: AbortSignal.timeout(30_000) })) as unknown as [ArrayLike<number>, ArrayLike<number>];
  return { lon0: lon0 + i0 * dLon, lat0: lat0 - j0 * dLat, dLon, dLat, cols: i1 - i0, rows: j1 - j0, lat, lon };
}
