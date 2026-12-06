import React, { useState } from 'react';
import { AlertCircle, Check, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { formatUserFriendlyError } from '../firebase/errorHandler';
import {
  createClassRoom,
  deleteClassRoom,
  updateClassRoom,
} from '../services/cbtService';
import type { ClassRoom, SemesterValue, Student } from '../types/cbt';

interface ClassesPageProps {
  classes: ClassRoom[];
  students: Student[];
  ownerId: string;
  actorEmail: string;
  defaultAcademicYear: string;
  defaultSemester: SemesterValue;
  defaultTeacherName: string;
}

export function ClassesPage({
  classes,
  students,
  ownerId,
  actorEmail,
  defaultAcademicYear,
  defaultSemester,
  defaultTeacherName,
}: ClassesPageProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassRoom | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [gradeLevel, setGradeLevel] = useState(5);
  const [academicYear, setAcademicYear] = useState(defaultAcademicYear);
  const [semester, setSemester] = useState<SemesterValue>(defaultSemester);
  const [homeroomTeacherName, setHomeroomTeacherName] = useState(defaultTeacherName);
  const [isActive, setIsActive] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const openCreateForm = () => {
    setEditingClass(null);
    setName('');
    setGradeLevel(5);
    setAcademicYear(defaultAcademicYear);
    setSemester(defaultSemester);
    setHomeroomTeacherName(defaultTeacherName);
    setIsActive(true);
    setErrorMsg(null);
    setShowForm(true);
  };

  const openEditForm = (cls: ClassRoom) => {
    setEditingClass(cls);
    setName(cls.name);
    setGradeLevel(cls.gradeLevel);
    setAcademicYear(cls.academicYear);
    setSemester(cls.semester);
    setHomeroomTeacherName(cls.homeroomTeacherName || '');
    setIsActive(cls.isActive);
    setErrorMsg(null);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg('Nama kelas wajib diisi.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      if (editingClass) {
        await updateClassRoom(editingClass.id, {
          name,
          gradeLevel,
          academicYear,
          semester,
          homeroomTeacherName,
          isActive,
        });
      } else {
        await createClassRoom({
          name,
          gradeLevel,
          academicYear,
          semester,
          homeroomTeacherName,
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

  const handleDelete = async (cls: ClassRoom) => {
    const enrolled = students.filter((s) => s.classId === cls.id).length;
    if (enrolled > 0) {
      setErrorMsg(
        `Kelas ${cls.name} masih memiliki ${enrolled} siswa terdaftar. Pindahkan atau hapus siswa terlebih dahulu.`
      );
      setConfirmDeleteId(null);
      return;
    }
    setErrorMsg(null);
    try {
      await deleteClassRoom(cls.id);
      setConfirmDeleteId(null);
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err));
    }
  };

  const filtered = classes.filter(
    (c) =>
      c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.academicYear.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (c.homeroomTeacherName || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-xl text-[#0F2547]">
            Data Kelas / Rombongan Belajar
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Kelola rombel Kelas I hingga Kelas VI SDN 04 Popayato Barat dengan jumlah siswa tersinkronisasi otomatis.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Tambah Kelas
        </button>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Search Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari nama kelas, tahun pelajaran, atau wali kelas..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
          />
        </div>
        <div className="text-xs text-slate-500 tabular-nums">
          Menampilkan {filtered.length} dari {classes.length} kelas
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-800">Belum ada data kelas</p>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Tambahkan Kelas V untuk memulai uji coba SMART CBT SDN 04 Popayato Barat.
            </p>
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg"
            >
              <Plus className="w-4 h-4" />
              Tambah Kelas Pertama
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Nama Kelas</th>
                  <th className="py-3 px-4 font-semibold">Tingkat</th>
                  <th className="py-3 px-4 font-semibold">Tahun Pelajaran</th>
                  <th className="py-3 px-4 font-semibold">Wali Kelas</th>
                  <th className="py-3 px-4 font-semibold text-right">Siswa Aktif</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((cls) => {
                  const liveCount = students.filter(
                    (s) => s.classId === cls.id && s.status === 'active'
                  ).length;
                  return (
                    <tr key={cls.id} className="hover:bg-slate-50/80">
                      <td className="py-3 px-4 font-semibold text-slate-900">{cls.name}</td>
                      <td className="py-3 px-4 text-slate-700 tabular-nums">
                        Tingkat {cls.gradeLevel}
                      </td>
                      <td className="py-3 px-4 text-slate-700 tabular-nums">
                        {cls.academicYear} · Smt {cls.semester}
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        {cls.homeroomTeacherName || '-'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {liveCount}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium">
                        {cls.isActive ? (
                          <span className="text-emerald-700">Aktif</span>
                        ) : (
                          <span className="text-slate-500">Arsip</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {confirmDeleteId === cls.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleDelete(cls)}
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
                              onClick={() => openEditForm(cls)}
                              className="p-1.5 rounded-md text-slate-600 hover:text-[#2563EB] hover:bg-blue-50"
                              aria-label={`Edit ${cls.name}`}
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(cls.id)}
                              className="p-1.5 rounded-md text-slate-600 hover:text-red-600 hover:bg-red-50"
                              aria-label={`Hapus ${cls.name}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display font-semibold text-base text-[#0F2547]">
                {editingClass ? 'Edit Data Kelas' : 'Tambah Kelas Baru'}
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
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Kelas / Rombel
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Kelas V"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tingkat Kelas (SD 1–6)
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
                    Semester
                  </label>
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

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tahun Pelajaran
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={20}
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value)}
                    placeholder="2026/2027"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Wali Kelas
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={homeroomTeacherName}
                    onChange={(e) => setHomeroomTeacherName(e.target.value)}
                    placeholder="Nama wali kelas"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {editingClass && (
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="rounded border-slate-300 text-[#2563EB]"
                  />
                  <span>Kelas aktif digunakan untuk ujian</span>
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
                  {submitting ? 'Menyimpan...' : editingClass ? 'Simpan Perubahan' : 'Simpan Kelas'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
