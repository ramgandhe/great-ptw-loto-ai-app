import { IsBoolean, IsString, MaxLength, MinLength } from 'class-validator';

export class UnlockOrganisationDto {
  @IsString()
  @MinLength(1, { message: 'Enter your password' })
  @MaxLength(256)
  password!: string;
}

export class OrganisationLockSettingsDto {
  @IsBoolean()
  passwordRequired!: boolean;
}
