import { useState } from "react";
import { Boxes, Building2, Pencil, Plus, TriangleAlert, Workflow, X } from "lucide-react";
import { calculateAssetValuation } from "@/lib/scoring";
import { nextItemNumber, useAudit } from "@/store/auditStore";
import type { Asset, EngagementContext, RegulatoryTag, SupportingAssetType } from "@/types/audit";
import { SlideOver } from "./AuditTrailDrawer";
import { BlastRadiusGraph } from "./BlastRadiusGraph";
import { RatingSelect, RubricPopover } from "./RubricPopover";

export const regulations: RegulatoryTag[] = ["INPDP", "ANCS", "BCT", "GDPR", "DORA", "NIS2"];
const assetTypes: SupportingAssetType[] = ["Application", "Database", "Server", "Backup", "Workstation", "Remote Access", "Network"];
const groups = ["internal", "external", "regulators"] as const;
const names = { c: "Confidentiality", i: "Integrity", a: "Availability" };
const criteria = ["c", "i", "a"] as const;

export function toggle<T>(values: T[], item: T) {
  return values.includes(item) ? values.filter((v) => v !== item) : [...values, item];
}

export function AssetLinks({ title, assets, ids, change }: {
  title: string; assets: Asset[]; ids: string[]; change: (ids: string[]) => void;
}) {
  return <fieldset><legend>{title}</legend>
    <div className="choice-row">
      {assets.map((asset) => <label key={asset.id} className="choice">
        <input type="checkbox" checked={ids.includes(asset.id)} onChange={() => change(toggle(ids, asset.id))} />
        <code>{asset.id}</code>{asset.name}
      </label>)}
      {!assets.length && <span className="muted small">None in this register yet.</span>}
    </div>
  </fieldset>;
}

function StakeholderGroup({ group, values, change }: {
  group: keyof EngagementContext["stakeholders"]; values: string[]; change: (next: string[]) => void;
}) {
  const [input, setInput] = useState("");
  const valid = input.trim() && !values.some((value) => value.toLowerCase() === input.trim().toLowerCase());
  function add() {
    if (valid) { change([...values, input.trim()]); setInput(""); }
  }
  return <fieldset>
    <legend className="capitalize">{group}</legend>
    {group === "regulators" ?
      <div className="choice-row">{regulations.map((tag) => <button type="button" key={tag}
        aria-pressed={values.includes(tag)} onClick={() => change(toggle(values, tag))}>{tag}</button>)}</div> :
      <>
        <div className="choice-row">{values.map((value) => <button type="button" key={value} className="row"
          aria-label={"Remove " + value} onClick={() => change(toggle(values, value))}>{value}<X size={12} /></button>)}</div>
        <div className="row mt-2">
          <input value={input} aria-label={"New " + group + " stakeholder"} placeholder="Add a stakeholder"
            onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
          <button type="button" className="btn" disabled={!valid} onClick={add}>Add</button>
        </div>
      </>}
  </fieldset>;
}

function SaveButtons({ close, label, disabled }: { close: () => void; label: string; disabled?: boolean }) {
  return <footer className="drawer-foot row justify-end">
    <button type="button" className="btn" onClick={close}>Cancel</button>
    <button type="submit" disabled={disabled} className="btn primary">{label}</button>
  </footer>;
}

function ContextEditor({ close }: { close: () => void }) {
  const { engagement, commit } = useAudit();
  const [draft, setDraft] = useState(engagement.context);
  return <SlideOver title="Edit context" eyebrow={draft.id} close={close} compact>
    <form className="drawer-form" onSubmit={(e) => {
      e.preventDefault();
      commit({ type: "CONTEXT", context: draft });
      close();
    }}>
      <div className="drawer-scroll">
        <section className="form-section">
          <label>Engagement name<input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
          <label>Industry<input value={draft.industry} onChange={(e) => setDraft({ ...draft, industry: e.target.value })} /></label>
          <label>Scope<textarea rows={4} value={draft.scope} onChange={(e) => setDraft({ ...draft, scope: e.target.value })} /></label>
          <label>Objective<textarea rows={4} value={draft.objective} onChange={(e) => setDraft({ ...draft, objective: e.target.value })} /></label>
        </section>
        <section className="form-section"><h3>Stakeholders</h3>
          {groups.map((key) => <StakeholderGroup key={key} group={key} values={draft.stakeholders[key]}
            change={(values) => setDraft({ ...draft, stakeholders: { ...draft.stakeholders, [key]: values } })} />)}
        </section>
      </div>
      <SaveButtons close={close} disabled={!draft.name.trim()} label="Save context" />
    </form>
  </SlideOver>;
}

function valuation(asset: Asset) {
  const { value, dominantCriteria } = calculateAssetValuation(asset.c, asset.i, asset.a);
  const labels = dominantCriteria.map((key) => names[key.toLowerCase() as keyof typeof names]);
  return <span className="valuation"><code>{value}</code> · {labels.join(" / ")}</span>;
}

function AssetEditor({ asset, close }: { asset: Asset; close: () => void }) {
  const { engagement, commit } = useAudit();
  const [draft, setDraft] = useState<Asset>(asset);
  const exists = [...engagement.primaryAssets, ...engagement.secondaryAssets].some((a) => a.id === draft.id);
  const inventory = draft.kind === "Essential" ? engagement.primaryAssets : engagement.secondaryAssets;
  const duplicate = inventory.some((item) => item.id !== draft.id && item.name.trim().toLowerCase() === draft.name.trim().toLowerCase());
  const needsParent = draft.kind === "Supporting" && !draft.primaryAssetIds.length;
  const critical = criteria.some((key) => draft[key] === 4);
  const blocked = !draft.name.trim() || duplicate || needsParent;
  return <SlideOver title={(exists ? "Edit " : "Add ") + (draft.kind === "Supporting" ? "supporting" : "primary") + " asset"}
    eyebrow={"Asset register / " + draft.id} close={close} compact>
    <form className="drawer-form" onSubmit={(e) => {
      e.preventDefault();
      if (blocked) return;
      commit({ type: "ASSET", asset: { ...draft, name: draft.name.trim() } });
      close();
    }}>
      <div className="drawer-scroll">
        <section className="form-section">
          <label>Asset name<input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
          {duplicate && <p className="amber">This asset already exists. Edit its links in the register.</p>}
          {draft.kind === "Supporting" && <>
            <label>Asset type<select value={draft.assetType}
              onChange={(e) => setDraft({ ...draft, assetType: assetTypes[e.target.selectedIndex] })}>
              {assetTypes.map((type) => <option key={type}>{type}</option>)}
            </select></label>
            <AssetLinks title="Linked primary processes" assets={engagement.primaryAssets} ids={draft.primaryAssetIds}
              change={(primaryAssetIds) => setDraft({ ...draft, primaryAssetIds })} />
            {needsParent && <p className="amber small">Select at least one primary process.</p>}
          </>}
        </section>
        <section className="form-section">
          <h3 className="row">CIA ratings<RubricPopover mode="assets" /></h3>
          <div className="fields triple">
            {criteria.map((field) => <label key={field}>{names[field]}
              <RatingSelect label={names[field]} value={draft[field]}
                onChange={(value) => setDraft({ ...draft, [field]: value, criticalJustification: draft.criticalJustification ?? "" })} />
            </label>)}
          </div>
          <div className="row wrap">Asset value {valuation(draft)}</div>
          <label>Critical justification<textarea rows={4} value={draft.criticalJustification ?? ""}
            onChange={(e) => setDraft({ ...draft, criticalJustification: e.target.value })} /></label>
          {critical && !draft.criticalJustification?.trim() &&
            <p className="row amber"><TriangleAlert size={16} />Explain the impact of each rating of 4.</p>}
        </section>
      </div>
      <SaveButtons close={close} label="Save asset" disabled={blocked} />
    </form>
  </SlideOver>;
}

function AssetRegister({ supporting, edit }: { supporting: boolean; edit: (asset: Asset) => void }) {
  const { engagement, violations } = useAudit();
  const assets = supporting ? engagement.secondaryAssets : engagement.primaryAssets;
  const noParent = supporting && !engagement.primaryAssets.length;
  const newAsset = () => {
    const prefix = supporting ? "S" : "P";
    const id = prefix + nextItemNumber(engagement, prefix);
    const base = { id, name: "", c: 1, i: 1, a: 1, criticalJustification: "" } as const;
    edit(supporting
      ? { ...base, kind: "Supporting", assetType: "Application", primaryAssetIds: [] }
      : { ...base, kind: "Essential" });
  };
  return <section className="panel asset-register">
    <div className="panel-top row spread wrap">
      <h2 className="row">{supporting ? <Boxes /> : <Workflow />}
        {supporting ? "Secondary / Supporting Assets" : "Primary / Essential Assets"}
        <RubricPopover mode="assets" />
      </h2>
      <button className="btn" disabled={noParent} onClick={newAsset}>
        <Plus />{supporting ? "Add supporting" : "Add primary"}
      </button>
    </div>
    <div className="table-scroll"><table>
      <thead><tr><th>ID</th><th>Asset</th>{supporting && <th>Parents</th>}
        <th>C</th><th>I</th><th>A</th><th>Value · dominant</th><th><span className="sr-only">Edit</span></th>
      </tr></thead>
      <tbody>{assets.map((asset) => (
        <tr key={asset.id}>
          <td><code className="violet">{asset.id}</code></td>
          <td><button className="risk-title" onClick={() => edit(asset)}>{asset.name}</button>
            {asset.kind === "Supporting" && <span className="category">{asset.assetType}</span>}</td>
          {asset.kind === "Supporting" && <td>
            <code title={engagement.primaryAssets.filter((p) => asset.primaryAssetIds.includes(p.id)).map((p) => p.name).join(", ")}>
              {asset.primaryAssetIds.join(" ")}
            </code>
          </td>}
          {criteria.map((key) => <td key={key}><code>{asset[key]}</code></td>)}
          <td>{valuation(asset)}
            {violations.some((v) => v.targetId === asset.id && v.ruleCode === "DEFEND_YOUR_4") &&
              <span title="Missing critical justification"><TriangleAlert className="inline amber ml-1" size={16} /></span>}
          </td>
          <td><button aria-label={"Edit " + asset.id} className="icon-btn" onClick={() => edit(asset)}><Pencil /></button></td>
        </tr>
      ))}</tbody>
    </table></div>
    {!assets.length && <p className="empty">{noParent ? "Add a primary process first." : "No assets recorded yet."}</p>}
  </section>;
}

export function Module1Assets() {
  const { engagement: { context } } = useAudit();
  const [editing, edit] = useState<"context" | Asset | null>(null);
  const close = () => edit(null);
  return <div className="assets-layout">
    <section className="panel context-card">
      <div className="panel-top row spread wrap">
        <h2 className="row"><Building2 />{context.name}</h2>
        <button className="btn" onClick={() => edit("context")}><Pencil />Edit context</button>
      </div>
      <div className="context-body">
        <div><h3 className="eyebrow">Scope</h3><p>{context.scope || "Define the engagement scope."}</p></div>
        <div><h3 className="eyebrow">Objective</h3><p>{context.objective || "Define the audit objective."}</p></div>
        <div className="stakeholders">{groups.map((key) => <div className="row" key={key}>
          <h3 className="capitalize">{key}</h3><div className="row wrap">
            {context.stakeholders[key].map((v) => <span key={v} className="tag">{v}</span>)}
            {!context.stakeholders[key].length && <span className="muted">—</span>}
          </div>
        </div>)}</div>
      </div>
    </section>
    <BlastRadiusGraph />
    <div className="asset-tables"><AssetRegister supporting={false} edit={edit} /><AssetRegister supporting edit={edit} /></div>
    {editing === "context" ? <ContextEditor close={close} /> : editing && <AssetEditor asset={editing} close={close} />}
  </div>;
}
