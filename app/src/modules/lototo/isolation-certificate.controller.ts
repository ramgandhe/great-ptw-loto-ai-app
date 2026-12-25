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
import { Throttle } from '@nestjs/throttler';
import { OrganisationConfig, Roles } from '../../common/decorators/auth.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { UploadedFilePayload } from '../permit/uploaded-file.interface';
import {
  ApplyCertificatePointDto,
  CompleteSimplePointDto,
  CreateIsolationCertificateDto,
  RecordPointProofDto,
  RestoreCertificatePointDto,
  TransitionIsolationCertificateDto,
  UpdateIsolationCertificateDto,
} from './dto/isolation-certificate.dto';
import {
  APP_SETTINGS_ROLES,
  LOTOTO_LIBRARY_READ_ROLES,
  LOTOTO_WRITE_ROLES,
} from './lototo.constants';
import { IsolationCertificateReportService } from './isolation-certificate-report.service';
import { IsolationCertificateService } from './isolation-certificate.service';
import type { LototoTenantOptions } from './lototo-options';

@Controller('lototo/certificates')
export class IsolationCertificateController {
  constructor(
    private readonly certificateService: IsolationCertificateService,
    private readonly reportService: IsolationCertificateReportService,
  ) {}

  @Roles(...LOTOTO_WRITE_ROLES, 'permit-operator')
  @Post()
  create(@Body() dto: CreateIsolationCertificateDto, @CurrentUser() user: AuthenticatedUser) {
    return this.certificateService.create(dto, user);
  }

  @Roles(...LOTOTO_LIBRARY_READ_ROLES)
  @Get('options')
  getOptions(@CurrentUser() user: AuthenticatedUser) {
    return this.certificateService.getOptions(user);
  }

  /** Prefer Organisation → App Settings. Kept for compatibility. */
  @Roles(...APP_SETTINGS_ROLES)
  @OrganisationConfig()
  @Patch('options')
  saveOptions(@Body() body: Partial<LototoTenantOptions>, @CurrentUser() user: AuthenticatedUser) {
    return this.certificateService.saveOptions(body, user);
  }

  /** Tenant-owner App Settings: LOTOTO mode and site rules. */
  @Roles(...APP_SETTINGS_ROLES)
  @OrganisationConfig()
  @Patch('app-settings')
  saveAppSettings(@Body() body: Partial<LototoTenantOptions>, @CurrentUser() user: AuthenticatedUser) {
    return this.certificateService.saveAppSettings(body, user);
  }

  @Roles(...LOTOTO_LIBRARY_READ_ROLES)
  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: string,
    @Query('discipline') discipline?: string,
    @Query('workLocationId') workLocationId?: string,
    @Query('assetId') assetId?: string,
    @Query('isLongTerm') isLongTerm?: string,
  ) {
    return this.certificateService.findAll(user, {
      status,
      discipline,
      workLocationId,
      assetId,
      isLongTerm: isLongTerm !== undefined ? isLongTerm === 'true' : undefined,
    });
  }

  @Roles(...LOTOTO_LIBRARY_READ_ROLES)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Get(':id/report.pdf')
  async report(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: import('express').Response,
  ) {
    const file = await this.reportService.render(id, user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${file.fileName}"`);
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(file.buffer);
  }

  @Roles(...LOTOTO_LIBRARY_READ_ROLES)
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.certificateService.findOne(id, user);
  }

  @Roles(...LOTOTO_WRITE_ROLES, 'permit-operator')
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateIsolationCertificateDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.certificateService.update(id, dto, user);
  }

  @Roles(...LOTOTO_WRITE_ROLES, 'permit-operator', 'safety-officer')
  @Patch(':id/transition')
  transition(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionIsolationCertificateDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.certificateService.transition(id, dto, user);
  }

  @Roles(...LOTOTO_WRITE_ROLES, 'permit-operator')
  @Post(':id/points/:pointId/apply')
  applyPoint(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('pointId', ParseUUIDPipe) pointId: string,
    @Body() dto: ApplyCertificatePointDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.certificateService.applyPoint(id, pointId, dto, user);
  }

  @Roles(...LOTOTO_WRITE_ROLES, 'permit-operator')
  @Post(':id/points/:pointId/complete-simple')
  completeSimplePoint(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('pointId', ParseUUIDPipe) pointId: string,
    @Body() dto: CompleteSimplePointDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.certificateService.completeSimplePoint(id, pointId, dto, user);
  }

  @Roles(...LOTOTO_WRITE_ROLES, 'permit-operator', 'safety-officer')
  @Post(':id/points/:pointId/proofs')
  recordProof(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('pointId', ParseUUIDPipe) pointId: string,
    @Body() dto: RecordPointProofDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.certificateService.recordProof(id, pointId, dto, user);
  }

  @Roles(...LOTOTO_WRITE_ROLES, 'permit-operator')
  @Post(':id/points/:pointId/restore')
  restorePoint(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('pointId', ParseUUIDPipe) pointId: string,
    @Body() dto: RestoreCertificatePointDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.certificateService.restorePoint(id, pointId, user, dto ?? {});
  }

  @Roles(...LOTOTO_WRITE_ROLES, 'permit-operator', 'safety-officer')
  @Post(':id/points/:pointId/evidence')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  uploadEvidence(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('pointId', ParseUUIDPipe) pointId: string,
    @Query('kind') kind: string,
    @UploadedFile() file: UploadedFilePayload,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const evidenceKind = kind === 'restore' || kind === 'proof' ? kind : 'apply';
    return this.certificateService.uploadPointEvidence(id, pointId, evidenceKind, file, user);
  }

  @Roles(...LOTOTO_LIBRARY_READ_ROLES)
  @Get(':id/permits')
  getAttachedPermits(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.certificateService.getAttachedPermits(id, user);
  }

  @Roles(...LOTOTO_WRITE_ROLES, 'permit-operator')
  @Post(':id/permits/:permitId')
  attachPermit(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('permitId', ParseUUIDPipe) permitId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.certificateService.attachPermit(id, permitId, user);
  }

  @Roles(...LOTOTO_WRITE_ROLES, 'permit-operator')
  @Delete(':id/permits/:permitId')
  detachPermit(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('permitId', ParseUUIDPipe) permitId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.certificateService.detachPermit(id, permitId, user);
  }
}
