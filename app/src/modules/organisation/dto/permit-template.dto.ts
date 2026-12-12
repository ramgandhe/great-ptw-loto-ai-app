import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { EMERGENCY_PHONE_MESSAGE, EMERGENCY_PHONE_REGEX, NAME_MESSAGE, NAME_REGEX } from '../../../common/validation';

/** A crew member: an existing user, or a name and phone with no account. */
export class TemplateCrewDto {
  @IsOptional()
  @IsString()
  @MaxLength(128)
  userId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  @Matches(NAME_REGEX, { message: NAME_MESSAGE('name') })
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  @Matches(EMERGENCY_PHONE_REGEX, { message: EMERGENCY_PHONE_MESSAGE })
  phone?: string;
}

/** A catalogue hazard with the lines kept or added, or a hazard that stays on this template. */
export class TemplateHazardDto {
  @IsOptional()
  @IsUUID('4')
  hazardId?: string | null;

  @IsOptional()
  @IsUUID('4')
  customKey?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  customName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  customDescription?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  extraConsequences?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  extraRisks?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  extraControls?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  omittedConsequences?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  omittedRisks?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  omittedControls?: string[];
}

export class TemplatePpeDto {
  @IsUUID('4')
  ppeId!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  quantity?: number;
}

export class TemplateLototoDto {
  @IsUUID('4')
  procedureId!: string;

  @IsOptional()
  @IsUUID('4')
  certificateId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  isolationTitle?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(128, { each: true })
  crewUserIds?: string[];
}

export class TemplateGasTestDto {
  @IsOptional()
  @IsUUID('4')
  catalogueId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  parameter?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  unit?: string | null;

  @IsOptional()
  @IsNumber()
  minimum?: number | null;

  @IsOptional()
  @IsNumber()
  maximum?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  removedReason?: string | null;
}

export class PermitTemplateFieldsDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string;

  @IsOptional()
  @IsUUID()
  permitTypeId?: string | null;

  @IsOptional()
  @IsUUID()
  workLocationId?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('4', { each: true })
  assetIds?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(128)
  operatorUserId?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => TemplateHazardDto)
  hazards?: TemplateHazardDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => TemplatePpeDto)
  ppe?: TemplatePpeDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => TemplateLototoDto)
  lototo?: TemplateLototoDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => TemplateGasTestDto)
  gasTests?: TemplateGasTestDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(128, { each: true })
  safetyOfficerIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => TemplateCrewDto)
  crew?: TemplateCrewDto[];
}

export class CreatePermitTemplateDto extends PermitTemplateFieldsDto {
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name!: string;
}

export class UpdatePermitTemplateDto extends PermitTemplateFieldsDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name?: string;
}
