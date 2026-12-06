import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { formatUserFriendlyError } from '../firebase/errorHandler';
import {
  createStudent,
  deleteStudent,
  generateRandomPin,
  updateStudent,
} from '../services/cbtService';
import { exportStudentsToExcel } from '../services/studentSyncService';
import type {
  ClassRoom,
  GenderValue,
  SchoolSetting,
  Student,
  StudentStatus,
} from '../types/cbt';

interface StudentsPageProps {
  students: Student[];
  classes: ClassRoom[];
  schoolSetting: SchoolSetting | null;
  ownerId: string;
  actorEmail: string;
  initializingPilot: boolean;
  onOpenSyncModal: () => void;
  onInitializePilot: () => void;
}

export function StudentsPage({
  students,
  classes,
  schoolSetting,
  ownerId,
  actorEmail,
  initializingPilot,
  onOpenSyncModal,
  onInitializePilot,
}: StudentsPageProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showPins, setShowPins] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [nisn, setNisn] = useState('');
  const [nis, setNis] = useState('');
  const [fullName, setFullName] = useState('');
  const [gender, setGender] = useState<GenderValue>('L');
  const [classId, setClassId] = useState(classes[0]?.id ?? '');
  const [participantNumber, setParticipantNumber] = useState('');
  const [pin, setPin] = useState('');
  const [status, setStatus] = useState<StudentStatus>('active');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const openCreateForm = () => {
    const defaultClass = classes[0];
    setEditingStudent(null);
    setNisn('');
    setNis('');
    setFullName('');
    setGender('L');
    setClassId(defaultClass?.id ?? '');
    const nextNum = String(students.length + 1).padStart(2, '0');
    setParticipantNumber(`CBT-V-${nextNum}`);
    setPin(generateRandomPin());
    setStatus('active');
    setErrorMsg(null);
    setShowForm(true);
  };

  const openEditForm = (stu: Student) => {
    setEditingStudent(stu);
    setNisn(stu.nisn || '');
    setNis(stu.nis || '');
    setFullName(stu.fullName);
    setGender(stu.gender);
    setClassId(stu.classId);
    setParticipantNumber(stu.participantNumber);
    setPin(stu.pin);
    setStatus(stu.status);
    setErrorMsg(null);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const matchedClass = classes.find((c) => c.id === classId);
    if (!matchedClass) {
      setErrorMsg('Pilih kelas yang valid terlebih dahulu.');
      return;
    }
    if (fullName.trim().length < 2) {
      setErrorMsg('Nama lengkap minimal 2 karakter.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      if (editingStudent) {
        await updateStudent(editingStudent.id, {
          nisn,
          nis,
          fullName,
          gender,
          classId: matchedClass.id,
          className: matchedClass.name,
          participantNumber,
          pin: pin || generateRandomPin(),
          status,
        });
      } else {
        await createStudent({
          nisn,
          nis,
          fullName,
          gender,
          classId: matchedClass.id,
          className: matchedClass.name,
          participantNumber,
          pin: pin || generateRandomPin(),
          status,
          syncSource: 'manual',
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
      await deleteStudent(id);
      setConfirmDeleteId(null);
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err));
    }
  };

  const filtered = students.filter((s) => {
    const matchSearch =
      s.fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (s.nisn || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.participantNumber.toLowerCase().includes(searchTerm.toLowerCase());
    const matchClass = classFilter === 'all' || s.classId === classFilter;
    const matchStatus = statusFilter === 'all' || s.status === statusFilter;
    return matchSearch && matchClass && matchStatus;
  });

  return (
    <div className="space-y-6">
      {/* Header Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-xl text-[#0F2547]">
            Data Peserta Didik & Sinkronisasi Otomatis
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Daftar siswa tersinkronisasi real-time antar perangkat Chromebook dan mendukung pembaruan massal Excel / CSV.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenSyncModal}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap"
          >
            <RefreshCw className="w-4 h-4" />
            Sinkronisasi Otomatis
          </button>
          <button
            type="button"
            onClick={() => exportStudentsToExcel(filtered)}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            Ekspor Excel
          </button>
          <button
            type="button"
            onClick={openCreateForm}
            disabled={classes.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Tambah Siswa
          </button>
        </div>
      </div>

      {/* Auto-Sync Status Strip */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs text-slate-600 leading-relaxed">
          <span className="font-semibold text-[#0F2547]">Status Sinkronisasi Otomatis:</span>{' '}
          <span>
            {schoolSetting?.autoSyncEnabled
              ? `Aktif (real-time Firestore + interval ${schoolSetting.autoSyncIntervalMinutes} menit)`
              : 'Mode manual'}
          </span>
          <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
          <span>{schoolSetting?.lastAutoSyncSummary || 'Siap menerima sinkronisasi Excel / Dapodik.'}</span>
        </div>
        {students.length === 0 && (
          <button
            type="button"
            onClick={onInitializePilot}
            disabled={initializingPilot}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] hover:underline whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {initializingPilot ? 'Menyiapkan...' : 'Inisialisasi 14 Siswa Pilot Kelas V'}
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari nama, NISN, atau nomor peserta..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
            />
          </div>

          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white text-slate-700"
          >
            <option value="all">Semua Kelas</option>
            {classes.map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white text-slate-700"
          >
            <option value="all">Semua Status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
            <option value="graduated">Lulus</option>
          </select>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <button
            type="button"
            onClick={() => setShowPins((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
          >
            {showPins ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {showPins ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
          </button>
          <span className="text-xs text-slate-500 tabular-nums">
            {filtered.length} / {students.length} siswa
          </span>
        </div>
      </div>

      {/* Students Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-800">
              {students.length === 0
                ? 'Belum ada peserta didik terdaftar'
                : 'Tidak ada siswa yang cocok dengan filter pencarian'}
            </p>
            <p className="text-xs text-slate-500 mt-1 mb-5">
              {classes.length === 0
                ? 'Buat data kelas terlebih dahulu atau gunakan tombol inisialisasi pilot Kelas V.'
                : 'Tambahkan siswa manual atau gunakan fitur Sinkronisasi Otomatis dari berkas Excel / CSV.'}
            </p>
            {students.length === 0 && (
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onInitializePilot}
                  disabled={initializingPilot}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg"
                >
                  <Sparkles className="w-4 h-4" />
                  Inisialisasi Pilot Kelas V (14 Siswa)
                </button>
                <button
                  type="button"
                  onClick={onOpenSyncModal}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#2563EB] border border-blue-200 bg-blue-50/50 hover:bg-blue-50 rounded-lg"
                >
                  <RefreshCw className="w-4 h-4" />
                  Sinkron Excel / CSV
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">No Peserta</th>
                  <th className="py-3 px-4 font-semibold">Nama Lengkap</th>
                  <th className="py-3 px-4 font-semibold">NISN / NIS</th>
                  <th className="py-3 px-4 font-semibold">L/P</th>
                  <th className="py-3 px-4 font-semibold">Kelas</th>
                  <th className="py-3 px-4 font-semibold">PIN Peserta</th>
                  <th className="py-3 px-4 font-semibold">Status · Sumber</th>
                  <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((stu) => (
                  <tr key={stu.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-[#0F2547] tabular-nums whitespace-nowrap">
                      {stu.participantNumber}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">{stu.fullName}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {stu.nisn || '-'} {stu.nis ? `/ ${stu.nis}` : ''}
                    </td>
                    <td className="py-3 px-4 text-slate-700">{stu.gender}</td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{stu.className}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-800 tabular-nums">
                      {showPins ? stu.pin : '••••••'}
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <span
                        className={
                          stu.status === 'active'
                            ? 'text-emerald-700 font-medium'
                            : 'text-slate-500 font-medium'
                        }
                      >
                        {stu.status === 'active'
                          ? 'Aktif'
                          : stu.status === 'graduated'
                          ? 'Lulus'
                          : 'Nonaktif'}
                      </span>
                      <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                      <span className="text-slate-500">{stu.syncSource}</span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {confirmDeleteId === stu.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDelete(stu.id)}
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
                            onClick={() => openEditForm(stu)}
                            className="p-1.5 rounded-md text-slate-600 hover:text-[#2563EB] hover:bg-blue-50"
                            aria-label={`Edit ${stu.fullName}`}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(stu.id)}
                            className="p-1.5 rounded-md text-slate-600 hover:text-red-600 hover:bg-red-50"
                            aria-label={`Hapus ${stu.fullName}`}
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

      {/* Add / Edit Student Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display font-semibold text-base text-[#0F2547]">
                {editingStudent ? 'Edit Data Peserta Didik' : 'Tambah Peserta Didik'}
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
                  Nama Lengkap Siswa
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nama lengkap sesuai Dapodik"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">NISN</label>
                  <input
                    type="text"
                    maxLength={30}
                    value={nisn}
                    onChange={(e) => setNisn(e.target.value)}
                    placeholder="10 digit NISN"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">NIS</label>
                  <input
                    type="text"
                    maxLength={30}
                    value={nis}
                    onChange={(e) => setNis(e.target.value)}
                    placeholder="Nomor Induk"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kelas</label>
                  <select
                    required
                    value={classId}
                    onChange={(e) => setClassId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {classes.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Jenis Kelamin
                  </label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value as GenderValue)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="L">Laki-laki (L)</option>
                    <option value="P">Perempuan (P)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nomor Peserta CBT
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={40}
                    value={participantNumber}
                    onChange={(e) => setParticipantNumber(e.target.value)}
                    placeholder="CBT-V-01"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    PIN Peserta (4–12 karakter)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      required
                      minLength={4}
                      maxLength={12}
                      value={pin}
                      onChange={(e) => setPin(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setPin(generateRandomPin())}
                      className="px-2.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg shrink-0"
                      title="Acak PIN baru"
                    >
                      Acak
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as StudentStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="active">Aktif</option>
                  <option value="inactive">Nonaktif</option>
                  <option value="graduated">Lulus</option>
                </select>
              </div>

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
                  {submitting ? 'Menyimpan...' : editingStudent ? 'Simpan Perubahan' : 'Simpan Siswa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
