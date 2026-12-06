import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Eye,
  FileUp,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  CompactMathOptionInput,
  RichQuestionEditor,
} from '../components/questions/RichQuestionEditor';
import {
  RichQuestionRenderer,
  stripRichMarkup,
} from '../components/questions/RichQuestionRenderer';
import { isSafeImageSrc } from '../utils/imageUploadHelper';
import { formatUserFriendlyError } from '../firebase/errorHandler';
import {
  createQuestionBankItem,
  deleteQuestionBankItem,
  exportQuestionBankToExcel,
  QUESTION_TYPE_LABELS,
  updateQuestionBankItem,
} from '../services/questionBankService';
import type {
  AnswerKeyPayload,
  ClassRoom,
  MatchingPair,
  QuestionBankItem,
  QuestionOption,
  QuestionType,
  SemesterValue,
  Subject,
} from '../types/cbt';

interface QuestionBankPageProps {
  questions: QuestionBankItem[];
  classes: ClassRoom[];
  subjects: Subject[];
  defaultSemester: SemesterValue;
  ownerId: string;
  actorEmail: string;
  onGoToAiImport: () => void;
}

const DEFAULT_OPTIONS: QuestionOption[] = [
  { id: 'A', label: 'A', text: '' },
  { id: 'B', label: 'B', text: '' },
  { id: 'C', label: 'C', text: '' },
  { id: 'D', label: 'D', text: '' },
];

export function QuestionBankPage({
  questions,
  classes,
  subjects,
  defaultSemester,
  ownerId,
  actorEmail,
  onGoToAiImport,
}: QuestionBankPageProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [classFilter, setClassFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');

  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState<QuestionBankItem | null>(null);
  const [previewItem, setPreviewItem] = useState<QuestionBankItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Form State
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? '');
  const [classId, setClassId] = useState(classes[0]?.id ?? '');
  const [semester, setSemester] = useState<SemesterValue>(defaultSemester);
  const [topic, setTopic] = useState('');
  const [learningObjective, setLearningObjective] = useState('');
  const [questionType, setQuestionType] = useState<QuestionType>('multiple_choice');
  const [questionText, setQuestionText] = useState('');
  const [options, setOptions] = useState<QuestionOption[]>(DEFAULT_OPTIONS);
  const [correctOptionId, setCorrectOptionId] = useState('A');
  const [correctOptionIds, setCorrectOptionIds] = useState<string[]>(['A']);
  const [complexScoringMode, setComplexScoringMode] = useState<'full' | 'partial'>('partial');
  const [matchingPairs, setMatchingPairs] = useState<MatchingPair[]>([
    { id: 'P1', left: '', right: '' },
    { id: 'P2', left: '', right: '' },
  ]);
  const [acceptedAnswersText, setAcceptedAnswersText] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [trimSpaces, setTrimSpaces] = useState(true);
  const [rubric, setRubric] = useState('');
  const [explanation, setExplanation] = useState('');
  const [weight, setWeight] = useState(1);
  const [imageUrl, setImageUrl] = useState('');
  const [status, setStatus] = useState<'draft' | 'approved' | 'archived'>('approved');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const subjectMap = new Map(subjects.map((s) => [s.id, s.name]));
  const classMap = new Map(classes.map((c) => [c.id, c.name]));

  const openCreate = () => {
    setEditingItem(null);
    setSubjectId(subjects[0]?.id ?? '');
    setClassId(classes[0]?.id ?? '');
    setSemester(defaultSemester);
    setTopic('');
    setLearningObjective('');
    setQuestionType('multiple_choice');
    setQuestionText('');
    setOptions(DEFAULT_OPTIONS.map((o) => ({ ...o })));
    setCorrectOptionId('A');
    setCorrectOptionIds(['A']);
    setComplexScoringMode('partial');
    setMatchingPairs([
      { id: 'P1', left: '', right: '' },
      { id: 'P2', left: '', right: '' },
    ]);
    setAcceptedAnswersText('');
    setCaseSensitive(false);
    setTrimSpaces(true);
    setRubric('');
    setExplanation('');
    setWeight(1);
    setImageUrl('');
    setStatus('approved');
    setErrorMsg(null);
    setShowModal(true);
  };

  const openEdit = (item: QuestionBankItem) => {
    setEditingItem(item);
    setSubjectId(item.subjectId);
    setClassId(item.classId);
    setSemester(item.semester);
    setTopic(item.topic || '');
    setLearningObjective(item.learningObjective || '');
    setQuestionType(item.questionType);
    setQuestionText(item.questionText);
    setOptions(item.options.length > 0 ? item.options.map((o) => ({ ...o })) : DEFAULT_OPTIONS.map((o) => ({ ...o })));
    setCorrectOptionId(item.answerKey.correctOptionId || 'A');
    setCorrectOptionIds(item.answerKey.correctOptionIds || []);
    setComplexScoringMode(item.answerKey.complexScoringMode || 'partial');
    setMatchingPairs(
      item.answerKey.matchingPairs && item.answerKey.matchingPairs.length > 0
        ? item.answerKey.matchingPairs.map((p) => ({ ...p }))
        : [
            { id: 'P1', left: '', right: '' },
            { id: 'P2', left: '', right: '' },
          ]
    );
    setAcceptedAnswersText((item.answerKey.acceptedAnswers || []).join(', '));
    setCaseSensitive(Boolean(item.answerKey.caseSensitive));
    setTrimSpaces(item.answerKey.trimSpaces !== false);
    setRubric(item.rubric || item.answerKey.rubricCriteria || '');
    setExplanation(item.explanation || '');
    setWeight(item.weight);
    setImageUrl(item.imageUrl || '');
    setStatus(item.status);
    setErrorMsg(null);
    setShowModal(true);
  };

  const handleDuplicate = async (item: QuestionBankItem) => {
    setErrorMsg(null);
    try {
      await createQuestionBankItem({
        subjectId: item.subjectId,
        classId: item.classId,
        semester: item.semester,
        topic: item.topic,
        learningObjective: item.learningObjective,
        questionType: item.questionType,
        questionText: `${item.questionText} (Salinan)`,
        options: item.options,
        answerKey: item.answerKey,
        explanation: item.explanation,
        rubric: item.rubric,
        weight: item.weight,
        imageUrl: item.imageUrl,
        sourceDocument: 'Duplikasi Bank Soal',
        status: 'draft',
        ownerId,
        actorEmail,
      });
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjectId || !classId) {
      setErrorMsg('Pilih Mata Pelajaran dan Kelas terlebih dahulu.');
      return;
    }
    if (!questionText.trim()) {
      setErrorMsg('Pertanyaan wajib diisi.');
      return;
    }

    const answerKey: AnswerKeyPayload = {};
    let finalOptions: QuestionOption[] = [];

    if (questionType === 'multiple_choice') {
      finalOptions = options.filter((o) => o.text.trim().length > 0);
      answerKey.correctOptionId = correctOptionId;
      answerKey.unidentified = !correctOptionId || correctOptionId === 'BELUM TERIDENTIFIKASI';
    } else if (questionType === 'complex_multiple_choice') {
      finalOptions = options.filter((o) => o.text.trim().length > 0);
      answerKey.correctOptionIds = correctOptionIds;
      answerKey.complexScoringMode = complexScoringMode;
      answerKey.unidentified = correctOptionIds.length === 0;
    } else if (questionType === 'matching') {
      answerKey.matchingPairs = matchingPairs.filter((p) => p.left.trim() && p.right.trim());
      answerKey.unidentified = (answerKey.matchingPairs?.length || 0) === 0;
    } else if (questionType === 'short_answer') {
      const list = acceptedAnswersText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      answerKey.acceptedAnswers = list;
      answerKey.caseSensitive = caseSensitive;
      answerKey.trimSpaces = trimSpaces;
      answerKey.unidentified = list.length === 0;
    } else {
      answerKey.rubricCriteria = rubric.trim();
      answerKey.unidentified = false;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      if (editingItem) {
        await updateQuestionBankItem(editingItem.id, {
          subjectId,
          classId,
          semester,
          topic,
          learningObjective,
          questionType,
          questionText,
          options: finalOptions,
          answerKey,
          explanation,
          rubric,
          weight,
          imageUrl,
          status,
        });
      } else {
        await createQuestionBankItem({
          subjectId,
          classId,
          semester,
          topic,
          learningObjective,
          questionType,
          questionText,
          options: finalOptions,
          answerKey,
          explanation,
          rubric,
          weight,
          imageUrl,
          status,
          ownerId,
          actorEmail,
        });
      }
      setShowModal(false);
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteQuestionBankItem(id);
      setConfirmDeleteId(null);
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err));
    }
  };

  const filtered = questions.filter((q) => {
    const matchSearch =
      q.questionText.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (q.topic || '').toLowerCase().includes(searchTerm.toLowerCase());
    const matchSubject = subjectFilter === 'all' || q.subjectId === subjectFilter;
    const matchClass = classFilter === 'all' || q.classId === classFilter;
    const matchType = typeFilter === 'all' || q.questionType === typeFilter;
    return matchSearch && matchSubject && matchClass && matchType;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-xl text-[#0F2547]">Bank Soal CBT</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Kelola 5 jenis soal (PG, PG Kompleks, Menjodohkan, Isian Singkat, Uraian) — kunci jawaban terlindungi khusus guru.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onGoToAiImport}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap"
          >
            <FileUp className="w-4 h-4" />
            Import Word AI
          </button>
          <button
            type="button"
            onClick={() => exportQuestionBankToExcel(filtered, subjectMap, classMap)}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            Ekspor Excel
          </button>
          <button
            type="button"
            onClick={openCreate}
            disabled={subjects.length === 0 || classes.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Tambah Soal Manual
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari teks pertanyaan atau materi..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <select
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
          className="text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white"
        >
          <option value="all">Semua Mapel</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white"
        >
          <option value="all">Semua Kelas</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white"
        >
          <option value="all">Semua Jenis Soal</option>
          {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
            <option key={t} value={t}>
              {QUESTION_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </div>

      {/* Question List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-800">Bank soal masih kosong</p>
            <p className="text-xs text-slate-500 mt-1 mb-5">
              Unggah dokumen Word melalui Import Soal Word AI atau tambahkan butir soal secara manual.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onGoToAiImport}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg"
              >
                <FileUp className="w-4 h-4" />
                Import dari Word (.docx)
              </button>
              <button
                type="button"
                onClick={openCreate}
                disabled={subjects.length === 0 || classes.length === 0}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                Tambah Soal Manual
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Pertanyaan & Materi</th>
                  <th className="py-3 px-4 font-semibold">Mapel · Kelas</th>
                  <th className="py-3 px-4 font-semibold">Jenis Soal</th>
                  <th className="py-3 px-4 font-semibold text-right">Bobot</th>
                  <th className="py-3 px-4 font-semibold">Status Kunci</th>
                  <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((q) => (
                  <tr key={q.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 max-w-md">
                      <div className="font-medium text-slate-900 line-clamp-2">
                        {stripRichMarkup(q.questionText)}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {q.topic ? `${q.topic} · ` : ''}
                        Sumber: {q.sourceDocument || 'Manual'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                      <div className="font-medium text-slate-900">
                        {subjectMap.get(q.subjectId) || '-'}
                      </div>
                      <div className="text-slate-500">
                        {classMap.get(q.classId) || '-'} · Smt {q.semester}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-800 whitespace-nowrap">
                      {QUESTION_TYPE_LABELS[q.questionType]}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      {q.weight}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                      {q.answerKey.unidentified ? (
                        <span className="text-amber-700">Kunci Belum Lengkap</span>
                      ) : (
                        <span className="text-emerald-700">Siap Ujian</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {confirmDeleteId === q.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDelete(q.id)}
                            className="p-1.5 rounded-md text-white bg-red-600 hover:bg-red-700"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="p-1.5 rounded-md text-slate-600 bg-slate-100 hover:bg-slate-200"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewItem(q)}
                            className="p-1.5 rounded-md text-slate-600 hover:text-[#0F2547] hover:bg-slate-100"
                            title="Pratinjau"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(q)}
                            className="p-1.5 rounded-md text-slate-600 hover:text-[#2563EB] hover:bg-blue-50"
                            title="Edit"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDuplicate(q)}
                            className="p-1.5 rounded-md text-slate-600 hover:text-[#2563EB] hover:bg-blue-50"
                            title="Duplikasi"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(q.id)}
                            className="p-1.5 rounded-md text-slate-600 hover:text-red-600 hover:bg-red-50"
                            title="Hapus"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Preview Modal */}
      {previewItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[85vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <div className="text-xs font-semibold text-[#2563EB]">
                  {QUESTION_TYPE_LABELS[previewItem.questionType]} · Bobot {previewItem.weight}
                </div>
                <h2 className="font-display font-semibold text-base text-[#0F2547]">
                  Pratinjau Butir Soal
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <RichQuestionRenderer
              text={previewItem.questionText}
              className="text-sm text-slate-900"
            />
            {isSafeImageSrc(previewItem.imageUrl) && (
              <img
                src={previewItem.imageUrl}
                alt="Ilustrasi soal"
                className="max-h-56 rounded-lg border border-slate-200"
              />
            )}
            {previewItem.options.length > 0 && (
              <ul className="space-y-1.5 text-sm">
                {previewItem.options.map((o) => {
                  const isKey =
                    previewItem.questionType === 'multiple_choice'
                      ? previewItem.answerKey.correctOptionId === o.id
                      : (previewItem.answerKey.correctOptionIds || []).includes(o.id);
                  return (
                    <li
                      key={o.id}
                      className={`px-3 py-2 rounded-lg border ${
                        isKey
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900 font-medium'
                          : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      <span className="font-semibold mr-1.5">{o.label}.</span>
                      <RichQuestionRenderer inline text={o.text} />{' '}
                      {isKey ? <span className="text-xs font-semibold">(Kunci)</span> : ''}
                    </li>
                  );
                })}
              </ul>
            )}
            {previewItem.questionType === 'matching' && (
              <div className="space-y-1.5 text-sm">
                {(previewItem.answerKey.matchingPairs || []).map((p, i) => (
                  <div key={i} className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                    <RichQuestionRenderer inline text={p.left} /> <strong>→</strong>{' '}
                    <RichQuestionRenderer inline text={p.right} />
                  </div>
                ))}
              </div>
            )}
            {previewItem.questionType === 'short_answer' && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
                <strong>Jawaban Diterima:</strong>{' '}
                {(previewItem.answerKey.acceptedAnswers || []).join(' / ') || 'BELUM TERIDENTIFIKASI'}
              </div>
            )}
            {previewItem.questionType === 'essay' && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700">
                <strong>Rubrik Penilaian:</strong> {previewItem.rubric || previewItem.answerKey.rubricCriteria || '-'}
              </div>
            )}
            {previewItem.explanation && (
              <div className="text-xs text-slate-600 pt-2 border-t border-slate-100">
                <strong>Pembahasan:</strong> {previewItem.explanation}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create / Edit Manual Question Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display font-semibold text-base text-[#0F2547]">
                {editingItem ? 'Edit Butir Soal' : 'Tambah Soal Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Mapel</label>
                  <select
                    required
                    value={subjectId}
                    onChange={(e) => setSubjectId(e.target.value)}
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
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Semester</label>
                  <select
                    value={semester}
                    onChange={(e) => setSemester(e.target.value as SemesterValue)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="1">Semester 1</option>
                    <option value="2">Semester 2</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Jenis Soal (5 Bentuk CBT)
                  </label>
                  <select
                    value={questionType}
                    onChange={(e) => {
                      const next = e.target.value as QuestionType;
                      setQuestionType(next);
                      if (next === 'essay' && weight === 1) setWeight(5);
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
                      <option key={t} value={t}>
                        {QUESTION_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Bobot Skor
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    max={100}
                    step={0.5}
                    required
                    value={weight}
                    onChange={(e) => setWeight(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <RichQuestionEditor
                label="Teks Pertanyaan, Rumus Matematika & Gambar Ilustrasi"
                value={questionText}
                onChange={setQuestionText}
                imageUrl={imageUrl}
                onImageChange={setImageUrl}
                placeholder="Tuliskan pertanyaan soal secara jelas..."
                rows={4}
              />

              {/* Dynamic Editor by Question Type */}
              {(questionType === 'multiple_choice' || questionType === 'complex_multiple_choice') && (
                <div className="space-y-2.5 p-4 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">
                      Pilihan Jawaban ({questionType === 'multiple_choice' ? 'Pilih 1 kunci' : 'Centang beberapa kunci'})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const letter = String.fromCharCode(65 + options.length);
                        setOptions([...options, { id: letter, label: letter, text: '' }]);
                      }}
                      className="text-xs font-medium text-[#2563EB] hover:underline"
                    >
                      + Tambah Opsi
                    </button>
                  </div>
                  {options.map((opt, idx) => (
                    <div key={opt.id + idx} className="flex items-center gap-2">
                      {questionType === 'multiple_choice' ? (
                        <input
                          type="radio"
                          name="mc_correct"
                          checked={correctOptionId === opt.id}
                          onChange={() => setCorrectOptionId(opt.id)}
                        />
                      ) : (
                        <input
                          type="checkbox"
                          checked={correctOptionIds.includes(opt.id)}
                          onChange={(e) => {
                            if (e.target.checked) setCorrectOptionIds([...correctOptionIds, opt.id]);
                            else setCorrectOptionIds(correctOptionIds.filter((id) => id !== opt.id));
                          }}
                        />
                      )}
                      <span className="w-5 text-xs font-mono font-bold">{opt.label}.</span>
                      <CompactMathOptionInput
                        value={opt.text}
                        onChange={(nextVal) =>
                          setOptions(
                            options.map((o, i) => (i === idx ? { ...o, text: nextVal } : o))
                          )
                        }
                        placeholder={`Pilihan ${opt.label}`}
                      />
                    </div>
                  ))}
                  {questionType === 'complex_multiple_choice' && (
                    <div className="pt-2 flex items-center gap-3 text-xs text-slate-700">
                      <span className="font-medium">Aturan Penilaian:</span>
                      <select
                        value={complexScoringMode}
                        onChange={(e) => setComplexScoringMode(e.target.value as 'full' | 'partial')}
                        className="border border-slate-300 rounded px-2 py-1 bg-white"
                      >
                        <option value="partial">Skor Parsial (proporsional)</option>
                        <option value="full">Skor Penuh (harus tepat semua)</option>
                      </select>
                    </div>
                  )}
                </div>
              )}

              {questionType === 'matching' && (
                <div className="space-y-2.5 p-4 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">
                      Pasangan Menjodohkan (Kiri ↔ Kanan)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setMatchingPairs([
                          ...matchingPairs,
                          { id: `P${matchingPairs.length + 1}`, left: '', right: '' },
                        ])
                      }
                      className="text-xs font-medium text-[#2563EB] hover:underline"
                    >
                      + Tambah Pasangan
                    </button>
                  </div>
                  {matchingPairs.map((pair, idx) => (
                    <div key={pair.id + idx} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <CompactMathOptionInput
                        value={pair.left}
                        onChange={(nextVal) =>
                          setMatchingPairs(
                            matchingPairs.map((p, i) => (i === idx ? { ...p, left: nextVal } : p))
                          )
                        }
                        placeholder={`Pernyataan ${idx + 1}`}
                      />
                      <CompactMathOptionInput
                        value={pair.right}
                        onChange={(nextVal) =>
                          setMatchingPairs(
                            matchingPairs.map((p, i) => (i === idx ? { ...p, right: nextVal } : p))
                          )
                        }
                        placeholder={`Pasangan benar ${idx + 1}`}
                      />
                    </div>
                  ))}
                </div>
              )}

              {questionType === 'short_answer' && (
                <div className="space-y-3 p-4 bg-slate-50 rounded-lg border border-slate-200">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Jawaban Diterima (pisahkan dengan koma)
                    </label>
                    <input
                      type="text"
                      value={acceptedAnswersText}
                      onChange={(e) => setAcceptedAnswersText(e.target.value)}
                      placeholder="Contoh: 12, dua belas"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={caseSensitive}
                        onChange={(e) => setCaseSensitive(e.target.checked)}
                      />
                      <span>Peka huruf besar/kecil</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={trimSpaces}
                        onChange={(e) => setTrimSpaces(e.target.checked)}
                      />
                      <span>Abaikan spasi berlebih</span>
                    </label>
                  </div>
                </div>
              )}

              {questionType === 'essay' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Rubrik & Kriteria Penilaian Uraian (Diperiksa Guru)
                  </label>
                  <textarea
                    rows={3}
                    value={rubric}
                    onChange={(e) => setRubric(e.target.value)}
                    placeholder="Contoh: Skor penuh jika menyebutkan 3 langkah dengan benar..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Materi</label>
                  <input
                    type="text"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="Opsional"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pembahasan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={explanation}
                    onChange={(e) => setExplanation(e.target.value)}
                    placeholder="Penjelasan kunci jawaban"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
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
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : editingItem ? 'Simpan Perubahan' : 'Simpan Soal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
