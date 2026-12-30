import { BadRequestException } from '@nestjs/common';
import {
  assertDraftUpdateAllowed,
  assertPeopleReassignAllowed,
  assertPermitSegregationOfDuties,
  sanitizeDraftUpdateDto,
} from '../app/src/modules/permit/permit-collaboration';
import type { PermitDetail } from '../app/src/modules/permit/permit.service';
import { EMPTY_MULTI_DAY_SUMMARY } from '../app/src/modules/revalidation/multi-day-summary';
import type { AuthenticatedUser } from '../app/src/common/interfaces/authenticated-user.interface';

function operator(id = 'executor-user'): AuthenticatedUser {
  return {
    id,
    username: 'executor',
    roles: ['permit-operator'],
    tenantId: 'tenant-id',
  };
}

function detail(assignedUserId = 'executor-user', holder = 'operator'): PermitDetail {
  return {
    permit: { id: 'permit-id', tenantId: 'tenant-id', status: 'draft', draftHolder: holder } as PermitDetail['permit'],
    draft: null,
    hazards: [],
    ppe: [],
    lototo: [],
    gasTesting: [],
    assets: [],
    executors: [
      {
        id: 'row-id',
        permitId: 'permit-id',
        workforceUserId: assignedUserId,
        isPrimary: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        createdBy: 'issuer',
        updatedBy: 'issuer',
      },
    ],
    attachments: [],
    viewers: [],
    safetyOfficers: [],
    recordedCrew: [],
    isolationCertificates: [],
    multiDay: EMPTY_MULTI_DAY_SUMMARY,
  };
}

describe('sanitizeDraftUpdateDto', () => {
  it('strips issuer fields from operator patches so assigned executors can save site details', () => {
    const sanitized = sanitizeDraftUpdateDto(operator(), {
      title: 'Hot work',
      permitTypeId: 'type-id',
      emergencyPhone: '123',
      plannedStartAt: new Date('2026-08-01T08:00:00Z'),
      workstationId: 'ws-id',
      hazards: [{ hazardCategoryId: 'h1' }],
    });

    expect(sanitized).toEqual({
      workstationId: 'ws-id',
      hazards: [{ hazardCategoryId: 'h1' }],
    });

    expect(() =>
      assertDraftUpdateAllowed(operator(), detail(), sanitized),
    ).not.toThrow();
  });

  it('leaves issuer patches unchanged', () => {
    const dto = { title: 'Hot work', workstationId: 'ws-id' };
    const issuer: AuthenticatedUser = {
      id: 'issuer',
      username: 'issuer',
      roles: ['permit-receiver'],
      tenantId: 'tenant-id',
    };

    expect(sanitizeDraftUpdateDto(issuer, dto)).toEqual({ title: 'Hot work' });
  });

  it('strips LOTOTO attach fields from permit-receiver patches', () => {
    const issuer: AuthenticatedUser = {
      id: 'issuer',
      username: 'issuer',
      roles: ['permit-receiver'],
      tenantId: 'tenant-id',
    };

    expect(
      sanitizeDraftUpdateDto(issuer, {
        title: 'Hot work',
        lototoRequired: true,
        lototo: [{ procedureId: 'proc-id' }],
      }),
    ).toEqual({ title: 'Hot work' });
  });
});

describe('permit segregation of duties', () => {
  it('allows the receiver to also be an executor', () => {
    expect(() =>
      assertPermitSegregationOfDuties({
        receiverIds: ['issuer-1'],
        executorIds: ['issuer-1'],
        approverIds: ['hod-1'],
      }),
    ).not.toThrow();
  });

  it('blocks an operator from also being the approver', () => {
    expect(() =>
      assertPermitSegregationOfDuties({
        receiverIds: ['issuer-1'],
        executorIds: ['op-1'],
        approverIds: ['op-1'],
      }),
    ).toThrow(BadRequestException);
  });

  it('allows a receiver who is not an operator, and an operator who is not the approver', () => {
    expect(() =>
      assertPermitSegregationOfDuties({
        receiverIds: ['issuer-1'],
        executorIds: ['op-1'],
        approverIds: ['hod-1'],
      }),
    ).not.toThrow();
  });
});

describe('Safety Approval collaboration', () => {
  it('lets an assigned safety officer save comments and a typed name', () => {
    const so: AuthenticatedUser = {
      id: 'so-1',
      username: 'safety',
      roles: ['safety-officer'],
      tenantId: 'tenant-id',
    };
    const assigned = detail('executor-user', 'safety_officer');
    assigned.safetyOfficers = [
      {
        id: 'row',
        permitId: 'permit-id',
        workforceUserId: 'so-1',
        createdAt: new Date(),
        updatedAt: new Date(),
        createdBy: 'issuer',
        updatedBy: 'issuer',
      },
    ];
    const dto = { safetyApprovalComment: 'OK to proceed', safetyApprovalSignedName: 'A. Rao' };
    expect(sanitizeDraftUpdateDto(so, { ...dto, title: 'ignored' })).toEqual(dto);
    expect(() => assertDraftUpdateAllowed(so, assigned, dto)).not.toThrow();
    expect(() => assertDraftUpdateAllowed(so, assigned, {})).not.toThrow();
  });

  it('lets a receiver who assigned himself as executor save while he holds the operator draft', () => {
    const receiver: AuthenticatedUser = {
      id: 'executor-user',
      username: 'receiver',
      roles: ['permit-receiver'],
      tenantId: 'tenant-id',
    };
    const sanitized = sanitizeDraftUpdateDto(receiver, { hazards: [{ hazardCategoryId: 'h1' }] }, detail());
    expect(() => assertDraftUpdateAllowed(receiver, detail(), sanitized)).not.toThrow();
  });

  it('lets the same person edit receiver and operator fields without handing the draft to himself', () => {
    const receiver: AuthenticatedUser = {
      id: 'executor-user',
      username: 'receiver',
      roles: ['permit-receiver'],
      tenantId: 'tenant-id',
    };
    const held = detail('executor-user', 'receiver');
    held.permit = { ...held.permit, createdBy: 'executor-user' };
    const dto = { title: 'Hot work', lototoRequired: true, hazards: [{ hazardCategoryId: 'h1' }] };
    expect(sanitizeDraftUpdateDto(receiver, dto, held)).toEqual(dto);
    expect(() => assertDraftUpdateAllowed(receiver, held, dto)).not.toThrow();
  });

  it('keeps Site Safety on the first save that assigns self as operator (no prior executors in DB)', () => {
    const receiver: AuthenticatedUser = {
      id: 'issuer-1',
      username: 'receiver',
      roles: ['permit-receiver'],
      tenantId: 'tenant-id',
    };
    const held = detail('other-op', 'receiver');
    held.permit = { ...held.permit, createdBy: 'issuer-1' };
    held.executors = [];
    const dto = {
      title: 'Hot work',
      executors: [{ workforceUserId: 'issuer-1', isPrimary: true }],
      hazards: [{ hazardCategoryId: 'h1' }],
      ppe: [{ ppeCatalogueId: 'p1' }],
      lototoRequired: true,
      lototo: [{ procedureId: 'proc-1', isolationTitle: 'Isolation A' }],
    };
    const sanitized = sanitizeDraftUpdateDto(receiver, dto, held);
    expect(sanitized.hazards).toEqual(dto.hazards);
    expect(sanitized.ppe).toEqual(dto.ppe);
    expect(sanitized.lototoRequired).toBe(true);
    expect(sanitized.lototo).toEqual(dto.lototo);
    expect(sanitized.executors).toEqual(dto.executors);
    expect(() => assertDraftUpdateAllowed(receiver, held, sanitized)).not.toThrow();
  });

  it('still blocks receiver fields when the operator is a different person', () => {
    const receiver: AuthenticatedUser = {
      id: 'issuer',
      username: 'receiver',
      roles: ['permit-receiver'],
      tenantId: 'tenant-id',
    };
    const held = detail('executor-user', 'receiver');
    held.permit = { ...held.permit, createdBy: 'issuer' };
    expect(sanitizeDraftUpdateDto(receiver, { title: 'Hot work', lototoRequired: true }, held)).toEqual({ title: 'Hot work' });
  });

  it('lets the receiver, not the operator, save the assets', () => {
    const receiver: AuthenticatedUser = {
      id: 'issuer',
      username: 'receiver',
      roles: ['permit-receiver'],
      tenantId: 'tenant-id',
    };
    const held = detail('executor-user', 'receiver');
    held.permit = { ...held.permit, createdBy: 'issuer' };
    expect(sanitizeDraftUpdateDto(receiver, { assetIds: ['asset-1'] }, held)).toEqual({ assetIds: ['asset-1'] });
    expect(() => assertDraftUpdateAllowed(receiver, held, { assetIds: ['asset-1'] })).not.toThrow();

    const operatorHeld = detail('executor-user', 'operator');
    expect(sanitizeDraftUpdateDto(operator(), { assetIds: ['asset-1'], hazards: [] }, operatorHeld)).toEqual({ hazards: [] });
    expect(() => assertDraftUpdateAllowed(operator(), operatorHeld, { assetIds: ['asset-1'] })).toThrow(/receiver details/);
  });

  it('lets a permit approver assign safety officers only', () => {
    const hod: AuthenticatedUser = {
      id: 'hod-1',
      username: 'hod',
      roles: ['permit-approver'],
      tenantId: 'tenant-id',
    };
    const dto = { safetyOfficers: [{ workforceUserId: 'so-1' }], title: 'ignored' };
    expect(sanitizeDraftUpdateDto(hod, dto)).toEqual({ safetyOfficers: [{ workforceUserId: 'so-1' }] });
    expect(() =>
      assertDraftUpdateAllowed(hod, detail('executor-user', 'receiver'), { safetyOfficers: [{ workforceUserId: 'so-1' }] }),
    ).not.toThrow();
  });
});

describe('people reassignment before work starts', () => {
  it('lets an assigned executor change LOTOTO people on an approved permit', () => {
    const approved = detail();
    approved.permit = { ...approved.permit, status: 'approved' };
    expect(() => assertPeopleReassignAllowed(operator(), approved, false)).not.toThrow();
  });

  it('blocks an executor from changing job executors', () => {
    const approved = detail();
    approved.permit = { ...approved.permit, status: 'approved' };
    expect(() => assertPeopleReassignAllowed(operator(), approved, true)).toThrow();
  });

  it('blocks reassignment after work has started', () => {
    const active = detail();
    active.permit = { ...active.permit, status: 'active' };
    expect(() =>
      assertPeopleReassignAllowed({ ...operator(), roles: ['permit-approver'] }, active, true),
    ).toThrow();
  });
});
