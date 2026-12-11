import { Module } from '@nestjs/common';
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
import { OrganisationService } from './organisation.service';
import { PermitTemplateService } from './permit-template.service';

@Module({
  imports: [LoggingModule],
  controllers: [
    OrganisationController,
    FeatureAccessController,
    PlantController,
    DepartmentController,
    LocationController,
    ApprovalWorkflowController,
    PermitTemplateController,
    NotificationPreferenceController,
  ],
  providers: [OrganisationService, PermitTemplateService, FeatureAccessService],
  exports: [OrganisationService, FeatureAccessService],
})
export class OrganisationModule {}
