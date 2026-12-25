import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ForceQuery } from '../../common/decorators/force-query.decorator';
import { OrganisationConfig, Roles } from '../../common/decorators/auth.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { MASTER_DATA_READ_ROLES, MASTER_DATA_WRITE_ROLES } from './master-data.constants';
import { CreateGasTestingDto } from './dto/create-gas-testing.dto';
import { UpdateGasTestingDto } from './dto/update-gas-testing.dto';
import { GasTestingService } from './gas-testing.service';

@OrganisationConfig()
@Controller('gas-testing')
export class GasTestingController {
  constructor(private readonly gasTestingService: GasTestingService) {}

  @Roles(...MASTER_DATA_WRITE_ROLES)
  @Post()
  create(@Body() dto: CreateGasTestingDto, @CurrentUser() user: AuthenticatedUser) {
    return this.gasTestingService.create(dto, user);
  }

  @Roles(...MASTER_DATA_READ_ROLES)
  @Get('defaults')
  defaults(
    @CurrentUser() user: AuthenticatedUser,
    @Query('workLocationId') workLocationId?: string,
    @Query('assetId') assetId?: string | string[],
  ) {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!workLocationId || !uuid.test(workLocationId)) {
      throw new BadRequestException('workLocationId must be a UUID');
    }
    const assetIds = (Array.isArray(assetId) ? assetId : assetId ? [assetId] : []).filter(Boolean);
    if (assetIds.some((id) => !uuid.test(id))) {
      throw new BadRequestException('assetId must be a UUID');
    }
    return this.gasTestingService.defaults(user, workLocationId, assetIds);
  }

  @Roles(...MASTER_DATA_READ_ROLES)
  @Get('place')
  place(
    @CurrentUser() user: AuthenticatedUser,
    @Query('locationId') locationId?: string,
    @Query('parentId') parentId?: string,
    @Query('assetId') assetId?: string,
    @Query('workLocationId') workLocationId?: string,
    @Query('parentAssetId') parentAssetId?: string,
  ) {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    for (const id of [locationId, parentId, assetId, workLocationId, parentAssetId]) {
      if (id && !uuid.test(id)) throw new BadRequestException('Place id must be a UUID');
    }
    return this.gasTestingService.place(user, {
      locationId,
      parentId: parentId === undefined ? undefined : parentId || null,
      assetId,
      workLocationId,
      parentAssetId: parentAssetId === undefined ? undefined : parentAssetId || null,
    });
  }

  @Roles(...MASTER_DATA_READ_ROLES)
  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.gasTestingService.findAll(user);
  }

  @Roles(...MASTER_DATA_WRITE_ROLES)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGasTestingDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.gasTestingService.update(id, dto, user);
  }

  @Roles(...MASTER_DATA_WRITE_ROLES)
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @ForceQuery() force: boolean,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.gasTestingService.remove(id, user, force);
  }
}
