import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Pause,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { formatUserFriendlyError } from '../firebase/errorHandler';
import {
  createExamWithQuestions,
  deleteExam,
  generateExamCode,
  updateExamStatus,
} from '../services/examService';
import { QUESTION_TYPE_LABELS } from '../services/questionBankService';
import type {
  ClassRoom,
  ExamRecord,
  QuestionBankItem,
  SchoolSetting,
  SemesterValue,
  Student,
  Subject,
} from '../types/cbt';

interface ExamsPageProps {
  exams: ExamRecord[];
  classes: ClassRoom[];
  subjects: Subject[];
  students: Student[];
  questionBank: QuestionBankItem[];
  schoolSetting: SchoolSetting | null;
  ownerId: string;
  actorEmail: string;
  onOpenMonitoring: () => void;
}

export function ExamsPage({
  exams,
  classes,
  subjects,
  students,
  questionBank,
  schoolSetting,
  ownerId,
  actorEmail,
  onOpenMonitoring,
}: ExamsPageProps) {
  const [showModal, setShowModal] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Create Exam Form State
  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? '');
  const [classId, setClassId] = useState(classes[0]?.id ?? '');
  const [semester, setSemester] = useState<SemesterValue>(schoolSetting?.activeSemester || '1');
  const [academicYear, setAcademicYear] = useState(schoolSetting?.academicYear || '2026/2027');
  const [examCode, setExamCode] = useState('');
  const [mode, setMode] = useState<'instant' | 'scheduled'>('instant');
  const [examDate, setExamDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTimeText, setStartTimeText] = useState('08:00');
  const [endTimeText, setEndTimeText] = useState('09:30');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [kkm, setKkm] = useState(schoolSetting?.defaultKkm ?? 75);
  const [instructions, setInstructions] = useState(
    'Bacalah setiap soal dengan teliti sebelum menjawab. Jawaban tersimpan otomatis. Jangan meninggalkan halaman ujian selama mengerjakan.'
  );
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [requirePin, setRequirePin] = useState(true);
  const [singleActiveSession, setSingleActiveSession] = useState(true);
  const [maxViolations, setMaxViolations] = useState(3);
  const [publishResults, setPublishResults] = useState(false);
  const [activateImmediately, setActivateImmediately] = useState(true);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const classMap = new Map(classes.map((c) => [c.id, c]));

  const openCreateModal = () => {
    const firstSubject = subjects[0];
    const firstClass = classes[0];
    setTitle('');
    setSubjectId(firstSubject?.id ?? '');
    setClassId(firstClass?.id ?? '');
    setSemester(schoolSetting?.activeSemester || '1');
    setAcademicYear(schoolSetting?.academicYear || '2026/2027');
    setExamCode(generateExamCode(firstSubject?.code || 'CBT'));
    setMode('instant');
    setDurationMinutes(60);
    setKkm(firstSubject?.kkm ?? schoolSetting?.defaultKkm ?? 75);
    setActivateImmediately(true);

    const matchingQuestions = questionBank
      .filter((q) => (!firstSubject || q.subjectId === firstSubject.id) && q.status !== 'archived')
      .map((q) => q.id);
    setSelectedQuestionIds(matchingQuestions);
    setErrorMsg(null);
    setShowModal(true);
  };

  const availableQuestions = questionBank.filter(
    (q) => (!subjectId || q.subjectId === subjectId) && q.status !== 'archived'
  );

  const toggleQuestion = (id: string) => {
    setSelectedQuestionIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    const subject = subjectMap.get(subjectId);
    const classRoom = classMap.get(classId);
    if (!subject || !classRoom) {
      setErrorMsg('Pilih Mata Pelajaran dan Kelas yang valid.');
      return;
    }
    const chosenQuestions = questionBank.filter((q) => selectedQuestionIds.includes(q.id));
    if (chosenQuestions.length === 0) {
      setErrorMsg('Pilih minimal 1 butir soal dari Bank Soal untuk ujian ini.');
      return;
    }
    const classStudents = students.filter((s) => s.classId === classRoom.id && s.status === 'active');

    setSubmitting(true);
    setErrorMsg(null);
    try {
      await createExamWithQuestions({
        title,
        subject,
        classRoom,
        semester,
        academicYear,
        examCode,
        mode,
        status: activateImmediately ? 'active' : 'draft',
        examDate,
        startTimeText,
        endTimeText,
        durationMinutes,
        kkm,
        instructions,
        shuffleQuestions,
        shuffleOptions,
        requirePin,
        singleActiveSession,
        maxAttempts: 1,
        maxViolations,
        publishResults,
        selectedQuestions: chosenQuestions,
        classStudents,
        schoolName: schoolSetting?.schoolName || 'SDN 04 POPAYATO BARAT',
        ownerId,
        actorEmail,
      });
      setShowModal(false);
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (
    exam: ExamRecord,
    nextStatus: 'draft' | 'active' | 'completed'
  ) => {
    setErrorMsg(null);
    try {
      await updateExamStatus(exam, nextStatus);
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err));
    }
  };

  const handleDeleteExam = async (exam: ExamRecord) => {
    setErrorMsg(null);
    try {
      await deleteExam(exam);
      setConfirmDeleteId(null);
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-xl text-[#0F2547]">Manajemen Ujian Digital</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Buat paket ujian dari Bank Soal, hasilkan kode ujian unik, atur pengacakan, PIN peserta, dan proteksi sesi tunggal.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          disabled={questionBank.length === 0 || classes.length === 0 || subjects.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          Buat Ujian Baru
        </button>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {exams.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="text-sm font-medium text-slate-800">Belum ada ujian yang dibuat</p>
          <p className="text-xs text-slate-500 mt-1 mb-5">
            {questionBank.length === 0
              ? 'Tambahkan soal ke Bank Soal (melalui Import Word AI atau manual) terlebih dahulu sebelum membuat ujian.'
              : 'Klik tombol Buat Ujian Baru untuk memilih soal dan menghasilkan Kode Ujian untuk siswa.'}
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            disabled={questionBank.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Buat Ujian Pertama
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {exams.map((exam) => {
            const subj = subjectMap.get(exam.subjectId);
            const cls = classMap.get(exam.classId);
            return (
              <div
                key={exam.id}
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="font-display font-bold text-base text-[#0F2547]">
                        {exam.title}
                      </h2>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {subj?.name || '-'} · {cls?.name || '-'} · Semester {exam.semester} ({exam.academicYear})
                      </div>
                    </div>
                    <span
                      className={`text-xs font-semibold whitespace-nowrap ${
                        exam.status === 'active'
                          ? 'text-emerald-700'
                          : exam.status === 'completed'
                          ? 'text-blue-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {exam.status === 'active'
                        ? 'Aktif'
                        : exam.status === 'completed'
                        ? 'Selesai'
                        : 'Draf / Nonaktif'}
                    </span>
                  </div>

                  {/* Unique Exam Code Box */}
                  <div className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                    <div>
                      <div className="text-[11px] font-medium text-slate-500">Kode Akses Ujian Siswa</div>
                      <div className="font-mono font-bold text-lg tracking-wider text-[#0F2547] tabular-nums">
                        {exam.examCode}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyCode(exam.examCode)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#2563EB] bg-white border border-slate-200 hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap"
                    >
                      {copiedCode === exam.examCode ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" /> Disalin
                        </>
                      ) : (
                        <>
                          <ClipboardCopy className="w-3.5 h-3.5" /> Salin Kode
                        </>
                      )}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-3 text-xs text-slate-600 tabular-nums">
                    <div>
                      <div className="text-slate-400">Durasi</div>
                      <div className="font-semibold text-slate-800">{exam.durationMinutes} menit</div>
                    </div>
                    <div>
                      <div className="text-slate-400">Jumlah Soal</div>
                      <div className="font-semibold text-slate-800">{exam.questionCount} butir</div>
                    </div>
                    <div>
                      <div className="text-slate-400">KKM / Skor Maks</div>
                      <div className="font-semibold text-slate-800">
                        {exam.kkm} / {exam.maxScore}
                      </div>
                    </div>
                  </div>

                  <div className="text-xs text-slate-500">
                    {exam.requirePin ? 'Wajib PIN' : 'Tanpa PIN'} ·{' '}
                    {exam.singleActiveSession ? 'Sesi Tunggal' : 'Multi-sesi'} ·{' '}
                    {exam.shuffleQuestions ? 'Soal Diacak' : 'Urut'} · Maks Pelanggaran{' '}
                    {exam.maxViolations ?? 3}×
                  </div>
                </div>

                {/* Controls */}
                <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {exam.status !== 'active' && exam.status !== 'completed' && (
                      <button
                        type="button"
                        onClick={() => void handleStatusChange(exam, 'active')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                      >
                        <Play className="w-3.5 h-3.5" /> Aktifkan
                      </button>
                    )}
                    {exam.status === 'active' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleStatusChange(exam, 'draft')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg"
                        >
                          <Pause className="w-3.5 h-3.5" /> Nonaktifkan
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleStatusChange(exam, 'completed')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Selesaikan
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={onOpenMonitoring}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
                    >
                      Pantau Peserta
                    </button>
                  </div>

                  {confirmDeleteId === exam.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleDeleteExam(exam)}
                        className="p-1.5 rounded-md text-white bg-red-600 hover:bg-red-700"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="p-1.5 rounded-md text-slate-600 bg-slate-100"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(exam.id)}
                      className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50"
                      title="Hapus ujian"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Exam Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display font-semibold text-base text-[#0F2547]">
                Buat Ujian Digital Baru
              </h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateExam} className="p-6 overflow-y-auto space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nama Ujian
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Contoh: Sumatif Tengah Semester Matematika Kelas V"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Mata Pelajaran
                  </label>
                  <select
                    required
                    value={subjectId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSubjectId(nextId);
                      const subj = subjectMap.get(nextId);
                      if (subj) {
                        setKkm(subj.kkm);
                        setExamCode(generateExamCode(subj.code));
                      }
                      setSelectedQuestionIds(
                        questionBank
                          .filter((q) => q.subjectId === nextId && q.status !== 'archived')
                          .map((q) => q.id)
                      );
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kelas</label>
                  <select
                    required
                    value={classId}
                    onChange={(e) => setClassId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({students.filter((s) => s.classId === c.id && s.status === 'active').length} siswa aktif)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kode Ujian Unik
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      required
                      value={examCode}
                      onChange={(e) => setExamCode(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setExamCode(generateExamCode(subjectMap.get(subjectId)?.code || 'CBT'))
                      }
                      className="px-3 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-lg shrink-0"
                    >
                      Acak
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Durasi (Menit)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={480}
                      required
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">KKM</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      required
                      value={kkm}
                      onChange={(e) => setKkm(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Mode Ujian</label>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as 'instant' | 'scheduled')}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="instant">Ujian Langsung</option>
                    <option value="scheduled">Ujian Terjadwal</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Ujian
                  </label>
                  <input
                    type="date"
                    value={examDate}
                    onChange={(e) => setExamDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                {mode === 'scheduled' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Jam Mulai
                      </label>
                      <input
                        type="time"
                        value={startTimeText}
                        onChange={(e) => setStartTimeText(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Jam Berakhir
                      </label>
                      <input
                        type="time"
                        value={endTimeText}
                        onChange={(e) => setEndTimeText(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                  </>
                )}
              </div>

              {/* Security & Exam Rules */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-700">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={shuffleQuestions}
                    onChange={(e) => setShuffleQuestions(e.target.checked)}
                  />
                  <span>Acak urutan soal</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={shuffleOptions}
                    onChange={(e) => setShuffleOptions(e.target.checked)}
                  />
                  <span>Acak pilihan jawaban</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={requirePin}
                    onChange={(e) => setRequirePin(e.target.checked)}
                  />
                  <span>Wajib PIN peserta (terenkripsi SHA-256)</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={singleActiveSession}
                    onChange={(e) => setSingleActiveSession(e.target.checked)}
                  />
                  <span>Batasi 1 sesi aktif per siswa</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={activateImmediately}
                    onChange={(e) => setActivateImmediately(e.target.checked)}
                  />
                  <span>Langsung aktifkan kode ujian</span>
                </label>
                <div className="inline-flex items-center gap-2">
                  <span>Ambang pelanggaran:</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={maxViolations}
                    onChange={(e) => setMaxViolations(Number(e.target.value))}
                    className="w-14 px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                  />
                  <span>kali</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Petunjuk Pengerjaan Siswa
                </label>
                <textarea
                  rows={2}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              {/* Select Questions from Bank Soal */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-800">
                    Pilih Soal dari Bank Soal ({selectedQuestionIds.length} / {availableQuestions.length} dipilih)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedQuestionIds(
                        selectedQuestionIds.length === availableQuestions.length
                          ? []
                          : availableQuestions.map((q) => q.id)
                      )
                    }
                    className="text-xs font-medium text-[#2563EB] hover:underline"
                  >
                    {selectedQuestionIds.length === availableQuestions.length
                      ? 'Kosongkan Pilihan'
                      : 'Pilih Semua'}
                  </button>
                </div>
                <div className="border border-slate-200 rounded-lg max-h-52 overflow-y-auto divide-y divide-slate-100">
                  {availableQuestions.length === 0 ? (
                    <div className="p-4 text-xs text-slate-500 text-center">
                      Belum ada soal pada mata pelajaran ini di Bank Soal.
                    </div>
                  ) : (
                    availableQuestions.map((q) => (
                      <label
                        key={q.id}
                        className="flex items-start gap-2.5 p-3 hover:bg-slate-50 cursor-pointer text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={selectedQuestionIds.includes(q.id)}
                          onChange={() => toggleQuestion(q.id)}
                          className="mt-0.5"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-slate-900 line-clamp-2">
                            {q.questionText}
                          </div>
                          <div className="text-slate-500 mt-0.5">
                            {QUESTION_TYPE_LABELS[q.questionType]} · Bobot {q.weight}
                          </div>
                        </div>
                      </label>
                    ))
                  )}
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting || selectedQuestionIds.length === 0}
                  className="px-5 py-2 text-sm font-semibold text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg disabled:opacity-50"
                >
                  {submitting ? 'Membuat Ujian...' : 'Simpan & Hasilkan Kode Ujian'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
