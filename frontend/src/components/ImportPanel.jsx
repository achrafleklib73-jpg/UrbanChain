import { useRef, useState } from "react";
import { IMPORT_BATCH_SIZE, PRIORITY_LABELS, STATUS_LABELS, formatDate, typeLabel } from "../lib/constants";
import { getReadContract } from "../lib/contract";
import { readSpreadsheet, toContractInput, validateRows } from "../lib/importer";

export default function ImportPanel({ wallet, roles, runTx, notify }) {
  const [file, setFile] = useState(null);
  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState(new Set());
  const [parseError, setParseError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef();

  const handleFile = async (f) => {
    if (!f) return;
    setParseError(null);
    setRows([]);
    setSelected(new Set());
    setProgress(null);
    try {
      // 1. Lecture côté client avec SheetJS
      const parsed = await readSpreadsheet(f);
      // 2. Validation des champs
      const validated = validateRows(parsed.rows);
      // 3. Détection des identifiants déjà présents on-chain (appels en lecture, gratuits)
      try {
        const c = getReadContract();
        const exists = await Promise.all(
          validated.map((r) => (r.valid ? c.issueRefExists(r.data.issueRef) : Promise.resolve(false)))
        );
        exists.forEach((ex, i) => {
          if (ex) {
            validated[i].errors.push("issueId déjà enregistré sur la blockchain");
            validated[i].valid = false;
          }
        });
      } catch {
        notify("info", "Vérification des doublons on-chain impossible (nœud injoignable).");
      }
      setFile(parsed);
      setRows(validated);
      setSelected(new Set(validated.filter((r) => r.valid).map((r) => r.line)));
    } catch (e) {
      setParseError(e.message);
      setFile(null);
    }
  };

  const toggle = (line) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(line) ? n.delete(line) : n.add(line);
      return n;
    });

  const validRows = rows.filter((r) => r.valid && !r.imported);
  const allSelected = validRows.length > 0 && validRows.every((r) => selected.has(r.line));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(validRows.map((r) => r.line)));

  const submit = async () => {
    const chosen = rows.filter((r) => r.valid && !r.imported && selected.has(r.line));
    if (!chosen.length) return;
    setBusy(true);
    const batches = [];
    for (let i = 0; i < chosen.length; i += IMPORT_BATCH_SIZE) batches.push(chosen.slice(i, i + IMPORT_BATCH_SIZE));

    let done = 0;
    for (let b = 0; b < batches.length; b++) {
      const batch = batches[b];
      setProgress({ batch: b + 1, total: batches.length, done });
      const label = `Import lot ${b + 1}/${batches.length} (${batch.length} signalements)`;
      const res = await runTx(label, (c) => c.importIssues(batch.map((r) => toContractInput(r.data))));
      if (!res) break; // erreur déjà notifiée ; on s'arrête (les lots précédents restent enregistrés)
      done += batch.length;
      const lines = new Set(batch.map((r) => r.line));
      setRows((rs) => rs.map((r) => (lines.has(r.line) ? { ...r, imported: res.receipt.hash } : r)));
      setSelected((s) => new Set([...s].filter((l) => !lines.has(l))));
    }
    setProgress({ batch: batches.length, total: batches.length, done, finished: true });
    setBusy(false);
  };

  const invalidCount = rows.filter((r) => !r.valid).length;
  const importedCount = rows.filter((r) => r.imported).length;
  const canImport = wallet.account && roles.isMunicipality;

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>Import de signalements (Excel / CSV)</h2>
          <p className="muted">
            Le fichier est lu <strong>localement dans le navigateur</strong> (SheetJS), validé, puis seuls les signalements
            sélectionnés sont enregistrés sur la blockchain par lots de {IMPORT_BATCH_SIZE}.
          </p>
        </div>
        <a className="btn ghost" href="/urban_issues.xlsx" download>
          ⬇ Fichier modèle
        </a>
      </div>

      {!canImport && (
        <div className="banner info slim">
          L'aperçu et la validation sont accessibles à tous ; l'enregistrement on-chain (<code>importIssues</code>) est
          réservé aux agents municipaux.
        </div>
      )}

      <div
        className={`dropzone ${dragOver ? "over" : ""}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          handleFile(e.dataTransfer.files[0]);
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          hidden
          onChange={(e) => {
            handleFile(e.target.files[0]);
            e.target.value = "";
          }}
        />
        <div className="dz-icon">📄</div>
        <div>
          <strong>Glissez un fichier .xlsx / .csv</strong> ou cliquez pour parcourir
        </div>
        <div className="muted small">
          Colonnes : issueId, issueType, location, description, reportDate, priority, reportedBy, assignedTo, status
        </div>
      </div>

      {parseError && <div className="banner error slim">{parseError}</div>}

      {file && (
        <>
          <div className="import-summary">
            <span>
              📄 <strong>{file.fileName}</strong> · feuille « {file.sheetName} »
            </span>
            <span className="chip">{rows.length} lignes</span>
            <span className="chip ok">{rows.length - invalidCount} valides</span>
            {invalidCount > 0 && <span className="chip ko">{invalidCount} invalides</span>}
            <span className="chip sel">{selected.size} sélectionnées</span>
            {importedCount > 0 && <span className="chip ok">{importedCount} importées</span>}
          </div>

          <div className="table-wrap">
            <table className="table import">
              <thead>
                <tr>
                  <th>
                    <input type="checkbox" checked={allSelected} onChange={toggleAll} title="Tout sélectionner" />
                  </th>
                  <th>Ligne</th>
                  <th>issueId</th>
                  <th>Type</th>
                  <th>Localisation</th>
                  <th>Description</th>
                  <th>Date</th>
                  <th>Priorité</th>
                  <th>Déclarant</th>
                  <th>Équipe</th>
                  <th>Statut</th>
                  <th>Validation</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.line} className={r.imported ? "row-imported" : r.valid ? "" : "row-invalid"}>
                    <td>
                      <input
                        type="checkbox"
                        disabled={!r.valid || !!r.imported}
                        checked={selected.has(r.line)}
                        onChange={() => toggle(r.line)}
                      />
                    </td>
                    <td className="muted">{r.line}</td>
                    <td className="ref">{r.data.issueRef || "—"}</td>
                    <td>{typeLabel(r.data.issueType)}</td>
                    <td className="ellipsis">{r.data.location}</td>
                    <td className="ellipsis">{r.data.description}</td>
                    <td>{r.data.reportDate ? formatDate(r.data.reportDate, false) : "—"}</td>
                    <td>{PRIORITY_LABELS[r.data.priority] ?? "—"}</td>
                    <td>{r.data.reportedBy}</td>
                    <td>{r.data.assignedTo || "—"}</td>
                    <td>{STATUS_LABELS[r.data.status] ?? "—"}</td>
                    <td className="validation">
                      {r.imported ? (
                        <span className="ok">✔ importé</span>
                      ) : r.valid ? (
                        <span className="ok">✔ valide</span>
                      ) : (
                        <ul className="errors">
                          {r.errors.map((e, i) => (
                            <li key={i}>{e}</li>
                          ))}
                        </ul>
                      )}
                      {r.warnings.map((w, i) => (
                        <div key={i} className="warn small">
                          ⚠ {w}
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="row gap wrap import-actions">
            <button className="btn primary big" disabled={!canImport || busy || selected.size === 0} onClick={submit}>
              {busy
                ? `Import en cours… lot ${progress?.batch}/${progress?.total}`
                : `⛓️ Enregistrer ${selected.size} signalement(s) sur la blockchain`}
            </button>
            {progress?.finished && (
              <span className="muted">
                {progress.done} signalement(s) enregistré(s) en {progress.total} transaction(s).
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
