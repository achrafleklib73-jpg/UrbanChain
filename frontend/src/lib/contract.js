import { Contract, Interface, JsonRpcProvider, Network, isError } from "ethers";
import { ACTIONS, PRIORITIES, STATUSES, STATUS_LABELS } from "./constants.js";

// Le fichier est généré par `blockchain/scripts/deploy.js`. import.meta.glob évite
// une erreur de build tant que le contrat n'a pas encore été déployé.
const modules = import.meta.glob("../contracts/*.json", { eager: true });
const deployment = Object.values(modules)[0]?.default ?? null;

export const ABI = deployment?.abi ?? [];
export const CONTRACT_ADDRESS = import.meta.env.VITE_CONTRACT_ADDRESS || deployment?.address || "";
export const CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID || deployment?.chainId || 31337);
export const DEPLOY_BLOCK = Number(deployment?.blockNumber ?? 0);
export const isConfigured = Boolean(CONTRACT_ADDRESS && ABI.length);

export const NETWORKS = {
  31337: {
    name: "Hardhat Local",
    rpc: "http://127.0.0.1:8545",
    explorer: null,
    currency: { name: "Ether", symbol: "ETH", decimals: 18 },
  },
  11155111: {
    name: "Sepolia",
    rpc: "https://ethereum-sepolia-rpc.publicnode.com",
    explorer: "https://sepolia.etherscan.io",
    currency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 },
  },
};
export const NETWORK = NETWORKS[CHAIN_ID] ?? { name: `Chain ${CHAIN_ID}`, rpc: "", explorer: null };

export const explorerTx = (hash) => (NETWORK.explorer ? `${NETWORK.explorer}/tx/${hash}` : null);
export const explorerAddress = (addr) => (NETWORK.explorer ? `${NETWORK.explorer}/address/${addr}` : null);

// -----------------------------------------------------------------------------
// Fournisseurs / instances de contrat
// -----------------------------------------------------------------------------

let readProvider;
/** Provider en lecture seule : la consultation publique ne nécessite pas de wallet. */
export function getReadProvider() {
  if (!readProvider) {
    const url = import.meta.env.VITE_RPC_URL || NETWORK.rpc;
    readProvider = new JsonRpcProvider(url, Network.from(CHAIN_ID), { staticNetwork: true });
    readProvider.pollingInterval = 2000;
  }
  return readProvider;
}

export const getReadContract = () => new Contract(CONTRACT_ADDRESS, ABI, getReadProvider());
export const getWriteContract = (signer) => new Contract(CONTRACT_ADDRESS, ABI, signer);
export const contractInterface = new Interface(ABI);

// -----------------------------------------------------------------------------
// Normalisation des structures Solidity -> objets JS
// -----------------------------------------------------------------------------

export function toIssue(raw) {
  return {
    id: Number(raw.id),
    issueRef: raw.issueRef,
    issueType: raw.issueType,
    location: raw.location,
    description: raw.description,
    reportDate: Number(raw.reportDate),
    priority: PRIORITIES[Number(raw.priority)],
    reportedBy: raw.reportedBy,
    assignedTo: raw.assignedTo,
    status: STATUSES[Number(raw.status)],
    reporter: raw.reporter,
    createdAt: Number(raw.createdAt),
    updatedAt: Number(raw.updatedAt),
  };
}

export function toHistory(raw) {
  return {
    action: ACTIONS[Number(raw.action)],
    status: STATUSES[Number(raw.status)],
    assignedTo: raw.assignedTo,
    comment: raw.comment,
    actor: raw.actor,
    timestamp: Number(raw.timestamp),
  };
}

export async function fetchAllIssues(contract = getReadContract()) {
  const count = Number(await contract.issueCount());
  const PAGE = 100;
  const pages = [];
  for (let offset = 0; offset < count; offset += PAGE) pages.push(contract.getIssues(offset, PAGE));
  const results = await Promise.all(pages);
  return results.flat().map(toIssue);
}

// -----------------------------------------------------------------------------
// Gestion des erreurs de transaction
// -----------------------------------------------------------------------------

const statusLabel = (v) => STATUS_LABELS[STATUSES[Number(v)]] ?? v;

const CUSTOM_ERRORS = {
  NotOwner: () => "Action réservée au propriétaire du contrat.",
  NotMunicipality: () => "Action réservée aux agents municipaux : ce compte n'a pas le rôle requis.",
  ZeroAddress: () => "Adresse invalide (adresse zéro).",
  IssueNotFound: ([id]) => `Signalement #${id} introuvable.`,
  IssueRefNotFound: ([ref]) => `Aucun signalement avec l'identifiant « ${ref} ».`,
  DuplicateIssueRef: ([ref]) => `L'identifiant « ${ref} » existe déjà sur la blockchain.`,
  EmptyField: ([f]) => `Le champ « ${f} » est obligatoire.`,
  FieldTooLong: ([f, max]) => `Le champ « ${f} » dépasse ${max} caractères.`,
  InvalidReportDate: () => "Date de signalement invalide (vide ou dans le futur).",
  InvalidStatusTransition: ([from, to]) => `Transition interdite : ${statusLabel(from)} → ${statusLabel(to)}.`,
  AssignmentRequired: () => "Une équipe d'intervention doit d'abord être affectée.",
  AssignmentNotAllowed: ([s]) => `Impossible d'affecter une équipe à un signalement « ${statusLabel(s)} ».`,
  EmptyBatch: () => "Aucun signalement à importer.",
  BatchTooLarge: ([n, max]) => `Lot trop volumineux (${n} > ${max}).`,
};

function findRevertData(err, depth = 0) {
  if (!err || depth > 6) return null;
  if (typeof err === "string") return /^0x[0-9a-fA-F]{8,}$/.test(err) ? err : null;
  if (typeof err !== "object") return null;
  for (const key of ["data", "error", "info", "cause", "originalError"]) {
    const found = findRevertData(err[key], depth + 1);
    if (found) return found;
  }
  return null;
}

function collectMessages(err, depth = 0, out = []) {
  if (!err || typeof err !== "object" || depth > 6) return out;
  if (typeof err.message === "string" && err.message) out.push(err.message);
  for (const key of ["error", "info", "cause", "data", "originalError", "payload"]) {
    collectMessages(err[key], depth + 1, out);
  }
  return out;
}

/** Transforme n'importe quelle erreur ethers/MetaMask en message lisible (FR). */
export function decodeError(err) {
  if (!err) return "Erreur inconnue.";
  if (isError(err, "ACTION_REJECTED") || err.code === 4001 || err?.info?.error?.code === 4001) {
    return "Transaction refusée dans le wallet.";
  }

  const fmt = (name, args) => (CUSTOM_ERRORS[name] ? CUSTOM_ERRORS[name]([...(args ?? [])]) : `Erreur du contrat : ${name}`);
  if (err.revert?.name) return fmt(err.revert.name, err.revert.args);

  const data = findRevertData(err);
  if (data) {
    try {
      const parsed = contractInterface.parseError(data);
      if (parsed) return fmt(parsed.name, parsed.args);
    } catch {
      /* données non décodables */
    }
  }

  if (isError(err, "INSUFFICIENT_FUNDS")) return "Fonds insuffisants pour payer les frais de gas.";
  // MetaMask enveloppe souvent la vraie erreur RPC (ethers : « could not coalesce error ») :
  // on rassemble tous les messages imbriqués pour retrouver la cause réelle.
  const nested = collectMessages(err).join(" | ");
  const inner = collectMessages(err).find((m) => !/could not coalesce|internal json-rpc error/i.test(m));
  const msg =
    (/could not coalesce/i.test(err.shortMessage || "") && inner) ||
    err.shortMessage || err.info?.error?.message || err.reason || err.message || String(err);
  if (/nonce/i.test(nested)) {
    return "Nonce désynchronisé (nœud Hardhat redémarré ?). Dans MetaMask : Paramètres › Avancé › Effacer les données d'activité.";
  }
  if (isError(err, "NETWORK_ERROR") || /failed to fetch|ECONNREFUSED|could not detect network/i.test(msg)) {
    return "Nœud blockchain injoignable. Vérifiez que `npx hardhat node` tourne (ou l'URL RPC).";
  }
  return msg;
}
