import { useMemo, useState } from "react";
import { ISSUE_TYPES, PRIORITIES, PRIORITY_LABELS, STATUSES, STATUS_LABELS, formatDate, typeLabel } from "../lib/constants";
import { decodeError, getReadContract, toIssue } from "../lib/contract";
import { PriorityBadge, StatusBadge, TypeTag } from "./Badges";

const PRIORITY_RANK = { Critical: 0, High: 1, Medium: 2, Low: 3 };

export default function IssueList({ issues, loading, openIssue, loadIssues }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [type, setType] = useState("");
  const [sort, setSort] = useState("recent");
  const [lookup, setLookup] = useState("");
  const [lookupError, setLookupError] = useState(null);
  const [lookupBusy, setLookupBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = issues.filter(
      (i) =>
        (!status || i.status === status) &&
        (!priority || i.priority === priority) &&
        (!type || i.issueType === type) &&
        (!q ||
          [i.issueRef, i.location, i.description, i.assignedTo, i.reportedBy, typeLabel(i.issueType)]
            .join(" ")
            .toLowerCase()
            .includes(q))
    );
    return list.sort((a, b) =>
      sort === "priority"
        ? PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || b.id - a.id
        : sort === "updated"
          ? b.updatedAt - a.updatedAt
          : b.id - a.id
    );
  }, [issues, query, status, priority, type, sort]);

  // Consultation publique directe on-chain par identifiant métier
  const searchByRef = async (e) => {
    e.preventDefault();
    const ref = lookup.trim();
    if (!ref) return;
    setLookupBusy(true);
    setLookupError(null);
    try {
      const raw = /^\d+$/.test(ref) ? await getReadContract().getIssue(ref) : await getReadContract().getIssueByRef(ref);
      openIssue(toIssue(raw).id);
    } catch (err) {
      setLookupError(decodeError(err));
    } finally {
      setLookupBusy(false);
    }
  };

  const types = [...new Set([...Object.keys(ISSUE_TYPES), ...issues.map((i) => i.issueType)])];

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>Consultation publique</h2>
          <p className="muted">Lecture directe depuis la blockchain — aucun wallet nécessaire.</p>
        </div>
        <form className="lookup" onSubmit={searchByRef}>
          <input
            value={lookup}
            onChange={(e) => setLookup(e.target.value)}
            placeholder="Identifiant (ex. CITY-2026-001 ou 3)"
            aria-label="Rechercher un signalement par identifiant"
          />
          <button className="btn primary" disabled={lookupBusy}>
            {lookupBusy ? "…" : "🔎 Consulter"}
          </button>
        </form>
      </div>
      {lookupError && <div className="banner error slim">{lookupError}</div>}

      <div className="filters">
        <input
          className="grow"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filtrer (lieu, description, équipe…)"
        />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Tous statuts</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <select value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="">Toutes priorités</option>
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABELS[p]}
            </option>
          ))}
        </select>
        <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Tous types</option>
          {types.map((t) => (
            <option key={t} value={t}>
              {typeLabel(t)}
            </option>
          ))}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="recent">Plus récents</option>
          <option value="updated">Dernière mise à jour</option>
          <option value="priority">Priorité</option>
        </select>
        <button className="btn ghost" onClick={loadIssues} title="Recharger">
          ⟳
        </button>
      </div>

      {loading && issues.length === 0 ? (
        <div className="empty">Chargement depuis la blockchain…</div>
      ) : filtered.length === 0 ? (
        <div className="empty">{issues.length ? "Aucun signalement ne correspond aux filtres." : "Aucun signalement enregistré pour le moment."}</div>
      ) : (
        <div className="cards">
          {filtered.map((i) => (
            <button key={i.id} className={`card pr-edge-${i.priority}`} onClick={() => openIssue(i.id)}>
              <div className="card-top">
                <span className="ref">{i.issueRef}</span>
                <StatusBadge status={i.status} />
              </div>
              <TypeTag type={i.issueType} />
              <p className="card-desc">{i.description}</p>
              <div className="card-meta">
                <span>📍 {i.location}</span>
              </div>
              <div className="card-foot">
                <PriorityBadge priority={i.priority} />
                <span className="muted small">{i.assignedTo ? `👷 ${i.assignedTo}` : "Non affecté"}</span>
                <span className="muted small">{formatDate(i.reportDate, false)}</span>
              </div>
            </button>
          ))}
        </div>
      )}
      <p className="muted small right">
        {filtered.length} / {issues.length} signalement(s)
      </p>
    </div>
  );
}
