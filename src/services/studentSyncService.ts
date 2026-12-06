import * as XLSX from 'xlsx';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../firebase/config';
import { handleFirestoreError, OperationType } from '../firebase/errorHandler';
import type {
  ClassRoom,
  GenderValue,
  ParsedSyncStudentRow,
  SemesterValue,
  Student,
  StudentStatus,
  StudentSyncSource,
  StudentSyncSummary,
  Subject,
} from '../types/cbt';
import {
  buildStudentSyncKey,
  generateRandomPin,
  generateSafeId,
  recordAuditLog,
  updateSchoolSettings,
} from './cbtService';

const HEADER_ALIASES = {
  nisn: ['nisn', 'no nisn', 'nomor nisn'],
  nis: ['nis', 'nipd', 'no induk', 'nomor induk'],
  fullName: ['nama', 'nama lengkap', 'nama siswa', 'nama peserta', 'peserta didik', 'full_name', 'fullname'],
  gender: ['jk', 'l/p', 'jenis kelamin', 'gender', 'kelamin'],
  className: ['kelas', 'rombel', 'rombongan belajar', 'class', 'nama kelas'],
  participantNumber: ['no peserta', 'nomor peserta', 'kode peserta', 'participant_number', 'no ujian'],
  pin: ['pin', 'pin peserta', 'kode pin', 'token'],
  status: ['status', 'keaktifan'],
};

function normalizeHeader(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9/ ]/g, '').trim();
}

function findColumnValue(row: Record<string, unknown>, aliases: string[]): string {
  for (const [key, val] of Object.entries(row)) {
    const norm = normalizeHeader(key);
    if (aliases.includes(norm)) {
      return String(val ?? '').trim();
    }
  }
  return '';
}

function normalizeGender(raw: string): GenderValue {
  const val = raw.trim().toLowerCase();
  if (val.startsWith('p') || val.includes('wanita') || val.includes('perempuan') || val === 'f') {
    return 'P';
  }
  return 'L';
}

function normalizeStatus(raw: string): StudentStatus {
  const val = raw.trim().toLowerCase();
  if (val === 'inactive' || val === 'nonaktif' || val === 'tidak aktif') return 'inactive';
  if (val === 'graduated' || val === 'lulus') return 'graduated';
  return 'active';
}

export async function parseStudentSpreadsheet(
  file: File,
  existingStudents: Student[],
  classes: ClassRoom[],
  fallbackClassId: string
): Promise<ParsedSyncStudentRow[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Berkas tidak memiliki lembar kerja (sheet) yang dapat dibaca.');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  if (rawRows.length === 0) {
    throw new Error('Berkas kosong atau tidak memiliki baris data siswa.');
  }

  const classByName = new Map<string, ClassRoom>();
  const classById = new Map<string, ClassRoom>();
  for (const cls of classes) {
    classByName.set(cls.name.trim().toLowerCase(), cls);
    classById.set(cls.id, cls);
  }

  const existingBySyncKey = new Map<string, Student>();
  const existingByNisn = new Map<string, Student>();
  for (const stu of existingStudents) {
    existingBySyncKey.set(stu.syncKey, stu);
    if (stu.nisn) {
      existingByNisn.set(stu.nisn.replace(/\D/g, ''), stu);
    }
  }

  const fallbackClass = classById.get(fallbackClassId) ?? classes[0];
  const parsed: ParsedSyncStudentRow[] = [];

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 2;
    const fullName = findColumnValue(raw, HEADER_ALIASES.fullName);
    const nisn = findColumnValue(raw, HEADER_ALIASES.nisn).replace(/\s+/g, '');
    const nis = findColumnValue(raw, HEADER_ALIASES.nis).replace(/\s+/g, '');
    const genderRaw = findColumnValue(raw, HEADER_ALIASES.gender);
    const classNameRaw = findColumnValue(raw, HEADER_ALIASES.className);
    const participantRaw = findColumnValue(raw, HEADER_ALIASES.participantNumber);
    const pinRaw = findColumnValue(raw, HEADER_ALIASES.pin).replace(/\s+/g, '');
    const statusRaw = findColumnValue(raw, HEADER_ALIASES.status);

    const matchedClass =
      (classNameRaw ? classByName.get(classNameRaw.trim().toLowerCase()) : undefined) ?? fallbackClass;

    if (!fullName || fullName.length < 2) {
      parsed.push({
        rowNumber,
        nisn,
        nis,
        fullName: fullName || '(Kosong)',
        gender: normalizeGender(genderRaw),
        className: classNameRaw || fallbackClass?.name || '-',
        participantNumber: participantRaw || '-',
        pin: pinRaw || '',
        status: normalizeStatus(statusRaw),
        syncKey: '',
        action: 'invalid',
        errorMessage: 'Nama lengkap wajib diisi minimal 2 karakter.',
      });
      return;
    }

    if (!matchedClass) {
      parsed.push({
        rowNumber,
        nisn,
        nis,
        fullName,
        gender: normalizeGender(genderRaw),
        className: classNameRaw || '-',
        participantNumber: participantRaw || '-',
        pin: pinRaw || '',
        status: normalizeStatus(statusRaw),
        syncKey: '',
        action: 'invalid',
        errorMessage: 'Kelas tujuan belum tersedia. Buat data kelas terlebih dahulu.',
      });
      return;
    }

    const gender = normalizeGender(genderRaw);
    const status = normalizeStatus(statusRaw);
    const syncKey = buildStudentSyncKey(nisn, matchedClass.id, fullName);
    const cleanNisnDigits = nisn.replace(/\D/g, '');

    const existing =
      (cleanNisnDigits.length >= 6 ? existingByNisn.get(cleanNisnDigits) : undefined) ??
      existingBySyncKey.get(syncKey);

    const participantNumber =
      participantRaw ||
      existing?.participantNumber ||
      `CBT-K${matchedClass.gradeLevel}-${String(idx + 1).padStart(2, '0')}`;

    const pin = pinRaw.length >= 4 ? pinRaw.slice(0, 12) : existing?.pin || generateRandomPin();

    let action: ParsedSyncStudentRow['action'] = 'new';
    if (existing) {
      const changed =
        existing.fullName !== fullName ||
        (existing.nisn || '') !== nisn ||
        (existing.nis || '') !== nis ||
        existing.gender !== gender ||
        existing.classId !== matchedClass.id ||
        existing.participantNumber !== participantNumber ||
        existing.status !== status ||
        (pinRaw.length >= 4 && existing.pin !== pin);
      action = changed ? 'update' : 'unchanged';
    }

    parsed.push({
      rowNumber,
      nisn,
      nis,
      fullName,
      gender,
      className: matchedClass.name,
      participantNumber,
      pin,
      status,
      syncKey,
      action,
      existingStudentId: existing?.id,
      matchedClassId: matchedClass.id,
    });
  });

  return parsed;
}

export async function commitSyncedStudents(params: {
  rows: ParsedSyncStudentRow[];
  syncSource: StudentSyncSource;
  ownerId: string;
  actorEmail: string;
}): Promise<StudentSyncSummary> {
  const { rows, syncSource, ownerId, actorEmail } = params;
  const actionable = rows.filter((r) => r.action === 'new' || r.action === 'update');
  const unchanged = rows.filter((r) => r.action === 'unchanged').length;
  const skippedInvalid = rows.filter((r) => r.action === 'invalid').length;

  let created = 0;
  let updated = 0;

  // Chunk into batches of 400 (safely below Firestore 500 writes/batch limit)
  const CHUNK_SIZE = 400;
  try {
    for (let i = 0; i < actionable.length; i += CHUNK_SIZE) {
      const slice = actionable.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);

      for (const row of slice) {
        if (!row.matchedClassId) continue;
        if (row.action === 'new') {
          const id = generateSafeId('stu');
          batch.set(doc(db, 'students', id), {
            id,
            nisn: row.nisn.slice(0, 30),
            nis: row.nis.slice(0, 30),
            fullName: row.fullName.slice(0, 120),
            gender: row.gender,
            classId: row.matchedClassId,
            className: row.className.slice(0, 80),
            participantNumber: row.participantNumber.slice(0, 40),
            pin: row.pin.slice(0, 12),
            status: row.status,
            syncSource,
            syncKey: row.syncKey,
            ownerId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          created += 1;
        } else if (row.action === 'update' && row.existingStudentId) {
          batch.update(doc(db, 'students', row.existingStudentId), {
            nisn: row.nisn.slice(0, 30),
            nis: row.nis.slice(0, 30),
            fullName: row.fullName.slice(0, 120),
            gender: row.gender,
            classId: row.matchedClassId,
            className: row.className.slice(0, 80),
            participantNumber: row.participantNumber.slice(0, 40),
            pin: row.pin.slice(0, 12),
            status: row.status,
            syncSource,
            syncKey: row.syncKey,
            updatedAt: serverTimestamp(),
          });
          updated += 1;
        }
      }

      await batch.commit();
    }

    const syncedAtIso = new Date().toISOString();
    const summaryText = `Sinkronisasi selesai: ${created} siswa baru, ${updated} diperbarui, ${unchanged} sudah sinkron.`;

    await updateSchoolSettings({
      autoSyncStatus: 'synced',
      lastAutoSyncSummary: summaryText,
    });

    await recordAuditLog({
      actorUid: ownerId,
      actorEmail,
      action: 'SYNC_STUDENTS',
      targetCollection: 'students',
      summary: summaryText,
    });

    return {
      totalProcessed: rows.length,
      created,
      updated,
      unchanged,
      skippedInvalid,
      syncedAtIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'students');
  }
}

export function downloadStudentSyncTemplate(): void {
  const sampleRows = [
    {
      NISN: '0154050001',
      NIS: '2021001',
      'Nama Lengkap': 'Ahmad Fauzan Pratama',
      'L/P': 'L',
      Kelas: 'Kelas V',
      'No Peserta': 'CBT-V-01',
      PIN: '482910',
      Status: 'active',
    },
    {
      NISN: '0154050002',
      NIS: '2021002',
      'Nama Lengkap': 'Siti Aisyah Rahmadani',
      'L/P': 'P',
      Kelas: 'Kelas V',
      'No Peserta': 'CBT-V-02',
      PIN: '519304',
      Status: 'active',
    },
  ];
  const worksheet = XLSX.utils.json_to_sheet(sampleRows);
  worksheet['!cols'] = [
    { wch: 15 },
    { wch: 12 },
    { wch: 28 },
    { wch: 6 },
    { wch: 12 },
    { wch: 14 },
    { wch: 10 },
    { wch: 10 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Data Siswa');
  XLSX.writeFile(workbook, 'Template_Sinkronisasi_Siswa_SDN04_PopayatoBarat.xlsx');
}

export function exportStudentsToExcel(students: Student[]): void {
  const rows = students.map((s, index) => ({
    No: index + 1,
    'No Peserta': s.participantNumber,
    NISN: s.nisn || '-',
    NIS: s.nis || '-',
    'Nama Lengkap': s.fullName,
    'L/P': s.gender,
    Kelas: s.className,
    'PIN Ujian': s.pin,
    Status: s.status === 'active' ? 'Aktif' : s.status === 'graduated' ? 'Lulus' : 'Nonaktif',
    'Sumber Data': s.syncSource,
  }));
  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet['!cols'] = [
    { wch: 5 },
    { wch: 14 },
    { wch: 15 },
    { wch: 12 },
    { wch: 28 },
    { wch: 6 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Peserta Didik');
  XLSX.writeFile(workbook, 'Daftar_Peserta_SMART_CBT_SDN04_PopayatoBarat.xlsx');
}

// Explicit Teacher-Triggered Pilot Initializer (Kelas V + 14 Siswa + 6 Mapel SD)
// Runs ONLY when clicked by the teacher — never auto-seeded on mount.
export async function initializePilotKelasV(params: {
  existingClasses: ClassRoom[];
  existingStudents: Student[];
  existingSubjects: Subject[];
  academicYear: string;
  semester: SemesterValue;
  teacherName: string;
  ownerId: string;
  actorEmail: string;
}): Promise<{ classesCreated: number; studentsCreated: number; subjectsCreated: number }> {
  const {
    existingClasses,
    existingStudents,
    existingSubjects,
    academicYear,
    semester,
    teacherName,
    ownerId,
    actorEmail,
  } = params;

  const batch = writeBatch(db);
  let classesCreated = 0;
  let studentsCreated = 0;
  let subjectsCreated = 0;

  // 1. Ensure Kelas V exists
  let kelasV = existingClasses.find((c) => c.gradeLevel === 5 || c.name.toLowerCase() === 'kelas v');
  const kelasVId = kelasV?.id ?? 'cls_kelas_v';
  if (!kelasV) {
    batch.set(doc(db, 'classes', kelasVId), {
      id: kelasVId,
      name: 'Kelas V',
      gradeLevel: 5,
      academicYear,
      semester,
      homeroomTeacherName: teacherName.slice(0, 120),
      studentCount: 14,
      isActive: true,
      ownerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    classesCreated = 1;
  }

  // 2. Ensure core SD Kelas V subjects exist
  const defaultSubjects = [
    { code: 'MTK-5', name: 'Matematika', kkm: 75, description: 'Bilangan, pecahan, geometri, dan pengolahan data Kelas V.' },
    { code: 'BIN-5', name: 'Bahasa Indonesia', kkm: 75, description: 'Literasi membaca, menulis teks, dan pemahaman bacaan Kelas V.' },
    { code: 'IPAS-5', name: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)', kkm: 75, description: 'Eksplorasi sains dan lingkungan sosial Kurikulum Merdeka Kelas V.' },
    { code: 'PPKN-5', name: 'Pendidikan Pancasila', kkm: 75, description: 'Nilai Pancasila, norma, dan kebinekaan Kelas V.' },
    { code: 'SBDP-5', name: 'Seni Budaya', kkm: 75, description: 'Apresiasi dan karya seni rupa serta musik Kelas V.' },
    { code: 'PJOK-5', name: 'Pendidikan Jasmani, Olahraga, dan Kesehatan', kkm: 75, description: 'Aktivitas gerak dan kebugaran jasmani Kelas V.' },
  ];

  const existingSubjectCodes = new Set(existingSubjects.map((s) => s.code.toUpperCase()));
  for (const subj of defaultSubjects) {
    if (!existingSubjectCodes.has(subj.code)) {
      const subId = generateSafeId('sub');
      batch.set(doc(db, 'subjects', subId), {
        id: subId,
        code: subj.code,
        name: subj.name,
        gradeLevel: 5,
        kkm: subj.kkm,
        description: subj.description,
        isActive: true,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      subjectsCreated += 1;
    }
  }

  // 3. Ensure 14 pilot student slots for Kelas V (idempotent by syncKey)
  const pilotStudents: Array<{ name: string; gender: GenderValue; nisn: string }> = [
    { name: 'Peserta Didik 01 (Kelas V)', gender: 'L', nisn: '0154050001' },
    { name: 'Peserta Didik 02 (Kelas V)', gender: 'P', nisn: '0154050002' },
    { name: 'Peserta Didik 03 (Kelas V)', gender: 'L', nisn: '0154050003' },
    { name: 'Peserta Didik 04 (Kelas V)', gender: 'P', nisn: '0154050004' },
    { name: 'Peserta Didik 05 (Kelas V)', gender: 'L', nisn: '0154050005' },
    { name: 'Peserta Didik 06 (Kelas V)', gender: 'P', nisn: '0154050006' },
    { name: 'Peserta Didik 07 (Kelas V)', gender: 'L', nisn: '0154050007' },
    { name: 'Peserta Didik 08 (Kelas V)', gender: 'P', nisn: '0154050008' },
    { name: 'Peserta Didik 09 (Kelas V)', gender: 'L', nisn: '0154050009' },
    { name: 'Peserta Didik 10 (Kelas V)', gender: 'P', nisn: '0154050010' },
    { name: 'Peserta Didik 11 (Kelas V)', gender: 'L', nisn: '0154050011' },
    { name: 'Peserta Didik 12 (Kelas V)', gender: 'P', nisn: '0154050012' },
    { name: 'Peserta Didik 13 (Kelas V)', gender: 'L', nisn: '0154050013' },
    { name: 'Peserta Didik 14 (Kelas V)', gender: 'P', nisn: '0154050014' },
  ];

  const existingKeys = new Set(existingStudents.map((s) => s.syncKey));
  const existingKelasVCount = existingStudents.filter((s) => s.classId === kelasVId).length;

  if (existingKelasVCount === 0) {
    pilotStudents.forEach((ps, index) => {
      const syncKey = buildStudentSyncKey(ps.nisn, kelasVId, ps.name);
      if (!existingKeys.has(syncKey)) {
        const stuId = generateSafeId('stu');
        batch.set(doc(db, 'students', stuId), {
          id: stuId,
          nisn: ps.nisn,
          nis: `2026${String(index + 1).padStart(3, '0')}`,
          fullName: ps.name,
          gender: ps.gender,
          classId: kelasVId,
          className: kelasV?.name ?? 'Kelas V',
          participantNumber: `CBT-V-${String(index + 1).padStart(2, '0')}`,
          pin: generateRandomPin(),
          status: 'active',
          syncSource: 'auto_sync',
          syncKey,
          ownerId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        studentsCreated += 1;
      }
    });
  }

  try {
    await batch.commit();
    await recordAuditLog({
      actorUid: ownerId,
      actorEmail,
      action: 'INIT_PILOT_KELAS_V',
      targetCollection: 'students',
      targetId: kelasVId,
      summary: `Inisialisasi Pilot Kelas V: ${classesCreated} kelas, ${studentsCreated} siswa, ${subjectsCreated} mata pelajaran.`,
    });
    return { classesCreated, studentsCreated, subjectsCreated };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'students');
  }
}
