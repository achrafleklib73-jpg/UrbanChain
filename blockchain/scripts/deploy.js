/**
 * Déploie UrbanIssueRegistry puis exporte l'adresse + l'ABI :
 *   - blockchain/deployments/<network>.json
 *   - frontend/src/contracts/UrbanIssueRegistry.json (consommé par la DApp)
 *
 * Variable optionnelle MUNICIPALITY_ADDRESSES="0xabc,0xdef" pour accorder
 * le rôle d'agent municipal à d'autres comptes après le déploiement.
 */
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const { ethers, network } = hre;
  const [deployer] = await ethers.getSigners();
  const { chainId } = await ethers.provider.getNetwork();

  console.log(`Réseau      : ${network.name} (chainId ${chainId})`);
  console.log(`Déployeur   : ${deployer.address}`);

  const Registry = await ethers.getContractFactory("UrbanIssueRegistry");
  const registry = await Registry.deploy();
  await registry.waitForDeployment();
  const address = await registry.getAddress();
  const deployTx = registry.deploymentTransaction();
  const receipt = await deployTx.wait();

  console.log(`Contrat     : ${address}`);
  console.log(`Tx          : ${deployTx.hash} (bloc ${receipt.blockNumber})`);

  // Agents municipaux supplémentaires
  const extra = (process.env.MUNICIPALITY_ADDRESSES || "")
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean);
  if (network.name === "localhost" || network.name === "hardhat") {
    // En local, le compte Hardhat #1 devient aussi agent municipal pour la démo.
    const signers = await ethers.getSigners();
    if (signers[1]) extra.push(signers[1].address);
  }
  for (const agent of [...new Set(extra)]) {
    const tx = await registry.setMunicipality(agent, true);
    await tx.wait();
    console.log(`Agent municipal ajouté : ${agent}`);
  }

  const artifact = await hre.artifacts.readArtifact("UrbanIssueRegistry");
  const deployment = {
    contractName: "UrbanIssueRegistry",
    address,
    network: network.name,
    chainId: Number(chainId),
    deployer: deployer.address,
    txHash: deployTx.hash,
    blockNumber: receipt.blockNumber,
    deployedAt: new Date().toISOString(),
  };

  const deploymentsDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(deploymentsDir, { recursive: true });
  fs.writeFileSync(path.join(deploymentsDir, `${network.name}.json`), JSON.stringify(deployment, null, 2));

  const frontendDir = path.join(__dirname, "..", "..", "frontend", "src", "contracts");
  fs.mkdirSync(frontendDir, { recursive: true });
  fs.writeFileSync(
    path.join(frontendDir, "UrbanIssueRegistry.json"),
    JSON.stringify({ ...deployment, abi: artifact.abi }, null, 2)
  );
  console.log("ABI + adresse exportées vers frontend/src/contracts/UrbanIssueRegistry.json");

  if (network.name === "sepolia" && process.env.ETHERSCAN_API_KEY) {
    console.log("Vérification Etherscan dans 30 s...");
    await new Promise((r) => setTimeout(r, 30_000));
    try {
      await hre.run("verify:verify", { address, constructorArguments: [] });
    } catch (e) {
      console.warn("Vérification ignorée :", e.message);
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
