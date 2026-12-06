import * as XLSX from 'xlsx';
import {
  collection,
  deleteDoc,
  doc,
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
  AiExtractedQuestion,
  AnswerKeyPayload,
  QuestionBankItem,
  QuestionOption,
  QuestionType,
  SemesterValue,
} from '../types/cbt';
import { generateSafeId, recordAuditLog } from './cbtService';

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  multiple_choice: 'Pilihan Ganda',
  complex_multiple_choice: 'Pilihan Ganda Kompleks',
  matching: 'Menjodohkan',
  short_answer: 'Isian Singkat',
  essay: 'Uraian',
};

export function subscribeQuestionBank(
  ownerUid: string,
  isAdmin: boolean,
  onData: (items: QuestionBankItem[]) => void
): Unsubscribe {
  const colRef = collection(db, 'questionBanks');
  const q = isAdmin
    ? query(colRef, limit(500))
    : query(colRef, where('ownerId', '==', ownerUid), limit(500));

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d) => d.data() as QuestionBankItem)
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'questionBanks');
    }
  );
}

function sanitizeOptions(options: QuestionOption[]): QuestionOption[] {
  return (options || []).slice(0, 20).map((o, idx) => ({
    id: (o.id || String.fromCharCode(65 + idx)).trim().slice(0, 20),
    label: (o.label || o.id || String.fromCharCode(65 + idx)).trim().slice(0, 20),
    text: (o.text || '').trim().slice(0, 1000),
  }));
}

function sanitizeAnswerKey(key: AnswerKeyPayload): AnswerKeyPayload {
  const clean: AnswerKeyPayload = {};
  if (key.correctOptionId !== undefined) clean.correctOptionId = String(key.correctOptionId).trim().slice(0, 40);
  if (key.correctOptionIds !== undefined) {
    clean.correctOptionIds = key.correctOptionIds.slice(0, 20).map((s) => String(s).trim().slice(0, 40));
  }
  if (key.complexScoringMode !== undefined) clean.complexScoringMode = key.complexScoringMode;
  if (key.matchingPairs !== undefined) {
    clean.matchingPairs = key.matchingPairs.slice(0, 15).map((p, i) => ({
      id: (p.id || `P${i + 1}`).trim().slice(0, 20),
      left: (p.left || '').trim().slice(0, 400),
      right: (p.right || '').trim().slice(0, 400),
    }));
  }
  if (key.acceptedAnswers !== undefined) {
    clean.acceptedAnswers = key.acceptedAnswers
      .slice(0, 20)
      .map((s) => String(s).trim().slice(0, 200))
      .filter(Boolean);
  }
  if (key.caseSensitive !== undefined) clean.caseSensitive = Boolean(key.caseSensitive);
  if (key.trimSpaces !== undefined) clean.trimSpaces = Boolean(key.trimSpaces);
  if (key.rubricCriteria !== undefined) clean.rubricCriteria = String(key.rubricCriteria).trim().slice(0, 2000);
  if (key.sampleAnswer !== undefined) clean.sampleAnswer = String(key.sampleAnswer).trim().slice(0, 2000);
  if (key.unidentified !== undefined) clean.unidentified = Boolean(key.unidentified);
  return clean;
}

export async function createQuestionBankItem(params: {
  subjectId: string;
  classId: string;
  semester: SemesterValue;
  topic?: string;
  learningObjective?: string;
  questionType: QuestionType;
  questionText: string;
  options: QuestionOption[];
  answerKey: AnswerKeyPayload;
  explanation?: string;
  rubric?: string;
  weight: number;
  imageUrl?: string;
  sourceDocument?: string;
  status?: 'draft' | 'approved' | 'archived';
  ownerId: string;
  actorEmail: string;
}): Promise<string> {
  const id = generateSafeId('qb');
  try {
    await setDoc(doc(db, 'questionBanks', id), {
      id,
      subjectId: params.subjectId,
      classId: params.classId,
      semester: params.semester,
      topic: (params.topic || '').trim().slice(0, 160),
      learningObjective: (params.learningObjective || '').trim().slice(0, 400),
      questionType: params.questionType,
      questionText: params.questionText.trim().slice(0, 5000),
      options: sanitizeOptions(params.options),
      answerKey: sanitizeAnswerKey(params.answerKey),
      explanation: (params.explanation || '').trim().slice(0, 3000),
      rubric: (params.rubric || '').trim().slice(0, 3000),
      weight: Math.max(0.5, Math.min(1000, Number(params.weight) || 1)),
      imageUrl: (params.imageUrl || '').slice(0, 195000),
      sourceDocument: (params.sourceDocument || 'Input Manual').trim().slice(0, 200),
      status: params.status || 'approved',
      ownerId: params.ownerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorUid: params.ownerId,
      actorEmail: params.actorEmail,
      action: 'CREATE_QUESTION',
      targetCollection: 'questionBanks',
      targetId: id,
      summary: `Menambahkan soal ${QUESTION_TYPE_LABELS[params.questionType]} ke Bank Soal.`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `questionBanks/${id}`);
  }
}

export async function updateQuestionBankItem(
  id: string,
  updates: {
    subjectId: string;
    classId: string;
    semester: SemesterValue;
    topic?: string;
    learningObjective?: string;
    questionType: QuestionType;
    questionText: string;
    options: QuestionOption[];
    answerKey: AnswerKeyPayload;
    explanation?: string;
    rubric?: string;
    weight: number;
    imageUrl?: string;
    status: 'draft' | 'approved' | 'archived';
  }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'questionBanks', id), {
      subjectId: updates.subjectId,
      classId: updates.classId,
      semester: updates.semester,
      topic: (updates.topic || '').trim().slice(0, 160),
      learningObjective: (updates.learningObjective || '').trim().slice(0, 400),
      questionType: updates.questionType,
      questionText: updates.questionText.trim().slice(0, 5000),
      options: sanitizeOptions(updates.options),
      answerKey: sanitizeAnswerKey(updates.answerKey),
      explanation: (updates.explanation || '').trim().slice(0, 3000),
      rubric: (updates.rubric || '').trim().slice(0, 3000),
      weight: Math.max(0.5, Math.min(1000, Number(updates.weight) || 1)),
      imageUrl: (updates.imageUrl || '').slice(0, 195000),
      status: updates.status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `questionBanks/${id}`);
  }
}

export async function deleteQuestionBankItem(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'questionBanks', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `questionBanks/${id}`);
  }
}

export async function saveAiExtractedQuestionsBatch(params: {
  questions: AiExtractedQuestion[];
  subjectId: string;
  classId: string;
  semester: SemesterValue;
  sourceDocument: string;
  ownerId: string;
  actorEmail: string;
}): Promise<number> {
  const selected = params.questions.filter((q) => q.selected && q.questionText.trim().length > 0);
  if (selected.length === 0) return 0;

  try {
    const CHUNK = 200;
    for (let i = 0; i < selected.length; i += CHUNK) {
      const slice = selected.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const q of slice) {
        const id = generateSafeId('qb');
        batch.set(doc(db, 'questionBanks', id), {
          id,
          subjectId: params.subjectId,
          classId: params.classId,
          semester: params.semester,
          topic: (q.topic || '').trim().slice(0, 160),
          learningObjective: '',
          questionType: q.questionType,
          questionText: q.questionText.trim().slice(0, 5000),
          options: sanitizeOptions(q.options),
          answerKey: sanitizeAnswerKey(q.answerKey),
          explanation: (q.explanation || '').trim().slice(0, 3000),
          rubric: (q.rubric || q.answerKey.rubricCriteria || '').trim().slice(0, 3000),
          weight: Math.max(0.5, Math.min(1000, Number(q.weight) || 1)),
          imageUrl: (q.imageUrl || '').slice(0, 195000),
          sourceDocument: params.sourceDocument.trim().slice(0, 200),
          status: q.answerKey.unidentified ? 'draft' : 'approved',
          ownerId: params.ownerId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    await recordAuditLog({
      actorUid: params.ownerId,
      actorEmail: params.actorEmail,
      action: 'IMPORT_WORD_AI',
      targetCollection: 'questionBanks',
      summary: `Menyimpan ${selected.length} butir soal dari "${params.sourceDocument}" melalui AI Word to CBT Converter.`,
    });
    return selected.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'questionBanks');
  }
}

export function exportQuestionBankToExcel(
  questions: QuestionBankItem[],
  subjectNameById: Map<string, string>,
  classNameById: Map<string, string>
): void {
  const rows = questions.map((q, idx) => ({
    No: idx + 1,
    'Mata Pelajaran': subjectNameById.get(q.subjectId) || q.subjectId,
    Kelas: classNameById.get(q.classId) || q.classId,
    Semester: q.semester,
    'Jenis Soal': QUESTION_TYPE_LABELS[q.questionType],
    Topik: q.topic || '-',
    Pertanyaan: q.questionText,
    Pilihan: q.options.map((o) => `${o.label}. ${o.text}`).join(' | ') || '-',
    'Kunci Jawaban':
      q.questionType === 'multiple_choice'
        ? q.answerKey.correctOptionId || 'BELUM TERIDENTIFIKASI'
        : q.questionType === 'complex_multiple_choice'
        ? (q.answerKey.correctOptionIds || []).join(', ') || 'BELUM TERIDENTIFIKASI'
        : q.questionType === 'matching'
        ? (q.answerKey.matchingPairs || []).map((p) => `${p.left} = ${p.right}`).join(' ; ')
        : q.questionType === 'short_answer'
        ? (q.answerKey.acceptedAnswers || []).join(' / ') || 'BELUM TERIDENTIFIKASI'
        : q.rubric || q.answerKey.rubricCriteria || 'Rubrik Uraian',
    Bobot: q.weight,
    Status: q.status,
    Sumber: q.sourceDocument || 'Manual',
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 20 },
    { wch: 12 },
    { wch: 10 },
    { wch: 22 },
    { wch: 18 },
    { wch: 48 },
    { wch: 42 },
    { wch: 26 },
    { wch: 8 },
    { wch: 10 },
    { wch: 24 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Bank Soal');
  XLSX.writeFile(wb, 'Bank_Soal_SMART_CBT_SDN04_PopayatoBarat.xlsx');
}
