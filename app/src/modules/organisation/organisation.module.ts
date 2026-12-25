import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { LoggingModule } from '../logging/logging.module';
import {
  ApprovalWorkflowController,
  DepartmentController,
  LocationController,
  NotificationPreferenceController,
  OrganisationController,
  PermitTemplateController,
  PlantController,
} from './organisation.controller';
import { FeatureAccessController } from './feature-access.controller';
import { FeatureAccessService } from './feature-access.service';
import { OrganisationLockController } from './organisation-lock.controller';
import { OrganisationLockService } from './organisation-lock.service';
import { OrganisationService } from './organisation.service';
import { PermitTemplateService } from './permit-template.service';

@Module({
  imports: [LoggingModule, AuthModule],
  controllers: [
    OrganisationController,
    FeatureAccessController,
    OrganisationLockController,
    PlantController,
    DepartmentController,
    LocationController,
    ApprovalWorkflowController,
    PermitTemplateController,
    NotificationPreferenceController,
  ],
  providers: [OrganisationService, PermitTemplateService, FeatureAccessService, OrganisationLockService],
  exports: [OrganisationService, FeatureAccessService, OrganisationLockService],
})
export class OrganisationModule {}
