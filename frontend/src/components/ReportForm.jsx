import { useMemo, useState } from "react";
import { ISSUE_TYPES, MAX_SHORT_LEN, MAX_TEXT_LEN, PRIORITIES, PRIORITY_LABELS, looksLikePersonalData } from "../lib/constants";
import { getReadContract } from "../lib/contract";

const EMPTY = {
  issueRef: "",
  issueType: "StreetLight",
  location: "",
  description: "",
  priority: "Medium",
  reportedBy: "",
};

export default function ReportForm({ wallet, runTx, issues, onCreated, notify }) {
  const [form, setForm] = useState(EMPTY);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);

  const suggestedRef = useMemo(() => {
    const year = new Date().getFullYear();
    const used = new Set(issues.map((i) => i.issueRef));
    let n = issues.length + 1;
    let ref;
    do ref = `CITY-${year}-${String(n++).padStart(3, "0")}`;
    while (used.has(ref));
    return ref;
  }, [issues]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const errors = useMemo(() => {
    const e = {};
    if (form.issueRef.length > MAX_SHORT_LEN) e.issueRef = `${MAX_SHORT_LEN} caractères max.`;
    if (!form.location.trim()) e.location = "La localisation est obligatoire.";
    if (!form.description.trim()) e.description = "La description est obligatoire.";
    if (!form.reportedBy.trim()) e.reportedBy = "Un pseudonyme est obligatoire.";
    for (const k of ["location", "description", "reportedBy"]) {
      if (looksLikePersonalData(form[k])) e[k] = "Ne saisissez aucune donnée personnelle (email, téléphone) : elle serait publique et indélébile.";
    }
    return e;
  }, [form]);

  const submit = async (e) => {
    e.preventDefault();
    setTouched(true);
    if (Object.keys(errors).length) return;
    const ref = form.issueRef.trim() || suggestedRef;

    // Pré-contrôle (lecture gratuite) pour éviter une transaction vouée à l'échec
    try {
      if (await getReadContract().issueRefExists(ref)) {
        notify("error", `L'identifiant « ${ref} » existe déjà. Choisissez-en un autre.`);
        return;
      }
    } catch {
      /* le contrat revalidera de toute façon */
    }

    setBusy(true);
    const result = await runTx("Création du signalement", (c) =>
      c.reportIssue(
        ref,
        form.issueType,
        form.location.trim(),
        form.description.trim(),
        PRIORITIES.indexOf(form.priority),
        form.reportedBy.trim()
      )
    );
    setBusy(false);
    if (!result) return;

    // Récupère l'identifiant depuis l'événement IssueCreated du reçu
    const ev = result.receipt.logs
      .map((l) => {
        try {
          return result.contract.interface.parseLog(l);
        } catch {
          return null;
        }
      })
      .find((p) => p?.name === "IssueCreated");
    const id = ev ? Number(ev.args.id) : null;
    setCreated({ id, ref: ev?.args.issueRef ?? ref, hash: result.receipt.hash, block: result.receipt.blockNumber });
    setForm({ ...EMPTY, reportedBy: form.reportedBy });
    setTouched(false);
  };

  const err = (k) => touched && errors[k] && <span className="field-error">{errors[k]}</span>;

  return (
    <div className="panel narrow">
      <h2>Déclarer un problème urbain</h2>
      <p className="muted">
        Le signalement est enregistré de façon permanente sur la blockchain. Utilisez un <strong>pseudonyme</strong> :
        aucune donnée personnelle ne doit être saisie.
      </p>

      {!wallet.account && (
        <div className="banner info slim">
          Connectez MetaMask pour signer la transaction.{" "}
          {wallet.hasProvider && (
            <button className="btn small primary" onClick={wallet.connect}>
              Connecter
            </button>
          )}
        </div>
      )}

      {created && (
        <div className="banner success">
          ✅ Signalement <strong>{created.ref}</strong> enregistré (#{created.id}) au bloc {created.block}.{" "}
          {created.id && (
            <button className="btn small" onClick={() => onCreated(created.id)}>
              Voir le suivi
            </button>
          )}
        </div>
      )}

      <form className="form" onSubmit={submit} noValidate>
        <div className="grid2">
          <label className="field">
            <span>Type de problème *</span>
            <select value={form.issueType} onChange={set("issueType")}>
              {Object.entries(ISSUE_TYPES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.icon} {v.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Priorité *</span>
            <div className="seg">
              {PRIORITIES.map((p) => (
                <button
                  type="button"
                  key={p}
                  className={`seg-btn pr-${p} ${form.priority === p ? "on" : ""}`}
                  onClick={() => setForm((f) => ({ ...f, priority: p }))}
                >
                  {PRIORITY_LABELS[p]}
                </button>
              ))}
            </div>
          </label>
        </div>

        <label className="field">
          <span>Localisation *</span>
          <input
            value={form.location}
            maxLength={MAX_TEXT_LEN}
            onChange={set("location")}
            placeholder="Ex. Avenue Mohammed V, angle rue de Fès"
          />
          {err("location")}
        </label>

        <label className="field">
          <span>Description *</span>
          <textarea
            rows={4}
            value={form.description}
            maxLength={MAX_TEXT_LEN}
            onChange={set("description")}
            placeholder="Ex. Lampadaire éteint depuis 3 nuits, zone très sombre"
          />
          <span className="counter">
            {form.description.length}/{MAX_TEXT_LEN}
          </span>
          {err("description")}
        </label>

        <div className="grid2">
          <label className="field">
            <span>Pseudonyme du déclarant *</span>
            <input value={form.reportedBy} maxLength={MAX_SHORT_LEN} onChange={set("reportedBy")} placeholder="Ex. Citizen01" />
            {err("reportedBy")}
          </label>
          <label className="field">
            <span>Identifiant (optionnel)</span>
            <input value={form.issueRef} maxLength={MAX_SHORT_LEN} onChange={set("issueRef")} placeholder={suggestedRef} />
            <span className="muted small">Laisser vide pour utiliser {suggestedRef}</span>
            {err("issueRef")}
          </label>
        </div>

        <button className="btn primary big" disabled={busy || !wallet.account}>
          {busy ? "Transaction en cours…" : "📤 Enregistrer sur la blockchain"}
        </button>
      </form>
    </div>
  );
}
