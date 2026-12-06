import { BadRequestException, ConflictException } from '@nestjs/common';
import { PlatformTenantsService } from '../app/src/modules/platform/platform-tenants.service';

describe('PlatformTenantsService.requestTenantPurge', () => {
  function buildService(org: { id: string; tenantId: string; name: string; status: string }) {
    const updateSet = jest.fn().mockReturnValue({
      where: jest.fn().mockResolvedValue(undefined),
    });
    const db = {
      select: () => ({
        from: () => ({
          where: async () => [org],
        }),
      }),
      update: () => ({
        set: updateSet,
      }),
    };
    const tenantPurgeService = {
      queuedProgress: () => ({
        step: 'queued',
        stepIndex: 0,
        stepCount: 6,
        label: 'Queued',
        updatedAt: new Date().toISOString(),
        startedAt: new Date().toISOString(),
      }),
      enqueue: jest.fn().mockResolvedValue(undefined),
    };
    const service = new PlatformTenantsService(
      db as never,
      {} as never,
      { log: jest.fn() } as never,
      { get: () => 'http://localhost:3000' } as never,
      {} as never,
      {} as never,
      tenantPurgeService as never,
    );
    return { service, tenantPurgeService, updateSet };
  }

  it('rejects when tenant is still active', async () => {
    const { service, tenantPurgeService } = buildService({
      id: 'org-1',
      tenantId: 'tenant-1',
      name: 'Acme Refinery',
      status: 'active',
    });

    await expect(
      service.requestTenantPurge('org-1', 'Acme Refinery', {
        id: 'admin',
        username: 'admin',
        roles: ['platform-admin'],
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tenantPurgeService.enqueue).not.toHaveBeenCalled();
  });

  it('rejects when confirmation name does not match exactly', async () => {
    const { service, tenantPurgeService } = buildService({
      id: 'org-1',
      tenantId: 'tenant-1',
      name: 'Acme Refinery',
      status: 'disabled',
    });

    await expect(
      service.requestTenantPurge('org-1', 'acme refinery', {
        id: 'admin',
        username: 'admin',
        roles: ['platform-admin'],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tenantPurgeService.enqueue).not.toHaveBeenCalled();
  });

  it('rejects when purge is already running', async () => {
    const { service } = buildService({
      id: 'org-1',
      tenantId: 'tenant-1',
      name: 'Acme Refinery',
      status: 'deleting',
    });

    await expect(
      service.requestTenantPurge('org-1', 'Acme Refinery', {
        id: 'admin',
        username: 'admin',
        roles: ['platform-admin'],
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('queues purge when confirmation name matches', async () => {
    const { service, tenantPurgeService } = buildService({
      id: 'org-1',
      tenantId: 'tenant-1',
      name: 'Acme Refinery',
      status: 'disabled',
    });

    const result = await service.requestTenantPurge('org-1', 'Acme Refinery', {
      id: 'admin',
      username: 'admin',
      roles: ['platform-admin'],
    });

    expect(result.status).toBe('deleting');
    expect(tenantPurgeService.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        organisationId: 'org-1',
        tenantId: 'tenant-1',
        organisationName: 'Acme Refinery',
      }),
    );
  });

  it('allows retry purge from delete_failed', async () => {
    const { service, tenantPurgeService } = buildService({
      id: 'org-1',
      tenantId: 'tenant-1',
      name: 'Acme Refinery',
      status: 'delete_failed',
    });

    await service.requestTenantPurge('org-1', 'Acme Refinery', {
      id: 'admin',
      username: 'admin',
      roles: ['platform-admin'],
    });
    expect(tenantPurgeService.enqueue).toHaveBeenCalled();
  });
});

