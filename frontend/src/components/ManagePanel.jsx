import { useMemo, useState } from "react";
import { isAddress } from "ethers";
import { STATUSES, STATUS_LABELS, formatDate, shortAddr } from "../lib/constants";
import { getReadContract } from "../lib/contract";
import { PriorityBadge, StatusBadge, TypeTag } from "./Badges";

const PRIORITY_RANK = { Critical: 0, High: 1, Medium: 2, Low: 3 };

export default function ManagePanel({ wallet, roles, issues, openIssue, runTx }) {
  const [filter, setFilter] = useState("active");

  const rows = useMemo(() => {
    const list = issues.filter((i) =>
      filter === "active" ? i.status !== "Closed" : filter === "all" ? true : i.status === filter
    );
    return list.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.id - b.id);
  }, [issues, filter]);

  if (!wallet.account) {
    return (
      <div className="panel narrow center">
        <h2>Espace municipalité</h2>
        <p className="muted">Connectez un wallet disposant du rôle d'agent municipal.</p>
        {wallet.hasProvider && (
          <button className="btn primary" onClick={wallet.connect}>
            🦊 Connecter le wallet
          </button>
        )}
      </div>
    );
  }
  if (!roles.isMunicipality) {
    return (
      <div className="panel narrow center">
        <h2>Accès restreint</h2>
        <p>
          Le compte <code>{shortAddr(wallet.account)}</code> n'a pas le rôle d'agent municipal.
        </p>
        <p className="muted small">
          L'administrateur du contrat peut l'accorder via <code>setMunicipality(adresse, true)</code>. Les citoyens
          peuvent toujours signaler et consulter.
        </p>
      </div>
    );
  }

  const unassigned = issues.filter((i) => i.status === "Reported").length;
  const critical = issues.filter((i) => i.priority === "Critical" && i.status !== "Closed").length;

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>Tableau de bord municipal</h2>
          <p className="muted">
            {unassigned} signalement(s) en attente d'affectation · {critical} critique(s) ouvert(s)
          </p>
        </div>
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="active">Ouverts (non clôturés)</option>
          <option value="all">Tous</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>#</th>
              <th>Identifiant</th>
              <th>Type</th>
              <th>Localisation</th>
              <th>Priorité</th>
              <th>Équipe</th>
              <th>Statut</th>
              <th>Mis à jour</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={9} className="empty">
                  Rien à traiter 🎉
                </td>
              </tr>
            )}
            {rows.map((i) => (
              <tr key={i.id} onClick={() => openIssue(i.id)} className="clickable">
                <td>{i.id}</td>
                <td className="ref">{i.issueRef}</td>
                <td>
                  <TypeTag type={i.issueType} />
                </td>
                <td className="ellipsis">{i.location}</td>
                <td>
                  <PriorityBadge priority={i.priority} />
                </td>
                <td>{i.assignedTo || <span className="muted">—</span>}</td>
                <td>
                  <StatusBadge status={i.status} />
                </td>
                <td className="muted small">{formatDate(i.updatedAt)}</td>
                <td>
                  <button className="btn small">Gérer →</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {roles.isOwner && <AgentAdmin runTx={runTx} />}
    </div>
  );
}

function AgentAdmin({ runTx }) {
  const [address, setAddress] = useState("");
  const [info, setInfo] = useState(null);
  const valid = isAddress(address.trim());

  const check = async () => {
    if (!valid) return;
    const isAgent = await getReadContract().isMunicipality(address.trim());
    setInfo(`${shortAddr(address.trim())} : ${isAgent ? "agent municipal ✅" : "pas de rôle"}`);
  };

  const setRole = async (enabled) => {
    const r = await runTx(enabled ? "Ajout d'un agent" : "Retrait d'un agent", (c) =>
      c.setMunicipality(address.trim(), enabled)
    );
    if (r) check();
  };

  return (
    <div className="subpanel">
      <h3>👑 Administration des agents municipaux</h3>
      <div className="row gap wrap">
        <input
          className="grow mono"
          value={address}
          onChange={(e) => {
            setAddress(e.target.value);
            setInfo(null);
          }}
          placeholder="0x… adresse du compte"
        />
        <button className="btn" disabled={!valid} onClick={check}>
          Vérifier
        </button>
        <button className="btn primary" disabled={!valid} onClick={() => setRole(true)}>
          Accorder le rôle
        </button>
        <button className="btn danger" disabled={!valid} onClick={() => setRole(false)}>
          Retirer
        </button>
      </div>
      {address && !valid && <span className="field-error">Adresse Ethereum invalide.</span>}
      {info && <p className="muted small">{info}</p>}
    </div>
  );
}
