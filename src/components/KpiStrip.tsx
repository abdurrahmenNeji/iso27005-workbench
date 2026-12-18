import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, CircleCheck, Gauge, ShieldCheck, Target, TrendingDown } from "lucide-react";
import { calculateEngagementKpis, scoreRating } from "@/lib/scoring";
import { useAudit } from "@/store/auditStore";

export function KpiStrip() {
  const { engagement, violations } = useAudit();
  const { totalRisks, postAuditEscalations, averagePostAuditScore, averageResidualScore,
    percentReduction, appetiteBreaches, kriHealth } = calculateEngagementKpis(engagement);
  const errors = violations.filter((v) => v.severity === "Error").length;
  const projected = totalRisks > 0;
  const reductionColor = percentReduction > 0 ? "green" : percentReduction < 0 ? "rose" : "";
  return (
    <section className="metrics" aria-label="Engagement KPIs" aria-live="polite">
      <article className="metric">
        <h2><Activity />Risk exposure</h2>
        <div className="metric-body">
          <strong>{totalRisks}</strong><span>risks</span>
          <div className="micro-bars" aria-hidden="true">
            {engagement.risks.slice(0, 12).map((risk) => (
              <i key={risk.id} style={{ height: scoreRating(risk.postAudit) / 16 * 100 + "%" }} />
            ))}
          </div>
        </div>
        <p><span className={postAuditEscalations ? "rose row" : "row"}><ArrowUpRight /><b>{postAuditEscalations}</b> escalated</span> post-audit</p>
      </article>
      <article className="metric">
        <h2><TrendingDown />Net risk reduction</h2>
        <div className={"metric-body " + reductionColor}>
          <strong>{projected ? percentReduction.toFixed(1) + "%" : "—"}</strong>
          {percentReduction > 0 ? <ArrowDownRight /> : percentReduction < 0 ? <ArrowUpRight /> : null}
        </div>
        <p>Avg. <b>{averagePostAuditScore.toFixed(1)}</b><ArrowRight /><b>{averageResidualScore.toFixed(1)}</b> target</p>
      </article>
      <article className="metric">
        <h2><Target />Appetite breaches</h2>
        <div className="metric-body"><strong className={appetiteBreaches ? "rose" : ""}>{appetiteBreaches}</strong>
          <span className="mono">/ {totalRisks}</span>
        </div>
        <p>{!projected ? "No risks assessed" : appetiteBreaches
          ? <span className="rose">Above target tolerance</span>
          : <span className="green row"><CircleCheck />Within appetite</span>}</p>
      </article>
      <article className="metric">
        <h2><ShieldCheck />Guardrail warnings</h2>
        <div className="metric-body"><strong className={errors ? "rose" : violations.length ? "amber" : ""}>{violations.length}</strong>
          <span>active</span></div>
        <p>{violations.length
          ? <><b className="rose">{errors}</b> errors · <b className="amber">{violations.length - errors}</b> warnings</>
          : <span className="green row"><CircleCheck />No open violations</span>}</p>
      </article>
      <article className="metric health">
        <h2><Gauge />KRI control health</h2>
        <div className="health-body">
          {(["Breached", "Warning", "Controlled"] as const).map((label, i) =>
            <div key={label}><strong className={["rose", "amber", "green"][i]}>{kriHealth[label]}</strong>
              <p>{label}</p></div>)}
        </div>
      </article>
    </section>
  );
}
