export type Rating = 1 | 2 | 3 | 4;
export type RiskAppetite = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16;
export const DEFAULT_RISK_APPETITE = 6 satisfies RiskAppetite;
export type Pillar = "C" | "I" | "A";
export type RiskId = `R${number}`;
export type RegulatoryTag = "INPDP" | "ANCS" | "BCT" | "GDPR" | "DORA" | "NIS2";
export type TimelineType = "Preventive" | "Detective" | "Corrective";
export type Effort = "Low" | "Medium" | "High";

export interface EngagementContext {
  id: string;
  name: string;
  industry: string;
  scope: string;
  objective: string;
  riskAppetite: RiskAppetite;
  stakeholders: { internal: string[]; external: string[]; regulators: string[] };
}

export function createEngagementContext(
  input: Omit<EngagementContext, "riskAppetite"> & { riskAppetite?: RiskAppetite },
): EngagementContext {
  return { ...input, riskAppetite: input.riskAppetite ?? DEFAULT_RISK_APPETITE };
}

interface AssetBase {
  id: string;
  name: string;
}

// Compiled records must include a reason for a 4. The linter also catches blank
// justifications and missing text from untyped imports at runtime.
type NonCritical = Exclude<Rating, 4>;
type AssetRatings =
  | { c: NonCritical; i: NonCritical; a: NonCritical; criticalJustification?: string }
  | { c: Rating; i: Rating; a: Rating; criticalJustification: string };

export type PrimaryAsset = AssetBase & AssetRatings & {
  kind: "Essential";
};

export type SupportingAssetType =
  | "Application" | "Database" | "Server" | "Backup" | "Workstation"
  | "Remote Access" | "Network";

export type SecondaryAsset = AssetBase & AssetRatings & {
  kind: "Supporting";
  assetType: SupportingAssetType;
  // One inventory row per supporting asset, even when several processes depend on it.
  primaryAssetIds: string[];
};

export type Asset = PrimaryAsset | SecondaryAsset;

export type AnnexAId =
  | "A.5.3" | "A.5.15" | "A.5.18" | "A.5.19" | "A.5.29" | "A.5.37"
  | "A.7.5" | "A.8.2" | "A.8.5" | "A.8.7" | "A.8.8" | "A.8.13"
  | "A.8.15" | "A.8.20" | "A.8.22" | "A.8.24";

export interface ControlItem {
  id: string;
  description: string;
  annexAId: AnnexAId;
  regulatoryTags: RegulatoryTag[];
  timelineType: TimelineType;
  status: "Planned" | "Active";
}

export type RiskCategory =
  | "Ransomware" | "Unauthorized Access" | "Fraud / SoD"
  | "Physical / Backup" | "Obsolescence" | "Human Dependency";

export type Treatment =
  | "Reduce / Modify" | "Share / Transfer" | "Modify & Share" | "Avoid" | "Retain / Accept";

export interface RiskRating {
  c: Rating; // Consequence, distinct from asset confidentiality.
  l: Rating;
}

export interface RiskScenario {
  id: RiskId;
  title: string;
  category: RiskCategory;
  linkedPrimaryAssetIds: string[];
  linkedSecondaryAssetIds: string[];
  threatSource: string;
  vulnerability: string;
  impactedPillars: Pillar[];
  inherent: RiskRating;
  postAudit: RiskRating & { escalatedByTestId?: string };
  targetResidual: RiskRating;
  likelihoodBasis: {
    type: "Incident History" | "Process Frequency";
    rationale: string;
  };
  criticalJustification?: string;
  treatment: Treatment;
  controls: ControlItem[];
  effort: Effort;
  owner: string;
  appetiteSignOff?: string;
}

export interface HrRosterRow {
  employeeId: string; // Leading zeroes are significant in personnel records.
  name: string;
  department: string;
  hiredOn: string;
  leftOn: string | null;
}

interface AccessRecord {
  account: string;
  role: string;
  active: boolean;
  lastLogin: string | null;
}

export type SystemAccessRow = AccessRecord & (
  | { accountType: "Named"; employeeId: string }
  | { accountType: "Shared"; employeeId: null; userCount: number }
  | { accountType: "Unowned"; employeeId: null }
);

export interface BackupLogRow {
  date: string;
  status: "Success" | "Failed";
  investigated: boolean;
  offsiteCopy: boolean;
  lastRestoreTest: string | null;
}

export interface RibChangeRow {
  id: string;
  employeeId: string;
  changedOn: string;
  changedBy: string;
  previousRibMasked: string;
  newRibMasked: string;
  verifiedBy: string | null;
}

export interface AuditFinding5Cs {
  id: string;
  linkedRiskId: RiskId;
  status: "Compliant" | "Partially Compliant" | "Non-Compliant";
  criteria: string;
  condition: string;
  cause: string;
  consequence: string;
  recommendation: string;
}

export interface SoDEntry {
  id: string;
  roleName: string;
  userName: string;
  canCreate: boolean;
  canModify: boolean;
  canValidate: boolean;
}

export interface KriMetric {
  id: string;
  linkedRiskId: RiskId;
  name: string;
  currentValue: number;
  operator: ">" | "<" | "!=";
  threshold: number;
  unit: string;
}

export interface AuditTrailEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  targetId: string;
  details: string;
}

export interface EngagementState {
  schemaVersion: 1;
  asOf: string;
  context: EngagementContext;
  primaryAssets: PrimaryAsset[];
  secondaryAssets: SecondaryAsset[];
  risks: RiskScenario[];
  hrRoster: HrRosterRow[];
  systemAccess: SystemAccessRow[];
  backupLogs: BackupLogRow[];
  ribChanges: RibChangeRow[];
  findings: AuditFinding5Cs[];
  sodMatrix: SoDEntry[];
  kris: KriMetric[];
  auditTrail: AuditTrailEntry[];
}

/** Enforce relationships that TypeScript cannot prove across imported rows. */
export function createEngagementState(state: EngagementState): EngagementState {
  const primary = new Set(state.primaryAssets.map(({ id }) => id));
  if (primary.size !== state.primaryAssets.length) throw new Error("Duplicate primary asset ID.");
  const supporting = new Set<string>();
  for (const { id, primaryAssetIds } of state.secondaryAssets) {
    if (supporting.has(id)) throw new Error("Duplicate supporting asset ID: " + id);
    supporting.add(id);
    if (!primaryAssetIds.length || new Set(primaryAssetIds).size !== primaryAssetIds.length
        || primaryAssetIds.some((key) => !primary.has(key))) {
      throw new Error("Missing, duplicate or unknown primary asset link on " + id);
    }
  }
  return state;
}

export type GuardrailCode =
  | "DEFEND_YOUR_4" | "UNFOUNDED_LIKELIHOOD" | "CIA_BLIND_SPOT"
  | "MISSING_DETECTIVE_CONTROL" | "UNTESTED_BACKUP_ILLUSION"
  | "TREATMENT_ACTION_MISMATCH" | "ASSET_COMPLETENESS" | "APPETITE_BREACH";

export interface GuardrailViolation {
  id: string;
  ruleCode: GuardrailCode;
  severity: "Error" | "Warning";
  targetType: "PrimaryAsset" | "SecondaryAsset" | "Risk";
  targetId: string;
  message: string;
  remediationHint: string;
}
