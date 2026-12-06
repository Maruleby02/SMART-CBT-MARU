import { AlertCircle, ArrowRight, KeyRound, ShieldCheck, UserCheck } from 'lucide-react';
import { SchoolLogo, SmartCbtMark } from '../components/BrandLogo';

interface LandingPortalProps {
  onTeacherSignIn: () => Promise<void>;
  onOpenStudentPortal: () => void;
  authError: string | null;
  loadingAuth: boolean;
}

export function LandingPortal({
  onTeacherSignIn,
  onOpenStudentPortal,
  authError,
  loadingAuth,
}: LandingPortalProps) {
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      {/* Top Bar Contract: 3 Clean Zones */}
      <header className="bg-white border-b border-slate-200 px-6 lg:px-10 h-16 flex items-center justify-between gap-8">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <SmartCbtMark size={32} />
          <span className="font-display font-bold text-lg text-[#0F2547] tracking-tight">
            SMART CBT
          </span>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <span className="whitespace-nowrap shrink-0">SDN 04 Popayato Barat</span>
          <span className="text-slate-300" aria-hidden="true">/</span>
          <span className="whitespace-nowrap shrink-0">Kabupaten Pohuwato</span>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={onOpenStudentPortal}
            className="px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Ruang Ujian Siswa
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-10 lg:py-16">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left Institutional Identity Panel */}
          <section className="lg:col-span-7 bg-[#0F2547] text-white rounded-2xl p-8 sm:p-10 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-4 mb-8">
                <div className="bg-white rounded-xl p-2 shrink-0">
                  <SchoolLogo size={60} />
                </div>
                <div>
                  <div className="text-xs font-medium text-blue-200 tracking-wide">
                    NSS 1013003130003 · NPSN 40500766
                  </div>
                  <h1 className="font-display font-bold text-2xl sm:text-3xl text-white mt-0.5 text-balance">
                    SDN 04 Popayato Barat
                  </h1>
                  <p className="text-sm text-blue-100/80 mt-1">
                    Kreatif Inovatif dan Berakhlak Mulia
                  </p>
                </div>
              </div>

              <h2 className="font-display font-bold text-2xl sm:text-3xl leading-tight text-balance mb-4">
                Sistem Asesmen Digital Berbantuan Kecerdasan Artifisial
              </h2>
              <p className="text-sm sm:text-base text-blue-100/85 leading-relaxed max-w-xl">
                SMART CBT membantu guru mengelola data kelas, menyinkronkan peserta didik secara otomatis, mengonversi naskah soal Word dengan Gemini AI, serta menyelenggarakan ujian digital yang aman pada Chromebook, laptop, dan HP Android.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-8 mt-8 border-t border-white/15">
              <div>
                <div className="text-xs text-blue-200/80">Fokus Uji Coba</div>
                <div className="font-display font-semibold text-base mt-1 tabular-nums">
                  Kelas V · 14 Siswa
                </div>
              </div>
              <div>
                <div className="text-xs text-blue-200/80">Perangkat Utama</div>
                <div className="font-display font-semibold text-base mt-1">
                  Chromebook & HP
                </div>
              </div>
              <div>
                <div className="text-xs text-blue-200/80">Skalabilitas</div>
                <div className="font-display font-semibold text-base mt-1">
                  Multi-Guru & Kelas
                </div>
              </div>
            </div>
          </section>

          {/* Right Dual Access Panel */}
          <section className="lg:col-span-5 flex flex-col gap-5">
            {/* Teacher Portal Login */}
            <div className="bg-white border border-slate-200 rounded-2xl p-7 flex-1 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2.5 text-[#0F2547] mb-3">
                  <ShieldCheck className="w-5 h-5 text-[#2563EB]" />
                  <h3 className="font-display font-bold text-lg">Dashboard Guru & Admin</h3>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed mb-6">
                  Masuk dengan akun Google terdaftar untuk mengelola kelas, sinkronisasi otomatis data siswa, mata pelajaran, bank soal, dan laporan asesmen.
                </p>

                {authError && (
                  <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{authError}</span>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => void onTeacherSignIn()}
                disabled={loadingAuth}
                className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3 text-sm font-semibold text-white bg-[#0F2547] hover:bg-[#163360] rounded-xl transition-colors disabled:opacity-60"
              >
                <UserCheck className="w-4 h-4" />
                <span>{loadingAuth ? 'Memeriksa Sesi...' : 'Masuk dengan Akun Google Guru'}</span>
              </button>
            </div>

            {/* Student Portal Access */}
            <div className="bg-white border border-slate-200 rounded-2xl p-7 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2.5 text-[#0F2547] mb-2">
                  <KeyRound className="w-5 h-5 text-emerald-600" />
                  <h3 className="font-display font-bold text-lg">Ruang Ujian Peserta Didik</h3>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed mb-5">
                  Siswa tidak memerlukan akun Google. Cukup masukkan kode ujian, pilih nama peserta, dan masukkan PIN bila diaktifkan guru.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenStudentPortal}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-[#0F2547] bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
              >
                <span>Buka Halaman Masuk Siswa</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </section>
        </div>
      </main>

      <footer className="py-4 px-6 text-center text-xs text-slate-500 border-t border-slate-200 bg-white">
        SMART CBT — Smart Computer Based Test · SDN 04 Popayato Barat · Kabupaten Pohuwato
      </footer>
    </div>
  );
}
