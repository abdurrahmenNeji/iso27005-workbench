import type {
  EngagementState, GuardrailCode, GuardrailViolation, RiskScenario, SecondaryAsset,
} from "../types/audit";
import { scoreRating } from "./scoring";

export type { GuardrailCode, GuardrailViolation } from "../types/audit";

const BACKUP = /\b(?:back[- ]?ups?|backed up|snapshots?)\b/i;
const RESTORE = /\b(?:restor(?:e|es|ing|ation|ations)|recovery)\b/i;
const TEST = /\b(?:tests?|tested|testing|drills?|exercises?|rehearsals?|simulations?|validat(?:e|ion))\b/i;
const TRANSFER_ACTIONS = [
  /\b(?:insurance|insure[ds]?|indemnification)\b/i,
  /\boutsourc(?:e[ds]?|ing)\b/i,
  /\bcontractual(?:ly)? (?:risk )?(?:transfer|indemnity)\b/i,
  /\btransfer(?:red)? (?:\w+ ){0,3}(?:by|via|under) contract\b/i,
];
const NEGATED = /\b(?:no|without|never|not|missing|untested)\b/i;

function isRestoreTest(text: string): boolean {
  return RESTORE.test(text) && TEST.test(text);
}

function hasBackupCoverage(
  risk: RiskScenario, linked: SecondaryAsset[], kris: EngagementState["kris"],
): boolean {
  // AUDIT RULE: A successful copy is not evidence of recovery. Require a test for this risk.
  const needsTest = risk.category === "Physical / Backup"
    || linked.some((asset) => asset.assetType === "Backup")
    || [risk.title, risk.vulnerability, risk.threatSource].some((text) => BACKUP.test(text))
    || risk.controls.some((control) => control.annexAId === "A.8.13" || BACKUP.test(control.description));
  if (!needsTest) return true;
  return risk.controls.some(({ description }) => isRestoreTest(description) && !NEGATED.test(description))
    || kris.some((kri) => kri.linkedRiskId === risk.id && isRestoreTest(kri.name));
}

export function lintEngagement(state: EngagementState): GuardrailViolation[] {
  const violations: GuardrailViolation[] = [];
  const inventory = new Map(state.secondaryAssets.map((asset) => [asset.id, asset]));

  function report(
    targetType: GuardrailViolation["targetType"],
    targetId: string,
    ruleCode: GuardrailCode,
    severity: GuardrailViolation["severity"],
    message: string,
    remediationHint: string,
  ) {
    // Stable keys keep the same issue identifiable across edits and repeated runs.
    const id = [targetType, targetId, ruleCode].join(":");
    violations.push({ id, ruleCode, severity, targetType, targetId, message, remediationHint });
  }

  // AUDIT RULE: A maximum CIA rating needs evidence, even on shared infrastructure.
  for (const asset of [...state.primaryAssets, ...state.secondaryAssets]) {
    if ([asset.c, asset.i, asset.a].includes(4) && !asset.criticalJustification?.trim()) {
      report(asset.kind === "Essential" ? "PrimaryAsset" : "SecondaryAsset", asset.id,
        "DEFEND_YOUR_4", "Error", "A critical asset rating lacks justification.",
        "Describe the business harm that makes the rated pillar critical.");
    }
  }

  for (const risk of state.risks) {
    const stages = [risk.inherent, risk.postAudit, risk.targetResidual];
    const ransomware = risk.category === "Ransomware";
    const fraud = risk.category === "Fraud / SoD";
    const linked = risk.linkedSecondaryAssetIds
      .map((id) => inventory.get(id))
      .filter((asset): asset is SecondaryAsset => asset !== undefined);

    // AUDIT RULE: Challenge extreme assumptions at every stage, including the treatment target.
    if (stages.some(({ c, l }) => c === 4 || l === 4) && !risk.criticalJustification?.trim()) {
      report("Risk", risk.id, "DEFEND_YOUR_4", "Error", "A maximum consequence or likelihood lacks justification.",
        "Cite the harm or observed frequency supporting each rating of 4.");
    }

    // AUDIT RULE: A high likelihood needs a documented exposure or incident history.
    if (stages.some(({ l }) => l >= 3) && !risk.likelihoodBasis?.rationale?.trim()) {
      report("Risk", risk.id, "UNFOUNDED_LIKELIHOOD", "Error", "High likelihood lacks an evidence basis.",
        "Document dated incidents or the frequency of the exposed process.");
    }

    // AUDIT RULE: Encryption can compromise integrity and expose records. Misuse can alter them.
    const integrityMissing = !risk.impactedPillars.includes("I");
    const blindSpot = ransomware
      ? integrityMissing || !risk.impactedPillars.includes("C")
      : (fraud || risk.category === "Unauthorized Access") && integrityMissing;
    if (blindSpot) {
      report("Risk", risk.id, "CIA_BLIND_SPOT", "Warning", "The impact analysis omits a relevant pillar.",
        ransomware ? "Assess both data disclosure and unauthorized alteration." : "Assess unauthorized changes to records.");
    }

    // AUDIT RULE: Prevention can fail. The treatment design must also detect a compromise.
    if ((ransomware || fraud) && !risk.controls.some((control) => control.timelineType === "Detective")) {
      report("Risk", risk.id, "MISSING_DETECTIVE_CONTROL", "Warning", "No detective control is documented.",
        "Add a monitored alert or independent exception review with an owner.");
    }

    if (!hasBackupCoverage(risk, linked, state.kris)) {
      report("Risk", risk.id, "UNTESTED_BACKUP_ILLUSION", "Warning", "Backup coverage lacks a restoration test.",
        "Pair this risk with a restore drill or a KRI tracking restore tests.");
    }

    // AUDIT RULE: Declaring transfer alone leaves the organization bearing the loss.
    const sharesRisk = risk.treatment === "Share / Transfer" || risk.treatment === "Modify & Share";
    if (sharesRisk && !risk.controls.some(({ description }) =>
      !NEGATED.test(description) && TRANSFER_ACTIONS.some((action) => action.test(description)))) {
      report("Risk", risk.id, "TREATMENT_ACTION_MISMATCH", "Error", "Transfer has no supporting action.",
        "Identify insurance, outsourcing or contractual transfer and document its scope.");
    }

    // AUDIT RULE: Scope the application's data or host dependency on this same scenario.
    if ((ransomware || risk.category === "Physical / Backup")
        && linked.some((asset) => asset.assetType === "Application")
        && !linked.some((asset) => asset.assetType === "Database" || asset.assetType === "Server")) {
      report("Risk", risk.id, "ASSET_COMPLETENESS", "Warning", "The application lacks a linked database or server.",
        "Link the database or host supporting this application from the inventory.");
    }

    // AUDIT RULE: Equality is within appetite. Excess target exposure needs explicit acceptance.
    if (scoreRating(risk.targetResidual) > state.context.riskAppetite && !risk.appetiteSignOff?.trim()) {
      report("Risk", risk.id, "APPETITE_BREACH", "Error", "Target residual exposure exceeds the approved appetite.",
        "Strengthen treatment or record the approving authority and acceptance reference.");
    }
  }
  return violations;
}
