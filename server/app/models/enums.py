from enum import StrEnum


class UserRole(StrEnum):
    PLATFORM_ADMIN = "PLATFORM_ADMIN"
    GOVERNMENT_ADMIN = "GOVERNMENT_ADMIN"
    DEPARTMENT_OFFICER = "DEPARTMENT_OFFICER"
    CONTRACTOR = "CONTRACTOR"
    AUDITOR = "AUDITOR"


class ProjectStatus(StrEnum):
    DRAFT = "Draft"
    ACTIVE = "Active"
    COMPLETED = "Completed"


class ProjectCurrency(StrEnum):
    INR = "INR"
    USD = "USD"


class MilestoneStatus(StrEnum):
    ACTIVE = "Active"
    MISSED_OVERDUE = "Missed/Overdue"
    COMPLETED = "Completed"


class FundReleaseStatus(StrEnum):
    PENDING = "Pending"
    UNDER_REVIEW = "Under Review"
    PENDING_ADMIN_DECISION = "Pending Admin Decision"
    APPROVED = "Approved"
    REJECTED = "Rejected"


class OfficerRecommendation(StrEnum):
    RECOMMENDED = "Recommended"
    REJECTED = "Rejected"


class DocumentEntityType(StrEnum):
    FUND_RELEASE_EVIDENCE = "FUND_RELEASE_EVIDENCE"
    OFFICER_REPORT = "OFFICER_REPORT"
    AUDIT_REPORT = "AUDIT_REPORT"


class NotificationEventType(StrEnum):
    FUND_SUBMITTED = "FUND_SUBMITTED"
    FUND_VERIFIED = "FUND_VERIFIED"
    FUND_APPROVED = "FUND_APPROVED"
    FUND_REJECTED = "FUND_REJECTED"
    AI_FLAG = "AI_FLAG"
    ESCALATION = "ESCALATION"
    AUDIT_FINDING = "AUDIT_FINDING"
    MILESTONE_OVERDUE = "MILESTONE_OVERDUE"


class InvestigationStatus(StrEnum):
    OPEN = "Open"
    UNDER_REVIEW = "Under Review"
    REVIEWED_NO_ACTION = "Reviewed — No Action"
    ESCALATED_EXTERNALLY = "Escalated Externally"


class AuditOutcome(StrEnum):
    REVIEWED_NO_ACTION = "Reviewed — No Action Required"
    ESCALATED_EXTERNAL = "Escalated to External Authorities"
