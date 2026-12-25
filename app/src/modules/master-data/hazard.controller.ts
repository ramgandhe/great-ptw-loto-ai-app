import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ForceQuery } from '../../common/decorators/force-query.decorator';
import { OrganisationConfig, Roles } from '../../common/decorators/auth.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { MASTER_DATA_READ_ROLES, MASTER_DATA_WRITE_ROLES } from './master-data.constants';
import { CreateHazardDto, HazardCategoryNameDto } from './dto/create-hazard.dto';
import { DecideHazardRequestDto } from './dto/decide-hazard-request.dto';
import { HazardService } from './hazard.service';

@OrganisationConfig()
@Controller('hazards')
export class HazardController {
  constructor(private readonly hazardService: HazardService) {}

  @Roles(...MASTER_DATA_WRITE_ROLES)
  @Post('import-defaults')
  importDefaults(@CurrentUser() user: AuthenticatedUser) {
    return this.hazardService.importDefaults(user);
  }

  @Roles(...MASTER_DATA_WRITE_ROLES)
  @Post()
  create(@Body() dto: CreateHazardDto, @CurrentUser() user: AuthenticatedUser) {
    return this.hazardService.create(dto, user);
  }

  @Roles(...MASTER_DATA_READ_ROLES)
  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.hazardService.findAll(user);
  }

  @Roles(...MASTER_DATA_WRITE_ROLES)
  @Get('catalogue-requests')
  listCatalogueRequests(@CurrentUser() user: AuthenticatedUser) {
    return this.hazardService.listCatalogueRequests(user);
  }

  @Roles(...MASTER_DATA_WRITE_ROLES)
  @Post('catalogue-requests/:id/approve')
  approveCatalogueRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideHazardRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.hazardService.approveCatalogueRequest(id, dto, user);
  }

  @Roles(...MASTER_DATA_WRITE_ROLES)
  @Post('catalogue-requests/:id/reject')
  rejectCatalogueRequest(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.hazardService.rejectCatalogueRequest(id, user);
  }

  @Roles(...MASTER_DATA_WRITE_ROLES)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: Partial<CreateHazardDto>,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.hazardService.update(id, dto, user);
  }

  @Roles(...MASTER_DATA_WRITE_ROLES)
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @ForceQuery() force: boolean,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.hazardService.remove(id, user, force);
  }
}

@OrganisationConfig()
@Controller('hazard-category-names')
export class HazardCategoryNameController {
  constructor(private readonly hazardService: HazardService) {}

  @Roles(...MASTER_DATA_READ_ROLES)
  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.hazardService.listCategoryNames(user);
  }

  @Roles(...MASTER_DATA_WRITE_ROLES)
  @Post()
  create(@Body() body: HazardCategoryNameDto, @CurrentUser() user: AuthenticatedUser) {
    return this.hazardService.createCategoryName(body.name, user);
  }

  @Roles(...MASTER_DATA_WRITE_ROLES)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: HazardCategoryNameDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.hazardService.updateCategoryName(id, body.name, user);
  }

  @Roles(...MASTER_DATA_WRITE_ROLES)
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @ForceQuery() force: boolean,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.hazardService.deleteCategoryName(id, user, force);
  }
}
