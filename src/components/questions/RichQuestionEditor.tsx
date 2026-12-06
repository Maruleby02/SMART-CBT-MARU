import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Bold,
  BookOpen,
  Divide,
  Eye,
  EyeOff,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  Loader2,
  Radical,
  Sigma,
  Subscript,
  Superscript,
  Table2,
  Trash2,
  Underline,
  Upload,
} from 'lucide-react';
import { isSafeImageSrc, processQuestionImageFile } from '../../utils/imageUploadHelper';
import { hasRichFormatting, RichQuestionRenderer } from './RichQuestionRenderer';

interface SymbolCategory {
  title: string;
  items: { label: string; value: string; hint?: string }[];
}

const SYMBOL_CATEGORIES: SymbolCategory[] = [
  {
    title: 'Operasi & Perbandingan',
    items: [
      { label: '×', value: '×', hint: 'Kali' },
      { label: '÷', value: '÷', hint: 'Bagi' },
      { label: '±', value: '±', hint: 'Plus minus' },
      { label: '≠', value: '≠', hint: 'Tidak sama dengan' },
      { label: '≤', value: '≤', hint: 'Kurang dari atau sama' },
      { label: '≥', value: '≥', hint: 'Lebih dari atau sama' },
      { label: '≈', value: '≈', hint: 'Kira-kira sama' },
      { label: '%', value: '%', hint: 'Persen' },
      { label: '°', value: '°', hint: 'Derajat' },
      { label: '°C', value: '°C', hint: 'Derajat Celcius' },
    ],
  },
  {
    title: 'Pangkat, Pecahan & Akar Cepat',
    items: [
      { label: 'x²', value: '^{2}', hint: 'Pangkat 2' },
      { label: 'x³', value: '^{3}', hint: 'Pangkat 3' },
      { label: '½', value: '\\frac{1}{2}', hint: 'Pecahan 1/2' },
      { label: '¼', value: '\\frac{1}{4}', hint: 'Pecahan 1/4' },
      { label: '¾', value: '\\frac{3}{4}', hint: 'Pecahan 3/4' },
      { label: '⅓', value: '\\frac{1}{3}', hint: 'Pecahan 1/3' },
      { label: '√', value: '\\sqrt{}', hint: 'Akar kuadrat' },
      { label: '∛', value: '\\sqrt[3]{}', hint: 'Akar pangkat 3' },
      { label: 'π', value: 'π', hint: 'Pi (3,14)' },
      { label: 'H₂O', value: 'H_{2}O', hint: 'Contoh indeks bawah' },
    ],
  },
  {
    title: 'Geometri, Satuan & Panah',
    items: [
      { label: 'cm²', value: 'cm^{2}', hint: 'Sentimeter persegi' },
      { label: 'cm³', value: 'cm^{3}', hint: 'Sentimeter kubik' },
      { label: 'm²', value: 'm^{2}', hint: 'Meter persegi' },
      { label: 'm³', value: 'm^{3}', hint: 'Meter kubik' },
      { label: '∠', value: '∠', hint: 'Sudut' },
      { label: '△', value: '△', hint: 'Segitiga' },
      { label: '⊥', value: '⊥', hint: 'Tegak lurus' },
      { label: '∥', value: '∥', hint: 'Sejajar' },
      { label: '→', value: '→', hint: 'Panah kanan' },
      { label: '↔', value: '↔', hint: 'Panah dua arah' },
    ],
  },
];

interface RichQuestionEditorProps {
  value: string;
  onChange: (next: string) => void;
  imageUrl?: string;
  onImageChange?: (nextUrl: string) => void;
  placeholder?: string;
  rows?: number;
  label?: string;
  showImageControls?: boolean;
}

export function RichQuestionEditor({
  value,
  onChange,
  imageUrl = '',
  onImageChange,
  placeholder = 'Tuliskan pertanyaan soal di sini...',
  rows = 4,
  label = 'Teks Pertanyaan',
  showImageControls = true,
}: RichQuestionEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const [openPopover, setOpenPopover] = useState<'none' | 'fraction' | 'math' | 'symbols'>('none');
  const [showPreview, setShowPreview] = useState(false);

  // Fraction builder state
  const [fracWhole, setFracWhole] = useState('');
  const [fracNum, setFracNum] = useState('1');
  const [fracDen, setFracDen] = useState('2');

  // Custom Exponent / Root builder state
  const [mathBase, setMathBase] = useState('x');
  const [mathPower, setMathPower] = useState('2');
  const [rootDeg, setRootDeg] = useState('');
  const [rootVal, setRootVal] = useState('16');

  // Image upload state
  const [uploadingImg, setUploadingImg] = useState(false);
  const [imgError, setImgError] = useState<string | null>(null);

  const insertOrWrap = (before: string, after = '', defaultPlaceholder = '') => {
    const el = textareaRef.current;
    if (!el) {
      onChange(`${value}${before}${defaultPlaceholder}${after}`);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end);
    const middle = selected || defaultPlaceholder;
    const nextValue = value.slice(0, start) + before + middle + after + value.slice(end);
    onChange(nextValue);

    window.requestAnimationFrame(() => {
      el.focus();
      const cursorStart = start + before.length;
      const cursorEnd = cursorStart + middle.length;
      el.setSelectionRange(cursorStart, cursorEnd);
    });
  };

  const applyLinePrefix = (mode: 'ordered' | 'bullet' | 'quote') => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;

    // Expand to full selected lines
    const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const nextNewline = value.indexOf('\n', end);
    const lineEnd = nextNewline === -1 ? value.length : nextNewline;
    const block = value.slice(lineStart, lineEnd);

    let transformed = '';
    if (!block.trim()) {
      // Detect previous ordered number if appending a new line
      if (mode === 'ordered') {
        const beforeText = value.slice(0, lineStart).trimEnd();
        const prevLines = beforeText.split('\n');
        const lastLine = prevLines[prevLines.length - 1] || '';
        const match = lastLine.match(/^\s*(\d+)\.\s/);
        const nextNum = match ? Number(match[1]) + 1 : 1;
        transformed = `${nextNum}. `;
      } else if (mode === 'bullet') {
        transformed = '- ';
      } else {
        transformed = '> ';
      }
    } else {
      const lines = block.split('\n');
      transformed = lines
        .map((ln, idx) => {
          const clean = ln.replace(/^\s*(\d+\.\s+|[-•]\s+|>\s?)/, '');
          if (mode === 'ordered') return `${idx + 1}. ${clean}`;
          if (mode === 'bullet') return `- ${clean}`;
          return `> ${clean}`;
        })
        .join('\n');
    }

    const nextValue = value.slice(0, lineStart) + transformed + value.slice(lineEnd);
    onChange(nextValue);

    window.requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const pos = lineStart + transformed.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleInsertTable = () => {
    const snippet =
      (value && !value.endsWith('\n') ? '\n' : '') +
      '| Kolom 1 | Kolom 2 | Kolom 3 |\n' +
      '| --- | --- | --- |\n' +
      '| Data 1 | Data 2 | Data 3 |\n';
    insertOrWrap(snippet);
  };

  const handleInsertBlank = () => {
    insertOrWrap(' .......... ');
  };

  const handleInsertFraction = () => {
    const n = fracNum.trim() || '1';
    const d = fracDen.trim() || '2';
    const w = fracWhole.trim();
    const snippet = w ? `${w}\\frac{${n}}{${d}}` : `\\frac{${n}}{${d}}`;
    insertOrWrap(snippet);
    setOpenPopover('none');
  };

  const handleInsertCustomPower = () => {
    const b = mathBase.trim();
    const p = mathPower.trim() || '2';
    insertOrWrap(b ? `${b}^{${p}}` : `^{${p}}`);
    setOpenPopover('none');
  };

  const handleInsertCustomRoot = () => {
    const deg = rootDeg.trim();
    const v = rootVal.trim() || '16';
    insertOrWrap(deg ? `\\sqrt[${deg}]{${v}}` : `\\sqrt{${v}}`);
    setOpenPopover('none');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
      const k = e.key.toLowerCase();
      if (k === 'b') {
        e.preventDefault();
        insertOrWrap('**', '**', 'teks tebal');
      } else if (k === 'i') {
        e.preventDefault();
        insertOrWrap('*', '*', 'teks miring');
      } else if (k === 'u') {
        e.preventDefault();
        insertOrWrap('__', '__', 'garis bawah');
      }
    }
  };

  const handleImageFile = async (file: File | undefined) => {
    if (!file || !onImageChange) return;
    setUploadingImg(true);
    setImgError(null);
    try {
      const compressedDataUrl = await processQuestionImageFile(file);
      onImageChange(compressedDataUrl);
    } catch (err) {
      setImgError(err instanceof Error ? err.message : 'Gagal memproses gambar.');
    } finally {
      setUploadingImg(false);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (!showImageControls || !onImageChange) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          void handleImageFile(file);
          return;
        }
      }
    }
  };

  const hasMarkup = hasRichFormatting(value);
  const safeImage = isSafeImageSrc(imageUrl);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="block text-xs font-semibold text-slate-700">{label}</label>
        <button
          type="button"
          onClick={() => setShowPreview((p) => !p)}
          className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline"
        >
          {showPreview ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          {showPreview ? 'Sembunyikan Pratinjau' : 'Pratinjau Tampilan Siswa'}
        </button>
      </div>

      {/* Editor Shell */}
      <div className="border border-slate-300 rounded-xl bg-white overflow-visible focus-within:ring-2 focus-within:ring-[#2563EB]/25 focus-within:border-[#2563EB]">
        {/* Formatting & Math Toolbar */}
        <div className="flex flex-wrap items-center gap-1 px-2.5 py-2 bg-slate-50 border-b border-slate-200 rounded-t-xl">
          {/* Text Styles */}
          <button
            type="button"
            onClick={() => insertOrWrap('**', '**', 'teks tebal')}
            className="p-1.5 rounded-md text-slate-700 hover:bg-white hover:text-[#0F2547] border border-transparent hover:border-slate-200"
            title="Tebal (Ctrl+B)"
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => insertOrWrap('*', '*', 'teks miring')}
            className="p-1.5 rounded-md text-slate-700 hover:bg-white hover:text-[#0F2547] border border-transparent hover:border-slate-200"
            title="Miring (Ctrl+I)"
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => insertOrWrap('__', '__', 'garis bawah')}
            className="p-1.5 rounded-md text-slate-700 hover:bg-white hover:text-[#0F2547] border border-transparent hover:border-slate-200"
            title="Garis Bawah (Ctrl+U)"
          >
            <Underline className="w-3.5 h-3.5" />
          </button>

          <span className="w-px h-4 bg-slate-300 mx-1" aria-hidden="true" />

          {/* Lists & Question Helpers */}
          <button
            type="button"
            onClick={() => applyLinePrefix('ordered')}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-slate-700 hover:bg-white hover:text-[#0F2547] border border-transparent hover:border-slate-200"
            title="Tambahkan Nomor Berurut (1. 2. 3.)"
          >
            <ListOrdered className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Nomor</span>
          </button>
          <button
            type="button"
            onClick={() => applyLinePrefix('bullet')}
            className="p-1.5 rounded-md text-slate-700 hover:bg-white hover:text-[#0F2547] border border-transparent hover:border-slate-200"
            title="Daftar Poin (Bullet)"
          >
            <List className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => applyLinePrefix('quote')}
            className="p-1.5 rounded-md text-slate-700 hover:bg-white hover:text-[#0F2547] border border-transparent hover:border-slate-200"
            title="Kotak Teks Bacaan / Stimulus"
          >
            <BookOpen className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleInsertTable}
            className="p-1.5 rounded-md text-slate-700 hover:bg-white hover:text-[#0F2547] border border-transparent hover:border-slate-200"
            title="Sisipkan Tabel Data"
          >
            <Table2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleInsertBlank}
            className="px-2 py-1 rounded-md text-xs font-mono font-semibold text-slate-700 hover:bg-white hover:text-[#0F2547] border border-transparent hover:border-slate-200"
            title="Sisipkan Titik-titik Isian (..........)"
          >
            ....
          </button>

          <span className="w-px h-4 bg-slate-300 mx-1" aria-hidden="true" />

          {/* Math & Equation Controls */}
          <button
            type="button"
            onClick={() => insertOrWrap('^{', '}', '2')}
            className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md text-xs font-semibold text-slate-700 hover:bg-white hover:text-[#2563EB] border border-transparent hover:border-slate-200"
            title="Pangkat (contoh: 5² atau cm²)"
          >
            <Superscript className="w-3.5 h-3.5" />
            <span>x²</span>
          </button>
          <button
            type="button"
            onClick={() => insertOrWrap('_{', '}', '2')}
            className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md text-xs font-semibold text-slate-700 hover:bg-white hover:text-[#2563EB] border border-transparent hover:border-slate-200"
            title="Indeks Bawah (contoh: H₂O)"
          >
            <Subscript className="w-3.5 h-3.5" />
            <span>H₂</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setOpenPopover((prev) => (prev === 'fraction' ? 'none' : 'fraction'))
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold border transition-colors ${
              openPopover === 'fraction'
                ? 'bg-[#2563EB] text-white border-[#2563EB]'
                : 'text-slate-700 hover:bg-white hover:text-[#2563EB] border-transparent hover:border-slate-200'
            }`}
            title="Pembuat Pecahan Biasa & Campuran"
          >
            <Divide className="w-3.5 h-3.5" />
            <span>Pecahan</span>
          </button>
          <button
            type="button"
            onClick={() => setOpenPopover((prev) => (prev === 'math' ? 'none' : 'math'))}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold border transition-colors ${
              openPopover === 'math'
                ? 'bg-[#2563EB] text-white border-[#2563EB]'
                : 'text-slate-700 hover:bg-white hover:text-[#2563EB] border-transparent hover:border-slate-200'
            }`}
            title="Pembuat Pangkat & Akar Matematika"
          >
            <Radical className="w-3.5 h-3.5" />
            <span>Pangkat/Akar</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setOpenPopover((prev) => (prev === 'symbols' ? 'none' : 'symbols'))
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold border transition-colors ${
              openPopover === 'symbols'
                ? 'bg-[#2563EB] text-white border-[#2563EB]'
                : 'text-slate-700 hover:bg-white hover:text-[#2563EB] border-transparent hover:border-slate-200'
            }`}
            title="Sisipkan Simbol Matematika & IPA"
          >
            <Sigma className="w-3.5 h-3.5" />
            <span>Simbol</span>
          </button>

          {showImageControls && onImageChange && (
            <>
              <span className="w-px h-4 bg-slate-300 mx-1" aria-hidden="true" />
              <button
                type="button"
                disabled={uploadingImg}
                onClick={() => imageInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold text-[#0F2547] bg-white border border-slate-200 hover:border-[#2563EB] hover:text-[#2563EB] transition-colors disabled:opacity-50"
                title="Unggah Gambar Ilustrasi Soal (PNG/JPG/WebP)"
              >
                {uploadingImg ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ImagePlus className="w-3.5 h-3.5 text-[#2563EB]" />
                )}
                <span>{safeImage ? 'Ganti Gambar' : 'Unggah Gambar'}</span>
              </button>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => {
                  void handleImageFile(e.target.files?.[0]);
                  if (imageInputRef.current) imageInputRef.current.value = '';
                }}
                className="hidden"
              />
            </>
          )}
        </div>

        {/* Inline Popover: Fraction Builder */}
        {openPopover === 'fraction' && (
          <div className="p-3.5 bg-blue-50/70 border-b border-blue-200 flex flex-wrap items-end gap-3 text-xs">
            <div className="w-24">
              <label className="block font-medium text-slate-600 mb-1">
                Bulat (opsional)
              </label>
              <input
                type="text"
                value={fracWhole}
                onChange={(e) => setFracWhole(e.target.value)}
                placeholder="Mis. 2"
                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md font-mono"
              />
            </div>
            <div className="w-24">
              <label className="block font-medium text-slate-600 mb-1">Pembilang</label>
              <input
                type="text"
                value={fracNum}
                onChange={(e) => setFracNum(e.target.value)}
                placeholder="3"
                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md font-mono"
              />
            </div>
            <div className="w-24">
              <label className="block font-medium text-slate-600 mb-1">Penyebut</label>
              <input
                type="text"
                value={fracDen}
                onChange={(e) => setFracDen(e.target.value)}
                placeholder="4"
                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md font-mono"
              />
            </div>
            <div className="px-3 py-1.5 bg-white border border-blue-200 rounded-md text-sm text-[#0F2547] min-w-[70px] text-center">
              <RichQuestionRenderer
                inline
                text={`${fracWhole.trim()}\\frac{${fracNum.trim() || '1'}}{${fracDen.trim() || '2'}}`}
              />
            </div>
            <button
              type="button"
              onClick={handleInsertFraction}
              className="px-3 py-1.5 font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md"
            >
              Sisipkan Pecahan
            </button>
          </div>
        )}

        {/* Inline Popover: Exponent & Root Builder */}
        {openPopover === 'math' && (
          <div className="p-3.5 bg-blue-50/70 border-b border-blue-200 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-20">
                <label className="block font-medium text-slate-600 mb-1">Bilangan</label>
                <input
                  type="text"
                  value={mathBase}
                  onChange={(e) => setMathBase(e.target.value)}
                  placeholder="5"
                  className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-md font-mono"
                />
              </div>
              <div className="w-20">
                <label className="block font-medium text-slate-600 mb-1">Pangkat</label>
                <input
                  type="text"
                  value={mathPower}
                  onChange={(e) => setMathPower(e.target.value)}
                  placeholder="2"
                  className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-md font-mono"
                />
              </div>
              <div className="px-2.5 py-1.5 bg-white border border-blue-200 rounded-md text-sm">
                <RichQuestionRenderer inline text={`${mathBase}^{${mathPower || '2'}}`} />
              </div>
              <button
                type="button"
                onClick={handleInsertCustomPower}
                className="px-2.5 py-1.5 font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md"
              >
                Sisipkan Pangkat
              </button>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <div className="w-20">
                <label className="block font-medium text-slate-600 mb-1">Derajat</label>
                <input
                  type="text"
                  value={rootDeg}
                  onChange={(e) => setRootDeg(e.target.value)}
                  placeholder="3 (opt)"
                  className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-md font-mono"
                />
              </div>
              <div className="w-20">
                <label className="block font-medium text-slate-600 mb-1">Nilai Akar</label>
                <input
                  type="text"
                  value={rootVal}
                  onChange={(e) => setRootVal(e.target.value)}
                  placeholder="16"
                  className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-md font-mono"
                />
              </div>
              <div className="px-2.5 py-1.5 bg-white border border-blue-200 rounded-md text-sm">
                <RichQuestionRenderer
                  inline
                  text={
                    rootDeg.trim()
                      ? `\\sqrt[${rootDeg.trim()}]{${rootVal || '16'}}`
                      : `\\sqrt{${rootVal || '16'}}`
                  }
                />
              </div>
              <button
                type="button"
                onClick={handleInsertCustomRoot}
                className="px-2.5 py-1.5 font-semibold text-white bg-[#0F2547] hover:bg-[#163360] rounded-md"
              >
                Sisipkan Akar
              </button>
            </div>
          </div>
        )}

        {/* Inline Popover: Math & Science Symbol Palette */}
        {openPopover === 'symbols' && (
          <div className="p-3.5 bg-blue-50/70 border-b border-blue-200 space-y-2.5 text-xs">
            {SYMBOL_CATEGORIES.map((cat) => (
              <div key={cat.title} className="space-y-1">
                <div className="font-semibold text-slate-600">{cat.title}</div>
                <div className="flex flex-wrap gap-1.5">
                  {cat.items.map((item) => (
                    <button
                      key={`${cat.title}_${item.label}`}
                      type="button"
                      title={item.hint || item.label}
                      onClick={() => insertOrWrap(item.value)}
                      className="px-2.5 py-1 bg-white border border-slate-200 hover:border-[#2563EB] hover:text-[#2563EB] rounded-md font-medium text-slate-800 transition-colors"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Main Textarea */}
        <textarea
          ref={textareaRef}
          rows={rows}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder={placeholder}
          className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white rounded-b-xl focus:outline-none resize-y leading-relaxed"
        />
      </div>

      {/* Helpful shortcut hint */}
      <div className="text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
        <span>
          Tips: Pilih teks lalu klik <strong>B / I / U</strong>, <strong>Nomor</strong>,{' '}
          <strong>Pecahan</strong>, atau tempel gambar langsung dengan <kbd className="px-1 py-0.5 bg-slate-100 border border-slate-200 rounded text-[10px]">Ctrl+V</kbd>.
        </span>
      </div>

      {/* Live Student Preview Box (auto-shown when formatted or toggled on) */}
      {(showPreview || hasMarkup) && value.trim().length > 0 && (
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
          <div className="text-[11px] font-semibold text-[#2563EB]">
            Pratinjau Tampilan Soal di Layar Siswa:
          </div>
          <RichQuestionRenderer
            text={value}
            className="text-sm text-slate-900"
          />
        </div>
      )}

      {/* Image Error */}
      {imgError && (
        <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{imgError}</span>
        </div>
      )}

      {/* Attached Image Preview & Controls */}
      {showImageControls && onImageChange && safeImage && (
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-slate-700">
              Gambar Ilustrasi Soal Terlampir
            </div>
            <img
              src={imageUrl}
              alt="Ilustrasi soal"
              className="max-h-44 rounded-lg border border-slate-200 bg-white object-contain"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={uploadingImg}
              onClick={() => imageInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
            >
              <Upload className="w-3.5 h-3.5" />
              Ganti
            </button>
            <button
              type="button"
              onClick={() => onImageChange('')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Compact input with quick Bold, Italic, Fraction, Exponent, Root, and Math Symbol helper
 * designed for answer choices (A, B, C, D) and matching pairs.
 */
interface CompactMathOptionInputProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
}

export function CompactMathOptionInput({
  value,
  onChange,
  placeholder,
}: CompactMathOptionInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [showTools, setShowTools] = useState(false);

  const insertSnippet = (before: string, after = '', fallback = '') => {
    const el = inputRef.current;
    if (!el) {
      onChange(`${value}${before}${fallback}${after}`);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const sel = value.slice(start, end) || fallback;
    const next = value.slice(0, start) + before + sel + after + value.slice(end);
    onChange(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + before.length + sel.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const formatted = hasRichFormatting(value);

  return (
    <div className="flex-1 min-w-0 space-y-1">
      <div className="flex items-center gap-1.5">
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="flex-1 min-w-0 px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25 focus:border-[#2563EB]"
        />
        <button
          type="button"
          onClick={() => setShowTools((s) => !s)}
          className={`px-2 py-1.5 rounded-lg border text-xs font-semibold shrink-0 transition-colors ${
            showTools
              ? 'bg-[#2563EB] text-white border-[#2563EB]'
              : 'bg-slate-50 text-slate-600 border-slate-200 hover:text-[#2563EB]'
          }`}
          title="Sisipkan format teks, pangkat, pecahan, atau simbol matematika pada opsi"
        >
          fx
        </button>
      </div>

      {showTools && (
        <div className="flex flex-wrap items-center gap-1 p-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
          <button
            type="button"
            onClick={() => insertSnippet('**', '**', 'tebal')}
            className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-bold hover:border-[#2563EB]"
            title="Tebal"
          >
            B
          </button>
          <button
            type="button"
            onClick={() => insertSnippet('*', '*', 'miring')}
            className="px-1.5 py-0.5 bg-white border border-slate-200 rounded italic hover:border-[#2563EB]"
            title="Miring"
          >
            I
          </button>
          <button
            type="button"
            onClick={() => insertSnippet('^{', '}', '2')}
            className="px-1.5 py-0.5 bg-white border border-slate-200 rounded hover:border-[#2563EB]"
            title="Pangkat"
          >
            x²
          </button>
          <button
            type="button"
            onClick={() => insertSnippet('_{', '}', '2')}
            className="px-1.5 py-0.5 bg-white border border-slate-200 rounded hover:border-[#2563EB]"
            title="Indeks bawah"
          >
            H₂
          </button>
          <button
            type="button"
            onClick={() => insertSnippet('\\frac{1}{2}')}
            className="px-1.5 py-0.5 bg-white border border-slate-200 rounded hover:border-[#2563EB]"
            title="Sisipkan pecahan (ubah angka pembilang/penyebut)"
          >
            a/b
          </button>
          <button
            type="button"
            onClick={() => insertSnippet('\\sqrt{', '}', '16')}
            className="px-1.5 py-0.5 bg-white border border-slate-200 rounded hover:border-[#2563EB]"
            title="Akar kuadrat"
          >
            √x
          </button>
          {['×', '÷', '°', '°C', 'cm^{2}', 'cm^{3}', 'π', '≤', '≥', '≠'].map((sym) => (
            <button
              key={sym}
              type="button"
              onClick={() => insertSnippet(sym)}
              className="px-1.5 py-0.5 bg-white border border-slate-200 rounded hover:border-[#2563EB]"
            >
              {sym === 'cm^{2}' ? 'cm²' : sym === 'cm^{3}' ? 'cm³' : sym}
            </button>
          ))}
        </div>
      )}

      {formatted && (
        <div className="px-2.5 py-1 rounded bg-slate-50 border border-slate-200/80 text-xs text-slate-800">
          <span className="text-[10px] text-slate-400 mr-1.5">Hasil:</span>
          <RichQuestionRenderer inline text={value} />
        </div>
      )}
    </div>
  );
}
