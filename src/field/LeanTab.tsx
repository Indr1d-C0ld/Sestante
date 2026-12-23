import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type LidarOffer } from "../core/api.ts";
import { pieceSeeing } from "../core/parts.ts";
import { leanOf, plateKey, poseFor, shotOf, type PlateLean, type PlatePose } from "../core/types.ts";
import { describeLean, firmLean, leanFrom, usualRoof, type Lean } from "../vision/lean.ts";
import type { LabProps } from "./LabPanel.tsx";
import { measureLean } from "./lidarTools.ts";

const SPAN = 160;

/**
 * The satellite's lean. Roofs are drawn where the plate shows them, which on a leaning satellite is shifted by their
 * height; walls facing the satellite show in the plate too. Measured on a laser survey where one exists, set by hand
 * against the roof outlines elsewhere, and always said which.
 */
export function LeanTab(props: LabProps) {
  const { engine, expedition, onLean, onPoses, toast, addNote } = props;
  const saved = expedition.lean && expedition.lean.plate === plateKey(engine.data.plate.ref) ? expedition.lean : null;
  const pose = poseFor(engine.data.spec, engine.data.plate.ref);
  const inUse = useMemo(() => leanOf({ spec: engine.data.spec, lean: saved }, engine.data.plate.ref), [engine, saved]);
  const start = describeLean(inUse);
  // The map laid on the roofs: outlines are already right at the usual height, and lean from there.
  const usual = useMemo(() => (engine.data.frame.x || engine.data.frame.z || poseFor(engine.data.spec, engine.data.plate.ref)?.source === "tetti" ? usualRoof(engine.data.buildings) : 0), [engine]);
  // Each photograph of a sewn plate keeps its own lean until the sliders are touched.
  const pieces = inUse.pieces;
  // A lean saved before this was known keeps the look it was set by.
  const from = saved ? (saved.from ?? 0) : usual;
  const [found, setFound] = useState<Lean | null>(null);
  const [tilt, setTilt] = useState(start.tilt);
  const [toward, setToward] = useState(start.toward);
  const [offers, setOffers] = useState<LidarOffer[] | null>(null);
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const ref = engine.data.plate.ref;
  const capture = ref.kind === "tiles" ? null : ref.capture;
  const aerial = capture?.accuracy != null && capture.accuracy <= 1;

  useEffect(() => {
    let live = true;
    api
      .lidarCoverage(engine.data.spec.bbox)
      .then((rows) => live && setOffers(rows))
      .catch(() => live && setOffers([]));
    return () => {
      live = false;
    };
  }, [engine]);
  const offer = (offers ?? []).find((row) => row.share > 0.5 && row.surface) ?? null;

  /** The plate around the explorer, with every roof outline drawn where this lean puts it. */
  const draw = useCallback(() => {
    const out = canvas.current;
    if (!out) return;
    const ctx = out.getContext("2d")!;
    const plate = engine.plate.canvas;
    const p = engine.data.projection;
    const toPx = (x: number, z: number) => [((x + p.halfX) / (p.halfX * 2)) * plate.width, ((z + p.halfZ) / (p.halfZ * 2)) * plate.height] as const;
    const [cx, cz] = toPx(engine.pos.x, engine.pos.z);
    const half = (SPAN / (p.halfX * 2)) * plate.width * 0.5;
    ctx.drawImage(plate, cx - half, cz - half, half * 2, half * 2, 0, 0, out.width, out.height);
    const scale = out.width / (half * 2);
    const lean = leanFrom(tilt, toward);
    const own = tilt === start.tilt && toward === start.toward ? pieces : [];
    ctx.strokeStyle = "#3df0ff";
    ctx.lineWidth = 1.2;
    for (const b of engine.data.buildings) {
      if (b.hidden) continue;
      const ring = b.rings[0]!;
      const eave = Math.max(0, b.height - b.roofHeight);
      const by = own[pieceSeeing(own, ring[0]!, ring[1]!, b.height)];
      const [lx, lz] = by ? [by.x, by.y] : [lean.x, lean.z];
      ctx.beginPath();
      for (let i = 0; i < ring.length; i += 2) {
        const [x, y] = toPx(ring[i]! + lx * (eave - from), ring[i + 1]! + lz * (eave - from));
        const sx = (x - (cx - half)) * scale;
        const sy = (y - (cz - half)) * scale;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
      ctx.stroke();
    }
    engine.setLean(lean.x, lean.z, from, own);
  }, [engine, from, tilt, toward, start.tilt, start.toward, pieces]);

  useEffect(() => {
    draw();
  }, [draw]);

  const save = (source: PlateLean["source"], detail: string, lean = leanFrom(tilt, toward)) => {
    const row: PlateLean = { x: lean.x, z: lean.z, source, detail, plate: plateKey(ref), at: new Date().toISOString(), from: source === "LiDAR" ? usual : from };
    onLean(row);
    const said = describeLean(lean);
    addNote("strumento", "Inclinazione della ripresa", `${said.tilt.toFixed(1)}° verso ${said.toward.toFixed(0)}°, ${source === "LiDAR" ? `misurata sul rilievo laser: ${detail}` : "regolata a mano sui contorni dei tetti"}. I tetti leggono la foto nel punto in cui il satellite li ha visti.`);
  };

  const fromSurvey = () => {
    if (!offer) return;
    setBusy(true);
    measureLean(engine, offer)
      .then((lean) => {
        if (!lean) return toast("Il rilievo ha troppo pochi bordi in questo riquadro per misurare l'inclinazione.");
        const said = describeLean(lean);
        setTilt(said.tilt);
        setToward(said.toward);
        setFound(lean);
        save("LiDAR", `${offer.name}, ${lean.edges} bordi, allineamento ${((lean.gain - 1) * 100).toFixed(0)}% migliore che senza inclinazione`, lean);
      })
      .catch((e: Error) => toast(e.message))
      .finally(() => setBusy(false));
  };

  // The survey sees the ground too, and stands where the map stood before it was laid on the roofs: what it finds is
  // against the map itself. Off from the world as it is drawn now is another matter, since the world has been moved.
  const ground = found && { x: found.shiftX + (pose?.x ?? 0), z: found.shiftZ + (pose?.z ?? 0) };
  const off = found ? Math.hypot(found.shiftX - engine.data.frame.x, found.shiftZ - engine.data.frame.z) : 0;
  const align = () => {
    if (!found || !ground || !offer) return;
    const row: PlatePose = { x: ground.x, z: ground.z, leanX: found.x, leanZ: found.z, source: "LiDAR", detail: offer.name, at: new Date().toISOString(), shot: shotOf(capture) };
    onPoses({ ...engine.data.spec.poses, [plateKey(ref)]: row }, "Ripresa allineata a terra", `Il rilievo ${offer.name} ha trovato il suolo della ripresa ${off.toFixed(1)} m fuori dal mondo (due metà del riquadro concordano entro ${found.split!.toFixed(1)} m). La mappa ora resta ferma e la ripresa si legge spostata; i tetti la leggono più in là, secondo l'inclinazione.`);
  };

  return (
    <>
      <p className="hint">
        Un satellite guarda quasi sempre un po' di sbieco: tutto ciò che sta in piedi compare spostato nella foto, tanto più quanto è alto, e i lati rivolti al satellite si vedono. Le ortofoto aeree sono raddrizzate e lo mostrano appena. Con l'inclinazione giusta i tetti leggono la foto nel punto in cui il satellite li ha visti, invece della strada o della facciata accanto.
      </p>
      <p className="small">
        Questa ripresa: {capture?.sensor ?? "fonte senza metadati"}
        {capture?.accuracy != null ? `, precisione dichiarata ${capture.accuracy} m` : ""}.{" "}
        {aerial ? "È un'ortofoto aerea: l'inclinazione di solito è trascurabile." : "Se è una ripresa satellitare, l'inclinazione conta: a Parigi il rilievo laser l'ha misurata in 10°, a Londra in 16°."}
      </p>
      <p className="small">
        {saved ? `In uso: ${describeLean(saved).tilt.toFixed(1)}° verso ${describeLean(saved).toward.toFixed(0)}°, ${saved.source === "LiDAR" ? `misurata sul rilievo (${saved.detail})` : saved.source === "parallasse" ? `trovata confrontando le riprese (${saved.detail})` : "regolata a mano"}.` : pose?.source === "tetti" ? `Ripresa appoggiata ai tetti: non ha una sola geometria (${pose.detail}).` : pose ? `In uso: ${start.tilt.toFixed(1)}° verso ${start.toward.toFixed(0)}°, dall'allineamento a terra (${pose.source}, ${pose.detail}).` : "Nessuna inclinazione salvata: i tetti leggono la foto in verticale."}
      </p>
      {pose?.parts && (
        <p className="small">
          È cucita da {pose.parts.length + 1} fotografie, ognuna con la sua inclinazione. Quella qui sopra è della fotografia al centro del riquadro{capture?.date ? `, del ${capture.date}` : ""};{" "}
          {pose.parts.map((row) => {
            const said = describeLean({ x: row.leanX, z: row.leanZ });
            return `quella del ${row.capture.date ?? "giorno ignoto"} è inclinata di ${said.tilt.toFixed(1)}° verso ${said.toward.toFixed(0)}°`;
          }).join(", ")}
          . {saved ? "La regolazione salvata le sostituisce tutte." : "Se muovi i cursori, un'inclinazione sola varrà per tutte."} Il rilievo laser cerca una sola geometria, quindi qui non si può usare.
        </p>
      )}
      {found && (
        <p className="small">
          {firmLean(found)
            ? `Il rilievo vede anche il suolo: quello della ripresa sta ${off.toFixed(1)} m fuori dal mondo, e le due metà del riquadro concordano entro ${found.split!.toFixed(1)} m.${off < 0.8 ? " È già al suo posto, nei limiti della misura." : ""}`
            : `Lo scarto a terra non si può misurare bene qui: ${found.split == null ? "i bordi sono troppo pochi per controllarlo su due metà del riquadro" : found.split > 2 ? `le due metà del riquadro danno risposte lontane ${found.split.toFixed(1)} m` : "i bordi della ripresa seguono poco quelli del rilievo"}. Resta la sola inclinazione.`}
        </p>
      )}
      <canvas ref={canvas} width={420} height={420} style={{ width: "100%", maxWidth: 420, imageRendering: "pixelated", border: "1px solid var(--line)" }} />
      <p className="small muted">La ripresa per {SPAN} m attorno a te. In azzurro i bordi dei tetti, alla quota della gronda, dove questa inclinazione li mette: sono giusti quando combaciano coi tetti della foto.</p>
      <label className="setting">
        <span>Inclinazione</span>
        <input type="range" min={0} max={30} step={0.5} value={tilt} onChange={(e) => setTilt(Number(e.target.value))} />
        <span className="mono small">{tilt.toFixed(1)}°</span>
      </label>
      <label className="setting">
        <span>I tetti cadono verso</span>
        <input type="range" min={0} max={359} step={1} value={toward} onChange={(e) => setToward(Number(e.target.value))} />
        <span className="mono small">{toward.toFixed(0)}°</span>
      </label>
      <div className="row wrap">
        <button className="btn" onClick={() => save("a mano", "regolata sui contorni dei tetti")}>
          Salva a mano
        </button>
        <button className="btn" disabled={!offer || busy || !!pose?.parts} onClick={fromSurvey}>
          {busy ? "Misuro sul rilievo…" : "Misura sul rilievo LiDAR"}
        </button>
        {found && firmLean(found) && off >= 0.8 && (
          <button className="btn primary" onClick={align}>
            Allinea la ripresa a terra e ricarica
          </button>
        )}
        {pose && (
          <button className="btn" onClick={() => onPoses(null, "Riprese come prima", "La mappa torna appoggiata ai tetti della ripresa in uso, e le riprese si leggono senza correzione.")}>
            Togli l'allineamento
          </button>
        )}
        <button
          className="btn"
          onClick={() => {
            const home = leanOf({ spec: engine.data.spec }, ref);
            const said = describeLean(home);
            setTilt(said.tilt);
            setToward(said.toward);
            setFound(null);
            onLean(null);
            engine.setLean(home.x, home.z, home.from, home.pieces);
          }}
        >
          Azzera
        </button>
      </div>
      {offers !== null && !offer && <p className="small muted">Nessun rilievo con edifici e chiome copre questo riquadro: qui l'inclinazione si regola a mano.</p>}
      <p className="small muted">
        Le facciate restano disegnate: prenderne il colore dalla foto è stato provato, ma una facciata di sei piani occupa pochi pixel e, con gli errori residui di due o tre metri, la lettura finiva spesso sul tetto o sulla strada. Una stima automatica su questa sola ripresa non regge: provata sui bordi dei tetti di Parigi e Londra, sbagliava di circa 3 m a 20 m d'altezza, perché uno spostamento della mappa e un'inclinazione si somigliano quando gli edifici sono alti uguali. Confrontando più riprese invece si trova: lo fa la scheda «Ombre e parallasse».
      </p>
    </>
  );
}
