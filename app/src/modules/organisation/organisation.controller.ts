import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { OrganisationConfig, Roles } from '../../common/decorators/auth.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { ORGANISATION_READ_ROLES, ORGANISATION_WRITE_ROLES } from './organisation.constants';
import { CreateOrgEntityDto, UpdateOrgEntityDto } from './dto/org-entity.dto';
import { CreateOrganisationDto, UpdateOrganisationDto } from './dto/organisation.dto';
import { CreatePermitTemplateDto, UpdatePermitTemplateDto } from './dto/permit-template.dto';
import { ORGANISATION_LOGO_MAX_BYTES } from './organisation-logo';
import { OrganisationService } from './organisation.service';
import { PermitTemplateService } from './permit-template.service';
import { UploadedFilePayload } from '../permit/uploaded-file.interface';
import { ForceQuery } from '../../common/decorators/force-query.decorator';

@OrganisationConfig()
@Controller('organisations')
export class OrganisationController {
  constructor(private readonly organisationService: OrganisationService) {}

  @Roles(...ORGANISATION_READ_ROLES)
  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.organisationService.listOrganisations(user);
  }

  @Roles(...ORGANISATION_READ_ROLES)
  @Get(':id/logo')
  async logo(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: import('express').Response,
  ) {
    const file = await this.organisationService.readLogo(id, user);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(file.bytes);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Post(':id/logo')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: ORGANISATION_LOGO_MAX_BYTES } }))
  setLogo(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedFilePayload,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.organisationService.setLogo(id, file, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Delete(':id/logo')
  removeLogo(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.organisationService.removeLogo(id, user);
  }

  @Roles(...ORGANISATION_READ_ROLES)
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.organisationService.getOrganisation(id, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Post()
  create(@Body() dto: CreateOrganisationDto, @CurrentUser() user: AuthenticatedUser) {
    return this.organisationService.createOrganisation(dto, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrganisationDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.organisationService.updateOrganisation(id, dto, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @ForceQuery() force: boolean,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.organisationService.archiveOrganisation(id, user, force);
  }
}

@OrganisationConfig()
@Controller('plants')
export class PlantController {
  constructor(private readonly organisationService: OrganisationService) {}

  @Roles(...ORGANISATION_READ_ROLES)
  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser, @Query('archived') archived?: string) {
    return this.organisationService.listPlants(user, archived === 'true');
  }

  @Roles(...ORGANISATION_READ_ROLES)
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.organisationService.getPlant(id, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Post()
  create(@Body() dto: CreateOrgEntityDto, @CurrentUser() user: AuthenticatedUser) {
    return this.organisationService.createPlant(dto, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrgEntityDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.organisationService.updatePlant(id, dto, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @ForceQuery() force: boolean,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.organisationService.archivePlant(id, user, force);
  }
}

@OrganisationConfig()
@Controller('departments')
export class DepartmentController {
  constructor(private readonly organisationService: OrganisationService) {}

  @Roles(...ORGANISATION_READ_ROLES)
  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser, @Query('archived') archived?: string) {
    return this.organisationService.listDepartments(user, archived === 'true');
  }

  @Roles(...ORGANISATION_READ_ROLES)
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.organisationService.getDepartment(id, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Post()
  create(@Body() dto: CreateOrgEntityDto, @CurrentUser() user: AuthenticatedUser) {
    return this.organisationService.createDepartment(dto, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrgEntityDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.organisationService.updateDepartment(id, dto, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @ForceQuery() force: boolean,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.organisationService.archiveDepartment(id, user, force);
  }
}

@OrganisationConfig()
@Controller('locations')
export class LocationController {
  constructor(private readonly organisationService: OrganisationService) {}

  @Roles(...ORGANISATION_READ_ROLES)
  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser, @Query('archived') archived?: string) {
    return this.organisationService.listLocations(user, archived === 'true');
  }

  @Roles(...ORGANISATION_READ_ROLES)
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.organisationService.getLocation(id, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Post()
  create(@Body() dto: CreateOrgEntityDto, @CurrentUser() user: AuthenticatedUser) {
    return this.organisationService.createLocation(dto, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrgEntityDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.organisationService.updateLocation(id, dto, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @ForceQuery() force: boolean,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.organisationService.archiveLocation(id, user, force);
  }
}

@OrganisationConfig()
@Controller('approval-workflows')
export class ApprovalWorkflowController {
  constructor(private readonly organisationService: OrganisationService) {}

  @Roles(...ORGANISATION_READ_ROLES)
  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser, @Query('archived') archived?: string) {
    return this.organisationService.listWorkflows(user, archived === 'true');
  }

  @Roles(...ORGANISATION_READ_ROLES)
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.organisationService.getWorkflow(id, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Post()
  create(@Body() dto: CreateOrgEntityDto, @CurrentUser() user: AuthenticatedUser) {
    return this.organisationService.createWorkflow(dto, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Post(':id/activate')
  activate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.organisationService.activateWorkflow(id, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrgEntityDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.organisationService.updateWorkflow(id, dto, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @ForceQuery() force: boolean,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.organisationService.archiveWorkflow(id, user, force);
  }
}

@OrganisationConfig()
@Controller('permit-templates')
export class PermitTemplateController {
  constructor(private readonly permitTemplates: PermitTemplateService) {}

  @Roles(...ORGANISATION_READ_ROLES)
  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.permitTemplates.list(user);
  }

  @Roles(...ORGANISATION_READ_ROLES)
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.permitTemplates.get(id, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Post()
  create(@Body() dto: CreatePermitTemplateDto, @CurrentUser() user: AuthenticatedUser) {
    return this.permitTemplates.create(dto, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Post(':id/publish')
  publish(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.permitTemplates.publish(id, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Post(':id/deactivate')
  deactivate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.permitTemplates.deactivate(id, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePermitTemplateDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.permitTemplates.update(id, dto, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.permitTemplates.remove(id, user);
  }
}

@OrganisationConfig()
@Controller('notification-preferences')
export class NotificationPreferenceController {
  constructor(private readonly organisationService: OrganisationService) {}

  @Roles(...ORGANISATION_READ_ROLES)
  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.organisationService.listNotificationPreferences(user);
  }

  @Roles(...ORGANISATION_READ_ROLES)
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.organisationService.getNotificationPreference(id, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Post()
  create(
    @Body() dto: { name: string; channel?: string; eventType?: string; enabled?: boolean },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.organisationService.createNotificationPreference(dto, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: { name?: string; channel?: string; eventType?: string; enabled?: boolean },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.organisationService.updateNotificationPreference(id, dto, user);
  }

  @Roles(...ORGANISATION_WRITE_ROLES)
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @ForceQuery() force: boolean,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.organisationService.archiveNotificationPreference(id, user, force);
  }
}
