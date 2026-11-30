import { diagnoseFirestoreRead, logFirestoreReadFailure } from '../utils/firestoreDiagnostics';

describe('Firestore read diagnostics', () => {
  afterEach(() => jest.restoreAllMocks());

  it('logs feature, collection, operation, and code without error message or record data', () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(new Error('private student name'), { code: 'permission-denied' });

    logFirestoreReadFailure('aslab-dashboard-stats', 'enrollments', 'getDocs where classId', error);

    expect(log).toHaveBeenCalledWith('[Firestore read diagnostic]', {
      feature: 'aslab-dashboard-stats',
      collection: 'enrollments',
      operation: 'getDocs where classId',
      errorCode: 'permission-denied',
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain('private student name');
  });

  it('rethrows the original Firestore error after logging its query context', async () => {
    const error = Object.assign(new Error('Missing or insufficient permissions.'), {
      code: 'permission-denied',
    });
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(diagnoseFirestoreRead(
      'aslab-course-catalog',
      'courseCatalog',
      'getDocs',
      async () => { throw error; },
    )).rejects.toBe(error);

    expect(log).toHaveBeenCalledWith('[Firestore read diagnostic]', {
      feature: 'aslab-course-catalog',
      collection: 'courseCatalog',
      operation: 'getDocs',
      errorCode: 'permission-denied',
    });
  });
});
