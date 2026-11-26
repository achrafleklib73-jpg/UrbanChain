import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useWallet } from "./lib/useWallet";
import {
  CHAIN_ID,
  CONTRACT_ADDRESS,
  NETWORK,
  decodeError,
  explorerAddress,
  fetchAllIssues,
  getReadContract,
  getReadProvider,
  getWriteContract,
  isConfigured,
} from "./lib/contract";
import { STATUSES, STATUS_LABELS, shortAddr } from "./lib/constants";
import WalletButton from "./components/WalletButton";
import IssueList from "./components/IssueList";
import IssueDetail from "./components/IssueDetail";
import ReportForm from "./components/ReportForm";
import ManagePanel from "./components/ManagePanel";
import ImportPanel from "./components/ImportPanel";
import EventLog from "./components/EventLog";
import Toasts from "./components/Toasts";

const TABS = [
  { id: "issues", label: "Signalements", icon: "📋" },
  { id: "report", label: "Signaler", icon: "➕" },
  { id: "manage", label: "Gestion municipale", icon: "🏛️" },
  { id: "import", label: "Import Excel", icon: "📥" },
  { id: "events", label: "Journal on-chain", icon: "⛓️" },
];

// Liens partageables : #/events, #/import… ou #/issue/3 (consultation publique d'un signalement)
function parseHash() {
  const [, kind, value] = window.location.hash.split("/");
  if (kind === "issue" && /^\d+$/.test(value ?? "")) return { tab: "issues", issue: Number(value) };
  if (TABS.some((t) => t.id === kind)) return { tab: kind, issue: null };
  return { tab: "issues", issue: null };
}

export default function App() {
  const wallet = useWallet();
  const initial = useMemo(parseHash, []);
  const [tab, setTabState] = useState(initial.tab);
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [selectedId, setSelectedIdState] = useState(initial.issue);
  const [roles, setRoles] = useState({ isMunicipality: false, isOwner: false });
  const [toasts, setToasts] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const toastSeq = useRef(0);
  const tabRef = useRef(initial.tab);

  const setTab = useCallback((t) => {
    tabRef.current = t;
    setTabState(t);
    window.history.replaceState(null, "", `#/${t}`);
  }, []);
  const setSelectedId = useCallback((id) => {
    setSelectedIdState(id);
    window.history.replaceState(null, "", id === null ? `#/${tabRef.current}` : `#/issue/${id}`);
  }, []);

  useEffect(() => {
    const onHash = () => {
      const h = parseHash();
      tabRef.current = h.tab;
      setTabState(h.tab);
      setSelectedIdState(h.issue);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // ---------------------------------------------------------------- toasts
  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const notify = useCallback(
    (kind, message, extra = {}) => {
      const id = ++toastSeq.current;
      setToasts((t) => [...t.filter((x) => x.id !== extra.replace), { id, kind, message, ...extra }]);
      if (kind !== "pending") setTimeout(() => dismiss(id), kind === "error" ? 9000 : 6000);
      return id;
    },
    [dismiss]
  );

  // ---------------------------------------------------------------- données
  const loadIssues = useCallback(async () => {
    if (!isConfigured) return;
    setLoading(true);
    try {
      setIssues(await fetchAllIssues());
      setLoadError(null);
    } catch (e) {
      setLoadError(decodeError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadIssues();
  }, [loadIssues]);

  // Rafraîchissement automatique à chaque événement émis par le contrat
  useEffect(() => {
    if (!isConfigured) return;
    const provider = getReadProvider();
    let timer;
    const onLog = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        loadIssues();
        setRefreshKey((k) => k + 1);
      }, 400);
    };
    const filter = { address: CONTRACT_ADDRESS };
    provider.on(filter, onLog).catch(() => {});
    return () => {
      clearTimeout(timer);
      provider.off(filter, onLog).catch(() => {});
    };
  }, [loadIssues]);

  // Rôles du compte connecté
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!wallet.account || !isConfigured) {
        setRoles({ isMunicipality: false, isOwner: false });
        return;
      }
      try {
        const c = getReadContract();
        const [isMunicipality, owner] = await Promise.all([c.isMunicipality(wallet.account), c.owner()]);
        if (!cancelled) setRoles({ isMunicipality, isOwner: owner.toLowerCase() === wallet.account.toLowerCase() });
      } catch {
        if (!cancelled) setRoles({ isMunicipality: false, isOwner: false });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [wallet.account, refreshKey]);

  // ---------------------------------------------------------------- transactions
  /**
   * Exécute une transaction avec gestion complète des erreurs :
   * pré-contrôles wallet/réseau, signature, envoi, minage, décodage des reverts.
   */
  const runTx = useCallback(
    async (label, send) => {
      if (!wallet.account || !wallet.signer) {
        notify("error", "Connectez votre wallet MetaMask pour effectuer cette action.");
        return null;
      }
      if (wallet.wrongNetwork) {
        notify("error", `Mauvais réseau : basculez MetaMask sur ${NETWORK.name} (chainId ${CHAIN_ID}).`);
        return null;
      }
      const pendingId = notify("pending", `${label} — signature dans MetaMask…`);
      try {
        const contract = getWriteContract(wallet.signer);
        const tx = await send(contract);
        notify("pending", `${label} — transaction envoyée, en attente de confirmation…`, {
          replace: pendingId,
          hash: tx.hash,
        });
        dismiss(pendingId);
        const receipt = await tx.wait();
        setToasts((t) => t.filter((x) => x.hash !== tx.hash));
        if (receipt.status !== 1) throw new Error("La transaction a échoué (status 0).");
        notify("success", `${label} — confirmé au bloc ${receipt.blockNumber}.`, { hash: tx.hash });
        await loadIssues();
        setRefreshKey((k) => k + 1);
        return { receipt, contract };
      } catch (e) {
        console.error(e);
        dismiss(pendingId);
        setToasts((t) => t.filter((x) => x.kind !== "pending"));
        notify("error", `${label} — ${decodeError(e)}`);
        return null;
      }
    },
    [wallet.account, wallet.signer, wallet.wrongNetwork, notify, dismiss, loadIssues]
  );

  // ---------------------------------------------------------------- stats
  const stats = useMemo(() => {
    const s = Object.fromEntries(STATUSES.map((k) => [k, 0]));
    issues.forEach((i) => s[i.status]++);
    return s;
  }, [issues]);

  const openIssue = (id) => setSelectedId(id);

  const ctx = { wallet, roles, runTx, notify, issues, loadIssues, refreshKey, openIssue };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">🏙️</span>
          <div>
            <h1>UrbanChain</h1>
            <p>Registre décentralisé des signalements urbains</p>
          </div>
        </div>
        <div className="topbar-right">
          <span className={`net-badge ${wallet.wrongNetwork ? "bad" : ""}`} title={`chainId ${CHAIN_ID}`}>
            <span className="dot" /> {NETWORK.name}
          </span>
          <WalletButton wallet={wallet} roles={roles} />
        </div>
      </header>

      {!isConfigured && (
        <div className="banner error">
          <strong>Contrat non configuré.</strong> Déployez-le avec <code>npm run deploy:local</code> dans{" "}
          <code>blockchain/</code> : l'adresse et l'ABI seront écrites dans{" "}
          <code>frontend/src/contracts/UrbanIssueRegistry.json</code>.
        </div>
      )}
      {!wallet.hasProvider && (
        <div className="banner info">
          MetaMask n'est pas détecté : consultation publique en lecture seule.{" "}
          <a href="https://metamask.io/download/" target="_blank" rel="noreferrer">
            Installer MetaMask
          </a>{" "}
          pour signaler ou gérer.
        </div>
      )}
      {wallet.wrongNetwork && (
        <div className="banner warn">
          MetaMask est connecté au réseau {wallet.chainId}, mais le contrat est sur {NETWORK.name} ({CHAIN_ID}).{" "}
          <button className="btn small" onClick={wallet.switchNetwork}>
            Changer de réseau
          </button>
        </div>
      )}
      {wallet.error && <div className="banner warn">{wallet.error}</div>}
      {loadError && (
        <div className="banner error">
          Lecture de la blockchain impossible : {loadError}{" "}
          <button className="btn small" onClick={loadIssues}>
            Réessayer
          </button>
        </div>
      )}

      <section className="stats">
        <div className="stat total">
          <span className="stat-value">{issues.length}</span>
          <span className="stat-label">Total</span>
        </div>
        {STATUSES.map((s) => (
          <div key={s} className={`stat st-${s}`}>
            <span className="stat-value">{stats[s]}</span>
            <span className="stat-label">{STATUS_LABELS[s]}</span>
          </div>
        ))}
      </section>

      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t.id} className={`tab ${tab === t.id ? "active" : ""}`} onClick={() => setTab(t.id)}>
            <span aria-hidden>{t.icon}</span> {t.label}
            {t.id === "manage" && roles.isMunicipality && <span className="tab-pill">agent</span>}
          </button>
        ))}
      </nav>

      <main className="content">
        {tab === "issues" && <IssueList {...ctx} loading={loading} />}
        {tab === "report" && <ReportForm {...ctx} onCreated={(id) => setSelectedId(id)} />}
        {tab === "manage" && <ManagePanel {...ctx} />}
        {tab === "import" && <ImportPanel {...ctx} />}
        {tab === "events" && <EventLog {...ctx} />}
      </main>

      {selectedId !== null && <IssueDetail id={selectedId} onClose={() => setSelectedId(null)} {...ctx} />}

      <footer className="footer">
        Contrat UrbanIssueRegistry :{" "}
        {explorerAddress(CONTRACT_ADDRESS) ? (
          <a href={explorerAddress(CONTRACT_ADDRESS)} target="_blank" rel="noreferrer">
            <code>{CONTRACT_ADDRESS}</code>
          </a>
        ) : (
          <code title={CONTRACT_ADDRESS}>{CONTRACT_ADDRESS || "—"}</code>
        )}{" "}
        · {NETWORK.name} · Données fictives uniquement — aucune donnée personnelle on-chain.
        {wallet.account && <> · Connecté : {shortAddr(wallet.account)}</>}
      </footer>

      <Toasts toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
