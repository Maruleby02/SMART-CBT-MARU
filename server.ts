import 'dotenv/config';
import { GoogleGenAI, Type } from '@google/genai';
import express, { type NextFunction, type Request, type Response } from 'express';
import mammoth from 'mammoth';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

interface RateBucket {
  count: number;
  resetAt: number;
}
const rateBuckets = new Map<string, RateBucket>();

function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${ip}:${req.path}`;
    const now = Date.now();
    const existing = rateBuckets.get(key);

    if (!existing || now > existing.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (existing.count >= maxRequests) {
      res.status(429).json({
        error: 'Terlalu banyak permintaan. Silakan tunggu sebentar sebelum mencoba lagi.',
      });
      return;
    }

    existing.count += 1;
    next();
  };
}

// Configure multer memory storage for .docx and .txt uploads (max 10MB)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const lower = file.originalname.toLowerCase();
    if (lower.endsWith('.docx') || lower.endsWith('.txt')) {
      cb(null, true);
    } else {
      cb(new Error('Format berkas harus Microsoft Word (.docx) atau teks (.txt).'));
    }
  },
});

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim().length === 0) {
    throw new Error(
      'GEMINI_API_KEY belum terkonfigurasi pada environment server. Periksa panel Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const QUESTION_EXTRACTION_SYSTEM_INSTRUCTION = `Anda adalah mesin ekstraksi naskah soal CBT profesional untuk sekolah dasar (SDN 04 Popayato Barat).
TUGAS: Baca isi dokumen soal yang diberikan, pisahkan setiap butir soal secara akurat, klasifikasikan ke dalam salah satu dari 5 jenis soal CBT, dan hasilkan JSON sesuai skema.

LIMA JENIS SOAL YANG WAJIB DIKENALI:
1. "multiple_choice" (Pilihan Ganda): 1 jawaban benar dari pilihan A, B, C, D (atau E).
2. "complex_multiple_choice" (Pilihan Ganda Kompleks): soal yang meminta memilih LEBIH DARI SATU jawaban benar (misal "pilih dua jawaban benar", "centang pernyataan yang benar", "Benar/Salah ganda").
3. "matching" (Menjodohkan): terdapat daftar pernyataan/kolom kiri dan pasangan jawaban/kolom kanan.
4. "short_answer" (Isian Singkat): pertanyaan yang dijawab dengan kata/frasa/angka singkat.
5. "essay" (Uraian): pertanyaan terbuka yang memerlukan penjelasan, langkah pengerjaan, atau argumen.

ATURAN KRITIS ANTI-HALUSINASI (WAJIB DIPATUHI):
1. DILARANG KERAS mengarang soal, pilihan jawaban, kunci jawaban, atau pembahasan yang TIDAK ADA dalam dokumen sumber.
2. Jika kunci jawaban TIDAK DITEMUKAN di dokumen, isi correctOptionId dengan "BELUM TERIDENTIFIKASI", kosongkan array kunci, set unidentified = true, dan tambahkan peringatan "Kunci jawaban belum teridentifikasi dalam dokumen — harap lengkapi manual."
3. Jika pembahasan tidak ditemukan, isi explanation dengan "BELUM TERIDENTIFIKASI".
4. Pertahankan rumus matematika, tabel teks, dan tanda [GAMBAR_N] jika ada gambar tertanam agar terhubung dengan soal terkait (set imageIndex = N sesuai nomor gambar, atau null jika tidak ada).
5. Tangani penomoran tidak beraturan, tabel soal, sub-pertanyaan, serta format pilihan (A., a), (A), dll.) secara rapi.
6. Bobot default: Pilihan Ganda = 1, PG Kompleks = 2, Menjodohkan = 2, Isian Singkat = 2, Uraian = 5 (kecuali dokumen mencantumkan bobot/skor eksplisit).`;

const QUESTION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    documentWarnings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Peringatan umum terkait dokumen (misal tabel kompleks atau elemen yang perlu dicek guru).',
    },
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          questionNumber: { type: Type.STRING, description: 'Nomor soal asli dari dokumen, misal 1, 2, dst.' },
          questionType: {
            type: Type.STRING,
            description: 'Salah satu dari: multiple_choice, complex_multiple_choice, matching, short_answer, essay',
          },
          topic: { type: Type.STRING, description: 'Topik/materi singkat jika tertera, jika tidak isi string kosong.' },
          questionText: { type: Type.STRING, description: 'Teks pertanyaan lengkap tanpa mengubah makna asli.' },
          options: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING, description: 'Kode opsi, misal A, B, C, D' },
                label: { type: Type.STRING, description: 'Label tampilan, misal A, B, C, D' },
                text: { type: Type.STRING, description: 'Isi teks pilihan jawaban' },
              },
            },
          },
          correctOptionId: {
            type: Type.STRING,
            description: 'Untuk multiple_choice: kode jawaban benar (misal A) atau BELUM TERIDENTIFIKASI.',
          },
          correctOptionIds: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Untuk complex_multiple_choice: daftar kode opsi benar.',
          },
          matchingPairs: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                left: { type: Type.STRING },
                right: { type: Type.STRING },
              },
            },
            description: 'Untuk matching: pasangan pernyataan kiri dan jawaban kanan.',
          },
          acceptedAnswers: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Untuk short_answer: daftar jawaban singkat yang diterima jika ada di dokumen.',
          },
          rubricCriteria: {
            type: Type.STRING,
            description: 'Untuk essay: kriteria/rubrik penilaian jika tertera di dokumen, jika tidak BELUM TERIDENTIFIKASI.',
          },
          explanation: {
            type: Type.STRING,
            description: 'Pembahasan soal jika tersedia di dokumen, jika tidak BELUM TERIDENTIFIKASI.',
          },
          weight: { type: Type.NUMBER, description: 'Bobot skor soal.' },
          unidentified: {
            type: Type.BOOLEAN,
            description: 'true apabila kunci jawaban tidak ditemukan dalam dokumen.',
          },
          imageIndex: {
            type: Type.INTEGER,
            description: 'Nomor urut [GAMBAR_N] (1-based) jika soal merujuk gambar tertanam, atau 0 jika tidak ada.',
          },
          warnings: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Peringatan khusus untuk guru terkait butir soal ini.',
          },
        },
        required: ['questionNumber', 'questionType', 'questionText', 'weight', 'unidentified'],
      },
    },
  },
  required: ['questions'],
};

async function runGeminiQuestionExtraction(sourceContent: string, imageCount: number) {
  const ai = getGeminiClient();
  const prompt = [
    `Jumlah gambar yang berhasil diekstrak dari dokumen: ${imageCount}.`,
    'Berikut adalah isi naskah soal yang diekstrak dari dokumen Word/teks:',
    '--- MULAI DOKUMEN ---',
    sourceContent.slice(0, 60000),
    '--- AKHIR DOKUMEN ---',
    'Konversikan seluruh soal yang ditemukan ke format JSON terstruktur sesuai instruksi sistem tanpa mengarang data yang tidak ada.',
  ].join('\n\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction: QUESTION_EXTRACTION_SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      responseSchema: QUESTION_RESPONSE_SCHEMA,
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini AI mengembalikan respons kosong. Periksa isi dokumen dan coba lagi.');
  }

  return JSON.parse(rawText) as {
    documentWarnings?: string[];
    questions: Array<{
      questionNumber: string;
      questionType: string;
      topic?: string;
      questionText: string;
      options?: Array<{ id: string; label: string; text: string }>;
      correctOptionId?: string;
      correctOptionIds?: string[];
      matchingPairs?: Array<{ id: string; left: string; right: string }>;
      acceptedAnswers?: string[];
      rubricCriteria?: string;
      explanation?: string;
      weight?: number;
      unidentified?: boolean;
      imageIndex?: number;
      warnings?: string[];
    }>;
  };
}

function stripHtmlKeepingTables(html: string): string {
  return html
    .replace(/<img[^>]*data-smartcbt-img="(\d+)"[^>]*>/gi, '\n[GAMBAR_$1]\n')
    .replace(/<\/tr>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<\/p>|<\/div>|<\/li>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '4mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // 1. Authoritative server clock for exam timers
  app.get('/api/server-time', rateLimit(180, 60_000), (_req, res) => {
    const now = new Date();
    res.json({
      epochMs: now.getTime(),
      iso: now.toISOString(),
      timezone: 'Asia/Makassar',
    });
  });

  // 2. System readiness check
  app.get('/api/health', rateLimit(60, 60_000), (_req, res) => {
    res.json({
      status: 'ok',
      service: 'SMART CBT — SDN 04 Popayato Barat',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0),
      serverTimeIso: new Date().toISOString(),
    });
  });

  // 3. AI Word (.docx / .txt) to CBT Converter
  app.post(
    '/api/ai/word-to-cbt',
    rateLimit(20, 60_000),
    (req: Request, res: Response, next: NextFunction) => {
      upload.single('file')(req, res, (err: unknown) => {
        if (err) {
          const msg = err instanceof Error ? err.message : 'Gagal mengunggah berkas.';
          res.status(400).json({ error: msg });
          return;
        }
        next();
      });
    },
    async (req: Request, res: Response) => {
      try {
        const file = req.file;
        const pastedText = typeof req.body?.rawText === 'string' ? req.body.rawText.trim() : '';

        if (!file && pastedText.length < 10) {
          res.status(400).json({
            error: 'Unggah berkas Microsoft Word (.docx) atau masukkan teks soal minimal 10 karakter.',
          });
          return;
        }

        const extractedImages: Array<{ index: number; mimeType: string; dataUrl: string }> = [];
        const extractionWarnings: string[] = [];
        let cleanText = '';
        let sourceDocumentName = 'Teks Tempelan Guru';

        if (file) {
          sourceDocumentName = file.originalname;
          const lower = file.originalname.toLowerCase();

          if (lower.endsWith('.docx')) {
            let imgCounter = 0;
            const result = await mammoth.convertToHtml(
              { buffer: file.buffer },
              {
                convertImage: mammoth.images.imgElement(async (image) => {
                  imgCounter += 1;
                  const currentIdx = imgCounter;
                  const base64 = await image.read('base64');
                  const mimeType = image.contentType || 'image/png';
                  const dataUrl = `data:${mimeType};base64,${base64}`;
                  // Keep compact images directly attachable (<= 180KB base64) to respect Firestore doc size
                  if (dataUrl.length <= 180_000 && extractedImages.length < 15) {
                    extractedImages.push({ index: currentIdx, mimeType, dataUrl });
                  } else {
                    extractionWarnings.push(
                      `Gambar #${currentIdx} berukuran besar sehingga tidak disematkan otomatis — guru dapat mengunggah gambar terkompresi secara manual.`
                    );
                  }
                  return {
                    src: `#img-${currentIdx}`,
                    'data-smartcbt-img': String(currentIdx),
                  };
                }),
              }
            );

            if (result.messages.length > 0) {
              const important = result.messages
                .filter((m) => m.type === 'warning')
                .slice(0, 3)
                .map((m) => m.message);
              if (important.length > 0) {
                extractionWarnings.push(...important);
              }
            }

            cleanText = stripHtmlKeepingTables(result.value);
          } else {
            cleanText = file.buffer.toString('utf-8').trim();
          }
        } else {
          cleanText = pastedText;
        }

        if (cleanText.length < 10) {
          res.status(400).json({
            error: 'Dokumen tidak memiliki teks soal yang dapat dibaca. Pastikan dokumen Word berisi teks (bukan semata-mata hasil pindai gambar).',
          });
          return;
        }

        const aiResult = await runGeminiQuestionExtraction(cleanText, extractedImages.length);

        const validTypes = new Set([
          'multiple_choice',
          'complex_multiple_choice',
          'matching',
          'short_answer',
          'essay',
        ]);

        const normalizedQuestions = (aiResult.questions || []).map((q, idx) => {
          const qType = validTypes.has(q.questionType) ? q.questionType : 'multiple_choice';
          const linkedImg =
            typeof q.imageIndex === 'number' && q.imageIndex > 0
              ? extractedImages.find((im) => im.index === q.imageIndex)
              : undefined;

          const warnings = Array.isArray(q.warnings) ? [...q.warnings] : [];
          if (q.unidentified && !warnings.some((w) => w.toLowerCase().includes('kunci'))) {
            warnings.push('Kunci jawaban belum teridentifikasi dalam dokumen — periksa sebelum menyimpan.');
          }

          return {
            tempId: `ai_q_${Date.now()}_${idx}`,
            questionNumber: q.questionNumber || String(idx + 1),
            questionType: qType,
            topic: (q.topic || '').slice(0, 160),
            questionText: (q.questionText || '').trim(),
            options: Array.isArray(q.options)
              ? q.options.slice(0, 10).map((opt, oi) => ({
                  id: (opt.id || String.fromCharCode(65 + oi)).trim().toUpperCase(),
                  label: (opt.label || opt.id || String.fromCharCode(65 + oi)).trim().toUpperCase(),
                  text: (opt.text || '').trim(),
                }))
              : [],
            answerKey: {
              correctOptionId: q.correctOptionId || (q.unidentified ? 'BELUM TERIDENTIFIKASI' : ''),
              correctOptionIds: Array.isArray(q.correctOptionIds) ? q.correctOptionIds : [],
              complexScoringMode: 'partial' as const,
              matchingPairs: Array.isArray(q.matchingPairs)
                ? q.matchingPairs.map((pair, pi) => ({
                    id: pair.id || `P${pi + 1}`,
                    left: (pair.left || '').trim(),
                    right: (pair.right || '').trim(),
                  }))
                : [],
              acceptedAnswers: Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers : [],
              caseSensitive: false,
              trimSpaces: true,
              rubricCriteria: q.rubricCriteria || (qType === 'essay' ? 'BELUM TERIDENTIFIKASI' : ''),
              unidentified: Boolean(q.unidentified),
            },
            explanation: q.explanation || 'BELUM TERIDENTIFIKASI',
            rubric: q.rubricCriteria || '',
            weight: typeof q.weight === 'number' && q.weight > 0 ? q.weight : qType === 'essay' ? 5 : qType === 'multiple_choice' ? 1 : 2,
            imageIndex: q.imageIndex && q.imageIndex > 0 ? q.imageIndex : null,
            imageUrl: linkedImg?.dataUrl || '',
            warnings,
            selected: true,
          };
        });

        res.json({
          sourceDocument: sourceDocumentName,
          extractedImageCount: extractedImages.length,
          documentWarnings: [...extractionWarnings, ...(aiResult.documentWarnings || [])],
          questions: normalizedQuestions,
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Terjadi kesalahan saat mengonversi dokumen.';
        console.error('AI Word to CBT Error:', error);
        res.status(500).json({ error: message });
      }
    }
  );

  // Vite dev middleware or static production serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SMART CBT server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SMART CBT server:', err);
  process.exit(1);
});
