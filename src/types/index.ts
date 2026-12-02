export type SessionStatus = 'terjadwal' | 'dibuka' | 'ditutup';

// Semester parity is used for term ownership; allow future curriculum terms.
export type Semester = number;

export type AcademicTerm = 'ganjil' | 'genap';

export type PracticumCourse = {
  id: string;
  name: string;
  semester: Semester;
};

export type PracticumSession = {
  id: string;
  courseId: string;
  practicumName: string;
  className: string;
  startsAt: string; // ISO 8601 in app models; Firestore stores Timestamp.
  endsAt: string;   // ISO 8601 in app models; Firestore stores Timestamp.
  status: SessionStatus;
  laboratoryId?: string;
  assistantUid?: string;
  classId?: string;
  scheduleId?: string;
};

export type Praktikan = {
  id: string;
  name: string;
  studentCode?: string;
  semester: Semester;
};

export type ExcuseReason = 'sakit' | 'izin-lainnya';

export type LateStatus = 'tepat_waktu' | 'terlambat';

export type Attendance = {
  sessionId: string;
  praktikanId: string;
  attendedAt: string; // ISO 8601 in app models; new Firestore writes use serverTimestamp.
  status?: 'hadir' | 'izin' | 'dibatalkan';
  attendanceMethod?: 'location' | 'qr';
  lateStatus?: LateStatus;
  graceDeadlineAt?: string;
  lateMinutes?: number;
  excuseReason?: ExcuseReason;
  latitude?: number;
  longitude?: number;
  distanceMeters?: number;
  accuracyMeters?: number;
  radiusMeters?: number;
  laboratoryId?: string;
  laboratoryName?: string;
  cancelledAt?: string;
  cancelledBy?: string;
  cancelReason?: string;
};

export type Role = 'aslab' | 'asprak' | 'asisten' | 'praktikan';

export type FineStatus = 'unpaid' | 'pending' | 'paid' | 'failed' | 'cancelled';
export type PaymentStatus = 'pending' | 'success' | 'failed' | 'expired' | 'cancelled';

export type FineSummary = {
  fineId: string;
  uid: string;
  sessionId: string;
  attendanceId: string;
  amount: number; // integer Rupiah
  currency: 'IDR';
  status: FineStatus;
  createdAt: string;
  reason: string;
};

export type PaymentResult = {
  paymentId: string;
  fineId: string;
  uid: string;
  sessionId: string;
  status: PaymentStatus;
  amount: number; // integer Rupiah
  currency: 'IDR';
  updatedAt: string;
};

export type MutationResult = {
  ok: boolean;
  reason?: string;
  distanceMeters?: number;
  radiusMeters?: number;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  lateStatus?: LateStatus;
  graceDeadlineAt?: string;
  lateMinutes?: number;
  fineCreated?: boolean;
  fineId?: string | null;
  lateEvaluationPending?: boolean;
};
