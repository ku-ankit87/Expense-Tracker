import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  FileImage,
  FileText,
  Loader2,
  ScanLine,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { CategoryItem, PaymentMethodItem, TransactionItem } from '../types';

interface TransactionModalProps {
  open: boolean;
  initialType?: 'expense' | 'income';
  editing?: TransactionItem | null;
  categories: CategoryItem[];
  paymentMethods: PaymentMethodItem[];
  onClose: () => void;
  onSaved: (msg: string) => void;
}

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|bmp|avif|svg)$/i;
const TEXT_EXT_RE = /\.(txt|csv|log|md)$/i;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

async function decodeImageFromFile(file: File): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode dropped image file.'));
      el.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function normalizeImageToScanDataUrl(file: File): Promise<string> {
  const isNativeSupported =
    ['image/jpeg', 'image/jpg', 'image/png'].includes(file.type.toLowerCase()) &&
    file.size <= 3.5 * 1024 * 1024;
  if (isNativeSupported) {
    return readFileAsDataUrl(file);
  }

  const img = await decodeImageFromFile(file);
  const maxDim = 1400;
  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round((img.width || 800) * scale));
  const height = Math.max(1, Math.round((img.height || 800) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Image processing is unavailable in this browser.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const jpegUrl = canvas.toDataURL('image/jpeg', 0.85);
  if (jpegUrl.length > 4.5 * 1024 * 1024) {
    return canvas.toDataURL('image/jpeg', 0.68);
  }
  return jpegUrl;
}

async function compressPhotoForStorage(file: File): Promise<string> {
  const mime = file.type.toLowerCase();
  if (
    ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'].includes(mime) &&
    file.size <= 140 * 1024
  ) {
    const direct = await readFileAsDataUrl(file);
    if (direct.length <= 220000) {
      return direct;
    }
  }

  const img = await decodeImageFromFile(file);
  const attempts: Array<{ maxDim: number; quality: number }> = [
    { maxDim: 960, quality: 0.72 },
    { maxDim: 820, quality: 0.62 },
    { maxDim: 680, quality: 0.54 },
    { maxDim: 540, quality: 0.45 },
  ];

  for (const { maxDim, quality } of attempts) {
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round((img.width || 800) * scale));
    const height = Math.max(1, Math.round((img.height || 800) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image processing is unavailable in this browser.');
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const compressed = canvas.toDataURL('image/jpeg', quality);
    if (compressed.length <= 260000) {
      return compressed;
    }
  }

  throw new Error('Image is still too large after compression. Please pick a smaller photo.');
}

function parseTextReceipt(text: string, fallbackName: string) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const merchantLine =
    lines.find((l) => /[a-zA-Z]{2,}/.test(l) && !/^(date|total|amount|tax|gst|receipt)/i.test(l)) ||
    fallbackName.replace(/\.[^.]+$/, '');

  const totalMatch =
    text.match(/(?:total|grand total|amount|paid|rs\.?|inr|₹)\s*[:\-]?\s*₹?\s*([0-9]+(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})?)/i) ||
    text.match(/([0-9]+(?:\.[0-9]{1,2}))/);
  const parsedAmount = totalMatch ? Number(totalMatch[1].replace(/,/g, '')) : null;

  const isoMatch = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  const slashMatch = text.match(/\b(\d{2})[\/-](\d{2})[\/-](20\d{2})\b/);
  const parsedDate = isoMatch
    ? isoMatch[1]
    : slashMatch
      ? `${slashMatch[3]}-${slashMatch[2]}-${slashMatch[1]}`
      : '';

  return {
    merchant: merchantLine.slice(0, 80),
    amount: parsedAmount && Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : null,
    date: parsedDate,
    rawText: lines.slice(0, 4).join(' • ').slice(0, 220),
  };
}

export function TransactionModal({
  open,
  initialType = 'expense',
  editing,
  categories,
  paymentMethods,
  onClose,
  onSaved,
}: TransactionModalProps) {
  const [type, setType] = useState<'expense' | 'income'>(initialType);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txTime, setTxTime] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [paymentMethodId, setPaymentMethodId] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [isRefund, setIsRefund] = useState(false);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [ocrText, setOcrText] = useState('');
  const [droppedFileName, setDroppedFileName] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pendingPhotoDataUrl, setPendingPhotoDataUrl] = useState<string | null>(null);
  const [hasExistingPhoto, setHasExistingPhoto] = useState(false);
  const [removeExistingPhoto, setRemoveExistingPhoto] = useState(false);
  const [loadingPhoto, setLoadingPhoto] = useState(false);
  const [showLightbox, setShowLightbox] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const dragCounterRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const submitLockRef = useRef(false);
  const clientRequestIdRef = useRef<string>('');

  const filteredCats = categories.filter((c) => c.type === type);

  useEffect(() => {
    if (!open) {
      submitLockRef.current = false;
      setShowLightbox(false);
      return;
    }
    submitLockRef.current = false;
    clientRequestIdRef.current =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    setError('');
    setOcrText('');
    setReceiptId(null);
    setDroppedFileName('');
    setPreviewUrl(null);
    setPendingPhotoDataUrl(null);
    setHasExistingPhoto(false);
    setRemoveExistingPhoto(false);
    setLoadingPhoto(false);
    setShowLightbox(false);
    setIsDragging(false);
    dragCounterRef.current = 0;

    if (editing) {
      setType(editing.type);
      setTitle(editing.title);
      setAmount(String(editing.amount));
      setTxDate(editing.tx_date);
      setTxTime(editing.tx_time || '');
      setCategoryId(editing.category_id);
      setPaymentMethodId(editing.payment_method_id);
      setNotes(editing.notes || '');
      setIsRefund(Boolean(editing.is_refund));
    } else {
      setType(initialType);
      setTitle('');
      setAmount('');
      setTxDate(new Date().toISOString().slice(0, 10));
      setTxTime(new Date().toTimeString().slice(0, 5));
      const defaultCat = categories.find((c) => c.type === initialType);
      setCategoryId(defaultCat?.id ?? '');
      setPaymentMethodId(paymentMethods[0]?.id ?? '');
      setNotes('');
      setIsRefund(false);
    }
  }, [open, editing, initialType, categories, paymentMethods]);

  useEffect(() => {
    if (!open || !editing) return;
    const expectsPhoto = Boolean(editing.has_photo || editing.photo_id || editing.receipt_id);
    if (!expectsPhoto) return;

    let cancelled = false;
    setLoadingPhoto(true);
    apiFetch<{ photoUrl: string | null; fileName: string | null }>(
      `/api/transactions/${editing.id}/photo`
    )
      .then((res) => {
        if (cancelled) return;
        if (res.photoUrl) {
          setPreviewUrl(res.photoUrl);
          setDroppedFileName(res.fileName || 'Saved transaction photo');
          setHasExistingPhoto(true);
        }
      })
      .catch(() => {
        // Non-blocking if photo fetch fails
      })
      .finally(() => {
        if (!cancelled) setLoadingPhoto(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, editing]);

  useEffect(() => {
    if (!open) return;
    if (!filteredCats.some((c) => c.id === categoryId)) {
      setCategoryId(filteredCats[0]?.id ?? '');
    }
  }, [type, filteredCats, categoryId, open]);

  if (!open) return null;

  const clearReceiptFile = () => {
    setReceiptId(null);
    setOcrText('');
    setDroppedFileName('');
    setPreviewUrl(null);
    setPendingPhotoDataUrl(null);
    setRemoveExistingPhoto(hasExistingPhoto);
    setShowLightbox(false);
    setError('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const processReceiptFile = async (file: File) => {
    const isImage = file.type.startsWith('image/') || IMAGE_EXT_RE.test(file.name);
    const isText = file.type.startsWith('text/') || TEXT_EXT_RE.test(file.name);

    if (!isImage && !isText) {
      setError('Unsupported file. Please drop an image (JPG, PNG, WEBP) or text file (TXT, CSV).');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError('File is too large. Please drop a file under 15 MB.');
      return;
    }

    setScanning(true);
    setError('');
    setDroppedFileName(file.name);

    try {
      if (isText) {
        setPreviewUrl(null);
        setPendingPhotoDataUrl(null);
        setReceiptId(null);
        const textContent = await file.text();
        const parsed = parseTextReceipt(textContent, file.name);
        if (parsed.merchant && !title.trim()) setTitle(parsed.merchant);
        if (parsed.amount && !amount) setAmount(String(parsed.amount));
        if (parsed.date) setTxDate(parsed.date);
        setOcrText(parsed.rawText || 'Text file loaded. Verify fields below before saving.');
        return;
      }

      const storedPhotoUrl = await compressPhotoForStorage(file);
      setPreviewUrl(storedPhotoUrl);
      setPendingPhotoDataUrl(storedPhotoUrl);
      setRemoveExistingPhoto(false);

      // Run best-effort OCR auto-fill when adding a new transaction (works for both expense & income)
      if (!editing) {
        try {
          const scanUrl = await normalizeImageToScanDataUrl(file);
          const res = await apiFetch<{
            receiptId: string;
            extracted: {
              merchant: string;
              amount: number | null;
              date: string;
              rawText: string;
              suggestedCategory: string;
            };
          }>('/api/receipts/scan', {
            method: 'POST',
            body: JSON.stringify({ fileName: file.name, imageDataUrl: scanUrl }),
          });

          setReceiptId(res.receiptId);
          if (res.extracted.merchant && !title.trim()) setTitle(res.extracted.merchant);
          if (res.extracted.amount && !amount) setAmount(String(res.extracted.amount));
          if (res.extracted.date) setTxDate(res.extracted.date);
          setOcrText(
            res.extracted.rawText ||
              'Photo attached & details scanned. Verify fields below before saving.'
          );

          const matchedCat = categories.find(
            (c) =>
              c.type === type &&
              c.name.toLowerCase() === res.extracted.suggestedCategory.toLowerCase()
          );
          if (matchedCat) setCategoryId(matchedCat.id);
        } catch {
          // Optional photo attachment still succeeds even if OCR fails or is offline
          setOcrText('Photo attached. Fill in any remaining details below and save.');
        }
      } else {
        setOcrText('New photo ready. Click Save Changes to update this transaction.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Photo processing failed');
    } finally {
      setScanning(false);
    }
  };

  const handleReceiptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processReceiptFile(file);
    e.target.value = '';
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current += 1;
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
    setIsDragging(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = 0;
    setIsDragging(false);
    if (scanning) return;

    const file = e.dataTransfer.files?.[0];
    if (file) {
      await processReceiptFile(file);
    }
  };

  const handleBackdropDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleBackdropDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCounterRef.current = 0;
    setIsDragging(false);
    if (!scanning) {
      const file = e.dataTransfer.files?.[0];
      if (file) {
        await processReceiptFile(file);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || submitting) return;
    setError('');
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('Amount must be greater than zero.');
      return;
    }
    submitLockRef.current = true;
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        type,
        title: title.trim(),
        amount: num,
        txDate,
        txTime: txTime || null,
        categoryId,
        paymentMethodId,
        notes,
        receiptId,
        isRefund,
      };
      if (pendingPhotoDataUrl) {
        payload.photoDataUrl = pendingPhotoDataUrl;
        payload.photoFileName = droppedFileName || 'transaction-photo.jpg';
      } else if (editing && removeExistingPhoto) {
        payload.removePhoto = true;
      }
      if (!editing && clientRequestIdRef.current) {
        payload.clientRequestId = clientRequestIdRef.current;
      }

      if (editing) {
        await apiFetch(`/api/transactions/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onSaved('Transaction updated.');
      } else {
        await apiFetch('/api/transactions', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onSaved(`${type === 'income' ? 'Income' : 'Expense'} recorded.`);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save transaction');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div
      onDragOver={handleBackdropDragOver}
      onDrop={handleBackdropDrop}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            {editing ? 'Edit Transaction' : 'Record Transaction'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Type segmented switch */}
        <div className="mt-4 flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setType('expense')}
            className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors ${
              type === 'expense'
                ? 'bg-red-600 text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            Expense
          </button>
          <button
            type="button"
            onClick={() => setType('income')}
            className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors ${
              type === 'income'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            Income
          </button>
        </div>

        {/* Interactive Drag-and-Drop Photo / Receipt Upload Dropzone (Expense & Income, Optional) */}
        <div
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          aria-label="Transaction photo drag and drop upload area"
          className={`mt-4 rounded-xl border-2 border-dashed p-4 transition-all duration-200 ${
            isDragging
              ? 'scale-[1.01] border-emerald-500 bg-emerald-50/90 shadow-md ring-4 ring-emerald-500/15 dark:border-emerald-400 dark:bg-emerald-950/45 dark:ring-emerald-400/15'
              : (droppedFileName || previewUrl) && !error
                ? 'border-emerald-300 bg-emerald-50/40 hover:border-emerald-400 dark:border-emerald-800/70 dark:bg-emerald-950/20 dark:hover:border-emerald-700'
                : 'border-slate-300 bg-slate-50/80 hover:border-emerald-400 hover:bg-emerald-50/30 dark:border-slate-700 dark:bg-slate-800/50 dark:hover:border-emerald-600/70 dark:hover:bg-slate-800/80'
          }`}
        >
          <input
            ref={fileInputRef}
            id="tx-receipt-drop-input"
            type="file"
            accept=".jpg,.jpeg,.png,.webp,.gif,.bmp,.txt,.csv,image/*,text/plain,text/csv"
            className="hidden"
            onChange={handleReceiptUpload}
          />

          {loadingPhoto ? (
            <div className="flex items-center justify-center gap-2 py-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
              <span>Loading saved transaction photo...</span>
            </div>
          ) : !droppedFileName && !previewUrl && !scanning ? (
            <label
              htmlFor="tx-receipt-drop-input"
              className="flex cursor-pointer flex-col items-center justify-center gap-2 py-1 text-center"
            >
              <div
                className={`flex h-10 w-10 items-center justify-center rounded-xl transition-all duration-200 ${
                  isDragging
                    ? 'scale-110 bg-emerald-600 text-white shadow-sm'
                    : 'bg-white text-teal-600 border border-slate-200 shadow-2xs dark:bg-slate-900 dark:text-teal-400 dark:border-slate-700'
                }`}
              >
                <UploadCloud className="h-5 w-5" />
              </div>
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {isDragging ? (
                    <span className="text-emerald-700 dark:text-emerald-300">
                      Drop your {type === 'income' ? 'income' : 'receipt'} photo here
                    </span>
                  ) : (
                    <>
                      Drag &amp; drop a{' '}
                      {type === 'income' ? 'payment slip / photo' : 'receipt / photo'} here, or{' '}
                      <span className="text-emerald-600 underline decoration-emerald-600/40 underline-offset-2 dark:text-emerald-400">
                        browse files
                      </span>
                    </>
                  )}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Optional photo (JPG, PNG, WEBP) saved with transaction, or TXT/CSV to auto-fill
                </p>
              </div>
            </label>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  {previewUrl ? (
                    <button
                      type="button"
                      onClick={() => setShowLightbox(true)}
                      title="Click to view full photo"
                      className="group relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700"
                    >
                      <img
                        src={previewUrl}
                        alt="Transaction photo preview"
                        className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-105"
                      />
                    </button>
                  ) : (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-teal-600 dark:border-slate-700 dark:bg-slate-900 dark:text-teal-400">
                      {scanning ? (
                        <ScanLine className="h-5 w-5 motion-safe:animate-pulse" />
                      ) : (
                        <FileText className="h-5 w-5" />
                      )}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {!scanning && !error && (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      )}
                      <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {scanning ? 'Processing photo...' : droppedFileName || 'Transaction photo'}
                      </p>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {isDragging
                        ? 'Drop new file to replace'
                        : scanning
                          ? 'Preparing image and reading details'
                          : previewUrl
                            ? 'Tap thumbnail or View to inspect full photo'
                            : 'Drop another file anytime to replace'}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {previewUrl && !scanning && (
                    <button
                      type="button"
                      onClick={() => setShowLightbox(true)}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
                    >
                      <Eye className="h-3 w-3" />
                      View
                    </button>
                  )}
                  <label
                    htmlFor="tx-receipt-drop-input"
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <FileImage className="h-3 w-3" />
                    Replace
                  </label>
                  {!scanning && (
                    <button
                      type="button"
                      onClick={clearReceiptFile}
                      aria-label="Remove photo"
                      className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:border-red-900/60 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {ocrText && (
                <p className="border-t border-slate-200/80 pt-2 text-[11px] text-slate-600 dark:border-slate-700/80 dark:text-slate-300">
                  {ocrText}
                </p>
              )}
            </div>
          )}
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {type === 'income' ? 'Income Source / Title' : 'Expense Title / Merchant'}
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={type === 'income' ? 'e.g., Monthly Salary' : 'e.g., Supermarket Groceries'}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Amount (₹)
              </label>
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Date & Optional Time
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  type="date"
                  required
                  value={txDate}
                  onChange={(e) => setTxDate(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <input
                  type="time"
                  value={txTime}
                  onChange={(e) => setTxTime(e.target.value)}
                  className="w-24 rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Category
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                {filteredCats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Payment Method
              </label>
              <select
                value={paymentMethodId}
                onChange={(e) => setPaymentMethodId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                {paymentMethods.map((pm) => (
                  <option key={pm.id} value={pm.id}>
                    {pm.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Description / Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes..."
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          {type === 'income' && (
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <input
                type="checkbox"
                checked={isRefund}
                onChange={(e) => setIsRefund(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
              />
              <span>Mark as refund / reversal</span>
            </label>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || scanning}
              className="rounded-lg bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {submitting ? 'Saving...' : editing ? 'Save Changes' : 'Save Transaction'}
            </button>
          </div>
        </form>
      </div>

      {/* Full-size Photo Viewer Overlay */}
      {showLightbox && previewUrl && (
        <div
          onClick={() => setShowLightbox(false)}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[90vh] max-w-3xl overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 p-3 shadow-2xl"
          >
            <div className="mb-2 flex items-center justify-between gap-4 px-1">
              <span className="truncate text-xs font-medium text-slate-200">
                {droppedFileName || 'Saved Transaction Photo'}
              </span>
              <button
                type="button"
                onClick={() => setShowLightbox(false)}
                aria-label="Close photo viewer"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={previewUrl}
              alt={droppedFileName || 'Saved transaction photo'}
              className="max-h-[78vh] w-auto max-w-full rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
