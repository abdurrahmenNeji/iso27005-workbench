"use client";

import {
  createContext, useCallback, useContext, useEffect, useMemo, useReducer, type ReactNode,
} from "react";
import { CLINIQUE_LES_JASMIN_DATASET, TEXSUD_ERP_DATASET } from "@/data/demoDatasets";
import { ANNEX_A } from "@/data/annexA";
import { calculateAssetValuation, calculateEngagementKpis, scoreRating } from "@/lib/scoring";
import { lintEngagement as runGuardrails } from "@/lib/guardrails";
import {
  createEngagementContext, createEngagementState, type Asset, type AuditTrailEntry,
  type EngagementContext, type EngagementState, type RiskAppetite, type RiskScenario,
} from "@/types/audit";

export const engagements = {
  clinic: { label: "Clinique Les Jasmins", industry: "Healthcare SIH" },
  texsud: { label: "TexSud SA", industry: "Textile Export ERP" },
  blank: { label: "Blank Engagement", industry: "Custom scope" },
} as const;

type Key = keyof typeof engagements;
const defaults: Record<Key, EngagementState> = {
  clinic: CLINIQUE_LES_JASMIN_DATASET,
  texsud: TEXSUD_ERP_DATASET,
  blank: createEngagementState({
    schemaVersion: 1, asOf: "",
    context: createEngagementContext({
      id: "CUSTOM", name: engagements.blank.label, industry: "", scope: "", objective: "",
      stakeholders: { internal: [], external: [], regulators: [] },
    }),
    primaryAssets: [], secondaryAssets: [], risks: [], hrRoster: [], systemAccess: [],
    backupLogs: [], ribChanges: [], findings: [], sodMatrix: [], kris: [], auditTrail: [],
  }),
};

const VERSION = defaults.clinic.schemaVersion;
const STORAGE_KEY = "iso27005-workbench:v" + VERSION;
const LIMIT = 20;

type Mutation =
  | { type: "SWITCH"; key: Key }
  | { type: "APPETITE"; value: RiskAppetite }
  | { type: "CONTEXT"; context: EngagementContext }
  | { type: "ASSET"; asset: Asset }
  | { type: "RISK"; risk: RiskScenario }
  | { type: "RESET" }
  | { type: "UNDO" | "REDO" };

type RecordDetails = Pick<AuditTrailEntry, "action" | "targetId" | "details">;
type Workspace = { active: Key; documents: Record<Key, EngagementState> };
type Step = { key: Key; version: EngagementState; summary: RecordDetails };
type State = Workspace & {
  past: Step[]; future: Step[]; ready: boolean; storageWarning: string;
};
type Action =
  | { type: "RESTORE"; workspace?: Workspace; warning?: string }
  | { type: "STORAGE_ERROR" }
  | { type: "COMMIT"; change: Mutation; id: string; timestamp: string };

const initial: State = {
  active: "clinic", documents: defaults, ready: false, past: [], future: [], storageWarning: "",
};

export function nextItemNumber(engagement: EngagementState, prefix: "R" | "P" | "S") {
  // AUDIT RULE: A previously logged ID must not identify a different item after undo or reset.
  const ids = [...engagement.risks, ...engagement.primaryAssets, ...engagement.secondaryAssets].map((item) => item.id);
  const targets = engagement.auditTrail.map((entry) => entry.targetId);
  const pattern = new RegExp("^" + prefix + "(\\d+)$");
  return [...ids, ...targets].reduce((max, id) => Math.max(max, Number(pattern.exec(id)?.[1] ?? 0)), 0) + 1;
}

function upsert<T extends { id: string }>(items: T[], value: T): T[] {
  return items.some((item) => item.id === value.id)
    ? items.map((item) => item.id === value.id ? value : item)
    : [...items, value];
}

function changedFields<T extends object>(prior: T, next: T) {
  return (Object.keys(next) as (keyof T)[])
    .filter((key) => JSON.stringify(prior[key]) !== JSON.stringify(next[key]))
    .map((key) => String(key).replace(/([A-Z])/g, " $1").toLowerCase()).join(", ");
}

function riskRecords(prior: RiskScenario | undefined, risk: RiskScenario): RecordDetails[] {
  const path = (r: RiskScenario) => [r.inherent, r.postAudit, r.targetResidual].map(scoreRating).join(" → ");
  const records: RecordDetails[] = [{
    action: prior ? "Risk updated" : "Risk created", targetId: risk.id,
    details: risk.title + " · " + (prior ? changedFields(prior, risk) + ". " : "") +
      (prior && path(prior) !== path(risk) ? "Previously " + path(prior) + ". " : "") +
      "Score path " + path(risk) + ".",
  }];
  const before = prior?.controls ?? [];
  for (const item of risk.controls) {
    const old = before.find((control) => control.id === item.id);
    const fields = old && changedFields(old, item);
    if (!old || fields) records.push({
      action: old ? "Control updated" : "Control added", targetId: item.id,
      details: [risk.id, item.annexAId, item.status, item.timelineType, fields].filter(Boolean).join(" · "),
    });
  }
  for (const old of before) {
    if (!risk.controls.some((item) => item.id === old.id)) {
      records.push({ action: "Control removed", targetId: old.id, details: risk.id + " · " + old.annexAId });
    }
  }
  return records;
}

function push(stack: Step[], step: Step) {
  return [...stack.slice(1 - LIMIT), step];
}

function reducer(state: State, event: Action): State {
  if (event.type === "RESTORE") {
    return state.ready ? state : { ...state, ...event.workspace, ready: true, storageWarning: event.warning ?? "" };
  }
  if (event.type === "STORAGE_ERROR") {
    return { ...state, storageWarning: "Storage unavailable. Changes are kept in this tab only." };
  }
  if (!state.ready) return state;

  const change = event.change;
  const current = state.documents[state.active];
  let key = state.active;
  let next = current;
  let records: RecordDetails[];
  let past = state.past;
  let future = state.future;
  switch (change.type) {
    case "UNDO":
    case "REDO": {
      const undo = change.type === "UNDO";
      const step = (undo ? past : future).at(-1);
      if (!step) return state;
      const inverse = { key: state.active, version: current, summary: step.summary };
      past = undo ? past.slice(0, -1) : push(past, inverse);
      future = undo ? push(future, inverse) : future.slice(0, -1);
      key = step.key;
      next = step.version;
      records = [{
        action: undo ? "Undo" : "Redo", targetId: step.summary.targetId,
        details: step.summary.action + " · " + step.summary.details,
      }];
      break;
    }
    case "SWITCH":
      if (change.key === key) return state;
      key = change.key;
      next = state.documents[key];
      records = [{
        action: "Engagement switched", targetId: next.context.id,
        details: engagements[state.active].label + " → " + engagements[key].label,
      }];
      break;
    case "RESET":
      next = defaults[key];
      records = [{ action: "Defaults restored", targetId: next.context.id, details: engagements[key].label }];
      break;
    case "APPETITE":
      if (current.context.riskAppetite === change.value) return state;
      next = { ...current, context: { ...current.context, riskAppetite: change.value } };
      records = [{ action: "Risk appetite changed", targetId: current.context.id,
        details: current.context.riskAppetite + " → " + change.value + " on the 16-point scale." }];
      break;
    case "CONTEXT": {
      const fields = changedFields(current.context, change.context);
      if (!fields) return state;
      next = { ...current, context: change.context };
      records = [{ action: "Context updated", targetId: current.context.id, details: "Updated " + fields + "." }];
      break;
    }
    case "ASSET": {
      const asset = change.asset;
      const prior = [...current.primaryAssets, ...current.secondaryAssets].find((a) => a.id === asset.id);
      const fields = prior && changedFields(prior, asset);
      if (prior && !fields) return state;
      next = createEngagementState(asset.kind === "Essential"
        ? { ...current, primaryAssets: upsert(current.primaryAssets, asset) }
        : { ...current, secondaryAssets: upsert(current.secondaryAssets, asset) });
      records = [{ action: prior ? "Asset updated" : "Asset added", targetId: asset.id,
        details: [asset.name, fields, "CIA " + [asset.c, asset.i, asset.a].join("/")].filter(Boolean).join(" · ") }];
      break;
    }
    case "RISK": {
      const prior = current.risks.find((r) => r.id === change.risk.id);
      if (prior && !changedFields(prior, change.risk)) return state;
      next = { ...current, risks: upsert(current.risks, change.risk) };
      records = riskRecords(prior, change.risk);
      break;
    }
  }

  // UI ARCHITECTURE: One saved form is one history step even if several controls changed.
  if (change.type !== "UNDO" && change.type !== "REDO") {
    past = push(past, { key: state.active, version: current, summary: records[0] });
    future = [];
  }
  // AUDIT RULE: Restore business data only. Undo, redo and reset append to the live trail.
  const entries = records.map((record, index): AuditTrailEntry => ({
    ...record, id: event.id + "-" + index, timestamp: event.timestamp, actor: "Local auditor",
  }));
  const auditTrail = [...state.documents[key].auditTrail, ...entries];
  return { ...state, active: key, past, future,
    documents: { ...state.documents, [key]: { ...next, auditTrail } } };
}

function readWorkspace(): Workspace | undefined {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return;
  const saved = JSON.parse(raw);
  if (saved.schemaVersion !== VERSION || !Object.hasOwn(engagements, saved.active)) throw Error("Version");
  for (const key of Object.keys(defaults) as Key[]) {
    const doc: EngagementState = saved.documents[key];
    const context = doc.context;
    if (doc.schemaVersion !== VERSION || context.id !== defaults[key].context.id
        || !Number.isInteger(context.riskAppetite) || context.riskAppetite < 1 || context.riskAppetite > 16
        || ![doc.auditTrail, doc.primaryAssets, doc.secondaryAssets, doc.risks, doc.kris,
          context.stakeholders.internal, context.stakeholders.external, context.stakeholders.regulators].every(Array.isArray)) {
      throw Error("Invalid engagement");
    }
    createEngagementState(doc);
    for (const asset of [...doc.primaryAssets, ...doc.secondaryAssets]) {
      if (typeof asset.name !== "string") throw Error("Invalid asset");
      calculateAssetValuation(asset.c, asset.i, asset.a);
    }
    for (const risk of doc.risks) {
      if (!/^R\d+$/.test(risk.id) || ![risk.owner, risk.title, risk.category].every((field) => typeof field === "string")
        || ![risk.linkedPrimaryAssetIds, risk.linkedSecondaryAssetIds, risk.controls, risk.impactedPillars].every(Array.isArray)
        || !risk.likelihoodBasis || risk.controls.some((c) => !Object.hasOwn(ANNEX_A, c.annexAId) || !Array.isArray(c.regulatoryTags))) {
        throw Error("Invalid risk");
      }
    }
    if (doc.auditTrail.some((entry) => !Number.isFinite(Date.parse(entry.timestamp)))) throw Error("Invalid audit date");
    calculateEngagementKpis(doc);
    runGuardrails(doc);
  }
  return { active: saved.active, documents: saved.documents };
}

type Store = {
  engagement: EngagementState; active: Key; canUndo: boolean; canRedo: boolean;
  storageWarning: string; ready: boolean; commit: (change: Mutation) => void;
  violations: ReturnType<typeof runGuardrails>;
};
const AuditContext = createContext<Store | null>(null);

export function AuditStoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initial);
  const { active, documents, ready, storageWarning } = state;
  const engagement = documents[active];

  useEffect(() => {
    // UI ARCHITECTURE: Use identical initial HTML on server and client. Read before any write.
    try {
      dispatch({ type: "RESTORE", workspace: readWorkspace() });
    } catch {
      dispatch({ type: "RESTORE", warning: "Could not load browser data. This tab is using temporary defaults." });
    }
  }, []);
  useEffect(() => {
    if (!ready || storageWarning) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: VERSION, active, documents }));
    } catch {
      dispatch({ type: "STORAGE_ERROR" });
    }
  }, [ready, storageWarning, active, documents]);

  const commit = useCallback((change: Mutation) => {
    // UI ARCHITECTURE: Keep the reducer deterministic under React Strict Mode replays.
    const timestamp = new Date().toISOString();
    const id = crypto.randomUUID?.() ?? timestamp + "-" + performance.now();
    dispatch({ type: "COMMIT", change, timestamp, id });
  }, []);
  const violations = useMemo(() => runGuardrails(engagement), [engagement]);
  return (
    <AuditContext.Provider value={{
      active, engagement, commit, violations, ready, storageWarning,
      canUndo: state.past.length > 0, canRedo: state.future.length > 0,
    }}>
      {children}
    </AuditContext.Provider>
  );
}

export function useAudit() {
  const store = useContext(AuditContext);
  if (!store) throw Error("Missing AuditStoreProvider");
  return store;
}
