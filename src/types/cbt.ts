import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'admin' | 'teacher' | 'pending';
export type SemesterValue = '1' | '2';
export type GenderValue = 'L' | 'P';
export type StudentStatus = 'active' | 'inactive' | 'graduated';
export type StudentSyncSource = 'manual' | 'csv' | 'excel' | 'auto_sync';
export type QuestionType =
  | 'multiple_choice'
  | 'complex_multiple_choice'
  | 'matching'
  | 'short_answer'
  | 'essay';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  nip?: string;
  phone?: string;
  schoolName: string;
  photoURL?: string;
  isActive: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ClassRoom {
  id: string;
  name: string;
  gradeLevel: number;
  academicYear: string;
  semester: SemesterValue;
  homeroomTeacherName?: string;
  studentCount: number;
  isActive: boolean;
  ownerId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Student {
  id: string;
  nisn?: string;
  nis?: string;
  fullName: string;
  gender: GenderValue;
  classId: string;
  className: string;
  participantNumber: string;
  pin: string;
  status: StudentStatus;
  syncSource: StudentSyncSource;
  syncKey: string;
  ownerId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  gradeLevel: number;
  kkm: number;
  description?: string;
  isActive: boolean;
  ownerId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

// Structured options & keys for all 5 question types
export interface QuestionOption {
  id: string; // e.g., 'A', 'B', 'C', 'D' or 'L1', 'R1'
  label: string;
  text: string;
}

export interface MatchingPair {
  id: string;
  left: string;
  right: string;
}

export interface AnswerKeyPayload {
  // multiple_choice: single option id e.g. 'A' or 'BELUM TERIDENTIFIKASI'
  correctOptionId?: string;
  // complex_multiple_choice: array of option ids + scoring mode
  correctOptionIds?: string[];
  complexScoringMode?: 'full' | 'partial';
  // matching: map of left pair id -> right pair id (or right text)
  matchingPairs?: MatchingPair[];
  // short_answer: expected answers & matching rules
  acceptedAnswers?: string[];
  caseSensitive?: boolean;
  trimSpaces?: boolean;
  // essay: grading criteria & rubric
  rubricCriteria?: string;
  sampleAnswer?: string;
  // flag when AI couldn't identify key
  unidentified?: boolean;
}

export interface QuestionBankItem {
  id: string;
  subjectId: string;
  classId: string;
  semester: SemesterValue;
  topic?: string;
  learningObjective?: string;
  questionType: QuestionType;
  questionText: string;
  options: QuestionOption[];
  // Matching right-side options stored inside options or matchingPairs
  answerKey: AnswerKeyPayload;
  explanation?: string;
  rubric?: string;
  weight: number;
  imageUrl?: string;
  sourceDocument?: string;
  status: 'draft' | 'approved' | 'archived';
  ownerId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

// Draft item returned by AI Word to CBT Converter before teacher confirmation
export interface AiExtractedQuestion {
  tempId: string;
  questionNumber: string;
  questionType: QuestionType;
  questionText: string;
  options: QuestionOption[];
  answerKey: AnswerKeyPayload;
  explanation: string;
  rubric: string;
  weight: number;
  topic: string;
  imageIndex?: number | null;
  imageUrl?: string;
  warnings: string[];
  selected: boolean;
}

export interface ExamRecord {
  id: string;
  title: string;
  subjectId: string;
  classId: string;
  semester: SemesterValue;
  academicYear: string;
  examCode: string;
  mode: 'scheduled' | 'instant';
  status: 'draft' | 'active' | 'completed' | 'archived';
  examDate?: string;
  startTimeText?: string;
  endTimeText?: string;
  durationMinutes: number;
  questionCount: number;
  maxScore: number;
  kkm: number;
  instructions?: string;
  shuffleQuestions?: boolean;
  shuffleOptions?: boolean;
  requirePin?: boolean;
  singleActiveSession?: boolean;
  maxAttempts?: number;
  maxViolations?: number;
  publishResults?: boolean;
  ownerId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

// Sanitized exam question — NEVER contains answerKey, explanation, or rubric
export interface ExamQuestionItem {
  id: string;
  examId: string;
  questionBankId: string;
  orderIndex: number;
  questionType: QuestionType;
  questionText: string;
  options: QuestionOption[];
  matchingRightOptions?: QuestionOption[];
  weight: number;
  imageUrl?: string;
  ownerId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface PublicExamStudentEntry {
  studentId: string;
  fullName: string;
  participantNumber: string;
  pinHash: string; // SHA-256(examCode:studentId:pin) — raw PIN never exposed publicly
}

export interface PublicExamLookup {
  examCode: string;
  examId: string;
  title: string;
  schoolName: string;
  subjectId: string;
  subjectName: string;
  classId: string;
  className: string;
  semester: SemesterValue;
  academicYear: string;
  durationMinutes: number;
  instructions: string;
  status: 'draft' | 'active' | 'completed' | 'archived';
  requirePin: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  singleActiveSession: boolean;
  maxViolations: number;
  publishResults: boolean;
  students: PublicExamStudentEntry[];
  ownerId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ExamParticipant {
  id: string;
  examId: string;
  studentId: string;
  studentName: string;
  classId: string;
  status: 'registered' | 'in_progress' | 'submitted' | 'graded';
  attemptsUsed: number;
  ownerId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ExamSession {
  id: string;
  examId: string;
  examCode: string;
  studentId: string;
  studentName: string;
  sessionToken: string;
  status: 'active' | 'submitted' | 'expired' | 'terminated';
  startedAtMs: number;
  expiresAtMs: number;
  violationCount: number;
  answeredCount: number;
  deviceInfo?: string;
  ownerId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface StudentAnswerDoc {
  id: string;
  sessionId: string;
  examId: string;
  studentId: string;
  examQuestionId: string;
  questionBankId: string;
  questionType: QuestionType;
  idempotencyKey: string;
  // Serialized safe answer string or JSON for complex/matching
  responseText: string;
  gradingStatus: 'pending' | 'auto_graded' | 'manual_graded';
  scoreAwarded: number;
  ownerId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ExamResultDoc {
  id: string;
  examId: string;
  sessionId: string;
  studentId: string;
  studentName: string;
  classId: string;
  subjectId: string;
  totalScore: number;
  maxScore: number;
  finalGrade: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  essayPendingCount: number;
  passedKkm: boolean;
  gradingStatus: 'BELUM DINILAI' | 'SELESAI';
  teacherComment?: string;
  ownerId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface EssayGradingDoc {
  id: string;
  answerId: string;
  examId: string;
  studentId: string;
  studentName: string;
  examQuestionId: string;
  questionBankId: string;
  questionText: string;
  studentResponse: string;
  rubric?: string;
  maxScore: number;
  awardedScore: number;
  teacherComment?: string;
  status: 'BELUM DINILAI' | 'DINILAI';
  ownerId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ViolationLogDoc {
  id: string;
  examId: string;
  sessionId: string;
  studentId: string;
  studentName: string;
  eventType:
    | 'tab_switch'
    | 'window_blur'
    | 'fullscreen_exit'
    | 'screenshot_attempt'
    | 'duplicate_session';
  severity: 'warning_1' | 'warning_2' | 'flagged_for_review';
  followUpStatus: 'open' | 'reviewed' | 'resolved';
  details?: string;
  ownerId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetCollection: string;
  targetId?: string;
  summary: string;
  createdAt: Timestamp;
}

export interface SchoolSetting {
  id: string;
  schoolName: string;
  nss?: string;
  npsn?: string;
  district?: string;
  motto?: string;
  logoUrl?: string;
  academicYear: string;
  activeSemester: SemesterValue;
  defaultKkm: number;
  autoSyncEnabled: boolean;
  autoSyncIntervalMinutes: number;
  autoSyncStatus?: 'idle' | 'syncing' | 'synced' | 'error';
  lastAutoSyncSummary?: string;
  ownerId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type TeacherNavKey =
  | 'dashboard'
  | 'students'
  | 'classes'
  | 'subjects'
  | 'ai-import'
  | 'question-bank'
  | 'exams'
  | 'monitoring'
  | 'results'
  | 'settings';

export interface ParsedSyncStudentRow {
  rowNumber: number;
  nisn: string;
  nis: string;
  fullName: string;
  gender: GenderValue;
  className: string;
  participantNumber: string;
  pin: string;
  status: StudentStatus;
  syncKey: string;
  action: 'new' | 'update' | 'unchanged' | 'invalid';
  existingStudentId?: string;
  matchedClassId?: string;
  errorMessage?: string;
}

export interface StudentSyncSummary {
  totalProcessed: number;
  created: number;
  updated: number;
  unchanged: number;
  skippedInvalid: number;
  syncedAtIso: string;
}
