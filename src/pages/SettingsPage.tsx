import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Save, ShieldCheck, Users } from 'lucide-react';
import { SchoolLogo } from '../components/BrandLogo';
import { formatUserFriendlyError } from '../firebase/errorHandler';
import {
  listAllUsers,
  updateOwnTeacherProfile,
  updateSchoolSettings,
  updateTeacherAccess,
} from '../services/cbtService';
import type { SchoolSetting, SemesterValue, UserProfile } from '../types/cbt';

interface SettingsPageProps {
  profile: UserProfile;
  isAdmin: boolean;
  schoolSetting: SchoolSetting | null;
  onProfileUpdated: () => Promise<void>;
}

export function SettingsPage({
  profile,
  isAdmin,
  schoolSetting,
  onProfileUpdated,
}: SettingsPageProps) {
  // Teacher Profile State
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [nip, setNip] = useState(profile.nip || '');
  const [phone, setPhone] = useState(profile.phone || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // School Setting State (Admin)
  const [schoolName, setSchoolName] = useState(schoolSetting?.schoolName || 'SDN 04 POPAYATO BARAT');
  const [nss, setNss] = useState(schoolSetting?.nss || '1013003130003');
  const [npsn, setNpsn] = useState(schoolSetting?.npsn || '40500766');
  const [district, setDistrict] = useState(schoolSetting?.district || 'Kabupaten Pohuwato, Gorontalo');
  const [motto, setMotto] = useState(schoolSetting?.motto || 'Kreatif Inovatif dan Berakhlak Mulia');
  const [academicYear, setAcademicYear] = useState(schoolSetting?.academicYear || '2026/2027');
  const [activeSemester, setActiveSemester] = useState<SemesterValue>(
    schoolSetting?.activeSemester || '1'
  );
  const [defaultKkm, setDefaultKkm] = useState(schoolSetting?.defaultKkm ?? 75);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(
    schoolSetting?.autoSyncEnabled ?? true
  );
  const [autoSyncIntervalMinutes, setAutoSyncIntervalMinutes] = useState(
    schoolSetting?.autoSyncIntervalMinutes ?? 15
  );
  const [savingSchool, setSavingSchool] = useState(false);

  // Teacher RBAC list (Admin)
  const [teachers, setTeachers] = useState<UserProfile[]>([]);
  const [loadingTeachers, setLoadingTeachers] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  useEffect(() => {
    if (!schoolSetting) return;
    setSchoolName(schoolSetting.schoolName);
    setNss(schoolSetting.nss || '');
    setNpsn(schoolSetting.npsn || '');
    setDistrict(schoolSetting.district || '');
    setMotto(schoolSetting.motto || '');
    setAcademicYear(schoolSetting.academicYear);
    setActiveSemester(schoolSetting.activeSemester);
    setDefaultKkm(schoolSetting.defaultKkm);
    setAutoSyncEnabled(schoolSetting.autoSyncEnabled);
    setAutoSyncIntervalMinutes(schoolSetting.autoSyncIntervalMinutes);
  }, [schoolSetting]);

  useEffect(() => {
    if (!isAdmin) return;
    setLoadingTeachers(true);
    listAllUsers()
      .then((list) => setTeachers(list))
      .catch((err) => setFeedback({ type: 'error', message: formatUserFriendlyError(err) }))
      .finally(() => setLoadingTeachers(false));
  }, [isAdmin]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setFeedback(null);
    try {
      await updateOwnTeacherProfile(profile.uid, { displayName, nip, phone });
      await onProfileUpdated();
      setFeedback({ type: 'success', message: 'Profil guru berhasil diperbarui.' });
    } catch (err) {
      setFeedback({ type: 'error', message: formatUserFriendlyError(err) });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingSchool(true);
    setFeedback(null);
    try {
      await updateSchoolSettings({
        schoolName,
        nss,
        npsn,
        district,
        motto,
        academicYear,
        activeSemester,
        defaultKkm,
        autoSyncEnabled,
        autoSyncIntervalMinutes,
      });
      setFeedback({
        type: 'success',
        message: 'Identitas sekolah dan konfigurasi sinkronisasi otomatis berhasil disimpan.',
      });
    } catch (err) {
      setFeedback({ type: 'error', message: formatUserFriendlyError(err) });
    } finally {
      setSavingSchool(false);
    }
  };

  const handleRoleChange = async (
    target: UserProfile,
    newRole: 'admin' | 'teacher' | 'pending',
    newActive: boolean
  ) => {
    setFeedback(null);
    try {
      await updateTeacherAccess(target.uid, newRole, newActive);
      const updated = await listAllUsers();
      setTeachers(updated);
      setFeedback({
        type: 'success',
        message: `Hak akses ${target.displayName} berhasil diperbarui.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', message: formatUserFriendlyError(err) });
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display font-bold text-xl text-[#0F2547]">
          Pengaturan Lembaga, Profil Guru & Hak Akses
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Kelola identitas SDN 04 Popayato Barat, jadwal sinkronisasi otomatis, profil akun, dan hak akses multi-guru.
        </p>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2.5 p-3.5 rounded-lg border text-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* School Settings Card */}
        <form
          onSubmit={handleSaveSchool}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-center gap-4 pb-4 border-b border-slate-100">
            <SchoolLogo size={56} />
            <div>
              <h2 className="font-display font-semibold text-base text-[#0F2547]">
                Identitas Sekolah & Sinkronisasi Otomatis
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Logo resmi sekolah otomatis tampil di header dashboard, portal ujian, dan kop laporan.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nama Satuan Pendidikan
              </label>
              <input
                type="text"
                required
                disabled={!isAdmin}
                maxLength={160}
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">NSS</label>
              <input
                type="text"
                disabled={!isAdmin}
                maxLength={40}
                value={nss}
                onChange={(e) => setNss(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">NPSN</label>
              <input
                type="text"
                disabled={!isAdmin}
                maxLength={40}
                value={npsn}
                onChange={(e) => setNpsn(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Kabupaten / Wilayah
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                maxLength={120}
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Motto Sekolah</label>
              <input
                type="text"
                disabled={!isAdmin}
                maxLength={200}
                value={motto}
                onChange={(e) => setMotto(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tahun Pelajaran Aktif
              </label>
              <input
                type="text"
                required
                disabled={!isAdmin}
                maxLength={20}
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Semester & KKM Bawaan
              </label>
              <div className="grid grid-cols-2 gap-2">
                <select
                  disabled={!isAdmin}
                  value={activeSemester}
                  onChange={(e) => setActiveSemester(e.target.value as SemesterValue)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
                >
                  <option value="1">Semester 1</option>
                  <option value="2">Semester 2</option>
                </select>
                <input
                  type="number"
                  min={0}
                  max={100}
                  disabled={!isAdmin}
                  value={defaultKkm}
                  onChange={(e) => setDefaultKkm(Number(e.target.value))}
                  className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg disabled:bg-slate-50"
                />
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={autoSyncEnabled}
                onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                className="rounded border-slate-300 text-[#2563EB]"
              />
              <span>Sinkronisasi data siswa otomatis berkala</span>
            </label>
            <select
              disabled={!isAdmin || !autoSyncEnabled}
              value={autoSyncIntervalMinutes}
              onChange={(e) => setAutoSyncIntervalMinutes(Number(e.target.value))}
              className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white disabled:opacity-50"
            >
              <option value={5}>Setiap 5 menit</option>
              <option value={15}>Setiap 15 menit</option>
              <option value={30}>Setiap 30 menit</option>
              <option value={60}>Setiap 60 menit</option>
            </select>
          </div>

          {isAdmin && (
            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={savingSchool}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F2547] hover:bg-[#163360] rounded-lg disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                {savingSchool ? 'Menyimpan...' : 'Simpan Pengaturan Sekolah'}
              </button>
            </div>
          )}
        </form>

        {/* Teacher Account Profile Card */}
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100">
              <ShieldCheck className="w-5 h-5 text-[#2563EB]" />
              <div>
                <h2 className="font-display font-semibold text-base text-[#0F2547]">
                  Profil Akun Guru
                </h2>
                <p className="text-xs text-slate-500">
                  {profile.email} · Peran: {profile.role === 'admin' ? 'Administrator' : 'Guru'}
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap</label>
              <input
                type="text"
                required
                maxLength={120}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                NIP / NUPTK (Opsional)
              </label>
              <input
                type="text"
                maxLength={40}
                value={nip}
                onChange={(e) => setNip(e.target.value)}
                placeholder="Nomor Induk Pegawai"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nomor Telepon / WhatsApp (Opsional)
              </label>
              <input
                type="text"
                maxLength={30}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="08xxxxxxxxxx"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {savingProfile ? 'Menyimpan...' : 'Perbarui Profil'}
            </button>
          </div>
        </form>
      </div>

      {/* Multi-Teacher RBAC Panel (Admin Only) */}
      {isAdmin && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Users className="w-5 h-5 text-[#0F2547]" />
              <div>
                <h2 className="font-display font-semibold text-base text-[#0F2547]">
                  Manajemen Hak Akses Guru (Multi-Guru)
                </h2>
                <p className="text-xs text-slate-500">
                  Siap menambah seluruh guru SDN 04 Popayato Barat. Akun guru baru otomatis berstatus menunggu persetujuan admin.
                </p>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Nama Guru</th>
                  <th className="py-3 px-4 font-semibold">Email</th>
                  <th className="py-3 px-4 font-semibold">Peran</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Pengaturan Akses</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingTeachers ? (
                  <tr>
                    <td colSpan={5} className="py-6 px-4 text-center text-xs text-slate-500">
                      Memuat daftar akun guru...
                    </td>
                  </tr>
                ) : (
                  teachers.map((t) => (
                    <tr key={t.uid} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-medium text-slate-900">{t.displayName}</td>
                      <td className="py-3 px-4 text-slate-600">{t.email}</td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-800">
                        {t.role === 'admin'
                          ? 'Administrator'
                          : t.role === 'teacher'
                          ? 'Guru Pengampu'
                          : 'Menunggu Persetujuan'}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium">
                        {t.isActive ? (
                          <span className="text-emerald-700">Aktif</span>
                        ) : (
                          <span className="text-amber-700">Nonaktif</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {t.uid === profile.uid ? (
                          <span className="text-xs text-slate-400">Akun aktif Anda</span>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            <select
                              value={t.role}
                              onChange={(e) =>
                                void handleRoleChange(
                                  t,
                                  e.target.value as 'admin' | 'teacher' | 'pending',
                                  e.target.value !== 'pending'
                                )
                              }
                              className="text-xs border border-slate-300 rounded-md px-2 py-1 bg-white"
                            >
                              <option value="pending">Pending</option>
                              <option value="teacher">Guru</option>
                              <option value="admin">Admin</option>
                            </select>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
