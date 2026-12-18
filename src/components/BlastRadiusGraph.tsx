import { useState } from "react";
import { Boxes, ChevronRight, Network, ShieldAlert, Workflow, X } from "lucide-react";
import { useAudit } from "@/store/auditStore";

type Node = { id: string; label: string; x: number; y: number; column: number };
const width = 1240;
const card = 304;
const headers = ["Supporting assets", "Primary processes", "Active risks"];

function lines(text: string): string[] {
  const parts = text.trim().split(/\s+/);
  const result = [""];
  for (const word of parts) {
    const last = result.length - 1;
    const candidate = (result[last] + " " + word).trim();
    if (candidate.length <= 31) result[last] = candidate;
    else if (!result[last]) result[last] = word.slice(0, 29) + "…";
    else if (last === 0) result.push(word.length > 31 ? word.slice(0, 29) + "…" : word);
    else { result[last] = result[last].slice(0, 29) + "…"; break; }
  }
  return result;
}

export function BlastRadiusGraph() {
  const { engagement: { primaryAssets, secondaryAssets, risks } } = useAudit();
  const [pinned, pin] = useState<string>();
  const [hover, preview] = useState<string>();
  const columns = [secondaryAssets, primaryAssets, risks];
  const rows = Math.max(...columns.map((column) => column.length));
  const height = 72 * Math.max(2, rows);
  // UI ARCHITECTURE: Center shorter columns independently so rows never collide as inventory grows.
  const nodes: Node[] = columns.flatMap((column, i) => column.map((value, j) => ({
    id: value.id, column: i, label: "title" in value ? value.title : value.name,
    x: 6 + i * ((width - card - 12) / 2), y: (j + 0.5) * height / column.length + 36,
  })));
  const index = new Map(nodes.map((node) => [node.id, node]));
  const selection = index.get(hover ?? pinned ?? "");
  const active = new Set<string>();
  const edges: { left: Node; right: Node; lit: boolean }[] = [];
  if (selection) active.add(selection.id);

  function edge(from: string, to: string, lit: boolean) {
    const left = index.get(from), right = index.get(to);
    if (!left || !right) return;
    edges.push({ left, right, lit });
    if (lit) { active.add(from); active.add(to); }
  }

  // AUDIT RULE: Shared processes alone do not prove exposure. Honor explicit links on each scenario.
  const chosenRisk = risks.find((risk) => risk.id === selection?.id);
  const chosenAsset = secondaryAssets.find((asset) => asset.id === selection?.id);
  for (const asset of secondaryAssets) {
    for (const process of asset.primaryAssetIds) {
      const linked = !!chosenRisk?.linkedSecondaryAssetIds.includes(asset.id) && chosenRisk.linkedPrimaryAssetIds.includes(process);
      edge(asset.id, process, selection?.id === asset.id || selection?.id === process || linked);
    }
  }
  for (const risk of risks) {
    for (const process of risk.linkedPrimaryAssetIds) {
      const linked = !!chosenAsset?.primaryAssetIds.includes(process) && risk.linkedSecondaryAssetIds.includes(chosenAsset.id);
      edge(process, risk.id, selection?.id === process || selection?.id === risk.id || linked);
    }
  }
  if (chosenRisk) chosenRisk.linkedSecondaryAssetIds.forEach((id) => active.add(id));
  if (chosenAsset) risks.filter((r) => r.linkedSecondaryAssetIds.includes(chosenAsset.id)).forEach((r) => active.add(r.id));
  const toggle = (id: string) => pin((old) => old === id ? undefined : id);
  return (
    <section className="panel graph">
      <div className="panel-top row spread wrap">
        <h2 className="row"><Network />Asset blast radius</h2>
        {selection ? <div className="row muted small wrap" aria-live="polite">
          <code className="violet">{selection.id}</code>
          {columns.map((col, i) => <span key={i}><code>{col.filter((n) => active.has(n.id)).length}</code> {["supporting", "primary", "risks"][i]}</span>)}
          {pinned && <button className="text-btn row" onClick={() => { pin(undefined); preview(undefined); }}><X size={14} />Clear</button>}
        </div> : <span className="muted small">Hover to trace dependencies · Click to pin</span>}
      </div>
      {!nodes.length ? <div className="empty">Add assets and link risks to trace their dependencies.</div> :
        <div className="graph-scroll">
          <svg viewBox={`0 0 ${width} ${height + 38}`} role="group" aria-label="Asset dependencies" className="dependency">
            <defs>
              <pattern id="dots" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="0.85" fill="#29263e" /></pattern>
            </defs>
            <rect x="0" y="34" width={width} height={height} fill="url(#dots)" />
            {headers.map((header, i) => <text className="column-heading" x={6 + i * ((width - card - 12) / 2)}
              key={header} y={21}>{header.toUpperCase()} · {columns[i].length}</text>)}
            {[...edges].sort((a, b) => Number(a.lit) - Number(b.lit)).map(({ left, right, lit }) => {
              const start = left.x + card, middle = (start + right.x) / 2;
              return <path key={left.id + "-" + right.id}
                className={"graph-edge" + (lit ? " lit" : selection ? " faint" : "")}
                d={`M${start},${left.y} C${middle},${left.y} ${middle},${right.y} ${right.x},${right.y}`} />;
            })}
            {nodes.map((node) => {
              const highlighted = active.has(node.id);
              const Icon = [Boxes, Workflow, ShieldAlert][node.column];
              const title = lines(node.label);
              return (
                <g key={node.id} role="button" tabIndex={0} aria-label={node.id + " " + node.label}
                  aria-pressed={pinned === node.id} transform={`translate(${node.x} ${node.y})`}
                  className={"graph-node" + (highlighted ? " lit" : selection ? " faint" : "")}
                  onClick={() => toggle(node.id)} onMouseEnter={() => preview(node.id)} onMouseLeave={() => preview(undefined)}
                  onFocus={() => preview(node.id)} onBlur={() => preview(undefined)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(node.id); }
                    if (e.key === "Escape") { pin(undefined); preview(undefined); }
                  }}>
                  <title>{node.label}</title>
                  <rect width={card} height={54} y={-27} rx={7} />
                  <Icon x={12} y={-8} size={16} />
                  <text x={36} y={4} className="node-id">{node.id}</text>
                  {title.map((part, i) => <text key={i} x={68} y={title.length === 1 ? 4 : -4 + i * 16}
                    textLength={part.length > 26 ? 207 : undefined} lengthAdjust="spacingAndGlyphs">{part}</text>)}
                  {node.column < 2 && <ChevronRight x={card - 20} y={-7} size={14} />}
                </g>
              );
            })}
          </svg>
        </div>}
    </section>
  );
}
