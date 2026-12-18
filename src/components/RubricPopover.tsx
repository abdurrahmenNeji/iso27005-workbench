import { useId } from "react";
import { Info } from "lucide-react";
import type { Rating } from "@/types/audit";

export const levels = [1, 2, 3, 4] as const;
const rubrics = {
  assets: [
    ["Confidentiality", "Public information", "Internal data with limited exposure", "Restricted records with material harm", "Disclosure could cause irreversible or widespread harm"],
    ["Integrity", "Cosmetic errors", "Correction within the team", "Major errors require reconciliation", "Corruption threatens safety or the authoritative record"],
    ["Availability", "Delay is negligible", "Work can wait until the next shift", "Service disruption requires a workaround", "A critical process stops with no viable fallback"],
  ],
  risks: [
    ["Consequence", "Negligible disruption", "Contained, reversible impact", "Material loss or major disruption with recovery possible", "Severe safety impact, systemic loss or prolonged shutdown"],
    ["Likelihood", "Exceptional circumstances", "Occasional exposure with limited precedent", "Repeated exposure or relevant incidents", "Routine exposure with recurring failures or compelling evidence"],
  ],
};

export function RubricPopover({ mode }: { mode: keyof typeof rubrics }) {
  const id = useId();
  return (
    <>
      <button type="button" className="info-btn" aria-label="Open rating rubric" popoverTarget={id}>
        <Info size={15} />
      </button>
      <div popover="auto" id={id} className="rubric popup" role="region" aria-label="Rating rubric">
        <div className="row spread"><h3>{mode === "assets" ? "CIA" : "Risk"} rating rubric</h3>
          <button type="button" className="text-btn" popoverTarget={id} popoverTargetAction="hide">Close</button>
        </div>
        {rubrics[mode].map(([name, ...descriptions]) => (
          <div key={name}><h4>{name}</h4>
            {descriptions.map((text, i) => <p key={text}>
              <b><code>{i + 1}</code> {["Low", "Moderate", "High", "Critical"][i]}</b>{text}
            </p>)}
          </div>
        ))}
        <small>A rating of <code>4</code> needs a documented justification.</small>
      </div>
    </>
  );
}

export function RatingSelect({ label, value, onChange }: {
  label: string; value: Rating; onChange: (value: Rating) => void;
}) {
  return (
    <select className="mono" aria-label={label} value={value}
      onChange={(e) => onChange(levels[e.target.selectedIndex])}>
      {levels.map((level) => <option key={level} value={level}>{level}</option>)}
    </select>
  );
}
