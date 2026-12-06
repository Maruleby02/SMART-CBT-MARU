import React, { useState } from 'react';
import { AlertCircle, Check, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { formatUserFriendlyError } from '../firebase/errorHandler';
import {
  createSubject,
  deleteSubject,
  updateSubject,
} from '../services/cbtService';
import type { Subject } from '../types/cbt';

interface SubjectsPageProps {
  subjects: Subject[];
  defaultKkm: number;
  ownerId: string;
  actorEmail: string;
}

export function SubjectsPage({
  subjects,
  defaultKkm,
  ownerId,
  actorEmail,
}: SubjectsPageProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [showForm, setShowForm] = useState(false);
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [gradeLevel, setGradeLevel] = useState(5);
  const [kkm, setKkm] = useState(defaultKkm);
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const openCreateForm = () => {
    setEditingSubject(null);
    setCode('');
    setName('');
    setGradeLevel(5);
    setKkm(defaultKkm);
    setDescription('');
    setIsActive(true);
    setErrorMsg(null);
    setShowForm(true);
  };

  const openEditForm = (subj: Subject) => {
    setEditingSubject(subj);
    setCode(subj.code);
    setName(subj.name);
    setGradeLevel(subj.gradeLevel);
    setKkm(subj.kkm);
    setDescription(subj.description || '');
    setIsActive(subj.isActive);
    setErrorMsg(null);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.trim().length < 2 || name.trim().length < 2) {
      setErrorMsg('Kode dan nama mata pelajaran wajib diisi minimal 2 karakter.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      if (editingSubject) {
        await updateSubject(editingSubject.id, {
          code,
          name,
          gradeLevel,
          kkm,
          description,
          isActive,
        });
      } else {
        await createSubject({
          code,
          name,
          gradeLevel,
          kkm,
          description,
          ownerId,
          actorEmail,
        });
      }
      setShowForm(false);
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setErrorMsg(null);
    try {
      await deleteSubject(id);
      setConfirmDeleteId(null);
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err));
    }
  };

  const filtered = subjects.filter((s) => {
    const matchSearch =
      s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.code.toLowerCase().includes(searchTerm.toLowerCase());
    const matchGrade = gradeFilter === 'all' || String(s.gradeLevel) === gradeFilter;
    return matchSearch && matchGrade;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-xl text-[#0F2547]">
            Data Mata Pelajaran & KKM
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Atur daftar mata pelajaran dan batas ketuntasan minimal (KKM) untuk bank soal dan laporan asesmen.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Tambah Mata Pelajaran
        </button>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari kode atau nama mata pelajaran..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
            />
          </div>
          <select
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value)}
            className="text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white text-slate-700"
          >
            <option value="all">Semua Tingkat</option>
            {[1, 2, 3, 4, 5, 6].map((g) => (
              <option key={g} value={String(g)}>
                Kelas {g}
              </option>
            ))}
          </select>
        </div>
        <span className="text-xs text-slate-500 tabular-nums">
          {filtered.length} mata pelajaran
        </span>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-800">Belum ada mata pelajaran</p>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Tambahkan mata pelajaran Kelas V seperti Matematika, Bahasa Indonesia, dan IPAS.
            </p>
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg"
            >
              <Plus className="w-4 h-4" />
              Tambah Mata Pelajaran
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Kode</th>
                  <th className="py-3 px-4 font-semibold">Mata Pelajaran</th>
                  <th className="py-3 px-4 font-semibold">Tingkat</th>
                  <th className="py-3 px-4 font-semibold text-right">KKM</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((subj) => (
                  <tr key={subj.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-[#0F2547] whitespace-nowrap">
                      {subj.code}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{subj.name}</div>
                      {subj.description && (
                        <div className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                          {subj.description}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap tabular-nums">
                      Kelas {subj.gradeLevel}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      {subj.kkm}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium">
                      {subj.isActive ? (
                        <span className="text-emerald-700">Aktif</span>
                      ) : (
                        <span className="text-slate-500">Nonaktif</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {confirmDeleteId === subj.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDelete(subj.id)}
                            className="p-1.5 rounded-md text-white bg-red-600 hover:bg-red-700"
                            title="Konfirmasi hapus"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="p-1.5 rounded-md text-slate-600 bg-slate-100 hover:bg-slate-200"
                            title="Batal"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditForm(subj)}
                            className="p-1.5 rounded-md text-slate-600 hover:text-[#2563EB] hover:bg-blue-50"
                            aria-label={`Edit ${subj.name}`}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(subj.id)}
                            className="p-1.5 rounded-md text-slate-600 hover:text-red-600 hover:bg-red-50"
                            aria-label={`Hapus ${subj.name}`}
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

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display font-semibold text-base text-[#0F2547]">
                {editingSubject ? 'Edit Mata Pelajaran' : 'Tambah Mata Pelajaran'}
              </h2>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kode</label>
                  <input
                    type="text"
                    required
                    maxLength={20}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="MTK-5"
                    className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nama Mata Pelajaran
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Matematika"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tingkat Kelas
                  </label>
                  <select
                    value={gradeLevel}
                    onChange={(e) => setGradeLevel(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {[1, 2, 3, 4, 5, 6].map((g) => (
                      <option key={g} value={g}>
                        Kelas {g}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    KKM / Batas Ketuntasan (0–100)
                  </label>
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
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Deskripsi / Lingkup Materi (Opsional)
                </label>
                <textarea
                  rows={3}
                  maxLength={400}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ringkasan capaian pembelajaran mata pelajaran..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg resize-none"
                />
              </div>

              {editingSubject && (
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="rounded border-slate-300 text-[#2563EB]"
                  />
                  <span>Mata pelajaran aktif</span>
                </label>
              )}

              <div className="pt-3 flex items-center justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : editingSubject ? 'Simpan Perubahan' : 'Simpan Mapel'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
