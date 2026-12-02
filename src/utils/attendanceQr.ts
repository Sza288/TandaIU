const ATTENDANCE_QR_PAYLOAD_PATTERN = /^TANDAIU-ATTENDANCE:1:([A-Za-z0-9_-]{43})$/;
export const ATTENDANCE_QR_WEB_ORIGIN = 'https://presensi-praktikum-80d68.web.app';
export const ATTENDANCE_QR_WEB_PATH = '/praktikan/qr-checkin';

export function createAttendanceQrLink(sessionId: string, qrPayload: string): string {
  const normalizedSessionId = sessionId.trim();
  const token = parseAttendanceQrPayload(qrPayload);
  if (!normalizedSessionId || normalizedSessionId.includes('/') || !token) return '';
  const url = new URL(ATTENDANCE_QR_WEB_PATH, ATTENDANCE_QR_WEB_ORIGIN);
  url.searchParams.set('sessionId', normalizedSessionId);
  url.searchParams.set('token', token);
  return url.toString();
}

export function parseAttendanceQrLink(value: string): { sessionId: string; qrPayload: string } | null {
  try {
    const url = new URL(value);
    const sessionId = url.searchParams.get('sessionId')?.trim() ?? '';
    const token = url.searchParams.get('token') ?? '';
    if (url.origin !== ATTENDANCE_QR_WEB_ORIGIN || url.pathname !== ATTENDANCE_QR_WEB_PATH
      || !sessionId || sessionId.includes('/') || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    return { sessionId, qrPayload: `TANDAIU-ATTENDANCE:1:${token}` };
  } catch { return null; }
}

export function parseAttendanceQrPayload(payload: string): string | null {
  return ATTENDANCE_QR_PAYLOAD_PATTERN.exec(payload.trim())?.[1] ?? null;
}
