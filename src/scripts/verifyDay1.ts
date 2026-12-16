// Run from the repository root with npx tsx src/scripts/verifyDay1.ts
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { ANNEX_A } from "../data/annexA";
import {
  CLINIQUE_LES_JASMIN_DATASET as clinic,
  TEXSUD_ERP_DATASET as texSud,
} from "../data/demoDatasets";
import { lintEngagement } from "../lib/guardrails";
import { detectLocalOllama, draftLocalNarrative, getLocalAiStatus } from "../lib/localAi";
import {
  calculateAssetValuation, calculateEngagementKpis, calculateQuickWinPriority,
  calculateRiskDelta, evaluateKriStatus, evaluateSoDConflict, getQualitativeBand,
  getQuantitativeScore, scoreRating,
} from "../lib/scoring";
import { createEngagementState } from "../types/audit";
import type { EngagementState, GuardrailCode, KriMetric, Rating, RiskId, RiskScenario } from "../types/audit";

function riskById(state: EngagementState, id: RiskId): RiskScenario {
  const risk = state.risks.find((item) => item.id === id);
  assert.ok(risk, "Missing scenario " + id);
  return risk;
}

function daysBetween(start: string, end: string): number {
  // Use calendar dates, so a local midnight or daylight saving change cannot skew the count.
  return (Date.parse(end.slice(0, 10)) - Date.parse(start.slice(0, 10))) / 86_400_000;
}

test("CIA valuation preserves every dominant pillar and rejects invalid input", () => {
  assert.deepEqual(calculateAssetValuation(3, 4, 2), { value: 4, dominantCriteria: ["I"] });
  assert.deepEqual(calculateAssetValuation(4, 4, 3), { value: 4, dominantCriteria: ["C", "I"] });
  assert.deepEqual(calculateAssetValuation(2, 2, 2), { value: 2, dominantCriteria: ["C", "I", "A"] });
  assert.throws(() => calculateAssetValuation(0 as Rating, 4, 2), RangeError);
});

test("all 16 matrix intersections match the specified bands and products", () => {
  const byScore = new Map([
    [1, "Low"], [2, "Low"], [3, "Low"], [4, "Moderate"], [6, "Moderate"],
    [8, "High"], [9, "High"], [12, "Critical"], [16, "Critical"],
  ]);
  const scale = [1, 2, 3, 4] as const;
  for (const c of scale) for (const l of scale) {
    const score = c * l;
    assert.deepEqual(getQuantitativeScore(c, l), { score, band: byScore.get(score) });
    assert.equal(getQualitativeBand(c, l), byScore.get(score));
  }
  assert.throws(() => getQuantitativeScore(5 as Rating, 2), RangeError);
  assert.throws(() => getQualitativeBand(1, 2.5 as Rating), RangeError);
});

test("signed movement, effort weights and priority boundaries", () => {
  assert.deepEqual(calculateRiskDelta(12, 16), { delta: 4, percentChange: (4 / 12) * 100, direction: "escalated" });
  assert.deepEqual(calculateRiskDelta(12, 6), { delta: -6, percentChange: -50, direction: "mitigated" });
  assert.deepEqual(calculateRiskDelta(4, 4), { delta: 0, percentChange: 0, direction: "unchanged" });
  assert.throws(() => calculateRiskDelta(0, 12), RangeError);
  assert.deepEqual(calculateQuickWinPriority(6, 3, "Low"), { priority: 3, bucket: "Immediate Quick Win" });
  assert.deepEqual(calculateQuickWinPriority(12, 6, "Medium"), { priority: 3, bucket: "Immediate Quick Win" });
  assert.deepEqual(calculateQuickWinPriority(16, 4, "High"), { priority: 4, bucket: "High-Impact Project" });
  assert.deepEqual(calculateQuickWinPriority(8, 4, "Medium"), { priority: 2, bucket: "High-Impact Project" });
  assert.deepEqual(calculateQuickWinPriority(4, 4, "Low"), { priority: 0, bucket: "Transfer / Monitor" });
  assert.deepEqual(calculateQuickWinPriority(4, 6, "Medium"), { priority: -1, bucket: "Transfer / Monitor" });
});

test("SoD detects full, partial and segregated roles regardless of which powers are combined", () => {
  const [payroll, admin, accountant] = texSud.sodMatrix;
  assert.equal(evaluateSoDConflict(payroll), "3/3 Full Conflict (Critical)");
  assert.equal(evaluateSoDConflict(admin), "3/3 Full Conflict (Critical)");
  assert.equal(evaluateSoDConflict(accountant), "2/3 Partial Conflict (High)");
  assert.equal(evaluateSoDConflict({ ...admin, canModify: false }), "2/3 Partial Conflict (High)");
  assert.equal(evaluateSoDConflict({ ...admin, canCreate: false }), "2/3 Partial Conflict (High)");
  assert.equal(evaluateSoDConflict(clinic.sodMatrix[1]), "1/3 Segregated (OK)");
});

test("KRI threshold direction, safe-side 10% warnings, exact targets and zero tolerance", () => {
  const status = (operator: KriMetric["operator"], currentValue: number, threshold = 100) =>
    evaluateKriStatus({ ...clinic.kris[0], operator, currentValue, threshold });
  assert.equal(status(">", 101), "Breached");
  assert.equal(status(">", 100), "Warning");
  assert.equal(status(">", 90), "Warning");
  assert.equal(status(">", 89), "Controlled");
  assert.equal(status("<", 99), "Breached");
  assert.equal(status("<", 110), "Warning");
  assert.equal(status("<", 111), "Controlled");
  assert.equal(status("!=", 99), "Breached");
  assert.equal(status("!=", 100), "Controlled");
  assert.equal(status(">", 0, 0), "Controlled");
  assert.equal(status(">", 1, 0), "Breached");
  assert.throws(() => status(">", NaN), RangeError);
});

test("the supporting inventory rejects duplicate rows, dangling and missing links", () => {
  const state = structuredClone(clinic);
  state.secondaryAssets.push(state.secondaryAssets[0]);
  assert.throws(() => createEngagementState(state), /Duplicate supporting/);
  state.secondaryAssets.pop();
  for (const links of [[], ["P1", "P1"], ["unknown"]]) {
    state.secondaryAssets[0].primaryAssetIds = links;
    assert.throws(() => createEngagementState(state), /primary asset link/);
  }
});

test("both registers reconcile to the 11 expected score paths and four escalation tests", () => {
  const cases = [
    { state: clinic, scores: [[12, 12, 6], [12, 16, 6], [8, 8, 4], [9, 9, 4], [6, 9, 4]] },
    { state: texSud, scores: [[12, 16, 6], [9, 12, 4], [9, 9, 4], [8, 8, 4], [9, 9, 4], [6, 6, 3]] },
  ];
  assert.equal(Object.keys(ANNEX_A).length, 16);
  for (const { state, scores } of cases) {
    assert.equal(state.schemaVersion, 1);
    assert.equal(state.context.riskAppetite, 6);
    assert.equal(state.risks.length, scores.length);
    assert.equal(state.primaryAssets.length, 3);
    assert.equal(state.secondaryAssets.length, state === clinic ? 6 : 5);
    assert.equal(state.kris.length, 3);
    assert.deepEqual(lintEngagement(state), []);
    for (const record of [...state.kris, ...state.findings]) riskById(state, record.linkedRiskId);
    for (const [index, expected] of scores.entries()) {
      const risk = riskById(state, `R${index + 1}`);
      assert.deepEqual([risk.inherent, risk.postAudit, risk.targetResidual].map(scoreRating), expected);
      assert.ok(risk.linkedPrimaryAssetIds.every((id) => state.primaryAssets.some((a) => a.id === id)));
      assert.ok(risk.linkedSecondaryAssetIds.every((id) => state.secondaryAssets.some((a) => a.id === id)));
      assert.ok(risk.controls.every((item) => Object.hasOwn(ANNEX_A, item.annexAId)));
      if (expected[1] > expected[0]) {
        assert.ok(state.auditTrail.some((entry) =>
          entry.id === risk.postAudit.escalatedByTestId && entry.targetId === risk.id));
      } else {
        assert.equal(risk.postAudit.escalatedByTestId, undefined);
      }
    }
  }
});

test("clinic HR, access and November backup evidence reproduces all three KRIs", () => {
  const leavers = clinic.hrRoster.filter((person) => person.leftOn);
  const gaps = leavers.map((person) => {
    const login = clinic.systemAccess.find((row) => row.employeeId === person.employeeId)?.lastLogin;
    assert.ok(person.leftOn && login);
    return [person.name, daysBetween(person.leftOn, login)];
  });
  assert.deepEqual(gaps, [["H. Trabelsi", 78], ["S. Kallel", 9]]);
  const shared = clinic.systemAccess.filter((row) => row.active && row.accountType === "Shared");
  assert.ok(shared.some((row) => row.accountType === "Shared" && row.account === "ER_NURSE_SHARED" && row.userCount === 14));
  assert.ok(clinic.systemAccess.some((row) => row.account === "ADMIN_SIH" && row.accountType === "Unowned"));
  const nonItAdmins = clinic.systemAccess.filter((row) => row.active && row.role === "Administrator"
    && clinic.hrRoster.some((person) => person.employeeId === row.employeeId && person.department !== "IT"));
  const logs = clinic.backupLogs;
  assert.equal(logs.length, 30);
  assert.ok(logs.every((row, day) => !row.offsiteCopy && daysBetween("2026-11-01", row.date) === day));
  assert.deepEqual(logs.filter((row) => row.status === "Failed" && !row.investigated).map((row) => row.date),
    ["2026-11-08", "2026-11-09", "2026-11-22", "2026-11-23"]);
  const lastRestore = logs[29].lastRestoreTest;
  assert.ok(lastRestore);
  assert.equal(daysBetween(lastRestore, clinic.asOf), 420);
  assert.deepEqual(clinic.kris.map((kri) => kri.currentValue),
    [daysBetween(lastRestore, clinic.asOf), shared.length, nonItAdmins.length]);
});

test("TexSud RIB, IT access, EoS and role evidence reproduces all three KRIs", () => {
  assert.equal(texSud.ribChanges.length, 4);
  const unchecked = texSud.ribChanges.filter((row) => !row.verifiedBy);
  assert.equal(unchecked.length, 3);
  const creation = texSud.auditTrail.find((row) => row.targetId === "201");
  const newHire = unchecked.find((row) => row.employeeId === "201");
  assert.ok(creation && newHire);
  assert.equal(creation.timestamp.slice(0, 10), "2026-10-10");
  assert.equal(daysBetween(creation.timestamp, newHire.changedOn), 2);
  const editor = unchecked.find((row) => row.employeeId === "045")?.changedBy;
  const staffId = texSud.systemAccess.find((entry) => entry.account === editor)?.employeeId;
  assert.ok(texSud.hrRoster.some((row) => row.employeeId === staffId && row.department === "IT"));
  const unsupported = texSud.secondaryAssets.filter((row) => row.assetType === "Server" && row.name.includes("EoS"));
  const full = texSud.sodMatrix.filter((row) => evaluateSoDConflict(row) === "3/3 Full Conflict (Critical)");
  assert.deepEqual(texSud.kris.map((kri) => kri.currentValue), [unsupported.length, full.length, unchecked.length]);
});

test("KPIs use aggregate exposure and handle empty portfolios", () => {
  const common = { postAuditEscalations: 2, appetiteBreaches: 0, kriHealth: { Breached: 3, Warning: 0, Controlled: 0 } };
  assert.deepEqual(calculateEngagementKpis(clinic), {
    ...common, totalRisks: 5, averagePostAuditScore: 54 / 5, averageResidualScore: 24 / 5, percentReduction: (30 / 54) * 100,
  });
  assert.deepEqual(calculateEngagementKpis(texSud), {
    ...common, totalRisks: 6, averagePostAuditScore: 60 / 6, averageResidualScore: 25 / 6, percentReduction: (35 / 60) * 100,
  });
  assert.deepEqual(calculateEngagementKpis({ ...clinic, risks: [], kris: [] }), {
    totalRisks: 0, postAuditEscalations: 0, averagePostAuditScore: 0, averageResidualScore: 0,
    percentReduction: 0, appetiteBreaches: 0, kriHealth: { Breached: 0, Warning: 0, Controlled: 0 },
  });
});

// Isolate each rule on a known clean register. Additional or missing hits both fail the test.
function expectOnly(state: EngagementState, code: GuardrailCode, target: string, kind = "Risk") {
  const result = lintEngagement(state);
  assert.deepEqual(result.map((v) => [v.ruleCode, v.targetType, v.targetId]), [[code, kind, target]]);
  assert.ok(result[0].message.trim() && result[0].remediationHint.trim());
  assert.deepEqual(lintEngagement(state), result);
}

test("DEFEND_YOUR_4 covers primary and supporting assets and each lifecycle stage", () => {
  const state = structuredClone(clinic);
  const primary = state.primaryAssets[0];
  const secondary = state.secondaryAssets[2];
  primary.criticalJustification = "   ";
  expectOnly(state, "DEFEND_YOUR_4", primary.id, "PrimaryAsset");
  primary.criticalJustification = "Medication safety";
  secondary.criticalJustification = "";
  expectOnly(state, "DEFEND_YOUR_4", secondary.id, "SecondaryAsset");
  secondary.criticalJustification = "Only host";
  const risk = riskById(state, "R4");
  for (const stage of [risk.inherent, risk.postAudit, risk.targetResidual]) {
    for (const field of ["c", "l"] as const) {
      const saved = { ...stage };
      Object.assign(stage, { c: 1, l: 1, [field]: 4 });
      expectOnly(state, "DEFEND_YOUR_4", risk.id);
      Object.assign(stage, saved);
    }
  }
  assert.deepEqual(lintEngagement(state), []);
});

test("UNFOUNDED_LIKELIHOOD applies at 3 even if only the target reaches it", () => {
  const state = structuredClone(clinic);
  const risk = riskById(state, "R3");
  risk.likelihoodBasis.rationale = "  ";
  assert.deepEqual(lintEngagement(state), []);
  for (const stage of [risk.inherent, risk.postAudit, risk.targetResidual]) {
    stage.l = 3;
    expectOnly(state, "UNFOUNDED_LIKELIHOOD", risk.id);
    stage.l = 2;
  }
});

test("CIA_BLIND_SPOT detects ransomware omissions and missing integrity in access and fraud", () => {
  const state = structuredClone(clinic);
  const risk = riskById(state, "R1");
  for (const pillars of [["A"], ["A", "I"], ["A", "C"]] as const) {
    risk.impactedPillars = [...pillars];
    expectOnly(state, "CIA_BLIND_SPOT", risk.id);
  }
  risk.impactedPillars = ["C", "I", "A"];
  for (const id of ["R2", "R4"] as const) {
    riskById(state, id).impactedPillars = ["C"];
    expectOnly(state, "CIA_BLIND_SPOT", id);
    riskById(state, id).impactedPillars = ["I"];
  }
  assert.deepEqual(lintEngagement(state), []);
});

test("MISSING_DETECTIVE_CONTROL applies to both ransomware and fraud", () => {
  for (const id of ["R1", "R4"] as const) {
    const state = structuredClone(clinic);
    const risk = riskById(state, id);
    risk.controls = risk.controls.filter((item) => item.timelineType !== "Detective");
    expectOnly(state, "MISSING_DETECTIVE_CONTROL", id);
  }
});

test("UNTESTED_BACKUP_ILLUSION requires a linked test or KRI, including control-only backup scope", () => {
  const state = structuredClone(clinic);
  const risk = riskById(state, "R3");
  risk.controls = risk.controls.filter((item) => item.id !== "C33");
  assert.deepEqual(lintEngagement(state), []); // KRI K1 still monitors restore testing.
  state.kris[0].linkedRiskId = "R1";
  expectOnly(state, "UNTESTED_BACKUP_ILLUSION", "R3");
  state.kris[0].linkedRiskId = "R3";
  state.kris[0].name = "Successful backup jobs";
  expectOnly(state, "UNTESTED_BACKUP_ILLUSION", "R3");
  risk.controls[0].description = "Nightly backup without a restore test.";
  expectOnly(state, "UNTESTED_BACKUP_ILLUSION", "R3");
  state.kris[0].name = "Restore drill age";
  const other = riskById(state, "R5");
  other.controls.push({ ...risk.controls[0], id: "C53", description: "Replicate a nightly copy." });
  expectOnly(state, "UNTESTED_BACKUP_ILLUSION", "R5");
  other.controls.push({ ...risk.controls[0], id: "C54", description: "Test restoration monthly." });
  assert.deepEqual(lintEngagement(state), []);
});

test("TREATMENT_ACTION_MISMATCH requires a transfer action for both sharing strategies", () => {
  const state = structuredClone(clinic);
  const risk = riskById(state, "R5");
  for (const treatment of ["Share / Transfer", "Modify & Share"] as const) {
    risk.treatment = treatment;
    expectOnly(state, "TREATMENT_ACTION_MISMATCH", risk.id);
  }
  risk.controls[0].description = "No insurance in force.";
  expectOnly(state, "TREATMENT_ACTION_MISMATCH", risk.id);
  for (const description of ["Cyber insurance", "Outsourcing of support", "Contractual transfer of liability"]) {
    risk.controls[0].description = description;
    assert.deepEqual(lintEngagement(state), []);
  }
});

test("ASSET_COMPLETENESS checks scenario links, not the rest of the inventory", () => {
  for (const id of ["R1", "R3"] as const) {
    const state = structuredClone(clinic);
    const risk = riskById(state, id);
    risk.linkedSecondaryAssetIds = ["S1", "S5"];
    expectOnly(state, "ASSET_COMPLETENESS", id);
    for (const link of ["S2", "S3"]) {
      risk.linkedSecondaryAssetIds = ["S1", link];
      assert.deepEqual(lintEngagement(state), []);
    }
  }
});

test("APPETITE_BREACH distinguishes a signed exception from a change in exposure", () => {
  const state = structuredClone(clinic);
  const risk = riskById(state, "R1");
  assert.equal(scoreRating(risk.targetResidual), state.context.riskAppetite);
  risk.targetResidual = { c: 3, l: 3 };
  risk.appetiteSignOff = " ";
  expectOnly(state, "APPETITE_BREACH", "R1");
  risk.appetiteSignOff = "Risk Committee approval RC-07";
  assert.deepEqual(lintEngagement(state), []);
  assert.equal(calculateEngagementKpis(state).appetiteBreaches, 1);
});

test("independent violations accumulate with stable IDs and no mutation", () => {
  const state = structuredClone(texSud);
  const risk = riskById(state, "R1");
  risk.controls = [];
  risk.impactedPillars = ["A"];
  risk.criticalJustification = "";
  const before = structuredClone(state);
  const issues = lintEngagement(state);
  assert.equal(issues.length, 3);
  assert.equal(new Set(issues.map((v) => v.id)).size, 3);
  assert.deepEqual(lintEngagement(state), issues);
  calculateEngagementKpis(state);
  assert.deepEqual(state, before);
});

const offline = { mode: "Air-Gapped Deterministic Mode", available: false, model: null };
const summary = "Management approved the recovery plan.";

// Exercise browser routing even in CI where the Node process may itself run on Vercel.
function mockBrowser(t: TestContext, hostname = "localhost") {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location: { hostname } } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  });
}

test("live discovery returns a valid status without requiring a running Ollama service", async (t) => {
  const status = await getLocalAiStatus();
  if (status.available) assert.ok(status.model.trim());
  else assert.deepEqual(status, offline);
  t.diagnostic(status.mode + (status.available ? " — " + status.model : ""));
});

test("network failures, bad JSON, empty tags and remote models preserve the approved text", async (t) => {
  mockBrowser(t);
  let reply: () => Response = () => { throw new TypeError("Offline"); };
  t.mock.method(globalThis, "fetch", async () => reply());
  assert.deepEqual(await getLocalAiStatus(), offline);
  assert.equal(await draftLocalNarrative(summary), summary);
  for (const response of [
    new Response(null, { status: 503 }), new Response("bad JSON"), Response.json({}),
    Response.json({ models: [] }),
    Response.json({ models: [null, {}, { name: " " }, { name: "qwen:cloud" }, { name: "alias", remote_host: "remote" }] }),
  ]) {
    reply = () => response;
    assert.equal(await detectLocalOllama(), null);
  }
});

test("discovery aborts a stalled request with the 1500 ms signal", async (t) => {
  mockBrowser(t);
  let aborted = false;
  t.mock.method(globalThis, "fetch", (_input: unknown, init: RequestInit) =>
    new Promise<Response>((_, reject) => {
      const deadline = setTimeout(() => reject(new Error("Signal did not abort")), 3_000);
      init.signal?.addEventListener("abort", () => {
        clearTimeout(deadline);
        aborted = true;
        reject(new Error("Timeout"));
      }, { once: true });
    }));
  assert.deepEqual(await getLocalAiStatus(), offline);
  assert.equal(aborted, true);
});

test("a hosted browser page never contacts the visitor's localhost", async (t) => {
  mockBrowser(t, "preview.example.vercel.app");
  const fetchMock = t.mock.method(globalThis, "fetch", async () => Response.json({ models: [] }));
  assert.deepEqual(await getLocalAiStatus(), offline);
  assert.equal(await draftLocalNarrative(summary), summary);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("a Vercel server skips discovery entirely", async (t) => {
  const previous = process.env.VERCEL;
  const fetchMock = t.mock.method(globalThis, "fetch", async () => Response.json({ models: [] }));
  try {
    process.env.VERCEL = "1";
    assert.deepEqual(await getLocalAiStatus(), offline);
    assert.equal(await draftLocalNarrative(summary), summary);
    assert.equal(fetchMock.mock.callCount(), 0);
  } finally {
    if (previous === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previous;
  }
});

test("first local Qwen wins, otherwise the first local model. Only narrative text is posted", async (t) => {
  mockBrowser(t);
  const requests: { url: string; init: RequestInit }[] = [];
  const preferred = "team/QwEn-local";
  let names = ["other", preferred, "qwen-alternative"];
  let generation = "Management has approved the recovery plan.";
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    return url.endsWith("/tags")
      ? Response.json({ models: names.map((name) => ({ name })) })
      : Response.json({ response: generation, done: true });
  });
  assert.deepEqual(await getLocalAiStatus(), { mode: "Local Ollama", available: true, model: preferred });
  assert.equal(await draftLocalNarrative(summary), generation);
  const last = requests.at(-1);
  assert.ok(last);
  assert.equal(requests[0].url, "http://localhost:11434/api/tags");
  assert.equal(last.url, "http://localhost:11434/api/generate");
  assert.equal(last.init.method, "POST");
  assert.equal(last.init.redirect, "error");
  const body = JSON.parse(String(last.init.body));
  assert.equal(body.model, preferred);
  assert.equal(body.prompt, summary);
  assert.equal(body.stream, false);
  assert.deepEqual(Object.keys(body).sort(), ["model", "prompt", "stream", "system"]);
  names = ["other", "alternate"];
  assert.equal(await detectLocalOllama(), "other");
  generation = "   ";
  assert.equal(await draftLocalNarrative(summary), summary);
});

test("narrative formatting cannot replace, drop or introduce numeric audit figures", async (t) => {
  mockBrowser(t);
  const approved = "Exposure went from 12 to 6, a 50% reduction.";
  let response = "";
  t.mock.method(globalThis, "fetch", async (url: string) => url.endsWith("/tags")
    ? Response.json({ models: [{ name: "local" }] })
    : Response.json({ response, done: true }));
  for (response of ["Risk is 2.", "Exposure decreased.", "12 to 6, down 50%. 3 issues remain."]) {
    assert.equal(await draftLocalNarrative(approved), approved);
  }
  response = "Exposure declined from 12 to 6 (50%).";
  assert.equal(await draftLocalNarrative(approved), response);
});
