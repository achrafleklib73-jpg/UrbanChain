import { explorerTx } from "../lib/contract";

const ICONS = { pending: "⏳", success: "✅", error: "⛔", info: "ℹ️" };

export default function Toasts({ toasts, onDismiss }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          <span className="toast-icon">{ICONS[t.kind]}</span>
          <div className="toast-body">
            <div>{t.message}</div>
            {t.hash && (
              <div className="toast-hash">
                tx{" "}
                {explorerTx(t.hash) ? (
                  <a href={explorerTx(t.hash)} target="_blank" rel="noreferrer">
                    {t.hash.slice(0, 18)}…
                  </a>
                ) : (
                  <code>{t.hash.slice(0, 18)}…</code>
                )}
              </div>
            )}
          </div>
          <button className="toast-close" onClick={() => onDismiss(t.id)} aria-label="Fermer">
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
