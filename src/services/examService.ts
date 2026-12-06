import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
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
  ClassRoom,
  ExamParticipant,
  ExamQuestionItem,
  ExamRecord,
  ExamSession,
  PublicExamLookup,
  PublicExamStudentEntry,
  QuestionBankItem,
  SemesterValue,
  Student,
  StudentAnswerDoc,
  Subject,
  ViolationLogDoc,
} from '../types/cbt';
import { generateSafeId, recordAuditLog } from './cbtService';

export async function hashStudentPin(
  examCode: string,
  studentId: string,
  pin: string
): Promise<string> {
  const input = `${examCode.trim().toUpperCase()}:${studentId.trim()}:${pin.trim()}`;
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateExamCode(subjectCode: string): string {
  const cleanPrefix = subjectCode.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 4) || 'CBT';
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i += 1) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${cleanPrefix}-${suffix}`;
}

export function subscribeExams(
  ownerUid: string,
  isAdmin: boolean,
  onData: (exams: ExamRecord[]) => void
): Unsubscribe {
  const colRef = collection(db, 'exams');
  const q = isAdmin
    ? query(colRef, limit(200))
    : query(colRef, where('ownerId', '==', ownerUid), limit(200));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as ExamRecord)
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'exams');
    }
  );
}

export function subscribeExamSessions(
  ownerUid: string,
  isAdmin: boolean,
  onData: (sessions: ExamSession[]) => void
): Unsubscribe {
  const colRef = collection(db, 'examSessions');
  const q = isAdmin
    ? query(colRef, limit(500))
    : query(colRef, where('ownerId', '==', ownerUid), limit(500));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as ExamSession)
        .sort((a, b) => b.startedAtMs - a.startedAtMs);
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'examSessions');
    }
  );
}

export function subscribeExamParticipants(
  ownerUid: string,
  isAdmin: boolean,
  onData: (items: ExamParticipant[]) => void
): Unsubscribe {
  const colRef = collection(db, 'examParticipants');
  const q = isAdmin
    ? query(colRef, limit(500))
    : query(colRef, where('ownerId', '==', ownerUid), limit(500));

  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as ExamParticipant));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'examParticipants');
    }
  );
}

export function subscribeViolationLogs(
  ownerUid: string,
  isAdmin: boolean,
  onData: (logs: ViolationLogDoc[]) => void
): Unsubscribe {
  const colRef = collection(db, 'violationLogs');
  const q = isAdmin
    ? query(colRef, limit(300))
    : query(colRef, where('ownerId', '==', ownerUid), limit(300));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as ViolationLogDoc)
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'violationLogs');
    }
  );
}

// =========================================================================
// CREATE & PUBLISH EXAM (Sanitized examQuestions + Public Code Lookup)
// =========================================================================
export async function createExamWithQuestions(params: {
  title: string;
  subject: Subject;
  classRoom: ClassRoom;
  semester: SemesterValue;
  academicYear: string;
  examCode: string;
  mode: 'scheduled' | 'instant';
  status: 'draft' | 'active';
  examDate?: string;
  startTimeText?: string;
  endTimeText?: string;
  durationMinutes: number;
  kkm: number;
  instructions: string;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  requirePin: boolean;
  singleActiveSession: boolean;
  maxAttempts: number;
  maxViolations: number;
  publishResults: boolean;
  selectedQuestions: QuestionBankItem[];
  classStudents: Student[];
  schoolName: string;
  ownerId: string;
  actorEmail: string;
}): Promise<string> {
  const examId = generateSafeId('exm');
  const cleanCode = params.examCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20);
  const maxScore = Math.max(
    1,
    params.selectedQuestions.reduce((acc, q) => acc + (Number(q.weight) || 1), 0)
  );

  // Hash student PINs so plaintext PINs are NEVER written to publicExams
  const activeStudents = params.classStudents.filter((s) => s.status === 'active');
  const publicStudentList: PublicExamStudentEntry[] = await Promise.all(
    activeStudents.map(async (stu) => ({
      studentId: stu.id,
      fullName: stu.fullName,
      participantNumber: stu.participantNumber,
      pinHash: await hashStudentPin(cleanCode, stu.id, stu.pin),
    }))
  );

  try {
    const batch = writeBatch(db);

    // 1. Exam document
    batch.set(doc(db, 'exams', examId), {
      id: examId,
      title: params.title.trim().slice(0, 160),
      subjectId: params.subject.id,
      classId: params.classRoom.id,
      semester: params.semester,
      academicYear: params.academicYear.trim().slice(0, 20),
      examCode: cleanCode,
      mode: params.mode,
      status: params.status,
      examDate: (params.examDate || '').slice(0, 20),
      startTimeText: (params.startTimeText || '').slice(0, 20),
      endTimeText: (params.endTimeText || '').slice(0, 20),
      durationMinutes: Math.max(5, Math.min(480, Math.round(params.durationMinutes))),
      questionCount: params.selectedQuestions.length,
      maxScore,
      kkm: Math.max(0, Math.min(100, Number(params.kkm) || 75)),
      instructions: params.instructions.trim().slice(0, 3000),
      shuffleQuestions: Boolean(params.shuffleQuestions),
      shuffleOptions: Boolean(params.shuffleOptions),
      requirePin: Boolean(params.requirePin),
      singleActiveSession: Boolean(params.singleActiveSession),
      maxAttempts: Math.max(1, Math.min(10, Math.round(params.maxAttempts || 1))),
      maxViolations: Math.max(1, Math.min(20, Math.round(params.maxViolations || 3))),
      publishResults: Boolean(params.publishResults),
      ownerId: params.ownerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 2. Public exam code lookup (ZERO answer keys, hashed PINs only)
    batch.set(doc(db, 'publicExams', cleanCode), {
      examCode: cleanCode,
      examId,
      title: params.title.trim().slice(0, 160),
      schoolName: params.schoolName.trim().slice(0, 160),
      subjectId: params.subject.id,
      subjectName: params.subject.name.trim().slice(0, 120),
      classId: params.classRoom.id,
      className: params.classRoom.name.trim().slice(0, 80),
      semester: params.semester,
      academicYear: params.academicYear.trim().slice(0, 20),
      durationMinutes: Math.max(5, Math.min(480, Math.round(params.durationMinutes))),
      instructions: params.instructions.trim().slice(0, 3000),
      status: params.status,
      requirePin: Boolean(params.requirePin),
      shuffleQuestions: Boolean(params.shuffleQuestions),
      shuffleOptions: Boolean(params.shuffleOptions),
      singleActiveSession: Boolean(params.singleActiveSession),
      maxViolations: Math.max(1, Math.min(20, Math.round(params.maxViolations || 3))),
      publishResults: Boolean(params.publishResults),
      students: publicStudentList,
      ownerId: params.ownerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 3. Sanitized Exam Questions (STRIPPED of answerKey, explanation, rubric!)
    params.selectedQuestions.forEach((q, idx) => {
      const eqId = generateSafeId('eq');
      const isMatching = q.questionType === 'matching';
      const pairs = q.answerKey.matchingPairs || [];
      const sanitizedOptions = isMatching
        ? pairs.map((p, pi) => ({ id: p.id || `L${pi + 1}`, label: `${pi + 1}`, text: p.left }))
        : q.options;
      const rightOptions = isMatching
        ? pairs
            .map((p, pi) => ({ id: p.id || `L${pi + 1}`, label: String.fromCharCode(65 + pi), text: p.right }))
            // Shuffle right-hand matching options deterministically so student matches them
            .sort((a, b) => a.text.localeCompare(b.text))
        : [];

      const docPayload: Record<string, unknown> = {
        id: eqId,
        examId,
        questionBankId: q.id,
        orderIndex: idx,
        questionType: q.questionType,
        questionText: q.questionText,
        options: sanitizedOptions,
        weight: Number(q.weight) || 1,
        imageUrl: q.imageUrl || '',
        ownerId: params.ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (isMatching) {
        docPayload.matchingRightOptions = rightOptions;
      }

      batch.set(doc(db, 'examQuestions', eqId), docPayload);
    });

    // 4. Register all active class students as examParticipants
    activeStudents.forEach((stu) => {
      const pId = `part_${examId}_${stu.id}`.slice(0, 128);
      batch.set(doc(db, 'examParticipants', pId), {
        id: pId,
        examId,
        studentId: stu.id,
        studentName: stu.fullName,
        classId: params.classRoom.id,
        status: 'registered',
        attemptsUsed: 0,
        ownerId: params.ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    await batch.commit();

    await recordAuditLog({
      actorUid: params.ownerId,
      actorEmail: params.actorEmail,
      action: 'CREATE_EXAM',
      targetCollection: 'exams',
      targetId: examId,
      summary: `Membuat ujian "${params.title}" (Kode: ${cleanCode}) untuk ${params.classRoom.name} dengan ${params.selectedQuestions.length} soal.`,
    });
    return examId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `exams/${examId}`);
  }
}

export async function updateExamStatus(
  exam: ExamRecord,
  newStatus: 'draft' | 'active' | 'completed' | 'archived'
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'exams', exam.id), {
      status: newStatus,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'publicExams', exam.examCode), {
      status: newStatus,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `exams/${exam.id}`);
  }
}

export async function deleteExam(exam: ExamRecord): Promise<void> {
  try {
    await deleteDoc(doc(db, 'exams', exam.id));
    try {
      await deleteDoc(doc(db, 'publicExams', exam.examCode));
    } catch {
      // Ignore if public lookup already removed
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `exams/${exam.id}`);
  }
}

export async function updateViolationFollowUp(
  logId: string,
  followUpStatus: 'open' | 'reviewed' | 'resolved'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'violationLogs', logId), {
      followUpStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `violationLogs/${logId}`);
  }
}

export async function teacherResetOrTerminateSession(
  session: ExamSession,
  action: 'unlock' | 'terminate'
): Promise<void> {
  try {
    if (action === 'unlock') {
      // Allows student to re-enter on a replacement Chromebook by resetting sessionToken
      await updateDoc(doc(db, 'examSessions', session.id), {
        sessionToken: 'UNLOCKED_BY_TEACHER',
        status: 'active',
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'examSessions', session.id), {
        status: 'terminated',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `examSessions/${session.id}`);
  }
}

// =========================================================================
// STUDENT EXAM FLOW (Zero Answer-Key Access)
// =========================================================================
export async function lookupPublicExamByCode(examCode: string): Promise<PublicExamLookup | null> {
  const cleanCode = examCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (cleanCode.length < 4) return null;
  try {
    const snap = await getDoc(doc(db, 'publicExams', cleanCode));
    return snap.exists() ? (snap.data() as PublicExamLookup) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `publicExams/${cleanCode}`);
  }
}

export async function fetchServerEpochMs(): Promise<number> {
  try {
    const res = await fetch('/api/server-time');
    if (res.ok) {
      const data = (await res.json()) as { epochMs: number };
      return data.epochMs;
    }
  } catch {
    // Fallback to local clock only if server unreachable
  }
  return Date.now();
}

export async function loadSanitizedExamQuestions(examId: string): Promise<ExamQuestionItem[]> {
  try {
    const q = query(collection(db, 'examQuestions'), where('examId', '==', examId), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as ExamQuestionItem)
      .sort((a, b) => a.orderIndex - b.orderIndex);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'examQuestions');
  }
}

export async function startOrResumeStudentSession(params: {
  publicExam: PublicExamLookup;
  student: PublicExamStudentEntry;
  pinInput: string;
  localSessionToken: string;
}): Promise<{
  session: ExamSession;
  restoredAnswers: Record<string, string>;
}> {
  const { publicExam, student, pinInput, localSessionToken } = params;

  if (publicExam.status !== 'active') {
    throw new Error('Ujian ini sedang tidak aktif. Hubungi guru pengawas Anda.');
  }

  if (publicExam.requirePin) {
    const enteredHash = await hashStudentPin(publicExam.examCode, student.studentId, pinInput);
    if (enteredHash !== student.pinHash) {
      throw new Error('PIN peserta tidak sesuai. Periksa kembali PIN dari guru Anda.');
    }
  }

  const sessionId = `sess_${publicExam.examId}_${student.studentId}`.slice(0, 128);
  const sessionRef = doc(db, 'examSessions', sessionId);
  const serverNow = await fetchServerEpochMs();
  const deviceInfo = (navigator.userAgent || 'Browser').slice(0, 180);

  const existingSnap = await getDoc(sessionRef);
  if (existingSnap.exists()) {
    const existing = existingSnap.data() as ExamSession;
    if (existing.status === 'submitted') {
      throw new Error('Anda sudah mengirimkan jawaban untuk ujian ini.');
    }
    if (existing.status === 'expired' || existing.status === 'terminated') {
      throw new Error('Sesi ujian Anda telah berakhir atau dihentikan oleh guru pengawas.');
    }

    // Single active session protection
    if (
      publicExam.singleActiveSession &&
      existing.sessionToken !== localSessionToken &&
      existing.sessionToken !== 'UNLOCKED_BY_TEACHER'
    ) {
      // Log duplicate session attempt
      await recordStudentViolation({
        examId: publicExam.examId,
        sessionId: existing.id,
        studentId: student.studentId,
        studentName: student.fullName,
        ownerId: publicExam.ownerId,
        eventType: 'duplicate_session',
        violationCountAfter: existing.violationCount + 1,
        maxViolations: publicExam.maxViolations,
        details: 'Percobaan masuk pada perangkat/tab lain saat sesi masih aktif.',
      });
      throw new Error(
        'Identitas peserta sedang aktif di perangkat lain. Minta guru membuka kunci sesi pada menu Monitoring Ujian jika Anda berpindah perangkat.'
      );
    }

    // Restore confirmed saved answers for this session
    const questions = await loadSanitizedExamQuestions(publicExam.examId);
    const restoredAnswers: Record<string, string> = {};
    for (const q of questions) {
      const ansId = `ans_${sessionId}_${q.id}`.slice(0, 128);
      try {
        const aSnap = await getDoc(doc(db, 'answers', ansId));
        if (aSnap.exists()) {
          const data = aSnap.data() as StudentAnswerDoc;
          restoredAnswers[q.id] = data.responseText;
        }
      } catch {
        // Ignore single missing answer
      }
    }

    return { session: existing, restoredAnswers };
  }

  // Create fresh active session using server-authoritative start & expiration time
  const expiresAtMs = serverNow + publicExam.durationMinutes * 60_000;
  try {
    await setDoc(sessionRef, {
      id: sessionId,
      examId: publicExam.examId,
      examCode: publicExam.examCode,
      studentId: student.studentId,
      studentName: student.fullName,
      sessionToken: localSessionToken,
      status: 'active',
      startedAtMs: serverNow,
      expiresAtMs,
      violationCount: 0,
      answeredCount: 0,
      deviceInfo,
      ownerId: publicExam.ownerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Update participant status to in_progress
    const partId = `part_${publicExam.examId}_${student.studentId}`.slice(0, 128);
    try {
      await updateDoc(doc(db, 'examParticipants', partId), {
        status: 'in_progress',
        attemptsUsed: 1,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal if participant record was not pre-created
    }

    const createdSnap = await getDoc(sessionRef);
    return {
      session: createdSnap.data() as ExamSession,
      restoredAnswers: {},
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `examSessions/${sessionId}`);
  }
}

export async function saveStudentAnswerIdempotent(params: {
  session: ExamSession;
  question: ExamQuestionItem;
  responseText: string;
  idempotencyKey: string;
  answeredCount: number;
}): Promise<void> {
  const { session, question, responseText, idempotencyKey, answeredCount } = params;
  const answerId = `ans_${session.id}_${question.id}`.slice(0, 128);
  const ref = doc(db, 'answers', answerId);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        responseText: responseText.slice(0, 5000),
        idempotencyKey: idempotencyKey.slice(0, 128),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: answerId,
        sessionId: session.id,
        examId: session.examId,
        studentId: session.studentId,
        examQuestionId: question.id,
        questionBankId: question.questionBankId,
        questionType: question.questionType,
        idempotencyKey: idempotencyKey.slice(0, 128),
        responseText: responseText.slice(0, 5000),
        gradingStatus: 'pending',
        scoreAwarded: 0,
        ownerId: session.ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await updateDoc(doc(db, 'examSessions', session.id), {
      answeredCount,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `answers/${answerId}`);
  }
}

export async function recordStudentViolation(params: {
  examId: string;
  sessionId: string;
  studentId: string;
  studentName: string;
  ownerId: string;
  eventType: ViolationLogDoc['eventType'];
  violationCountAfter: number;
  maxViolations: number;
  details: string;
}): Promise<void> {
  const logId = generateSafeId('vio');
  const severity: ViolationLogDoc['severity'] =
    params.violationCountAfter >= params.maxViolations
      ? 'flagged_for_review'
      : params.violationCountAfter === 2
      ? 'warning_2'
      : 'warning_1';

  try {
    await setDoc(doc(db, 'violationLogs', logId), {
      id: logId,
      examId: params.examId,
      sessionId: params.sessionId,
      studentId: params.studentId,
      studentName: params.studentName.slice(0, 120),
      eventType: params.eventType,
      severity,
      followUpStatus: 'open',
      details: params.details.slice(0, 400),
      ownerId: params.ownerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Violation log error:', error);
  }
}

export async function updateSessionViolationCount(
  sessionId: string,
  newCount: number
): Promise<void> {
  try {
    await updateDoc(doc(db, 'examSessions', sessionId), {
      violationCount: newCount,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Session violation counter update error:', error);
  }
}

export async function submitStudentSession(
  session: ExamSession,
  reason: 'submitted' | 'expired'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'examSessions', session.id), {
      status: reason,
      updatedAt: serverTimestamp(),
    });

    const partId = `part_${session.examId}_${session.studentId}`.slice(0, 128);
    try {
      await updateDoc(doc(db, 'examParticipants', partId), {
        status: 'submitted',
        attemptsUsed: 1,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `examSessions/${session.id}`);
  }
}
