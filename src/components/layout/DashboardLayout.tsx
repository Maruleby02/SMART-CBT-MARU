import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  ClipboardList,
  Database,
  FileUp,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  School,
  Settings,
  Users,
  X,
} from 'lucide-react';
import type { SchoolSetting, TeacherNavKey, UserProfile } from '../../types/cbt';
import { SchoolLogo, SmartCbtMark } from '../BrandLogo';

interface DashboardLayoutProps {
  activeNav: TeacherNavKey;
  onSelectNav: (key: TeacherNavKey) => void;
  profile: UserProfile;
  schoolSetting: SchoolSetting | null;
  isSyncing: boolean;
  onManualSync: () => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

interface NavItem {
  key: TeacherNavKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  stage?: string;
}

const NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'students', label: 'Data Siswa', icon: Users },
  { key: 'classes', label: 'Data Kelas', icon: School },
  { key: 'subjects', label: 'Mata Pelajaran', icon: BookOpen },
  { key: 'ai-import', label: 'Import Soal Word AI', icon: FileUp },
  { key: 'question-bank', label: 'Bank Soal', icon: Database },
  { key: 'exams', label: 'Manajemen Ujian', icon: ClipboardList },
  { key: 'monitoring', label: 'Monitoring Ujian', icon: Activity },
  { key: 'results', label: 'Hasil dan Analisis', icon: BarChart3 },
  { key: 'settings', label: 'Pengaturan', icon: Settings },
];

const NAV_TITLES: Record<TeacherNavKey, string> = {
  dashboard: 'Dashboard Utama',
  students: 'Data Siswa & Sinkronisasi Otomatis',
  classes: 'Data Kelas / Rombel',
  subjects: 'Mata Pelajaran',
  'ai-import': 'AI Word to CBT Converter',
  'question-bank': 'Bank Soal',
  exams: 'Manajemen Ujian',
  monitoring: 'Monitoring & Keamanan Ujian',
  results: 'Hasil dan Analisis Asesmen',
  settings: 'Pengaturan Lembaga & Akun',
};

export function DashboardLayout({
  activeNav,
  onSelectNav,
  profile,
  schoolSetting,
  isSyncing,
  onManualSync,
  onSignOut,
  children,
}: DashboardLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNavClick = (key: TeacherNavKey) => {
    onSelectNav(key);
    setMobileMenuOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#0F2547] text-white">
      <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <SmartCbtMark size={36} />
          <div className="min-w-0">
            <div className="font-display font-bold text-base tracking-tight text-white truncate">
              SMART CBT
            </div>
            <div className="text-xs text-blue-200/80 truncate">
              Asesmen Digital
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-blue-200 hover:text-white hover:bg-white/10"
          aria-label="Tutup menu navigasi"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Menu Dashboard Guru">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeNav === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleNavClick(item.key)}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors text-left ${
                isActive
                  ? 'bg-[#2563EB] text-white'
                  : 'text-blue-100/80 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.stage && (
                <span className="text-[11px] text-blue-200/70 whitespace-nowrap shrink-0">
                  {item.stage}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-white/10">
        <button
          type="button"
          onClick={onSignOut}
          className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium text-red-200 hover:bg-red-500/15 hover:text-white transition-colors"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Keluar</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile / Small Chromebook Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-10">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Dashboard Header with Uploaded School Logo of SDN 04 Popayato Barat */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-1 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Buka menu navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 min-w-0">
              <SchoolLogo size={40} />
              <div className="min-w-0">
                <div className="font-display font-bold text-sm sm:text-base text-[#0F2547] truncate">
                  {schoolSetting?.schoolName || 'SDN 04 POPAYATO BARAT'}
                </div>
                <div className="text-xs text-slate-500 truncate">
                  {NAV_TITLES[activeNav]} · TA {schoolSetting?.academicYear || '2026/2027'} · Semester{' '}
                  {schoolSetting?.activeSemester || '1'}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={onManualSync}
              disabled={isSyncing}
              className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              title="Sinkronkan ulang jumlah siswa kelas & status data"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#2563EB] ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Menyinkronkan...' : 'Sinkron Otomatis Aktif'}</span>
            </button>

            <div className="h-6 w-px bg-slate-200 hidden sm:block" aria-hidden="true" />

            <button
              type="button"
              onClick={() => onSelectNav('settings')}
              className="flex items-center gap-2.5 text-left hover:opacity-85 transition-opacity min-w-0"
            >
              {profile.photoURL ? (
                <img
                  src={profile.photoURL}
                  alt={profile.displayName}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-[#0F2547] text-white text-xs font-semibold flex items-center justify-center shrink-0">
                  {profile.displayName.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="hidden md:block min-w-0">
                <div className="text-sm font-medium text-slate-900 truncate max-w-[160px]">
                  {profile.displayName}
                </div>
                <div className="text-xs text-slate-500 truncate">
                  {profile.role === 'admin' ? 'Administrator Guru' : 'Guru Pengampu'}
                </div>
              </div>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1360px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
