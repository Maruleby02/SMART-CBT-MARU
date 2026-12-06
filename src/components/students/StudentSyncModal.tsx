import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { formatUserFriendlyError } from '../../firebase/errorHandler';
import { reconcileClassStudentCounts, updateSchoolSettings } from '../../services/cbtService';
import {
  commitSyncedStudents,
  downloadStudentSyncTemplate,
  parseStudentSpreadsheet,
} from '../../services/studentSyncService';
import type {
  ClassRoom,
  ParsedSyncStudentRow,
  SchoolSetting,
  Student,
  StudentSyncSummary,
} from '../../types/cbt';

interface StudentSyncModalProps {
  open: boolean;
  onClose: () => void;
  classes: ClassRoom[];
  students: Student[];
  schoolSetting: SchoolSetting | null;
  ownerId: string;
  actorEmail: string;
  onSyncCompleted: (summary: StudentSyncSummary) => void;
}

export function StudentSyncModal({
  open,
  onClose,
  classes,
  students,
  schoolSetting,
  ownerId,
  actorEmail,
  onSyncCompleted,
}: StudentSyncModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.id ?? '');
  const [fileName, setFileName] = useState<string>('');
  const [parsedRows, setParsedRows] = useState<ParsedSyncStudentRow[]>([]);
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [summary, setSummary] = useState<StudentSyncSummary | null>(null);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(
    schoolSetting?.autoSyncEnabled ?? true
  );
  const [intervalMinutes, setIntervalMinutes] = useState<number>(
    schoolSetting?.autoSyncIntervalMinutes ?? 15
  );
  const [savingConfig, setSavingConfig] = useState(false);

  if (!open) return null;

  const fallbackClassId = selectedClassId || classes[0]?.id || '';

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setSummary(null);

    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['xlsx', 'xls', 'csv'].includes(ext)) {
      setErrorMsg('Format berkas tidak didukung. Unggah berkas Excel (.xlsx / .xls) atau CSV (.csv).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Ukuran berkas melebihi batas 5 MB.');
      return;
    }

    setParsing(true);
    setFileName(file.name);
    try {
      const rows = await parseStudentSpreadsheet(file, students, classes, fallbackClassId);
      setParsedRows(rows);
    } catch (err) {
      setParsedRows([]);
      setErrorMsg(formatUserFriendlyError(err));
    } finally {
      setParsing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleCommitSync = async () => {
    if (parsedRows.length === 0) return;
    setCommitting(true);
    setErrorMsg(null);
    try {
      const ext = fileName.split('.').pop()?.toLowerCase();
      const result = await commitSyncedStudents({
        rows: parsedRows,
        syncSource: ext === 'csv' ? 'csv' : 'excel',
        ownerId,
        actorEmail,
      });
      await reconcileClassStudentCounts(classes, students);
      setSummary(result);
      onSyncCompleted(result);
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err));
    } finally {
      setCommitting(false);
    }
  };

  const handleSaveAutoSyncSchedule = async () => {
    setSavingConfig(true);
    setErrorMsg(null);
    try {
      await updateSchoolSettings({
        autoSyncEnabled,
        autoSyncIntervalMinutes: intervalMinutes,
        autoSyncStatus: 'synced',
        lastAutoSyncSummary: autoSyncEnabled
          ? `Sinkronisasi otomatis aktif setiap ${intervalMinutes} menit + pembaruan real-time Firestore.`
          : 'Sinkronisasi otomatis terjadwal dijeda (mode manual).',
      });
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err));
    } finally {
      setSavingConfig(false);
    }
  };

  const newCount = parsedRows.filter((r) => r.action === 'new').length;
  const updateCount = parsedRows.filter((r) => r.action === 'update').length;
  const unchangedCount = parsedRows.filter((r) => r.action === 'unchanged').length;
  const invalidCount = parsedRows.filter((r) => r.action === 'invalid').length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display font-semibold text-lg text-[#0F2547]">
              Sinkronisasi Data Siswa Otomatis
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Deteksi otomatis NISN, pencegahan duplikasi, dan penyelarasan data lintas perangkat SDN 04 Popayato Barat.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Tutup dialog sinkronisasi"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {/* Auto-Sync Realtime & Interval Configuration */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-slate-900">
                Jadwal Sinkronisasi Otomatis & Penyelarasan Kelas
              </div>
              <p className="text-xs text-slate-600">
                Setiap perubahan data siswa otomatis tersinkronisasi secara real-time ke seluruh Chromebook dan perangkat ujian.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSyncEnabled}
                  onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                  className="rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                />
                <span>Aktifkan</span>
              </label>
              <select
                value={intervalMinutes}
                onChange={(e) => setIntervalMinutes(Number(e.target.value))}
                disabled={!autoSyncEnabled}
                className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white text-slate-700 disabled:opacity-50"
              >
                <option value={5}>Setiap 5 menit</option>
                <option value={15}>Setiap 15 menit</option>
                <option value={30}>Setiap 30 menit</option>
                <option value={60}>Setiap 60 menit</option>
              </select>
              <button
                type="button"
                onClick={handleSaveAutoSyncSchedule}
                disabled={savingConfig}
                className="px-3 py-1.5 text-xs font-medium text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
              >
                {savingConfig ? 'Menyimpan...' : 'Simpan Jadwal'}
              </button>
            </div>
          </div>

          {/* Bulk Excel / CSV Dapodik Auto-Sync Section */}
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Sinkronisasi Massal Berkas Dapodik / Excel (.xlsx, .csv)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Siswa dengan NISN atau nama yang sama di kelas yang sama akan diperbarui otomatis tanpa menggandakan data.
                </p>
              </div>
              <button
                type="button"
                onClick={downloadStudentSyncTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#2563EB] border border-blue-200 bg-blue-50/50 hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh Template Excel
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Kelas Bawaan (jika kolom Kelas kosong)
                </label>
                <select
                  value={fallbackClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white text-slate-900"
                >
                  {classes.length === 0 ? (
                    <option value="">Belum ada kelas</option>
                  ) : (
                    classes.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name} (TA {cls.academicYear})
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Pilih Berkas Excel / CSV
                </label>
                <div className="flex items-center gap-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleFileSelected}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={classes.length === 0 || parsing}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <Upload className="w-4 h-4" />
                    {parsing ? 'Membaca berkas...' : 'Pilih Berkas Excel / CSV'}
                  </button>
                  {fileName && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 truncate">
                      <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="truncate">{fileName}</span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {summary && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <div>
                  <div className="font-semibold">Sinkronisasi Data Siswa Berhasil</div>
                  <div className="mt-0.5 tabular-nums">
                    {summary.created} siswa baru ditambahkan · {summary.updated} data diperbarui ·{' '}
                    {summary.unchanged} sudah sinkron · {summary.skippedInvalid} dilewati.
                  </div>
                </div>
              </div>
            )}

            {parsedRows.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
                  <span>
                    Pratinjau Deteksi Perubahan ({parsedRows.length} baris):
                  </span>
                  <div className="flex items-center gap-3 font-medium">
                    <span className="text-emerald-700">Baru: {newCount}</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-blue-700">Perbarui: {updateCount}</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-500">Sudah Sinkron: {unchangedCount}</span>
                    {invalidCount > 0 && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="text-red-600">Tidak Valid: {invalidCount}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-64">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">Baris</th>
                        <th className="py-2.5 px-3 font-semibold">Status Deteksi</th>
                        <th className="py-2.5 px-3 font-semibold">NISN</th>
                        <th className="py-2.5 px-3 font-semibold">Nama Lengkap</th>
                        <th className="py-2.5 px-3 font-semibold">L/P</th>
                        <th className="py-2.5 px-3 font-semibold">Kelas</th>
                        <th className="py-2.5 px-3 font-semibold">No Peserta</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parsedRows.map((row) => (
                        <tr key={`${row.rowNumber}-${row.syncKey}`} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3 tabular-nums text-slate-500">{row.rowNumber}</td>
                          <td className="py-2 px-3 font-medium whitespace-nowrap">
                            {row.action === 'new' && (
                              <span className="text-emerald-700">Tambah Baru</span>
                            )}
                            {row.action === 'update' && (
                              <span className="text-blue-700">Perbarui Data</span>
                            )}
                            {row.action === 'unchanged' && (
                              <span className="text-slate-500">Sudah Sinkron</span>
                            )}
                            {row.action === 'invalid' && (
                              <span className="text-red-600" title={row.errorMessage}>
                                Tidak Valid
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-700">
                            {row.nisn || '-'}
                          </td>
                          <td className="py-2 px-3 font-medium text-slate-900">
                            {row.fullName}
                            {row.errorMessage && (
                              <div className="text-[11px] font-normal text-red-600">
                                {row.errorMessage}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3 text-slate-700">{row.gender}</td>
                          <td className="py-2 px-3 text-slate-700">{row.className}</td>
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-700">
                            {row.participantNumber}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-4">
          <span className="text-xs text-slate-500">
            Sinkronisasi menggunakan kunci idempotensi NISN untuk mencegah data ganda.
          </span>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200/70 rounded-lg transition-colors"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={handleCommitSync}
              disabled={committing || newCount + updateCount === 0}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${committing ? 'animate-spin' : ''}`} />
              {committing
                ? 'Menyinkronkan...'
                : `Jalankan Sinkronisasi (${newCount + updateCount})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
