import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { TransactionItem } from '../types';
import { formatMoney } from './api';

export interface ReportExportPayload {
  title: string;
  periodLabel: string;
  currency: string;
  totals: {
    income: number;
    expenses: number;
    netSavings: number;
  };
  categories: Array<{ name: string; spent: number; percentage: number }>;
  paymentMethods: Array<{ name: string; amount: number }>;
  transactions: TransactionItem[];
}

export function exportReportCsv(payload: ReportExportPayload): void {
  const rows = [
    ['Date', 'Type', 'Title', 'Category', 'Payment Method', 'Amount', 'Notes'],
    ...payload.transactions.map((t) => [
      t.tx_date,
      t.type,
      t.title,
      t.category_name,
      t.payment_method_name,
      t.amount.toFixed(2),
      t.notes || '',
    ]),
  ];

  const csvContent = rows
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pennywise-report-${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportReportExcel(payload: ReportExportPayload): void {
  const wb = XLSX.utils.book_new();

  const summaryRows = [
    { Metric: 'Report Period', Value: payload.periodLabel },
    { Metric: 'Total Income', Value: payload.totals.income },
    { Metric: 'Total Expenses', Value: payload.totals.expenses },
    { Metric: 'Net Savings', Value: payload.totals.netSavings },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Summary');

  const txRows = payload.transactions.map((t) => ({
    Date: t.tx_date,
    Time: t.tx_time || '',
    Type: t.type,
    Title: t.title,
    Category: t.category_name,
    'Payment Method': t.payment_method_name,
    Amount: t.amount,
    Notes: t.notes || '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(txRows), 'Transactions');

  const catRows = payload.categories.map((c) => ({
    Category: c.name,
    Spent: c.spent,
    'Share (%)': c.percentage,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(catRows), 'Category Breakdown');

  const pmRows = payload.paymentMethods.map((p) => ({
    'Payment Method': p.name,
    Amount: p.amount,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pmRows), 'Payment Methods');

  XLSX.writeFile(wb, `pennywise-report-${Date.now()}.xlsx`);
}

export function exportReportPdf(payload: ReportExportPayload): void {
  const doc = new jsPDF();
  doc.setFontSize(18);
  doc.text('PennyWise Financial Report', 14, 18);
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(`Period: ${payload.periodLabel}  |  Generated: ${new Date().toLocaleDateString()}`, 14, 25);

  autoTable(doc, {
    startY: 32,
    head: [['Metric', 'Amount']],
    body: [
      ['Total Income', formatMoney(payload.totals.income, payload.currency)],
      ['Total Expenses', formatMoney(payload.totals.expenses, payload.currency)],
      ['Net Savings', formatMoney(payload.totals.netSavings, payload.currency)],
    ],
    theme: 'grid',
    headStyles: { fillColor: [5, 150, 105] },
  });

  const afterSummaryY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 65;

  if (payload.categories.length > 0) {
    autoTable(doc, {
      startY: afterSummaryY + 8,
      head: [['Category', 'Spent', 'Share (%)']],
      body: payload.categories.map((c) => [
        c.name,
        formatMoney(c.spent, payload.currency),
        `${c.percentage}%`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [15, 23, 42] },
    });
  }

  const afterCatY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? afterSummaryY + 30;
  if (payload.transactions.length > 0) {
    autoTable(doc, {
      startY: afterCatY + 8,
      head: [['Date', 'Type', 'Title', 'Category', 'Method', 'Amount']],
      body: payload.transactions.slice(0, 80).map((t) => [
        t.tx_date,
        t.type,
        t.title,
        t.category_name,
        t.payment_method_name,
        formatMoney(t.amount, payload.currency),
      ]),
      theme: 'striped',
      headStyles: { fillColor: [13, 148, 136] },
    });
  }

  doc.save(`pennywise-report-${Date.now()}.pdf`);
}
