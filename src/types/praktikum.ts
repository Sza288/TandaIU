import { dosen } from "../data/dosen";
import type { PracticumSession, SessionStatus } from "../types";

export type Dosen = (typeof dosen)[number];
export type LecturerId = Dosen["id"];

export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type ClockTime = `${number}${number}:${number}${number}`;

export type ClassDoc = {
  id: string;
  courseId: string;
  className: string;
  createdAt: string;
  semester?: number;
  semesterParity?: "ganjil" | "genap";
  assistantUid?: string;
};

export type ScheduleDoc = {
  id: string;
  classId: string;
  courseId: string;
  dayOfWeek: DayOfWeek;
  startTime: ClockTime;
  endTime: ClockTime;
  laboratoryId?: string;
  room?: string;
  jumlahPertemuan?: number;
  semesterParity?: "ganjil" | "genap";
  assistantUid?: string;
};

export type SessionDoc = PracticumSession & {
  classId: string;
  lecturerId?: LecturerId;
  lecturer?: string;
  semester?: number;
  semesterParity?: "ganjil" | "genap";
  assistantUid?: string;
  laboratoryId?: string;
  scheduleId?: string;
};

export type LaboratoryDoc = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radius: number;
  lantai: number;
  courseIds: string[];
  gracePeriodMinutes: number;
  /** Laboratorium nonaktif tetap tersimpan, tetapi tidak dapat dipilih untuk sesi. */
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ClassInput = Omit<ClassDoc, "id">;

export type ScheduleInput = Omit<ScheduleDoc, "id"> & { laboratoryId: string };

export type LaboratoryInput = Omit<LaboratoryDoc, "id" | "isActive">;

export type SessionInput = {
  classId: string;
  courseId: string;
  practicumName: string;
  className: string;
  startsAt: string;
  endsAt: string;
  status: SessionStatus;
  lecturerId: LecturerId;
  lecturer: string;
  laboratoryId?: string;
  scheduleId?: string;
};

export const MAX_ASPRAK_PER_CLASS = 2;

export type AsprakAssignment = {
  id: string; // `${classId}_${uid}`
  uid: string;
  classId: string;
  classIds: string[];
  scheduleIds: string[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PraktikanEnrollmentStatus = 'pending' | 'accepted' | 'rejected';

export type PraktikanEnrollmentDoc = {
  id: string; // `${uid}`
  uid: string;
  name: string;
  email: string;
  studentCode: string;
  semester: number;
  semesterParity: 'ganjil' | 'genap';
  status: PraktikanEnrollmentStatus;
  createdAt: string;
  updatedAt: string;
  decidedAt?: string | null;
  decidedBy?: string | null;
  rejectionReason?: string | null;
};

export type ImportRowStatus = 'pending' | 'valid' | 'invalid' | 'accepted' | 'rejected';

export type PraktikanImportRow = {
  studentCode: string;
  praktikanName: string;
  praktikanId?: string;
  classId?: string;
  courseId?: string;
  semester?: number;
};

export type AsprakImportRow = {
  email: string;
  name: string;
  classId: string;
  uid?: string;
};

export const LABORATORY_LIMITS = {
  minRadius: 1,
  maxRadius: 500,
  minLantai: 1,
  maxLantai: 6,
  minLatitude: -90,
  maxLatitude: 90,
  minLongitude: -180,
  maxLongitude: 180,
} as const;

export const COLLECTIONS = {
  classes: "classes",
  schedules: "schedules",
  sessions: "sessions",
  laboratories: "laboratories",
  enrollments: "enrollments",
  praktikanEnrollments: "praktikanEnrollments",
  asprakAssignments: "asprakAssignments",
  studentDirectory: "studentDirectory",
  asprakDirectory: "asprakDirectory",
} as const;
