import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileImage,
  Lightbulb,
  RefreshCw,
  ScanLine,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { CategoryItem, PaymentMethodItem } from '../types';

interface InsightsPageProps {
  categories: CategoryItem[];
  paymentMethods: PaymentMethodItem[];
  refreshKey: number;
  onDataChanged: () => void;
  onToast: (msg: string) => void;
}

interface InsightsPayload {
  source: 'gemini' | 'rule-based';
  headline: string;
  insights: Array<{
    title: string;
    detail: string;
    impact: 'positive' | 'warning' | 'action';
  }>;
  spendingPattern: string;
  savingsTip: string;
}

export function InsightsPage({
  categories,
  paymentMethods,
  refreshKey,
  onDataChanged,
  onToast,
}: InsightsPageProps) {
  const [insights, setInsights] = useState<InsightsPayload | null>(null);
  const [loadingInsights, setLoadingInsights] = useState(true);
  const insightsSeqRef = useRef(0);

  // Receipt OCR Workbench state
  const [scanning, setScanning] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [ocrForm, setOcrForm] = useState({
    merchant: '',
    amount: '',
    date: new Date().toISOString().slice(0, 10),
    categoryId: '',
    paymentMethodId: '',
    rawText: '',
  });

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense'),
    [categories]
  );

  useEffect(() => {
    if (!ocrForm.categoryId && expenseCategories.length > 0) {
      setOcrForm((p) => ({ ...p, categoryId: String(expenseCategories[0].id) }));
    }
    if (!ocrForm.paymentMethodId && paymentMethods.length > 0) {
      setOcrForm((p) => ({ ...p, paymentMethodId: String(paymentMethods[0].id) }));
    }
  }, [expenseCategories, paymentMethods, ocrForm.categoryId, ocrForm.paymentMethodId]);

  const loadInsights = useCallback(async () => {
    const seq = ++insightsSeqRef.current;
    setLoadingInsights(true);
    try {
      const res = await apiFetch<InsightsPayload>('/api/insights');
      if (seq !== insightsSeqRef.current) return;
      setInsights(res);
    } finally {
      if (seq === insightsSeqRef.current) {
        setLoadingInsights(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadInsights();
  }, [loadInsights, refreshKey]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/jpg', 'image/png'].includes(file.type)) {
      onToast('Only JPG, JPEG, and PNG files are supported.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onToast('Receipt image must be under 5 MB.');
      return;
    }

    setScanning(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Read error'));
        reader.readAsDataURL(file);
      });
      setPreviewUrl(dataUrl);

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
        body: JSON.stringify({ fileName: file.name, imageDataUrl: dataUrl }),
      });

      setReceiptId(res.receiptId);
      const matchedCat = expenseCategories.find(
        (c) => c.name.toLowerCase() === res.extracted.suggestedCategory.toLowerCase()
      );
      setOcrForm((p) => ({
        ...p,
        merchant: res.extracted.merchant || '',
        amount: res.extracted.amount ? String(res.extracted.amount) : '',
        date: res.extracted.date || p.date,
        rawText: res.extracted.rawText || '',
        categoryId: matchedCat ? String(matchedCat.id) : p.categoryId,
      }));
      onToast('Receipt scanned. Please review the extracted fields before saving.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Receipt OCR failed');
    } finally {
      setScanning(false);
    }
  };

  const handleConfirmOcrSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(ocrForm.amount);
    if (!ocrForm.merchant.trim() || !Number.isFinite(num) || num <= 0) {
      onToast('Please verify merchant name and a valid positive amount.');
      return;
    }
    await apiFetch('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'expense',
        title: ocrForm.merchant.trim(),
        amount: num,
        txDate: ocrForm.date,
        categoryId: ocrForm.categoryId,
        paymentMethodId: ocrForm.paymentMethodId,
        notes: 'Verified from scanned receipt',
        receiptId,
      }),
    });
    setReceiptId(null);
    setPreviewUrl(null);
    setOcrForm((p) => ({ ...p, merchant: '', amount: '', rawText: '' }));
    onToast('Verified receipt expense saved.');
    onDataChanged();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Financial Insights &amp; Receipt Scanner
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Pattern analysis, savings recommendations, and verified receipt OCR extraction
          </p>
        </div>

        <button
          type="button"
          onClick={loadInsights}
          disabled={loadingInsights}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingInsights ? 'animate-spin' : ''}`} />
          Refresh Analysis
        </button>
      </div>

      {/* AI / Rule-Based Insights Panel */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        {loadingInsights && !insights ? (
          <div className="py-10 text-center text-xs text-slate-400">
            Analyzing your transactions and budget trends...
          </div>
        ) : (
          insights && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
                <div>
                  <span className="text-xs font-medium text-teal-700 dark:text-teal-400">
                    {insights.source === 'gemini' ? 'AI-Assisted Analysis' : 'Smart Rule-Based Analysis'}
                  </span>
                  <h2 className="font-display mt-1 text-lg font-bold text-slate-900 dark:text-white">
                    {insights.headline}
                  </h2>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {insights.insights.map((item, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-800/30"
                  >
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                      {item.impact === 'positive' ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      ) : item.impact === 'warning' ? (
                        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                      ) : (
                        <Lightbulb className="h-4 w-4 text-teal-600 shrink-0" />
                      )}
                      <span>{item.title}</span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {item.detail}
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 text-xs dark:border-slate-800 md:grid-cols-2">
                <div>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Spending Habit Pattern
                  </span>
                  <p className="mt-1 text-slate-500 dark:text-slate-400">
                    {insights.spendingPattern}
                  </p>
                </div>
                <div>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Recommended Next Step
                  </span>
                  <p className="mt-1 text-slate-500 dark:text-slate-400">{insights.savingsTip}</p>
                </div>
              </div>
            </div>
          )
        )}
      </div>

      {/* Receipt Scanner (OCR) Workbench */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <ScanLine className="h-5 w-5 text-emerald-600" />
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Receipt Scanner (OCR)
          </h2>
        </div>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Upload a JPG, JPEG, or PNG receipt. Review and edit the extracted merchant, amount, and date before saving.
        </p>

        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <label className="flex h-60 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-4 text-center hover:border-emerald-500 dark:border-slate-700 dark:bg-slate-800/40">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Uploaded receipt preview"
                  referrerPolicy="no-referrer"
                  className="max-h-48 rounded-lg object-contain"
                />
              ) : (
                <>
                  <FileImage className="h-8 w-8 text-slate-400" />
                  <span className="mt-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {scanning ? 'Extracting receipt details...' : 'Click to upload JPG, JPEG, or PNG'}
                  </span>
                  <span className="mt-1 text-[11px] text-slate-400">Max 5 MB</span>
                </>
              )}
              <input
                type="file"
                accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                className="hidden"
                onChange={handleFileChange}
              />
            </label>
          </div>

          <form onSubmit={handleConfirmOcrSave} className="space-y-4 lg:col-span-7">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Extracted Merchant
                </label>
                <input
                  type="text"
                  required
                  value={ocrForm.merchant}
                  onChange={(e) => setOcrForm((p) => ({ ...p, merchant: e.target.value }))}
                  placeholder="Review merchant name"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Extracted Amount (₹)
                </label>
                <input
                  type="number"
                  required
                  min="0.01"
                  step="0.01"
                  value={ocrForm.amount}
                  onChange={(e) => setOcrForm((p) => ({ ...p, amount: e.target.value }))}
                  placeholder="0.00"
                  className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Date
                </label>
                <input
                  type="date"
                  required
                  value={ocrForm.date}
                  onChange={(e) => setOcrForm((p) => ({ ...p, date: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Category
                </label>
                <select
                  value={ocrForm.categoryId}
                  onChange={(e) => setOcrForm((p) => ({ ...p, categoryId: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  {expenseCategories.map((c) => (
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
                  value={ocrForm.paymentMethodId}
                  onChange={(e) => setOcrForm((p) => ({ ...p, paymentMethodId: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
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
                Extracted Raw Text
              </label>
              <textarea
                rows={3}
                value={ocrForm.rawText}
                onChange={(e) => setOcrForm((p) => ({ ...p, rawText: e.target.value }))}
                placeholder="Extracted OCR text will appear here for review..."
                className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <button
              type="submit"
              className="rounded-lg bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Verify &amp; Save Expense
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
