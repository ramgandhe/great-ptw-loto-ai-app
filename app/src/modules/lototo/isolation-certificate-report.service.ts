import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { DATABASE_CONNECTION, Database } from '../../database/database.module';
import {
  assets,
  isolationCertificatePermits,
  isolationCertificatePoints,
  isolationCertificates,
  isolationPointEvidence,
  isolationPointProofs,
  lototoProcedures,
  lototoProcedureVersions,
  organisations,
  permits,
  tenantUsers,
  workLocations,
} from '../../database/schema';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { AuditService } from '../logging/audit.service';
import { PermitPdfDocument } from '../permit/pdf/permit-pdf-document';
import { LototoValidationService } from './lototo-validation.service';

const FOOTER = 'Powered by PermitWiseAI - ViXR India Pvt. Ltd.';
const REPORT_TIMEOUT_MS = 60_000;
const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const IMAGE_MAX_COUNT = 40;
const EMBEDDABLE = new Set(['image/png', 'image/jpeg', 'image/webp']);

const STARTED_STATUSES = new Set([
  'isolation_in_progress',
  'isolated_verified',
  'sanction_for_test',
  'restoration_in_progress',
  'restored_verified',
  'closed',
]);

type ReportPerson = { id: string; name: string; email: string | null };

function formatWhen(value: Date | string | null | undefined, timeZone: string): string {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timeZone.trim() || 'UTC',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function statusLabel(status: string): string {
  switch (status) {
    case 'draft':
      return 'Draft';
    case 'pending_approval':
      return 'Waiting for approval';
    case 'approved':
      return 'Ready';
    case 'isolation_in_progress':
      return 'Isolating';
    case 'isolated_verified':
      return 'Isolated';
    case 'sanction_for_test':
      return 'Isolated · test';
    case 'restoration_in_progress':
      return 'Restoring';
    case 'restored_verified':
      return 'Restored';
    case 'closed':
      return 'Closed';
    default:
      return status;
  }
}

function personLine(people: Map<string, ReportPerson>, id: string | null | undefined): string {
  if (!id) return '—';
  const person = people.get(id);
  if (!person) return id;
  return person.email ? `${person.name} (${person.email})` : person.name;
}

function reportFileName(reference: string, at: Date, timeZone: string): string {
  const safe = reference.replace(/[^A-Za-z0-9-]+/g, '').slice(0, 40) || 'isolation';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timeZone.trim() || 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '00';
  const stamp = `${value('year')}${value('month')}${value('day')}-${value('hour')}${value('minute')}${value('second')}`;
  return `${safe}-isolation-report-${stamp}.pdf`;
}

@Injectable()
export class IsolationCertificateReportService {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    private readonly validationService: LototoValidationService,
    private readonly storageService: StorageService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService,
  ) {}

  async render(
    certificateId: string,
    user: AuthenticatedUser,
  ): Promise<{ buffer: Buffer; fileName: string }> {
    const state = { expired: false };
    const timeoutMs = this.timeoutMs();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await new Promise((resolve, reject) => {
        timer = setTimeout(() => {
          state.expired = true;
          reject(new ServiceUnavailableException('The isolation report took too long. Try again.'));
        }, timeoutMs);
        this.compose(certificateId, user, state).then(resolve, reject);
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private timeoutMs(): number {
    const configured = Number(this.configService.get('permitReport.timeoutMs'));
    return Number.isFinite(configured) && configured > 0 ? configured : REPORT_TIMEOUT_MS;
  }

  private async compose(
    certificateId: string,
    user: AuthenticatedUser,
    state: { expired: boolean },
  ): Promise<{ buffer: Buffer; fileName: string }> {
    const tenantId = this.validationService.requireTenant(user);
    const [certificate] = await this.db
      .select()
      .from(isolationCertificates)
      .where(
        and(eq(isolationCertificates.id, certificateId), eq(isolationCertificates.tenantId, tenantId)),
      );
    if (!certificate) {
      throw new NotFoundException('Energy Isolation Certificate not found');
    }
    if (!STARTED_STATUSES.has(certificate.status)) {
      throw new ConflictException('Generate the report after isolation has started.');
    }

    const [organisation] = await this.db
      .select()
      .from(organisations)
      .where(eq(organisations.tenantId, tenantId))
      .limit(1);
    const timeZone = organisation?.timezone?.trim() || 'UTC';
    const generatedAt = new Date();

    const [asset] = certificate.assetId
      ? await this.db
          .select()
          .from(assets)
          .where(and(eq(assets.id, certificate.assetId), eq(assets.tenantId, tenantId)))
          .limit(1)
      : [null];
    const [location] = certificate.workLocationId
      ? await this.db
          .select()
          .from(workLocations)
          .where(
            and(eq(workLocations.id, certificate.workLocationId), eq(workLocations.tenantId, tenantId)),
          )
          .limit(1)
      : [null];

    let procedure: { code: string; title: string; versionNumber: number | null } | null = null;
    if (certificate.procedureId) {
      const [row] = await this.db
        .select({
          code: lototoProcedures.code,
          title: lototoProcedures.title,
        })
        .from(lototoProcedures)
        .where(and(eq(lototoProcedures.id, certificate.procedureId), eq(lototoProcedures.tenantId, tenantId)))
        .limit(1);
      if (row) {
        let versionNumber: number | null = null;
        if (certificate.procedureVersionId) {
          const [version] = await this.db
            .select({ versionNumber: lototoProcedureVersions.versionNumber })
            .from(lototoProcedureVersions)
            .where(
              and(
                eq(lototoProcedureVersions.id, certificate.procedureVersionId),
                eq(lototoProcedureVersions.procedureId, certificate.procedureId),
              ),
            )
            .limit(1);
          versionNumber = version?.versionNumber ?? null;
        }
        procedure = { ...row, versionNumber };
      }
    }

    const attachedPermits = await this.db
      .select({
        reference: permits.reference,
        title: permits.title,
        status: permits.status,
        attachmentStatus: isolationCertificatePermits.attachmentStatus,
      })
      .from(isolationCertificatePermits)
      .innerJoin(permits, eq(isolationCertificatePermits.permitId, permits.id))
      .where(
        and(
          eq(isolationCertificatePermits.certificateId, certificateId),
          eq(isolationCertificatePermits.tenantId, tenantId),
          eq(permits.tenantId, tenantId),
          ne(isolationCertificatePermits.attachmentStatus, 'detached'),
        ),
      );

    const points = await this.db
      .select()
      .from(isolationCertificatePoints)
      .where(
        and(
          eq(isolationCertificatePoints.certificateId, certificateId),
          eq(isolationCertificatePoints.tenantId, tenantId),
        ),
      )
      .orderBy(asc(isolationCertificatePoints.sortOrder));

    const proofs = points.length
      ? await this.db
          .select()
          .from(isolationPointProofs)
          .where(
            and(
              eq(isolationPointProofs.certificateId, certificateId),
              eq(isolationPointProofs.tenantId, tenantId),
            ),
          )
          .orderBy(asc(isolationPointProofs.verifiedAt))
      : [];

    const evidenceRows = points.length
      ? await this.db
          .select()
          .from(isolationPointEvidence)
          .where(
            and(
              eq(isolationPointEvidence.certificateId, certificateId),
              eq(isolationPointEvidence.tenantId, tenantId),
            ),
          )
          .orderBy(asc(isolationPointEvidence.uploadedAt))
      : [];

    const peopleIds = [
      user.id,
      certificate.isolationAuthorityId,
      certificate.approverId,
      ...points.map((point) => point.appliedBy),
      ...points.map((point) => point.restoredBy),
      ...proofs.map((proof) => proof.verifiedBy),
      ...evidenceRows.map((row) => row.uploadedBy),
    ].filter((id): id is string => Boolean(id));
    const people = await this.loadPeople(tenantId, peopleIds);

    const logo = await this.logoFromOrganisation(organisation);
    const pdf = new PermitPdfDocument({
      header: `${organisation?.name ?? 'Organisation'}  ·  ${certificate.certificateNumber}  ·  Isolation report`,
      footer: FOOTER,
      footerLeft: certificate.certificateNumber,
    });
    pdf.addPage('portrait');

    const address = organisation
      ? [
          organisation.addressLine1,
          organisation.addressLine2,
          organisation.addressState,
          organisation.addressCountry,
          organisation.addressPin,
        ]
          .filter(Boolean)
          .join(', ') || null
      : null;

    await pdf.drawCover(
      {
        organisationName: organisation?.name ?? 'Organisation',
        legalName: organisation?.legalName,
        registrationNumber: organisation?.registrationNumber,
        address,
        site: null,
        timezone: timeZone,
        reference: certificate.certificateNumber,
        title: certificate.title,
        version: procedure?.versionNumber ?? 1,
        lifecycleStatus: statusLabel(certificate.status),
        reportStatus: 'Isolation report',
        generatedAt: formatWhen(generatedAt, timeZone),
        logo,
        documentTitle: 'ENERGY ISOLATION CERTIFICATE',
        referenceLabel: 'Certificate',
      },
      1,
    );

    pdf.section(2, 'Isolation summary');
    pdf.fieldPair(
      ['Place', location?.pathText || location?.name || '—'],
      ['Asset', asset ? `${asset.code ? `${asset.code} — ` : ''}${asset.name}` : '—'],
    );
    pdf.fieldPair(
      [
        'Procedure',
        procedure
          ? `${procedure.code} — ${procedure.title}${procedure.versionNumber != null ? ` (v${procedure.versionNumber})` : ''}`
          : '—',
      ],
      [
        'Execution mode',
        certificate.executionMode === 'simple'
          ? 'Simple'
          : certificate.executionMode === 'standard'
            ? 'Standard'
            : '—',
      ],
    );
    pdf.fieldPair(
      ['Isolation authority', personLine(people, certificate.isolationAuthorityId)],
      ['Approver', personLine(people, certificate.approverId)],
    );
    if (attachedPermits.length === 0) {
      pdf.field('Attached permits', 'None');
    } else {
      pdf.field(
        'Attached permits',
        attachedPermits
          .map((row) => `${row.reference || row.title} (${row.status})`)
          .join('; '),
      );
    }
    pdf.fieldPair(
      ['Isolated at', formatWhen(certificate.isolatedAt, timeZone)],
      ['Restored at', formatWhen(certificate.restoredAt, timeZone)],
    );

    pdf.section(3, 'Isolation points');
    let embedded = 0;
    for (const point of points) {
      pdf.stage(`Point ${point.sortOrder}: ${point.pointCode}`);
      pdf.fieldPair(
        [
          'Energy',
          [
            point.energyOtherText || point.energyType,
            point.magnitude ? `(${point.magnitude})` : null,
          ]
            .filter(Boolean)
            .join(' '),
        ],
        ['Device', point.device || '—'],
      );
      pdf.fieldPair(['Method', point.method || '—'], ['Proof type', point.proof || '—']);
      pdf.field('Location', point.locationText || '—');
      pdf.field('Isolate action', point.action || '—');
      if (point.restoreAction) pdf.field('Restore action', point.restoreAction);

      pdf.fieldPair(
        ['Applied by', personLine(people, point.appliedBy)],
        ['Applied at', formatWhen(point.appliedAt, timeZone)],
      );
      pdf.fieldPair(
        ['Position confirmed', point.positionConfirmed || '—'],
        ['Lock / Tag', [point.lockNumber, point.tagNumber].filter(Boolean).join(' / ') || '—'],
      );

      const pointProofs = proofs.filter((proof) => proof.pointId === point.id);
      if (pointProofs.length === 0) {
        pdf.field('Proofs', 'None recorded yet');
      } else {
        for (const proof of pointProofs) {
          pdf.field(
            `Proof (${proof.result})`,
            `${personLine(people, proof.verifiedBy)} · ${formatWhen(proof.verifiedAt, timeZone)}`,
          );
          if (proof.comment) pdf.field('Proof note', proof.comment);
          if (proof.instrumentMakeModel || proof.instrumentSerialNo || proof.calibrationExpiryDate) {
            pdf.field(
              'Instrument',
              [
                proof.instrumentMakeModel,
                proof.instrumentSerialNo ? `S/N ${proof.instrumentSerialNo}` : null,
                proof.calibrationExpiryDate ? `cal ${proof.calibrationExpiryDate}` : null,
              ]
                .filter(Boolean)
                .join(' · ') || '—',
            );
          }
          const readings = proof.readings ?? {};
          const readingText = Object.entries(readings)
            .filter(([, value]) => value !== undefined && value !== null && value !== '')
            .map(([key, value]) => `${key}: ${String(value)}`)
            .join('; ');
          if (readingText) pdf.field('Readings', readingText);
        }
      }

      pdf.fieldPair(
        ['Restored by', personLine(people, point.restoredBy)],
        ['Restored at', formatWhen(point.restoredAt, timeZone)],
      );
      if (point.restoreNote) pdf.field('Restore note', point.restoreNote);

      const pointEvidence = evidenceRows.filter((row) => row.pointId === point.id);
      if (pointEvidence.length === 0) {
        pdf.field('Evidence', 'None');
      } else {
        for (const row of pointEvidence) {
          pdf.field(
            `Evidence (${row.kind})`,
            `${row.fileName} · ${personLine(people, row.uploadedBy)} · ${formatWhen(row.uploadedAt, timeZone)}`,
          );
          if (
            embedded < IMAGE_MAX_COUNT &&
            EMBEDDABLE.has(row.contentType.split(';')[0].trim().toLowerCase())
          ) {
            try {
              const bytes = await this.storageService.getObject(row.storageKey);
              if (bytes.length > 0 && bytes.length <= IMAGE_MAX_BYTES) {
                await pdf.image(bytes, row.contentType);
                embedded += 1;
              }
            } catch {
              // Skip a missing object; the filename line above still records it.
            }
          }
        }
      }
    }

    pdf.section(4, 'Report');
    pdf.field('Generated at', formatWhen(generatedAt, timeZone));
    pdf.field('Generated by', personLine(people, user.id));

    const buffer = await pdf.finish();
    if (!state.expired) {
      await this.auditService.log({
        action: 'lototo.certificate.report_generated',
        entityType: 'isolation_certificate',
        entityId: certificateId,
        userId: user.id,
        tenantId,
        metadata: {
          certificateNumber: certificate.certificateNumber,
          status: certificate.status,
        },
      });
    }
    return {
      buffer,
      fileName: reportFileName(certificate.certificateNumber, generatedAt, timeZone),
    };
  }

  private async loadPeople(tenantId: string, ids: string[]): Promise<Map<string, ReportPerson>> {
    const unique = [...new Set(ids)];
    const map = new Map<string, ReportPerson>();
    if (unique.length === 0) return map;
    const users = await this.db
      .select({
        id: tenantUsers.keycloakUserId,
        firstName: tenantUsers.firstName,
        lastName: tenantUsers.lastName,
        email: tenantUsers.email,
      })
      .from(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, tenantId), inArray(tenantUsers.keycloakUserId, unique)));
    for (const user of users) {
      const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email || user.id;
      map.set(user.id, { id: user.id, name, email: user.email ?? null });
    }
    return map;
  }

  private async logoFromOrganisation(
    organisation:
      | {
          logoStorageKey: string | null;
          logoContentType: string | null;
        }
      | undefined,
  ): Promise<{ bytes: Buffer; contentType: string } | null> {
    if (!organisation?.logoStorageKey || !organisation.logoContentType) return null;
    try {
      return {
        bytes: await this.storageService.getObject(organisation.logoStorageKey),
        contentType: organisation.logoContentType,
      };
    } catch {
      return null;
    }
  }
}
