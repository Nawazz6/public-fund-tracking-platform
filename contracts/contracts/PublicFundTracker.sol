// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title PublicFundTracker
 * @notice Minimal-state, event-driven tamper-evident audit ledger for public infrastructure fund tracking.
 * @dev Implements the 10 frozen events and 10 frozen functions specified in TRD §§11–12.
 *      - Server Relayer (Hardhat Account #0) holds `owner` and executes administrative/verification/AI writes.
 *      - Contractors (ACT-04) call `requestFundRelease` directly via browser wallet.
 *      - Auditors (ACT-05) call `recordAuditFinding` directly via browser wallet.
 */
contract PublicFundTracker is Ownable, ReentrancyGuard {
    // -------------------------------------------------------------------------
    // Core Storage (TRD §12.1)
    // -------------------------------------------------------------------------

    struct ProjectRecord {
        uint256 totalBudget;
        uint256 allocatedBudget;
        uint256 disbursedAmount;
        bool isCompleted;
        bool exists;
    }

    mapping(uint256 => ProjectRecord) public projects;
    mapping(uint256 => mapping(uint256 => uint256)) public milestoneAllocations;
    mapping(uint256 => mapping(uint256 => uint256)) public milestoneDisbursed;

    /// @dev Auxiliary integrity mappings enforcing uniqueness and budget caps.
    mapping(uint256 => uint256) public totalMilestoneAllocations;
    mapping(uint256 => mapping(uint256 => bool)) public milestoneExists;
    mapping(uint256 => bool) public recordedFlags;
    mapping(uint256 => bool) public recordedFindings;

    // -------------------------------------------------------------------------
    // Custom Errors
    // -------------------------------------------------------------------------

    error InvalidProjectId();
    error InvalidMilestoneId();
    error InvalidFlagId();
    error InvalidFindingId();
    error ProjectAlreadyExists(uint256 projectId);
    error ProjectNotFound(uint256 projectId);
    error ProjectAlreadyCompleted(uint256 projectId);
    error MilestoneAlreadyExists(uint256 projectId, uint256 milestoneId);
    error MilestoneNotFound(uint256 projectId, uint256 milestoneId);
    error FlagAlreadyRecorded(uint256 flagId);
    error FlagNotFound(uint256 flagId);
    error FindingAlreadyRecorded(uint256 findingId);
    error InvalidAmount();
    error EmptyString(string field);
    error EmptyHash();
    error InvalidAddress();
    error InvalidOutcome(uint8 outcome);
    error InvalidRiskScore(uint8 riskScore);
    error BudgetExceedsTotal(uint256 requestedAllocated, uint256 totalBudget);
    error MilestoneAllocationExceedsBudget(uint256 requestedTotal, uint256 allocatedBudget);
    error DisbursementExceedsMilestoneAllocation(uint256 requestedTotal, uint256 milestoneAllocation);
    error DisbursementExceedsProjectAllocation(uint256 requestedTotal, uint256 allocatedBudget);

    // -------------------------------------------------------------------------
    // Ten Frozen Events (TRD §11.3 — DO NOT alter signatures)
    // -------------------------------------------------------------------------

    event ProjectCreated(
        uint256 indexed projectId,
        uint256 totalBudget,
        string name,
        uint256 timestamp
    );

    event BudgetAllocated(
        uint256 indexed projectId,
        uint256 amount,
        address indexed authority,
        uint256 timestamp
    );

    event MilestoneDefined(
        uint256 indexed projectId,
        uint256 indexed milestoneId,
        uint256 budgetPortion,
        bytes32 dueDateHash,
        uint256 timestamp
    );

    event FundReleaseRequested(
        uint256 indexed projectId,
        uint256 indexed milestoneId,
        uint256 requestedAmount,
        string evidenceCids,
        address indexed contractor,
        uint256 timestamp
    );

    event OfficerVerified(
        uint256 indexed projectId,
        uint256 indexed milestoneId,
        uint8 recommendationOutcome, // 0 = Rejected, 1 = Recommended
        string reportCid,
        address indexed officer,
        uint256 timestamp
    );

    event FundReleaseApproved(
        uint256 indexed projectId,
        uint256 indexed milestoneId,
        uint256 approvedAmount,
        address indexed authority,
        uint256 timestamp
    );

    event FundReleaseRejected(
        uint256 indexed projectId,
        uint256 indexed milestoneId,
        bytes32 rejectionReasonHash,
        address indexed authority,
        uint256 timestamp
    );

    event AIAnomalyRecorded(
        uint256 indexed projectId,
        uint256 indexed flagId,
        uint8 riskScore,
        string anomalyType,
        uint256 timestamp
    );

    event AuditFindingRecorded(
        uint256 indexed projectId,
        uint256 indexed findingId,
        uint256 flagId,
        address indexed auditorWallet,
        uint8 findingOutcome, // 0 = NoAction, 1 = EscalatedExternal
        string reportCid,
        uint256 timestamp
    );

    event ProjectCompleted(
        uint256 indexed projectId,
        uint256 finalDisbursedAmount,
        uint256 timestamp
    );

    // -------------------------------------------------------------------------
    // Constructor (OpenZeppelin 5.x Ownable requires explicit initialOwner)
    // -------------------------------------------------------------------------

    constructor(address initialOwner) Ownable(initialOwner) {}

    // -------------------------------------------------------------------------
    // Internal Validation Helpers
    // -------------------------------------------------------------------------

    function _requireActiveProject(uint256 projectId) internal view returns (ProjectRecord storage project) {
        project = projects[projectId];
        if (!project.exists) revert ProjectNotFound(projectId);
        if (project.isCompleted) revert ProjectAlreadyCompleted(projectId);
    }

    function _requireMilestone(uint256 projectId, uint256 milestoneId) internal view {
        if (!milestoneExists[projectId][milestoneId]) {
            revert MilestoneNotFound(projectId, milestoneId);
        }
    }

    // -------------------------------------------------------------------------
    // Ten Frozen External Methods (TRD §12.2)
    // -------------------------------------------------------------------------

    /// @notice 1. Anchor creation of a new public infrastructure project.
    function createProject(
        uint256 projectId,
        uint256 totalBudget,
        string calldata name
    ) external onlyOwner {
        if (projectId == 0) revert InvalidProjectId();
        if (totalBudget == 0) revert InvalidAmount();
        if (bytes(name).length == 0) revert EmptyString("name");
        if (projects[projectId].exists) revert ProjectAlreadyExists(projectId);

        projects[projectId] = ProjectRecord({
            totalBudget: totalBudget,
            allocatedBudget: 0,
            disbursedAmount: 0,
            isCompleted: false,
            exists: true
        });

        emit ProjectCreated(projectId, totalBudget, name, block.timestamp);
    }

    /// @notice 2. Record budget allocation up to the project's totalBudget cap.
    function allocateBudget(uint256 projectId, uint256 amount) external onlyOwner {
        ProjectRecord storage project = _requireActiveProject(projectId);
        if (amount == 0) revert InvalidAmount();

        uint256 nextAllocated = project.allocatedBudget + amount;
        if (nextAllocated > project.totalBudget) {
            revert BudgetExceedsTotal(nextAllocated, project.totalBudget);
        }

        project.allocatedBudget = nextAllocated;

        emit BudgetAllocated(projectId, amount, msg.sender, block.timestamp);
    }

    /// @notice 3. Define a project milestone and reserve its budget portion within allocatedBudget.
    function defineMilestone(
        uint256 projectId,
        uint256 milestoneId,
        uint256 budgetPortion,
        bytes32 dueDateHash
    ) external onlyOwner {
        ProjectRecord storage project = _requireActiveProject(projectId);
        if (milestoneId == 0) revert InvalidMilestoneId();
        if (milestoneExists[projectId][milestoneId]) {
            revert MilestoneAlreadyExists(projectId, milestoneId);
        }
        if (budgetPortion == 0) revert InvalidAmount();
        if (dueDateHash == bytes32(0)) revert EmptyHash();

        uint256 nextMilestoneTotal = totalMilestoneAllocations[projectId] + budgetPortion;
        if (nextMilestoneTotal > project.allocatedBudget) {
            revert MilestoneAllocationExceedsBudget(nextMilestoneTotal, project.allocatedBudget);
        }

        milestoneExists[projectId][milestoneId] = true;
        milestoneAllocations[projectId][milestoneId] = budgetPortion;
        totalMilestoneAllocations[projectId] = nextMilestoneTotal;

        emit MilestoneDefined(projectId, milestoneId, budgetPortion, dueDateHash, block.timestamp);
    }

    /// @notice 4. Contractor-signed fund release request anchored with evidence IPFS CIDs.
    function requestFundRelease(
        uint256 projectId,
        uint256 milestoneId,
        uint256 requestedAmount,
        string calldata evidenceCids
    ) external nonReentrant {
        _requireActiveProject(projectId);
        _requireMilestone(projectId, milestoneId);
        if (requestedAmount == 0) revert InvalidAmount();
        if (bytes(evidenceCids).length == 0) revert EmptyString("evidenceCids");

        uint256 milestoneCap = milestoneAllocations[projectId][milestoneId];
        uint256 projectedDisbursed = milestoneDisbursed[projectId][milestoneId] + requestedAmount;
        if (projectedDisbursed > milestoneCap) {
            revert DisbursementExceedsMilestoneAllocation(projectedDisbursed, milestoneCap);
        }

        emit FundReleaseRequested(
            projectId,
            milestoneId,
            requestedAmount,
            evidenceCids,
            msg.sender,
            block.timestamp
        );
    }

    /// @notice 5. Record Department Officer verification recommendation and inspection report CID.
    function recordOfficerVerification(
        uint256 projectId,
        uint256 milestoneId,
        uint8 recommendationOutcome,
        string calldata reportCid,
        address officer
    ) external onlyOwner {
        _requireActiveProject(projectId);
        _requireMilestone(projectId, milestoneId);
        if (recommendationOutcome > 1) revert InvalidOutcome(recommendationOutcome);
        if (bytes(reportCid).length == 0) revert EmptyString("reportCid");
        if (officer == address(0)) revert InvalidAddress();

        emit OfficerVerified(
            projectId,
            milestoneId,
            recommendationOutcome,
            reportCid,
            officer,
            block.timestamp
        );
    }

    /// @notice 6. Approve and account for a milestone fund release within allocation limits.
    function approveFundRelease(
        uint256 projectId,
        uint256 milestoneId,
        uint256 approvedAmount
    ) external onlyOwner nonReentrant {
        ProjectRecord storage project = _requireActiveProject(projectId);
        _requireMilestone(projectId, milestoneId);
        if (approvedAmount == 0) revert InvalidAmount();

        uint256 milestoneCap = milestoneAllocations[projectId][milestoneId];
        uint256 nextMilestoneDisbursed = milestoneDisbursed[projectId][milestoneId] + approvedAmount;
        if (nextMilestoneDisbursed > milestoneCap) {
            revert DisbursementExceedsMilestoneAllocation(nextMilestoneDisbursed, milestoneCap);
        }

        uint256 nextProjectDisbursed = project.disbursedAmount + approvedAmount;
        if (nextProjectDisbursed > project.allocatedBudget) {
            revert DisbursementExceedsProjectAllocation(nextProjectDisbursed, project.allocatedBudget);
        }

        milestoneDisbursed[projectId][milestoneId] = nextMilestoneDisbursed;
        project.disbursedAmount = nextProjectDisbursed;

        emit FundReleaseApproved(projectId, milestoneId, approvedAmount, msg.sender, block.timestamp);
    }

    /// @notice 7. Anchor rejection of a fund release request with hashed rejection reason.
    function rejectFundRelease(
        uint256 projectId,
        uint256 milestoneId,
        bytes32 rejectionReasonHash
    ) external onlyOwner {
        _requireActiveProject(projectId);
        _requireMilestone(projectId, milestoneId);
        if (rejectionReasonHash == bytes32(0)) revert EmptyHash();

        emit FundReleaseRejected(
            projectId,
            milestoneId,
            rejectionReasonHash,
            msg.sender,
            block.timestamp
        );
    }

    /// @notice 8. Anchor an AI anomaly risk flag crossing the configured threshold.
    function recordAIAnomaly(
        uint256 projectId,
        uint256 flagId,
        uint8 riskScore,
        string calldata anomalyType
    ) external onlyOwner {
        if (!projects[projectId].exists) revert ProjectNotFound(projectId);
        if (flagId == 0) revert InvalidFlagId();
        if (recordedFlags[flagId]) revert FlagAlreadyRecorded(flagId);
        if (riskScore > 100) revert InvalidRiskScore(riskScore);
        if (bytes(anomalyType).length == 0) revert EmptyString("anomalyType");

        recordedFlags[flagId] = true;

        emit AIAnomalyRecorded(projectId, flagId, riskScore, anomalyType, block.timestamp);
    }

    /// @notice 9. Auditor-signed investigation finding (flagId = 0 for Gov Admin escalations).
    function recordAuditFinding(
        uint256 projectId,
        uint256 findingId,
        uint256 flagId,
        uint8 findingOutcome,
        string calldata reportCid
    ) external nonReentrant {
        if (!projects[projectId].exists) revert ProjectNotFound(projectId);
        if (findingId == 0) revert InvalidFindingId();
        if (recordedFindings[findingId]) revert FindingAlreadyRecorded(findingId);
        if (flagId != 0 && !recordedFlags[flagId]) revert FlagNotFound(flagId);
        if (findingOutcome > 1) revert InvalidOutcome(findingOutcome);
        if (bytes(reportCid).length == 0) revert EmptyString("reportCid");

        recordedFindings[findingId] = true;

        emit AuditFindingRecorded(
            projectId,
            findingId,
            flagId,
            msg.sender,
            findingOutcome,
            reportCid,
            block.timestamp
        );
    }

    /// @notice 10. Mark a project as completed and anchor its final disbursed total.
    function completeProject(uint256 projectId) external onlyOwner {
        ProjectRecord storage project = _requireActiveProject(projectId);
        project.isCompleted = true;

        emit ProjectCompleted(projectId, project.disbursedAmount, block.timestamp);
    }
}
