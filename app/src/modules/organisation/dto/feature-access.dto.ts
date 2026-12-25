import { IsBoolean, IsObject, IsOptional } from 'class-validator';
import { OWNER_ADMIN_FEATURE_KEYS } from '../feature-access';

/** Partial boolean map; unknown keys ignored server-side. */
export class PatchFeatureAccessDto {
  @IsOptional()
  @IsObject()
  flags?: Record<string, boolean>;

  // Flat optional booleans also accepted for simple clients.
  @IsOptional() @IsBoolean() permitProcess?: boolean;
  @IsOptional() @IsBoolean() workforce?: boolean;
  @IsOptional() @IsBoolean() workforceCompetencies?: boolean;
  @IsOptional() @IsBoolean() workforceCertifications?: boolean;
  @IsOptional() @IsBoolean() workforceAgencies?: boolean;
  @IsOptional() @IsBoolean() workforceContractors?: boolean;
  @IsOptional() @IsBoolean() workforceDirectory?: boolean;
  @IsOptional() @IsBoolean() orgPermitTemplates?: boolean;
  @IsOptional() @IsBoolean() orgSafetyChecklists?: boolean;
  @IsOptional() @IsBoolean() orgApprovalWorkflows?: boolean;
  @IsOptional() @IsBoolean() orgNotificationPreferences?: boolean;
  @IsOptional() @IsBoolean() orgSites?: boolean;
  @IsOptional() @IsBoolean() orgWorkLocations?: boolean;
  @IsOptional() @IsBoolean() orgAssets?: boolean;
  @IsOptional() @IsBoolean() orgPermitTypes?: boolean;
  @IsOptional() @IsBoolean() orgHazards?: boolean;
  @IsOptional() @IsBoolean() orgPpe?: boolean;
  @IsOptional() @IsBoolean() orgLototoProcedures?: boolean;
  @IsOptional() @IsBoolean() orgGasTesting?: boolean;
}

export function flattenFeatureAccessPatch(dto: PatchFeatureAccessDto): Record<string, boolean> {
  const out: Record<string, boolean> = { ...(dto.flags ?? {}) };
  for (const key of OWNER_ADMIN_FEATURE_KEYS) {
    if (dto[key] !== undefined) out[key] = Boolean(dto[key]);
  }
  return out;
}
