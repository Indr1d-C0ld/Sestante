import { useEffect, useState } from "react";
import { api, type PowerState } from "../core/api.ts";

/** Announced once the server is going down: the page lets go of the world and says so. */
export const POWERED_OFF = "sestante-spento";

/** Turns the server off, where it was started on demand; elsewhere it does not show. `save` runs first and may refuse by throwing. */
export function PowerSwitch({ save }: { save?: () => Promise<void> }) {
  const [state, setState] = useState<PowerState | null>(null);
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let live = true;
    api.service().then((value) => live && setState(value)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [asked]);
  if (!state?.onDemand) return null;

  const off = async () => {
    setBusy(true);
    setProblem("");
    try {
      await save?.();
      await api.powerOff();
      window.dispatchEvent(new Event(POWERED_OFF));
    } catch (error) {
      setProblem(`Non spento: ${(error as Error).message}`);
      setBusy(false);
    }
  };

  return (
    <div className="power">
      {asked ? (
        <>
          <p className="hint">
            {state.downloads > 0 ? `${state.downloads === 1 ? "Uno scarico in corso verrà interrotto" : `${state.downloads} scarichi in corso verranno interrotti`}. ` : ""}
            Si spegne per tutte le schede aperte. Si riaccende dal collegamento.
          </p>
          <div className="row">
            <button className="btn" disabled={busy} onClick={() => void off()}>
              {busy ? "Spengo…" : "Spegni"}
            </button>
            <button className="btn ghost" disabled={busy} onClick={() => setAsked(false)}>
              Annulla
            </button>
          </div>
        </>
      ) : (
        <button className="btn ghost" title={`Il servizio occupa ora ${state.memory} MB di memoria`} onClick={() => setAsked(true)}>
          Spegni Sestante
        </button>
      )}
      {problem && <p className="hint" role="alert" style={{ color: "var(--danger)" }}>{problem}</p>}
    </div>
  );
}
