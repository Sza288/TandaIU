import type { PracticumSession } from '../../types';
import type { FineStatus, Payment, PaymentStatus } from '../payment/payment.types';

export type ReportSessionDoc = PracticumSession & {
  classId?: string;
};

export type ReportEnrollmentDoc = {
  id: string;
  classId: string;
  courseId: string;
  praktikanId: string;
  praktikanName: string;
  studentCode: string;
  semester?: number;
  semesterParity?: 'ganjil' | 'genap';
  scheduleIds?: string[];
  active?: boolean;
};

export type ReportPeriodKey = 'hari' | 'minggu' | 'bulan' | 'semua' | 'custom';

export type FineSortKey = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';

export type FineFilterState = {
  searchQuery: string;
  classId: string;
  courseId: string;
  sessionId: string;
  status: 'all' | FineStatus;
  period: ReportPeriodKey;
  dateFrom: string; // YYYY-MM-DD (optional for custom)
  dateTo: string;   // YYYY-MM-DD (optional for custom)
  sortBy: FineSortKey;
};

export const DEFAULT_FINE_FILTER: FineFilterState = {
  searchQuery: '',
  classId: '',
  courseId: '',
  sessionId: '',
  status: 'all',
  period: 'semua',
  dateFrom: '',
  dateTo: '',
  sortBy: 'date_desc',
};

export type StudentDirectoryEntry = {
  uid: string;
  name: string;
  studentCode: string;
  semester?: number;
};

export type EnrichedFineRecord = {
  fineId: string;
  uid: string;
  studentName: string;
  studentCode: string;
  classId: string;
  className: string;
  courseId: string;
  courseName: string;
  sessionId: string;
  sessionLabel: string;
  meetingNumber: number | null;
  laboratoryId: string;
  laboratoryName: string;
  createdAt: string;
  reason: string;
  amount: number;
  currency: 'IDR';
  fineStatus: FineStatus;
  paymentStatus: PaymentStatus | null;
  paymentId: string | null;
  orderId: string | null;
  gatewayTransactionId: string | null;
  paymentType: string | null;
  paidAt: string | null;
  reconciliationRequired: boolean;
};

export type StatusStatBucket = {
  status: FineStatus;
  label: string;
  count: number;
  amount: number;
};

export type PeriodStatPoint = {
  key: string;
  label: string;
  totalFineAmount: number;
  paidAmount: number;
  fineCount: number;
  paidCount: number;
};

export type GroupStatRow = {
  id: string;
  label: string;
  subLabel?: string;
  fineCount: number;
  paidCount: number;
  unpaidCount: number;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
};

export type FinancialStatistics = {
  totalFineCount: number;
  totalFineAmount: number;
  paidCount: number;
  paidAmount: number;
  unpaidCount: number;
  unpaidAmount: number;
  pendingCount: number;
  pendingAmount: number;
  failedCount: number;
  failedAmount: number;
  cancelledCount: number;
  cancelledAmount: number;
  uniqueFinedStudentsCount: number;
  successfulTransactionsCount: number;
  byStatus: StatusStatBucket[];
  byPeriod: PeriodStatPoint[];
  byClass: GroupStatRow[];
  byCourse: GroupStatRow[];
};

export type AttendanceRecapFilterState = {
  searchQuery: string;
  classId: string;
  courseId: string;
  dateFrom: string; // YYYY-MM-DD
  dateTo: string;   // YYYY-MM-DD
};

export const DEFAULT_ATTENDANCE_RECAP_FILTER: AttendanceRecapFilterState = {
  searchQuery: '',
  classId: '',
  courseId: '',
  dateFrom: '',
  dateTo: '',
};

export type AttendanceRecapRow = {
  key: string;
  praktikanId: string;
  studentName: string;
  studentCode: string;
  classId: string;
  className: string;
  courseId: string;
  courseName: string;
  totalSessions: number;
  closedSessions: number;
  hadirCount: number;
  izinCount: number;
  tidakHadirCount: number;
  belumPresensiCount: number;
  attendancePercent: number;
};

export type AuditLogEntry = {
  id: string;
  action: string;
  actorUid: string;
  actorRole: string;
  targetType: string;
  targetId: string;
  fineId: string;
  paymentId: string;
  permitId: string;
  uid: string;
  sessionId: string;
  source: string;
  gatewayOrderId: string;
  gatewayStatus: string;
  paymentStatusBefore: string | null;
  paymentStatusAfter: string | null;
  fineStatusBefore: string | null;
  fineStatusAfter: string | null;
  duplicate: boolean;
  reconciliationRequired: boolean;
  reasonCode: string | null;
  createdAt: string;
};

export type ExportScopeOption = 'filtered' | 'all' | 'by_class' | 'by_period';

export type PaymentReceiptInput = {
  requesterUid: string;
  payment: Payment;
  studentName: string;
  studentCode?: string;
  practicumName: string;
  className?: string;
  sessionLabel: string;
  fineReason: string;
};
