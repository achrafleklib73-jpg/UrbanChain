const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");

const Status = { Reported: 0n, Assigned: 1n, InProgress: 2n, Resolved: 3n, Closed: 4n };
const Priority = { Low: 0n, Medium: 1n, High: 2n, Critical: 3n };
const Action = { Created: 0n, Imported: 1n, Assigned: 2n, StatusChanged: 3n, Comment: 4n };

describe("UrbanIssueRegistry", function () {
  async function deployFixture() {
    const [owner, agent, citizen, stranger] = await ethers.getSigners();
    const Registry = await ethers.getContractFactory("UrbanIssueRegistry");
    const registry = await Registry.deploy();
    await registry.setMunicipality(agent.address, true);
    return { registry, owner, agent, citizen, stranger };
  }

  async function reportedFixture() {
    const ctx = await deployFixture();
    await ctx.registry
      .connect(ctx.citizen)
      .reportIssue("CITY-2026-001", "StreetLight", "Avenue Mohammed V", "Streetlight not working", Priority.High, "Citizen01");
    return ctx;
  }

  const sampleInput = (overrides = {}) => ({
    issueRef: "CITY-2026-010",
    issueType: "Pothole",
    location: "Boulevard Zerktouni",
    description: "Large pothole",
    reportDate: 1795046400n, // 2026-11-19
    priority: Priority.Medium,
    reportedBy: "Citizen05",
    assignedTo: "",
    status: Status.Reported,
    ...overrides,
  });

  // -------------------------------------------------------------------------
  describe("Déploiement & rôles", function () {
    it("définit le déployeur comme owner et agent municipal", async function () {
      const { registry, owner } = await loadFixture(deployFixture);
      expect(await registry.owner()).to.equal(owner.address);
      expect(await registry.isMunicipality(owner.address)).to.equal(true);
      expect(await registry.issueCount()).to.equal(0n);
    });

    it("permet à l'owner d'ajouter / retirer un agent", async function () {
      const { registry, stranger } = await loadFixture(deployFixture);
      await expect(registry.setMunicipality(stranger.address, true))
        .to.emit(registry, "MunicipalityUpdated")
        .withArgs(stranger.address, true);
      expect(await registry.isMunicipality(stranger.address)).to.equal(true);
      await registry.setMunicipality(stranger.address, false);
      expect(await registry.isMunicipality(stranger.address)).to.equal(false);
    });

    it("refuse la gestion des rôles à un non-owner", async function () {
      const { registry, agent, stranger } = await loadFixture(deployFixture);
      await expect(registry.connect(agent).setMunicipality(stranger.address, true)).to.be.revertedWithCustomError(
        registry,
        "NotOwner"
      );
    });

    it("refuse l'adresse zéro", async function () {
      const { registry } = await loadFixture(deployFixture);
      await expect(registry.setMunicipality(ethers.ZeroAddress, true)).to.be.revertedWithCustomError(registry, "ZeroAddress");
      await expect(registry.transferOwnership(ethers.ZeroAddress)).to.be.revertedWithCustomError(registry, "ZeroAddress");
    });

    it("transfère la propriété", async function () {
      const { registry, owner, stranger } = await loadFixture(deployFixture);
      await expect(registry.transferOwnership(stranger.address))
        .to.emit(registry, "OwnershipTransferred")
        .withArgs(owner.address, stranger.address);
      expect(await registry.owner()).to.equal(stranger.address);
    });
  });

  // -------------------------------------------------------------------------
  describe("Création d'un signalement", function () {
    it("enregistre un signalement et émet IssueCreated", async function () {
      const { registry, citizen } = await loadFixture(deployFixture);
      await expect(
        registry
          .connect(citizen)
          .reportIssue("CITY-2026-001", "StreetLight", "Avenue Mohammed V", "Streetlight not working", Priority.High, "Citizen01")
      )
        .to.emit(registry, "IssueCreated")
        .withArgs(1n, "CITY-2026-001", "StreetLight", Priority.High, citizen.address, anyValue);

      const issue = await registry.getIssue(1);
      expect(issue.id).to.equal(1n);
      expect(issue.issueRef).to.equal("CITY-2026-001");
      expect(issue.issueType).to.equal("StreetLight");
      expect(issue.location).to.equal("Avenue Mohammed V");
      expect(issue.description).to.equal("Streetlight not working");
      expect(issue.priority).to.equal(Priority.High);
      expect(issue.reportedBy).to.equal("Citizen01");
      expect(issue.assignedTo).to.equal("");
      expect(issue.status).to.equal(Status.Reported);
      expect(issue.reporter).to.equal(citizen.address);
      expect(issue.createdAt).to.be.greaterThan(0n);
    });

    it("attribue des identifiants uniques et incrémentaux", async function () {
      const { registry, citizen } = await loadFixture(reportedFixture);
      await registry.connect(citizen).reportIssue("CITY-2026-002", "Waste", "Rue A", "Trash", Priority.Low, "Citizen02");
      expect(await registry.issueCount()).to.equal(2n);
      expect((await registry.getIssue(2)).issueRef).to.equal("CITY-2026-002");
    });

    it("génère une référence quand elle est vide", async function () {
      const { registry, citizen } = await loadFixture(deployFixture);
      await registry.connect(citizen).reportIssue("", "Waste", "Rue A", "Trash", Priority.Low, "Citizen02");
      expect((await registry.getIssue(1)).issueRef).to.equal("ISSUE-1");
      expect(await registry.issueRefExists("ISSUE-1")).to.equal(true);
    });

    it("refuse une référence en double", async function () {
      const { registry, citizen } = await loadFixture(reportedFixture);
      await expect(
        registry.connect(citizen).reportIssue("CITY-2026-001", "Waste", "Rue A", "Trash", Priority.Low, "Citizen02")
      )
        .to.be.revertedWithCustomError(registry, "DuplicateIssueRef")
        .withArgs("CITY-2026-001");
    });

    it("refuse les champs obligatoires vides", async function () {
      const { registry, citizen } = await loadFixture(deployFixture);
      await expect(registry.connect(citizen).reportIssue("X", "", "Rue A", "d", Priority.Low, "C"))
        .to.be.revertedWithCustomError(registry, "EmptyField")
        .withArgs("issueType");
      await expect(registry.connect(citizen).reportIssue("X", "Waste", "", "d", Priority.Low, "C"))
        .to.be.revertedWithCustomError(registry, "EmptyField")
        .withArgs("location");
      await expect(registry.connect(citizen).reportIssue("X", "Waste", "Rue", "", Priority.Low, "C"))
        .to.be.revertedWithCustomError(registry, "EmptyField")
        .withArgs("description");
      await expect(registry.connect(citizen).reportIssue("X", "Waste", "Rue", "d", Priority.Low, ""))
        .to.be.revertedWithCustomError(registry, "EmptyField")
        .withArgs("reportedBy");
    });

    it("refuse les champs trop longs", async function () {
      const { registry, citizen } = await loadFixture(deployFixture);
      await expect(registry.connect(citizen).reportIssue("X", "Waste", "Rue", "d".repeat(501), Priority.Low, "C"))
        .to.be.revertedWithCustomError(registry, "FieldTooLong")
        .withArgs("description", 500n);
    });

    it("refuse une priorité hors enum", async function () {
      const { registry, citizen } = await loadFixture(deployFixture);
      await expect(registry.connect(citizen).reportIssue("X", "Waste", "Rue", "d", 9, "C")).to.be.reverted;
    });

    it("crée une première entrée d'historique", async function () {
      const { registry, citizen } = await loadFixture(reportedFixture);
      const history = await registry.getHistory(1);
      expect(history.length).to.equal(1);
      expect(history[0].action).to.equal(Action.Created);
      expect(history[0].status).to.equal(Status.Reported);
      expect(history[0].actor).to.equal(citizen.address);
      expect(history[0].comment).to.equal("Issue reported");
    });
  });

  // -------------------------------------------------------------------------
  describe("Consultation", function () {
    it("retrouve un signalement par sa référence", async function () {
      const { registry } = await loadFixture(reportedFixture);
      const issue = await registry.getIssueByRef("CITY-2026-001");
      expect(issue.id).to.equal(1n);
      await expect(registry.getIssueByRef("NOPE"))
        .to.be.revertedWithCustomError(registry, "IssueRefNotFound")
        .withArgs("NOPE");
    });

    it("revert sur un id inexistant", async function () {
      const { registry } = await loadFixture(reportedFixture);
      await expect(registry.getIssue(0)).to.be.revertedWithCustomError(registry, "IssueNotFound").withArgs(0n);
      await expect(registry.getIssue(2)).to.be.revertedWithCustomError(registry, "IssueNotFound").withArgs(2n);
      await expect(registry.getHistory(2)).to.be.revertedWithCustomError(registry, "IssueNotFound");
    });

    it("pagine la liste des signalements", async function () {
      const { registry, citizen } = await loadFixture(deployFixture);
      for (let i = 1; i <= 5; i++) {
        await registry.connect(citizen).reportIssue(`R-${i}`, "Waste", "Rue", "d", Priority.Low, "C");
      }
      const page1 = await registry.getIssues(0, 2);
      expect(page1.map((i) => i.issueRef)).to.deep.equal(["R-1", "R-2"]);
      const page3 = await registry.getIssues(4, 2);
      expect(page3.map((i) => i.issueRef)).to.deep.equal(["R-5"]);
      expect((await registry.getIssues(10, 2)).length).to.equal(0);
      expect((await registry.getIssues(0, 100)).length).to.equal(5);
    });
  });

  // -------------------------------------------------------------------------
  describe("Affectation d'une équipe", function () {
    it("affecte une équipe et passe le statut à Assigned", async function () {
      const { registry, agent } = await loadFixture(reportedFixture);
      await expect(registry.connect(agent).assignTeam(1, "UrbanTeam01", "Équipe éclairage"))
        .to.emit(registry, "IssueAssigned")
        .withArgs(1n, "UrbanTeam01", "Équipe éclairage", agent.address, anyValue)
        .and.to.emit(registry, "IssueStatusChanged")
        .withArgs(1n, Status.Reported, Status.Assigned, "Équipe éclairage", agent.address, anyValue);

      const issue = await registry.getIssue(1);
      expect(issue.assignedTo).to.equal("UrbanTeam01");
      expect(issue.status).to.equal(Status.Assigned);

      const history = await registry.getHistory(1);
      expect(history.length).to.equal(2);
      expect(history[1].action).to.equal(Action.Assigned);
      expect(history[1].assignedTo).to.equal("UrbanTeam01");
      expect(history[1].actor).to.equal(agent.address);
    });

    it("permet une réaffectation sans changer le statut", async function () {
      const { registry, agent } = await loadFixture(reportedFixture);
      await registry.connect(agent).assignTeam(1, "UrbanTeam01", "");
      await registry.connect(agent).updateStatus(1, Status.InProgress, "");
      await expect(registry.connect(agent).assignTeam(1, "UrbanTeam02", "Renfort")).to.not.emit(
        registry,
        "IssueStatusChanged"
      );
      const issue = await registry.getIssue(1);
      expect(issue.assignedTo).to.equal("UrbanTeam02");
      expect(issue.status).to.equal(Status.InProgress);
    });

    it("refuse l'affectation par un non-agent", async function () {
      const { registry, citizen } = await loadFixture(reportedFixture);
      await expect(registry.connect(citizen).assignTeam(1, "UrbanTeam01", ""))
        .to.be.revertedWithCustomError(registry, "NotMunicipality")
        .withArgs(citizen.address);
    });

    it("refuse une équipe vide", async function () {
      const { registry, agent } = await loadFixture(reportedFixture);
      await expect(registry.connect(agent).assignTeam(1, "", ""))
        .to.be.revertedWithCustomError(registry, "EmptyField")
        .withArgs("assignedTo");
    });

    it("refuse l'affectation d'un signalement résolu", async function () {
      const { registry, agent } = await loadFixture(reportedFixture);
      await registry.connect(agent).assignTeam(1, "T", "");
      await registry.connect(agent).updateStatus(1, Status.InProgress, "");
      await registry.connect(agent).updateStatus(1, Status.Resolved, "");
      await expect(registry.connect(agent).assignTeam(1, "T2", ""))
        .to.be.revertedWithCustomError(registry, "AssignmentNotAllowed")
        .withArgs(Status.Resolved);
    });
  });

  // -------------------------------------------------------------------------
  describe("Mise à jour du statut", function () {
    it("suit le cycle complet Reported → Closed avec historique", async function () {
      const { registry, agent, citizen } = await loadFixture(reportedFixture);
      await registry.connect(agent).assignTeam(1, "UrbanTeam01", "Affectation");
      await expect(registry.connect(agent).updateStatus(1, Status.InProgress, "Sur place"))
        .to.emit(registry, "IssueStatusChanged")
        .withArgs(1n, Status.Assigned, Status.InProgress, "Sur place", agent.address, anyValue);
      await registry.connect(agent).updateStatus(1, Status.Resolved, "Ampoule remplacée");
      await registry.connect(agent).updateStatus(1, Status.Closed, "Validé");

      expect((await registry.getIssue(1)).status).to.equal(Status.Closed);

      const history = await registry.getHistory(1);
      expect(history.map((h) => h.status)).to.deep.equal([
        Status.Reported,
        Status.Assigned,
        Status.InProgress,
        Status.Resolved,
        Status.Closed,
      ]);
      expect(history.map((h) => h.comment)).to.deep.equal([
        "Issue reported",
        "Affectation",
        "Sur place",
        "Ampoule remplacée",
        "Validé",
      ]);
      expect(history[0].actor).to.equal(citizen.address);
      expect(history[4].actor).to.equal(agent.address);
      expect(await registry.getHistoryLength(1)).to.equal(5n);
    });

    it("horodate chaque étape", async function () {
      const { registry, agent } = await loadFixture(reportedFixture);
      await registry.connect(agent).assignTeam(1, "T", "");
      await time.increase(3600);
      await registry.connect(agent).updateStatus(1, Status.InProgress, "");
      const history = await registry.getHistory(1);
      expect(history[2].timestamp - history[1].timestamp).to.be.greaterThanOrEqual(3600n);
      expect((await registry.getIssue(1)).updatedAt).to.equal(history[2].timestamp);
    });

    it("exige une affectation avant Assigned", async function () {
      const { registry, agent } = await loadFixture(reportedFixture);
      await expect(registry.connect(agent).updateStatus(1, Status.Assigned, "")).to.be.revertedWithCustomError(
        registry,
        "AssignmentRequired"
      );
    });

    it("refuse les sauts d'étape et les retours arrière", async function () {
      const { registry, agent } = await loadFixture(reportedFixture);
      await expect(registry.connect(agent).updateStatus(1, Status.Resolved, ""))
        .to.be.revertedWithCustomError(registry, "InvalidStatusTransition")
        .withArgs(Status.Reported, Status.Resolved);
      await registry.connect(agent).assignTeam(1, "T", "");
      await expect(registry.connect(agent).updateStatus(1, Status.Reported, ""))
        .to.be.revertedWithCustomError(registry, "InvalidStatusTransition")
        .withArgs(Status.Assigned, Status.Reported);
      await expect(registry.connect(agent).updateStatus(1, Status.Assigned, ""))
        .to.be.revertedWithCustomError(registry, "InvalidStatusTransition")
        .withArgs(Status.Assigned, Status.Assigned);
    });

    it("autorise la réouverture Resolved → InProgress", async function () {
      const { registry, agent } = await loadFixture(reportedFixture);
      await registry.connect(agent).assignTeam(1, "T", "");
      await registry.connect(agent).updateStatus(1, Status.InProgress, "");
      await registry.connect(agent).updateStatus(1, Status.Resolved, "");
      await registry.connect(agent).updateStatus(1, Status.InProgress, "Réparation défaillante");
      expect((await registry.getIssue(1)).status).to.equal(Status.InProgress);
    });

    it("bloque toute évolution après Closed", async function () {
      const { registry, agent } = await loadFixture(reportedFixture);
      await registry.connect(agent).assignTeam(1, "T", "");
      await registry.connect(agent).updateStatus(1, Status.InProgress, "");
      await registry.connect(agent).updateStatus(1, Status.Resolved, "");
      await registry.connect(agent).updateStatus(1, Status.Closed, "");
      await expect(registry.connect(agent).updateStatus(1, Status.InProgress, "")).to.be.revertedWithCustomError(
        registry,
        "InvalidStatusTransition"
      );
    });

    it("refuse la mise à jour par un non-agent ou sur un id inconnu", async function () {
      const { registry, agent, stranger } = await loadFixture(reportedFixture);
      await expect(registry.connect(stranger).updateStatus(1, Status.InProgress, "")).to.be.revertedWithCustomError(
        registry,
        "NotMunicipality"
      );
      await expect(registry.connect(agent).updateStatus(42, Status.InProgress, ""))
        .to.be.revertedWithCustomError(registry, "IssueNotFound")
        .withArgs(42n);
    });

    it("ajoute un commentaire d'intervention", async function () {
      const { registry, agent } = await loadFixture(reportedFixture);
      await expect(registry.connect(agent).addComment(1, "Pièce commandée"))
        .to.emit(registry, "CommentAdded")
        .withArgs(1n, "Pièce commandée", agent.address, anyValue);
      const history = await registry.getHistory(1);
      expect(history[1].action).to.equal(Action.Comment);
      expect(history[1].status).to.equal(Status.Reported);
      await expect(registry.connect(agent).addComment(1, "")).to.be.revertedWithCustomError(registry, "EmptyField");
    });
  });

  // -------------------------------------------------------------------------
  describe("Import en lot", function () {
    it("importe plusieurs signalements avec statut et équipe", async function () {
      const { registry, agent } = await loadFixture(deployFixture);
      const inputs = [
        sampleInput(),
        sampleInput({ issueRef: "CITY-2026-011", assignedTo: "RoadTeam01", status: Status.InProgress }),
        sampleInput({ issueRef: "CITY-2026-012", priority: Priority.Critical }),
      ];
      await expect(registry.connect(agent).importIssues(inputs))
        .to.emit(registry, "IssuesImported")
        .withArgs(1n, 3n, agent.address);

      expect(await registry.issueCount()).to.equal(3n);
      const second = await registry.getIssue(2);
      expect(second.status).to.equal(Status.InProgress);
      expect(second.assignedTo).to.equal("RoadTeam01");
      expect(second.reportDate).to.equal(1795046400n);
      const history = await registry.getHistory(2);
      expect(history[0].action).to.equal(Action.Imported);
      expect(history[0].comment).to.equal("Imported from file");
    });

    it("est réservé à la municipalité", async function () {
      const { registry, citizen } = await loadFixture(deployFixture);
      await expect(registry.connect(citizen).importIssues([sampleInput()])).to.be.revertedWithCustomError(
        registry,
        "NotMunicipality"
      );
    });

    it("est atomique : un doublon annule tout le lot", async function () {
      const { registry, agent } = await loadFixture(deployFixture);
      await expect(registry.connect(agent).importIssues([sampleInput(), sampleInput()]))
        .to.be.revertedWithCustomError(registry, "DuplicateIssueRef")
        .withArgs("CITY-2026-010");
      expect(await registry.issueCount()).to.equal(0n);
    });

    it("refuse un statut avancé sans équipe", async function () {
      const { registry, agent } = await loadFixture(deployFixture);
      await expect(
        registry.connect(agent).importIssues([sampleInput({ status: Status.Assigned })])
      ).to.be.revertedWithCustomError(registry, "AssignmentRequired");
    });

    it("refuse une date invalide (0 ou future)", async function () {
      const { registry, agent } = await loadFixture(deployFixture);
      await expect(registry.connect(agent).importIssues([sampleInput({ reportDate: 0n })]))
        .to.be.revertedWithCustomError(registry, "InvalidReportDate")
        .withArgs(0n);
      const future = BigInt(await time.latest()) + 10n * 86400n;
      await expect(
        registry.connect(agent).importIssues([sampleInput({ reportDate: future })])
      ).to.be.revertedWithCustomError(registry, "InvalidReportDate");
    });

    it("refuse un lot vide ou trop grand", async function () {
      const { registry, agent } = await loadFixture(deployFixture);
      await expect(registry.connect(agent).importIssues([])).to.be.revertedWithCustomError(registry, "EmptyBatch");
      const big = Array.from({ length: 51 }, (_, i) => sampleInput({ issueRef: `B-${i}` }));
      await expect(registry.connect(agent).importIssues(big))
        .to.be.revertedWithCustomError(registry, "BatchTooLarge")
        .withArgs(51n, 50n);
    });
  });
});
