import * as XLSX from "xlsx";
import {
  ISSUE_TYPES,
  MAX_SHORT_LEN,
  MAX_TEXT_LEN,
  PRIORITIES,
  STATUSES,
  looksLikePersonalData,
} from "./constants.js";

/** Colonnes attendues (cf. énoncé, section 5 « Modèle de données »). */
export const COLUMNS = [
  "issueId",
  "issueType",
  "location",
  "description",
  "reportDate",
  "priority",
  "reportedBy",
  "assignedTo",
  "status",
];
const REQUIRED_COLUMNS = ["issueId", "issueType", "location", "description", "reportDate", "priority", "reportedBy"];

const norm = (s) => String(s ?? "").toLowerCase().replace(/[\s_-]/g, "");

const PRIORITY_ALIASES = {
  low: "Low", basse: "Low", faible: "Low",
  medium: "Medium", moyenne: "Medium", normale: "Medium",
  high: "High", haute: "High", elevee: "High", élevée: "High",
  critical: "Critical", critique: "Critical", urgent: "Critical",
};
const STATUS_ALIASES = {
  reported: "Reported", signale: "Reported", signalé: "Reported",
  assigned: "Assigned", affecte: "Assigned", affecté: "Assigned",
  inprogress: "InProgress", encours: "InProgress",
  resolved: "Resolved", resolu: "Resolved", résolu: "Resolved",
  closed: "Closed", cloture: "Closed", clôturé: "Closed",
};
const TYPE_ALIASES = Object.fromEntries(Object.keys(ISSUE_TYPES).map((t) => [norm(t), t]));

/** Lecture du fichier côté client (aucun envoi serveur). */
export async function readSpreadsheet(file) {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array" });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) throw new Error("Le fichier ne contient aucune feuille.");

  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: "", blankrows: false });
  if (matrix.length < 2) throw new Error("Le fichier ne contient aucune ligne de données.");

  // Association en-têtes du fichier -> colonnes attendues (insensible à la casse / espaces)
  const headerRow = matrix[0].map((h) => String(h).trim());
  const columnIndex = {};
  headerRow.forEach((h, i) => {
    const match = COLUMNS.find((c) => norm(c) === norm(h));
    if (match && columnIndex[match] === undefined) columnIndex[match] = i;
  });
  const missing = REQUIRED_COLUMNS.filter((c) => columnIndex[c] === undefined);
  if (missing.length) {
    throw new Error(`Colonnes manquantes : ${missing.join(", ")}. En-têtes trouvés : ${headerRow.join(", ") || "(aucun)"}`);
  }

  const rows = matrix.slice(1).map((cells, i) => {
    const raw = {};
    for (const col of COLUMNS) raw[col] = columnIndex[col] === undefined ? "" : cells[columnIndex[col]];
    return { line: i + 2, raw }; // numéro de ligne Excel (en-tête = 1)
  });

  return { sheetName, fileName: file.name, headers: headerRow, rows };
}

/** Convertit une date Excel (numéro de série, Date ou texte) en timestamp Unix UTC (secondes). */
export function parseReportDate(value) {
  if (value === "" || value === null || value === undefined) return null;
  let y, m, d;
  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed) return null;
    ({ y, m, d } = parsed);
  } else if (value instanceof Date) {
    y = value.getFullYear();
    m = value.getMonth() + 1;
    d = value.getDate();
  } else {
    const s = String(value).trim();
    let match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (match) [, y, m, d] = match.map(Number);
    else if ((match = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) [, d, m, y] = match.map(Number); // JJ/MM/AAAA
    else return null;
  }
  const ts = Date.UTC(y, m - 1, d);
  const check = new Date(ts);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return Math.floor(ts / 1000);
}

const str = (v) => (v === null || v === undefined ? "" : String(v).trim());

/** Valide et normalise toutes les lignes ; détecte aussi les doublons internes au fichier. */
export function validateRows(rows) {
  const refCount = {};
  rows.forEach((r) => {
    const ref = str(r.raw.issueId);
    if (ref) refCount[ref] = (refCount[ref] || 0) + 1;
  });
  const nowSec = Math.floor(Date.now() / 1000);

  return rows.map(({ line, raw }) => {
    const errors = [];
    const warnings = [];

    const issueRef = str(raw.issueId);
    const typeRaw = str(raw.issueType);
    const issueType = TYPE_ALIASES[norm(typeRaw)] ?? typeRaw;
    const location = str(raw.location);
    const description = str(raw.description);
    const reportDate = parseReportDate(raw.reportDate);
    const priority = PRIORITY_ALIASES[norm(raw.priority)] ?? null;
    const reportedBy = str(raw.reportedBy);
    const assignedTo = str(raw.assignedTo);
    const status = str(raw.status) === "" ? "Reported" : STATUS_ALIASES[norm(raw.status)] ?? null;

    const requireText = (value, label, max) => {
      if (!value) errors.push(`${label} obligatoire`);
      else if (value.length > max) errors.push(`${label} > ${max} caractères`);
    };

    requireText(issueRef, "issueId", MAX_SHORT_LEN);
    if (issueRef && refCount[issueRef] > 1) errors.push("issueId en double dans le fichier");
    requireText(issueType, "issueType", MAX_SHORT_LEN);
    if (issueType && !ISSUE_TYPES[issueType]) warnings.push(`Type « ${issueType} » non standard`);
    requireText(location, "location", MAX_TEXT_LEN);
    requireText(description, "description", MAX_TEXT_LEN);
    if (reportDate === null) errors.push("reportDate invalide (format AAAA-MM-JJ attendu)");
    else if (reportDate > nowSec + 86400) errors.push("reportDate dans le futur");
    if (!priority) errors.push(`priority invalide « ${str(raw.priority)} » (Low/Medium/High/Critical)`);
    requireText(reportedBy, "reportedBy", MAX_SHORT_LEN);
    if (looksLikePersonalData(reportedBy) || looksLikePersonalData(description) || looksLikePersonalData(location)) {
      errors.push("Donnée personnelle détectée (email / téléphone) : interdit on-chain");
    }
    if (assignedTo.length > MAX_SHORT_LEN) errors.push(`assignedTo > ${MAX_SHORT_LEN} caractères`);
    if (!status) errors.push(`status invalide « ${str(raw.status)} »`);
    else if (status !== "Reported" && !assignedTo) errors.push(`status « ${status} » exige une équipe (assignedTo)`);

    return {
      line,
      data: { issueRef, issueType, location, description, reportDate, priority, reportedBy, assignedTo, status },
      errors,
      warnings,
      valid: errors.length === 0,
    };
  });
}

/** Structure IssueInput attendue par importIssues(). */
export function toContractInput(d) {
  return {
    issueRef: d.issueRef,
    issueType: d.issueType,
    location: d.location,
    description: d.description,
    reportDate: BigInt(d.reportDate),
    priority: PRIORITIES.indexOf(d.priority),
    reportedBy: d.reportedBy,
    assignedTo: d.assignedTo,
    status: STATUSES.indexOf(d.status),
  };
}
