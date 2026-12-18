import { useRef, useState } from "react";
import { CheckCircle2, ChevronDown, Plus, Search, Trash2, TriangleAlert } from "lucide-react";
import { nextItemNumber, useAudit } from "@/store/auditStore";
import { ANNEX_A } from "@/data/annexA";
import { lintEngagement } from "@/lib/guardrails";
import { getQuantitativeScore } from "@/lib/scoring";
import type {
  AnnexAId, ControlItem, Effort, Pillar, RiskCategory, RiskScenario, TimelineType, Treatment,
} from "@/types/audit";
import { SlideOver } from "./AuditTrailDrawer";
import { AssetLinks, regulations, toggle } from "./Module1Assets";
import { RatingSelect, RubricPopover } from "./RubricPopover";

const categories: RiskCategory[] = ["Ransomware", "Unauthorized Access", "Fraud / SoD", "Physical / Backup", "Obsolescence", "Human Dependency"];
const treatments: Treatment[] = ["Reduce / Modify", "Share / Transfer", "Modify & Share", "Avoid", "Retain / Accept"];
const efforts: Effort[] = ["Low", "Medium", "High"];
const timelines: TimelineType[] = ["Preventive", "Detective", "Corrective"];
const pillars: Record<Pillar, string> = { C: "Confidentiality", I: "Integrity", A: "Availability" };
const stages = [
  ["inherent", "Initial inherent"], ["postAudit", "Post-audit actual"], ["targetResidual", "Target residual"],
] as const;
const annexIds = Object.keys(ANNEX_A) as AnnexAId[];

function createRisk(index: number): RiskScenario {
  return {
    id: `R${index}`, title: "", category: "Unauthorized Access", linkedPrimaryAssetIds: [],
    linkedSecondaryAssetIds: [], threatSource: "", vulnerability: "", impactedPillars: [],
    inherent: { c: 1, l: 1 }, postAudit: { c: 1, l: 1 }, targetResidual: { c: 1, l: 1 },
    likelihoodBasis: { type: "Process Frequency", rationale: "" },
    treatment: "Reduce / Modify", controls: [], effort: "Medium", owner: "",
  };
}

function Choice<T extends string>({ label, value, options, change }: {
  label: string; value: T; options: readonly T[]; change: (v: T) => void;
}) {
  return <label>{label}<select aria-label={label} value={value} onChange={(e) => change(options[e.target.selectedIndex])}>
    {options.map((option) => <option key={option}>{option}</option>)}
  </select></label>;
}

function AnnexPicker({ choose, current }: { choose: (id: AnnexAId) => void; current?: AnnexAId }) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const items = annexIds.filter((id) => [id, ANNEX_A[id].title, ANNEX_A[id].domain].join(" ")
    .toLowerCase().includes(term.trim().toLowerCase()));
  function select(id: AnnexAId) {
    choose(id);
    setTerm("");
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  return (
    <div className="annex-picker" onBlur={(e) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
    }} onKeyDown={(e) => {
      if (open && e.key === "Escape") { e.preventDefault(); setOpen(false); trigger.current?.focus(); }
    }}>
      <button ref={trigger} type="button" className="btn" aria-expanded={open}
        onClick={() => { setOpen(!open); setTerm(""); }}>
        {current ? <><code>{current}</code>{ANNEX_A[current].title}<ChevronDown className="ml-auto" /></>
          : <><Plus />Add control</>}
      </button>
      {open && <div className="annex-options popup" ref={(node) => {
        if (node) node.scrollIntoView({ block: "nearest" });
      }}>
        <label className="search row"><Search size={16} />
          <input autoFocus aria-label="Search Annex A" value={term} placeholder="Search by ID, title or domain"
            onChange={(e) => setTerm(e.target.value)} onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); if (items[0]) select(items[0]); }
              if (e.key === "ArrowDown") { e.preventDefault(); e.currentTarget.parentElement?.nextElementSibling?.querySelector("button")?.focus(); }
            }} />
        </label>
        <div>{items.map((id) => <button type="button" key={id} onClick={() => select(id)}>
          <code>{id}</code>{ANNEX_A[id].title}
        </button>)}
          {!items.length && <p className="muted small">No matching controls.</p>}
        </div>
      </div>}
    </div>
  );
}

function ControlEditor({ control, change, remove }: {
  control: ControlItem; change: (control: ControlItem) => void; remove: () => void;
}) {
  const patch = (fields: Partial<ControlItem>) => change({ ...control, ...fields });
  return (
    <fieldset className="control-edit">
      <div className="row spread"><code className="violet">{control.id}</code>
        <button type="button" className="icon-btn remove" aria-label={"Remove control " + control.id}
          onClick={remove}><Trash2 /></button></div>
      <AnnexPicker current={control.annexAId} choose={(id) => patch({
        annexAId: id, timelineType: ANNEX_A[id].timelineType,
        description: control.description === ANNEX_A[control.annexAId].title ? ANNEX_A[id].title : control.description,
      })} />
      <label>Description<textarea required value={control.description} rows={2}
        onChange={(e) => patch({ description: e.target.value })} /></label>
      <div className="fields">
        <Choice label="Timeline type" value={control.timelineType} options={timelines} change={(timelineType) => patch({ timelineType })} />
        <Choice label="Status" value={control.status} options={["Planned", "Active"] as const} change={(status) => patch({ status })} />
      </div>
      <div className="field-label">Regulatory tags</div>
      <div className="choice-row">{regulations.map((tag) => <button key={tag} type="button"
        aria-pressed={control.regulatoryTags.includes(tag)}
        onClick={() => patch({ regulatoryTags: toggle(control.regulatoryTags, tag) })}>{tag}</button>)}</div>
    </fieldset>
  );
}

export function RiskDrawer({ original, close, onSaved }: {
  original?: RiskScenario; close: () => void; onSaved: () => void;
}) {
  const { engagement, commit } = useAudit();
  const [risk, setRisk] = useState(() => original ?? createRisk(nextItemNumber(engagement, "R")));
  const alerts = useRef<HTMLElement>(null);
  const controlEnd = useRef<HTMLDivElement>(null);
  const serial = useRef(0);
  const patch = (fields: Partial<RiskScenario>) => setRisk((prev) => ({ ...prev, ...fields }));

  // AUDIT RULE: Lint the draft against its real inventory and KRIs without logging keystrokes.
  const issues = lintEngagement({ ...engagement, risks: [risk] })
    .filter((v) => v.targetType === "Risk" && v.targetId === risk.id);
  const critical = stages.some(([key]) => risk[key].c === 4 || risk[key].l === 4);
  function addControl(id: AnnexAId) {
    const used = new Set([...engagement.risks.flatMap((r) => r.controls), ...risk.controls].map((c) => c.id));
    for (const entry of engagement.auditTrail) used.add(entry.targetId);
    let controlId: string;
    do { controlId = risk.id + "-C" + ++serial.current; } while (used.has(controlId));
    const item: ControlItem = {
      id: controlId, annexAId: id, description: ANNEX_A[id].title, timelineType: ANNEX_A[id].timelineType,
      regulatoryTags: [], status: "Planned",
    };
    patch({ controls: [...risk.controls, item] });
    requestAnimationFrame(() => controlEnd.current?.scrollIntoView({ block: "nearest" }));
  }

  return (
    <SlideOver eyebrow={"Risk register / " + risk.id} title={original ? "Edit risk" : "New risk"} close={close}>
      <form className="drawer-form" onSubmit={(e) => {
        e.preventDefault();
        if (!risk.title.trim()) return;
        commit({ type: "RISK", risk: { ...risk, title: risk.title.trim() } });
        onSaved();
      }}>
        <div className="drawer-scroll">
          <section className="form-section">
            <h3>Risk scenario</h3>
            <label>Title<input value={risk.title} required pattern=".*\S.*" placeholder="Describe the risk event"
              onChange={(e) => patch({ title: e.target.value })} /></label>
            <div className="fields">
              <Choice label="Category" value={risk.category} options={categories} change={(category) => patch({ category })} />
              <label>Owner<input value={risk.owner} placeholder="Accountable role" onChange={(e) => patch({ owner: e.target.value })} /></label>
              <label>Threat source<textarea rows={3} value={risk.threatSource} onChange={(e) => patch({ threatSource: e.target.value })} /></label>
              <label>Vulnerability<textarea rows={3} value={risk.vulnerability} onChange={(e) => patch({ vulnerability: e.target.value })} /></label>
            </div>
            <AssetLinks title="Primary assets" assets={engagement.primaryAssets} ids={risk.linkedPrimaryAssetIds}
              change={(ids) => patch({ linkedPrimaryAssetIds: ids })} />
            <AssetLinks title="Supporting assets" assets={engagement.secondaryAssets} ids={risk.linkedSecondaryAssetIds}
              change={(ids) => patch({ linkedSecondaryAssetIds: ids })} />
            <fieldset><legend>Impacted pillars</legend>
              <div className="choice-row">{(Object.keys(pillars) as Pillar[]).map((key) =>
                <label className="choice" key={key}>
                  <input type="checkbox" checked={risk.impactedPillars.includes(key)}
                    onChange={() => patch({ impactedPillars: toggle(risk.impactedPillars, key) })} />
                  {pillars[key]}
                </label>)}</div>
            </fieldset>
          </section>
          <section className="form-section">
            <h3 className="row">Lifecycle ratings<RubricPopover mode="risks" /></h3>
            <div className="ratings-grid">
              <div className="muted small">Stage</div><div>Consequence</div><div>Likelihood</div><div>Score</div>
              {stages.map(([key, name]) => {
                const { score, band } = getQuantitativeScore(risk[key].c, risk[key].l);
                return <div className="rating-row" key={key}>
                  <span>{name}</span>
                  <RatingSelect label={name + " consequence"} value={risk[key].c}
                    onChange={(c) => patch({ [key]: { ...risk[key], c } })} />
                  <RatingSelect label={name + " likelihood"} value={risk[key].l}
                    onChange={(l) => patch({ [key]: { ...risk[key], l } })} />
                  <span className={"score " + band}>{score}</span>
                </div>;
              })}
            </div>
            {risk.postAudit.escalatedByTestId && <span className="muted small">Audit evidence · <code>{risk.postAudit.escalatedByTestId}</code></span>}
            <Choice label="Likelihood grounding" value={risk.likelihoodBasis.type}
              options={["Incident History", "Process Frequency"] as const}
              change={(type) => patch({ likelihoodBasis: { ...risk.likelihoodBasis, type } })} />
            <label>Rationale<input value={risk.likelihoodBasis.rationale} placeholder="Cite observed frequency or incidents"
              onChange={(e) => patch({ likelihoodBasis: { ...risk.likelihoodBasis, rationale: e.target.value } })} /></label>
            <label>Defend your 4 {critical && <span className="amber">· Justification required</span>}
              <textarea rows={2} value={risk.criticalJustification ?? ""} onChange={(e) => patch({ criticalJustification: e.target.value })} />
            </label>
          </section>
          <section className="form-section">
            <h3>Treatment plan</h3>
            <div className="fields">
              <Choice label="Treatment" value={risk.treatment} options={treatments} change={(treatment) => patch({ treatment })} />
              <Choice label="Effort" value={risk.effort} options={efforts} change={(effort) => patch({ effort })} />
            </div>
            <label>Appetite sign-off<input value={risk.appetiteSignOff ?? ""} placeholder="Approver, date and acceptance reference"
              onChange={(e) => patch({ appetiteSignOff: e.target.value })} /></label>
          </section>
          <section className="form-section">
            <div className="row spread wrap">
              <div><h3>Defense in depth</h3><span className="muted small">ISO/IEC 27001:2022 Annex A</span></div>
              <AnnexPicker choose={addControl} />
            </div>
            {risk.controls.map((control, index) => <ControlEditor key={control.id} control={control}
              change={(value) => patch({ controls: risk.controls.map((c, i) => i === index ? value : c) })}
              remove={() => patch({ controls: risk.controls.filter((c) => c.id !== control.id) })} />)}
            {!risk.controls.length && <p className="muted small">No controls linked to this risk.</p>}
            <div ref={controlEnd} />
          </section>
          <section className="form-section" ref={alerts} aria-live="polite">
            <h3>Guardrail alerts</h3>
            {issues.map((issue) => <div key={issue.id} className="issue">
              <code className={issue.severity === "Error" ? "rose" : "amber"}>{issue.ruleCode}</code>
              <p>{issue.message}</p><small>{issue.remediationHint}</small>
            </div>)}
            {!issues.length && <span className="green row"><CheckCircle2 size={16} />No open guardrails for {risk.id}.</span>}
          </section>
        </div>
        <footer className="drawer-foot row">
          <button type="button" className={"row mr-auto small " + (issues.length ? "amber" : "green")}
            onClick={() => alerts.current?.scrollIntoView({ block: "start" })}>
            {issues.length ? <TriangleAlert size={15} /> : <CheckCircle2 size={15} />}
            <span className="mono">{issues.length}</span> {issues.length === 1 ? "alert" : "alerts"}
          </button>
          <button type="button" className="btn" onClick={close}>Cancel</button>
          <button type="submit" className="btn primary" disabled={!risk.title.trim()}>Save risk</button>
        </footer>
      </form>
    </SlideOver>
  );
}
