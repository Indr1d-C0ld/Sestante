import { useEffect, useRef } from "react";
import type { Engine, Snapshot } from "../world/engine.ts";
import { PAVING_SOURCES, pavingName } from "../world/paving.ts";
import { PROVENANCE_LEGEND } from "../world/shading.ts";
import { compassName } from "../core/geo.ts";

const [MAPPED, READ, PRESUMED] = PROVENANCE_LEGEND.map((row) => row.color) as [string, string, string];

/** The colour of a height's origin, the one the provenance view gives the whole building. */
const originColor = (source: string) => (/^(OSM|laser|LiDAR)/.test(source) ? MAPPED : /^ombr|ripresa/.test(source) ? READ : PRESUMED);

/** What stands under the crosshair: name, distance, height, and above all where that height comes from. */
export function TargetCard({ snap }: { snap: Snapshot }) {
  const look = snap.look;
  if (!look || look.kind === "cielo" || look.dist > 300) return null;
  const { building, tree } = look;
  const name = building?.tags?.name ?? tree?.species ?? look.prop?.feature.tags.name ?? (snap.paving ? (snap.paving.tags.name ?? snap.paving.part) : look.kind);
  const rows: [string, string, string?][] = [];
  if (building) {
    const spread = building.range ? ` (${building.range[0].toFixed(0)}–${building.range[1].toFixed(0)})` : "";
    rows.push(["altezza", `${building.height.toFixed(1)} m${spread}${building.carries ? `, ${building.carries.toFixed(1)} con ciò che regge` : ""}`]);
    rows.push(["fonte", building.source, originColor(building.source)]);
    if (building.levels > 0) rows.push(["piani", `${building.levels}${building.tags["building:levels"] ? "" : " presunti"}`]);
  } else if (tree) {
    rows.push(["altezza", `${tree.h.toFixed(1)} m`]);
    rows.push(["fonte", tree.origin ?? (tree.source === "osm" ? "OSM" : "ripresa"), tree.origin === "tipica" ? PRESUMED : tree.origin === "mappa" || tree.origin === "laser" ? MAPPED : READ]);
  } else if (snap.paving) {
    rows.push(["fondo", pavingName(snap.paving.kind)]);
    rows.push(["fonte", PAVING_SOURCES[snap.paving.from], snap.paving.from === "mappa" ? MAPPED : PRESUMED]);
  }
  return (
    <div className="target" aria-hidden>
      <b>{name}</b>
      <span className="target-dist">{look.dist.toFixed(look.dist < 20 ? 1 : 0)} m</span>
      {rows.map(([label, value, color]) => (
        <span key={label} className="target-row">
          <em>{label}</em>
          {color && <i style={{ background: color }} />}
          {value}
        </span>
      ))}
    </div>
  );
}

const RADIUS_M = 110;

/** The plate from above, turned with the gaze: where one is, what the eye takes in, and where north is. */
export function Minimap({ engine, snap }: { engine: Engine; snap: Snapshot }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const size = Math.round(canvas.clientWidth * ratio);
    // In a small window the style sheet hides it, and it has no size to draw in.
    if (size < 16) return;
    if (canvas.width !== size) canvas.width = canvas.height = size;
    const g = canvas.getContext("2d")!;
    const r = size / 2;
    const k = (r - 2 * ratio) / RADIUS_M;
    const plate = engine.plate.canvas;
    const { halfX, halfZ } = engine.data.projection;
    const turn = (-snap.heading * Math.PI) / 180;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, size, size);
    g.save();
    g.beginPath();
    g.arc(r, r, r - 2 * ratio, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = "#10140f";
    g.fillRect(0, 0, size, size);
    g.translate(r, r);
    g.rotate(turn);
    // Only the part of the plate that can show is read: plates reach thousands of pixels a side.
    const reach = RADIUS_M * 1.02;
    const mx = plate.width / (2 * halfX);
    const mz = plate.height / (2 * halfZ);
    const x0 = Math.max(-halfX, snap.x - reach);
    const z0 = Math.max(-halfZ, snap.z - reach);
    const x1 = Math.min(halfX, snap.x + reach);
    const z1 = Math.min(halfZ, snap.z + reach);
    if (x1 > x0 && z1 > z0) g.drawImage(plate, (x0 + halfX) * mx, (z0 + halfZ) * mz, (x1 - x0) * mx, (z1 - z0) * mz, (x0 - snap.x) * k, (z0 - snap.z) * k, (x1 - x0) * k, (z1 - z0) * k);
    g.lineWidth = ratio * 0.8;
    g.strokeStyle = "rgba(234,226,207,.55)";
    for (const b of engine.data.buildings) {
      const ring = b.rings[0];
      if (b.hidden || !ring || Math.abs(ring[0]! - snap.x) > reach * 1.4 || Math.abs(ring[1]! - snap.z) > reach * 1.4) continue;
      g.beginPath();
      for (let i = 0; i < ring.length; i += 2) g.lineTo((ring[i]! - snap.x) * k, (ring[i + 1]! - snap.z) * k);
      g.closePath();
      g.stroke();
    }
    g.rotate(-turn);
    // What the lens takes in, and the fifty-metre ring.
    const half = (Math.atan(Math.tan((engine.camera.fov * Math.PI) / 360) * engine.camera.aspect) * 0.999) as number;
    const cone = g.createRadialGradient(0, 0, 0, 0, 0, r);
    cone.addColorStop(0, "rgba(207,124,63,.5)");
    cone.addColorStop(1, "rgba(207,124,63,.04)");
    g.fillStyle = cone;
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, r, -Math.PI / 2 - half, -Math.PI / 2 + half);
    g.fill();
    g.strokeStyle = "rgba(234,226,207,.28)";
    g.setLineDash([3 * ratio, 4 * ratio]);
    g.beginPath();
    g.arc(0, 0, 50 * k, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    if (snap.look && snap.look.kind !== "cielo" && snap.look.dist < RADIUS_M) {
      g.fillStyle = "#eae2cf";
      const flat = snap.look.dist * Math.cos((snap.pitch * Math.PI) / 180);
      g.fillRect(-1.5 * ratio, -flat * k - 1.5 * ratio, 3 * ratio, 3 * ratio);
    }
    g.fillStyle = "#eae2cf";
    g.strokeStyle = "#171b17";
    g.lineWidth = 1.5 * ratio;
    g.beginPath();
    g.moveTo(0, -7 * ratio);
    g.lineTo(5 * ratio, 6 * ratio);
    g.lineTo(0, 3 * ratio);
    g.lineTo(-5 * ratio, 6 * ratio);
    g.closePath();
    g.stroke();
    g.fill();
    g.restore();
    const nx = r + Math.sin(turn) * (r - 10 * ratio);
    const ny = r - Math.cos(turn) * (r - 10 * ratio);
    g.fillStyle = "#cf7c3f";
    g.beginPath();
    g.arc(nx, ny, 7 * ratio, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#1d1408";
    g.font = `600 ${9 * ratio}px "IBM Plex Mono", monospace`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("N", nx, ny + 0.5 * ratio);
  }, [engine, snap]);
  return (
    <div className="minimap" aria-hidden>
      <canvas ref={ref} />
      <span>
        {snap.heading.toFixed(0).padStart(3, "0")}° {compassName(snap.heading)} · cerchio 50 m
      </span>
    </div>
  );
}

const KEYS: [string, string][] = [
  ["W A S D", "cammina"],
  ["Maiusc", "corri"],
  ["Spazio", "salta"],
  ["C", "accovacciati"],
  ["E", "ispeziona"],
  ["1–9", "strumenti"],
  ["Clic · F", "usa lo strumento"],
  ["Z", "avvicinalo agli occhi"],
  ["Canc", "annulla il punto"],
  ["Q", "riponilo"],
  ["Tab", "libera il cursore"],
  ["B", "borsa"],
  ["J", "registro"],
  ["M", "carta"],
  ["T", "archivio"],
  ["G", "strati"],
  ["P", "fonti"],
  ["R", "laboratorio"],
  ["O", "impostazioni"],
  ["L", "torcia"],
];

export function KeyGrid() {
  return (
    <div className="keygrid">
      {KEYS.map(([key, text]) => (
        <span key={key}>
          <kbd>{key}</kbd> {text}
        </span>
      ))}
    </div>
  );
}
