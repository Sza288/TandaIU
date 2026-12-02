import {
  collection,
  onSnapshot,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { Attendance } from '../types';
import { firestoreDateToIso } from '../utils/firestoreDate';
import {
  isFineStatus,
  isPaymentStatus,
  type Fine,
  type Payment,
} from '../features/payment/payment.types';
import type {
  AuditLogEntry,
  ReportEnrollmentDoc,
  StudentDirectoryEntry,
} from '../features/reporting/reporting.types';

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function readOptionalString(value: unknown): string | undefined {
  const s = readString(value);
  return s || undefined;
}

function readNullableString(value: unknown): string | null {
  const s = readString(value);
  return s || null;
}

function readAmount(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0;
}

function mapFineDoc(id: string, data: DocumentData): Fine | null {
  const status = data.status;
  if (!isFineStatus(status)) return null;
  return {
    id,
    uid: readString(data.uid),
    sessionId: readString(data.sessionId),
    attendanceId: readString(data.attendanceId) || id,
    amount: readAmount(data.amount),
    currency: 'IDR',
    status,
    createdAt: firestoreDateToIso(data.createdAt),
    updatedAt: data.updatedAt ? firestoreDateToIso(data.updatedAt) : undefined,
    paidAt: data.paidAt ? firestoreDateToIso(data.paidAt) : undefined,
    cancelledAt: data.cancelledAt ? firestoreDateToIso(data.cancelledAt) : undefined,
    reason: readOptionalString(data.reason),
    cancelReason: readOptionalString(data.cancelReason),
    pendingPaymentId: readOptionalString(data.pendingPaymentId),
    paidPaymentId: readOptionalString(data.paidPaymentId),
    reconciliationRequired: data.reconciliationRequired === true,
    reconciliationReason: readOptionalString(data.reconciliationReason),
  };
}

function mapPaymentDoc(id: string, data: DocumentData): Payment | null {
  const status = data.status;
  if (!isPaymentStatus(status)) return null;
  return {
    id,
    fineId: readString(data.fineId),
    uid: readString(data.uid),
    sessionId: readString(data.sessionId),
    gateway: 'midtrans',
    gatewayOrderId: readString(data.gatewayOrderId),
    status,
    amount: readAmount(data.amount),
    currency: 'IDR',
    createdAt: firestoreDateToIso(data.createdAt),
    updatedAt: firestoreDateToIso(data.updatedAt ?? data.createdAt),
    transactionToken: readOptionalString(data.transactionToken),
    redirectUrl: readOptionalString(data.redirectUrl),
    gatewayStatus: readOptionalString(data.gatewayStatus),
    gatewayTransactionId: readOptionalString(data.gatewayTransactionId),
    fraudStatus: readOptionalString(data.fraudStatus),
    paymentType: readOptionalString(data.paymentType),
    paidAt: data.paidAt ? firestoreDateToIso(data.paidAt) : undefined,
    actionRequired: data.actionRequired === true,
    reconciliationRequired: data.reconciliationRequired === true,
    reconciliationReason: readOptionalString(data.reconciliationReason),
  };
}

function mapAuditLogDoc(id: string, data: DocumentData): AuditLogEntry {
  const source = readString(data.source) || 'system';
  const defaultAction = source === 'webhook'
    ? 'webhook_status_update'
    : source === 'verify'
      ? 'verify_payment_status'
      : 'payment_event';

  return {
    id,
    action: readString(data.action) || defaultAction,
    actorUid: readString(data.actorUid) || (source === 'webhook' ? 'midtrans' : readString(data.uid) || 'system'),
    actorRole: readString(data.actorRole) || (source === 'webhook' ? 'gateway' : 'system'),
    targetType: readString(data.targetType) || 'payment',
    targetId: readString(data.targetId) || readString(data.paymentId) || readString(data.fineId) || id,
    fineId: readString(data.fineId),
    paymentId: readString(data.paymentId),
    permitId: readString(data.permitId),
    uid: readString(data.uid),
    sessionId: readString(data.sessionId),
    source,
    gatewayOrderId: readString(data.gatewayOrderId),
    gatewayStatus: readString(data.gatewayStatus),
    paymentStatusBefore: readNullableString(data.paymentStatusBefore),
    paymentStatusAfter: readNullableString(data.paymentStatusAfter),
    fineStatusBefore: readNullableString(data.fineStatusBefore),
    fineStatusAfter: readNullableString(data.fineStatusAfter),
    duplicate: data.duplicate === true,
    reconciliationRequired: data.reconciliationRequired === true,
    reasonCode: readNullableString(data.reasonCode),
    createdAt: firestoreDateToIso(data.createdAt),
  };
}

function mapEnrollmentDoc(id: string, data: DocumentData): ReportEnrollmentDoc {
  const scheduleIds = Array.isArray(data.scheduleIds)
    ? data.scheduleIds.filter((s): s is string => typeof s === 'string')
    : undefined;
  return {
    id,
    classId: readString(data.classId),
    courseId: readString(data.courseId),
    praktikanId: readString(data.praktikanId),
    praktikanName: readString(data.praktikanName),
    studentCode: readString(data.studentCode),
    semester: typeof data.semester === 'number' ? data.semester : 1,
    semesterParity: data.semesterParity === 'genap' ? 'genap' : 'ganjil',
    ...(scheduleIds ? { scheduleIds } : {}),
    active: data.active !== false,
  };
}

function mapAttendanceDoc(data: DocumentData): Attendance {
  const status =
    data.status === 'izin' || data.status === 'dibatalkan' ? data.status : 'hadir';
  return {
    sessionId: readString(data.sessionId),
    praktikanId: readString(data.praktikanId),
    attendedAt: firestoreDateToIso(data.attendedAt),
    status,
    ...(data.excuseReason === 'sakit' || data.excuseReason === 'izin-lainnya'
      ? { excuseReason: data.excuseReason }
      : {}),
  };
}

function toTimestampMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function formatFirestoreError(error: unknown, label: string): string {
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code)
    : '';
  if (code.includes('permission-denied')) {
    return `Akses ditolak saat memuat ${label}. Pastikan akun memiliki kewenangan yang sesuai.`;
  }
  if (code.includes('unavailable')) {
    return `Koneksi terputus saat memuat ${label}. Periksa jaringan lalu coba lagi.`;
  }
  return `Gagal memuat ${label}.`;
}

export function subscribeToAllFines(
  onData: (fines: Fine[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  return onSnapshot(
    collection(db, 'fines'),
    (snapshot) => {
      const fines = snapshot.docs
        .map((doc) => mapFineDoc(doc.id, doc.data()))
        .filter((item): item is Fine => item !== null)
        .sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
      onData(fines);
    },
    (error) => onError?.(formatFirestoreError(error, 'daftar denda')),
  );
}

export function subscribeToAllPayments(
  onData: (payments: Payment[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  return onSnapshot(
    collection(db, 'payments'),
    (snapshot) => {
      const payments = snapshot.docs
        .map((doc) => mapPaymentDoc(doc.id, doc.data()))
        .filter((item): item is Payment => item !== null)
        .sort((a, b) => toTimestampMs(b.updatedAt) - toTimestampMs(a.updatedAt));
      onData(payments);
    },
    (error) => onError?.(formatFirestoreError(error, 'riwayat pembayaran')),
  );
}

export function subscribeToPaymentAuditLogs(
  onData: (logs: AuditLogEntry[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  return onSnapshot(
    collection(db, 'paymentAuditLogs'),
    (snapshot) => {
      const logs = snapshot.docs
        .map((doc) => mapAuditLogDoc(doc.id, doc.data()))
        .sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
      onData(logs);
    },
    (error) => onError?.(formatFirestoreError(error, 'audit log pembayaran')),
  );
}

export function subscribeToStudentDirectory(
  onData: (students: StudentDirectoryEntry[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  return onSnapshot(
    collection(db, 'studentDirectory'),
    (snapshot) => {
      const students: StudentDirectoryEntry[] = snapshot.docs.map((doc) => {
        const data = doc.data();
        return {
          uid: doc.id,
          name: readString(data.name),
          studentCode: readString(data.studentCode),
          ...(typeof data.semester === 'number' ? { semester: data.semester } : {}),
        };
      });
      onData(students);
    },
    (error) => onError?.(formatFirestoreError(error, 'direktori praktikan')),
  );
}

export function subscribeToAllEnrollmentsForReport(
  onData: (enrollments: ReportEnrollmentDoc[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  return onSnapshot(
    collection(db, 'enrollments'),
    (snapshot) => {
      onData(snapshot.docs.map((doc) => mapEnrollmentDoc(doc.id, doc.data())));
    },
    (error) => onError?.(formatFirestoreError(error, 'data enrollment')),
  );
}

export function subscribeToAllAttendancesForReport(
  onData: (attendances: Attendance[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  return onSnapshot(
    collection(db, 'attendances'),
    (snapshot) => {
      onData(snapshot.docs.map((doc) => mapAttendanceDoc(doc.data())));
    },
    (error) => onError?.(formatFirestoreError(error, 'data kehadiran')),
  );
}
