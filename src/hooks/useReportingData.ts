import { useCallback, useEffect, useState } from 'react';
import { useAuthSession } from '../features/auth/AuthSessionContext';
import type { Fine, Payment } from '../features/payment/payment.types';
import type {
  AuditLogEntry,
  ReportEnrollmentDoc,
  StudentDirectoryEntry,
} from '../features/reporting/reporting.types';
import {
  subscribeToAllAttendancesForReport,
  subscribeToAllEnrollmentsForReport,
  subscribeToAllFines,
  subscribeToAllPayments,
  subscribeToPaymentAuditLogs,
  subscribeToStudentDirectory,
} from '../services/reportingService';
import type { Attendance } from '../types';

export type AslabReportingState = {
  fines: Fine[];
  payments: Payment[];
  auditLogs: AuditLogEntry[];
  students: StudentDirectoryEntry[];
  enrollments: ReportEnrollmentDoc[];
  attendances: Attendance[];
  loading: boolean;
  error: string | null;
  retry: () => void;
};

/**
 * Mengambil seluruh data laporan Aslab secara realtime dari Firestore.
 * Hanya aktif untuk role `aslab`; role lain tidak pernah membuka listener lintas kelas.
 */
export function useAslabReportingData(): AslabReportingState {
  const authSession = useAuthSession();
  const profile = authSession?.status === 'authenticated' ? authSession.profile : null;
  const isAslab = profile?.role === 'aslab';

  const [fines, setFines] = useState<Fine[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [students, setStudents] = useState<StudentDirectoryEntry[]>([]);
  const [enrollments, setEnrollments] = useState<ReportEnrollmentDoc[]>([]);
  const [attendances, setAttendances] = useState<Attendance[]>([]);
  const [resolvedFines, setResolvedFines] = useState(false);
  const [resolvedPayments, setResolvedPayments] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!isAslab) return undefined;

    let active = true;
    const unsubs = [
      subscribeToAllFines(
        (items) => {
          if (!active) return;
          setFines(items);
          setResolvedFines(true);
          setError(null);
        },
        (msg) => {
          if (!active) return;
          setError(msg);
          setResolvedFines(true);
        },
      ),
      subscribeToAllPayments(
        (items) => {
          if (!active) return;
          setPayments(items);
          setResolvedPayments(true);
        },
        (msg) => {
          if (!active) return;
          setError((prev) => prev ?? msg);
          setResolvedPayments(true);
        },
      ),
      subscribeToPaymentAuditLogs(
        (items) => {
          if (!active) return;
          setAuditLogs(items);
        },
        () => {
          // Audit log bersifat tambahan; error tidak memutus daftar denda utama.
        },
      ),
      subscribeToStudentDirectory(
        (items) => {
          if (!active) return;
          setStudents(items);
        },
        () => {},
      ),
      subscribeToAllEnrollmentsForReport(
        (items) => {
          if (!active) return;
          setEnrollments(items);
        },
        () => {},
      ),
      subscribeToAllAttendancesForReport(
        (items) => {
          if (!active) return;
          setAttendances(items);
        },
        () => {},
      ),
    ];

    return () => {
      active = false;
      unsubs.forEach((unsub) => unsub());
    };
  }, [isAslab, reloadKey]);

  const retry = useCallback(() => {
    setError(null);
    setResolvedFines(false);
    setResolvedPayments(false);
    setReloadKey((k) => k + 1);
  }, []);

  if (!isAslab) {
    return {
      fines: [],
      payments: [],
      auditLogs: [],
      students: [],
      enrollments: [],
      attendances: [],
      loading: false,
      error: null,
      retry,
    };
  }

  return {
    fines,
    payments,
    auditLogs,
    students,
    enrollments,
    attendances,
    loading: !resolvedFines || !resolvedPayments,
    error,
    retry,
  };
}
