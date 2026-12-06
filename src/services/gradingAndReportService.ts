import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import { handleFirestoreError, OperationType } from '../firebase/errorHandler';
import type {
  ClassRoom,
  EssayGradingDoc,
  ExamQuestionItem,
  ExamRecord,
  ExamResultDoc,
  ExamSession,
  QuestionBankItem,
  SchoolSetting,
  StudentAnswerDoc,
  Subject,
} from '../types/cbt';
import { recordAuditLog } from './cbtService';

export function subscribeResults(
  ownerUid: string,
  isAdmin: boolean,
  onData: (results: ExamResultDoc[]) => void
): Unsubscribe {
  const colRef = collection(db, 'results');
  const q = isAdmin
    ? query(colRef, limit(500))
    : query(colRef, where('ownerId', '==', ownerUid), limit(500));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as ExamResultDoc)
        .sort((a, b) => b.finalGrade - a.finalGrade);
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'results');
    }
  );
}

export function subscribeEssayGradings(
  ownerUid: string,
  isAdmin: boolean,
  onData: (items: EssayGradingDoc[]) => void
): Unsubscribe {
  const colRef = collection(db, 'essayGradings');
  const q = isAdmin
    ? query(colRef, limit(500))
    : query(colRef, where('ownerId', '==', ownerUid), limit(500));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as EssayGradingDoc)
        .sort((a, b) => (a.status === 'BELUM DINILAI' ? -1 : 1) - (b.status === 'BELUM DINILAI' ? -1 : 1));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'essayGradings');
    }
  );
}

// =========================================================================
// OBJECTIVE AUTO-GRADING ENGINE (Runs strictly in Teacher/Admin context)
// =========================================================================
function scoreObjectiveAnswer(
  qb: QuestionBankItem,
  rawResponse: string
): { score: number; isCorrect: boolean; answered: boolean } {
  const trimmed = (rawResponse || '').trim();
  if (!trimmed) {
    return { score: 0, isCorrect: false, answered: false };
  }

  const weight = Number(qb.weight) || 1;

  if (qb.questionType === 'multiple_choice') {
    const expected = (qb.answerKey.correctOptionId || '').trim().toUpperCase();
    const actual = trimmed.toUpperCase();
    const ok = expected.length > 0 && expected !== 'BELUM TERIDENTIFIKASI' && actual === expected;
    return { score: ok ? weight : 0, isCorrect: ok, answered: true };
  }

  if (qb.questionType === 'complex_multiple_choice') {
    let selected: string[] = [];
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) selected = parsed.map((s) => String(s).trim().toUpperCase());
    } catch {
      selected = trimmed.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
    }
    if (selected.length === 0) return { score: 0, isCorrect: false, answered: false };

    const expectedSet = new Set(
      (qb.answerKey.correctOptionIds || []).map((s) => s.trim().toUpperCase())
    );
    if (expectedSet.size === 0) return { score: 0, isCorrect: false, answered: true };

    const selectedSet = new Set(selected);
    let correctHits = 0;
    let wrongHits = 0;
    selectedSet.forEach((opt) => {
      if (expectedSet.has(opt)) correctHits += 1;
      else wrongHits += 1;
    });

    const exactMatch = correctHits === expectedSet.size && wrongHits === 0;
    if (qb.answerKey.complexScoringMode === 'full') {
      return { score: exactMatch ? weight : 0, isCorrect: exactMatch, answered: true };
    }

    const ratio = Math.max(0, (correctHits - wrongHits) / expectedSet.size);
    const partialScore = Math.round(ratio * weight * 100) / 100;
    return { score: partialScore, isCorrect: exactMatch, answered: true };
  }

  if (qb.questionType === 'matching') {
    let studentMap: Record<string, string> = {};
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') studentMap = parsed as Record<string, string>;
    } catch {
      return { score: 0, isCorrect: false, answered: false };
    }
    const pairs = qb.answerKey.matchingPairs || [];
    if (pairs.length === 0) return { score: 0, isCorrect: false, answered: true };

    const answeredEntries = Object.values(studentMap).filter((v) => String(v || '').trim().length > 0);
    if (answeredEntries.length === 0) return { score: 0, isCorrect: false, answered: false };

    let matched = 0;
    pairs.forEach((pair, idx) => {
      const leftKey = pair.id || `L${idx + 1}`;
      const chosenRight = (studentMap[leftKey] || '').trim().toLowerCase();
      if (chosenRight && chosenRight === pair.right.trim().toLowerCase()) {
        matched += 1;
      }
    });

    const ratio = matched / pairs.length;
    const score = Math.round(ratio * weight * 100) / 100;
    return { score, isCorrect: matched === pairs.length, answered: true };
  }

  if (qb.questionType === 'short_answer') {
    const accepted = qb.answerKey.acceptedAnswers || [];
    if (accepted.length === 0) return { score: 0, isCorrect: false, answered: true };
    const caseSensitive = Boolean(qb.answerKey.caseSensitive);
    const trimSpaces = qb.answerKey.trimSpaces !== false;

    const normalize = (s: string) => {
      let out = trimSpaces ? s.trim().replace(/\s+/g, ' ') : s;
      if (!caseSensitive) out = out.toLowerCase();
      return out;
    };

    const actual = normalize(rawResponse);
    const ok = accepted.some((ans) => normalize(ans) === actual);
    return { score: ok ? weight : 0, isCorrect: ok, answered: true };
  }

  return { score: 0, isCorrect: false, answered: true };
}

export async function runAutoGradingForExam(params: {
  exam: ExamRecord;
  sessions: ExamSession[];
  questionBank: QuestionBankItem[];
  existingResults: ExamResultDoc[];
  existingEssays: EssayGradingDoc[];
  ownerId: string;
  actorEmail: string;
}): Promise<{ gradedSessions: number; pendingEssays: number }> {
  const { exam, sessions, questionBank, existingResults, existingEssays, ownerId, actorEmail } =
    params;

  const targetSessions = sessions.filter(
    (s) => s.examId === exam.id && (s.status === 'submitted' || s.status === 'expired')
  );
  if (targetSessions.length === 0) {
    return { gradedSessions: 0, pendingEssays: 0 };
  }

  const qbById = new Map(questionBank.map((q) => [q.id, q]));
  const resultBySessionId = new Map(existingResults.map((r) => [r.sessionId, r]));
  const essayByAnswerId = new Map(existingEssays.map((e) => [e.answerId, e]));

  // Load sanitized examQuestions and all submitted answers for this exam
  const [eqSnap, ansSnap] = await Promise.all([
    getDocs(query(collection(db, 'examQuestions'), where('examId', '==', exam.id), limit(200))),
    getDocs(query(collection(db, 'answers'), where('examId', '==', exam.id), limit(2000))),
  ]);

  const examQuestions = eqSnap.docs.map((d) => d.data() as ExamQuestionItem);
  const allAnswers = ansSnap.docs.map((d) => d.data() as StudentAnswerDoc);
  const answersBySession = new Map<string, Map<string, StudentAnswerDoc>>();

  for (const a of allAnswers) {
    if (!answersBySession.has(a.sessionId)) {
      answersBySession.set(a.sessionId, new Map());
    }
    answersBySession.get(a.sessionId)!.set(a.examQuestionId, a);
  }

  let gradedSessions = 0;
  let pendingEssaysTotal = 0;

  for (const sess of targetSessions) {
    const sessAnswers = answersBySession.get(sess.id) ?? new Map<string, StudentAnswerDoc>();
    const batch = writeBatch(db);

    let totalScore = 0;
    let maxScore = 0;
    let correctCount = 0;
    let wrongCount = 0;
    let unansweredCount = 0;
    let essayPendingCount = 0;

    for (const eq of examQuestions) {
      const qb = qbById.get(eq.questionBankId);
      const weight = Number(eq.weight) || Number(qb?.weight) || 1;
      maxScore += weight;

      const ansDoc = sessAnswers.get(eq.id);
      const responseText = ansDoc?.responseText || '';

      if (eq.questionType === 'essay') {
        const answerId = ansDoc?.id || `ans_${sess.id}_${eq.id}`.slice(0, 128);
        const existingEssay = essayByAnswerId.get(answerId);
        if (existingEssay && existingEssay.status === 'DINILAI') {
          totalScore += Number(existingEssay.awardedScore) || 0;
        } else {
          // NEVER mark ungraded essay as wrong!
          essayPendingCount += 1;
          pendingEssaysTotal += 1;
          if (!existingEssay) {
            const gradingId = `ess_${sess.id}_${eq.id}`.slice(0, 128);
            batch.set(doc(db, 'essayGradings', gradingId), {
              id: gradingId,
              answerId,
              examId: exam.id,
              studentId: sess.studentId,
              studentName: sess.studentName,
              examQuestionId: eq.id,
              questionBankId: eq.questionBankId,
              questionText: eq.questionText.slice(0, 5000),
              studentResponse: responseText.slice(0, 5000),
              rubric: (qb?.rubric || qb?.answerKey.rubricCriteria || 'Gunakan penilaian guru sesuai kriteria materi.').slice(0, 3000),
              maxScore: weight,
              awardedScore: 0,
              teacherComment: '',
              status: 'BELUM DINILAI',
              ownerId,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      } else if (qb) {
        const evalRes = scoreObjectiveAnswer(qb, responseText);
        totalScore += evalRes.score;
        if (!evalRes.answered) {
          unansweredCount += 1;
        } else if (evalRes.isCorrect) {
          correctCount += 1;
        } else {
          wrongCount += 1;
        }

        if (ansDoc) {
          batch.update(doc(db, 'answers', ansDoc.id), {
            gradingStatus: 'auto_graded',
            scoreAwarded: evalRes.score,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    const safeMax = Math.max(1, maxScore);
    const finalGrade = Math.min(100, Math.round((totalScore / safeMax) * 100 * 100) / 100);
    const passedKkm = finalGrade >= (Number(exam.kkm) || 75);
    const gradingStatus = essayPendingCount > 0 ? 'BELUM DINILAI' : 'SELESAI';

    const resultId = `res_${exam.id}_${sess.studentId}`.slice(0, 128);
    const prevResult = resultBySessionId.get(sess.id);

    if (prevResult) {
      batch.update(doc(db, 'results', prevResult.id), {
        totalScore: Math.round(totalScore * 100) / 100,
        maxScore: safeMax,
        finalGrade,
        correctCount,
        wrongCount,
        unansweredCount,
        essayPendingCount,
        passedKkm,
        gradingStatus,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(db, 'results', resultId), {
        id: resultId,
        examId: exam.id,
        sessionId: sess.id,
        studentId: sess.studentId,
        studentName: sess.studentName,
        classId: exam.classId,
        subjectId: exam.subjectId,
        totalScore: Math.round(totalScore * 100) / 100,
        maxScore: safeMax,
        finalGrade,
        correctCount,
        wrongCount,
        unansweredCount,
        essayPendingCount,
        passedKkm,
        gradingStatus,
        teacherComment: '',
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      gradedSessions += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `results/${resultId}`);
    }
  }

  await recordAuditLog({
    actorUid: ownerId,
    actorEmail,
    action: 'AUTO_GRADE_EXAM',
    targetCollection: 'results',
    targetId: exam.id,
    summary: `Menjalankan koreksi otomatis untuk ujian "${exam.title}": ${gradedSessions} peserta diproses.`,
  });

  return { gradedSessions, pendingEssays: pendingEssaysTotal };
}

export async function saveTeacherEssayGrade(params: {
  essay: EssayGradingDoc;
  awardedScore: number;
  teacherComment: string;
}): Promise<void> {
  const { essay, awardedScore, teacherComment } = params;
  const clampedScore = Math.max(0, Math.min(essay.maxScore, Number(awardedScore) || 0));

  try {
    await updateDoc(doc(db, 'essayGradings', essay.id), {
      awardedScore: clampedScore,
      teacherComment: teacherComment.trim().slice(0, 1000),
      status: 'DINILAI',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `essayGradings/${essay.id}`);
  }
}

export interface QuestionAnalysisRow {
  orderIndex: number;
  questionId: string;
  questionText: string;
  questionType: string;
  totalResponses: number;
  correctCount: number;
  wrongCount: number;
  correctPct: number;
  wrongPct: number;
  difficulty: 'Mudah' | 'Sedang' | 'Sukar' | 'Uraian';
}

export async function fetchExamQuestionAnalysis(
  exam: ExamRecord
): Promise<QuestionAnalysisRow[]> {
  const [eqSnap, ansSnap] = await Promise.all([
    getDocs(query(collection(db, 'examQuestions'), where('examId', '==', exam.id), limit(200))),
    getDocs(query(collection(db, 'answers'), where('examId', '==', exam.id), limit(2000))),
  ]);

  const examQuestions = eqSnap.docs
    .map((d) => d.data() as ExamQuestionItem)
    .sort((a, b) => a.orderIndex - b.orderIndex);
  const answers = ansSnap.docs.map((d) => d.data() as StudentAnswerDoc);

  return examQuestions.map((eq) => {
    const qAnswers = answers.filter((a) => a.examQuestionId === eq.id);
    const total = qAnswers.length;
    const correct = qAnswers.filter((a) => a.scoreAwarded >= eq.weight * 0.99).length;
    const wrong = Math.max(0, total - correct);
    const correctPct = total > 0 ? Math.round((correct / total) * 100) : 0;
    const wrongPct = total > 0 ? Math.round((wrong / total) * 100) : 0;

    let difficulty: QuestionAnalysisRow['difficulty'] = 'Sedang';
    if (eq.questionType === 'essay') {
      difficulty = 'Uraian';
    } else if (total > 0) {
      if (correctPct >= 70) difficulty = 'Mudah';
      else if (correctPct <= 30) difficulty = 'Sukar';
      else difficulty = 'Sedang';
    }

    return {
      orderIndex: eq.orderIndex + 1,
      questionId: eq.id,
      questionText: eq.questionText,
      questionType: eq.questionType,
      totalResponses: total,
      correctCount: correct,
      wrongCount: wrong,
      correctPct,
      wrongPct,
      difficulty,
    };
  });
}

// =========================================================================
// EXCEL (.xlsx) & PDF (.pdf) REPORT EXPORTS WITH SDN 04 POPAYATO BARAT HEADER
// =========================================================================
export function exportExamReportExcel(params: {
  school: SchoolSetting | null;
  exam: ExamRecord;
  subject: Subject | undefined;
  classRoom: ClassRoom | undefined;
  results: ExamResultDoc[];
  analysis: QuestionAnalysisRow[];
}): void {
  const { school, exam, subject, classRoom, results, analysis } = params;

  const headerRows = [
    [school?.schoolName || 'SDN 04 POPAYATO BARAT'],
    [`NSS: ${school?.nss || '1013003130003'} | NPSN: ${school?.npsn || '40500766'} | ${school?.district || 'Kabupaten Pohuwato'}`],
    ['LAPORAN HASIL ASESMEN DIGITAL (SMART CBT)'],
    [],
    ['Nama Ujian', exam.title, 'Mata Pelajaran', subject?.name || '-'],
    ['Kelas', classRoom?.name || '-', 'Semester / TA', `Semester ${exam.semester} / ${exam.academicYear}`],
    ['Tanggal Pelaksanaan', exam.examDate || new Date().toLocaleDateString('id-ID'), 'KKM', exam.kkm],
    [],
    ['No', 'Nama Peserta Didik', 'Skor Diperoleh', 'Skor Maksimal', 'Nilai Akhir', 'Benar', 'Salah', 'Kosong', 'Uraian Pending', 'Status Penilaian', 'Ketuntasan'],
  ];

  const dataRows = results.map((r, idx) => [
    idx + 1,
    r.studentName,
    r.totalScore,
    r.maxScore,
    r.finalGrade,
    r.correctCount,
    r.wrongCount,
    r.unansweredCount,
    r.essayPendingCount,
    r.gradingStatus,
    r.gradingStatus === 'BELUM DINILAI' ? 'Menunggu Koreksi Uraian' : r.passedKkm ? 'Tuntas' : 'Belum Tuntas',
  ]);

  const wsSummary = XLSX.utils.aoa_to_sheet([...headerRows, ...dataRows]);
  wsSummary['!cols'] = [
    { wch: 5 },
    { wch: 28 },
    { wch: 14 },
    { wch: 14 },
    { wch: 12 },
    { wch: 8 },
    { wch: 8 },
    { wch: 8 },
    { wch: 14 },
    { wch: 16 },
    { wch: 20 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Rekap Nilai');

  if (analysis.length > 0) {
    const wsAnalysis = XLSX.utils.json_to_sheet(
      analysis.map((a) => ({
        'No Soal': a.orderIndex,
        Pertanyaan: a.questionText.slice(0, 120),
        'Jenis Soal': a.questionType,
        'Total Penjawab': a.totalResponses,
        Benar: a.correctCount,
        Salah: a.wrongCount,
        '% Benar': `${a.correctPct}%`,
        '% Salah': `${a.wrongPct}%`,
        'Tingkat Kesulitan': a.difficulty,
      }))
    );
    XLSX.utils.book_append_sheet(wb, wsAnalysis, 'Analisis Soal');
  }

  const safeTitle = exam.title.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 40);
  XLSX.writeFile(wb, `Laporan_SMART_CBT_${safeTitle}.xlsx`);
}

export function exportExamReportPdf(params: {
  school: SchoolSetting | null;
  exam: ExamRecord;
  subject: Subject | undefined;
  classRoom: ClassRoom | undefined;
  results: ExamResultDoc[];
}): void {
  const { school, exam, subject, classRoom, results } = params;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  // Institutional Header
  pdf.setFillColor(15, 37, 71);
  pdf.rect(0, 0, 210, 28, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFontSize(14);
  pdf.setFont('helvetica', 'bold');
  pdf.text(school?.schoolName || 'SDN 04 POPAYATO BARAT', 14, 12);
  pdf.setFontSize(9);
  pdf.setFont('helvetica', 'normal');
  pdf.text(
    `NSS: ${school?.nss || '1013003130003'} · NPSN: ${school?.npsn || '40500766'} · ${school?.district || 'Kabupaten Pohuwato'}`,
    14,
    18
  );
  pdf.text('LAPORAN HASIL ASESMEN DIGITAL — SMART CBT', 14, 24);

  // Exam Identity Metadata
  pdf.setTextColor(15, 23, 42);
  pdf.setFontSize(10);
  const metaY = 36;
  pdf.text(`Nama Ujian: ${exam.title}`, 14, metaY);
  pdf.text(`Mata Pelajaran: ${subject?.name || '-'}`, 14, metaY + 6);
  pdf.text(`Kelas: ${classRoom?.name || '-'}`, 14, metaY + 12);
  pdf.text(`Semester / TA: Semester ${exam.semester} / ${exam.academicYear}`, 115, metaY);
  pdf.text(`Tanggal: ${exam.examDate || new Date().toLocaleDateString('id-ID')}`, 115, metaY + 6);
  pdf.text(`KKM: ${exam.kkm}`, 115, metaY + 12);

  // Statistics Summary
  const grades = results.map((r) => r.finalGrade);
  const avg = grades.length > 0 ? (grades.reduce((a, b) => a + b, 0) / grades.length).toFixed(1) : '0';
  const max = grades.length > 0 ? Math.max(...grades).toFixed(1) : '0';
  const min = grades.length > 0 ? Math.min(...grades).toFixed(1) : '0';
  const passed = results.filter((r) => r.gradingStatus === 'SELESAI' && r.passedKkm).length;
  const passPct = results.length > 0 ? Math.round((passed / results.length) * 100) : 0;

  pdf.setFontSize(9);
  pdf.setTextColor(51, 65, 85);
  pdf.text(
    `Peserta: ${results.length}  |  Rata-rata: ${avg}  |  Tertinggi: ${max}  |  Terendah: ${min}  |  Ketuntasan: ${passed}/${results.length} (${passPct}%)`,
    14,
    metaY + 21
  );

  autoTable(pdf, {
    startY: metaY + 26,
    head: [['No', 'Nama Peserta Didik', 'Skor', 'Nilai', 'B/S/K', 'Status', 'Ketuntasan']],
    body: results.map((r, idx) => [
      String(idx + 1),
      r.studentName,
      `${r.totalScore}/${r.maxScore}`,
      r.finalGrade.toFixed(1),
      `${r.correctCount}/${r.wrongCount}/${r.unansweredCount}`,
      r.gradingStatus,
      r.gradingStatus === 'BELUM DINILAI' ? 'Pending Uraian' : r.passedKkm ? 'Tuntas' : 'Belum Tuntas',
    ]),
    headStyles: { fillColor: [15, 37, 71], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59] },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 14, right: 14 },
  });

  const safeTitle = exam.title.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 40);
  pdf.save(`Laporan_SMART_CBT_${safeTitle}.pdf`);
}
