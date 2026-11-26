import { useCallback, useEffect, useState } from "react";
import {
  ACTION_LABELS,
  MAX_SHORT_LEN,
  MAX_TEXT_LEN,
  STATUSES,
  STATUS_LABELS,
  canAssign,
  formatDate,
  nextStatuses,
  shortAddr,
} from "../lib/constants";
import { decodeError, explorerAddress, getReadContract, toHistory, toIssue } from "../lib/contract";
import { PriorityBadge, StatusBadge, TypeTag } from "./Badges";

const ACTION_ICONS = { Created: "📝", Imported: "📥", Assigned: "👷", StatusChanged: "🔄", Comment: "💬" };

export default function IssueDetail({ id, onClose, roles, wallet, runTx, refreshKey }) {
  const [issue, setIssue] = useState(null);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const c = getReadContract();
      const [raw, hist] = await Promise.all([c.getIssue(id), c.getHistory(id)]);
      setIssue(toIssue(raw));
      setHistory(hist.map(toHistory));
      setError(null);
    } catch (e) {
      setError(decodeError(e));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Une fois clôturé, toutes les étapes sont terminées
  const stepIndex = issue ? (issue.status === "Closed" ? STATUSES.length : STATUSES.indexOf(issue.status)) : -1;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Détail du signalement">
        <button className="modal-close" onClick={onClose} aria-label="Fermer">
          ×
        </button>

        {error && <div className="banner error slim">{error}</div>}
        {!issue && !error && <div className="empty">Chargement…</div>}

        {issue && (
          <>
            <div className="detail-head">
              <div>
                <div className="muted small">Signalement #{issue.id}</div>
                <h2 className="ref big">{issue.issueRef}</h2>
                <div className="row gap">
                  <TypeTag type={issue.issueType} />
                  <PriorityBadge priority={issue.priority} />
                  <StatusBadge status={issue.status} />
                </div>
              </div>
            </div>

            <ol className="stepper">
              {STATUSES.map((s, i) => (
                <li key={s} className={i < stepIndex ? "done" : i === stepIndex ? "current" : ""}>
                  <span className="step-dot">{i < stepIndex ? "✓" : i + 1}</span>
                  <span className="step-label">{STATUS_LABELS[s]}</span>
                </li>
              ))}
            </ol>

            <dl className="facts">
              <dt>Description</dt>
              <dd>{issue.description}</dd>
              <dt>Localisation</dt>
              <dd>📍 {issue.location}</dd>
              <dt>Date du constat</dt>
              <dd>{formatDate(issue.reportDate, false)}</dd>
              <dt>Déclaré par</dt>
              <dd>
                {issue.reportedBy}{" "}
                <span className="muted small">
                  via <Addr a={issue.reporter} />
                </span>
              </dd>
              <dt>Équipe affectée</dt>
              <dd>{issue.assignedTo || <span className="muted">Aucune</span>}</dd>
              <dt>Enregistré on-chain</dt>
              <dd>{formatDate(issue.createdAt)}</dd>
              <dt>Dernière mise à jour</dt>
              <dd>{formatDate(issue.updatedAt)}</dd>
            </dl>

            {roles.isMunicipality && wallet.account ? (
              <ManageActions issue={issue} runTx={runTx} />
            ) : (
              <p className="muted small hint">
                🔒 La gestion (affectation, statut, commentaires) est réservée aux comptes ayant le rôle d'agent municipal.
              </p>
            )}

            <h3>Historique des interventions ({history.length})</h3>
            <ol className="timeline">
              {[...history].reverse().map((h, idx) => (
                <li key={idx} className={`tl-${h.action}`}>
                  <div className="tl-icon">{ACTION_ICONS[h.action]}</div>
                  <div className="tl-body">
                    <div className="tl-title">
                      <strong>{ACTION_LABELS[h.action]}</strong>
                      <StatusBadge status={h.status} />
                    </div>
                    {h.comment && <div className="tl-comment">« {h.comment} »</div>}
                    <div className="tl-meta">
                      {formatDate(h.timestamp)}
                      {h.assignedTo && <> · 👷 {h.assignedTo}</>} · par <Addr a={h.actor} />
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </div>
  );
}

function Addr({ a }) {
  const url = explorerAddress(a);
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" title={a}>
      <code>{shortAddr(a)}</code>
    </a>
  ) : (
    <code title={a}>{shortAddr(a)}</code>
  );
}

function ManageActions({ issue, runTx }) {
  const [team, setTeam] = useState(issue.assignedTo || "");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const options = nextStatuses(issue.status);

  const exec = async (label, fn) => {
    setBusy(true);
    const ok = await runTx(label, fn);
    setBusy(false);
    if (ok) setComment("");
  };

  const assign = (e) => {
    e.preventDefault();
    if (!team.trim()) return;
    exec(issue.assignedTo ? "Réaffectation" : "Affectation", (c) => c.assignTeam(issue.id, team.trim(), comment.trim()));
  };

  const move = (s) =>
    exec(`Statut → ${STATUS_LABELS[s]}`, (c) => c.updateStatus(issue.id, STATUSES.indexOf(s), comment.trim()));

  const addComment = () => {
    if (!comment.trim()) return;
    exec("Commentaire", (c) => c.addComment(issue.id, comment.trim()));
  };

  if (issue.status === "Closed") {
    return <div className="manage closed">✔ Signalement clôturé : aucune action possible.</div>;
  }

  return (
    <div className="manage">
      <h3>🏛️ Actions municipales</h3>
      <label className="field">
        <span>Commentaire d'intervention (optionnel, joint à l'action)</span>
        <textarea
          rows={2}
          maxLength={MAX_TEXT_LEN}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Ex. Technicien sur place, pièce remplacée…"
        />
      </label>

      {canAssign(issue.status) && (
        <form className="row gap wrap" onSubmit={assign}>
          <input
            className="grow"
            value={team}
            maxLength={MAX_SHORT_LEN}
            onChange={(e) => setTeam(e.target.value)}
            placeholder="Équipe d'intervention (ex. UrbanTeam01)"
            list="teams"
          />
          <datalist id="teams">
            {["UrbanTeam01", "UrbanTeam02", "RoadTeam01", "RoadTeam02", "CleanTeam01", "WaterTeam01", "GreenTeam01"].map(
              (t) => (
                <option key={t} value={t} />
              )
            )}
          </datalist>
          <button className="btn primary" disabled={busy || !team.trim() || team.trim() === issue.assignedTo}>
            👷 {issue.assignedTo ? "Réaffecter" : "Affecter l'équipe"}
          </button>
        </form>
      )}

      <div className="row gap wrap">
        {options.map((s) => (
          <button key={s} className={`btn st-btn-${s}`} disabled={busy} onClick={() => move(s)}>
            {s === "InProgress" && issue.status === "Resolved" ? "↩ Rouvrir (En cours)" : `→ ${STATUS_LABELS[s]}`}
          </button>
        ))}
        <button className="btn ghost" disabled={busy || !comment.trim()} onClick={addComment}>
          💬 Ajouter le commentaire seul
        </button>
      </div>
      {issue.status === "Reported" && (
        <p className="muted small">Étape suivante : affecter une équipe (le statut passera à « Affecté »).</p>
      )}
    </div>
  );
}
