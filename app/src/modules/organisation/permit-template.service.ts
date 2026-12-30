import { randomUUID } from 'crypto';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import { requireTenant } from '../../common/helpers/tenant-context';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { DATABASE_CONNECTION, Database } from '../../database/database.module';
import {
  assets,
  gasTestingCatalogue,
  hazardCategories,
  lototoProcedures,
  permitTemplateAssets,
  permitTemplateCrew,
  permitTemplateGasTests,
  permitTemplateHazards,
  permitTemplateLototo,
  permitTemplatePpe,
  permitTemplateSafetyOfficers,
  permitTemplates,
  permitTypes,
  ppeCatalogue,
  tenantUsers,
  workLocations,
} from '../../database/schema';
import { AuditService } from '../logging/audit.service';
import { codeForName, descendantIds } from '../place/place-rules';
import {
  CreatePermitTemplateDto,
  TemplateCrewDto,
  TemplateGasTestDto,
  TemplateHazardDto,
  TemplateLototoDto,
  TemplatePpeDto,
  UpdatePermitTemplateDto,
} from './dto/permit-template.dto';

type CrewInput = { userId: string | null; name: string | null; phone: string | null };

type HazardInput = {
  hazardId: string | null;
  customKey: string | null;
  customName: string | null;
  customDescription: string | null;
  extraConsequences: string[];
  extraRisks: string[];
  extraControls: string[];
  omittedConsequences: string[];
  omittedRisks: string[];
  omittedControls: string[];
};

type PpeInput = { ppeId: string; quantity: number };
type LototoInput = { procedureId: string; crewUserIds: string[] };
type GasInput = {
  catalogueId: string | null;
  parameter: string | null;
  unit: string | null;
  minimum: number | null;
  maximum: number | null;
  removedReason: string | null;
};

type TemplateFields = {
  name: string;
  code?: string;
  description?: string | null;
  permitTypeId?: string | null;
  workLocationId?: string | null;
  assetIds?: string[];
  allowReceiverAsOperator?: boolean;
  operatorUserId?: string | null;
  hazards?: TemplateHazardDto[];
  ppe?: TemplatePpeDto[];
  lototo?: TemplateLototoDto[];
  gasTests?: TemplateGasTestDto[];
  safetyOfficerIds?: string[];
  crew?: TemplateCrewDto[];
};

function lines(values: string[] | undefined): string[] {
  return (values ?? []).map((line) => line.trim()).filter(Boolean);
}

const PUBLISH_GAPS = [
  ['work location', (row: { workLocationId: string | null }) => !row.workLocationId],
  ['permit type', (row: { permitTypeId: string | null }) => !row.permitTypeId],
  ['hazard', (row: { hazards: HazardInput[] }) => row.hazards.length === 0],
] as const;

function uniqueIds(ids: string[] | undefined): string[] {
  return [...new Set((ids ?? []).map((id) => id.trim()).filter(Boolean))];
}

function hasRole(row: { role: string; roles: string[] | null }, role: string): boolean {
  return row.role === role || (row.roles ?? []).includes(role);
}

@Injectable()
export class PermitTemplateService {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    private readonly auditService: AuditService,
  ) {}

  async list(user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    return this.db
      .select({
        id: permitTemplates.id,
        name: permitTemplates.name,
        code: permitTemplates.code,
        description: permitTemplates.description,
        status: permitTemplates.status,
        permitTypeId: permitTemplates.permitTypeId,
        workLocationId: permitTemplates.workLocationId,
        updatedAt: permitTemplates.updatedAt,
      })
      .from(permitTemplates)
      .where(and(eq(permitTemplates.tenantId, tenantId), ne(permitTemplates.status, 'archived')))
      .orderBy(asc(permitTemplates.name));
  }

  async get(id: string, user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    const row = await this.loadRow(id, tenantId);
    return this.present(row);
  }

  async create(dto: CreatePermitTemplateDto, user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    const fields = await this.normalize(dto, tenantId);
    const code = await this.codeFor(tenantId, fields.name, fields.code, null);
    try {
      const created = await this.db.transaction(async (tx) => {
        const [row] = await tx
          .insert(permitTemplates)
          .values({
            tenantId,
            name: fields.name,
            code,
            description: fields.description,
            status: 'draft',
            permitTypeId: fields.permitTypeId,
            workLocationId: fields.workLocationId,
            allowReceiverAsOperator: fields.allowReceiverAsOperator,
            operatorUserId: fields.operatorUserId,
            createdBy: user.id,
            updatedBy: user.id,
          })
          .returning();
        await this.replaceChildren(tx, row.id, user.id, fields);
        return row;
      });
      await this.audit('permit_template.created', created.id, user, tenantId);
      return this.present(created);
    } catch (error) {
      this.rethrowUnique(error);
    }
  }

  async update(id: string, dto: UpdatePermitTemplateDto, user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    const current = await this.loadRow(id, tenantId);
    const assetIds = dto.assetIds !== undefined ? dto.assetIds : await this.assetIdsOf(id);
    const fields = await this.normalize(
      {
        name: dto.name ?? current.name,
        code: dto.code ?? current.code,
        description: dto.description !== undefined ? dto.description : current.description,
        permitTypeId: dto.permitTypeId !== undefined ? dto.permitTypeId : current.permitTypeId,
        workLocationId: dto.workLocationId !== undefined ? dto.workLocationId : current.workLocationId,
        assetIds,
        allowReceiverAsOperator: dto.allowReceiverAsOperator !== undefined ? dto.allowReceiverAsOperator : current.allowReceiverAsOperator,
        operatorUserId: dto.operatorUserId !== undefined ? dto.operatorUserId : current.operatorUserId,
        hazards: dto.hazards,
        ppe: dto.ppe,
        lototo: dto.lototo,
        gasTests: dto.gasTests,
        safetyOfficerIds: dto.safetyOfficerIds,
        crew: dto.crew,
      },
      tenantId,
    );
    if (dto.hazards === undefined) fields.hazards = await this.hazardsOf(id);
    if (dto.ppe === undefined) fields.ppe = await this.ppeOf(id);
    if (dto.lototo === undefined) fields.lototo = await this.lototoOf(id);
    if (dto.gasTests === undefined) fields.gasTests = await this.gasOf(id);
    if (dto.safetyOfficerIds === undefined) fields.safetyOfficerIds = await this.officerIds(id);
    if (dto.crew === undefined) fields.crew = await this.crewOf(id);
    const code = dto.code !== undefined && dto.code.trim() !== current.code
      ? await this.codeFor(tenantId, fields.name, dto.code, id)
      : current.code;
    try {
      const saved = await this.db.transaction(async (tx) => {
        const [row] = await tx
          .update(permitTemplates)
          .set({
            name: fields.name,
            code,
            description: fields.description,
            status: 'draft',
            permitTypeId: fields.permitTypeId,
            workLocationId: fields.workLocationId,
            allowReceiverAsOperator: fields.allowReceiverAsOperator,
            operatorUserId: fields.operatorUserId,
            updatedBy: user.id,
            updatedAt: new Date(),
          })
          .where(and(eq(permitTemplates.id, id), eq(permitTemplates.tenantId, tenantId)))
          .returning();
        await this.replaceChildren(tx, id, user.id, fields);
        return row;
      });
      await this.audit('permit_template.updated', id, user, tenantId);
      return this.present(saved);
    } catch (error) {
      this.rethrowUnique(error);
    }
  }

  async publish(id: string, user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    const row = await this.loadRow(id, tenantId);
    const detail = await this.present(row);
    const missing = PUBLISH_GAPS.filter(([, empty]) => empty(detail)).map(([label]) => label);
    if (missing.length) {
      throw new BadRequestException(`Publish needs ${missing.join(', ')}`);
    }
    const [saved] = await this.db
      .update(permitTemplates)
      .set({ status: 'published', updatedBy: user.id, updatedAt: new Date() })
      .where(and(eq(permitTemplates.id, id), eq(permitTemplates.tenantId, tenantId)))
      .returning();
    await this.audit('permit_template.published', id, user, tenantId);
    return this.present(saved);
  }

  async deactivate(id: string, user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    const row = await this.loadRow(id, tenantId);
    if (row.status !== 'published') {
      throw new BadRequestException('Only a published template can be deactivated');
    }
    const [saved] = await this.db
      .update(permitTemplates)
      .set({ status: 'inactive', updatedBy: user.id, updatedAt: new Date() })
      .where(and(eq(permitTemplates.id, id), eq(permitTemplates.tenantId, tenantId)))
      .returning();
    await this.audit('permit_template.deactivated', id, user, tenantId);
    return this.present(saved);
  }

  async remove(id: string, user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    await this.loadRow(id, tenantId);
    const [row] = await this.db
      .delete(permitTemplates)
      .where(and(eq(permitTemplates.id, id), eq(permitTemplates.tenantId, tenantId)))
      .returning({ id: permitTemplates.id });
    if (!row) throw new NotFoundException('Record not found');
    await this.audit('permit_template.deleted', id, user, tenantId);
    return { id, deleted: true };
  }

  private async normalize(input: TemplateFields, tenantId: string) {
    const name = input.name.trim();
    if (!name) throw new BadRequestException('Name is required');
    const permitTypeId = await this.optionalOwned(permitTypes, input.permitTypeId, tenantId, 'Permit type');
    const workLocationId = await this.optionalOwned(workLocations, input.workLocationId, tenantId, 'Work location');
    if (!workLocationId) throw new BadRequestException('Work location is required');
    const assetIds = uniqueIds(input.assetIds);
    if (assetIds.length) {
      const rows = await this.db
        .select({ id: assets.id, workLocationId: assets.workLocationId })
        .from(assets)
        .where(and(eq(assets.tenantId, tenantId), inArray(assets.id, assetIds)));
      if (rows.length !== assetIds.length) throw new BadRequestException('Asset was not found');
      const [location] = await this.db
        .select({ siteId: workLocations.siteId })
        .from(workLocations)
        .where(and(eq(workLocations.id, workLocationId), eq(workLocations.tenantId, tenantId)));
      const siteLocations = location
        ? await this.db
            .select({ id: workLocations.id, parentId: workLocations.parentId })
            .from(workLocations)
            .where(and(eq(workLocations.tenantId, tenantId), eq(workLocations.siteId, location.siteId)))
        : [];
      const allowed = new Set([workLocationId, ...descendantIds(workLocationId, new Map(siteLocations.map((row) => [row.id, row.parentId])))]);
      if (rows.some((row) => !allowed.has(row.workLocationId))) {
        throw new BadRequestException('Those assets are not at the selected work location');
      }
    }
    const operatorUserId = input.operatorUserId?.trim() || null;
    const safetyOfficerIds = uniqueIds(input.safetyOfficerIds);
    const crew = this.normalizeCrew(input.crew);
    const lototo = await this.normalizeLototo(input.lototo, tenantId);
    const people = [
      operatorUserId,
      ...safetyOfficerIds,
      ...crew.map((row) => row.userId),
      ...lototo.flatMap((row) => row.crewUserIds),
    ].filter((id): id is string => Boolean(id));
    const users = await this.usersByKeycloak(tenantId, people);
    if (operatorUserId) {
      const operator = users.get(operatorUserId);
      if (!operator || operator.status !== 'active' || !hasRole(operator, 'permit-operator')) {
        throw new BadRequestException('Choose an active operator');
      }
    }
    for (const officerId of safetyOfficerIds) {
      const officer = users.get(officerId);
      if (!officer || officer.status !== 'active' || !hasRole(officer, 'safety-officer')) {
        throw new BadRequestException('Choose active safety officers');
      }
    }
    for (const member of crew) {
      if (!member.userId) continue;
      if (member.userId === operatorUserId) {
        throw new BadRequestException('The operator is not added to the crew');
      }
      const person = users.get(member.userId);
      if (!person || person.status !== 'active' || !hasRole(person, 'permit-operator')) {
        throw new BadRequestException('Crew must be active operators, or a name and phone');
      }
    }
    for (const row of lototo) {
      for (const userId of row.crewUserIds) {
        const person = users.get(userId);
        if (!person || person.status !== 'active' || !hasRole(person, 'permit-operator')) {
          throw new BadRequestException('Isolation crew must be active operators');
        }
      }
    }
    return {
      name,
      code: input.code,
      description: input.description?.trim() || null,
      permitTypeId,
      workLocationId,
      assetIds,
      allowReceiverAsOperator: input.allowReceiverAsOperator === true,
      operatorUserId,
      hazards: await this.normalizeHazards(input.hazards, tenantId),
      ppe: await this.normalizePpe(input.ppe, tenantId),
      lototo,
      gasTests: await this.normalizeGas(input.gasTests, tenantId),
      safetyOfficerIds,
      crew,
    };
  }

  private async normalizeHazards(rows: TemplateHazardDto[] | undefined, tenantId: string): Promise<HazardInput[]> {
    const hazards: HazardInput[] = [];
    const seen = new Set<string>();
    for (const row of rows ?? []) {
      const hazardId = row.hazardId?.trim() || null;
      const customName = row.customName?.trim() || null;
      if (hazardId && customName) throw new BadRequestException('A hazard is either from the catalogue or written on this template');
      if (!hazardId && !customName) throw new BadRequestException('A hazard needs a name');
      if (!hazardId && (lines(row.extraRisks).length === 0 || lines(row.extraControls).length === 0)) {
        throw new BadRequestException('A hazard written on this template needs a risk and a control');
      }
      if (hazardId) {
        if (seen.has(hazardId)) continue;
        seen.add(hazardId);
      }
      hazards.push({
        hazardId,
        customKey: hazardId ? null : row.customKey?.trim() || randomUUID(),
        customName: hazardId ? null : customName,
        customDescription: hazardId ? null : row.customDescription?.trim() || null,
        extraConsequences: lines(row.extraConsequences),
        extraRisks: lines(row.extraRisks),
        extraControls: lines(row.extraControls),
        omittedConsequences: lines(row.omittedConsequences),
        omittedRisks: lines(row.omittedRisks),
        omittedControls: lines(row.omittedControls),
      });
    }
    await this.ownedIds(hazardCategories, hazards.flatMap((row) => (row.hazardId ? [row.hazardId] : [])), tenantId, 'Hazard');
    return hazards;
  }

  private async normalizePpe(rows: TemplatePpeDto[] | undefined, tenantId: string): Promise<PpeInput[]> {
    const ppe: PpeInput[] = [];
    const seen = new Set<string>();
    for (const row of rows ?? []) {
      const ppeId = row.ppeId.trim();
      if (!ppeId || seen.has(ppeId)) continue;
      seen.add(ppeId);
      ppe.push({ ppeId, quantity: row.quantity && row.quantity > 0 ? Math.floor(row.quantity) : 1 });
    }
    await this.ownedIds(ppeCatalogue, ppe.map((row) => row.ppeId), tenantId, 'PPE');
    return ppe;
  }

  private async normalizeLototo(rows: TemplateLototoDto[] | undefined, tenantId: string): Promise<LototoInput[]> {
    const lototo: LototoInput[] = [];
    const seen = new Set<string>();
    for (const row of rows ?? []) {
      const procedureId = row.procedureId.trim();
      if (!procedureId || seen.has(procedureId)) continue;
      seen.add(procedureId);
      lototo.push({
        procedureId,
        crewUserIds: uniqueIds(row.crewUserIds),
      });
    }
    await this.ownedIds(lototoProcedures, lototo.map((row) => row.procedureId), tenantId, 'LOTOTO procedure');
    return lototo;
  }

  private async normalizeGas(rows: TemplateGasTestDto[] | undefined, tenantId: string): Promise<GasInput[]> {
    const tests: GasInput[] = [];
    const seen = new Set<string>();
    for (const row of rows ?? []) {
      const catalogueId = row.catalogueId?.trim() || null;
      const parameter = row.parameter?.trim() || null;
      const unit = row.unit?.trim() || null;
      if (catalogueId) {
        if (seen.has(catalogueId)) continue;
        seen.add(catalogueId);
      } else if (!parameter || !unit || row.minimum == null || row.maximum == null || !(row.minimum < row.maximum)) {
        throw new BadRequestException('A gas test needs a parameter, a unit, and a maximum above the minimum');
      }
      tests.push({
        catalogueId,
        parameter,
        unit,
        minimum: row.minimum ?? null,
        maximum: row.maximum ?? null,
        removedReason: row.removedReason?.trim() || null,
      });
    }
    await this.ownedIds(gasTestingCatalogue, tests.flatMap((row) => (row.catalogueId ? [row.catalogueId] : [])), tenantId, 'Gas test');
    return tests;
  }

  private normalizeCrew(rows: TemplateCrewDto[] | undefined): CrewInput[] {
    const crew: CrewInput[] = [];
    const seen = new Set<string>();
    for (const row of rows ?? []) {
      const userId = row.userId?.trim() || null;
      const name = row.name?.trim() || null;
      const phone = row.phone?.trim() || null;
      if (userId && (name || phone)) {
        throw new BadRequestException('A crew member is either an existing person or a name and phone');
      }
      if (userId) {
        if (seen.has(userId)) continue;
        seen.add(userId);
        crew.push({ userId, name: null, phone: null });
        continue;
      }
      if (!name || !phone) {
        throw new BadRequestException('A crew member needs a name and phone');
      }
      crew.push({ userId: null, name, phone });
    }
    return crew;
  }

  private async usersByKeycloak(tenantId: string, ids: string[]) {
    const unique = [...new Set(ids)];
    const map = new Map<string, { role: string; roles: string[] | null; status: string }>();
    if (unique.length === 0) return map;
    const rows = await this.db
      .select({
        keycloakUserId: tenantUsers.keycloakUserId,
        role: tenantUsers.role,
        roles: tenantUsers.roles,
        status: tenantUsers.status,
      })
      .from(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, tenantId), inArray(tenantUsers.keycloakUserId, unique)));
    for (const row of rows) map.set(row.keycloakUserId, row);
    return map;
  }

  private async optionalOwned(
    table: typeof permitTypes | typeof workLocations,
    id: string | null | undefined,
    tenantId: string,
    label: string,
  ) {
    const value = id?.trim() || null;
    if (!value) return null;
    const [row] = await this.db
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.id, value), eq(table.tenantId, tenantId)));
    if (!row) throw new BadRequestException(`${label} was not found`);
    return value;
  }

  private async ownedIds(
    table: typeof hazardCategories | typeof ppeCatalogue | typeof lototoProcedures | typeof gasTestingCatalogue,
    ids: string[],
    tenantId: string,
    label: string,
  ) {
    if (ids.length === 0) return [];
    const rows = await this.db
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.tenantId, tenantId), inArray(table.id, ids)));
    if (rows.length !== ids.length) throw new BadRequestException(`${label} was not found`);
    return ids;
  }

  private async codeFor(tenantId: string, name: string, requested: string | undefined, exceptId: string | null) {
    const rows = await this.db
      .select({ id: permitTemplates.id, code: permitTemplates.code })
      .from(permitTemplates)
      .where(eq(permitTemplates.tenantId, tenantId));
    const taken = new Set(rows.filter((row) => row.id !== exceptId).map((row) => row.code));
    const result = codeForName(name, requested, taken);
    if ('clash' in result) throw new ConflictException(`Code ${result.clash} is already used`);
    return result.code;
  }

  private async replaceChildren(
    tx: Pick<Database, 'delete' | 'insert'>,
    templateId: string,
    userId: string,
    fields: {
      assetIds: string[];
      hazards: HazardInput[];
      ppe: PpeInput[];
      lototo: LototoInput[];
      gasTests: GasInput[];
      safetyOfficerIds: string[];
      crew: CrewInput[];
    },
  ) {
    await tx.delete(permitTemplateAssets).where(eq(permitTemplateAssets.templateId, templateId));
    await tx.delete(permitTemplateHazards).where(eq(permitTemplateHazards.templateId, templateId));
    await tx.delete(permitTemplatePpe).where(eq(permitTemplatePpe.templateId, templateId));
    await tx.delete(permitTemplateLototo).where(eq(permitTemplateLototo.templateId, templateId));
    await tx.delete(permitTemplateGasTests).where(eq(permitTemplateGasTests.templateId, templateId));
    await tx.delete(permitTemplateSafetyOfficers).where(eq(permitTemplateSafetyOfficers.templateId, templateId));
    await tx.delete(permitTemplateCrew).where(eq(permitTemplateCrew.templateId, templateId));
    const stamp = { createdBy: userId, updatedBy: userId };
    if (fields.assetIds.length) {
      await tx.insert(permitTemplateAssets).values(fields.assetIds.map((assetId, sortOrder) => ({ templateId, assetId, sortOrder, ...stamp })));
    }
    if (fields.hazards.length) {
      await tx.insert(permitTemplateHazards).values(fields.hazards.map((row, sortOrder) => ({ templateId, ...row, sortOrder, ...stamp })));
    }
    if (fields.ppe.length) {
      await tx.insert(permitTemplatePpe).values(fields.ppe.map((row, sortOrder) => ({ templateId, ...row, sortOrder, ...stamp })));
    }
    if (fields.lototo.length) {
      await tx.insert(permitTemplateLototo).values(fields.lototo.map((row, sortOrder) => ({ templateId, ...row, sortOrder, ...stamp })));
    }
    if (fields.gasTests.length) {
      await tx.insert(permitTemplateGasTests).values(fields.gasTests.map((row, sortOrder) => ({ templateId, ...row, sortOrder, ...stamp })));
    }
    if (fields.safetyOfficerIds.length) {
      await tx.insert(permitTemplateSafetyOfficers).values(
        fields.safetyOfficerIds.map((userId, sortOrder) => ({ templateId, userId, sortOrder, ...stamp })),
      );
    }
    if (fields.crew.length) {
      await tx.insert(permitTemplateCrew).values(
        fields.crew.map((row, sortOrder) => ({ templateId, ...row, sortOrder, ...stamp })),
      );
    }
  }

  private async present(row: typeof permitTemplates.$inferSelect) {
    const [assetIds, hazards, ppe, lototo, gasTests, safetyOfficerIds, crew] = await Promise.all([
      this.assetIdsOf(row.id),
      this.hazardsOf(row.id),
      this.ppeOf(row.id),
      this.lototoOf(row.id),
      this.gasOf(row.id),
      this.officerIds(row.id),
      this.crewOf(row.id),
    ]);
    return { ...row, assetIds, hazards, ppe, lototo, gasTests, safetyOfficerIds, crew };
  }

  private async assetIdsOf(templateId: string) {
    const rows = await this.db
      .select({ id: permitTemplateAssets.assetId })
      .from(permitTemplateAssets)
      .where(eq(permitTemplateAssets.templateId, templateId))
      .orderBy(asc(permitTemplateAssets.sortOrder));
    return rows.map((row) => row.id);
  }

  private async hazardsOf(templateId: string): Promise<HazardInput[]> {
    return this.db
      .select({
        hazardId: permitTemplateHazards.hazardId,
        customKey: permitTemplateHazards.customKey,
        customName: permitTemplateHazards.customName,
        customDescription: permitTemplateHazards.customDescription,
        extraConsequences: permitTemplateHazards.extraConsequences,
        extraRisks: permitTemplateHazards.extraRisks,
        extraControls: permitTemplateHazards.extraControls,
        omittedConsequences: permitTemplateHazards.omittedConsequences,
        omittedRisks: permitTemplateHazards.omittedRisks,
        omittedControls: permitTemplateHazards.omittedControls,
      })
      .from(permitTemplateHazards)
      .where(eq(permitTemplateHazards.templateId, templateId))
      .orderBy(asc(permitTemplateHazards.sortOrder));
  }

  private async ppeOf(templateId: string): Promise<PpeInput[]> {
    return this.db
      .select({ ppeId: permitTemplatePpe.ppeId, quantity: permitTemplatePpe.quantity })
      .from(permitTemplatePpe)
      .where(eq(permitTemplatePpe.templateId, templateId))
      .orderBy(asc(permitTemplatePpe.sortOrder));
  }

  private async lototoOf(templateId: string): Promise<LototoInput[]> {
    return this.db
      .select({
        procedureId: permitTemplateLototo.procedureId,
        crewUserIds: permitTemplateLototo.crewUserIds,
      })
      .from(permitTemplateLototo)
      .where(eq(permitTemplateLototo.templateId, templateId))
      .orderBy(asc(permitTemplateLototo.sortOrder));
  }

  private async gasOf(templateId: string): Promise<GasInput[]> {
    return this.db
      .select({
        catalogueId: permitTemplateGasTests.catalogueId,
        parameter: permitTemplateGasTests.parameter,
        unit: permitTemplateGasTests.unit,
        minimum: permitTemplateGasTests.minimum,
        maximum: permitTemplateGasTests.maximum,
        removedReason: permitTemplateGasTests.removedReason,
      })
      .from(permitTemplateGasTests)
      .where(eq(permitTemplateGasTests.templateId, templateId))
      .orderBy(asc(permitTemplateGasTests.sortOrder));
  }

  private async officerIds(templateId: string) {
    const rows = await this.db
      .select({ id: permitTemplateSafetyOfficers.userId })
      .from(permitTemplateSafetyOfficers)
      .where(eq(permitTemplateSafetyOfficers.templateId, templateId))
      .orderBy(asc(permitTemplateSafetyOfficers.sortOrder));
    return rows.map((row) => row.id);
  }

  private async crewOf(templateId: string): Promise<CrewInput[]> {
    const rows = await this.db
      .select({
        userId: permitTemplateCrew.userId,
        name: permitTemplateCrew.name,
        phone: permitTemplateCrew.phone,
      })
      .from(permitTemplateCrew)
      .where(eq(permitTemplateCrew.templateId, templateId))
      .orderBy(asc(permitTemplateCrew.sortOrder));
    return rows;
  }

  private async loadRow(id: string, tenantId: string) {
    const [row] = await this.db
      .select()
      .from(permitTemplates)
      .where(and(eq(permitTemplates.id, id), eq(permitTemplates.tenantId, tenantId), ne(permitTemplates.status, 'archived')));
    if (!row) throw new NotFoundException('Record not found');
    return row;
  }

  private rethrowUnique(error: unknown): never {
    if (error instanceof Error && error.message.includes('unique')) {
      throw new ConflictException('Duplicate code within tenant');
    }
    throw error;
  }

  private async audit(action: string, entityId: string, user: AuthenticatedUser, tenantId: string) {
    await this.auditService.log({ action, entityType: 'permit_template', entityId, userId: user.id, tenantId });
  }
}
