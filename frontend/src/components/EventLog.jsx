import { useCallback, useEffect, useState } from "react";
import { STATUSES, STATUS_LABELS, PRIORITIES, PRIORITY_LABELS, formatDate, shortAddr } from "../lib/constants";
import { DEPLOY_BLOCK, decodeError, explorerTx, getReadContract } from "../lib/contract";

const EVENT_LABELS = {
  IssueCreated: { icon: "📝", label: "Signalement créé" },
  IssueAssigned: { icon: "👷", label: "Équipe affectée" },
  IssueStatusChanged: { icon: "🔄", label: "Statut modifié" },
  CommentAdded: { icon: "💬", label: "Commentaire" },
  IssuesImported: { icon: "📥", label: "Import en lot" },
  MunicipalityUpdated: { icon: "🏛️", label: "Rôle municipal" },
  OwnershipTransferred: { icon: "👑", label: "Propriété" },
};

function describe(name, a) {
  switch (name) {
    case "IssueCreated":
      return `#${a.id} ${a.issueRef} · ${a.issueType} · priorité ${PRIORITY_LABELS[PRIORITIES[Number(a.priority)]]}`;
    case "IssueAssigned":
      return `#${a.id} → ${a.team}${a.comment ? ` · « ${a.comment} »` : ""}`;
    case "IssueStatusChanged":
      return `#${a.id} ${STATUS_LABELS[STATUSES[Number(a.oldStatus)]]} → ${STATUS_LABELS[STATUSES[Number(a.newStatus)]]}${
        a.comment ? ` · « ${a.comment} »` : ""
      }`;
    case "CommentAdded":
      return `#${a.id} « ${a.comment} »`;
    case "IssuesImported":
      return `${a.count} signalement(s) à partir du #${a.firstId}`;
    case "MunicipalityUpdated":
      return `${shortAddr(a.account)} ${a.enabled ? "ajouté" : "retiré"}`;
    case "OwnershipTransferred":
      return `${shortAddr(a.previousOwner) || "∅"} → ${shortAddr(a.newOwner)}`;
    default:
      return "";
  }
}

const actorOf = (name, a) => a.actor ?? a.reporter ?? null;

/** Journal construit uniquement à partir des événements Solidity (eth_getLogs). */
export default function EventLog({ refreshKey, openIssue }) {
  const [events, setEvents] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const c = getReadContract();
      const logs = await c.queryFilter("*", DEPLOY_BLOCK);
      const blocks = new Map();
      for (const bn of [...new Set(logs.map((l) => l.blockNumber))]) {
        blocks.set(bn, await c.runner.provider.getBlock(bn));
      }
      setEvents(
        logs
          .filter((l) => l.fragment)
          .map((l) => ({
            key: `${l.transactionHash}-${l.index}`,
            name: l.fragment.name,
            args: l.args.toObject(),
            block: l.blockNumber,
            hash: l.transactionHash,
            time: blocks.get(l.blockNumber)?.timestamp,
          }))
          .reverse()
      );
      setError(null);
    } catch (e) {
      setError(decodeError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>Journal des événements on-chain</h2>
          <p className="muted">
            Reconstitué depuis les <em>events</em> Solidity émis par le contrat (traçabilité vérifiable par tous).
          </p>
        </div>
        <button className="btn ghost" onClick={load} disabled={loading}>
          ⟳ {loading ? "…" : "Actualiser"}
        </button>
      </div>
      {error && <div className="banner error slim">{error}</div>}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Bloc</th>
              <th>Date</th>
              <th>Événement</th>
              <th>Détails</th>
              <th>Acteur</th>
              <th>Transaction</th>
            </tr>
          </thead>
          <tbody>
            {events.length === 0 && (
              <tr>
                <td colSpan={6} className="empty">
                  {loading ? "Chargement…" : "Aucun événement."}
                </td>
              </tr>
            )}
            {events.map((e) => {
              const meta = EVENT_LABELS[e.name] ?? { icon: "•", label: e.name };
              const issueId = e.args.id !== undefined ? Number(e.args.id) : null;
              const actor = actorOf(e.name, e.args);
              return (
                <tr key={e.key} className={issueId ? "clickable" : ""} onClick={() => issueId && openIssue(issueId)}>
                  <td className="muted">{e.block}</td>
                  <td className="small">{formatDate(e.time)}</td>
                  <td>
                    <span className="ev-name">
                      {meta.icon} {meta.label}
                    </span>
                    <div className="muted small mono">{e.name}</div>
                  </td>
                  <td>{describe(e.name, e.args)}</td>
                  <td className="mono small" title={actor ?? ""}>
                    {actor ? shortAddr(actor) : "—"}
                  </td>
                  <td className="mono small">
                    {explorerTx(e.hash) ? (
                      <a href={explorerTx(e.hash)} target="_blank" rel="noreferrer" onClick={(ev) => ev.stopPropagation()}>
                        {e.hash.slice(0, 12)}…
                      </a>
                    ) : (
                      <span title={e.hash}>{e.hash.slice(0, 12)}…</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
