import { useEffect, useId, useRef, type ReactNode } from "react";
import { History, X } from "lucide-react";
import { useAudit } from "@/store/auditStore";

export function SlideOver({ title, eyebrow, children, close, compact = false }: {
  title: ReactNode; eyebrow: string; children: ReactNode; close: () => void; compact?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const dialog = ref.current!;
    // UI ARCHITECTURE: Native modal focus containment keeps shortcuts out of background forms.
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={heading} className={compact ? "drawer compact" : "drawer"}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="drawer-body">
        <header className="drawer-head">
          <div><div className="eyebrow">{eyebrow}</div><h2 id={heading}>{title}</h2></div>
          <button className="icon-btn" type="button" aria-label="Close drawer" onClick={close}><X /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function AuditTrailDrawer({ close }: { close: () => void }) {
  const { engagement } = useAudit();
  const entries = [...engagement.auditTrail].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  return (
    <SlideOver title="Audit trail" eyebrow={engagement.context.id} close={close} compact>
      <div className="drawer-scroll">
        <div className="row spread small muted"><span className="row"><History size={15} /> Read-only history</span>
          <span className="mono">{entries.length} entries · UTC</span>
        </div>
        <ol className="timeline">
          {entries.map((entry) => (
            <li key={entry.id}>
              <time className="mono muted" dateTime={entry.timestamp}>
                {new Date(entry.timestamp).toISOString().slice(0, 19).replace("T", " ")}
              </time>
              <div className="row wrap"><strong>{entry.action}</strong><code className="tag">{entry.targetId}</code></div>
              <p>{entry.details}</p>
              <div className="small muted">{entry.actor}</div>
            </li>
          ))}
        </ol>
        {!entries.length && <p className="empty">No recorded changes yet.</p>}
      </div>
    </SlideOver>
  );
}
