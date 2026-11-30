type FirestoreDiagnosticError = {
  code?: unknown;
};

/** Log only non-sensitive query metadata; never include document data or user identifiers. */
export function logFirestoreReadFailure(
  feature: string,
  collectionName: string,
  operation: string,
  error: unknown,
): void {
  const errorCode = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as FirestoreDiagnosticError).code)
    : 'unknown';

  console.error('[Firestore read diagnostic]', {
    feature,
    collection: collectionName,
    operation,
    errorCode,
  });
}

export async function diagnoseFirestoreRead<T>(
  feature: string,
  collectionName: string,
  operation: string,
  read: () => Promise<T>,
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    logFirestoreReadFailure(feature, collectionName, operation, error);
    throw error;
  }
}
