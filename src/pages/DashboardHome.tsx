import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Clock,
  Database,
  RefreshCw,
  School,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DashboardExtraCounts } from '../services/cbtService';
import type {
  AuditLog,
  ClassRoom,
  SchoolSetting,
  Student,
  Subject,
  TeacherNavKey,
} from '../types/cbt';

interface DashboardHomeProps {
  classes: ClassRoom[];
  students: Student[];
  subjects: Subject[];
  auditLogs: AuditLog[];
  schoolSetting: SchoolSetting | null;
  extraCounts: DashboardExtraCounts;
  initializingPilot: boolean;
  onInitializePilot: () => void;
  onNavigate: (nav: TeacherNavKey) => void;
  onOpenSyncModal: () => void;
}

export function DashboardHome({
  classes,
  students,
  subjects,
  auditLogs,
  schoolSetting,
  extraCounts,
  initializingPilot,
  onInitializePilot,
  onNavigate,
  onOpenSyncModal,
}: DashboardHomeProps) {
  const activeStudents = students.filter((s) => s.status === 'active').length;
  const activeClasses = classes.filter((c) => c.isActive).length;

  const kpiCards = [
    { label: 'Total Peserta Didik', value: String(activeStudents), sub: `${students.length} terdaftar`, icon: Users, accent: 'text-[#2563EB]' },
    { label: 'Total Kelas / Rombel', value: String(activeClasses), sub: `${classes.length} rombel`, icon: School, accent: 'text-[#0F2547]' },
    { label: 'Total Bank Soal', value: String(extraCounts.questionBankCount), sub: '5 bentuk soal CBT', icon: Database, accent: 'text-slate-700' },
    { label: 'Total Ujian', value: String(extraCounts.totalExams), sub: 'Terjadwal & langsung', icon: ClipboardList, accent: 'text-slate-700' },
    { label: 'Ujian Aktif', value: String(extraCounts.activeExams), sub: 'Sedang berlangsung', icon: Clock, accent: 'text-emerald-600' },
    { label: 'Ujian Selesai', value: String(extraCounts.completedExams), sub: 'Siap rekap nilai', icon: CheckCircle2, accent: 'text-emerald-600' },
    { label: 'Sudah Mengerjakan', value: String(extraCounts.completedParticipants), sub: 'Peserta terekam', icon: Users, accent: 'text-blue-600' },
    { label: 'Belum Mengerjakan', value: String(extraCounts.pendingParticipants), sub: 'Menunggu sesi', icon: Users, accent: 'text-amber-600' },
    {
      label: 'Rata-rata Ujian Terakhir',
      value: extraCounts.lastExamAverage !== null ? extraCounts.lastExamAverage.toFixed(1) : '—',
      sub: `KKM Sekolah ${schoolSetting?.defaultKkm ?? 75}`,
      icon: BarChart3,
      accent: 'text-[#0F2547]',
    },
    {
      label: 'Mata Pelajaran Aktif',
      value: String(subjects.filter((s) => s.isActive).length),
      sub: `${subjects.length} mapel`,
      icon: BookOpen,
      accent: 'text-[#2563EB]',
    },
  ];

  // Real data visualization: Student distribution per class & Subject KKM readiness
  const chartData =
    classes.length > 0
      ? classes.map((cls) => ({
          name: cls.name,
          SiswaAktif: students.filter((s) => s.classId === cls.id && s.status === 'active').length,
          TargetPilot: cls.gradeLevel === 5 ? 14 : 20,
        }))
      : [
          {
            name: 'Belum Ada Kelas',
            SiswaAktif: 0,
            TargetPilot: 14,
          },
        ];

  const needsPilotSetup = classes.length === 0 && students.length === 0;

  return (
    <div className="space-y-8">
      {/* Pilot Setup Callout (Only shown when school data is empty) */}
      {needsPilotSetup && (
        <section className="bg-[#0F2547] text-white rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <h2 className="font-display font-bold text-lg text-white">
              Siapkan Data Awal Uji Coba Kelas V — SDN 04 Popayato Barat
            </h2>
            <p className="text-sm text-blue-100/85 max-w-2xl leading-relaxed">
              Database Firestore sudah aktif dan kosong. Anda dapat langsung menginisialisasi 1 rombongan belajar <strong>Kelas V</strong>, <strong>14 slot peserta didik</strong> lengkap dengan PIN ujian, serta <strong>6 mata pelajaran SD</strong> — atau menyinkronkan data dari berkas Excel Dapodik.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onInitializePilot}
              disabled={initializingPilot}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0F2547] bg-white hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4 text-[#2563EB]" />
              {initializingPilot ? 'Menyiapkan Data...' : 'Inisialisasi Pilot Kelas V (14 Siswa)'}
            </button>
            <button
              type="button"
              onClick={onOpenSyncModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-white/10 hover:bg-white/20 rounded-lg transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-4 h-4" />
              Sinkron Excel / CSV
            </button>
          </div>
        </section>
      )}

      {/* 10 KPI Metric Grid */}
      <section aria-label="Ringkasan Statistik Utama">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-4">
          <div>
            <h1 className="font-display font-bold text-xl text-[#0F2547]">
              Ringkasan Asesmen Digital
            </h1>
            <p className="text-sm text-slate-500">
              Data tersinkronisasi langsung dengan Cloud Firestore · {schoolSetting?.lastAutoSyncSummary || 'Sinkronisasi otomatis aktif'}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenSyncModal}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#2563EB] bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sinkronisasi Data Siswa
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
          {kpiCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.label}
                className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500 leading-snug">
                    {card.label}
                  </span>
                  <Icon className={`w-4 h-4 shrink-0 ${card.accent}`} />
                </div>
                <div>
                  <div className="font-display font-bold text-2xl text-slate-900 tabular-nums">
                    {card.value}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">{card.sub}</div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Chart + Quick Access & Audit Log */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Assessment & Roster Readiness Chart */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="font-display font-semibold text-base text-[#0F2547]">
                Grafik Kesiapan Peserta per Rombel & Hasil Asesmen
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Perbandingan peserta didik aktif terdaftar terhadap target uji coba sekolah.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('students')}
              className="text-xs font-medium text-[#2563EB] hover:underline whitespace-nowrap shrink-0"
            >
              Kelola Siswa
            </button>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} axisLine={{ stroke: '#CBD5E1' }} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="SiswaAktif" name="Siswa Aktif" fill="#2563EB" radius={[6, 6, 0, 0]} maxBarSize={48} />
                <Bar dataKey="TargetPilot" name="Kapasitas Target" fill="#CBD5E1" radius={[6, 6, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Quick Actions & Live Audit Log */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-6">
          <div>
            <h2 className="font-display font-semibold text-base text-[#0F2547] mb-3">
              Akses Cepat Guru
            </h2>
            <div className="divide-y divide-slate-100">
              {[
                { nav: 'ai-import' as TeacherNavKey, title: 'Import Soal Word AI (.docx)', desc: 'Unggah naskah Word & konversi otomatis dengan Gemini AI' },
                { nav: 'question-bank' as TeacherNavKey, title: 'Bank Soal Digital', desc: `${extraCounts.questionBankCount} butir soal tersedia untuk paket ujian` },
                { nav: 'exams' as TeacherNavKey, title: 'Manajemen & Kode Ujian', desc: `${extraCounts.activeExams} ujian aktif · ${extraCounts.totalExams} total ujian` },
                { nav: 'monitoring' as TeacherNavKey, title: 'Monitoring & Integritas Ujian', desc: 'Pantau kehadiran siswa & dasbor keamanan langsung' },
                { nav: 'results' as TeacherNavKey, title: 'Hasil, Koreksi & Laporan PDF/Excel', desc: 'Koreksi otomatis, nilai uraian, dan unduh laporan resmi' },
              ].map((item) => (
                <button
                  key={item.nav}
                  type="button"
                  onClick={() => onNavigate(item.nav)}
                  className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 px-2 -mx-2 rounded-lg transition-colors"
                >
                  <div>
                    <div className="text-sm font-medium text-slate-900">{item.title}</div>
                    <div className="text-xs text-slate-500">{item.desc}</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200">
            <h3 className="text-xs font-semibold text-slate-700 mb-3">
              Aktivitas Audit Terbaru
            </h3>
            {auditLogs.length === 0 ? (
              <p className="text-xs text-slate-500">
                Belum ada riwayat perubahan data pada sesi ini.
              </p>
            ) : (
              <ul className="space-y-2.5 max-h-40 overflow-y-auto pr-1">
                {auditLogs.slice(0, 5).map((log) => (
                  <li key={log.id} className="text-xs leading-snug">
                    <div className="text-slate-800 font-medium">{log.summary}</div>
                    <div className="text-slate-500 mt-0.5">
                      {log.actorEmail} · {log.action}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
