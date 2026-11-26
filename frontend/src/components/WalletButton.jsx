import { shortAddr } from "../lib/constants";

export default function WalletButton({ wallet, roles }) {
  if (!wallet.hasProvider) {
    return (
      <a className="btn" href="https://metamask.io/download/" target="_blank" rel="noreferrer">
        🦊 Installer MetaMask
      </a>
    );
  }
  if (!wallet.account) {
    return (
      <button className="btn primary" onClick={wallet.connect} disabled={wallet.connecting}>
        🦊 {wallet.connecting ? "Connexion…" : "Connecter le wallet"}
      </button>
    );
  }
  const role = roles.isOwner ? "Administrateur" : roles.isMunicipality ? "Agent municipal" : "Citoyen";
  return (
    <div className="wallet">
      <span className={`role-badge ${roles.isMunicipality ? "muni" : ""}`}>{role}</span>
      <span className="addr" title={wallet.account}>
        {shortAddr(wallet.account)}
      </span>
      <button className="btn ghost small" onClick={wallet.disconnect} title="Déconnecter">
        ⏏
      </button>
    </div>
  );
}
