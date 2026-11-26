import { useCallback, useEffect, useState } from "react";
import { BrowserProvider, getAddress } from "ethers";
import { CHAIN_ID, NETWORK } from "./contract.js";

const toHexChain = (id) => `0x${id.toString(16)}`;

/** Connexion MetaMask (EIP-1193) : compte, réseau, signer et changement de réseau. */
export function useWallet() {
  const eth = typeof window !== "undefined" ? window.ethereum : undefined;
  const [account, setAccount] = useState(null);
  const [chainId, setChainId] = useState(null);
  const [signer, setSigner] = useState(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState(null);

  const refresh = useCallback(
    async (accounts) => {
      if (!eth) return;
      try {
        // Nouveau provider à chaque fois : ethers v6 refuse un provider dont le réseau a changé.
        const provider = new BrowserProvider(eth);
        const network = await provider.getNetwork();
        setChainId(Number(network.chainId));
        const list = accounts ?? (await eth.request({ method: "eth_accounts" }));
        if (list && list.length) {
          const addr = getAddress(list[0]);
          setAccount(addr);
          setSigner(await provider.getSigner(addr));
        } else {
          setAccount(null);
          setSigner(null);
        }
      } catch (e) {
        setError(e.message);
      }
    },
    [eth]
  );

  useEffect(() => {
    if (!eth) return;
    refresh();
    const onAccounts = (accs) => refresh(accs);
    const onChain = () => refresh();
    eth.on?.("accountsChanged", onAccounts);
    eth.on?.("chainChanged", onChain);
    return () => {
      eth.removeListener?.("accountsChanged", onAccounts);
      eth.removeListener?.("chainChanged", onChain);
    };
  }, [eth, refresh]);

  const connect = useCallback(async () => {
    if (!eth) {
      setError("MetaMask n'est pas installé.");
      return;
    }
    setConnecting(true);
    setError(null);
    try {
      const accs = await eth.request({ method: "eth_requestAccounts" });
      await refresh(accs);
    } catch (e) {
      setError(e.code === 4001 ? "Connexion refusée." : e.message);
    } finally {
      setConnecting(false);
    }
  }, [eth, refresh]);

  const switchNetwork = useCallback(async () => {
    if (!eth) return;
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: toHexChain(CHAIN_ID) }] });
    } catch (e) {
      if (e.code === 4902 || e?.data?.originalError?.code === 4902) {
        await eth.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: toHexChain(CHAIN_ID),
              chainName: NETWORK.name,
              rpcUrls: [NETWORK.rpc],
              nativeCurrency: NETWORK.currency,
              blockExplorerUrls: NETWORK.explorer ? [NETWORK.explorer] : undefined,
            },
          ],
        });
      } else {
        setError(e.message);
      }
    }
  }, [eth]);

  const disconnect = useCallback(async () => {
    try {
      await eth?.request({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] });
    } catch {
      /* non supporté par tous les wallets */
    }
    setAccount(null);
    setSigner(null);
  }, [eth]);

  return {
    hasProvider: Boolean(eth),
    account,
    chainId,
    signer,
    connecting,
    error,
    wrongNetwork: Boolean(account && chainId !== null && chainId !== CHAIN_ID),
    connect,
    switchNetwork,
    disconnect,
  };
}
