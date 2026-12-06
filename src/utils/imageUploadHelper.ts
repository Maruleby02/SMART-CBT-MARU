const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const MAX_RAW_FILE_BYTES = 8 * 1024 * 1024; // 8 MB raw file cap
const MAX_STORED_DATA_URL_CHARS = 185_000; // Safely below Firestore 200,000 char rule

export function isSafeImageSrc(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/assets/')) return true;
  if (/^https?:\/\/[^\s]+$/i.test(trimmed)) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  return false;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Berkas gambar tidak valid atau rusak.'));
    img.src = src;
  });
}

/**
 * Validates, resizes, and compresses a teacher-uploaded question image so it
 * stays fast on Chromebooks/Android phones and fits safely within Firestore limits.
 */
export async function processQuestionImageFile(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_MIME.has(file.type)) {
    throw new Error(
      'Format gambar tidak didukung. Gunakan gambar berformat PNG, JPG/JPEG, WebP, atau GIF.'
    );
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Ukuran gambar terlalu besar. Maksimal ukuran berkas awal 8 MB.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  if (!isSafeImageSrc(rawDataUrl)) {
    throw new Error('Berkas gambar gagal lolos validasi keamanan.');
  }

  // Keep small animated GIFs or already-compact PNGs as-is
  if (rawDataUrl.length <= MAX_STORED_DATA_URL_CHARS && file.type === 'image/gif') {
    return rawDataUrl;
  }

  const img = await loadImageElement(rawDataUrl);
  const maxDimensions = [960, 760, 600, 480];
  const qualities = [0.85, 0.72, 0.6, 0.48];

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    if (rawDataUrl.length <= MAX_STORED_DATA_URL_CHARS) return rawDataUrl;
    throw new Error('Browser tidak mendukung kompresi gambar otomatis.');
  }

  for (const maxW of maxDimensions) {
    const scale = img.width > maxW ? maxW / img.width : 1;
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));
    canvas.width = targetW;
    canvas.height = targetH;

    // Fill white background before drawing so transparent PNG diagrams stay crisp in JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Try PNG first for crisp diagrams/text if small enough
    if (file.type === 'image/png' && maxW === 960) {
      const pngDataUrl = canvas.toDataURL('image/png');
      if (pngDataUrl.length <= MAX_STORED_DATA_URL_CHARS) {
        return pngDataUrl;
      }
    }

    for (const q of qualities) {
      const jpegDataUrl = canvas.toDataURL('image/jpeg', q);
      if (jpegDataUrl.length <= MAX_STORED_DATA_URL_CHARS) {
        return jpegDataUrl;
      }
    }
  }

  throw new Error(
    'Gambar terlalu kompleks untuk dikompresi. Coba potong (crop) atau pilih gambar dengan resolusi lebih kecil.'
  );
}
