/** Mirrors backend RBAC role sets — seven PRD personas plus platform-admin. */

export const AUTHENTICATED_ROLES = [
  "platform-admin",
  "tenant-owner", "tenant-admin",
  "permit-approver",
  "permit-operator",
  "permit-receiver",
  "safety-officer",
  "viewer",
] as const;

export const PLATFORM_ADMIN_ROLES = ["platform-admin"] as const;

export const DASHBOARD_READ_ROLES = [
  "permit-operator",
  "permit-receiver",
  "permit-approver",
  "safety-officer",
  "tenant-owner", "tenant-admin",
  "platform-admin",
  "viewer",
] as const;

export const DASHBOARD_REPORT_ROLES = [
  "permit-approver",
  "safety-officer",
  "tenant-owner", "tenant-admin",
  "platform-admin",
] as const;

export const DASHBOARD_ANALYTICS_ROLES = [
  "permit-approver",
  "safety-officer",
  "tenant-owner", "tenant-admin",
  "platform-admin",
] as const;

export const ORGANISATION_READ_ROLES = [
  "tenant-owner", "tenant-admin",
  "platform-admin",
  "permit-approver",
  "permit-operator",
  "permit-receiver",
  "safety-officer",
  "viewer",
] as const;

export const ORGANISATION_WRITE_ROLES = ["tenant-owner", "tenant-admin", "platform-admin"] as const;

export const LOTOTO_LIBRARY_WRITE_ROLES = [
  "permit-approver",
  ...ORGANISATION_WRITE_ROLES,
] as const;

/** Excel procedure template download + import (tenant configurers). */
export const LOTOTO_PROCEDURE_IMPORT_ROLES = [...ORGANISATION_WRITE_ROLES] as const;

export const MASTER_DATA_READ_ROLES = [
  "tenant-owner", "tenant-admin",
  "platform-admin",
  "permit-approver",
  "permit-operator",
  "permit-receiver",
  "viewer",
  "safety-officer",
] as const;

export const WORKFORCE_READ_ROLES = [
  "tenant-owner", "tenant-admin",
  "platform-admin",
  "permit-approver",
  "permit-operator",
  "permit-receiver",
  "safety-officer",
  "viewer",
] as const;

export const WORKFORCE_WRITE_ROLES = ["tenant-owner", "tenant-admin", "platform-admin"] as const;

export const PERMIT_READ_ROLES = [
  "permit-receiver",
  "permit-operator",
  "permit-approver",
  "tenant-owner", "tenant-admin",
  "platform-admin",
  "viewer",
  "safety-officer",
] as const;

// Not platform-admin: a platform admin belongs to no organisation, so the permit would be refused.
export const PERMIT_CREATE_ROLES = ["permit-receiver", "tenant-owner", "tenant-admin"] as const;

export const PERMIT_SUBMIT_ROLES = PERMIT_CREATE_ROLES;

export const PERMIT_WRITE_ROLES = [
  ...PERMIT_CREATE_ROLES,
  "permit-operator",
  "permit-approver",
  "safety-officer",
] as const;

/** Matches the API: safety officers use the safety veto, not the approval queue. */
export const APPROVAL_READ_ROLES = [
  "permit-receiver",
  "permit-approver",
  "tenant-owner", "tenant-admin",
  "platform-admin",
  "viewer",
] as const;

export const SAFETY_VETO_ROLES = ["safety-officer"] as const;

export const EXECUTION_READ_ROLES = [
  "permit-operator",
  "permit-approver",
  "tenant-owner", "tenant-admin",
  "platform-admin",
  "permit-receiver",
  "viewer",
] as const;

export const MDP_READ_ROLES = [
  "permit-receiver",
  "permit-operator",
  "permit-approver",
  "tenant-owner", "tenant-admin",
  "platform-admin",
  "viewer",
] as const;

export const LOTOTO_READ_ROLES = [
  "permit-approver",
  "permit-operator",
  "tenant-owner", "tenant-admin",
  "platform-admin",
  "viewer",
] as const;

export const LOTOTO_WRITE_ROLES = ["permit-approver", "tenant-owner", "tenant-admin", "platform-admin"] as const;

/** Site LOTOTO rule switches — tenant admins only. */
export const LOTOTO_OPTIONS_WRITE_ROLES = ORGANISATION_WRITE_ROLES;

export const CERTIFICATE_WRITE_ROLES = [...LOTOTO_WRITE_ROLES, "permit-operator"] as const;

export const ISOLATION_READ_ROLES = [
  "permit-operator",
  "safety-officer",
  "permit-approver",
  "tenant-owner", "tenant-admin",
  "platform-admin",
  "permit-receiver",
  "viewer",
] as const;

export const RESTORATION_READ_ROLES = [
  "permit-operator",
  "safety-officer",
  "permit-approver",
  "tenant-owner", "tenant-admin",
  "platform-admin",
  "permit-receiver",
  "viewer",
] as const;

export const SIMOPS_READ_ROLES = [
  "permit-approver",
  "tenant-owner", "tenant-admin",
  "platform-admin",
  "permit-receiver",
  "safety-officer",
  "viewer",
] as const;

/** Roles that can run SIMOPS analysis (matches the API). */
export const SIMOPS_ANALYSE_ROLES = ["permit-approver", "tenant-owner", "tenant-admin", "platform-admin", "permit-receiver"] as const;
export const SIMOPS_RESOLVE_ROLES = ["permit-approver", "tenant-owner", "tenant-admin", "platform-admin"] as const;

export const INCIDENT_READ_ROLES = [
  "permit-operator",
  "permit-receiver",
  "permit-approver",
  "safety-officer",
  "tenant-owner", "tenant-admin",
  "platform-admin",
  "viewer",
] as const;

export const INCIDENT_REPORT_ROLES = [
  "permit-operator",
  "permit-receiver",
  "permit-approver",
  "safety-officer",
  "tenant-owner", "tenant-admin",
  "platform-admin",
] as const;

export const NOTIFICATION_READ_ROLES = [
  "permit-operator",
  "permit-receiver",
  "permit-approver",
  "safety-officer",
  "tenant-owner", "tenant-admin",
  "platform-admin",
  "viewer",
] as const;

export const BILLING_READ_ROLES = ["tenant-owner"] as const;

/** Organisation → App Settings — tenant-owner only (hidden from tenant-admin and platform-admin). */
export const APP_SETTINGS_ROLES = ["tenant-owner"] as const;

/** Asked for their password on entering Organisation while the owner keeps it on (matches the API). */
export const ORGANISATION_LOCK_ROLES = ["tenant-owner", "tenant-admin"] as const;

export const CLOSURE_READ_ROLES = [
  "permit-receiver",
  "permit-approver",
  "tenant-owner", "tenant-admin",
  "platform-admin",
  "viewer",
] as const;

export const SAFETY_HUB_ROLES = [
  "permit-receiver",
  "permit-operator",
  "permit-approver",
  "tenant-owner", "tenant-admin",
  "platform-admin",
  "viewer",
  "safety-officer",
] as const;

/** Sidebar visibility — tenant-owner sees every operational and admin tab. */
export const NAV_ORGANISATION_ROLES = ["tenant-owner", "tenant-admin", "platform-admin"] as const;
export const NAV_WORKFORCE_ROLES = ["tenant-owner", "tenant-admin", "platform-admin"] as const;
export const NAV_PERMITS_ROLES = ["permit-receiver", "permit-operator", "permit-approver", "safety-officer", "tenant-owner", "tenant-admin", "platform-admin", "viewer"] as const;
export const NAV_DRAFTS_ROLES = ["permit-receiver", "tenant-owner", "tenant-admin", "platform-admin"] as const;
export const NAV_ACTIVE_WORK_ROLES = ["permit-receiver", "permit-operator", "permit-approver", "tenant-owner", "tenant-admin", "platform-admin", "viewer"] as const;
export const NAV_APPROVALS_ROLES = ["permit-approver", "permit-receiver", "tenant-owner", "tenant-admin", "platform-admin", "viewer"] as const;
export const NAV_DEFERRED_ROLES = ["permit-approver", "permit-receiver", "tenant-owner", "tenant-admin", "platform-admin"] as const;
export const NAV_OPERATOR_DRAFTS_ROLES = ["permit-operator"] as const;
export const NAV_SAFETY_DRAFTS_ROLES = ["safety-officer"] as const;
export const NAV_EXECUTION_ROLES = ["permit-operator", "permit-approver", "permit-receiver", "tenant-owner", "tenant-admin", "platform-admin", "viewer"] as const;
export const NAV_LOTOTO_ROLES = ["permit-approver", "permit-operator", "tenant-owner", "tenant-admin", "viewer"] as const;
export const NAV_SIMOPS_ROLES = ["permit-approver", "safety-officer", "permit-receiver", "tenant-owner", "tenant-admin", "viewer"] as const;
export const NAV_INCIDENTS_ROLES = [
  "permit-operator",
  "permit-receiver",
  "permit-approver",
  "safety-officer",
  "tenant-owner", "tenant-admin",
  "viewer",
] as const;
export const NAV_CLOSURE_ROLES = ["permit-receiver", "permit-approver", "tenant-owner", "tenant-admin", "viewer"] as const;
export const NAV_SAFETY_ROLES = [
  "safety-officer",
  "permit-approver",
  "permit-receiver",
  "permit-operator",
  "tenant-owner", "tenant-admin",
  "viewer",
] as const;

/** Incident follow-up, mirroring app/src/modules/{incidents,investigation,incident-closure} constants. */
export const INCIDENT_HOD_DECISION_ROLES = ["permit-approver", "tenant-owner", "tenant-admin"] as const;
export const INVESTIGATION_ASSIGN_ROLES = ["safety-officer", "tenant-owner", "tenant-admin", "platform-admin"] as const;
export const INVESTIGATION_WRITE_ROLES = [...INVESTIGATION_ASSIGN_ROLES, "permit-approver"] as const;
export const INVESTIGATION_READ_ROLES = [
  ...INVESTIGATION_WRITE_ROLES,
  "permit-operator",
  "permit-receiver",
  "viewer",
] as const;
export const INCIDENT_VERIFY_ROLES = ["safety-officer", "tenant-owner", "tenant-admin", "platform-admin"] as const;
export const INCIDENT_CLOSE_ROLES = ["safety-officer", "permit-approver", "tenant-owner", "tenant-admin", "platform-admin"] as const;
export const INCIDENT_ARCHIVE_READ_ROLES = [
  ...INCIDENT_CLOSE_ROLES,
  "permit-operator",
  "permit-receiver",
  "viewer",
] as const;
