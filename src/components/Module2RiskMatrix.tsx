import {
  useEffect, useImperativeHandle, useRef, useState, type Ref, type RefObject,
} from "react";
import {
  ArrowDownRight, ArrowLeftRight, ArrowUpRight, Check, Grid2X2, Layers3, List,
  Pencil, Plus, Search, TriangleAlert, X,
} from "lucide-react";
import { useAudit } from "@/store/auditStore";
import { calculateRiskDelta, getQualitativeBand, getQuantitativeScore, scoreRating } from "@/lib/scoring";
import type { Rating, RiskId, RiskRating, RiskScenario, TimelineType } from "@/types/audit";
import { RiskDrawer } from "./RiskDrawer";
import { levels } from "./RubricPopover";

const stageLabels = {
  inherent: "Initial Inherent", postAudit: "Post-Audit Actual", targetResidual: "Target Residual",
} as const;
type Stage = keyof typeof stageLabels;
type Mode = Stage | "compare";
const stages = Object.keys(stageLabels) as Stage[];
const comparisons: [Stage, Stage][] = [
  ["inherent", "postAudit"], ["postAudit", "targetResidual"], ["inherent", "targetResidual"],
];
const coverage: TimelineType[] = ["Preventive", "Detective", "Corrective"];
const consequences = [...levels].reverse();
const bands = ["Low", "Moderate", "High", "Critical"] as const;
const signed = (n: number) => (n > 0 ? "+" : "") + n;
const cellKey = ({ c, l }: RiskRating) => c + "-" + l;
const label = (r: RiskRating, qualitative: boolean) =>
  qualitative ? getQualitativeBand(r.c, r.l) : scoreRating(r);

function shiftText(risk: RiskScenario, from: Stage, to: Stage, qualitative: boolean) {
  const start = risk[from], end = risk[to];
  const values = label(start, qualitative) + " → " + label(end, qualitative);
  const text = risk.id + " · " + values;
  if (qualitative) return text;
  const delta = calculateRiskDelta(scoreRating(start), scoreRating(end));
  return text + " (" + signed(Math.round(delta.percentChange)) + "%)";
}

function ShiftOverlay({ grid, risk, from, to, qualitative }: {
  grid: RefObject<HTMLDivElement | null>; risk: RiskScenario; from: Stage; to: Stage; qualitative: boolean;
}) {
  const [position, setPosition] = useState<{ path: string; x: number; y: number }>();
  useEffect(() => {
    const container = grid.current;
    if (!container) return;
    const badge = container.querySelector<HTMLElement>('[data-end="' + risk.id + '"]');
    const ghost = container.querySelector<HTMLElement>('[data-start="' + risk.id + '"]');
    if (!badge) return;
    const measure = () => {
      const bounds = container.getBoundingClientRect();
      const end = badge.getBoundingClientRect();
      const start = ghost?.getBoundingClientRect() ?? end;
      // UI ARCHITECTURE: Use real badge centers so multiple risks in one cell never share an arrow endpoint.
      const x = end.left - bounds.left + end.width / 2, y = end.top - bounds.top + end.height / 2;
      const sx = start.left - bounds.left + start.width / 2, sy = start.top - bounds.top + start.height / 2;
      const dx = x - sx, dy = y - sy;
      const inset = Math.min(0.42, Math.min((end.width / 2 + 5) / Math.abs(dx), (end.height / 2 + 5) / Math.abs(dy)));
      const path = ghost ? `M${sx + dx * inset},${sy + dy * inset} L${x - dx * inset},${y - dy * inset}` : "";
      setPosition({ path, x: Math.max(88, Math.min(bounds.width - 88, x)), y: Math.max(13, y - 35) });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(badge);
    return () => observer.disconnect();
  }, [grid, risk.id, from, to, qualitative]);
  if (!position) return null;
  return (
    <>
      <svg className="arrows" aria-hidden="true">
        <defs><marker id="shift-head" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
          <path d="M0 0L7 3.5L0 7Z" fill="#d6c7ff" />
        </marker></defs>
        <path d={position.path} fill="none" stroke="#d6c7ff" strokeWidth="2" markerEnd="url(#shift-head)" />
      </svg>
      <div role="tooltip" className="shift-hint mono" style={{ left: position.x, top: position.y }}>
        {shiftText(risk, from, to, qualitative)}
      </div>
    </>
  );
}

function ControlCoverage({ risk }: { risk: RiskScenario }) {
  return <div className="coverage">{coverage.map((type) => {
    const controls = risk.controls.filter((c) => c.timelineType === type);
    const status = controls.some((c) => c.status === "Active") ? "Active" : controls.length ? "Planned" : "Missing";
    return <span key={type} className={status} aria-label={type + " " + status}
      title={type + " · " + status + " (" + controls.length + ")"}>{type[0]}</span>;
  })}</div>;
}

export type MatrixHandle = { search: () => void; create: () => void; compare: () => void };

export function Module2RiskMatrix({ ref }: { ref: Ref<MatrixHandle> }) {
  const { engagement, violations } = useAudit();
  const { risks, context } = engagement;
  const [stage, setStage] = useState<Stage>("postAudit");
  const [compare, setCompare] = useState(false);
  const [pair, setPair] = useState(0);
  const [qualitative, setQualitative] = useState(false);
  const [cell, setCell] = useState<RiskRating | null>(null);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState<RiskId>();
  const [editing, setEditing] = useState<RiskScenario | "new" | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [from, to] = compare ? comparisons[pair] : [stage === "targetResidual" ? "postAudit" : "inherent", stage] as const;
  const hover = risks.find((r) => r.id === highlight);
  function changeMode(mode: Mode) {
    setCell(null);
    setHighlight(undefined);
    if (mode !== "compare") setStage(mode);
    else if (!compare) setPair(stage === "targetResidual" ? 1 : 0);
    setCompare(mode === "compare");
  }
  function open(risk: RiskScenario | "new") {
    setHighlight(undefined);
    setEditing(risk);
  }
  useImperativeHandle(ref, () => ({
    search() { requestAnimationFrame(() => { search.current?.focus(); search.current?.select(); }); },
    create() { open("new"); },
    compare() { changeMode(compare ? stage : "compare"); },
  }));

  const matches = (risk: RiskScenario, c: Rating, l: Rating, s: Stage) => risk[s].c === c && risk[s].l === l;
  const needle = query.trim().toLowerCase();
  const visible = risks.filter((risk) => {
    const inCell = !cell || matches(risk, cell.c, cell.l, to) || (compare && matches(risk, cell.c, cell.l, from));
    return inCell && [risk.id, risk.title, risk.category, risk.owner].some((text) => text.toLowerCase().includes(needle));
  });
  const hasFilters = Boolean(cell || needle);
  const clear = () => { setCell(null); setQuery(""); };

  function badge(risk: RiskScenario, ghost: boolean) {
    const fixed = compare && cellKey(risk[from]) === cellKey(risk[to]);
    // UI ARCHITECTURE: Put facing endpoints on near edges when several badges share a cell.
    const order = compare ? risk[ghost ? to : from].l - risk[ghost ? from : to].l : 0;
    const isHot = risk.id === highlight;
    const description = risk.id + " · " + risk.title;
    return (
      <button key={risk.id} type="button" style={{ order, zIndex: 1 }}
        className={["risk-badge", ghost ? "ghost" : "", fixed ? "fixed-risk" : "", isHot ? "hot" : "",
          hasFilters && !visible.includes(risk) ? "dim" : ""].join(" ")}
        data-start={ghost ? risk.id : undefined} data-end={ghost ? undefined : risk.id}
        aria-label={(ghost ? "Start of " : "Edit ") + description}
        title={compare ? undefined : description}
        onMouseEnter={() => setHighlight(risk.id)} onMouseLeave={() => setHighlight(undefined)}
        onFocus={() => setHighlight(risk.id)} onBlur={() => setHighlight(undefined)}
        onClick={() => open(risk)}>{risk.id}</button>
    );
  }

  return (
    <div className="matrix-layout">
      <section className="panel matrix">
        <div className="panel-top row spread wrap">
          <h2 className="row"><Grid2X2 />Risk matrix</h2>
          <div className="segmented method" role="group" aria-label="Methodology">
            <button title="Consequence × likelihood (1–16)" aria-pressed={!qualitative} onClick={() => setQualitative(false)}>Quantitative</button>
            <button title="Look up a band directly in the 4 × 4 grid" aria-pressed={qualitative} onClick={() => setQualitative(true)}>Qualitative</button>
          </div>
        </div>
        <div className="matrix-content">
          <div className="segmented stages" role="group" aria-label="Risk stage">
            {stages.map((key) => <button key={key} aria-pressed={!compare && stage === key}
              onClick={() => changeMode(key)}>{stageLabels[key]}</button>)}
            <button aria-pressed={compare} onClick={() => changeMode(compare ? stage : "compare")}>
              <ArrowLeftRight size={14} />Compare Shift
            </button>
          </div>
          {compare && <div className="pair row spread wrap">
            <select aria-label="Compare stages" value={pair} onChange={(e) => { setPair(+e.target.value); setCell(null); }}>
              {comparisons.map(([a, b], i) => <option key={i} value={i}>{stageLabels[a]} → {stageLabels[b]}</option>)}
            </select>
            <span className="row small muted"><i className="sample ghost" />Start<i className="sample" />End</span>
          </div>}
          <div className="plot">
            <div className="y-caption axis">Consequence</div>
            <div className="y-axis">{consequences.map((c) => <span key={c}>{c}</span>)}</div>
            <div className="grid-cells" ref={grid}>
              {consequences.flatMap((c) => levels.map((l) => {
                const { score, band } = getQuantitativeScore(c, l);
                const qualitativeBand = getQualitativeBand(c, l);
                const selected = cell?.c === c && cell.l === l;
                const over = score > context.riskAppetite;
                const ending = risks.filter((r) => matches(r, c, l, to));
                const starting = compare ? risks.filter((r) => matches(r, c, l, from) && !ending.includes(r)) : [];
                return (
                  <div key={cellKey({ c, l })} className={"matrix-cell " + (qualitative ? qualitativeBand : band)
                    + (over ? " over" : "") + (selected ? " selected" : "")}>
                    <button className="cell-filter" aria-label={`Filter C${c} L${l}, ${qualitativeBand}${over ? ", above appetite" : ""}`}
                      aria-pressed={selected} onClick={() => setCell(selected ? null : { c, l })}>
                      <span className={qualitative ? "band-name" : "mono"}>{qualitative ? qualitativeBand : score}</span>
                    </button>
                    <div className="markers">
                      {starting.map((risk) => badge(risk, true))}{ending.map((risk) => badge(risk, false))}
                    </div>
                  </div>
                );
              }))}
              {compare && hover && <ShiftOverlay key={hover.id} grid={grid} risk={hover} from={from} to={to} qualitative={qualitative} />}
            </div>
            <div className="x-axis">{levels.map((l) => <span key={l}>{l}</span>)}</div>
            <div className="x-caption axis">Likelihood</div>
          </div>
          <div className="matrix-legend">
            {bands.map((name) => <span key={name} className={name}><i />{name}</span>)}
            <span><i className="dash" />Above appetite</span>
          </div>
        </div>
      </section>

      <section className="panel register">
        <div className="panel-top row spread wrap">
          <h2 className="row"><List />Risk register<span className="count">{risks.length}</span></h2>
          <div className="row register-actions">
            <label className="search row"><Search size={16} />
              <input ref={search} type="search" aria-label="Search risks" placeholder="Search risks..." value={query}
                onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setQuery(""); }} />
              {!query && <kbd>/</kbd>}
            </label>
            <button className="btn primary" onClick={() => open("new")}><Plus />New Risk</button>
          </div>
        </div>
        {cell && <div className="filter-bar row">
          <span>Filtered by</span>
          <button className="tag row mono" onClick={() => setCell(null)} aria-label="Clear cell filter">
            C{cell.c} × L{cell.l}<X size={14} />
          </button>
        </div>}
        <div className="table-scroll">
          <table className="risk-table">
            <thead><tr>
              <th>ID</th><th>Risk &amp; category</th><th>Assets</th><th>{qualitative ? "Band" : "Score"}</th>
              <th title="Preventive / Detective / Corrective">Controls</th><th>Alerts</th><th><span className="sr-only">Edit</span></th>
            </tr></thead>
            <tbody>
              {visible.map((risk) => {
                const rating = risk[to];
                const band = getQualitativeBand(rating.c, rating.l);
                const issues = violations.filter((v) => v.targetType === "Risk" && v.targetId === risk.id);
                const prior = risk[from];
                const delta = qualitative ? null : calculateRiskDelta(scoreRating(prior), scoreRating(rating));
                const priorBand = getQualitativeBand(prior.c, prior.l);
                const direction = delta?.direction ?? (priorBand === band ? "unchanged"
                  : bands.indexOf(band) > bands.indexOf(priorBand) ? "escalated" : "mitigated");
                const assetIds = [...risk.linkedPrimaryAssetIds, ...risk.linkedSecondaryAssetIds];
                const links = [...engagement.primaryAssets, ...engagement.secondaryAssets].filter((a) => assetIds.includes(a.id));
                return (
                  <tr key={risk.id} className={highlight === risk.id ? "hot" : ""}
                    onMouseEnter={() => setHighlight(risk.id)} onMouseLeave={() => setHighlight(undefined)}>
                    <td><code className="risk-id">{risk.id}</code></td>
                    <td>
                      <button className="risk-title" onClick={() => open(risk)}>{risk.title}</button>
                      <span className="category">{risk.category}</span>
                    </td>
                    <td title={links.map((asset) => asset.name).join(", ")}>
                      <span className="row mono linked"><Layers3 size={14} />{links.length}</span>
                    </td>
                    <td title={stageLabels[to] + " · " + shiftText(risk, from, to, qualitative)}>
                      <div className="score-group">
                        <span className={"score " + band + (qualitative ? " word" : "")}>{label(rating, qualitative)}</span>
                        {direction !== "unchanged" && <span className={"delta " + (direction === "escalated" ? "rose" : "green")}>
                          {direction === "escalated" ? <ArrowUpRight /> : <ArrowDownRight />}
                          {delta ? signed(delta.delta) : <span className="sr-only">{direction}</span>}
                        </span>}
                      </div>
                    </td>
                    <td><ControlCoverage risk={risk} /></td>
                    <td>{issues.length ? <button className="alert-count row mono" title={issues.map((v) => v.message).join(" ")}
                      onClick={() => open(risk)}><TriangleAlert size={14} />{issues.length}</button>
                      : <span className="no-alert" aria-label="0 guardrail alerts" title="No guardrail alerts"><Check /></span>}</td>
                    <td><button className="icon-btn" aria-label={"Edit " + risk.id} onClick={() => open(risk)}><Pencil /></button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!visible.length && <div className="empty">
            <Search size={22} /><p>{hasFilters ? "No risks match these filters." : "No risks recorded for this engagement."}</p>
            {hasFilters && <button className="text-btn" onClick={clear}>Clear filters</button>}
          </div>}
        </div>
        <div className="register-foot row spread wrap">
          <span>Showing <code>{visible.length}</code> of <code>{risks.length}</code> risks</span>
          <span className="row coverage-key"><i />Active<i />Planned<i />Missing</span>
        </div>
      </section>
      {editing && <RiskDrawer original={editing === "new" ? undefined : editing} close={() => setEditing(null)}
        onSaved={() => { clear(); setEditing(null); }} />}
    </div>
  );
}
