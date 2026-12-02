import {
  filterAttendanceRecords,
  getAttendanceBadgeMeta,
  getLinkedFinesForRecord,
  resolveStoredLateMinutes,
  summarizeAttendanceLateness,
} from '../features/assistant/lateAttendance.utils';
import type { Fine } from '../features/payment/payment.types';
import type { AttendanceRecord } from '../services/attendanceService';

const sampleRecords: AttendanceRecord[] = [
  {
    id: 's1_u1',
    sessionId: 's1',
    praktikanId: 'u1',
    praktikanName: 'Andi Tepat',
    attendedAt: '2026-12-01T08:10:00.000Z',
    status: 'hadir',
    lateStatus: 'tepat_waktu',
    graceDeadlineAt: '2026-12-01T08:15:00.000Z',
    lateMinutes: 0,
  },
  {
    id: 's1_u2',
    sessionId: 's1',
    praktikanId: 'u2',
    praktikanName: 'Fajar Terlambat',
    attendedAt: '2026-12-01T08:23:00.000Z',
    status: 'hadir',
    lateStatus: 'terlambat',
    graceDeadlineAt: '2026-12-01T08:15:00.000Z',
    lateMinutes: 8,
  },
  {
    id: 's1_u3',
    sessionId: 's1',
    praktikanId: 'u3',
    praktikanName: 'Citra Legacy',
    attendedAt: '2026-12-01T08:30:00.000Z',
    status: 'hadir',
    // Tidak memiliki lateStatus dari backend — frontend tidak boleh menebak terlambat
  },
  {
    id: 's1_u4',
    sessionId: 's1',
    praktikanId: 'u4',
    praktikanName: 'Dina Izin',
    attendedAt: '2026-12-01T08:25:00.000Z',
    status: 'izin',
    excuseReason: 'sakit',
    lateStatus: 'terlambat', // Bila pernah ada, status izin tetap excused absence (bukan terlambat)
  },
  {
    id: 's1_u5',
    sessionId: 's1',
    praktikanId: 'u5',
    praktikanName: 'Eko Batal',
    attendedAt: '2026-12-01T08:20:00.000Z',
    status: 'dibatalkan',
    lateStatus: 'terlambat',
  },
];

const sampleFines: Fine[] = [
  {
    id: 'fine-paid',
    uid: 'u2',
    sessionId: 's1',
    attendanceId: 's1_u2',
    amount: 15000,
    currency: 'IDR',
    status: 'paid',
    createdAt: '2026-12-01T08:24:00.000Z',
    lateMinutes: 8,
  },
  {
    id: 'fine-unpaid',
    uid: 'u2',
    sessionId: 's1',
    attendanceId: 's1_u2',
    amount: 5000,
    currency: 'IDR',
    status: 'unpaid',
    createdAt: '2026-12-01T08:25:00.000Z',
    lateMinutes: 8,
  },
  {
    id: 'fine-other-session',
    uid: 'u2',
    sessionId: 's2',
    attendanceId: 's2_u2',
    amount: 10000,
    currency: 'IDR',
    status: 'unpaid',
    createdAt: '2026-12-02T08:25:00.000Z',
  },
];

describe('S4-UI-17 & S4-UI-18: utilitas daftar praktikan terlambat untuk Asprak', () => {
  it('menghitung ringkasan tepat waktu, terlambat, izin, dibatalkan, dan belum dievaluasi tanpa menebak di frontend', () => {
    const summary = summarizeAttendanceLateness(sampleRecords);
    expect(summary).toEqual({
      total: 5,
      hadir: 3,
      tepatWaktu: 1,
      terlambat: 1,
      belumDievaluasi: 1,
      izin: 1,
      dibatalkan: 1,
    });
  });

  it('menyaring daftar praktikan terlambat secara akurat hanya dari data evaluasi backend berstatus hadir', () => {
    const lateOnly = filterAttendanceRecords(sampleRecords, 'terlambat');
    expect(lateOnly.map((r) => r.praktikanId)).toEqual(['u2']);

    const onTimeOnly = filterAttendanceRecords(sampleRecords, 'tepat_waktu');
    expect(onTimeOnly.map((r) => r.praktikanId)).toEqual(['u1']);

    const izinOnly = filterAttendanceRecords(sampleRecords, 'izin');
    expect(izinOnly.map((r) => r.praktikanId)).toEqual(['u4']);

    const cancelledOnly = filterAttendanceRecords(sampleRecords, 'dibatalkan');
    expect(cancelledOnly.map((r) => r.praktikanId)).toEqual(['u5']);
  });

  it('menghasilkan badge status yang tepat untuk Terlambat, Tepat Waktu, Hadir legacy, Sakit/Izin, dan Dibatalkan', () => {
    expect(getAttendanceBadgeMeta(sampleRecords[0])).toEqual({
      key: 'tepat_waktu',
      label: 'Tepat Waktu',
      tone: 'success',
    });
    expect(getAttendanceBadgeMeta(sampleRecords[1])).toEqual({
      key: 'terlambat',
      label: 'Terlambat',
      tone: 'danger',
    });
    expect(getAttendanceBadgeMeta(sampleRecords[2])).toEqual({
      key: 'hadir',
      label: 'Hadir',
      tone: 'success',
    });
    expect(getAttendanceBadgeMeta(sampleRecords[3])).toEqual({
      key: 'sakit',
      label: 'Sakit',
      tone: 'info',
    });
    expect(getAttendanceBadgeMeta(sampleRecords[4])).toEqual({
      key: 'dibatalkan',
      label: 'Dibatalkan',
      tone: 'neutral',
    });
  });

  it('menghubungkan attendance dengan dokumen fines sesi terkait dan memprioritaskan tagihan aktif', () => {
    const linked = getLinkedFinesForRecord(sampleRecords[1], sampleFines);
    expect(linked.map((f) => f.id)).toEqual(['fine-unpaid', 'fine-paid']);

    // Praktikan tepat waktu tidak terhubung dengan fine milik praktikan lain
    expect(getLinkedFinesForRecord(sampleRecords[0], sampleFines)).toEqual([]);
  });

  it('membaca menit keterlambatan dari backend attendance atau fallback fine tanpa kalkulasi frontend', () => {
    expect(resolveStoredLateMinutes(sampleRecords[1], sampleFines[0])).toBe(8);
    expect(resolveStoredLateMinutes(sampleRecords[0], null)).toBe(0);
    expect(resolveStoredLateMinutes(sampleRecords[2], null)).toBeNull();
    expect(resolveStoredLateMinutes(sampleRecords[3], sampleFines[0])).toBeNull();
    // Fallback ke fine.lateMinutes bila attendance belum punya lateMinutes tapi fine punya
    expect(
      resolveStoredLateMinutes(
        { ...sampleRecords[1], lateMinutes: undefined },
        sampleFines[0],
      ),
    ).toBe(8);
  });
});
