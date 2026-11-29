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

export type LaboratoryMemberRole = 'praktikan' | 'asprak';

export type LaboratoryMember = {
  id: string; // `${laboratoryId}_${uid}`
  uid: string;
  role: LaboratoryMemberRole;
  laboratoryId: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export type AsprakAssignment = {
  id: string; // `${laboratoryId}_${uid}`
  uid: string;
  laboratoryId: string;
  classIds: string[];
  scheduleIds: string[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ImportRowStatus = 'pending' | 'valid' | 'invalid' | 'accepted' | 'rejected';

export type PraktikanImportRow = {
  studentCode: string;
  name: string;
  email: string;
  semester: number;
  laboratoryId: string;
};

export type AsprakImportRow = {
  email: string;
  name: string;
  semesterParity: 'ganjil' | 'genap';
  laboratoryId: string;
  classId: string;
};

export type FineStatus = 'unpaid' | 'pending' | 'paid' | 'failed' | 'cancelled';
export type PaymentStatus = 'pending' | 'success' | 'failed' | 'expired' | 'cancelled';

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
  laboratoryMembers: "laboratoryMembers",
  asprakAssignments: "asprakAssignments",
  studentDirectory: "studentDirectory",
} as const;
