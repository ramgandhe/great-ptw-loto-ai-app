import { Body, Controller, Get, Patch } from '@nestjs/common';
import { Authenticated, OrganisationConfig, Roles } from '../../common/decorators/auth.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { APP_SETTINGS_ROLES } from '../lototo/lototo.constants';
import { flattenFeatureAccessPatch, PatchFeatureAccessDto } from './dto/feature-access.dto';
import { FeatureAccessService } from './feature-access.service';
import type { OwnerAdminFeatureAccess } from './feature-access';

@Controller('feature-access')
export class FeatureAccessController {
  constructor(private readonly featureAccessService: FeatureAccessService) {}

  /** Effective flags for the signed-in user (nav / hub filtering). */
  @Authenticated()
  @Get('effective')
  effective(@CurrentUser() user: AuthenticatedUser) {
    return this.featureAccessService.getEffective(user);
  }

  @Roles(...APP_SETTINGS_ROLES)
  @Get('owner-admin')
  ownerAdminSettings(@CurrentUser() user: AuthenticatedUser) {
    return this.featureAccessService.getOwnerAdminSettings(user);
  }

  @Roles(...APP_SETTINGS_ROLES)
  @OrganisationConfig()
  @Patch('owner-admin')
  saveOwnerAdmin(@Body() dto: PatchFeatureAccessDto, @CurrentUser() user: AuthenticatedUser) {
    return this.featureAccessService.saveOwnerAdminSettings(
      user,
      flattenFeatureAccessPatch(dto) as Partial<OwnerAdminFeatureAccess>,
    );
  }
}
