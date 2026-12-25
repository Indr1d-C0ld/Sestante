import { useMemo, useRef, useState } from "react";
import { undated, type StereoSummary } from "../core/types.ts";
import { describeLean } from "../vision/lean.ts";
import type { LabProps } from "./LabPanel.tsx";
import { absentIds, plateDate } from "./research.ts";
import { canPlace, PLATES_FOR_GROUND, wholePlate } from "../vision/stereo.ts";
import { applyStereo, countPlates, groundGap, measureStereo, removeStereo, stereoChanges, stereoPlates, stereoPoses, WINDOW } from "./stereoTools.ts";

const STATES: Record<StereoSummary["plates"][number]["state"], string> = {
  usata: "dà la misura",
  "senza bordo": "bordo dell'ombra illeggibile",
  lunga: "ombre più lunghe delle strade",
  discorde: "non concorda con le altre",
  data: "data sospetta",
  "senza data": "senza data",
};

const metres = (v: number | null) => (v == null ? "—" : `${v.toFixed(1)} m`);
const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

/**
 * Heights from the plates alone. Every satellite looked from its own side, so between two plates each roof moves in
 * proportion to its height; the shadows, with the sun of each date, turn the proportion into metres.
 */
export function StereoTab({ engine, expedition, versions, plateCache, rereadCtx, onStereo, onPoses, addNote, toast, onClose }: LabProps) {
  const summary = expedition.stereo ?? null;
  const [progress, setProgress] = useState<{ text: string; share: number } | null>(null);
  const [error, setError] = useState("");
  const control = useRef<AbortController | null>(null);
  const usable = useMemo(() => stereoPlates(versions), [versions]);
  const missing = versions.filter(undated).length;
  const changes = useMemo(() => (summary ? stereoChanges(engine, summary) : []), [engine, summary]);
  const moved = changes.map((row) => Math.abs(row.to - row.was.height));
  const largest = [...changes].sort((a, b) => Math.abs(b.to - b.was.height) - Math.abs(a.to - a.was.height)).slice(0, 6);
  const poses = useMemo(() => (summary ? stereoPoses(summary, versions) : {}), [summary, versions]);
  const gaps = summary?.plates.map((row) => groundGap(engine, row, versions)) ?? [];
  // What a plate without a single geometry shows of its ground is not to be trusted, nor counted.
  const whole = summary?.plates.map(wholePlate) ?? [];
  const off = middle(gaps.filter((_, i) => whole[i]));
  const laid = summary?.plates.filter((row) => !row.part && poses[row.key.replace("wb-", "wayback:")]?.source === "tetti") ?? [];
  const seamed = new Set(summary?.plates.filter((row) => row.piece).map((row) => row.key)).size;
  const open = engine.plate.ref.kind === "wayback" ? `wb-${engine.plate.ref.release}` : "";
  const aligned = Object.values(engine.data.spec.poses ?? {}).some((row) => row.source === "parallasse");
  const alignable = !!summary && canPlace(summary) && Object.values(poses).some((row) => row.source === "parallasse") && off > 0.8;
  const redraw = () => engine.refreshBuildings(absentIds(expedition.strata, plateDate(engine.plate.ref)));

  const run = async () => {
    const abort = new AbortController();
    control.current = abort;
    setError("");
    try {
      if (removeStereo(engine)) redraw();
      const found = await measureStereo(engine, versions, plateCache, rereadCtx, (text, share) => setProgress({ text, share }), abort.signal);
      onStereo(found);
      const twins = found.plates.filter((row) => row.twin && row.state === "data");
      addNote(
        "sistema",
        found.sound ? "Altezze da ombre e parallasse" : found.placed ? "Riprese confrontate: suolo sì, altezze no" : "Ombre e parallasse: qui non bastano",
        `${countPlates(found)} riprese confrontate, ${Object.keys(found.heights).length} tetti su ${found.roofs} con un'altezza netta. ${found.sound ? `Scala dalle ombre di ${found.agree} fotografie, d'accordo entro il ${(found.scatter * 100).toFixed(0)}%.` : (found.reason ?? "")}${twins.map((row) => ` La ripresa del ${row.date} è la stessa fotografia di quella del ${row.twin}, e le ombre smentiscono la prima data.`).join("")}`,
        { instrument: "laboratorio", values: { riprese: String(countPlates(found)), "tetti netti": `${(found.clear * 100).toFixed(0)}%`, "edificio mediano": metres(found.scale) } },
      );
    } catch (e) {
      // The heights in use were taken off for the count: without a new measure they go back on.
      if (summary?.applied && applyStereo(engine, summary)) redraw();
      if (!abort.signal.aborted) setError((e as Error).message);
    }
    control.current = null;
    setProgress(null);
  };

  const use = () => {
    if (!summary) return;
    const count = applyStereo(engine, summary);
    redraw();
    onStereo({ ...summary, applied: true });
    addNote("sistema", "Altezze sostituite", `${count} edifici usano ora l'altezza letta confrontando le riprese. Le altezze scritte sulla mappa e quelle del laser non sono state toccate. Dove la mappa dà i piani, l'altezza è la media fra quelli e le riprese.`, { instrument: "laboratorio", values: { edifici: String(count) } });
    toast(`${count} altezze sostituite`);
  };
  const undo = () => {
    if (!summary) return;
    toast(`${removeStereo(engine)} altezze rimesse com'erano`);
    redraw();
    onStereo({ ...summary, applied: false });
  };

  const align = () => {
    if (!summary) return;
    onPoses({ ...engine.data.spec.poses, ...poses }, "Riprese allineate a terra", `${new Set(Object.values(poses).filter((row) => row.source === "parallasse")).size} riprese si leggono ora dove il loro suolo combacia con la mappa${seamed ? `, e quelle cucite da più fotografie parte per parte` : ""}: prima lo scarto tipico era di ${metres(off)}. I tetti leggono la foto più in là, secondo l'inclinazione di ogni ripresa, e la striscia di suolo che gli edifici inclinati coprono è ricostruita dai dintorni.${laid.length ? ` Restano appoggiate ai tetti, perché non hanno una sola geometria, quelle del ${laid.map((row) => row.date).join(", ")}.` : ""}`);
  };

  return (
    <>
      <p className="hint">
        Ogni satellite guarda da un lato diverso, quindi fra una ripresa e l'altra i tetti si spostano: quanto più sono alti, tanto più si muovono. Il suolo resta fermo. Questo dà le proporzioni fra tutti gli edifici; le ombre, col sole di ogni data, danno i metri. Non usa nessun rilievo laser.
      </p>
      <div className="row wrap">
        <button className="btn primary" disabled={!!progress || usable.length < PLATES_FOR_GROUND} onClick={() => void run()}>
          {summary ? "Misura di nuovo" : `Confronta ${usable.length} riprese`}
        </button>
        {progress && (
          <button className="btn tiny" onClick={() => control.current?.abort(new Error("Fermato"))}>
            Fermati
          </button>
        )}
      </div>
      {usable.length < PLATES_FOR_GROUND && <p className="small muted">Servono almeno tre riprese satellitari datate per rimettere a posto il suolo, quattro per le altezze: qui ce ne sono {usable.length}, o l'archivio sta ancora rispondendo. Le ortofoto aeree non valgono: sono mosaici di molti sguardi, ognuno inclinato a modo suo.</p>}
      {!progress && missing > 0 && <p className="small muted">Di {missing === 1 ? "uno scatto" : `${missing} scatti`} Esri non ha ancora detto la data, e senza data {missing === 1 ? "non si può" : "non si possono"} confrontare. Il programma la richiede a ogni apertura.</p>}
      {!progress && !summary && usable.length >= PLATES_FOR_GROUND && <p className="small muted">Legge fino a {WINDOW} m attorno a te. Può richiedere qualche minuto: intanto puoi fermarlo, e il resto del programma continua a funzionare.</p>}
      {error && <p className="small warn">{error}</p>}
      {progress && (
        <div>
          <progress max={1} value={progress.share} style={{ width: "100%" }} />
          <p className="mono small">{progress.text}</p>
        </div>
      )}
      {summary && !progress && (
        <>
          <p>
            <b>{Object.keys(summary.heights).length}</b> tetti su {summary.roofs} hanno un'altezza netta ({(summary.clear * 100).toFixed(0)}%). {summary.sound ? <>L'edificio mediano è alto <b>{metres(summary.scale)}</b>.</> : <span className="warn">Queste altezze non sono affidabili e non si possono applicare.</span>}{!summary.sound && canPlace(summary) ? " Il suolo invece sì: per rimetterlo a posto contano gli spostamenti fra le riprese, non i metri." : ""}{summary.borrowed ? " Nemmeno i piani della mappa danno i metri: per sapere dove cade ogni tetto valgono le altezze che gli edifici hanno adesso." : ""}
          </p>
          {summary.reason && <p className="small warn">{summary.reason}</p>}
          {(summary.sound || alignable || aligned) && (
            <div className="row wrap">
              {summary.sound &&
                (summary.applied ? (
                  <button className="btn" onClick={undo}>
                    Rimetti le altezze di prima
                  </button>
                ) : (
                  <button className="btn primary" disabled={!changes.length} onClick={use}>
                    Usa queste altezze per {changes.length} edifici
                  </button>
                ))}
              {alignable && (
                <button className={summary.sound ? "btn" : "btn primary"} onClick={align}>
                  Allinea le riprese a terra e ricarica
                </button>
              )}
              {aligned && (
                <button className="btn tiny" onClick={() => onPoses(null, "Riprese come prima", "La mappa torna appoggiata ai tetti della ripresa in uso, e le riprese si leggono senza correzione.")}>
                  Togli l'allineamento
                </button>
              )}
            </div>
          )}
          {summary.sound && changes.length > 0 && (
            <p className="small">
              Rispetto a prima l'edificio tipico cambia di <b>{metres(middle(moved))}</b>. Le altezze scritte sulla mappa e quelle del laser restano. Dove la mappa dà i piani, l'altezza nuova è la media fra quelli e le riprese{summary.floorScale == null ? ", ma qui gli edifici coi piani sono troppo pochi e contano solo le riprese" : ""}. Se i piani della mappa sono già precisi, come a Parigi, il risultato può peggiorare: dove c'è un rilievo laser, confronta con quello.
            </p>
          )}
          <table className="data">
            <thead>
              <tr>
                <th>Da dove viene la misura in metri</th>
                <th>Edificio mediano</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Ombre di {summary.agree} fotografie, d'accordo entro il {(summary.scatter * 100).toFixed(0)}%</td>
                <td>{metres(summary.shadowScale)}</td>
              </tr>
              <tr>
                <td>Piani scritti sulla mappa, {summary.floorCount} edifici</td>
                <td>{metres(summary.floorScale)}</td>
              </tr>
            </tbody>
          </table>
          <p className="small muted">{summary.shadowScale != null && summary.floorScale != null ? "Vale la media delle due. " : ""}Controllate col laser in otto città, ombre e piani sbagliano ciascuno di circa il 10%: è l'errore comune a tutte le altezze qui sopra.</p>
          <table className="data">
            <thead>
              <tr>
                <th>Scatto</th>
                <th>Sensore</th>
                <th>Inclinazione</th>
                <th>Verso</th>
                <th>A terra</th>
                <th>Sole alt.</th>
                <th>Ombre</th>
              </tr>
            </thead>
            <tbody>
              {summary.plates.map((row, i) => {
                const lean = describeLean({ x: row.leanX, z: row.leanZ });
                return (
                  <tr key={`${row.key}-${row.part ?? ""}`}>
                    <td>
                      {row.date ?? "—"}
                      {row.piece ? <span className="muted"> · parte</span> : ""}
                    </td>
                    <td>{row.sensor ?? "—"}</td>
                    <td>{summary.scale == null && !summary.borrowed ? "—" : `${lean.tilt.toFixed(0)}°`}</td>
                    <td>{lean.toward.toFixed(0)}°</td>
                    <td>{row.found != null && !whole[i] ? `incerta (${(row.found * 100).toFixed(0)}%)` : `${gaps[i]!.toFixed(1)} m`}</td>
                    <td>{row.altitude == null ? "—" : `${((row.altitude * 180) / Math.PI).toFixed(0)}°`}</td>
                    <td>
                      {STATES[row.state]}
                      {row.ratio != null && row.state !== "senza bordo" ? ` (${row.ratio.toFixed(2)})` : ""}
                      {row.twin ? `, stessa foto del ${row.twin}` : ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {alignable && (
            <p className="small">
              Il suolo delle riprese sta di solito {metres(off)} fuori dal mondo. Il programma appoggia la mappa ai tetti della foto, che l'inclinazione sposta: così strade e prati finiscono fuori posto. Allineando, la mappa resta ferma e ogni ripresa si legge spostata del suo scarto; quello che hai segnato segue la foto.
            </p>
          )}
          {canPlace(summary) && summary.plates.some((row) => row.found == null) && <p className="small">Questa misura è di una versione precedente: ripetila per poter allineare le riprese a terra.</p>}
          {seamed > 0 && (
            <p className="small">
              {seamed === 1 ? "Una ripresa è cucita" : `${seamed} riprese sono cucite`} da più fotografie, prese in giorni diversi: lo dicono i contorni di Esri. Ogni parte ha la sua riga, perché ha la sua data, il suo sole e la sua inclinazione.
            </p>
          )}
          {(summary.unasked ?? 0) > 0 && <p className="small warn">Per {summary.unasked} riprese Esri non ha risposto sulle cuciture: sono state trattate come fotografie sole. Se una è cucita, ripetere la misura può migliorarla.</p>}
          {canPlace(summary) && laid.length > 0 && (
            <p className="small">
              {laid.length === 1 ? "Una ripresa non ha" : `${laid.length} riprese non hanno`} una sola geometria: troppi tetti non stanno dove dovrebbero. Può essere un mosaico dai contorni ignoti, una fotografia deformata, o una troppo diversa dalle altre per riconoscerne i tetti. Restano appoggiate ai tetti, com'erano.{laid.some((row) => row.key === open) ? " Fra queste c'è quella aperta ora: il suo suolo non cambia." : ""}
            </p>
          )}
          <p className="small muted">«A terra» è quanto il suolo della foto è spostato rispetto al mondo; «incerta» vuol dire che troppi tetti non si ritrovano al loro posto, e dice quanti sì. Fra parentesi, la misura che ogni ripresa darebbe da sola, divisa per quella tenuta: 1 vuol dire d'accordo. Sopra 1,35 il sole di quella data non può fare le ombre che si vedono.</p>
          {summary.sound && largest.length > 0 && (
            <div>
              <div className="section-title">Dove cambia di più</div>
              {largest.map(({ b, was, to, margin }) => (
                <button
                  key={b.id}
                  className="change"
                  onClick={() => {
                    const ring = b.rings[0]!;
                    let [x, z] = [0, 0];
                    for (let i = 0; i < ring.length; i += 2) {
                      x += ring[i]!;
                      z += ring[i + 1]!;
                    }
                    engine.teleport(x / (ring.length / 2), z / (ring.length / 2));
                    onClose();
                  }}
                >
                  {b.tags.name ?? "edificio"}{" "}
                  <span className="muted small mono">
                    da {was.height.toFixed(0)} m ({was.source}) a {to.toFixed(0)} m, ±{margin.toFixed(0)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
