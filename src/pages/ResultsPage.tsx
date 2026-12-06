import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  RefreshCw,
  Save,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  RichQuestionRenderer,
  stripRichMarkup,
} from '../components/questions/RichQuestionRenderer';
import { formatUserFriendlyError } from '../firebase/errorHandler';
import {
  exportExamReportExcel,
  exportExamReportPdf,
  fetchExamQuestionAnalysis,
  runAutoGradingForExam,
  saveTeacherEssayGrade,
  type QuestionAnalysisRow,
} from '../services/gradingAndReportService';
import { QUESTION_TYPE_LABELS } from '../services/questionBankService';
import type {
  ClassRoom,
  EssayGradingDoc,
  ExamRecord,
  ExamResultDoc,
  ExamSession,
  QuestionBankItem,
  QuestionType,
  SchoolSetting,
  Subject,
} from '../types/cbt';

interface ResultsPageProps {
  exams: ExamRecord[];
  classes: ClassRoom[];
  subjects: Subject[];
  sessions: ExamSession[];
  questionBank: QuestionBankItem[];
  results: ExamResultDoc[];
  essayGradings: EssayGradingDoc[];
  schoolSetting: SchoolSetting | null;
  ownerId: string;
  actorEmail: string;
  onGoToExams: () => void;
}

export function ResultsPage({
  exams,
  classes,
  subjects,
  sessions,
  questionBank,
  results,
  essayGradings,
  schoolSetting,
  ownerId,
  actorEmail,
  onGoToExams,
}: ResultsPageProps) {
  const defaultExam = useMemo(
    () =>
      exams.find((e) => e.status === 'completed') ??
      exams.find((e) => e.status === 'active') ??
      exams[0] ??
      null,
    [exams]
  );

  const [selectedExamId, setSelectedExamId] = useState<string>(defaultExam?.id ?? '');
  const [activeTab, setActiveTab] = useState<'summary' | 'essays' | 'analysis'>('summary');

  const [gradingBusy, setGradingBusy] = useState(false);
  const [savingEssayId, setSavingEssayId] = useState<string | null>(null);
  const [essayDraftScores, setEssayDraftScores] = useState<Record<string, string>>({});
  const [essayDraftComments, setEssayDraftComments] = useState<Record<string, string>>({});

  const [analysisRows, setAnalysisRows] = useState<QuestionAnalysisRow[]>([]);
  const [loadingAnalysis, setLoadingAnalysis] = useState(false);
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

  const examResults = useMemo(() => {
    if (!activeExam) return [];
    return results
      .filter((r) => r.examId === activeExam.id)
      .sort((a, b) => b.finalGrade - a.finalGrade);
  }, [results, activeExam]);

  const examEssays = useMemo(() => {
    if (!activeExam) return [];
    return essayGradings.filter((e) => e.examId === activeExam.id);
  }, [essayGradings, activeExam]);

  const pendingEssayCount = useMemo(
    () => examEssays.filter((e) => e.status === 'BELUM DINILAI').length,
    [examEssays]
  );

  const submittedSessionsCount = useMemo(() => {
    if (!activeExam) return 0;
    return sessions.filter(
      (s) => s.examId === activeExam.id && (s.status === 'submitted' || s.status === 'expired')
    ).length;
  }, [sessions, activeExam]);

  const kpi = useMemo(() => {
    if (examResults.length === 0) {
      return { highest: 0, lowest: 0, avg: 0, passed: 0, failed: 0, passPct: 0, pendingCount: 0 };
    }
    const grades = examResults.map((r) => r.finalGrade);
    const highest = Math.max(...grades);
    const lowest = Math.min(...grades);
    const avg = grades.reduce((a, b) => a + b, 0) / grades.length;
    const completedResults = examResults.filter((r) => r.gradingStatus === 'SELESAI');
    const passed = completedResults.filter((r) => r.passedKkm).length;
    const failed = completedResults.filter((r) => !r.passedKkm).length;
    const pendingCount = examResults.filter((r) => r.gradingStatus === 'BELUM DINILAI').length;
    const passPct =
      completedResults.length > 0 ? Math.round((passed / completedResults.length) * 100) : 0;
    return { highest, lowest, avg, passed, failed, passPct, pendingCount };
  }, [examResults]);

  // Load item difficulty analysis when viewing analysis tab or switching exam
  useEffect(() => {
    if (!activeExam || activeTab !== 'analysis') return;
    let cancelled = false;
    setLoadingAnalysis(true);
    void fetchExamQuestionAnalysis(activeExam)
      .then((rows) => {
        if (!cancelled) setAnalysisRows(rows);
      })
      .catch((err) => {
        if (!cancelled) setFeedback({ type: 'error', text: formatUserFriendlyError(err) });
      })
      .finally(() => {
        if (!cancelled) setLoadingAnalysis(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeExam, activeTab, results]);

  const handleRunAutoGrading = async () => {
    if (!activeExam) return;
    setGradingBusy(true);
    setFeedback(null);
    try {
      const outcome = await runAutoGradingForExam({
        exam: activeExam,
        sessions,
        questionBank,
        existingResults: results,
        existingEssays: essayGradings,
        ownerId,
        actorEmail,
      });

      if (outcome.gradedSessions === 0) {
        setFeedback({
          type: 'error',
          text: 'Belum ada peserta yang mengumpulkan jawaban pada ujian ini.',
        });
      } else {
        setFeedback({
          type: 'success',
          text:
            outcome.pendingEssays > 0
              ? `Koreksi otomatis selesai untuk ${outcome.gradedSessions} peserta. Terdapat ${outcome.pendingEssays} jawaban uraian berstatus BELUM DINILAI — silakan nilai pada tab Koreksi Soal Uraian.`
              : `Koreksi otomatis selesai untuk ${outcome.gradedSessions} peserta. Seluruh nilai akhir dan ketuntasan telah diperbarui.`,
        });
      }
    } catch (err) {
      setFeedback({ type: 'error', text: formatUserFriendlyError(err) });
    } finally {
      setGradingBusy(false);
    }
  };

  const handleSaveEssay = async (essay: EssayGradingDoc) => {
    if (!activeExam) return;
    const rawScore = essayDraftScores[essay.id] ?? String(essay.awardedScore);
    const parsedScore = Number(rawScore);
    if (Number.isNaN(parsedScore) || parsedScore < 0 || parsedScore > essay.maxScore) {
      setFeedback({
        type: 'error',
        text: `Skor uraian harus antara 0 hingga ${essay.maxScore}.`,
      });
      return;
    }

    const comment = essayDraftComments[essay.id] ?? (essay.teacherComment || '');
    setSavingEssayId(essay.id);
    setFeedback(null);
    try {
      await saveTeacherEssayGrade({
        essay,
        awardedScore: parsedScore,
        teacherComment: comment,
      });

      // Immediately recalculate exam final grade with updated essay score
      const updatedEssays = essayGradings.map((item) =>
        item.id === essay.id
          ? {
              ...item,
              awardedScore: parsedScore,
              teacherComment: comment,
              status: 'DINILAI' as const,
            }
          : item
      );
      await runAutoGradingForExam({
        exam: activeExam,
        sessions,
        questionBank,
        existingResults: results,
        existingEssays: updatedEssays,
        ownerId,
        actorEmail,
      });

      setFeedback({
        type: 'success',
        text: `Nilai uraian ${essay.studentName} (${parsedScore}/${essay.maxScore}) tersimpan dan nilai akhir otomatis diperbarui.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: formatUserFriendlyError(err) });
    } finally {
      setSavingEssayId(null);
    }
  };

  const handleExportExcel = async () => {
    if (!activeExam) return;
    try {
      const analysis =
        analysisRows.length > 0 ? analysisRows : await fetchExamQuestionAnalysis(activeExam);
      exportExamReportExcel({
        school: schoolSetting,
        exam: activeExam,
        subject: subjectMap.get(activeExam.subjectId),
        classRoom: classMap.get(activeExam.classId),
        results: examResults,
        analysis,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: formatUserFriendlyError(err) });
    }
  };

  const handleExportPdf = () => {
    if (!activeExam) return;
    exportExamReportPdf({
      school: schoolSetting,
      exam: activeExam,
      subject: subjectMap.get(activeExam.subjectId),
      classRoom: classMap.get(activeExam.classId),
      results: examResults,
    });
  };

  if (exams.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center mx-auto">
          <BarChart3 className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h2 className="font-display font-bold text-lg text-[#0F2547]">
            Belum Ada Hasil Asesmen
          </h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Buat dan laksanakan ujian terlebih dahulu. Setelah siswa mengumpulkan jawaban, jalankan koreksi otomatis dan unduh laporan Excel maupun PDF di halaman ini.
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
      {/* Top Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-xl text-[#0F2547]">
            Hasil Asesmen, Koreksi & Laporan
          </h1>
          <p className="text-sm text-slate-500">
            Koreksi soal objektif otomatis, penilaian manual soal uraian, analisis butir soal, serta unduh laporan resmi SDN 04 Popayato Barat.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={activeExam?.id ?? ''}
            onChange={(e) => setSelectedExamId(e.target.value)}
            aria-label="Pilih Ujian"
            className="px-3.5 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25 focus:border-[#2563EB] min-w-[230px]"
          >
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.title} ({ex.examCode})
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={gradingBusy || !activeExam}
            onClick={() => void handleRunAutoGrading()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors disabled:opacity-60"
          >
            {gradingBusy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            <span>Proses Koreksi Otomatis ({submittedSessionsCount} terkumpul)</span>
          </button>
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
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Rata-rata Kelas</div>
          <div className="font-display font-bold text-2xl text-[#0F2547] mt-1.5 tabular-nums">
            {examResults.length > 0 ? kpi.avg.toFixed(1) : '—'}
          </div>
          <div className="text-xs text-slate-400 mt-0.5">KKM {activeExam?.kkm ?? 75}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Nilai Tertinggi</div>
          <div className="font-display font-bold text-2xl text-emerald-700 mt-1.5 tabular-nums">
            {examResults.length > 0 ? kpi.highest.toFixed(1) : '—'}
          </div>
          <div className="text-xs text-slate-400 mt-0.5">Skala 0–100</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Nilai Terendah</div>
          <div className="font-display font-bold text-2xl text-amber-700 mt-1.5 tabular-nums">
            {examResults.length > 0 ? kpi.lowest.toFixed(1) : '—'}
          </div>
          <div className="text-xs text-slate-400 mt-0.5">Skala 0–100</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Persentase Ketuntasan</div>
          <div className="font-display font-bold text-2xl text-[#2563EB] mt-1.5 tabular-nums">
            {examResults.length > 0 ? `${kpi.passPct}%` : '—'}
          </div>
          <div className="text-xs text-slate-400 mt-0.5">Peserta dinilai penuh</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Tuntas / Belum Tuntas</div>
          <div className="font-display font-bold text-2xl text-slate-900 mt-1.5 tabular-nums">
            <span className="text-emerald-700">{kpi.passed}</span>
            <span className="text-slate-300 mx-1">/</span>
            <span className="text-red-600">{kpi.failed}</span>
          </div>
          <div className="text-xs text-slate-400 mt-0.5">Peserta didik</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Uraian Pending</div>
          <div className="font-display font-bold text-2xl text-amber-700 mt-1.5 tabular-nums">
            {pendingEssayCount}
          </div>
          <div className="text-xs text-slate-400 mt-0.5">Menunggu nilai guru</div>
        </div>
      </div>

      {/* Tabs & Export Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-0.5">
        <div className="flex items-center gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('summary')}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 whitespace-nowrap transition-colors ${
              activeTab === 'summary'
                ? 'border-[#2563EB] text-[#0F2547]'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            Rekap Nilai Kelas ({examResults.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('essays')}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 whitespace-nowrap transition-colors flex items-center gap-2 ${
              activeTab === 'essays'
                ? 'border-[#2563EB] text-[#0F2547]'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <span>Koreksi Soal Uraian ({examEssays.length})</span>
            {pendingEssayCount > 0 && (
              <span className="px-1.5 py-0.5 text-[11px] font-bold bg-amber-100 text-amber-800 rounded">
                {pendingEssayCount} belum dinilai
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('analysis')}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 whitespace-nowrap transition-colors ${
              activeTab === 'analysis'
                ? 'border-[#2563EB] text-[#0F2547]'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            Analisis Butir Soal
          </button>
        </div>

        <div className="flex items-center gap-2 pb-2 sm:pb-0">
          <button
            type="button"
            disabled={examResults.length === 0}
            onClick={() => void handleExportExcel()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg disabled:opacity-50"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Unduh Excel (.xlsx)
          </button>
          <button
            type="button"
            disabled={examResults.length === 0}
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F2547] bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg disabled:opacity-50"
          >
            <FileText className="w-3.5 h-3.5 text-[#2563EB]" />
            Unduh PDF (.pdf)
          </button>
        </div>
      </div>

      {/* TAB 1: Rekap Nilai Kelas */}
      {activeTab === 'summary' && (
        <div className="space-y-6">
          {examResults.length > 0 && activeExam && (
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-display font-semibold text-sm text-[#0F2547]">
                    Distribusi Nilai Peserta Didik — {activeExam.title}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Garis putus-putus menunjukkan batas KKM ({activeExam.kkm}).
                  </p>
                </div>
                <Download className="w-4 h-4 text-slate-400" />
              </div>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={examResults.map((r) => ({
                      name: r.studentName.split(' ').slice(0, 2).join(' '),
                      nilai: r.finalGrade,
                      passed: r.passedKkm,
                      pending: r.gradingStatus === 'BELUM DINILAI',
                    }))}
                    margin={{ top: 10, right: 16, left: -16, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={{ stroke: '#CBD5E1' }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '8px',
                        border: '1px solid #E2E8F0',
                        fontSize: '12px',
                      }}
                    />
                    <ReferenceLine
                      y={activeExam.kkm}
                      stroke="#D97706"
                      strokeDasharray="4 4"
                      label={{
                        value: `KKM ${activeExam.kkm}`,
                        position: 'insideTopRight',
                        fill: '#B45309',
                        fontSize: 11,
                      }}
                    />
                    <Bar dataKey="nilai" name="Nilai Akhir" radius={[6, 6, 0, 0]} maxBarSize={42}>
                      {examResults.map((r) => (
                        <Cell
                          key={r.id}
                          fill={
                            r.gradingStatus === 'BELUM DINILAI'
                              ? '#F59E0B'
                              : r.passedKkm
                              ? '#16A34A'
                              : '#DC2626'
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Peringkat</th>
                    <th className="px-4 py-3">Nama Peserta Didik</th>
                    <th className="px-4 py-3">Skor</th>
                    <th className="px-4 py-3">Nilai Akhir</th>
                    <th className="px-4 py-3">Benar / Salah / Kosong</th>
                    <th className="px-4 py-3">Status Koreksi</th>
                    <th className="px-4 py-3">Ketuntasan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {examResults.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                        Belum ada data nilai untuk ujian ini. Klik tombol{' '}
                        <strong>Proses Koreksi Otomatis</strong> di atas setelah siswa mengumpulkan jawaban.
                      </td>
                    </tr>
                  ) : (
                    examResults.map((res, idx) => (
                      <tr key={res.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-semibold text-slate-500 tabular-nums">
                          #{idx + 1}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {res.studentName}
                        </td>
                        <td className="px-4 py-3 text-slate-600 tabular-nums">
                          {res.totalScore} / {res.maxScore}
                        </td>
                        <td className="px-4 py-3 font-display font-bold text-base text-[#0F2547] tabular-nums">
                          {res.finalGrade.toFixed(1)}
                        </td>
                        <td className="px-4 py-3 text-xs tabular-nums">
                          <span className="text-emerald-700 font-semibold">{res.correctCount} B</span>
                          <span className="text-slate-300 mx-1.5">/</span>
                          <span className="text-red-600 font-semibold">{res.wrongCount} S</span>
                          <span className="text-slate-300 mx-1.5">/</span>
                          <span className="text-slate-500">{res.unansweredCount} K</span>
                        </td>
                        <td className="px-4 py-3">
                          {res.gradingStatus === 'BELUM DINILAI' ? (
                            <span className="inline-block px-2 py-0.5 text-xs font-semibold rounded border bg-amber-50 text-amber-800 border-amber-200">
                              BELUM DINILAI ({res.essayPendingCount} uraian)
                            </span>
                          ) : (
                            <span className="inline-block px-2 py-0.5 text-xs font-semibold rounded border bg-emerald-50 text-emerald-700 border-emerald-200">
                              SELESAI
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {res.gradingStatus === 'BELUM DINILAI' ? (
                            <span className="text-xs text-amber-700 font-medium">
                              Menunggu Koreksi Uraian
                            </span>
                          ) : res.passedKkm ? (
                            <span className="inline-block px-2 py-0.5 text-xs font-semibold rounded border bg-emerald-50 text-emerald-700 border-emerald-200">
                              Tuntas
                            </span>
                          ) : (
                            <span className="inline-block px-2 py-0.5 text-xs font-semibold rounded border bg-red-50 text-red-700 border-red-200">
                              Belum Tuntas
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Koreksi Manual Soal Uraian */}
      {activeTab === 'essays' && (
        <div className="space-y-4">
          {examEssays.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
              <ClipboardCheck className="w-8 h-8 text-emerald-600 mx-auto" />
              <div className="font-semibold text-slate-800">
                Tidak Ada Jawaban Uraian yang Perlu Dinilai
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Ujian ini tidak memiliki soal uraian atau proses koreksi otomatis belum dijalankan.
              </p>
            </div>
          ) : (
            examEssays.map((essay) => {
              const scoreVal = essayDraftScores[essay.id] ?? String(essay.awardedScore);
              const commentVal = essayDraftComments[essay.id] ?? (essay.teacherComment || '');
              return (
                <div
                  key={essay.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="font-semibold text-sm text-[#0F2547]">
                        {essay.studentName}
                      </span>
                      <span
                        className={`px-2 py-0.5 text-xs font-semibold rounded border ${
                          essay.status === 'BELUM DINILAI'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {essay.status}
                      </span>
                    </div>
                    <span className="text-xs text-slate-500 tabular-nums">
                      Skor Maksimal: <strong>{essay.maxScore}</strong>
                    </span>
                  </div>

                  <div className="space-y-2 text-sm">
                    <div>
                      <div className="text-xs font-semibold text-slate-500 mb-1">Pertanyaan:</div>
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-800">
                        <RichQuestionRenderer text={essay.questionText} />
                      </div>
                    </div>

                    <div>
                      <div className="text-xs font-semibold text-slate-500 mb-1">Jawaban Peserta Didik:</div>
                      <div className="p-3 rounded-lg bg-blue-50/60 border border-blue-100 text-slate-900 whitespace-pre-wrap min-h-[60px]">
                        {essay.studentResponse.trim() ? (
                          essay.studentResponse
                        ) : (
                          <span className="italic text-slate-400">(Peserta tidak mengisi jawaban)</span>
                        )}
                      </div>
                    </div>

                    {essay.rubric && (
                      <div className="text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-2 border border-slate-200">
                        <strong className="text-slate-700">Rubrik Penilaian: </strong>
                        {essay.rubric}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-2 border-t border-slate-100 items-end">
                    <div className="sm:col-span-3">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Skor Guru (0 – {essay.maxScore})
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={essay.maxScore}
                        step={0.5}
                        value={scoreVal}
                        onChange={(e) =>
                          setEssayDraftScores((prev) => ({ ...prev, [essay.id]: e.target.value }))
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25 focus:border-[#2563EB] tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-6">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Catatan / Umpan Balik Guru (Opsional)
                      </label>
                      <input
                        type="text"
                        value={commentVal}
                        placeholder="Contoh: Langkah penjelasan sudah tepat, perlu lengkapi satuan."
                        onChange={(e) =>
                          setEssayDraftComments((prev) => ({ ...prev, [essay.id]: e.target.value }))
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25 focus:border-[#2563EB]"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <button
                        type="button"
                        disabled={savingEssayId === essay.id}
                        onClick={() => void handleSaveEssay(essay)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg disabled:opacity-60"
                      >
                        {savingEssayId === essay.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Save className="w-4 h-4" />
                        )}
                        Simpan Nilai
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: Analisis Butir Soal */}
      {activeTab === 'analysis' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {loadingAnalysis ? (
            <div className="p-10 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#2563EB]" />
              Memuat analisis butir soal...
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">No</th>
                    <th className="px-4 py-3">Cuplikan Butir Soal</th>
                    <th className="px-4 py-3">Bentuk Soal</th>
                    <th className="px-4 py-3">Penjawab</th>
                    <th className="px-4 py-3">% Benar</th>
                    <th className="px-4 py-3">% Salah</th>
                    <th className="px-4 py-3">Tingkat Kesulitan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analysisRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                        Belum ada butir soal atau jawaban terkoreksi untuk dianalisis.
                      </td>
                    </tr>
                  ) : (
                    analysisRows.map((row) => (
                      <tr key={row.questionId} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-semibold text-slate-500 tabular-nums">
                          {row.orderIndex}
                        </td>
                        <td className="px-4 py-3 text-slate-800 max-w-md">
                          <div className="line-clamp-2">{stripRichMarkup(row.questionText)}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                          {QUESTION_TYPE_LABELS[row.questionType as QuestionType] || row.questionType}
                        </td>
                        <td className="px-4 py-3 text-slate-700 tabular-nums">
                          {row.totalResponses}
                        </td>
                        <td className="px-4 py-3 text-emerald-700 font-semibold tabular-nums">
                          {row.questionType === 'essay' ? '—' : `${row.correctPct}% (${row.correctCount})`}
                        </td>
                        <td className="px-4 py-3 text-red-600 font-semibold tabular-nums">
                          {row.questionType === 'essay' ? '—' : `${row.wrongPct}% (${row.wrongCount})`}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-block px-2 py-0.5 text-xs font-semibold rounded border ${
                              row.difficulty === 'Mudah'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : row.difficulty === 'Sukar'
                                ? 'bg-red-50 text-red-700 border-red-200'
                                : row.difficulty === 'Uraian'
                                ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {row.difficulty}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
