import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ForceQuery } from '../../common/decorators/force-query.decorator';
import { OrganisationConfig, Roles } from '../../common/decorators/auth.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { MASTER_DATA_READ_ROLES, MASTER_DATA_WRITE_ROLES } from './master-data.constants';
import { CreatePermitTypeDto } from './dto/create-permit-type.dto';
import { UpdatePermitTypeDto } from './dto/update-permit-type.dto';
import { PermitTypeService } from './permit-type.service';

@OrganisationConfig()
@Controller('permit-types')
export class PermitTypeController {
  constructor(private readonly permitTypeService: PermitTypeService) {}

  @Roles(...MASTER_DATA_WRITE_ROLES)
  @Post('import-defaults')
  importDefaults(@CurrentUser() user: AuthenticatedUser) {
    return this.permitTypeService.importDefaults(user);
  }

  @Roles(...MASTER_DATA_WRITE_ROLES)
  @Post()
  create(@Body() dto: CreatePermitTypeDto, @CurrentUser() user: AuthenticatedUser) {
    return this.permitTypeService.create(dto, user);
  }

  @Roles(...MASTER_DATA_READ_ROLES)
  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.permitTypeService.findAll(user);
  }

  @Roles(...MASTER_DATA_WRITE_ROLES)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePermitTypeDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.permitTypeService.update(id, dto, user);
  }

  @Roles(...MASTER_DATA_WRITE_ROLES)
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @ForceQuery() force: boolean,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.permitTypeService.remove(id, user, force);
  }
}
