import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  FileText,
  FileUp,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  CompactMathOptionInput,
  RichQuestionEditor,
} from '../components/questions/RichQuestionEditor';
import { formatUserFriendlyError } from '../firebase/errorHandler';
import {
  QUESTION_TYPE_LABELS,
  saveAiExtractedQuestionsBatch,
} from '../services/questionBankService';
import type {
  AiExtractedQuestion,
  ClassRoom,
  QuestionType,
  SemesterValue,
  Subject,
} from '../types/cbt';

interface AiWordImportPageProps {
  classes: ClassRoom[];
  subjects: Subject[];
  defaultSemester: SemesterValue;
  ownerId: string;
  actorEmail: string;
  onSavedToBank: (count: number) => void;
}

export function AiWordImportPage({
  classes,
  subjects,
  defaultSemester,
  ownerId,
  actorEmail,
  onSavedToBank,
}: AiWordImportPageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [inputMode, setInputMode] = useState<'file' | 'text'>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rawText, setRawText] = useState('');
  const [dragActive, setDragActive] = useState(false);

  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? '');
  const [classId, setClassId] = useState(classes[0]?.id ?? '');
  const [semester, setSemester] = useState<SemesterValue>(defaultSemester);

  const [converting, setConverting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [sourceDocName, setSourceDocName] = useState('');
  const [documentWarnings, setDocumentWarnings] = useState<string[]>([]);
  const [extractedImageCount, setExtractedImageCount] = useState(0);
  const [draftQuestions, setDraftQuestions] = useState<AiExtractedQuestion[]>([]);

  const effectiveSubjectId = subjectId || subjects[0]?.id || '';
  const effectiveClassId = classId || classes[0]?.id || '';

  const validateAndSetFile = (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.docx') && !lower.endsWith('.txt')) {
      setErrorMsg('Format berkas tidak didukung. Gunakan file Microsoft Word (.docx) atau teks (.txt).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg('Ukuran berkas maksimal 10 MB.');
      return;
    }
    setSelectedFile(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    validateAndSetFile(e.target.files?.[0]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    validateAndSetFile(e.dataTransfer.files?.[0]);
  };

  const handleConvert = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);

    if (inputMode === 'file' && !selectedFile) {
      setErrorMsg('Pilih dokumen Microsoft Word (.docx) terlebih dahulu sebelum memulai konversi.');
      return;
    }
    if (inputMode === 'text' && rawText.trim().length < 10) {
      setErrorMsg('Tempelkan naskah soal minimal 10 karakter terlebih dahulu.');
      return;
    }

    setConverting(true);
    try {
      const formData = new FormData();
      if (inputMode === 'file' && selectedFile) {
        formData.append('file', selectedFile);
      } else {
        formData.append('rawText', rawText.trim());
      }

      const res = await fetch('/api/ai/word-to-cbt', {
        method: 'POST',
        body: formData,
      });

      const payload = (await res.json()) as {
        error?: string;
        sourceDocument?: string;
        extractedImageCount?: number;
        documentWarnings?: string[];
        questions?: AiExtractedQuestion[];
      };

      if (!res.ok) {
        throw new Error(payload.error || 'Gagal mengonversi dokumen soal.');
      }

      setSourceDocName(payload.sourceDocument || selectedFile?.name || 'Naskah Soal');
      setExtractedImageCount(payload.extractedImageCount || 0);
      setDocumentWarnings(payload.documentWarnings || []);
      setDraftQuestions(payload.questions || []);

      if (!payload.questions || payload.questions.length === 0) {
        setErrorMsg('Tidak ada butir soal yang terdeteksi pada dokumen tersebut.');
      }
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err));
    } finally {
      setConverting(false);
    }
  };

  const updateDraft = (tempId: string, updater: (prev: AiExtractedQuestion) => AiExtractedQuestion) => {
    setDraftQuestions((prev) => prev.map((q) => (q.tempId === tempId ? updater(q) : q)));
  };

  const removeDraft = (tempId: string) => {
    setDraftQuestions((prev) => prev.filter((q) => q.tempId !== tempId));
  };

  const duplicateDraft = (q: AiExtractedQuestion) => {
    const clone: AiExtractedQuestion = {
      ...q,
      tempId: `tmp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      questionNumber: String(draftQuestions.length + 1),
      options: q.options.map((o) => ({ ...o })),
      answerKey: {
        ...q.answerKey,
        correctOptionIds: q.answerKey.correctOptionIds ? [...q.answerKey.correctOptionIds] : undefined,
        matchingPairs: q.answerKey.matchingPairs
          ? q.answerKey.matchingPairs.map((p) => ({ ...p }))
          : undefined,
        acceptedAnswers: q.answerKey.acceptedAnswers ? [...q.answerKey.acceptedAnswers] : undefined,
      },
      warnings: [...q.warnings],
    };
    setDraftQuestions((prev) => [...prev, clone]);
  };

  const addBlankDraftQuestion = () => {
    const nextNum = String(draftQuestions.length + 1);
    const blank: AiExtractedQuestion = {
      tempId: `tmp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      questionNumber: nextNum,
      questionType: 'multiple_choice',
      questionText: '',
      options: [
        { id: 'A', label: 'A', text: '' },
        { id: 'B', label: 'B', text: '' },
        { id: 'C', label: 'C', text: '' },
        { id: 'D', label: 'D', text: '' },
      ],
      answerKey: { correctOptionId: 'A', unidentified: false },
      explanation: '',
      rubric: '',
      weight: 1,
      topic: '',
      imageUrl: '',
      warnings: [],
      selected: true,
    };
    if (!sourceDocName) setSourceDocName('Editor Soal SMART CBT');
    setDraftQuestions((prev) => [...prev, blank]);
  };

  const handleSaveToBank = async () => {
    if (!effectiveSubjectId || !effectiveClassId) {
      setErrorMsg('Pastikan Data Kelas dan Mata Pelajaran sudah tersedia sebelum menyimpan ke Bank Soal.');
      return;
    }
    const selectedCount = draftQuestions.filter((q) => q.selected).length;
    if (selectedCount === 0) {
      setErrorMsg('Pilih minimal 1 butir soal untuk disimpan ke Bank Soal.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const savedCount = await saveAiExtractedQuestionsBatch({
        questions: draftQuestions,
        subjectId: effectiveSubjectId,
        classId: effectiveClassId,
        semester,
        sourceDocument: sourceDocName || selectedFile?.name || 'Import Word AI',
        ownerId,
        actorEmail,
      });
      setSuccessMsg(`${savedCount} butir soal berhasil dikonfirmasi dan disimpan ke Bank Soal.`);
      setDraftQuestions([]);
      setSelectedFile(null);
      setRawText('');
      onSavedToBank(savedCount);
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const selectedCount = draftQuestions.filter((q) => q.selected).length;
  const unidentifiedCount = draftQuestions.filter(
    (q) => q.selected && q.answerKey.unidentified
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display font-bold text-xl text-[#0F2547]">
            AI Word to CBT Converter
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Unggah naskah soal Microsoft Word (.docx) untuk diekstrak, diklasifikasikan ke 5 jenis soal oleh Gemini AI, lalu diperiksa sebelum masuk Bank Soal.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Upload & Target Configuration Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        {/* Destination Metadata */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Mata Pelajaran Tujuan
            </label>
            <select
              value={effectiveSubjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {subjects.length === 0 ? (
                <option value="">Belum ada mata pelajaran</option>
              ) : (
                subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Kelas Tujuan</label>
            <select
              value={effectiveClassId}
              onChange={(e) => setClassId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {classes.length === 0 ? (
                <option value="">Belum ada kelas</option>
              ) : (
                classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.academicYear})
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Semester</label>
            <select
              value={semester}
              onChange={(e) => setSemester(e.target.value as SemesterValue)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="1">Semester 1 (Ganjil)</option>
              <option value="2">Semester 2 (Genap)</option>
            </select>
          </div>
        </div>

        {/* Input Mode Switcher */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setInputMode('file')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              inputMode === 'file'
                ? 'bg-white text-[#0F2547] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileUp className="w-3.5 h-3.5" />
            Unggah File Word (.docx)
          </button>
          <button
            type="button"
            onClick={() => setInputMode('text')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              inputMode === 'text'
                ? 'bg-white text-[#0F2547] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            Tempel Teks Soal
          </button>
        </div>

        {inputMode === 'file' ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
              dragActive
                ? 'border-[#2563EB] bg-blue-50/50'
                : 'border-slate-300 bg-slate-50/60 hover:border-slate-400'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".docx,.txt"
              onChange={handleFileChange}
              className="hidden"
            />
            <FileUp className="w-9 h-9 text-[#2563EB] mx-auto mb-3" />
            <div className="text-sm font-semibold text-slate-900">
              {selectedFile
                ? selectedFile.name
                : 'Tarik berkas Microsoft Word (.docx) ke sini atau klik tombol di bawah'}
            </div>
            <p className="text-xs text-slate-500 mt-1 mb-5">
              Mendukung .docx & .txt hingga 10 MB · Otomatis membaca tabel, gambar tertanam, 5 tipe soal, dan kunci jawaban tanpa mengarang.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#0F2547] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <FileText className="w-4 h-4 text-[#2563EB]" />
                {selectedFile ? 'Ganti File Word' : 'Pilih File Word (.docx)'}
              </button>

              <button
                type="button"
                onClick={() => void handleConvert()}
                disabled={!selectedFile || converting}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {converting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Menganalisis dengan Gemini AI...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Konversi Soal dengan Gemini AI
                  </>
                )}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <textarea
              rows={8}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Tempelkan naskah soal Anda dari Word/Dokumen di sini (mendukung Pilihan Ganda, PG Kompleks, Menjodohkan, Isian Singkat, dan Uraian beserta kunci jawaban jika ada)..."
              className="w-full p-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void handleConvert()}
                disabled={rawText.trim().length < 10 || converting}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {converting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Menganalisis dengan Gemini AI...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Konversi Teks Soal dengan Gemini AI
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Extracted Preview & Teacher Editor */}
      {draftQuestions.length > 0 && (
        <section className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="font-display font-bold text-base text-[#0F2547]">
                Pratinjau & Editor Hasil Konversi ({draftQuestions.length} Soal)
              </h2>
              <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                Sumber: {sourceDocName} · {selectedCount} dipilih untuk disimpan
                {extractedImageCount > 0 ? ` · ${extractedImageCount} gambar diekstrak` : ''}
                {unidentifiedCount > 0
                  ? ` · ${unidentifiedCount} soal berstatus kunci BELUM TERIDENTIFIKASI`
                  : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={addBlankDraftQuestion}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-medium text-[#0F2547] bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4 text-[#2563EB]" />
                Tambah Soal
              </button>

              <button
                type="button"
                onClick={() => void handleSaveToBank()}
                disabled={saving || selectedCount === 0}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Menyimpan...' : `Konfirmasi & Simpan ke Bank Soal (${selectedCount})`}
              </button>
            </div>
          </div>

          {documentWarnings.length > 0 && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Catatan Dokumen:
              </div>
              {documentWarnings.map((w, i) => (
                <div key={i}>• {w}</div>
              ))}
            </div>
          )}

          <div className="space-y-4">
            {draftQuestions.map((q, idx) => (
              <div
                key={q.tempId}
                className={`bg-white border rounded-xl p-5 space-y-4 ${
                  q.selected ? 'border-slate-200' : 'border-slate-200 opacity-60'
                }`}
              >
                {/* Question Card Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 text-sm font-semibold text-[#0F2547] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={q.selected}
                        onChange={(e) =>
                          updateDraft(q.tempId, (prev) => ({ ...prev, selected: e.target.checked }))
                        }
                        className="rounded border-slate-300 text-[#2563EB]"
                      />
                      <span className="tabular-nums">Soal #{q.questionNumber || idx + 1}</span>
                    </label>

                    <select
                      value={q.questionType}
                      onChange={(e) =>
                        updateDraft(q.tempId, (prev) => ({
                          ...prev,
                          questionType: e.target.value as QuestionType,
                        }))
                      }
                      className="text-xs font-medium border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white text-slate-800"
                    >
                      {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
                        <option key={t} value={t}>
                          {QUESTION_TYPE_LABELS[t]}
                        </option>
                      ))}
                    </select>

                    <div className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                      <span>Bobot:</span>
                      <input
                        type="number"
                        min={0.5}
                        max={100}
                        step={0.5}
                        value={q.weight}
                        onChange={(e) =>
                          updateDraft(q.tempId, (prev) => ({
                            ...prev,
                            weight: Number(e.target.value) || 1,
                          }))
                        }
                        className="w-16 px-2 py-1 text-xs font-mono border border-slate-300 rounded-md"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => duplicateDraft(q)}
                      className="p-1.5 rounded-md text-slate-500 hover:text-[#2563EB] hover:bg-blue-50"
                      title="Duplikat soal ini"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeDraft(q.tempId)}
                      className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50"
                      title="Hapus dari pratinjau"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Warnings if any */}
                {(q.warnings.length > 0 || q.answerKey.unidentified) && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      {q.answerKey.unidentified && (
                        <div className="font-semibold">
                          Kunci jawaban BELUM TERIDENTIFIKASI — lengkapi sebelum mengaktifkan ujian.
                        </div>
                      )}
                      {q.warnings.map((w, wi) => (
                        <div key={wi}>{w}</div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Rich Question Text, Math, Numbering & Image Upload Editor */}
                <RichQuestionEditor
                  label="Teks Pertanyaan, Rumus Matematika & Gambar Ilustrasi"
                  value={q.questionText}
                  onChange={(next) =>
                    updateDraft(q.tempId, (prev) => ({ ...prev, questionText: next }))
                  }
                  imageUrl={q.imageUrl || ''}
                  onImageChange={(nextUrl) =>
                    updateDraft(q.tempId, (prev) => ({ ...prev, imageUrl: nextUrl }))
                  }
                  rows={4}
                />

                {/* Type-Specific Answer Key & Options Editors */}
                {(q.questionType === 'multiple_choice' ||
                  q.questionType === 'complex_multiple_choice') && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700">
                        Pilihan Jawaban & Kunci ({q.questionType === 'multiple_choice' ? 'Pilih 1 benar' : 'Centang semua jawaban benar'})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft(q.tempId, (prev) => {
                            const nextLetter = String.fromCharCode(65 + prev.options.length);
                            return {
                              ...prev,
                              options: [
                                ...prev.options,
                                { id: nextLetter, label: nextLetter, text: '' },
                              ],
                            };
                          })
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline"
                      >
                        <Plus className="w-3.5 h-3.5" /> Tambah Opsi
                      </button>
                    </div>
                    {q.options.map((opt, oi) => {
                      const isCorrect =
                        q.questionType === 'multiple_choice'
                          ? q.answerKey.correctOptionId === opt.id
                          : (q.answerKey.correctOptionIds || []).includes(opt.id);
                      return (
                        <div key={`${opt.id}-${oi}`} className="flex items-center gap-2.5">
                          <input
                            type={q.questionType === 'multiple_choice' ? 'radio' : 'checkbox'}
                            name={`key_${q.tempId}`}
                            checked={isCorrect}
                            onChange={(e) => {
                              updateDraft(q.tempId, (prev) => {
                                if (prev.questionType === 'multiple_choice') {
                                  return {
                                    ...prev,
                                    answerKey: {
                                      ...prev.answerKey,
                                      correctOptionId: opt.id,
                                      unidentified: false,
                                    },
                                  };
                                }
                                const curr = new Set(prev.answerKey.correctOptionIds || []);
                                if (e.target.checked) curr.add(opt.id);
                                else curr.delete(opt.id);
                                return {
                                  ...prev,
                                  answerKey: {
                                    ...prev.answerKey,
                                    correctOptionIds: Array.from(curr),
                                    unidentified: curr.size === 0,
                                  },
                                };
                              });
                            }}
                            className="text-emerald-600"
                          />
                          <span className="w-6 text-xs font-mono font-bold text-slate-700">
                            {opt.label}.
                          </span>
                          <CompactMathOptionInput
                            value={opt.text}
                            placeholder={`Teks pilihan ${opt.label}`}
                            onChange={(nextVal) =>
                              updateDraft(q.tempId, (prev) => ({
                                ...prev,
                                options: prev.options.map((o, idx2) =>
                                  idx2 === oi ? { ...o, text: nextVal } : o
                                ),
                              }))
                            }
                          />
                          {q.options.length > 2 && (
                            <button
                              type="button"
                              onClick={() =>
                                updateDraft(q.tempId, (prev) => ({
                                  ...prev,
                                  options: prev.options.filter((_, idx2) => idx2 !== oi),
                                }))
                              }
                              className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 shrink-0"
                              title="Hapus opsi ini"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {q.questionType === 'matching' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700">
                        Pasangan Menjodohkan (Pernyataan Kiri ↔ Pasangan Kanan)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft(q.tempId, (prev) => {
                            const curr = prev.answerKey.matchingPairs || [];
                            return {
                              ...prev,
                              answerKey: {
                                ...prev.answerKey,
                                matchingPairs: [
                                  ...curr,
                                  { id: `P${curr.length + 1}`, left: '', right: '' },
                                ],
                              },
                            };
                          })
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline"
                      >
                        <Plus className="w-3.5 h-3.5" /> Tambah Pasangan
                      </button>
                    </div>
                    {(q.answerKey.matchingPairs || []).map((pair, pi) => (
                      <div key={pair.id + pi} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <CompactMathOptionInput
                          value={pair.left}
                          placeholder={`Pernyataan ${pi + 1}`}
                          onChange={(nextVal) =>
                            updateDraft(q.tempId, (prev) => ({
                              ...prev,
                              answerKey: {
                                ...prev.answerKey,
                                matchingPairs: (prev.answerKey.matchingPairs || []).map((p, idx2) =>
                                  idx2 === pi ? { ...p, left: nextVal } : p
                                ),
                              },
                            }))
                          }
                        />
                        <CompactMathOptionInput
                          value={pair.right}
                          placeholder={`Pasangan benar ${pi + 1}`}
                          onChange={(nextVal) =>
                            updateDraft(q.tempId, (prev) => ({
                              ...prev,
                              answerKey: {
                                ...prev.answerKey,
                                matchingPairs: (prev.answerKey.matchingPairs || []).map((p, idx2) =>
                                  idx2 === pi ? { ...p, right: nextVal } : p
                                ),
                                unidentified: false,
                              },
                            }))
                          }
                        />
                      </div>
                    ))}
                  </div>
                )}

                {q.questionType === 'short_answer' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Jawaban Singkat Diterima (pisahkan dengan koma jika ada alternatif)
                    </label>
                    <input
                      type="text"
                      value={(q.answerKey.acceptedAnswers || []).join(', ')}
                      onChange={(e) => {
                        const list = e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean);
                        updateDraft(q.tempId, (prev) => ({
                          ...prev,
                          answerKey: {
                            ...prev.answerKey,
                            acceptedAnswers: list,
                            unidentified: list.length === 0,
                          },
                        }));
                      }}
                      placeholder="Contoh: Jakarta, DKI Jakarta"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                )}

                {q.questionType === 'essay' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Rubrik / Kriteria Penilaian Uraian (Diperiksa Guru)
                    </label>
                    <textarea
                      rows={2}
                      value={q.rubric || q.answerKey.rubricCriteria || ''}
                      onChange={(e) =>
                        updateDraft(q.tempId, (prev) => ({
                          ...prev,
                          rubric: e.target.value,
                          answerKey: { ...prev.answerKey, rubricCriteria: e.target.value },
                        }))
                      }
                      placeholder="Tuliskan kriteria penilaian jawaban siswa..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                )}

                {/* Explanation & Topic */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Materi / Topik
                    </label>
                    <input
                      type="text"
                      value={q.topic}
                      onChange={(e) =>
                        updateDraft(q.tempId, (prev) => ({ ...prev, topic: e.target.value }))
                      }
                      placeholder="Opsional"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Pembahasan
                    </label>
                    <input
                      type="text"
                      value={q.explanation}
                      onChange={(e) =>
                        updateDraft(q.tempId, (prev) => ({ ...prev, explanation: e.target.value }))
                      }
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
