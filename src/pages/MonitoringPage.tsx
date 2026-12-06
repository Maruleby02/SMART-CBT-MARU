import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  Info,
  KeyRound,
  LockOpen,
  ShieldAlert,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { formatUserFriendlyError } from '../firebase/errorHandler';
import {
  teacherResetOrTerminateSession,
  updateViolationFollowUp,
} from '../services/examService';
import type {
  ClassRoom,
  ExamParticipant,
  ExamRecord,
  ExamSession,
  Subject,
  ViolationLogDoc,
} from '../types/cbt';

interface MonitoringPageProps {
  exams: ExamRecord[];
  classes: ClassRoom[];
  subjects: Subject[];
  participants: ExamParticipant[];
  sessions: ExamSession[];
  violationLogs: ViolationLogDoc[];
  onGoToExams: () => void;
}

const EVENT_TYPE_LABELS: Record<ViolationLogDoc['eventType'], string> = {
  tab_switch: 'Berpindah Tab Browser',
  window_blur: 'Keluar Fokus Jendela',
  fullscreen_exit: 'Keluar Layar Penuh',
  screenshot_attempt: 'Indikasi Tangkapan Layar',
  duplicate_session: 'Percobaan Sesi Ganda',
};

const SEVERITY_LABELS: Record<ViolationLogDoc['severity'], { label: string; style: string }> = {
  warning_1: { label: 'Peringatan 1', style: 'text-amber-700 bg-amber-50 border-amber-200' },
  warning_2: { label: 'Peringatan 2', style: 'text-orange-700 bg-orange-50 border-orange-200' },
  flagged_for_review: { label: 'Perlu Pemeriksaan Guru', style: 'text-red-700 bg-red-50 border-red-200' },
};

const FOLLOWUP_LABELS: Record<ViolationLogDoc['followUpStatus'], { label: string; style: string }> = {
  open: { label: 'Belum Ditinjau', style: 'text-red-700 bg-red-50 border-red-200' },
  reviewed: { label: 'Sedang Ditinjau', style: 'text-amber-700 bg-amber-50 border-amber-200' },
  resolved: { label: 'Selesai Ditindaklanjuti', style: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
};

export function MonitoringPage({
  exams,
  classes,
  subjects,
  participants,
  sessions,
  violationLogs,
  onGoToExams,
}: MonitoringPageProps) {
  const defaultExam = useMemo(
    () => exams.find((e) => e.status === 'active') ?? exams[0] ?? null,
    [exams]
  );

  const [selectedExamId, setSelectedExamId] = useState<string>(defaultExam?.id ?? '');
  const [activeTab, setActiveTab] = useState<'participants' | 'violations'>('participants');
  const [confirmTerminateSession, setConfirmTerminateSession] = useState<ExamSession | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const activeExam = useMemo(() => {
    if (selectedExamId) {
      const found = exams.find((e) => e.id === selectedExamId);
      if (found) return found;
    }
    return defaultExam;
  }, [exams, selectedExamId, defaultExam]);

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const examParticipants = useMemo(() => {
    if (!activeExam) return [];
    return participants
      .filter((p) => p.examId === activeExam.id)
      .sort((a, b) => a.studentName.localeCompare(b.studentName));
  }, [participants, activeExam]);

  const examSessions = useMemo(() => {
    if (!activeExam) return [];
    return sessions.filter((s) => s.examId === activeExam.id);
  }, [sessions, activeExam]);

  const sessionByStudentId = useMemo(
    () => new Map(examSessions.map((s) => [s.studentId, s])),
    [examSessions]
  );

  const examViolations = useMemo(() => {
    if (!activeExam) return [];
    return violationLogs.filter((v) => v.examId === activeExam.id);
  }, [violationLogs, activeExam]);

  const stats = useMemo(() => {
    const total = examParticipants.length;
    let inProgress = 0;
    let submitted = 0;
    let notStarted = 0;

    examParticipants.forEach((p) => {
      const sess = sessionByStudentId.get(p.studentId);
      if (!sess) {
        notStarted += 1;
      } else if (sess.status === 'active') {
        inProgress += 1;
      } else {
        submitted += 1;
      }
    });

    const openViolations = examViolations.filter((v) => v.followUpStatus === 'open').length;
    return { total, inProgress, submitted, notStarted, openViolations };
  }, [examParticipants, sessionByStudentId, examViolations]);

  const handleCopyCode = async () => {
    if (!activeExam) return;
    try {
      await navigator.clipboard.writeText(activeExam.examCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setFeedback({ type: 'error', text: 'Gagal menyalin kode ujian ke papan klip.' });
    }
  };

  const handleSessionAction = async (session: ExamSession, action: 'unlock' | 'terminate') => {
    setBusyId(session.id);
    setFeedback(null);
    try {
      await teacherResetOrTerminateSession(session, action);
      setFeedback({
        type: 'success',
        text:
          action === 'unlock'
            ? `Sesi ${session.studentName} telah dibuka kuncinya. Peserta dapat masuk kembali dari perangkat pengganti.`
            : `Sesi ${session.studentName} telah dihentikan oleh guru pengawas.`,
      });
      setConfirmTerminateSession(null);
    } catch (err) {
      setFeedback({ type: 'error', text: formatUserFriendlyError(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleFollowUpChange = async (
    logId: string,
    status: ViolationLogDoc['followUpStatus']
  ) => {
    setBusyId(logId);
    setFeedback(null);
    try {
      await updateViolationFollowUp(logId, status);
      setFeedback({
        type: 'success',
        text: 'Status tindak lanjut pelanggaran berhasil diperbarui.',
      });
    } catch (err) {
      setFeedback({ type: 'error', text: formatUserFriendlyError(err) });
    } finally {
      setBusyId(null);
    }
  };

  const formatShortDevice = (ua?: string) => {
    if (!ua) return 'Browser';
    if (/CrOS/i.test(ua)) return 'Chromebook (ChromeOS)';
    if (/Android/i.test(ua)) return 'HP / Tablet Android';
    if (/iPhone|iPad/i.test(ua)) return 'iPhone / iPad';
    if (/Windows/i.test(ua)) return 'Laptop Windows';
    if (/Macintosh/i.test(ua)) return 'MacBook / macOS';
    return 'Perangkat Browser';
  };

  const formatTimeRemaining = (sess: ExamSession) => {
    if (sess.status !== 'active') return 'Selesai';
    const remMs = Math.max(0, sess.expiresAtMs - Date.now());
    const mins = Math.floor(remMs / 60_000);
    const secs = Math.floor((remMs % 60_000) / 1000);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  if (exams.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center mx-auto">
          <Activity className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h2 className="font-display font-bold text-lg text-[#0F2547]">
            Belum Ada Ujian untuk Dipantau
          </h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Buat dan aktifkan paket ujian terlebih dahulu pada menu Manajemen Ujian agar kehadiran, progres jawaban, dan catatan keamanan peserta muncul di sini secara langsung.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToExams}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg"
        >
          Buka Manajemen Ujian
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Exam Selector */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-xl text-[#0F2547]">
            Monitoring Ujian & Dasbor Integritas
          </h1>
          <p className="text-sm text-slate-500">
            Pantau kehadiran siswa, progres pengerjaan real-time, buka kunci sesi perangkat, dan tinjau catatan keamanan SMART CBT.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={activeExam?.id ?? ''}
            onChange={(e) => setSelectedExamId(e.target.value)}
            aria-label="Pilih Ujian untuk Dipantau"
            className="px-3.5 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25 focus:border-[#2563EB] min-w-[240px]"
          >
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.title} ({ex.examCode}) —{' '}
                {ex.status === 'active'
                  ? 'Aktif'
                  : ex.status === 'completed'
                  ? 'Selesai'
                  : 'Draf'}
              </option>
            ))}
          </select>

          {activeExam && (
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#0F2547] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#2563EB]" />
              <span className="font-mono">{activeExam.examCode}</span>
              <ClipboardCopy className="w-3.5 h-3.5 text-slate-400" />
              <span>{copiedCode ? 'Disalin' : 'Salin'}</span>
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-sm flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Selected Exam Context Strip */}
      {activeExam && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <div>
              <span className="text-slate-400">Kelas: </span>
              <strong className="text-slate-800">{classMap.get(activeExam.classId)?.name || '-'}</strong>
            </div>
            <div>
              <span className="text-slate-400">Mapel: </span>
              <strong className="text-slate-800">{subjectMap.get(activeExam.subjectId)?.name || '-'}</strong>
            </div>
            <div>
              <span className="text-slate-400">Durasi: </span>
              <strong className="text-slate-800 tabular-nums">{activeExam.durationMinutes} menit</strong>
            </div>
            <div>
              <span className="text-slate-400">Jumlah Soal: </span>
              <strong className="text-slate-800 tabular-nums">{activeExam.questionCount} butir</strong>
            </div>
            <div>
              <span className="text-slate-400">Batas Pelanggaran: </span>
              <strong className="text-slate-800 tabular-nums">{activeExam.maxViolations ?? 3}x</strong>
            </div>
          </div>
          <span
            className={`px-2.5 py-1 rounded border text-xs font-semibold ${
              activeExam.status === 'active'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : activeExam.status === 'completed'
                ? 'bg-blue-50 text-blue-700 border-blue-200'
                : 'bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            Status Ujian:{' '}
            {activeExam.status === 'active'
              ? 'Aktif Berlangsung'
              : activeExam.status === 'completed'
              ? 'Selesai'
              : 'Draf'}
          </span>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Total Peserta</span>
            <Users className="w-4 h-4 text-[#0F2547]" />
          </div>
          <div className="font-display font-bold text-2xl text-slate-900 mt-2 tabular-nums">
            {stats.total}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Sedang Mengerjakan</span>
            <Clock className="w-4 h-4 text-[#2563EB]" />
          </div>
          <div className="font-display font-bold text-2xl text-[#2563EB] mt-2 tabular-nums">
            {stats.inProgress}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Sudah Mengumpulkan</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="font-display font-bold text-2xl text-emerald-700 mt-2 tabular-nums">
            {stats.submitted}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Belum Masuk</span>
            <Users className="w-4 h-4 text-amber-600" />
          </div>
          <div className="font-display font-bold text-2xl text-amber-700 mt-2 tabular-nums">
            {stats.notStarted}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Pelanggaran Terbuka</span>
            <ShieldAlert className="w-4 h-4 text-red-600" />
          </div>
          <div className="font-display font-bold text-2xl text-red-700 mt-2 tabular-nums">
            {stats.openViolations}
          </div>
        </div>
      </div>

      {/* Tab Switcher */}
      <div className="flex items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('participants')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === 'participants'
              ? 'border-[#2563EB] text-[#0F2547]'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          Status Peserta ({examParticipants.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('violations')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === 'violations'
              ? 'border-[#2563EB] text-[#0F2547]'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <span>Dasbor Pelanggaran Integritas ({examViolations.length})</span>
          {stats.openViolations > 0 && (
            <span className="px-1.5 py-0.5 text-[11px] font-bold bg-red-100 text-red-700 rounded">
              {stats.openViolations} baru
            </span>
          )}
        </button>
      </div>

      {/* Participants & Live Session Table */}
      {activeTab === 'participants' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">No</th>
                  <th className="px-4 py-3">Nama Peserta Didik</th>
                  <th className="px-4 py-3">Status Sesi</th>
                  <th className="px-4 py-3">Progres Jawaban</th>
                  <th className="px-4 py-3">Sisa Waktu</th>
                  <th className="px-4 py-3">Perangkat</th>
                  <th className="px-4 py-3">Catatan Keamanan</th>
                  <th className="px-4 py-3 text-right">Kontrol Pengawas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {examParticipants.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                      Belum ada peserta terdaftar pada ujian ini.
                    </td>
                  </tr>
                ) : (
                  examParticipants.map((p, idx) => {
                    const sess = sessionByStudentId.get(p.studentId);
                    const qTotal = activeExam?.questionCount || 0;
                    const answered = sess?.answeredCount ?? 0;
                    const pct = qTotal > 0 ? Math.min(100, Math.round((answered / qTotal) * 100)) : 0;

                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 text-slate-500 tabular-nums">{idx + 1}</td>
                        <td className="px-4 py-3 font-medium text-slate-900">{p.studentName}</td>
                        <td className="px-4 py-3">
                          {!sess ? (
                            <span className="inline-block px-2 py-0.5 text-xs font-medium rounded border bg-slate-100 text-slate-600 border-slate-200">
                              Belum Masuk
                            </span>
                          ) : sess.status === 'active' ? (
                            <span className="inline-block px-2 py-0.5 text-xs font-semibold rounded border bg-blue-50 text-blue-700 border-blue-200">
                              Sedang Mengerjakan
                            </span>
                          ) : sess.status === 'submitted' ? (
                            <span className="inline-block px-2 py-0.5 text-xs font-semibold rounded border bg-emerald-50 text-emerald-700 border-emerald-200">
                              Sudah Dikumpulkan
                            </span>
                          ) : sess.status === 'expired' ? (
                            <span className="inline-block px-2 py-0.5 text-xs font-semibold rounded border bg-amber-50 text-amber-700 border-amber-200">
                              Waktu Habis
                            </span>
                          ) : (
                            <span className="inline-block px-2 py-0.5 text-xs font-semibold rounded border bg-red-50 text-red-700 border-red-200">
                              Dihentikan Guru
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2 min-w-[120px]">
                            <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[#2563EB] rounded-full transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="text-xs text-slate-600 tabular-nums whitespace-nowrap">
                              {answered}/{qTotal}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 tabular-nums">
                          {sess ? formatTimeRemaining(sess) : '—'}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {sess ? formatShortDevice(sess.deviceInfo) : '—'}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {!sess || sess.violationCount === 0 ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              Aman (0)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-red-700 font-semibold tabular-nums">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              {sess.violationCount} peringatan
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {sess && sess.status === 'active' ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyId === sess.id}
                                onClick={() => void handleSessionAction(sess, 'unlock')}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0F2547] bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-50"
                                title="Izinkan siswa masuk ulang di Chromebook/HP pengganti"
                              >
                                <LockOpen className="w-3.5 h-3.5 text-[#2563EB]" />
                                Buka Kunci
                              </button>
                              <button
                                type="button"
                                disabled={busyId === sess.id}
                                onClick={() => setConfirmTerminateSession(sess)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg disabled:opacity-50"
                                title="Hentikan paksa sesi siswa"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                Hentikan
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Teacher Violation Dashboard */}
      {activeTab === 'violations' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Waktu</th>
                    <th className="px-4 py-3">Nama Peserta</th>
                    <th className="px-4 py-3">Jenis Aktivitas</th>
                    <th className="px-4 py-3">Tingkat Peringatan</th>
                    <th className="px-4 py-3">Keterangan</th>
                    <th className="px-4 py-3">Status Tindak Lanjut</th>
                    <th className="px-4 py-3 text-right">Aksi Guru</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {examViolations.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                        Tidak ada catatan pelanggaran integritas pada ujian ini.
                      </td>
                    </tr>
                  ) : (
                    examViolations.map((log) => {
                      const sev = SEVERITY_LABELS[log.severity];
                      const fol = FOLLOWUP_LABELS[log.followUpStatus];
                      const timeText = log.createdAt?.toDate
                        ? log.createdAt.toDate().toLocaleTimeString('id-ID', {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })
                        : '—';

                      return (
                        <tr key={log.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                            {timeText}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-900">
                            {log.studentName}
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            {EVENT_TYPE_LABELS[log.eventType]}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-block px-2 py-0.5 text-xs font-semibold rounded border ${sev.style}`}
                            >
                              {sev.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 max-w-xs">
                            {log.details || '-'}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-block px-2 py-0.5 text-xs font-medium rounded border ${fol.style}`}
                            >
                              {fol.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {log.followUpStatus !== 'reviewed' && (
                                <button
                                  type="button"
                                  disabled={busyId === log.id}
                                  onClick={() => void handleFollowUpChange(log.id, 'reviewed')}
                                  className="px-2.5 py-1 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-lg border border-amber-200 disabled:opacity-50"
                                >
                                  Tinjau
                                </button>
                              )}
                              {log.followUpStatus !== 'resolved' && (
                                <button
                                  type="button"
                                  disabled={busyId === log.id}
                                  onClick={() => void handleFollowUpChange(log.id, 'resolved')}
                                  className="px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-200 disabled:opacity-50"
                                >
                                  Selesai
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex items-start gap-3 text-xs text-slate-600 leading-relaxed">
            <Info className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
            <div>
              <strong className="text-slate-800">Catatan Teknis SMART CBT Secure Exam System:</strong>{' '}
              Aplikasi web mendeteksi perpindahan tab, kehilangan fokus jendela, keluar layar penuh, tombol tangkapan layar, serta sesi ganda dengan peringatan bertingkat tanpa langsung menggagalkan siswa akibat gangguan singkat. Pembatasan tangkapan layar tingkat sistem operasi (OS) tidak dapat dikunci sepenuhnya oleh browser standar; untuk penguncian perangkat menyeluruh pada Chromebook sekolah, disarankan menjalankan SMART CBT di dalam mode <em>ChromeOS Managed Guest Session / Kiosk Mode</em>.
            </div>
          </div>
        </div>
      )}

      {/* Terminate Session Confirmation Modal */}
      {confirmTerminateSession && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <h3 className="font-display font-bold text-base text-[#0F2547]">
              Hentikan Sesi Ujian Peserta?
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Anda akan menghentikan sesi ujian atas nama{' '}
              <strong>{confirmTerminateSession.studentName}</strong>. Jawaban yang sudah tersimpan tetap aman, namun peserta tidak dapat melanjutkan pengerjaan lagi.
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmTerminateSession(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busyId === confirmTerminateSession.id}
                onClick={() => void handleSessionAction(confirmTerminateSession, 'terminate')}
                className="px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-60"
              >
                {busyId === confirmTerminateSession.id ? 'Memproses...' : 'Ya, Hentikan Sesi'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
