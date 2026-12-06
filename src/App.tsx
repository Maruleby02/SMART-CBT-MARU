import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, LogOut, ShieldAlert } from 'lucide-react';
import { SchoolLogo } from './components/BrandLogo';
import { ErrorBoundary } from './components/ErrorBoundary';
import { DashboardLayout } from './components/layout/DashboardLayout';
import { StudentSyncModal } from './components/students/StudentSyncModal';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { formatUserFriendlyError } from './firebase/errorHandler';
import { AiWordImportPage } from './pages/AiWordImportPage';
import { ClassesPage } from './pages/ClassesPage';
import { DashboardHome } from './pages/DashboardHome';
import { ExamsPage } from './pages/ExamsPage';
import { LandingPortal } from './pages/LandingPortal';
import { MonitoringPage } from './pages/MonitoringPage';
import { QuestionBankPage } from './pages/QuestionBankPage';
import { ResultsPage } from './pages/ResultsPage';
import { SettingsPage } from './pages/SettingsPage';
import { StudentExamEntry } from './pages/StudentExamEntry';
import { StudentsPage } from './pages/StudentsPage';
import { SubjectsPage } from './pages/SubjectsPage';
import {
  ensureSchoolSettings,
  reconcileClassStudentCounts,
  subscribeAuditLogs,
  subscribeClasses,
  subscribeSchoolSettings,
  subscribeStudents,
  subscribeSubjects,
  type DashboardExtraCounts,
} from './services/cbtService';
import {
  subscribeExamParticipants,
  subscribeExams,
  subscribeExamSessions,
  subscribeViolationLogs,
} from './services/examService';
import {
  subscribeEssayGradings,
  subscribeResults,
} from './services/gradingAndReportService';
import { subscribeQuestionBank } from './services/questionBankService';
import { initializePilotKelasV } from './services/studentSyncService';
import type {
  AuditLog,
  ClassRoom,
  EssayGradingDoc,
  ExamParticipant,
  ExamRecord,
  ExamResultDoc,
  ExamSession,
  QuestionBankItem,
  SchoolSetting,
  Student,
  Subject,
  TeacherNavKey,
  ViolationLogDoc,
} from './types/cbt';

function SmartCbtAppShell() {
  const {
    firebaseUser,
    profile,
    authReady,
    authError,
    isAdmin,
    isActiveTeacher,
    signInWithGoogle,
    signOut,
    refreshProfile,
  } = useAuth();

  const [portalMode, setPortalMode] = useState<'portal' | 'student'>('portal');
  const [activeNav, setActiveNav] = useState<TeacherNavKey>('dashboard');

  // Core master data
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [schoolSetting, setSchoolSetting] = useState<SchoolSetting | null>(null);

  // Full CBT operational collections
  const [questionBank, setQuestionBank] = useState<QuestionBankItem[]>([]);
  const [exams, setExams] = useState<ExamRecord[]>([]);
  const [examParticipants, setExamParticipants] = useState<ExamParticipant[]>([]);
  const [examSessions, setExamSessions] = useState<ExamSession[]>([]);
  const [violationLogs, setViolationLogs] = useState<ViolationLogDoc[]>([]);
  const [results, setResults] = useState<ExamResultDoc[]>([]);
  const [essayGradings, setEssayGradings] = useState<EssayGradingDoc[]>([]);

  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [initializingPilot, setInitializingPilot] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const classesRef = useRef<ClassRoom[]>([]);
  const studentsRef = useRef<Student[]>([]);
  classesRef.current = classes;
  studentsRef.current = students;

  const uid = firebaseUser?.uid;

  // Real-time subscriptions once authenticated & active
  useEffect(() => {
    if (!authReady || !uid || !isActiveTeacher) return;

    if (isAdmin) {
      void ensureSchoolSettings(uid);
    }

    const unsubClasses = subscribeClasses(uid, isAdmin, setClasses);
    const unsubStudents = subscribeStudents(uid, isAdmin, setStudents);
    const unsubSubjects = subscribeSubjects(uid, isAdmin, setSubjects);
    const unsubSettings = subscribeSchoolSettings(setSchoolSetting);
    const unsubAudit = subscribeAuditLogs(uid, isAdmin, setAuditLogs);

    const unsubQuestions = subscribeQuestionBank(uid, isAdmin, setQuestionBank);
    const unsubExams = subscribeExams(uid, isAdmin, setExams);
    const unsubParticipants = subscribeExamParticipants(uid, isAdmin, setExamParticipants);
    const unsubSessions = subscribeExamSessions(uid, isAdmin, setExamSessions);
    const unsubViolations = subscribeViolationLogs(uid, isAdmin, setViolationLogs);
    const unsubResults = subscribeResults(uid, isAdmin, setResults);
    const unsubEssays = subscribeEssayGradings(uid, isAdmin, setEssayGradings);

    return () => {
      unsubClasses();
      unsubStudents();
      unsubSubjects();
      unsubSettings();
      unsubAudit();
      unsubQuestions();
      unsubExams();
      unsubParticipants();
      unsubSessions();
      unsubViolations();
      unsubResults();
      unsubEssays();
    };
  }, [authReady, uid, isAdmin, isActiveTeacher]);

  // Live computed KPI counts from real-time subscriptions
  const extraCounts: DashboardExtraCounts = useMemo(() => {
    const activeExams = exams.filter((e) => e.status === 'active').length;
    const completedExams = exams.filter((e) => e.status === 'completed').length;

    const latestExam =
      exams.find((e) => e.status === 'active') ??
      exams.find((e) => e.status === 'completed') ??
      exams[0];

    let completedParticipants = 0;
    let pendingParticipants = 0;
    if (latestExam) {
      const latestParts = examParticipants.filter((p) => p.examId === latestExam.id);
      const submittedSet = new Set(
        examSessions
          .filter(
            (s) =>
              s.examId === latestExam.id &&
              (s.status === 'submitted' || s.status === 'expired')
          )
          .map((s) => s.studentId)
      );
      completedParticipants = latestParts.filter((p) => submittedSet.has(p.studentId)).length;
      pendingParticipants = Math.max(0, latestParts.length - completedParticipants);
    }

    const latestExamResults = latestExam
      ? results.filter((r) => r.examId === latestExam.id)
      : results;
    const lastExamAverage =
      latestExamResults.length > 0
        ? latestExamResults.reduce((sum, r) => sum + r.finalGrade, 0) / latestExamResults.length
        : null;

    return {
      questionBankCount: questionBank.length,
      totalExams: exams.length,
      activeExams,
      completedExams,
      completedParticipants,
      pendingParticipants,
      lastExamAverage,
    };
  }, [questionBank, exams, examParticipants, examSessions, results]);

  // Automatic background reconciliation of class student counts
  const runAutoReconcile = useCallback(async () => {
    if (!isActiveTeacher || classesRef.current.length === 0) return;
    setIsSyncing(true);
    try {
      await reconcileClassStudentCounts(classesRef.current, studentsRef.current);
    } finally {
      setIsSyncing(false);
    }
  }, [isActiveTeacher]);

  // Trigger automatic reconciliation whenever enabled on interval
  useEffect(() => {
    if (!isActiveTeacher || !schoolSetting?.autoSyncEnabled) return;
    const intervalMs = Math.max(1, schoolSetting.autoSyncIntervalMinutes || 15) * 60_000;
    const id = window.setInterval(() => {
      void runAutoReconcile();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [isActiveTeacher, schoolSetting?.autoSyncEnabled, schoolSetting?.autoSyncIntervalMinutes, runAutoReconcile]);

  // Reconcile class counts automatically after student changes (debounced 1.5s)
  useEffect(() => {
    if (!isActiveTeacher || classes.length === 0) return;
    const timeoutId = window.setTimeout(() => {
      void reconcileClassStudentCounts(classes, students);
    }, 1500);
    return () => window.clearTimeout(timeoutId);
  }, [isActiveTeacher, classes, students]);

  const handleInitializePilot = async () => {
    if (!uid || !profile) return;
    setInitializingPilot(true);
    setBannerMessage(null);
    try {
      const res = await initializePilotKelasV({
        existingClasses: classes,
        existingStudents: students,
        existingSubjects: subjects,
        academicYear: schoolSetting?.academicYear || '2026/2027',
        semester: schoolSetting?.activeSemester || '1',
        teacherName: profile.displayName,
        ownerId: uid,
        actorEmail: profile.email,
      });
      setBannerMessage(
        `Inisialisasi Pilot Kelas V selesai: ${res.classesCreated} kelas, ${res.studentsCreated} peserta didik, dan ${res.subjectsCreated} mata pelajaran siap digunakan.`
      );
    } catch (err) {
      setBannerMessage(formatUserFriendlyError(err));
    } finally {
      setInitializingPilot(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center gap-4 p-6">
        <SchoolLogo size={64} />
        <div className="text-sm font-medium text-slate-600">
          Memuat SMART CBT — SDN 04 Popayato Barat...
        </div>
      </div>
    );
  }

  // Student Exam Entry & Room mode (accessible without Google login)
  if (!firebaseUser && portalMode === 'student') {
    return <StudentExamEntry onBackToPortal={() => setPortalMode('portal')} />;
  }

  // Unauthenticated Landing Portal
  if (!firebaseUser || !profile) {
    return (
      <LandingPortal
        onTeacherSignIn={signInWithGoogle}
        onOpenStudentPortal={() => setPortalMode('student')}
        authError={authError}
        loadingAuth={false}
      />
    );
  }

  // Pending / Inactive Teacher Approval Gate
  if (!isActiveTeacher) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-5">
          <div className="flex justify-center">
            <SchoolLogo size={60} />
          </div>
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-amber-700 text-xs font-semibold">
              <Clock className="w-4 h-4" />
              <span>Menunggu Persetujuan Administrator</span>
            </div>
            <h1 className="font-display font-bold text-xl text-[#0F2547]">
              Akun Guru Belum Diaktifkan
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Akun <strong>{profile.email}</strong> telah tercatat pada sistem SMART CBT SDN 04 Popayato Barat. Hubungi administrator sekolah untuk mengaktifkan hak akses guru Anda.
            </p>
          </div>
          <div className="pt-2 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => void refreshProfile()}
              className="w-full py-2.5 text-sm font-semibold text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg"
            >
              Periksa Status Aktivasi
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
            >
              <LogOut className="w-4 h-4" />
              Keluar
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <DashboardLayout
      activeNav={activeNav}
      onSelectNav={setActiveNav}
      profile={profile}
      schoolSetting={schoolSetting}
      isSyncing={isSyncing}
      onManualSync={() => void runAutoReconcile()}
      onSignOut={() => void signOut()}
    >
      {bannerMessage && (
        <div className="mb-6 flex items-center justify-between gap-4 p-4 rounded-xl bg-blue-50 border border-blue-200 text-sm text-[#0F2547]">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 text-[#2563EB] shrink-0" />
            <span>{bannerMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="text-xs font-semibold text-[#2563EB] hover:underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {activeNav === 'dashboard' && (
        <DashboardHome
          classes={classes}
          students={students}
          subjects={subjects}
          auditLogs={auditLogs}
          schoolSetting={schoolSetting}
          extraCounts={extraCounts}
          initializingPilot={initializingPilot}
          onInitializePilot={() => void handleInitializePilot()}
          onNavigate={setActiveNav}
          onOpenSyncModal={() => setSyncModalOpen(true)}
        />
      )}

      {activeNav === 'classes' && (
        <ClassesPage
          classes={classes}
          students={students}
          ownerId={profile.uid}
          actorEmail={profile.email}
          defaultAcademicYear={schoolSetting?.academicYear || '2026/2027'}
          defaultSemester={schoolSetting?.activeSemester || '1'}
          defaultTeacherName={profile.displayName}
        />
      )}

      {activeNav === 'students' && (
        <StudentsPage
          students={students}
          classes={classes}
          schoolSetting={schoolSetting}
          ownerId={profile.uid}
          actorEmail={profile.email}
          initializingPilot={initializingPilot}
          onOpenSyncModal={() => setSyncModalOpen(true)}
          onInitializePilot={() => void handleInitializePilot()}
        />
      )}

      {activeNav === 'subjects' && (
        <SubjectsPage
          subjects={subjects}
          defaultKkm={schoolSetting?.defaultKkm ?? 75}
          ownerId={profile.uid}
          actorEmail={profile.email}
        />
      )}

      {activeNav === 'ai-import' && (
        <AiWordImportPage
          classes={classes}
          subjects={subjects}
          defaultSemester={schoolSetting?.activeSemester || '1'}
          ownerId={profile.uid}
          actorEmail={profile.email}
          onSavedToBank={(count) => {
            setBannerMessage(
              `${count} butir soal hasil konversi Word AI berhasil disimpan ke Bank Soal.`
            );
            setActiveNav('question-bank');
          }}
        />
      )}

      {activeNav === 'question-bank' && (
        <QuestionBankPage
          questions={questionBank}
          classes={classes}
          subjects={subjects}
          defaultSemester={schoolSetting?.activeSemester || '1'}
          ownerId={profile.uid}
          actorEmail={profile.email}
          onGoToAiImport={() => setActiveNav('ai-import')}
        />
      )}

      {activeNav === 'exams' && (
        <ExamsPage
          exams={exams}
          classes={classes}
          subjects={subjects}
          students={students}
          questionBank={questionBank}
          schoolSetting={schoolSetting}
          ownerId={profile.uid}
          actorEmail={profile.email}
          onOpenMonitoring={() => setActiveNav('monitoring')}
        />
      )}

      {activeNav === 'monitoring' && (
        <MonitoringPage
          exams={exams}
          classes={classes}
          subjects={subjects}
          participants={examParticipants}
          sessions={examSessions}
          violationLogs={violationLogs}
          onGoToExams={() => setActiveNav('exams')}
        />
      )}

      {activeNav === 'results' && (
        <ResultsPage
          exams={exams}
          classes={classes}
          subjects={subjects}
          sessions={examSessions}
          questionBank={questionBank}
          results={results}
          essayGradings={essayGradings}
          schoolSetting={schoolSetting}
          ownerId={profile.uid}
          actorEmail={profile.email}
          onGoToExams={() => setActiveNav('exams')}
        />
      )}

      {activeNav === 'settings' && (
        <SettingsPage
          profile={profile}
          isAdmin={isAdmin}
          schoolSetting={schoolSetting}
          onProfileUpdated={refreshProfile}
        />
      )}

      <StudentSyncModal
        open={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        classes={classes}
        students={students}
        schoolSetting={schoolSetting}
        ownerId={profile.uid}
        actorEmail={profile.email}
        onSyncCompleted={(summary) => {
          setBannerMessage(
            `Sinkronisasi otomatis selesai: ${summary.created} siswa baru, ${summary.updated} diperbarui, ${summary.unchanged} sudah sinkron.`
          );
        }}
      />
    </DashboardLayout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <SmartCbtAppShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
