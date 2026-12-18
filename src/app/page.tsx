"use client";

import { useEffect, useRef, useState } from "react";
import {
  Activity, ClipboardCheck, Database, FileOutput, Grid2X2, LockKeyhole,
  Network, ScanLine, TriangleAlert,
} from "lucide-react";
import { AuditStoreProvider, useAudit } from "@/store/auditStore";
import { TopBar } from "@/components/TopBar";
import { KpiStrip } from "@/components/KpiStrip";
import { Module1Assets } from "@/components/Module1Assets";
import { Module2RiskMatrix, type MatrixHandle } from "@/components/Module2RiskMatrix";

const locked = [
  [ClipboardCheck, "CAAT & SoD", 3], [ScanLine, "Guardrail Linter", 3],
  [Activity, "KRI & Tabletop", 5], [FileOutput, "Roadmap & Export", 5],
] as const;

function Workbench() {
  const { active, ready, storageWarning, commit } = useAudit();
  const [module, setModule] = useState<"assets" | "matrix">("matrix");
  const matrix = useRef<MatrixHandle>(null);
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.defaultPrevented || e.altKey || e.isComposing || document.querySelector("dialog[open], :popover-open")) return;
      const target = e.target;
      // UI ARCHITECTURE: Leave text editing and native field history to the browser.
      if (target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea"))) return;
      const key = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (key === "z") { e.preventDefault(); commit({ type: e.shiftKey ? "REDO" : "UNDO" }); }
        return;
      }
      if (e.repeat || (key !== "/" && !(key === "n" && !e.shiftKey) && !(key === "c" && e.shiftKey))) return;
      e.preventDefault();
      setModule("matrix");
      if (key === "/") matrix.current?.search();
      if (key === "n") matrix.current?.create();
      if (key === "c") matrix.current?.compare();
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [commit]);

  return (
    <>
      <TopBar />
      <main className="shell">
        {storageWarning && <p role="status" className="warning-banner row amber"><TriangleAlert size={16} />{storageWarning}</p>}
        <KpiStrip />
        <nav className="modules" aria-label="Workbench modules">
          <button aria-pressed={module === "assets"} onClick={() => setModule("assets")}><Network />Context &amp; Assets</button>
          <button aria-pressed={module === "matrix"} onClick={() => setModule("matrix")}><Grid2X2 />Risk Matrix &amp; Register</button>
          {locked.map(([Icon, name, day]) => <span key={name} className="locked">
            <Icon />{name}<small><LockKeyhole />Day {day}</small>
          </span>)}
        </nav>
        <div key={active}>
          {module === "assets" && <Module1Assets />}
          <div hidden={module !== "matrix"}><Module2RiskMatrix ref={matrix} /></div>
        </div>
        <footer className="hint-bar row spread wrap">
          <div className="shortcuts row wrap">
            <span><kbd>/</kbd> Search</span><span><kbd>N</kbd> New risk</span><span><kbd>Shift</kbd><kbd>C</kbd> Compare shift</span>
            <span><kbd>Ctrl/⌘</kbd><kbd>Z</kbd> Undo</span><span><kbd>Ctrl/⌘</kbd><kbd>Shift</kbd><kbd>Z</kbd> Redo</span>
            <span><kbd>Esc</kbd> Close</span>
          </div>
          <span className="row"><Database size={14} />{storageWarning ? "Session only" : ready ? "Saved locally" : "Loading"}<code>v0.2.0</code></span>
        </footer>
      </main>
    </>
  );
}

export default function Home() {
  return <AuditStoreProvider><Workbench /></AuditStoreProvider>;
}
