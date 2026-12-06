import { Module } from '@nestjs/common';
import { KeycloakAdminModule } from '../../infrastructure/keycloak/keycloak-admin.module';
import { AuthModule } from '../auth/auth.module';
import { OrganisationModule } from '../organisation/organisation.module';
import { PlatformDefaultsController } from './platform-defaults.controller';
import { PlatformDefaultsService } from './platform-defaults.service';
import {
  AccessRequestsController,
  PlatformAccessRequestsController,
  PlatformIndustriesController,
  PlatformPostalLookupController,
  PlatformTenantInvitesController,
  PlatformTenantsController,
} from './platform-tenants.controller';
import { PlatformAccessRequestsService } from './platform-access-requests.service';
import { PlatformTenantsService } from './platform-tenants.service';
import { PostalLookupService } from './postal-lookup.service';
import { TenantPurgeService } from './tenant-purge.service';

@Module({
  imports: [KeycloakAdminModule, AuthModule, OrganisationModule],
  controllers: [
    PlatformTenantsController,
    PlatformIndustriesController,
    PlatformTenantInvitesController,
    AccessRequestsController,
    PlatformAccessRequestsController,
    PlatformPostalLookupController,
    PlatformDefaultsController,
  ],
  providers: [
    PlatformTenantsService,
    PlatformAccessRequestsService,
    PlatformDefaultsService,
    PostalLookupService,
    TenantPurgeService,
  ],
})
export class PlatformModule {}
