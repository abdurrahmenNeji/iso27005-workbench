import type {
  Effort, EngagementState, KriMetric, Pillar, Rating, RiskRating, SoDEntry,
} from "../types/audit";

export type RiskBand = "Low" | "Moderate" | "High" | "Critical";
export type KriStatus = "Breached" | "Warning" | "Controlled";
export type QuickWinBucket = "Immediate Quick Win" | "High-Impact Project" | "Transfer / Monitor";

function assertRating(value: number): asserts value is Rating {
  if (!Number.isInteger(value) || value < 1 || value > 4) {
    throw new RangeError("Ratings must be integers from 1 to 4.");
  }
}

function assertScore(score: number) {
  if (!Number.isInteger(score) || score < 1 || score > 16) {
    throw new RangeError("Scores must be integers from 1 to 16.");
  }
}

export function calculateAssetValuation(c: Rating, i: Rating, a: Rating) {
  // AUDIT RULE: Averaging would hide a critical dependency. Keep every tied driver.
  const ratings = { C: c, I: i, A: a };
  const pillars: Pillar[] = ["C", "I", "A"];
  [c, i, a].forEach(assertRating);
  const value = Math.max(c, i, a) as Rating;
  return { value, dominantCriteria: pillars.filter((pillar) => ratings[pillar] === value) };
}

export function getQuantitativeScore(c: Rating, l: Rating): { score: number; band: RiskBand } {
  // AUDIT RULE: Only valid consequence and likelihood pairs can generate a risk band.
  assertRating(c);
  assertRating(l);
  const score = c * l;
  const band = score <= 3 ? "Low" : score <= 6 ? "Moderate" : score <= 9 ? "High" : "Critical";
  return { score, band };
}

// Rows are consequence, columns are likelihood. Keys match the auditor's 1–4 scale.
const QUALITATIVE_GRID: Record<Rating, Record<Rating, RiskBand>> = {
  1: { 1: "Low",      2: "Low",      3: "Low",      4: "Moderate" },
  2: { 1: "Low",      2: "Moderate", 3: "Moderate", 4: "High" },
  3: { 1: "Low",      2: "Moderate", 3: "High",     4: "Critical" },
  4: { 1: "Moderate", 2: "High",     3: "Critical", 4: "Critical" },
};

export function getQualitativeBand(c: Rating, l: Rating): RiskBand {
  // AUDIT RULE: The approved qualitative matrix can be reviewed independently of the product.
  assertRating(c);
  assertRating(l);
  return QUALITATIVE_GRID[c][l];
}

export function scoreRating({ c, l }: RiskRating): number {
  return getQuantitativeScore(c, l).score;
}

export function calculateRiskDelta(fromScore: number, toScore: number) {
  // AUDIT RULE: Measure movement against the starting exposure. A rise is positive.
  assertScore(fromScore);
  assertScore(toScore);
  const delta = toScore - fromScore;
  const direction = delta > 0 ? "escalated" : delta < 0 ? "mitigated" : "unchanged";
  return { delta, percentChange: (delta / fromScore) * 100, direction } as const;
}

const EFFORT_WEIGHT: Record<Effort, number> = { Low: 1, Medium: 2, High: 3 };

export function calculateQuickWinPriority(
  postAuditScore: number, residualScore: number, effort: Effort,
): { priority: number; bucket: QuickWinBucket } {
  // AUDIT RULE: Rank expected risk reduction per effort unit, retaining negative returns.
  assertScore(postAuditScore);
  assertScore(residualScore);
  const reduction = postAuditScore - residualScore;
  const priority = reduction / EFFORT_WEIGHT[effort];
  // Workbench policy: quick wins need 3 points per unit without high effort.
  // Other projects need 4 points of absolute reduction to qualify as high impact.
  let bucket: QuickWinBucket = "Transfer / Monitor";
  if (effort !== "High" && priority >= 3) bucket = "Immediate Quick Win";
  else if (reduction >= 4) bucket = "High-Impact Project";
  return { priority, bucket };
}

export function evaluateSoDConflict(entry: SoDEntry) {
  // AUDIT RULE: Combining any two transaction powers defeats independent review.
  const count = [entry.canCreate, entry.canModify, entry.canValidate].filter(Boolean).length;
  if (count === 3) return "3/3 Full Conflict (Critical)";
  if (count === 2) return "2/3 Partial Conflict (High)";
  // The lowest policy bucket covers roles holding at most one transaction power.
  return "1/3 Segregated (OK)";
}

export function evaluateKriStatus({ currentValue, threshold, operator }: KriMetric): KriStatus {
  if (!Number.isFinite(currentValue) || !Number.isFinite(threshold)) {
    throw new RangeError("KRI values and thresholds must be finite.");
  }
  // AUDIT RULE: Test the stated breach operator first. An exact target has no proximity band.
  if (operator === "!=") return currentValue !== threshold ? "Breached" : "Controlled";
  const margin = operator === ">" ? threshold - currentValue : currentValue - threshold;
  if (margin < 0) return "Breached";
  // Workbench policy: warn on the safe side within 10%. Zero exceptions is healthy at zero tolerance.
  return threshold !== 0 && margin <= Math.abs(threshold) * 0.1 ? "Warning" : "Controlled";
}

export function calculateEngagementKpis(state: EngagementState) {
  const totalRisks = state.risks.length;
  let postAuditTotal = 0;
  let residualTotal = 0;
  let postAuditEscalations = 0;
  let appetiteBreaches = 0;
  for (const risk of state.risks) {
    const postAudit = scoreRating(risk.postAudit);
    const residual = scoreRating(risk.targetResidual);
    postAuditTotal += postAudit;
    residualTotal += residual;
    if (postAudit > scoreRating(risk.inherent)) postAuditEscalations++;
    // AUDIT RULE: Acceptance authorizes an exception but does not reduce exposure.
    if (residual > state.context.riskAppetite) appetiteBreaches++;
  }

  const kriHealth: Record<KriStatus, number> = { Breached: 0, Warning: 0, Controlled: 0 };
  for (const kri of state.kris) kriHealth[evaluateKriStatus(kri)]++;

  // AUDIT RULE: Compare aggregate scores before rounding. This is a projected index change.
  return {
    totalRisks,
    postAuditEscalations,
    averagePostAuditScore: totalRisks ? postAuditTotal / totalRisks : 0,
    averageResidualScore: totalRisks ? residualTotal / totalRisks : 0,
    percentReduction: postAuditTotal ? ((postAuditTotal - residualTotal) / postAuditTotal) * 100 : 0,
    appetiteBreaches,
    kriHealth,
  };
}
