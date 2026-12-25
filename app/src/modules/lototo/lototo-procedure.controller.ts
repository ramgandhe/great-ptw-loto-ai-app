import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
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
import { ForceQuery } from '../../common/decorators/force-query.decorator';
import { OrganisationConfig, Roles } from '../../common/decorators/auth.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { CreateLototoProcedureDto, UpdateLototoProcedureDto } from './dto/lototo-procedure.dto';
import {
  LOTOTO_LIBRARY_READ_ROLES,
  LOTOTO_LIBRARY_WRITE_ROLES,
  LOTOTO_PROCEDURE_IMPORT_ROLES,
} from './lototo.constants';
import { LOTOTO_IMPORT_MAX_BYTES } from './lototo-procedure-excel.parser';
import { LototoProcedureImportService } from './lototo-procedure-import.service';
import { LototoProcedurePdfImportService } from './lototo-procedure-pdf-import.service';
import { LototoProcedureTemplateService } from './lototo-procedure-template.service';
import { LototoProcedureService } from './lototo-procedure.service';
import { UploadedFilePayload } from '../permit/uploaded-file.interface';

@OrganisationConfig()
@Controller('lototo/procedures')
export class LototoProcedureController {
  constructor(
    private readonly procedureService: LototoProcedureService,
    private readonly templateService: LototoProcedureTemplateService,
    private readonly importService: LototoProcedureImportService,
    private readonly pdfImportService: LototoProcedurePdfImportService,
  ) {}

  @Roles(...LOTOTO_LIBRARY_WRITE_ROLES)
  @Post()
  create(@Body() dto: CreateLototoProcedureDto, @CurrentUser() user: AuthenticatedUser) {
    return this.procedureService.create(dto, user);
  }

  @Roles(...LOTOTO_LIBRARY_READ_ROLES)
  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('machineryId') machineryId?: string,
    @Query('assetId') assetId?: string,
    @Query('workLocationId') workLocationId?: string,
    @Query('published') published?: string,
  ) {
    return this.procedureService.list(user, machineryId, published === 'true', assetId, workLocationId);
  }

  @Roles(...LOTOTO_PROCEDURE_IMPORT_ROLES)
  @Get('import/template')
  async downloadTemplate(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: import('express').Response,
  ) {
    const { buffer, fileName } = await this.templateService.buildTemplate(user);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('X-Template-Filename', fileName);
    return new StreamableFile(buffer);
  }

  @Roles(...LOTOTO_PROCEDURE_IMPORT_ROLES)
  @Post('import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: LOTOTO_IMPORT_MAX_BYTES } }))
  importExcel(
    @UploadedFile() file: UploadedFilePayload,
    @Body('confirmOverride') confirmOverride: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.importService.import(file, confirmOverride === 'true' || confirmOverride === '1', user);
  }

  @Roles(...LOTOTO_PROCEDURE_IMPORT_ROLES)
  @Post('import/pdf')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  importPdf(@UploadedFile() file: UploadedFilePayload, @CurrentUser() user: AuthenticatedUser) {
    return this.pdfImportService.start(file, user);
  }

  @Roles(...LOTOTO_PROCEDURE_IMPORT_ROLES)
  @Get('import/pdf/jobs/:jobId')
  pdfImportStatus(@Param('jobId', ParseUUIDPipe) jobId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.pdfImportService.getStatus(jobId, user);
  }

  @Roles(...LOTOTO_PROCEDURE_IMPORT_ROLES)
  @Post('import/pdf/jobs/:jobId/confirm-override')
  pdfImportConfirm(@Param('jobId', ParseUUIDPipe) jobId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.pdfImportService.confirmOverride(jobId, user);
  }

  @Roles(...LOTOTO_PROCEDURE_IMPORT_ROLES)
  @Post('import/pdf/jobs/:jobId/cancel')
  pdfImportCancel(@Param('jobId', ParseUUIDPipe) jobId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.pdfImportService.cancel(jobId, user);
  }

  @Roles(...LOTOTO_LIBRARY_READ_ROLES)
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.procedureService.get(id, user);
  }

  @Roles(...LOTOTO_LIBRARY_WRITE_ROLES)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLototoProcedureDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.procedureService.update(id, dto, user);
  }

  @Roles(...LOTOTO_LIBRARY_WRITE_ROLES)
  @Post(':id/publish')
  publish(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.procedureService.publish(id, user);
  }

  @Roles(...LOTOTO_LIBRARY_WRITE_ROLES)
  @Post(':id/revisions')
  revise(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.procedureService.createRevision(id, user);
  }

  @Roles(...LOTOTO_LIBRARY_WRITE_ROLES)
  @Post(':id/deactivate')
  deactivate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.procedureService.deactivate(id, user);
  }

  @Roles(...LOTOTO_LIBRARY_WRITE_ROLES)
  @Post(':id/reactivate')
  reactivate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.procedureService.reactivate(id, user);
  }

  @Roles(...LOTOTO_LIBRARY_WRITE_ROLES)
  @Post(':id/lockout-points/:pointId/photo')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  uploadPhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('pointId', ParseUUIDPipe) pointId: string,
    @UploadedFile() file: UploadedFilePayload,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.procedureService.uploadPointPhoto(id, pointId, file, user);
  }

  @Roles(...LOTOTO_LIBRARY_WRITE_ROLES)
  @Delete(':id/lockout-points/:pointId/photo')
  removePhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('pointId', ParseUUIDPipe) pointId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.procedureService.removePointPhoto(id, pointId, user);
  }

  @Roles(...LOTOTO_LIBRARY_WRITE_ROLES)
  @Post(':id/sequence-steps/:stepId/photo')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  uploadStepPhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('stepId', ParseUUIDPipe) stepId: string,
    @UploadedFile() file: UploadedFilePayload,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.procedureService.uploadStepPhoto(id, stepId, file, user);
  }

  @Roles(...LOTOTO_LIBRARY_WRITE_ROLES)
  @Delete(':id/sequence-steps/:stepId/photo')
  removeStepPhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('stepId', ParseUUIDPipe) stepId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.procedureService.removeStepPhoto(id, stepId, user);
  }

  @Roles(...LOTOTO_LIBRARY_READ_ROLES)
  @Get(':id/inspections')
  listInspections(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.procedureService.listInspections(id, user);
  }

  @Roles(...LOTOTO_LIBRARY_WRITE_ROLES, 'safety-officer')
  @Post(':id/inspections')
  recordInspection(
    @Param('id', ParseUUIDPipe) id: string,
    @Body()
    body: {
      result: 'pass' | 'needs_revision';
      employeesObserved?: string;
      notes?: string;
      nextDueOn?: string;
    },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.procedureService.recordInspection(id, body, user);
  }

  @Roles(...LOTOTO_LIBRARY_WRITE_ROLES)
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @ForceQuery() force: boolean,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.procedureService.remove(id, user, force);
  }
}

@OrganisationConfig()
@Controller('lototo/procedure-versions')
export class LototoProcedureVersionController {
  constructor(private readonly procedureService: LototoProcedureService) {}

  @Roles(...LOTOTO_LIBRARY_READ_ROLES)
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.procedureService.getVersion(id, user);
  }
}
