import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudOff,
  CloudUpload,
  KeyRound,
  LayoutGrid,
  List,
  Loader2,
  Maximize2,
  Send,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { SchoolLogo, SmartCbtMark } from '../components/BrandLogo';
import {
  RichQuestionRenderer,
  stripRichMarkup,
} from '../components/questions/RichQuestionRenderer';
import { isSafeImageSrc } from '../utils/imageUploadHelper';
import { formatUserFriendlyError } from '../firebase/errorHandler';
import {
  fetchServerEpochMs,
  loadSanitizedExamQuestions,
  lookupPublicExamByCode,
  recordStudentViolation,
  saveStudentAnswerIdempotent,
  startOrResumeStudentSession,
  submitStudentSession,
  updateSessionViolationCount,
} from '../services/examService';
import { QUESTION_TYPE_LABELS } from '../services/questionBankService';
import type {
  ExamQuestionItem,
  ExamSession,
  PublicExamLookup,
  PublicExamStudentEntry,
  ViolationLogDoc,
} from '../types/cbt';

interface StudentExamEntryProps {
  onBackToPortal: () => void;
}

type ExamFlowStep = 'code' | 'identity' | 'briefing' | 'exam' | 'completed';
type SaveStatus = 'idle' | 'saving' | 'saved' | 'offline_queued' | 'error';

function getOrCreateLocalToken(examCode: string, studentId: string): string {
  const storageKey = `smartcbt_token_${examCode}_${studentId}`;
  try {
    const existing = window.localStorage.getItem(storageKey);
    if (existing && existing.length >= 12) return existing;
    const fresh = `tok_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(storageKey, fresh);
    return fresh;
  } catch {
    return `tok_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  }
}

function deterministicShuffle<T>(items: T[], seedStr: string): T[] {
  const arr = [...items];
  let seed = 0;
  for (let i = 0; i < seedStr.length; i += 1) {
    seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function isAnswerFilled(question: ExamQuestionItem, rawValue?: string): boolean {
  const val = (rawValue || '').trim();
  if (!val) return false;
  if (question.questionType === 'complex_multiple_choice') {
    try {
      const arr = JSON.parse(val);
      return Array.isArray(arr) && arr.length > 0;
    } catch {
      return val.length > 0;
    }
  }
  if (question.questionType === 'matching') {
    try {
      const obj = JSON.parse(val) as Record<string, string>;
      return Object.values(obj).some((v) => String(v || '').trim().length > 0);
    } catch {
      return false;
    }
  }
  return val.length > 0;
}

export function StudentExamEntry({ onBackToPortal }: StudentExamEntryProps) {
  const [step, setStep] = useState<ExamFlowStep>('code');
  const [examCodeInput, setExamCodeInput] = useState('');
  const [publicExam, setPublicExam] = useState<PublicExamLookup | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [pinInput, setPinInput] = useState('');

  const [session, setSession] = useState<ExamSession | null>(null);
  const [questions, setQuestions] = useState<ExamQuestionItem[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [layoutMode, setLayoutMode] = useState<'single' | 'list'>('single');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Authoritative server clock & timer
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [serverClockDisplay, setServerClockDisplay] = useState('Menyinkronkan waktu server...');
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  // Autosave & offline retry queue
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const pendingSavesRef = useRef<Map<string, { question: ExamQuestionItem; value: string }>>(
    new Map()
  );
  const debounceTimersRef = useRef<Map<string, number>>(new Map());
  const answersRef = useRef<Record<string, string>>({});
  answersRef.current = answers;

  // SMART CBT Secure Exam System
  const [violationCount, setViolationCount] = useState(0);
  const [warningModal, setWarningModal] = useState<{
    title: string;
    message: string;
    severity: 'warning_1' | 'warning_2' | 'flagged_for_review';
  } | null>(null);
  const lastViolationTsRef = useRef<number>(0);

  // Submit modal & completion info
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitReason, setSubmitReason] = useState<'submitted' | 'expired'>('submitted');

  const selectedStudent: PublicExamStudentEntry | null = useMemo(() => {
    if (!publicExam || !selectedStudentId) return null;
    return publicExam.students.find((s) => s.studentId === selectedStudentId) ?? null;
  }, [publicExam, selectedStudentId]);

  const answeredCount = useMemo(
    () => questions.filter((q) => isAnswerFilled(q, answers[q.id])).length,
    [questions, answers]
  );

  // Sync authoritative server time once on mount
  useEffect(() => {
    let active = true;
    let clockInterval: number | undefined;

    const initTime = async () => {
      const serverMs = await fetchServerEpochMs();
      if (!active) return;
      const offset = serverMs - Date.now();
      setServerOffsetMs(offset);

      const tick = () => {
        const synced = new Date(Date.now() + offset);
        setServerClockDisplay(
          synced.toLocaleTimeString('id-ID', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }) + ' WITA'
        );
      };
      tick();
      clockInterval = window.setInterval(tick, 1000);
    };

    void initTime();
    return () => {
      active = false;
      if (clockInterval) window.clearInterval(clockInterval);
    };
  }, []);

  // Flush queued autosave writes cleanly
  const flushAnswerToServer = useCallback(
    async (question: ExamQuestionItem, value: string) => {
      if (!session) return;
      if (!navigator.onLine) {
        pendingSavesRef.current.set(question.id, { question, value });
        setSaveStatus('offline_queued');
        return;
      }

      setSaveStatus('saving');
      const currentAnswered = questions.filter((q) =>
        isAnswerFilled(q, q.id === question.id ? value : answersRef.current[q.id])
      ).length;

      try {
        await saveStudentAnswerIdempotent({
          session,
          question,
          responseText: value,
          idempotencyKey: `${session.id}_${question.id}_${Date.now()}`,
          answeredCount: currentAnswered,
        });
        pendingSavesRef.current.delete(question.id);
        setSaveStatus(pendingSavesRef.current.size > 0 ? 'saving' : 'saved');
      } catch {
        pendingSavesRef.current.set(question.id, { question, value });
        setSaveStatus(navigator.onLine ? 'error' : 'offline_queued');
      }
    },
    [session, questions]
  );

  const flushAllQueuedSaves = useCallback(async () => {
    if (!session || pendingSavesRef.current.size === 0) return;
    const entries = Array.from(pendingSavesRef.current.values());
    for (const item of entries) {
      await flushAnswerToServer(item.question, item.value);
    }
  }, [session, flushAnswerToServer]);

  // Network online/offline listeners + auto-retry
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void flushAllQueuedSaves();
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSaveStatus('offline_queued');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [flushAllQueuedSaves]);

  // Periodic retry every 10s if any unsaved queue exists while online
  useEffect(() => {
    if (step !== 'exam') return;
    const id = window.setInterval(() => {
      if (navigator.onLine && pendingSavesRef.current.size > 0) {
        void flushAllQueuedSaves();
      }
    }, 10_000);
    return () => window.clearInterval(id);
  }, [step, flushAllQueuedSaves]);

  // Handle final submission (manual or timer expiry)
  const executeFinalSubmit = useCallback(
    async (reason: 'submitted' | 'expired') => {
      if (!session || submitting) return;
      setSubmitting(true);
      setErrorMsg(null);
      try {
        // Clear pending debounce timers and flush all unsaved answers first
        debounceTimersRef.current.forEach((t) => window.clearTimeout(t));
        debounceTimersRef.current.clear();
        await flushAllQueuedSaves();

        await submitStudentSession(session, reason);
        setSubmitReason(reason);
        setShowSubmitModal(false);
        setStep('completed');
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => undefined);
        }
      } catch (err) {
        setErrorMsg(formatUserFriendlyError(err));
      } finally {
        setSubmitting(false);
      }
    },
    [session, submitting, flushAllQueuedSaves]
  );

  // Authoritative countdown timer during exam
  useEffect(() => {
    if (step !== 'exam' || !session) return;

    const updateCountdown = () => {
      const nowAuthoritative = Date.now() + serverOffsetMs;
      const remSec = Math.max(0, Math.floor((session.expiresAtMs - nowAuthoritative) / 1000));
      setRemainingSeconds(remSec);
      if (remSec <= 0) {
        void executeFinalSubmit('expired');
      }
    };

    updateCountdown();
    const timerId = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(timerId);
  }, [step, session, serverOffsetMs, executeFinalSubmit]);

  // SMART CBT Secure Exam System — Integrity Listeners (Tiered warnings, never auto-fail on single blur)
  useEffect(() => {
    if (step !== 'exam' || !session || !publicExam) return;

    const triggerViolation = (eventType: ViolationLogDoc['eventType'], details: string) => {
      // Debounce rapid duplicate browser events within 2.5 seconds
      const now = Date.now();
      if (now - lastViolationTsRef.current < 2500) return;
      lastViolationTsRef.current = now;

      setViolationCount((prev) => {
        const nextCount = prev + 1;
        const maxV = publicExam.maxViolations || 3;
        const severity: ViolationLogDoc['severity'] =
          nextCount >= maxV
            ? 'flagged_for_review'
            : nextCount === 2
            ? 'warning_2'
            : 'warning_1';

        const title =
          severity === 'flagged_for_review'
            ? `Peringatan Integritas #${nextCount} — Ditandai untuk Guru`
            : severity === 'warning_2'
            ? 'Peringatan Integritas Kedua (2)'
            : 'Peringatan Integritas Pertama (1)';

        const message =
          severity === 'flagged_for_review'
            ? `${details} Aktivitas Anda telah dicatat pada dasbor pengawas untuk pemeriksaan guru. Tetap fokus pada halaman ujian hingga selesai.`
            : `${details} Harap tetap berada pada layar ujian SMART CBT dan tidak membuka aplikasi atau tab lain.`;

        setWarningModal({ title, message, severity });

        void recordStudentViolation({
          examId: publicExam.examId,
          sessionId: session.id,
          studentId: session.studentId,
          studentName: session.studentName,
          ownerId: publicExam.ownerId,
          eventType,
          violationCountAfter: nextCount,
          maxViolations: maxV,
          details,
        });
        void updateSessionViolationCount(session.id, nextCount);

        return nextCount;
      });
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        triggerViolation('tab_switch', 'Terdeteksi perpindahan tab atau meminimalkan jendela browser.');
      }
    };

    const onWindowBlur = () => {
      if (!document.hidden) {
        triggerViolation('window_blur', 'Jendela ujian kehilangan fokus karena membuka jendela lain.');
      }
    };

    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        triggerViolation('fullscreen_exit', 'Peserta keluar dari mode layar penuh (fullscreen).');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'PrintScreen') {
        triggerViolation('screenshot_attempt', 'Terdeteksi penekanan tombol PrintScreen.');
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('keyup', onKeyUp);
    document.addEventListener('contextmenu', onContextMenu);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('contextmenu', onContextMenu);
    };
  }, [step, session, publicExam]);

  // Step 1: Verify Exam Code
  const handleLookupCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = examCodeInput.trim().toUpperCase();
    if (cleaned.length < 4) {
      setErrorMsg('Masukkan kode ujian minimal 4 karakter yang diberikan oleh guru Anda.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const found = await lookupPublicExamByCode(cleaned);
      if (!found) {
        setErrorMsg(`Kode ujian "${cleaned}" tidak ditemukan. Periksa kembali penulisan kode dari guru.`);
        return;
      }
      if (found.status !== 'active') {
        setErrorMsg(
          found.status === 'completed'
            ? 'Ujian dengan kode ini sudah selesai ditutup oleh guru.'
            : 'Ujian dengan kode ini belum diaktifkan oleh guru. Tunggu arahan guru pengawas.'
        );
        return;
      }
      setPublicExam(found);
      setSelectedStudentId(found.students[0]?.studentId ?? '');
      setPinInput('');
      setStep('identity');
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  // Step 2: Confirm Identity -> Briefing
  const handleProceedToBriefing = (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicExam || !selectedStudent) {
      setErrorMsg('Pilih nama peserta didik terlebih dahulu.');
      return;
    }
    if (publicExam.requirePin && pinInput.trim().length < 4) {
      setErrorMsg('Masukkan PIN peserta yang diberikan oleh guru Anda.');
      return;
    }
    setErrorMsg(null);
    setStep('briefing');
  };

  // Step 3: Start / Resume Exam Session & Load Sanitized Questions
  const handleStartExam = async () => {
    if (!publicExam || !selectedStudent) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const token = getOrCreateLocalToken(publicExam.examCode, selectedStudent.studentId);
      const { session: activeSession, restoredAnswers } = await startOrResumeStudentSession({
        publicExam,
        student: selectedStudent,
        pinInput,
        localSessionToken: token,
      });

      const rawQuestions = await loadSanitizedExamQuestions(publicExam.examId);
      if (rawQuestions.length === 0) {
        setErrorMsg('Paket soal ujian ini belum memiliki butir soal. Hubungi guru pengawas.');
        return;
      }

      // Deterministic shuffle per student if enabled
      let preparedQuestions = publicExam.shuffleQuestions
        ? deterministicShuffle(rawQuestions, `${publicExam.examId}:${selectedStudent.studentId}`)
        : rawQuestions;

      if (publicExam.shuffleOptions) {
        preparedQuestions = preparedQuestions.map((q) =>
          q.questionType === 'multiple_choice' || q.questionType === 'complex_multiple_choice'
            ? {
                ...q,
                options: deterministicShuffle(
                  q.options,
                  `${publicExam.examId}:${selectedStudent.studentId}:${q.id}`
                ),
              }
            : q
        );
      }

      setSession(activeSession);
      setViolationCount(activeSession.violationCount || 0);
      setQuestions(preparedQuestions);
      setAnswers(restoredAnswers);
      setCurrentIdx(0);
      setSaveStatus(Object.keys(restoredAnswers).length > 0 ? 'saved' : 'idle');
      setStep('exam');

      // Request fullscreen smoothly (non-blocking if unsupported on iOS Safari)
      try {
        if (document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        }
      } catch {
        // Optional browser feature
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : formatUserFriendlyError(err));
      if (err instanceof Error && /PIN/i.test(err.message)) {
        setStep('identity');
      }
    } finally {
      setBusy(false);
    }
  };

  // Answer Change Handler with Debounced Idempotent Autosave
  const handleAnswerChange = (question: ExamQuestionItem, newValue: string, immediate = false) => {
    setAnswers((prev) => ({ ...prev, [question.id]: newValue }));
    pendingSavesRef.current.set(question.id, { question, value: newValue });

    const existingTimer = debounceTimersRef.current.get(question.id);
    if (existingTimer) window.clearTimeout(existingTimer);

    if (immediate) {
      void flushAnswerToServer(question, newValue);
    } else {
      setSaveStatus(isOnline ? 'saving' : 'offline_queued');
      const timerId = window.setTimeout(() => {
        debounceTimersRef.current.delete(question.id);
        void flushAnswerToServer(question, newValue);
      }, 650);
      debounceTimersRef.current.set(question.id, timerId);
    }
  };

  const formatTimer = (totalSecs: number | null) => {
    if (totalSecs === null) return '--:--';
    const hrs = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  // Render interactive control for each of the 5 CBT question types
  const renderQuestionCard = (q: ExamQuestionItem, index: number) => {
    const val = answers[q.id] || '';
    const filled = isAnswerFilled(q, val);

    let selectedComplex: string[] = [];
    if (q.questionType === 'complex_multiple_choice' && val) {
      try {
        const parsed = JSON.parse(val);
        if (Array.isArray(parsed)) selectedComplex = parsed as string[];
      } catch {
        selectedComplex = [];
      }
    }

    let matchingMap: Record<string, string> = {};
    if (q.questionType === 'matching' && val) {
      try {
        const parsed = JSON.parse(val);
        if (parsed && typeof parsed === 'object') matchingMap = parsed as Record<string, string>;
      } catch {
        matchingMap = {};
      }
    }

    return (
      <div
        key={q.id}
        className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5"
      >
        {/* Question Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#0F2547] text-white font-display font-bold text-sm tabular-nums">
              {index + 1}
            </span>
            <div>
              <div className="text-xs font-semibold text-[#2563EB]">
                {QUESTION_TYPE_LABELS[q.questionType]}
              </div>
              <div className="text-[11px] text-slate-500">
                Bobot soal: {q.weight} poin
              </div>
            </div>
          </div>

          <span
            className={`text-xs font-medium px-2.5 py-1 rounded border ${
              filled
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-slate-50 text-slate-500 border-slate-200'
            }`}
          >
            {filled ? 'Sudah Dijawab' : 'Belum Dijawab'}
          </span>
        </div>

        {/* Question Image if present */}
        {isSafeImageSrc(q.imageUrl) && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex justify-center">
            <img
              src={q.imageUrl}
              alt={`Ilustrasi soal nomor ${index + 1}`}
              className="max-h-72 object-contain rounded"
            />
          </div>
        )}

        {/* Question Stem */}
        <RichQuestionRenderer
          text={q.questionText}
          className="text-base text-slate-900"
        />

        {/* 1. Multiple Choice */}
        {q.questionType === 'multiple_choice' && (
          <div className="space-y-2.5">
            {q.options.map((opt) => {
              const checked = val === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleAnswerChange(q, opt.id, true)}
                  className={`w-full text-left p-3.5 rounded-xl border transition-colors flex items-start gap-3 ${
                    checked
                      ? 'bg-blue-50 border-[#2563EB] text-[#0F2547]'
                      : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                      checked
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {opt.id}
                  </span>
                  <RichQuestionRenderer
                    inline
                    text={opt.text}
                    className="text-sm sm:text-base leading-relaxed"
                  />
                </button>
              );
            })}
          </div>
        )}

        {/* 2. Complex Multiple Choice */}
        {q.questionType === 'complex_multiple_choice' && (
          <div className="space-y-2.5">
            <div className="text-xs text-slate-500">
              Pilih lebih dari satu jawaban yang menurut Anda benar:
            </div>
            {q.options.map((opt) => {
              const checked = selectedComplex.includes(opt.id);
              const toggleOpt = () => {
                const next = checked
                  ? selectedComplex.filter((id) => id !== opt.id)
                  : [...selectedComplex, opt.id];
                handleAnswerChange(q, JSON.stringify(next), true);
              };
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={toggleOpt}
                  className={`w-full text-left p-3.5 rounded-xl border transition-colors flex items-start gap-3 ${
                    checked
                      ? 'bg-blue-50 border-[#2563EB] text-[#0F2547]'
                      : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded border flex items-center justify-center shrink-0 mt-0.5 text-xs font-bold ${
                      checked
                        ? 'bg-[#2563EB] border-[#2563EB] text-white'
                        : 'bg-white border-slate-300 text-transparent'
                    }`}
                  >
                    ✓
                  </span>
                  <span className="text-sm sm:text-base leading-relaxed">
                    <strong className="mr-1.5">{opt.id}.</strong>
                    <RichQuestionRenderer inline text={opt.text} />
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* 3. Matching */}
        {q.questionType === 'matching' && (
          <div className="space-y-3">
            <div className="text-xs text-slate-500">
              Pasangkan setiap pernyataan di sisi kiri dengan pasangan yang tepat di sisi kanan:
            </div>
            {q.options.map((leftOpt, lIdx) => {
              const chosenRight = matchingMap[leftOpt.id] || '';
              return (
                <div
                  key={leftOpt.id}
                  className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center p-3.5 rounded-xl bg-slate-50 border border-slate-200"
                >
                  <div className="md:col-span-6 text-sm text-slate-900 font-medium">
                    <span className="text-slate-400 mr-2">{lIdx + 1}.</span>
                    <RichQuestionRenderer inline text={leftOpt.text} />
                  </div>
                  <div className="md:col-span-6">
                    <select
                      value={chosenRight}
                      onChange={(e) => {
                        const updated = { ...matchingMap, [leftOpt.id]: e.target.value };
                        handleAnswerChange(q, JSON.stringify(updated), true);
                      }}
                      className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25 focus:border-[#2563EB]"
                    >
                      <option value="">-- Pilih pasangan jawaban --</option>
                      {(q.matchingRightOptions || []).map((rOpt, rIdx) => (
                        <option key={`${rOpt.id}_${rIdx}`} value={rOpt.text}>
                          {stripRichMarkup(rOpt.text)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* 4. Short Answer */}
        {q.questionType === 'short_answer' && (
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-600">
              Ketik jawaban singkat Anda di bawah ini:
            </label>
            <input
              type="text"
              value={val}
              onChange={(e) => handleAnswerChange(q, e.target.value, false)}
              placeholder="Tulis jawaban singkat..."
              className="w-full px-4 py-3 text-base text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25 focus:border-[#2563EB]"
            />
          </div>
        )}

        {/* 5. Essay */}
        {q.questionType === 'essay' && (
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-600">
              Tulis jawaban uraian Anda secara lengkap dan jelas:
            </label>
            <textarea
              rows={5}
              value={val}
              onChange={(e) => handleAnswerChange(q, e.target.value, false)}
              placeholder="Tuliskan penjelasan atau jawaban uraian Anda di sini..."
              className="w-full px-4 py-3 text-sm sm:text-base text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25 focus:border-[#2563EB] leading-relaxed"
            />
          </div>
        )}
      </div>
    );
  };

  // =========================================================================
  // STEP 4: ACTIVE STUDENT EXAM ROOM
  // =========================================================================
  if (step === 'exam' && publicExam && session) {
    const isLowTime = remainingSeconds !== null && remainingSeconds <= 300;
    const currentQuestion = questions[currentIdx];

    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col select-none">
        {/* Sticky Exam Header */}
        <header className="sticky top-0 z-30 bg-[#0F2547] text-white border-b border-white/10 px-4 sm:px-6 py-3">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <SchoolLogo size={36} />
              <div className="min-w-0">
                <div className="font-display font-bold text-sm sm:text-base truncate">
                  {publicExam.title}
                </div>
                <div className="text-xs text-blue-200 truncate">
                  {session.studentName} · {publicExam.className} · {publicExam.subjectName}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {/* Autosave indicator */}
              <div className="hidden sm:flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-white/10">
                {!isOnline || saveStatus === 'offline_queued' ? (
                  <>
                    <CloudOff className="w-3.5 h-3.5 text-amber-300" />
                    <span className="text-amber-200">Offline — antrean simpan</span>
                  </>
                ) : saveStatus === 'saving' ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-200" />
                    <span className="text-blue-100">Menyimpan...</span>
                  </>
                ) : saveStatus === 'error' ? (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
                    <span className="text-amber-200">Mencoba simpan ulang...</span>
                  </>
                ) : (
                  <>
                    <CloudUpload className="w-3.5 h-3.5 text-emerald-300" />
                    <span className="text-emerald-200">Tersimpan di server</span>
                  </>
                )}
              </div>

              {/* Countdown Timer */}
              <div
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg font-display font-bold text-base tabular-nums ${
                  isLowTime ? 'bg-red-600 text-white' : 'bg-white text-[#0F2547]'
                }`}
              >
                <Clock className="w-4 h-4 shrink-0" />
                <span>{formatTimer(remainingSeconds)}</span>
              </div>
            </div>
          </div>
        </header>

        {/* Offline / Error Banner */}
        {(!isOnline || saveStatus === 'offline_queued' || errorMsg) && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2.5 text-xs text-amber-900">
            <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  {errorMsg ||
                    'Koneksi internet terputus. Jawaban Anda masuk antrean dan akan otomatis dikirim saat jaringan kembali stabil.'}
                </span>
              </div>
              {isOnline && pendingSavesRef.current.size > 0 && (
                <button
                  type="button"
                  onClick={() => void flushAllQueuedSaves()}
                  className="font-semibold underline shrink-0"
                >
                  Coba Simpan Sekarang
                </button>
              )}
            </div>
          </div>
        )}

        {/* Exam Body */}
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Questions Column */}
          <div className="lg:col-span-8 space-y-5">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs font-medium text-slate-600">
                Terjawab:{' '}
                <strong className="text-[#0F2547] tabular-nums">
                  {answeredCount} dari {questions.length} soal
                </strong>
                {violationCount > 0 && (
                  <span className="ml-3 text-amber-700 font-semibold">
                    · Peringatan integritas: {violationCount}/{publicExam.maxViolations}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setLayoutMode('single')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md ${
                      layoutMode === 'single'
                        ? 'bg-[#0F2547] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    Satu Soal
                  </button>
                  <button
                    type="button"
                    onClick={() => setLayoutMode('list')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md ${
                      layoutMode === 'list'
                        ? 'bg-[#0F2547] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" />
                    Daftar
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    void document.documentElement.requestFullscreen?.().catch(() => undefined);
                  }}
                  className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                  title="Masuk mode layar penuh"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  Layar Penuh
                </button>
              </div>
            </div>

            {/* Active Question(s) */}
            {layoutMode === 'single' && currentQuestion ? (
              <>
                {renderQuestionCard(currentQuestion, currentIdx)}

                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl disabled:opacity-40"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Soal Sebelumnya
                  </button>

                  {currentIdx < questions.length - 1 ? (
                    <button
                      type="button"
                      onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl"
                    >
                      Soal Berikutnya
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowSubmitModal(true)}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl"
                    >
                      <Send className="w-4 h-4" />
                      Selesai & Kumpulkan
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="space-y-5">
                {questions.map((q, idx) => renderQuestionCard(q, idx))}
              </div>
            )}
          </div>

          {/* Right Navigator Sidebar */}
          <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-5 lg:sticky lg:top-20">
            <div>
              <h2 className="font-display font-semibold text-sm text-[#0F2547]">
                Navigasi Nomor Soal
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Hijau menandakan soal sudah dijawab.
              </p>
            </div>

            <div className="grid grid-cols-5 gap-2">
              {questions.map((q, idx) => {
                const filled = isAnswerFilled(q, answers[q.id]);
                const isCurrent = layoutMode === 'single' && idx === currentIdx;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setLayoutMode('single');
                      setCurrentIdx(idx);
                    }}
                    className={`h-10 rounded-lg text-xs font-bold tabular-nums border transition-colors ${
                      isCurrent
                        ? 'bg-[#2563EB] text-white border-[#2563EB] ring-2 ring-[#2563EB]/30'
                        : filled
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Sudah Dijawab</span>
                <strong className="text-emerald-700 tabular-nums">{answeredCount}</strong>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Belum Dijawab</span>
                <strong className="text-amber-700 tabular-nums">
                  {questions.length - answeredCount}
                </strong>
              </div>

              <button
                type="button"
                onClick={() => setShowSubmitModal(true)}
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors"
              >
                <Send className="w-4 h-4" />
                Kumpulkan Jawaban Ujian
              </button>
            </div>
          </aside>
        </main>

        {/* Submit Confirmation Modal */}
        {showSubmitModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 space-y-4">
              <h3 className="font-display font-bold text-lg text-[#0F2547]">
                Konfirmasi Pengumpulan Jawaban
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Anda telah menjawab{' '}
                <strong className="text-[#0F2547]">
                  {answeredCount} dari {questions.length} soal
                </strong>
                .{' '}
                {questions.length - answeredCount > 0 ? (
                  <span className="text-amber-700 font-medium">
                    Masih ada {questions.length - answeredCount} soal yang belum diisi.
                  </span>
                ) : (
                  <span className="text-emerald-700 font-medium">
                    Seluruh soal sudah terisi dengan lengkap.
                  </span>
                )}{' '}
                Setelah dikumpulkan, jawaban tidak dapat diubah lagi.
              </p>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowSubmitModal(false)}
                  className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Periksa Kembali
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void executeFinalSubmit('submitted')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-60"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  {submitting ? 'Mengirim...' : 'Ya, Kumpulkan Sekarang'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SMART CBT Secure Exam Warning Modal */}
        {warningModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/65 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    warningModal.severity === 'flagged_for_review'
                      ? 'bg-red-100 text-red-700'
                      : 'bg-amber-100 text-amber-700'
                  }`}
                >
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <h3 className="font-display font-bold text-base text-[#0F2547]">
                  {warningModal.title}
                </h3>
              </div>

              <p className="text-sm text-slate-600 leading-relaxed">{warningModal.message}</p>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setWarningModal(null);
                    void document.documentElement.requestFullscreen?.().catch(() => undefined);
                  }}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg"
                >
                  Saya Mengerti & Lanjutkan Ujian
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // STEP 5: COMPLETION CONFIRMATION SCREEN
  // =========================================================================
  if (step === 'completed' && publicExam && session) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-6">
          <div className="flex items-center justify-center gap-3">
            <SchoolLogo size={52} />
            <SmartCbtMark size={40} />
          </div>

          <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <h1 className="font-display font-bold text-2xl text-[#0F2547]">
              {submitReason === 'expired'
                ? 'Waktu Ujian Telah Berakhir'
                : 'Jawaban Ujian Berhasil Dikumpulkan'}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Terima kasih, <strong>{session.studentName}</strong>. Seluruh jawaban Anda untuk{' '}
              <strong>{publicExam.title}</strong> ({publicExam.subjectName}) telah tersimpan dengan aman pada server SMART CBT {publicExam.schoolName}.
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-left space-y-2 text-xs text-slate-600">
            <div className="flex justify-between">
              <span>Peserta Didik</span>
              <strong className="text-slate-900">{session.studentName}</strong>
            </div>
            <div className="flex justify-between">
              <span>Kelas</span>
              <strong className="text-slate-900">{publicExam.className}</strong>
            </div>
            <div className="flex justify-between">
              <span>Soal Dijawab</span>
              <strong className="text-emerald-700 tabular-nums">
                {answeredCount} dari {questions.length} soal
              </strong>
            </div>
            <div className="flex justify-between">
              <span>Status Pengumpulan</span>
              <strong className="text-emerald-700">Terkirim ke Guru</strong>
            </div>
          </div>

          <p className="text-xs text-slate-500">
            Hasil nilai resmi akan diumumkan oleh guru setelah proses pemeriksaan selesai. Anda dapat menutup halaman ini atau kembali ke portal utama.
          </p>

          <button
            type="button"
            onClick={onBackToPortal}
            className="w-full py-3 text-sm font-semibold text-white bg-[#0F2547] hover:bg-[#163360] rounded-xl"
          >
            Kembali ke Portal Utama
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // STEPS 1–3: EXAM CODE -> IDENTITY & PIN -> PRE-EXAM BRIEFING
  // =========================================================================
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBackToPortal}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-[#0F2547]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Portal</span>
          </button>

          <div className="flex items-center gap-2 text-xs text-slate-600 tabular-nums">
            <Clock className="w-4 h-4 text-[#2563EB]" />
            <span>Waktu Server: {serverClockDisplay}</span>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
          {/* Institutional Header */}
          <div className="flex items-center gap-4 pb-5 border-b border-slate-100">
            <SchoolLogo size={54} />
            <div>
              <div className="flex items-center gap-2">
                <SmartCbtMark size={20} />
                <span className="font-display font-bold text-sm text-[#2563EB]">SMART CBT</span>
              </div>
              <h1 className="font-display font-bold text-xl text-[#0F2547] mt-0.5">
                Ruang Ujian Peserta Didik
              </h1>
              <p className="text-xs text-slate-500">
                SDN 04 POPAYATO BARAT · Chromebook, Android & Laptop
              </p>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2.5 leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* STEP 1: Enter Exam Code */}
          {step === 'code' && (
            <form onSubmit={(e) => void handleLookupCode(e)} className="space-y-4">
              <div>
                <label
                  htmlFor="student-exam-code"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  Kode Ujian dari Guru
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="student-exam-code"
                    type="text"
                    value={examCodeInput}
                    onChange={(e) => setExamCodeInput(e.target.value.toUpperCase())}
                    placeholder="Contoh: MTK-7K9P"
                    maxLength={20}
                    autoComplete="off"
                    className="w-full pl-10 pr-4 py-3 text-base font-mono font-semibold tracking-wider text-slate-900 bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25 focus:border-[#2563EB]"
                  />
                </div>
                <p className="text-xs text-slate-500 mt-1.5">
                  Peserta didik tidak perlu login Google. Cukup masukkan kode ujian dari guru pengawas.
                </p>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl transition-colors disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowRight className="w-4 h-4" />
                )}
                {busy ? 'Memeriksa Kode Ujian...' : 'Lanjut Pilih Nama Peserta'}
              </button>
            </form>
          )}

          {/* STEP 2: Select Student Identity & PIN */}
          {step === 'identity' && publicExam && (
            <form onSubmit={handleProceedToBriefing} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-[#0F2547] space-y-1">
                <div className="font-bold text-sm">{publicExam.title}</div>
                <div>
                  {publicExam.subjectName} · {publicExam.className} · Durasi {publicExam.durationMinutes} menit
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                  Pilih Nama Anda
                </label>
                <div className="relative">
                  <UserCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <select
                    value={selectedStudentId}
                    onChange={(e) => setSelectedStudentId(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 text-sm font-medium text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25 focus:border-[#2563EB]"
                  >
                    {publicExam.students.length === 0 ? (
                      <option value="">Belum ada daftar siswa di kelas ini</option>
                    ) : (
                      publicExam.students.map((stu) => (
                        <option key={stu.studentId} value={stu.studentId}>
                          {stu.fullName} ({stu.participantNumber})
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              {publicExam.requirePin && (
                <div>
                  <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                    PIN Peserta Didik
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder="Masukkan 4–6 digit PIN Anda"
                    maxLength={12}
                    className="w-full px-4 py-3 text-base font-mono tracking-widest text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25 focus:border-[#2563EB]"
                  />
                </div>
              )}

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setStep('code');
                    setErrorMsg(null);
                  }}
                  className="px-4 py-3 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
                >
                  Ubah Kode
                </button>
                <button
                  type="submit"
                  disabled={publicExam.students.length === 0}
                  className="flex-1 inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl disabled:opacity-50"
                >
                  Lanjut ke Petunjuk Ujian
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>
          )}

          {/* STEP 3: Pre-Exam Briefing */}
          {step === 'briefing' && publicExam && selectedStudent && (
            <div className="space-y-5">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs text-slate-700">
                <div className="flex justify-between">
                  <span className="text-slate-500">Nama Peserta</span>
                  <strong className="text-[#0F2547]">{selectedStudent.fullName}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Nomor Peserta</span>
                  <strong className="font-mono">{selectedStudent.participantNumber}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Kelas / Mapel</span>
                  <strong>
                    {publicExam.className} · {publicExam.subjectName}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Durasi Pengerjaan</span>
                  <strong className="tabular-nums">{publicExam.durationMinutes} menit</strong>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-bold text-[#0F2547] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#2563EB]" />
                  Petunjuk & Tata Tertib Ujian
                </div>
                <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-100 text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                  {publicExam.instructions ||
                    '1. Berdoalah sebelum mulai mengerjakan soal.\n2. Kerjakan setiap butir soal dengan teliti dan jujur.\n3. Jawaban tersimpan otomatis setiap kali Anda memilih atau mengetik.\n4. Jangan berpindah tab atau keluar dari layar ujian selama waktu masih berjalan.'}
                </div>
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setStep('identity')}
                  className="px-4 py-3 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
                >
                  Kembali
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleStartExam()}
                  className="flex-1 inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl disabled:opacity-60"
                >
                  {busy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ArrowRight className="w-4 h-4" />
                  )}
                  {busy ? 'Membuka Ruang Ujian...' : 'Mulai Ujian Sekarang'}
                </button>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
