const { expect } = require("chai");
const { ethers } = require("hardhat");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");

describe("PublicFundTracker", function () {
  const DUE_DATE_HASH = ethers.keccak256(ethers.toUtf8Bytes("2026-09-30"));
  const REJECTION_HASH = ethers.keccak256(ethers.toUtf8Bytes("Invoice quantities do not match site inspection."));
  const SAMPLE_EVIDENCE_CIDS = "QmEvidenceInvoice1111111111111111111111111111,QmSitePhoto22222222222222222222222222222222";
  const SAMPLE_OFFICER_CID = "QmOfficerReport333333333333333333333333333333";
  const SAMPLE_AUDIT_CID = "QmAuditFinding4444444444444444444444444444444";

  async function deployFixture() {
    const [owner, contractor, auditor, officer, outsider] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("PublicFundTracker");
    const tracker = await Factory.deploy(owner.address);
    await tracker.waitForDeployment();
    return { tracker, owner, contractor, auditor, officer, outsider };
  }

  async function deployWithActiveMilestoneFixture() {
    const ctx = await deployFixture();
    await ctx.tracker.createProject(1, 1_000_000n, "National Highway Phase 1");
    await ctx.tracker.allocateBudget(1, 800_000n);
    await ctx.tracker.defineMilestone(1, 101, 500_000n, DUE_DATE_HASH);
    return ctx;
  }

  describe("Deployment & ABI Contract", function () {
    it("sets Account #0 as initialOwner via OpenZeppelin 5.x Ownable", async function () {
      const { tracker, owner } = await deployFixture();
      expect(await tracker.owner()).to.equal(owner.address);
    });

    it("rejects zero address as initialOwner", async function () {
      const Factory = await ethers.getContractFactory("PublicFundTracker");
      await expect(Factory.deploy(ethers.ZeroAddress)).to.be.revertedWithCustomError(
        Factory,
        "OwnableInvalidOwner"
      );
    });

    it("exposes all 10 frozen events and 10 frozen functions in the ABI", async function () {
      const { tracker } = await deployFixture();
      const expectedEvents = [
        "ProjectCreated",
        "BudgetAllocated",
        "MilestoneDefined",
        "FundReleaseRequested",
        "OfficerVerified",
        "FundReleaseApproved",
        "FundReleaseRejected",
        "AIAnomalyRecorded",
        "AuditFindingRecorded",
        "ProjectCompleted",
      ];
      const expectedFunctions = [
        "createProject",
        "allocateBudget",
        "defineMilestone",
        "requestFundRelease",
        "recordOfficerVerification",
        "approveFundRelease",
        "rejectFundRelease",
        "recordAIAnomaly",
        "recordAuditFinding",
        "completeProject",
      ];

      for (const eventName of expectedEvents) {
        expect(tracker.interface.getEvent(eventName), `missing event ${eventName}`).to.not.be.null;
      }
      for (const fnName of expectedFunctions) {
        expect(tracker.interface.getFunction(fnName), `missing function ${fnName}`).to.not.be.null;
      }
    });
  });

  describe("Project Lifecycle & Budget Allocation", function () {
    it("creates a project, emits ProjectCreated, and stores core record", async function () {
      const { tracker } = await deployFixture();

      await expect(tracker.createProject(1, 1_000_000n, "District Hospital Wing"))
        .to.emit(tracker, "ProjectCreated")
        .withArgs(1n, 1_000_000n, "District Hospital Wing", anyValue);

      const record = await tracker.projects(1);
      expect(record.totalBudget).to.equal(1_000_000n);
      expect(record.allocatedBudget).to.equal(0n);
      expect(record.disbursedAmount).to.equal(0n);
      expect(record.isCompleted).to.equal(false);
      expect(record.exists).to.equal(true);
    });

    it("rejects invalid or duplicate project creation", async function () {
      const { tracker } = await deployFixture();
      await expect(tracker.createProject(0, 1000n, "Zero ID")).to.be.revertedWithCustomError(
        tracker,
        "InvalidProjectId"
      );
      await expect(tracker.createProject(1, 0n, "Zero Budget")).to.be.revertedWithCustomError(
        tracker,
        "InvalidAmount"
      );
      await expect(tracker.createProject(1, 1000n, "")).to.be.revertedWithCustomError(
        tracker,
        "EmptyString"
      );

      await tracker.createProject(1, 1000n, "First");
      await expect(tracker.createProject(1, 2000n, "Duplicate")).to.be.revertedWithCustomError(
        tracker,
        "ProjectAlreadyExists"
      );
    });

    it("allocates budget incrementally up to totalBudget and emits BudgetAllocated", async function () {
      const { tracker, owner } = await deployFixture();
      await tracker.createProject(1, 1_000_000n, "Rural Water Supply");

      await expect(tracker.allocateBudget(1, 400_000n))
        .to.emit(tracker, "BudgetAllocated")
        .withArgs(1n, 400_000n, owner.address, anyValue);

      await expect(tracker.allocateBudget(1, 600_000n))
        .to.emit(tracker, "BudgetAllocated")
        .withArgs(1n, 600_000n, owner.address, anyValue);

      expect((await tracker.projects(1)).allocatedBudget).to.equal(1_000_000n);

      await expect(tracker.allocateBudget(1, 1n)).to.be.revertedWithCustomError(
        tracker,
        "BudgetExceedsTotal"
      );
      await expect(tracker.allocateBudget(99, 100n)).to.be.revertedWithCustomError(
        tracker,
        "ProjectNotFound"
      );
    });
  });

  describe("Milestones & Fund Release Workflow", function () {
    it("defines milestones within allocatedBudget and rejects over-allocation", async function () {
      const { tracker } = await deployFixture();
      await tracker.createProject(1, 1_000_000n, "Solar Microgrid");
      await tracker.allocateBudget(1, 500_000n);

      await expect(tracker.defineMilestone(1, 10, 300_000n, DUE_DATE_HASH))
        .to.emit(tracker, "MilestoneDefined")
        .withArgs(1n, 10n, 300_000n, DUE_DATE_HASH, anyValue);

      expect(await tracker.milestoneAllocations(1, 10)).to.equal(300_000n);
      expect(await tracker.totalMilestoneAllocations(1)).to.equal(300_000n);

      await expect(
        tracker.defineMilestone(1, 10, 100_000n, DUE_DATE_HASH)
      ).to.be.revertedWithCustomError(tracker, "MilestoneAlreadyExists");

      await expect(
        tracker.defineMilestone(1, 11, 200_001n, DUE_DATE_HASH)
      ).to.be.revertedWithCustomError(tracker, "MilestoneAllocationExceedsBudget");

      await expect(
        tracker.defineMilestone(1, 12, 100_000n, ethers.ZeroHash)
      ).to.be.revertedWithCustomError(tracker, "EmptyHash");
    });

    it("executes Contractor request, Officer verification, Rejection, Resubmission, and Partial Approvals", async function () {
      const { tracker, owner, contractor, officer } = await deployWithActiveMilestoneFixture();

      // Contractor (Account #1) signs requestFundRelease directly
      await expect(
        tracker
          .connect(contractor)
          .requestFundRelease(1, 101, 200_000n, SAMPLE_EVIDENCE_CIDS)
      )
        .to.emit(tracker, "FundReleaseRequested")
        .withArgs(1n, 101n, 200_000n, SAMPLE_EVIDENCE_CIDS, contractor.address, anyValue);

      // Officer verification (0 = Rejected)
      await expect(
        tracker.recordOfficerVerification(1, 101, 0, SAMPLE_OFFICER_CID, officer.address)
      )
        .to.emit(tracker, "OfficerVerified")
        .withArgs(1n, 101n, 0, SAMPLE_OFFICER_CID, officer.address, anyValue);

      // Gov Admin rejects -> disbursed stays 0
      await expect(tracker.rejectFundRelease(1, 101, REJECTION_HASH))
        .to.emit(tracker, "FundReleaseRejected")
        .withArgs(1n, 101n, REJECTION_HASH, owner.address, anyValue);
      expect(await tracker.milestoneDisbursed(1, 101)).to.equal(0n);

      // Contractor resubmits revised request & Officer recommends (1 = Recommended)
      await expect(
        tracker.connect(contractor).requestFundRelease(1, 101, 200_000n, SAMPLE_EVIDENCE_CIDS)
      )
        .to.emit(tracker, "FundReleaseRequested")
        .withArgs(1n, 101n, 200_000n, SAMPLE_EVIDENCE_CIDS, contractor.address, anyValue);

      await expect(
        tracker.recordOfficerVerification(1, 101, 1, SAMPLE_OFFICER_CID, officer.address)
      )
        .to.emit(tracker, "OfficerVerified")
        .withArgs(1n, 101n, 1, SAMPLE_OFFICER_CID, officer.address, anyValue);

      // Two partial approvals summing to 500,000 (milestone cap)
      await expect(tracker.approveFundRelease(1, 101, 200_000n))
        .to.emit(tracker, "FundReleaseApproved")
        .withArgs(1n, 101n, 200_000n, owner.address, anyValue);

      await expect(tracker.approveFundRelease(1, 101, 300_000n))
        .to.emit(tracker, "FundReleaseApproved")
        .withArgs(1n, 101n, 300_000n, owner.address, anyValue);

      expect(await tracker.milestoneDisbursed(1, 101)).to.equal(500_000n);
      expect((await tracker.projects(1)).disbursedAmount).to.equal(500_000n);

      // Exceeding milestone allocation reverts on both request and approve
      await expect(
        tracker.connect(contractor).requestFundRelease(1, 101, 1n, SAMPLE_EVIDENCE_CIDS)
      ).to.be.revertedWithCustomError(tracker, "DisbursementExceedsMilestoneAllocation");

      await expect(tracker.approveFundRelease(1, 101, 1n)).to.be.revertedWithCustomError(
        tracker,
        "DisbursementExceedsMilestoneAllocation"
      );
    });

    it("rejects invalid officer verification and empty evidence/rejection hashes", async function () {
      const { tracker, contractor, officer } = await deployWithActiveMilestoneFixture();

      await expect(
        tracker.connect(contractor).requestFundRelease(1, 101, 10_000n, "")
      ).to.be.revertedWithCustomError(tracker, "EmptyString");

      await expect(
        tracker.connect(contractor).requestFundRelease(1, 999, 10_000n, SAMPLE_EVIDENCE_CIDS)
      ).to.be.revertedWithCustomError(tracker, "MilestoneNotFound");

      await expect(
        tracker.recordOfficerVerification(1, 101, 2, SAMPLE_OFFICER_CID, officer.address)
      ).to.be.revertedWithCustomError(tracker, "InvalidOutcome");

      await expect(
        tracker.recordOfficerVerification(1, 101, 1, SAMPLE_OFFICER_CID, ethers.ZeroAddress)
      ).to.be.revertedWithCustomError(tracker, "InvalidAddress");

      await expect(
        tracker.rejectFundRelease(1, 101, ethers.ZeroHash)
      ).to.be.revertedWithCustomError(tracker, "EmptyHash");
    });
  });

  describe("AI Anomalies, Auditor Findings & Project Completion", function () {
    it("records AI anomaly and Auditor findings for both AI flags (flagId > 0) and Gov Admin escalations (flagId = 0)", async function () {
      const { tracker, auditor } = await deployWithActiveMilestoneFixture();
      await tracker.approveFundRelease(1, 101, 400_000n);

      // AI anomaly recorded by Server Relayer (owner)
      await expect(tracker.recordAIAnomaly(1, 501, 82, "AI-CAP-01,AI-CAP-05"))
        .to.emit(tracker, "AIAnomalyRecorded")
        .withArgs(1n, 501n, 82, "AI-CAP-01,AI-CAP-05", anyValue);

      // Auditor (Account #2) records finding linked to AI flag 501 (outcome 1 = EscalatedExternal)
      await expect(
        tracker.connect(auditor).recordAuditFinding(1, 9001, 501, 1, SAMPLE_AUDIT_CID)
      )
        .to.emit(tracker, "AuditFindingRecorded")
        .withArgs(1n, 9001n, 501n, auditor.address, 1, SAMPLE_AUDIT_CID, anyValue);

      // Auditor (Account #2) records finding for Gov Admin escalation (flagId = 0, outcome 0 = NoAction)
      await expect(
        tracker.connect(auditor).recordAuditFinding(1, 9002, 0, 0, SAMPLE_AUDIT_CID)
      )
        .to.emit(tracker, "AuditFindingRecorded")
        .withArgs(1n, 9002n, 0n, auditor.address, 0, SAMPLE_AUDIT_CID, anyValue);

      // Project completion anchors final disbursed total
      await expect(tracker.completeProject(1))
        .to.emit(tracker, "ProjectCompleted")
        .withArgs(1n, 400_000n, anyValue);

      expect((await tracker.projects(1)).isCompleted).to.equal(true);

      // Post-completion operational writes are blocked
      await expect(tracker.allocateBudget(1, 10_000n)).to.be.revertedWithCustomError(
        tracker,
        "ProjectAlreadyCompleted"
      );
      await expect(tracker.completeProject(1)).to.be.revertedWithCustomError(
        tracker,
        "ProjectAlreadyCompleted"
      );

      // Post-completion audit findings remain permitted
      await expect(
        tracker.connect(auditor).recordAuditFinding(1, 9003, 0, 0, SAMPLE_AUDIT_CID)
      )
        .to.emit(tracker, "AuditFindingRecorded")
        .withArgs(1n, 9003n, 0n, auditor.address, 0, SAMPLE_AUDIT_CID, anyValue);
    });

    it("validates AI anomaly and audit finding edge cases", async function () {
      const { tracker, auditor } = await deployWithActiveMilestoneFixture();

      await expect(tracker.recordAIAnomaly(1, 0, 75, "AI-CAP-01")).to.be.revertedWithCustomError(
        tracker,
        "InvalidFlagId"
      );
      await expect(tracker.recordAIAnomaly(1, 1, 101, "AI-CAP-01")).to.be.revertedWithCustomError(
        tracker,
        "InvalidRiskScore"
      );
      await expect(tracker.recordAIAnomaly(1, 1, 75, "")).to.be.revertedWithCustomError(
        tracker,
        "EmptyString"
      );

      await tracker.recordAIAnomaly(1, 1, 75, "AI-CAP-01");
      await expect(tracker.recordAIAnomaly(1, 1, 80, "AI-CAP-02")).to.be.revertedWithCustomError(
        tracker,
        "FlagAlreadyRecorded"
      );

      // Unknown non-zero flagId reverts
      await expect(
        tracker.connect(auditor).recordAuditFinding(1, 10, 999, 0, SAMPLE_AUDIT_CID)
      ).to.be.revertedWithCustomError(tracker, "FlagNotFound");

      await expect(
        tracker.connect(auditor).recordAuditFinding(1, 0, 0, 0, SAMPLE_AUDIT_CID)
      ).to.be.revertedWithCustomError(tracker, "InvalidFindingId");

      await expect(
        tracker.connect(auditor).recordAuditFinding(1, 10, 0, 2, SAMPLE_AUDIT_CID)
      ).to.be.revertedWithCustomError(tracker, "InvalidOutcome");

      await expect(
        tracker.connect(auditor).recordAuditFinding(1, 10, 0, 0, "")
      ).to.be.revertedWithCustomError(tracker, "EmptyString");

      await tracker.connect(auditor).recordAuditFinding(1, 10, 1, 0, SAMPLE_AUDIT_CID);
      await expect(
        tracker.connect(auditor).recordAuditFinding(1, 10, 1, 1, SAMPLE_AUDIT_CID)
      ).to.be.revertedWithCustomError(tracker, "FindingAlreadyRecorded");
    });
  });

  describe("Access Control (onlyOwner on Server-Relayed Methods)", function () {
    it("reverts all 8 onlyOwner methods when invoked by non-owner accounts", async function () {
      const { tracker, contractor, auditor, officer, outsider } =
        await deployWithActiveMilestoneFixture();

      await expect(
        tracker.connect(outsider).createProject(2, 500_000n, "Unauthorized")
      ).to.be.revertedWithCustomError(tracker, "OwnableUnauthorizedAccount");

      await expect(
        tracker.connect(contractor).allocateBudget(1, 10_000n)
      ).to.be.revertedWithCustomError(tracker, "OwnableUnauthorizedAccount");

      await expect(
        tracker.connect(contractor).defineMilestone(1, 102, 50_000n, DUE_DATE_HASH)
      ).to.be.revertedWithCustomError(tracker, "OwnableUnauthorizedAccount");

      await expect(
        tracker
          .connect(auditor)
          .recordOfficerVerification(1, 101, 1, SAMPLE_OFFICER_CID, officer.address)
      ).to.be.revertedWithCustomError(tracker, "OwnableUnauthorizedAccount");

      await expect(
        tracker.connect(contractor).approveFundRelease(1, 101, 10_000n)
      ).to.be.revertedWithCustomError(tracker, "OwnableUnauthorizedAccount");

      await expect(
        tracker.connect(auditor).rejectFundRelease(1, 101, REJECTION_HASH)
      ).to.be.revertedWithCustomError(tracker, "OwnableUnauthorizedAccount");

      await expect(
        tracker.connect(outsider).recordAIAnomaly(1, 77, 90, "AI-CAP-01")
      ).to.be.revertedWithCustomError(tracker, "OwnableUnauthorizedAccount");

      await expect(
        tracker.connect(contractor).completeProject(1)
      ).to.be.revertedWithCustomError(tracker, "OwnableUnauthorizedAccount");
    });
  });
});
