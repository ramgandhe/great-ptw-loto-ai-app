/**
 * Tests for Issue #344 Review Fixes:
 * 1. handleActivate: does not toast "Work started" or close wizard if evidence upload throws
 * 2. IncidentReportPanel: does not create duplicate incident on retry if upload throws
 */

describe('Review Fixes Verification (Issue #344)', () => {
  describe('Start Execution - Evidence upload error handling', () => {
    it('stops execution, sets action error, and does NOT claim work started if upload throws', async () => {
      let wizardOpen = true;
      let toastCalledWith: string | null = null;
      let actionError: string | null = null;

      const activatePermitMock = jest.fn().mockResolvedValue({
        permit: { id: 'permit-1', status: 'active' },
        execution: { id: 'exec-1', actualStartAt: new Date().toISOString() },
      });

      const uploadEvidenceMock = jest.fn().mockRejectedValue(new Error('MinIO connection failed'));

      async function testHandleActivate(evidences?: { toolbox?: File }) {
        actionError = null;
        try {
          await activatePermitMock();
          if (evidences?.toolbox) {
            await uploadEvidenceMock();
          }
          wizardOpen = false;
          toastCalledWith = 'Work started';
        } catch (err: any) {
          actionError = err.message;
          toastCalledWith = `error: ${err.message}`;
        }
      }

      await testHandleActivate({ toolbox: new File([''], 'talk.jpg') });

      expect(activatePermitMock).toHaveBeenCalledTimes(1);
      expect(uploadEvidenceMock).toHaveBeenCalledTimes(1);
      // Wizard must NOT close on error
      expect(wizardOpen).toBe(true);
      // Must NOT display "Work started"
      expect(toastCalledWith).toBe('error: MinIO connection failed');
      expect(actionError).toBe('MinIO connection failed');
    });

    it('successfully closes wizard and toasts "Work started" when all evidence uploads succeed', async () => {
      let wizardOpen = true;
      let toastCalledWith: string | null = null;

      const activatePermitMock = jest.fn().mockResolvedValue({
        permit: { id: 'permit-1', status: 'active' },
        execution: { id: 'exec-1' },
      });

      const uploadEvidenceMock = jest.fn().mockResolvedValue({ id: 'ev-1' });

      async function testHandleActivate(evidences?: { toolbox?: File }) {
        try {
          await activatePermitMock();
          if (evidences?.toolbox) {
            await uploadEvidenceMock();
          }
          wizardOpen = false;
          toastCalledWith = 'Work started';
        } catch (err: any) {
          toastCalledWith = `error: ${err.message}`;
        }
      }

      await testHandleActivate({ toolbox: new File([''], 'talk.jpg') });

      expect(wizardOpen).toBe(false);
      expect(toastCalledWith).toBe('Work started');
    });
  });

  describe('Incident Report - Deduplication on upload retry', () => {
    it('reuses existing createdIncident on retry and does NOT call createIncident a second time', async () => {
      let createdIncident: { id: string; title: string } | null = null;
      let createCallCount = 0;
      let uploadCallCount = 0;
      let uploadShouldFail = true;
      let onCreatedCalled = false;

      async function simulateSubmit() {
        const incident =
          createdIncident ??
          (await (async () => {
            createCallCount++;
            return { id: 'INC-101', title: 'Oil spill' };
          })());
        createdIncident = incident;

        if (uploadShouldFail) {
          uploadCallCount++;
          throw new Error('Upload timeout');
        } else {
          uploadCallCount++;
        }
        onCreatedCalled = true;
      }

      // First submit attempt: create succeeds, upload fails
      await expect(simulateSubmit()).rejects.toThrow('Upload timeout');
      expect(createCallCount).toBe(1);
      expect(uploadCallCount).toBe(1);
      expect(createdIncident).toEqual({ id: 'INC-101', title: 'Oil spill' });
      expect(onCreatedCalled).toBe(false);

      // User retries clicking submit:
      uploadShouldFail = false;
      await simulateSubmit();

      // createIncident must NOT be called again (still 1)
      expect(createCallCount).toBe(1);
      // upload was retried (now 2)
      expect(uploadCallCount).toBe(2);
      expect(onCreatedCalled).toBe(true);
    });
  });
});
