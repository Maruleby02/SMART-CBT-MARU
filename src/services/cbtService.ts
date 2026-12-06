import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import { handleFirestoreError, OperationType } from '../firebase/errorHandler';
import type {
  AuditLog,
  ClassRoom,
  GenderValue,
  SchoolSetting,
  SemesterValue,
  Student,
  StudentStatus,
  StudentSyncSource,
  Subject,
  UserProfile,
} from '../types/cbt';

export const SCHOOL_LOGO_URL = '/assets/aistudio/logo_722111a6.png';
export const DEFAULT_SCHOOL_SETTING_ID = 'school_profile';

export function generateSafeId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${randomPart}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

export function generateRandomPin(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function buildStudentSyncKey(nisn: string | undefined, classId: string, fullName: string): string {
  const cleanNisn = (nisn || '').replace(/\D/g, '');
  if (cleanNisn.length >= 6) {
    return `nisn_${cleanNisn}`.slice(0, 120);
  }
  const normalizedName = fullName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `name_${classId}_${normalizedName}`.slice(0, 120);
}

function clampString(value: string | undefined, maxLength: number): string {
  return (value ?? '').trim().slice(0, maxLength);
}

// =========================================================================
// AUDIT LOGGING (Append-only)
// =========================================================================
export async function recordAuditLog(params: {
  actorUid: string;
  actorEmail: string;
  action: string;
  targetCollection: string;
  targetId?: string;
  summary: string;
}): Promise<void> {
  const id = generateSafeId('audit');
  const path = `auditLogs/${id}`;
  try {
    const payload: Record<string, unknown> = {
      id,
      actorUid: params.actorUid,
      actorEmail: clampString(params.actorEmail, 160),
      action: clampString(params.action, 80),
      targetCollection: clampString(params.targetCollection, 60),
      summary: clampString(params.summary, 500),
      createdAt: serverTimestamp(),
    };
    if (params.targetId) {
      payload.targetId = clampString(params.targetId, 128);
    }
    await setDoc(doc(db, 'auditLogs', id), payload);
  } catch (error) {
    // Log audit failures without breaking primary user workflow, while still printing diagnostics
    console.warn('Audit log write skipped:', path, error);
  }
}

export function subscribeAuditLogs(
  ownerUid: string,
  isAdmin: boolean,
  onData: (logs: AuditLog[]) => void
): Unsubscribe {
  const colRef = collection(db, 'auditLogs');
  const q = isAdmin
    ? query(colRef, orderBy('createdAt', 'desc'), limit(20))
    : query(colRef, where('actorUid', '==', ownerUid), limit(20));

  return onSnapshot(
    q,
    (snapshot) => {
      const logs = snapshot.docs
        .map((d) => d.data() as AuditLog)
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      onData(logs);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'auditLogs');
    }
  );
}

// =========================================================================
// SCHOOL SETTINGS
// =========================================================================
export async function ensureSchoolSettings(ownerUid: string): Promise<SchoolSetting> {
  const ref = doc(db, 'settings', DEFAULT_SCHOOL_SETTING_ID);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as SchoolSetting;
    }
    const defaultPayload = {
      id: DEFAULT_SCHOOL_SETTING_ID,
      schoolName: 'SDN 04 POPAYATO BARAT',
      nss: '1013003130003',
      npsn: '40500766',
      district: 'Kabupaten Pohuwato, Gorontalo',
      motto: 'Kreatif Inovatif dan Berakhlak Mulia',
      logoUrl: SCHOOL_LOGO_URL,
      academicYear: '2026/2027',
      activeSemester: '1' as SemesterValue,
      defaultKkm: 75,
      autoSyncEnabled: true,
      autoSyncIntervalMinutes: 15,
      autoSyncStatus: 'synced' as const,
      lastAutoSyncSummary: 'Sinkronisasi real-time Firestore aktif.',
      ownerId: ownerUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, defaultPayload);
    const createdSnap = await getDoc(ref);
    return createdSnap.data() as SchoolSetting;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `settings/${DEFAULT_SCHOOL_SETTING_ID}`);
  }
}

export async function updateSchoolSettings(
  updates: Partial<
    Pick<
      SchoolSetting,
      | 'schoolName'
      | 'nss'
      | 'npsn'
      | 'district'
      | 'motto'
      | 'academicYear'
      | 'activeSemester'
      | 'defaultKkm'
      | 'autoSyncEnabled'
      | 'autoSyncIntervalMinutes'
      | 'autoSyncStatus'
      | 'lastAutoSyncSummary'
    >
  >
): Promise<void> {
  const ref = doc(db, 'settings', DEFAULT_SCHOOL_SETTING_ID);
  try {
    const sanitized: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (updates.schoolName !== undefined) sanitized.schoolName = clampString(updates.schoolName, 160);
    if (updates.nss !== undefined) sanitized.nss = clampString(updates.nss, 40);
    if (updates.npsn !== undefined) sanitized.npsn = clampString(updates.npsn, 40);
    if (updates.district !== undefined) sanitized.district = clampString(updates.district, 120);
    if (updates.motto !== undefined) sanitized.motto = clampString(updates.motto, 200);
    if (updates.academicYear !== undefined) sanitized.academicYear = clampString(updates.academicYear, 20);
    if (updates.activeSemester !== undefined) sanitized.activeSemester = updates.activeSemester;
    if (updates.defaultKkm !== undefined) sanitized.defaultKkm = Math.max(0, Math.min(100, Math.round(updates.defaultKkm)));
    if (updates.autoSyncEnabled !== undefined) sanitized.autoSyncEnabled = Boolean(updates.autoSyncEnabled);
    if (updates.autoSyncIntervalMinutes !== undefined) {
      sanitized.autoSyncIntervalMinutes = Math.max(1, Math.min(1440, Math.round(updates.autoSyncIntervalMinutes)));
    }
    if (updates.autoSyncStatus !== undefined) sanitized.autoSyncStatus = updates.autoSyncStatus;
    if (updates.lastAutoSyncSummary !== undefined) {
      sanitized.lastAutoSyncSummary = clampString(updates.lastAutoSyncSummary, 300);
    }
    await updateDoc(ref, sanitized);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `settings/${DEFAULT_SCHOOL_SETTING_ID}`);
  }
}

export function subscribeSchoolSettings(
  onData: (setting: SchoolSetting | null) => void
): Unsubscribe {
  const ref = doc(db, 'settings', DEFAULT_SCHOOL_SETTING_ID);
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists() ? (snap.data() as SchoolSetting) : null);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, `settings/${DEFAULT_SCHOOL_SETTING_ID}`);
    }
  );
}

// =========================================================================
// USERS / TEACHERS (RBAC)
// =========================================================================
export async function updateOwnTeacherProfile(
  uid: string,
  updates: { displayName: string; nip?: string; phone?: string }
): Promise<void> {
  const ref = doc(db, 'users', uid);
  try {
    await updateDoc(ref, {
      displayName: clampString(updates.displayName, 120),
      nip: clampString(updates.nip, 40),
      phone: clampString(updates.phone, 30),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function listAllUsers(): Promise<UserProfile[]> {
  try {
    const q = query(collection(db, 'users'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function updateTeacherAccess(
  targetUid: string,
  role: 'admin' | 'teacher' | 'pending',
  isActive: boolean
): Promise<void> {
  const ref = doc(db, 'users', targetUid);
  try {
    await updateDoc(ref, {
      role,
      isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

// =========================================================================
// CLASSES (DATA KELAS)
// =========================================================================
export function subscribeClasses(
  ownerUid: string,
  isAdmin: boolean,
  onData: (classes: ClassRoom[]) => void
): Unsubscribe {
  const colRef = collection(db, 'classes');
  const q = isAdmin
    ? query(colRef, limit(100))
    : query(colRef, where('ownerId', '==', ownerUid), limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d) => d.data() as ClassRoom)
        .sort((a, b) => a.gradeLevel - b.gradeLevel || a.name.localeCompare(b.name));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'classes');
    }
  );
}

export async function createClassRoom(params: {
  name: string;
  gradeLevel: number;
  academicYear: string;
  semester: SemesterValue;
  homeroomTeacherName?: string;
  ownerId: string;
  actorEmail: string;
}): Promise<string> {
  const id = generateSafeId('cls');
  try {
    await setDoc(doc(db, 'classes', id), {
      id,
      name: clampString(params.name, 80),
      gradeLevel: Math.max(1, Math.min(12, Math.round(params.gradeLevel))),
      academicYear: clampString(params.academicYear, 20),
      semester: params.semester,
      homeroomTeacherName: clampString(params.homeroomTeacherName, 120),
      studentCount: 0,
      isActive: true,
      ownerId: params.ownerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorUid: params.ownerId,
      actorEmail: params.actorEmail,
      action: 'CREATE_CLASS',
      targetCollection: 'classes',
      targetId: id,
      summary: `Menambahkan rombongan belajar ${params.name} (${params.academicYear}).`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `classes/${id}`);
  }
}

export async function updateClassRoom(
  id: string,
  updates: {
    name: string;
    gradeLevel: number;
    academicYear: string;
    semester: SemesterValue;
    homeroomTeacherName?: string;
    isActive: boolean;
  }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'classes', id), {
      name: clampString(updates.name, 80),
      gradeLevel: Math.max(1, Math.min(12, Math.round(updates.gradeLevel))),
      academicYear: clampString(updates.academicYear, 20),
      semester: updates.semester,
      homeroomTeacherName: clampString(updates.homeroomTeacherName, 120),
      isActive: Boolean(updates.isActive),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `classes/${id}`);
  }
}

export async function deleteClassRoom(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'classes', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `classes/${id}`);
  }
}

export async function reconcileClassStudentCounts(
  classes: ClassRoom[],
  students: Student[]
): Promise<void> {
  const countMap = new Map<string, number>();
  for (const s of students) {
    if (s.status === 'active') {
      countMap.set(s.classId, (countMap.get(s.classId) ?? 0) + 1);
    }
  }
  const batch = writeBatch(db);
  let hasChanges = false;
  for (const cls of classes) {
    const actualCount = countMap.get(cls.id) ?? 0;
    if (cls.studentCount !== actualCount) {
      batch.update(doc(db, 'classes', cls.id), {
        studentCount: actualCount,
        updatedAt: serverTimestamp(),
      });
      hasChanges = true;
    }
  }
  if (hasChanges) {
    try {
      await batch.commit();
    } catch (error) {
      console.warn('Reconcile class student counts skipped:', error);
    }
  }
}

// =========================================================================
// STUDENTS (DATA SISWA — REALTIME SYNC)
// =========================================================================
export function subscribeStudents(
  ownerUid: string,
  isAdmin: boolean,
  onData: (students: Student[]) => void
): Unsubscribe {
  const colRef = collection(db, 'students');
  const q = isAdmin
    ? query(colRef, limit(500))
    : query(colRef, where('ownerId', '==', ownerUid), limit(500));

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d) => d.data() as Student)
        .sort((a, b) => a.participantNumber.localeCompare(b.participantNumber) || a.fullName.localeCompare(b.fullName));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'students');
    }
  );
}

export async function createStudent(params: {
  nisn?: string;
  nis?: string;
  fullName: string;
  gender: GenderValue;
  classId: string;
  className: string;
  participantNumber: string;
  pin?: string;
  status?: StudentStatus;
  syncSource?: StudentSyncSource;
  ownerId: string;
  actorEmail: string;
}): Promise<string> {
  const id = generateSafeId('stu');
  const cleanName = clampString(params.fullName, 120);
  const cleanNisn = clampString(params.nisn, 30);
  const pin = clampString(params.pin || generateRandomPin(), 12);
  const syncKey = buildStudentSyncKey(cleanNisn, params.classId, cleanName);

  try {
    await setDoc(doc(db, 'students', id), {
      id,
      nisn: cleanNisn,
      nis: clampString(params.nis, 30),
      fullName: cleanName,
      gender: params.gender,
      classId: params.classId,
      className: clampString(params.className, 80),
      participantNumber: clampString(params.participantNumber, 40),
      pin,
      status: params.status ?? 'active',
      syncSource: params.syncSource ?? 'manual',
      syncKey,
      ownerId: params.ownerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorUid: params.ownerId,
      actorEmail: params.actorEmail,
      action: 'CREATE_STUDENT',
      targetCollection: 'students',
      targetId: id,
      summary: `Menambahkan peserta didik ${cleanName} (${params.className}).`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `students/${id}`);
  }
}

export async function updateStudent(
  id: string,
  updates: {
    nisn?: string;
    nis?: string;
    fullName: string;
    gender: GenderValue;
    classId: string;
    className: string;
    participantNumber: string;
    pin: string;
    status: StudentStatus;
  }
): Promise<void> {
  const cleanName = clampString(updates.fullName, 120);
  const cleanNisn = clampString(updates.nisn, 30);
  const syncKey = buildStudentSyncKey(cleanNisn, updates.classId, cleanName);

  try {
    await updateDoc(doc(db, 'students', id), {
      nisn: cleanNisn,
      nis: clampString(updates.nis, 30),
      fullName: cleanName,
      gender: updates.gender,
      classId: updates.classId,
      className: clampString(updates.className, 80),
      participantNumber: clampString(updates.participantNumber, 40),
      pin: clampString(updates.pin, 12),
      status: updates.status,
      syncKey,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `students/${id}`);
  }
}

export async function deleteStudent(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'students', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `students/${id}`);
  }
}

// =========================================================================
// SUBJECTS (MATA PELAJARAN)
// =========================================================================
export function subscribeSubjects(
  ownerUid: string,
  isAdmin: boolean,
  onData: (subjects: Subject[]) => void
): Unsubscribe {
  const colRef = collection(db, 'subjects');
  const q = isAdmin
    ? query(colRef, limit(100))
    : query(colRef, where('ownerId', '==', ownerUid), limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d) => d.data() as Subject)
        .sort((a, b) => a.code.localeCompare(b.code));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'subjects');
    }
  );
}

export async function createSubject(params: {
  code: string;
  name: string;
  gradeLevel: number;
  kkm: number;
  description?: string;
  ownerId: string;
  actorEmail: string;
}): Promise<string> {
  const id = generateSafeId('sub');
  try {
    await setDoc(doc(db, 'subjects', id), {
      id,
      code: clampString(params.code.toUpperCase(), 20),
      name: clampString(params.name, 100),
      gradeLevel: Math.max(1, Math.min(12, Math.round(params.gradeLevel))),
      kkm: Math.max(0, Math.min(100, Math.round(params.kkm))),
      description: clampString(params.description, 400),
      isActive: true,
      ownerId: params.ownerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorUid: params.ownerId,
      actorEmail: params.actorEmail,
      action: 'CREATE_SUBJECT',
      targetCollection: 'subjects',
      targetId: id,
      summary: `Menambahkan mata pelajaran ${params.name} (${params.code}, KKM ${params.kkm}).`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `subjects/${id}`);
  }
}

export async function updateSubject(
  id: string,
  updates: {
    code: string;
    name: string;
    gradeLevel: number;
    kkm: number;
    description?: string;
    isActive: boolean;
  }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'subjects', id), {
      code: clampString(updates.code.toUpperCase(), 20),
      name: clampString(updates.name, 100),
      gradeLevel: Math.max(1, Math.min(12, Math.round(updates.gradeLevel))),
      kkm: Math.max(0, Math.min(100, Math.round(updates.kkm))),
      description: clampString(updates.description, 400),
      isActive: Boolean(updates.isActive),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `subjects/${id}`);
  }
}

export async function deleteSubject(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'subjects', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `subjects/${id}`);
  }
}

// =========================================================================
// AGGREGATE COUNTS FOR DASHBOARD KPIs (Quota-efficient)
// =========================================================================
export interface DashboardExtraCounts {
  questionBankCount: number;
  totalExams: number;
  activeExams: number;
  completedExams: number;
  completedParticipants: number;
  pendingParticipants: number;
  lastExamAverage: number | null;
}

export async function fetchDashboardExtraCounts(
  ownerUid: string,
  isAdmin: boolean
): Promise<DashboardExtraCounts> {
  try {
    const scope = (colName: string) =>
      isAdmin ? query(collection(db, colName)) : query(collection(db, colName), where('ownerId', '==', ownerUid));

    const [qbSnap, examsSnap, activeSnap, completedSnap] = await Promise.all([
      getCountFromServer(scope('questionBanks')),
      getCountFromServer(scope('exams')),
      getCountFromServer(
        isAdmin
          ? query(collection(db, 'exams'), where('status', '==', 'active'))
          : query(collection(db, 'exams'), where('ownerId', '==', ownerUid), where('status', '==', 'active'))
      ),
      getCountFromServer(
        isAdmin
          ? query(collection(db, 'exams'), where('status', '==', 'completed'))
          : query(collection(db, 'exams'), where('ownerId', '==', ownerUid), where('status', '==', 'completed'))
      ),
    ]);

    return {
      questionBankCount: qbSnap.data().count,
      totalExams: examsSnap.data().count,
      activeExams: activeSnap.data().count,
      completedExams: completedSnap.data().count,
      completedParticipants: 0,
      pendingParticipants: 0,
      lastExamAverage: null,
    };
  } catch {
    return {
      questionBankCount: 0,
      totalExams: 0,
      activeExams: 0,
      completedExams: 0,
      completedParticipants: 0,
      pendingParticipants: 0,
      lastExamAverage: null,
    };
  }
}
