/**
 * Génère les fichiers de test (données 100 % fictives) :
 *   - data/urban_issues.xlsx            15 signalements valides (modèle de l'énoncé)
 *   - data/urban_issues.csv             mêmes données en CSV
 *   - data/urban_issues_with_errors.xlsx  lignes volontairement invalides (démo de la validation)
 *   - frontend/public/urban_issues.xlsx   copie téléchargeable depuis l'interface
 *
 * Usage : npm run sample (depuis frontend/)
 */
import * as XLSX from "xlsx";
import * as fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

XLSX.set_fs(fs);

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const dataDir = path.join(root, "data");
const publicDir = path.join(root, "frontend", "public");
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(publicDir, { recursive: true });

const HEADERS = ["issueId", "issueType", "location", "description", "reportDate", "priority", "reportedBy", "assignedTo", "status"];

const VALID = [
  ["CITY-2026-001", "StreetLight", "Avenue Mohammed V", "Streetlight not working", "2026-11-19", "High", "Citizen01", "UrbanTeam01", "Reported"],
  ["CITY-2026-002", "Pothole", "Boulevard Hassan II", "Deep pothole near the roundabout", "2026-11-18", "Critical", "Citizen02", "RoadTeam01", "Assigned"],
  ["CITY-2026-003", "Waste", "Place des Nations Unies", "Overflowing waste containers", "2026-11-17", "Medium", "Citizen03", "", "Reported"],
  ["CITY-2026-004", "WaterLeak", "Rue de Fès", "Water leak on the sidewalk", "2026-11-16", "High", "Citizen04", "WaterTeam01", "InProgress"],
  ["CITY-2026-005", "Traffic", "Carrefour Zerktouni", "Traffic light stuck on red", "2026-11-15", "Critical", "Citizen05", "UrbanTeam02", "InProgress"],
  ["CITY-2026-006", "GreenSpace", "Parc de la Ligue Arabe", "Fallen tree branch on footpath", "2026-11-14", "Medium", "Citizen06", "GreenTeam01", "Resolved"],
  ["CITY-2026-007", "Vandalism", "Arrêt de bus Anfa", "Broken bus shelter glass", "2026-11-13", "Low", "Citizen07", "", "Reported"],
  ["CITY-2026-008", "StreetLight", "Rue Ibn Battouta", "Flickering street lamp", "2026-11-12", "Low", "Citizen08", "UrbanTeam01", "Closed"],
  ["CITY-2026-009", "Pothole", "Avenue des FAR", "Cracked asphalt lane 2", "2026-11-11", "Medium", "Citizen09", "", "Reported"],
  ["CITY-2026-010", "Waste", "Marché central", "Illegal dumping behind the market", "2026-11-10", "High", "Citizen10", "CleanTeam01", "Assigned"],
  ["CITY-2026-011", "WaterLeak", "Boulevard d'Anfa", "Broken fire hydrant", "2026-11-09", "Critical", "Citizen11", "", "Reported"],
  ["CITY-2026-012", "Traffic", "Rond-point Maârif", "Missing stop sign", "2026-11-08", "High", "Citizen12", "RoadTeam02", "Resolved"],
  ["CITY-2026-013", "GreenSpace", "Jardin Murdoch", "Broken irrigation sprinkler", "2026-11-07", "Low", "Citizen13", "", "Reported"],
  ["CITY-2026-014", "StreetLight", "Corniche Ain Diab", "Three lamps off in a row", "2026-11-06", "High", "Citizen14", "", "Reported"],
  ["CITY-2026-015", "Other", "Rue Allal Ben Abdallah", "Damaged public bench", "2026-11-05", "Low", "Citizen15", "", "Reported"],
];

const WITH_ERRORS = [
  ["CITY-2026-101", "StreetLight", "Avenue Mohammed V", "Lamp post leaning dangerously", "2026-11-19", "High", "Citizen20", "", "Reported"],
  ["CITY-2026-102", "Pothole", "", "Missing location", "2026-11-18", "Medium", "Citizen21", "", "Reported"],
  ["CITY-2026-103", "Waste", "Rue de Tanger", "Invalid priority value", "2026-11-17", "Urgentissime", "Citizen22", "", "Reported"],
  ["CITY-2026-104", "Traffic", "Rue de Rabat", "Invalid date", "2026-13-45", "Low", "Citizen23", "", "Reported"],
  ["CITY-2026-105", "WaterLeak", "Rue d'Agadir", "In progress without team", "2026-11-15", "High", "Citizen24", "", "InProgress"],
  ["CITY-2026-105", "WaterLeak", "Rue d'Agadir", "Duplicate issueId in the file", "2026-11-15", "High", "Citizen25", "", "Reported"],
  ["CITY-2026-107", "Waste", "Rue de Meknès", "Contact me at someone@example.com", "2026-11-14", "Low", "Citizen26", "", "Reported"],
  ["CITY-2026-108", "Pothole", "Rue d'Oujda", "Report dated in the future", "2030-01-01", "Low", "Citizen27", "", "Reported"],
  ["", "Other", "Rue de Safi", "Missing issueId", "2026-11-12", "Low", "Citizen28", "", "Reported"],
  ["CITY-2026-110", "GreenSpace", "Parc Yasmina", "Valid row: dead tree to remove", "2026-11-11", "Medium", "Citizen29", "GreenTeam01", "Assigned"],
];

function writeWorkbook(rows, file) {
  // reportDate saisi en vraie date Excel (et non en texte), comme dans un vrai export
  const aoa = [HEADERS, ...rows.map((r) => r.map((v, i) => (i === 4 && /^\d{4}-\d{2}-\d{2}$/.test(v) && !v.startsWith("2026-13") ? new Date(`${v}T00:00:00Z`) : v)))];
  const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true, dateNF: "yyyy-mm-dd", UTC: true });
  ws["!cols"] = [16, 13, 26, 38, 12, 10, 12, 14, 12].map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "urban_issues");
  XLSX.writeFile(wb, file);
  console.log("✓", path.relative(root, file));
}

writeWorkbook(VALID, path.join(dataDir, "urban_issues.xlsx"));
writeWorkbook(WITH_ERRORS, path.join(dataDir, "urban_issues_with_errors.xlsx"));
fs.copyFileSync(path.join(dataDir, "urban_issues.xlsx"), path.join(publicDir, "urban_issues.xlsx"));
console.log("✓", path.relative(root, path.join(publicDir, "urban_issues.xlsx")));

const csv = [HEADERS, ...VALID]
  .map((r) => r.map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(","))
  .join("\n");
fs.writeFileSync(path.join(dataDir, "urban_issues.csv"), csv + "\n", "utf8");
console.log("✓", path.relative(root, path.join(dataDir, "urban_issues.csv")));
