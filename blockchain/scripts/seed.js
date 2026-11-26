/**
 * Données fictives de démonstration : quelques signalements à différents stades.
 * Usage : npx hardhat run scripts/seed.js --network localhost (après deploy.js)
 */
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const Status = { Reported: 0, Assigned: 1, InProgress: 2, Resolved: 3, Closed: 4 };
const Priority = { Low: 0, Medium: 1, High: 2, Critical: 3 };

async function main() {
  const { ethers, network } = hre;
  const file = path.join(__dirname, "..", "deployments", `${network.name}.json`);
  if (!fs.existsSync(file)) throw new Error(`Aucun déploiement trouvé (${file}). Lancez d'abord deploy.js.`);
  const { address } = JSON.parse(fs.readFileSync(file, "utf8"));

  const [municipality, , citizenA, citizenB] = await ethers.getSigners();
  const registry = await ethers.getContractAt("UrbanIssueRegistry", address);

  const send = async (label, txPromise) => {
    const tx = await txPromise;
    await tx.wait();
    console.log(`✓ ${label}`);
  };

  // 1. Panne d'éclairage public : scénario complet jusqu'à la clôture
  await send(
    "CITY-2026-101 déclaré",
    registry
      .connect(citizenA)
      .reportIssue("CITY-2026-101", "StreetLight", "Avenue Mohammed V", "Lampadaire éteint depuis 3 nuits", Priority.High, "Citizen01")
  );
  const id1 = await registry.issueCount();
  await send("Équipe affectée", registry.connect(municipality).assignTeam(id1, "UrbanTeam01", "Équipe éclairage dépêchée"));
  await send("En cours", registry.connect(municipality).updateStatus(id1, Status.InProgress, "Technicien sur place"));
  await send("Résolu", registry.connect(municipality).updateStatus(id1, Status.Resolved, "Ampoule et ballast remplacés"));
  await send("Clôturé", registry.connect(municipality).updateStatus(id1, Status.Closed, "Contrôle nocturne OK"));

  // 2. Nid-de-poule en cours de traitement
  await send(
    "CITY-2026-102 déclaré",
    registry
      .connect(citizenB)
      .reportIssue("CITY-2026-102", "Pothole", "Boulevard Hassan II", "Nid-de-poule dangereux près du rond-point", Priority.Critical, "Citizen02")
  );
  const id2 = await registry.issueCount();
  await send("Équipe voirie affectée", registry.connect(municipality).assignTeam(id2, "RoadTeam02", "Priorité critique"));
  await send("En cours", registry.connect(municipality).updateStatus(id2, Status.InProgress, "Balisage installé"));
  await send("Commentaire", registry.connect(municipality).addComment(id2, "Enrobé commandé, livraison demain"));

  // 3. Dépôt sauvage simplement déclaré
  await send(
    "CITY-2026-103 déclaré",
    registry
      .connect(citizenA)
      .reportIssue("CITY-2026-103", "Waste", "Parc de la Ligue Arabe", "Dépôt sauvage de déchets verts", Priority.Medium, "Citizen03")
  );

  console.log(`\n${await registry.issueCount()} signalements sur ${address}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
