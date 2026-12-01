import { createAttendanceQrLink, parseAttendanceQrLink, parseAttendanceQrPayload } from './attendanceQr';

describe('attendance QR payload parsing', () => {
  it('accepts a versioned random token payload', () => {
    const token = 'A'.repeat(43);
    expect(parseAttendanceQrPayload(`TANDAIU-ATTENDANCE:1:${token}`)).toBe(token);
  });

  it.each([
    '',
    'https://tandaiu.example/session/s1',
    `TANDAIU-ATTENDANCE:1:${'A'.repeat(42)}`,
    `TANDAIU-ATTENDANCE:2:${'A'.repeat(43)}`,
    `TANDAIU-ATTENDANCE:1:${'A'.repeat(44)}`,
  ])('rejects malformed QR payload %s', (payload) => {
    expect(parseAttendanceQrPayload(payload)).toBeNull();
  });

  it('creates and parses a tokenized HTTPS check-in link', () => {
    const token = 'B'.repeat(43);
    const link = createAttendanceQrLink('session 42', `TANDAIU-ATTENDANCE:1:${token}`);
    expect(parseAttendanceQrLink(link)).toEqual({ sessionId: 'session 42', qrPayload: `TANDAIU-ATTENDANCE:1:${token}` });
  });

  it.each([
    'not a URL',
    'https://example.com/praktikan/qr-checkin?sessionId=s1&token=' + 'A'.repeat(43),
    'https://presensi-praktikum-80d68.web.app/praktikan/qr-checkin?sessionId=s1&token=short',
  ])('rejects malformed QR links %s', (link) => expect(parseAttendanceQrLink(link)).toBeNull());
});
