import { useEffect, useRef, useState } from "react";
import {
  Building2, Check, ChevronDown, Cpu, FilePlus2, History, Minus, Plus, Redo2,
  RotateCcw, ShieldCheck, Undo2, Unplug,
} from "lucide-react";
import { engagements, useAudit } from "@/store/auditStore";
import { detectLocalOllama } from "@/lib/localAi";
import type { RiskAppetite } from "@/types/audit";
import { AuditTrailDrawer } from "./AuditTrailDrawer";

export function TopBar() {
  const { active, engagement, commit, canRedo, canUndo } = useAudit();
  const [trail, setTrail] = useState(false);
  const [model, setModel] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const switcher = useRef<HTMLDivElement>(null);
  const appetite = engagement.context.riskAppetite;
  const setAppetite = (value: number) => {
    if (Number.isInteger(value) && value >= 1 && value <= 16) commit({ type: "APPETITE", value: value as RiskAppetite });
  };
  useEffect(() => {
    let live = true;
    detectLocalOllama().then((name) => { if (live) setModel(name); });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (!menu) return;
    function outside(e: Event) {
      if (!switcher.current?.contains(e.target as Node)) setMenu(false);
    }
    function escape(e: KeyboardEvent) { if (e.key === "Escape") setMenu(false); }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [menu]);

  return (
    <header className="topbar">
      <div className="shell toolbar">
        <div className="brand row">
          <span className="brand-mark"><ShieldCheck size={28} strokeWidth={1.9} /></span>
          <div><h1>Audit Workbench</h1>
            <p>ISO/IEC 27005 <span>•</span> Deterministic Audit Engine</p>
          </div>
        </div>
        <div className="tools row">
          <div className="switcher" ref={switcher}>
            <button className="btn" aria-label={"Switch engagement, " + engagements[active].label}
              aria-expanded={menu} onClick={() => setMenu(!menu)}>
              <Building2 className="violet" /> <span>{engagements[active].label}</span><ChevronDown />
            </button>
            {menu && <div className="switch-menu popup">
              <div className="eyebrow">Engagements</div>
              {(Object.keys(engagements) as (keyof typeof engagements)[]).map((key) => (
                <button key={key} className="row" aria-pressed={active === key}
                  onClick={() => { commit({ type: "SWITCH", key }); setMenu(false); }}>
                  {key === "blank" ? <FilePlus2 /> : <Building2 />}
                  <span>{engagements[key].label}<small>{engagements[key].industry}</small></span>
                  {key === active && <Check className="violet ml-auto" />}
                </button>
              ))}
              <button className="row reset" onClick={() => {
                setMenu(false);
                if (window.confirm("Reset " + engagements[active].label + " to its defaults? The audit trail will be retained.")) {
                  commit({ type: "RESET" });
                }
              }}><RotateCcw />Reset to Demo Defaults</button>
            </div>}
          </div>
          <div className="appetite row">
            <label htmlFor="appetite">Risk appetite</label>
            <div className="stepper row">
              <button aria-label="Decrease risk appetite" disabled={appetite === 1} onClick={() => setAppetite(appetite - 1)}><Minus /></button>
              <select id="appetite" className="mono" value={appetite} onChange={(e) => setAppetite(+e.target.value)}>
                {Array.from({ length: 16 }, (_, i) => <option key={i}>{i + 1}</option>)}
              </select>
              <button aria-label="Increase risk appetite" disabled={appetite === 16} onClick={() => setAppetite(appetite + 1)}><Plus /></button>
            </div>
          </div>
        </div>
        <div className="actions row">
          <div className="history-buttons row">
            <button className="icon-btn" aria-label="Undo" title="Undo (Ctrl/⌘ Z)" disabled={!canUndo} onClick={() => commit({ type: "UNDO" })}><Undo2 /></button>
            <button className="icon-btn" aria-label="Redo" title="Redo (Ctrl/⌘ Shift Z)" disabled={!canRedo} onClick={() => commit({ type: "REDO" })}><Redo2 /></button>
          </div>
          <button className="btn" onClick={() => setTrail(true)}><History />Audit Trail<span className="count">{engagement.auditTrail.length}</span></button>
          <span className="ai row" title={model ?? "All scoring runs locally without AI."}>
            {model ? <Cpu /> : <Unplug />}
            {model ? (/qwen/i.test(model) ? "Local AI: Qwen Ready" : "Local AI: Ollama Ready") : "Air-Gapped Deterministic Mode"}
          </span>
        </div>
      </div>
      {trail && <AuditTrailDrawer close={() => setTrail(false)} />}
    </header>
  );
}
