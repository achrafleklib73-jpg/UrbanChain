// Ordre identique aux enums Solidity (UrbanIssueRegistry.sol)
export const STATUSES = ["Reported", "Assigned", "InProgress", "Resolved", "Closed"];
export const PRIORITIES = ["Low", "Medium", "High", "Critical"];
export const ACTIONS = ["Created", "Imported", "Assigned", "StatusChanged", "Comment"];

export const STATUS_LABELS = {
  Reported: "Signalé",
  Assigned: "Affecté",
  InProgress: "En cours",
  Resolved: "Résolu",
  Closed: "Clôturé",
};

export const PRIORITY_LABELS = {
  Low: "Basse",
  Medium: "Moyenne",
  High: "Haute",
  Critical: "Critique",
};

export const ACTION_LABELS = {
  Created: "Signalement créé",
  Imported: "Importé depuis un fichier",
  Assigned: "Équipe affectée",
  StatusChanged: "Changement de statut",
  Comment: "Commentaire d'intervention",
};

export const ISSUE_TYPES = {
  StreetLight: { label: "Éclairage public", icon: "💡" },
  Pothole: { label: "Voirie / nid-de-poule", icon: "🕳️" },
  Waste: { label: "Déchets / propreté", icon: "🗑️" },
  WaterLeak: { label: "Fuite d'eau", icon: "💧" },
  Traffic: { label: "Signalisation / feux", icon: "🚦" },
  GreenSpace: { label: "Espaces verts", icon: "🌳" },
  Vandalism: { label: "Mobilier urbain / vandalisme", icon: "🪧" },
  Other: { label: "Autre", icon: "📌" },
};

export const typeLabel = (t) => ISSUE_TYPES[t]?.label ?? t;
export const typeIcon = (t) => ISSUE_TYPES[t]?.icon ?? "📌";

/** Transitions autorisées par updateStatus() (Reported → Assigned passe par assignTeam). */
export function nextStatuses(status) {
  switch (status) {
    case "Assigned":
      return ["InProgress"];
    case "InProgress":
      return ["Resolved"];
    case "Resolved":
      return ["Closed", "InProgress"];
    default:
      return [];
  }
}

export const canAssign = (status) => ["Reported", "Assigned", "InProgress"].includes(status);

export const MAX_SHORT_LEN = 64;
export const MAX_TEXT_LEN = 500;
export const IMPORT_BATCH_SIZE = 20; // ≤ MAX_BATCH (50) du contrat, reste confortable en gas

export const shortAddr = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");

export const formatDate = (ts, withTime = true) => {
  if (!ts) return "—";
  const d = new Date(Number(ts) * 1000);
  return withTime
    ? d.toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })
    : d.toLocaleDateString("fr-FR", { dateStyle: "medium", timeZone: "UTC" });
};

/** Détection basique de données personnelles (à ne jamais stocker on-chain). */
export function looksLikePersonalData(value) {
  if (!value) return false;
  const email = /[^\s@]+@[^\s@]+\.[^\s@]+/;
  const phone = /(\+?\d[\d\s.-]{7,}\d)/;
  return email.test(value) || phone.test(value);
}
