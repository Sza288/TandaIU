export type ApiErrorCode =
  | 'unauthenticated'
  | 'invalid-argument'
  | 'permission-denied'
  | 'not-found'
  | 'failed-precondition'
  | 'already-exists'
  | 'deadline-exceeded'
  | 'unavailable'
  | 'internal';

export class ApiError extends Error {
  constructor(
    public readonly code: ApiErrorCode,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function httpStatusForApiError(code: ApiErrorCode): number {
  switch (code) {
    case 'unauthenticated':
      return 401;
    case 'invalid-argument':
      return 400;
    case 'permission-denied':
      return 403;
    case 'not-found':
      return 404;
    case 'already-exists':
      return 409;
    case 'failed-precondition':
      return 412;
    case 'deadline-exceeded':
      return 504;
    case 'unavailable':
      return 503;
    case 'internal':
    default:
      return 500;
  }
}

export function toErrorBody(error: ApiError): {
  ok: false;
  error: {
    code: ApiErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
} {
  return {
    ok: false,
    error: {
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    },
  };
}
