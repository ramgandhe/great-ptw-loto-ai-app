ALTER TABLE "organisations"
  ADD COLUMN "platform_feature_access" jsonb DEFAULT '{"permitProcess":false,"workforce":true,"workforceUsersRoles":false,"workforceCompetencies":false,"workforceCertifications":false,"workforceAgencies":true,"workforceContractors":true,"workforceDirectory":true,"orgPermitTemplates":false,"orgSafetyChecklists":false,"orgApprovalWorkflows":false,"orgNotificationPreferences":false}'::jsonb NOT NULL;

ALTER TABLE "organisations"
  ADD COLUMN "owner_admin_feature_access" jsonb DEFAULT '{"permitProcess":true,"workforce":true,"workforceUsersRoles":true,"workforceCompetencies":true,"workforceCertifications":true,"workforceAgencies":true,"workforceContractors":true,"workforceDirectory":true,"orgPermitTemplates":true,"orgSafetyChecklists":true,"orgApprovalWorkflows":true,"orgNotificationPreferences":true,"orgSites":true}'::jsonb NOT NULL;
