export const USER_ROLES = ['aslab', 'asprak', 'asisten', 'praktikan'] as const;

export type UserRole = (typeof USER_ROLES)[number];
export type RegistrationRole = 'praktikan' | 'asisten';
export type AssistantSemesterParity = 'ganjil' | 'genap';

export type AuthProfile = {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  studentCode?: string;
  assistantSemesterParity?: AssistantSemesterParity;
};

export type AuthSessionState =
  | { status: 'loading' }
  | { status: 'unauthenticated' }
  | { status: 'authenticated'; profile: AuthProfile }
  | {
      status: 'error';
      message: string;
      code?: string;
      googleRegistrationAllowed?: boolean;
    };

export type GuardDecision = 'loading' | 'allow' | 'login' | 'forbidden' | 'error';

export function getDashboardPath(role: UserRole): '/aslab' | '/assistant' | '/praktikan' {
  if (role === 'aslab') return '/aslab';
  return role === 'asisten' || role === 'asprak' ? '/assistant' : '/praktikan';
}

export function getAuthNavigationTarget(
  state: AuthSessionState,
  pathname: string,
  returnTo?: string,
  previousStatus?: AuthSessionState['status'],
): string | null {
  const isPublicPath =
    pathname === '/' || pathname === '/auth/login' || pathname === '/auth/register';
  const continuationPath = normalizeDeepLinkPath(returnTo);

  if (state.status === 'authenticated' && (isPublicPath || pathname === '/home')) {
    if (pathname === '/auth/login' && continuationPath) return continuationPath;
    return getDashboardPath(state.profile.role);
  }
  if (state.status === 'unauthenticated' && previousStatus === 'authenticated') {
    return '/';
  }
  if (state.status === 'unauthenticated' && !isPublicPath) {
    const requestedPath = continuationPath ?? normalizeDeepLinkPath(pathname);
    if (requestedPath) {
      return `/auth/login?returnTo=${encodeURIComponent(requestedPath)}`;
    }
    return '/';
  }
  return null;
}

function normalizeDeepLinkPath(path: string | undefined): string | null {
  return normalizeScheduleDetailPath(path) ?? normalizeAttendancePath(path) ?? normalizeQrCheckinPath(path);
}

function normalizeQrCheckinPath(path: string | undefined): string | null {
  if (!path) return null;
  const match = /^\/praktikan\/qr-checkin\?sessionId=([^&]+)&token=([A-Za-z0-9_-]{43})$/.exec(path);
  if (!match) return null;
  try {
    const sessionId = decodeURIComponent(match[1]);
    if (!sessionId || sessionId.includes('/')) return null;
    return `/praktikan/qr-checkin?sessionId=${encodeURIComponent(sessionId)}&token=${match[2]}`;
  } catch { return null; }
}

function normalizeScheduleDetailPath(path: string | undefined): string | null {
  if (!path || !path.startsWith('/schedule/')) return null;
  const segments = path.split('/');
  if (segments.length !== 3 || !segments[2]) return null;

  try {
    const sessionId = decodeURIComponent(segments[2]);
    if (!sessionId || sessionId.includes('/')) return null;
    return `/schedule/${encodeURIComponent(sessionId)}`;
  } catch {
    return null;
  }
}

function normalizeAttendancePath(path: string | undefined): string | null {
  if (!path) return null;
  const match = /^\/praktikan\/attendance(?:\?sessionId=([^&]+))?$/.exec(path);
  if (!match) return null;
  if (!match[1]) return '/praktikan/attendance';

  try {
    const sessionId = decodeURIComponent(match[1]);
    if (!sessionId || sessionId.includes('/')) return null;
    return `/praktikan/attendance?sessionId=${encodeURIComponent(sessionId)}`;
  } catch {
    return null;
  }
}

// Dokumen lama sempat menyimpan role 'assistant'; nilai itu tetap diterima saat membaca.
export function toUserRole(value: unknown): UserRole | null {
  if (value === 'aslab' || value === 'asprak') return value;
  if (value === 'asisten' || value === 'assistant') return 'asisten';
  if (value === 'praktikan') return 'praktikan';
  return null;
}

export function requiredRoles(pathname: string): readonly UserRole[] | undefined {
  if (pathname === '/aslab' || pathname.startsWith('/aslab/')) {
    return ['aslab'];
  }
  if (pathname === '/assistant/manage' || pathname.startsWith('/assistant/manage/')) {
    return ['aslab'];
  }
  if (
    pathname === '/schedule'
    || pathname.startsWith('/schedule/')
    || pathname === '/maps'
  ) {
    return ['aslab', 'asisten', 'asprak', 'praktikan'];
  }
  if (pathname === '/assistant' || pathname.startsWith('/assistant/')) {
    return ['asisten', 'asprak'];
  }
  if (pathname === '/praktikan' || pathname.startsWith('/praktikan/')) {
    return ['praktikan'];
  }
  return undefined;
}

export function getGuardDecision(
  state: AuthSessionState,
  allowedRoles?: readonly UserRole[],
): GuardDecision {
  if (state.status === 'loading') {
    return 'loading';
  }
  if (state.status === 'unauthenticated') {
    return 'login';
  }
  if (state.status === 'error') {
    return 'error';
  }
  if (allowedRoles && !allowedRoles.includes(state.profile.role)) {
    return 'forbidden';
  }
  return 'allow';
}
