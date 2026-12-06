import { GoogleGenAI, Type } from '@google/genai';
import { getAnalyticsChartsData, getDashboardData } from './finance';

function getConfiguredApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return key;
}

function getAiClient(): GoogleGenAI | null {
  const apiKey = getConfiguredApiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface InsightResult {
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

export interface InsightsSnapshotInput {
  monthlyBudget: number;
  spent: number;
  spendingPercentage: number;
  remainingBudget: number;
  income: number;
  netSavings: number;
  savingsRate: number;
  todaySpent: number;
  predictedMonthlyExpense: number;
  expenseChangePct: number | null;
  topCategories: Array<{ name: string; spent: number; percentage: number }>;
  comparisonCategories: Array<{ name: string; current: number; previous: number; changePct: number | null }>;
}

export async function generateFinancialInsightsFromSnapshot(
  snapshot: InsightsSnapshotInput
): Promise<InsightResult> {
  const topCategories = snapshot.topCategories
    .filter((c) => c.spent > 0)
    .slice(0, 5)
    .map((c) => `${c.name}: ₹${c.spent} (${c.percentage}%)`)
    .join(', ');

  const ai = getAiClient();
  if (ai) {
    try {
      const prompt = `Analyze this user's personal finance snapshot in INR (₹) and provide practical, concise, accurate insights:
- Monthly Budget: ₹${snapshot.monthlyBudget}
- Current Month Spent: ₹${snapshot.spent} (${snapshot.spendingPercentage}% of budget)
- Current Month Income: ₹${snapshot.income}
- Savings Rate: ${snapshot.savingsRate}%
- Predicted Month-End Expense: ₹${snapshot.predictedMonthlyExpense}
- Month-over-Month Expense Change: ${snapshot.expenseChangePct ?? 'N/A'}%
- Top Categories: ${topCategories || 'No expenses recorded yet'}
Return structured JSON with headline, 4 specific insights, spendingPattern summary, and one actionable savingsTip.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'You are a precise personal finance analyst for Indian Rupee (INR) budgets. Reference only the numbers provided. Keep insights direct, crisp, and actionable.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              insights: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    detail: { type: Type.STRING },
                    impact: { type: Type.STRING },
                  },
                },
              },
              spendingPattern: { type: Type.STRING },
              savingsTip: { type: Type.STRING },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      if (parsed.headline && Array.isArray(parsed.insights)) {
        return {
          source: 'gemini',
          headline: String(parsed.headline),
          insights: parsed.insights.slice(0, 5).map((item: Record<string, string>) => ({
            title: String(item.title || 'Spending Insight'),
            detail: String(item.detail || ''),
            impact:
              item.impact === 'positive' || item.impact === 'warning' || item.impact === 'action'
                ? item.impact
                : 'action',
          })),
          spendingPattern: String(parsed.spendingPattern || ''),
          savingsTip: String(parsed.savingsTip || ''),
        };
      }
    } catch (err) {
      console.error('Gemini insights error, using rule-based fallback:', err);
    }
  }

  // Rule-based fallback
  const insights: InsightResult['insights'] = [];
  const topCat = snapshot.topCategories.find((c) => c.spent > 0);
  const biggestIncrease = snapshot.comparisonCategories.find((c) => (c.changePct ?? 0) > 10);

  if (biggestIncrease) {
    insights.push({
      title: `${biggestIncrease.name} spending rose ${biggestIncrease.changePct}%`,
      detail: `You spent ₹${biggestIncrease.current.toLocaleString('en-IN')} on ${biggestIncrease.name} this month versus ₹${biggestIncrease.previous.toLocaleString('en-IN')} last month.`,
      impact: 'warning',
    });
  } else if (topCat) {
    insights.push({
      title: `Top category: ${topCat.name} (${topCat.percentage}%)`,
      detail: `${topCat.name} accounts for ₹${topCat.spent.toLocaleString('en-IN')} of your monthly spending so far.`,
      impact: 'action',
    });
  }

  if (snapshot.predictedMonthlyExpense > snapshot.monthlyBudget) {
    insights.push({
      title: 'Projected to exceed monthly budget',
      detail: `At your current pace, estimated month-end spending is ₹${snapshot.predictedMonthlyExpense.toLocaleString('en-IN')} against your ₹${snapshot.monthlyBudget.toLocaleString('en-IN')} budget.`,
      impact: 'warning',
    });
  } else {
    insights.push({
      title: 'On pace to finish within budget',
      detail: `Estimated month-end spending is ₹${snapshot.predictedMonthlyExpense.toLocaleString('en-IN')}, leaving a projected ₹${(snapshot.monthlyBudget - snapshot.predictedMonthlyExpense).toLocaleString('en-IN')} buffer.`,
      impact: 'positive',
    });
  }

  if (snapshot.savingsRate >= 25) {
    insights.push({
      title: `Strong ${snapshot.savingsRate}% monthly savings rate`,
      detail: `You have retained ₹${snapshot.netSavings.toLocaleString('en-IN')} in net savings this month.`,
      impact: 'positive',
    });
  } else {
    insights.push({
      title: `Current savings rate is ${snapshot.savingsRate}%`,
      detail: 'Allocating 10–15% of discretionary shopping or dining expenses to a savings goal can boost your monthly buffer.',
      impact: 'action',
    });
  }

  const discretionary = snapshot.topCategories.find((c) =>
    ['Shopping', 'Entertainment', 'Food'].includes(c.name) && c.spent > 0
  );
  if (discretionary) {
    const potential = Math.round(discretionary.spent * 0.2);
    insights.push({
      title: `Trim ${discretionary.name} by 20% to save ₹${potential.toLocaleString('en-IN')}/mo`,
      detail: `Reducing ${discretionary.name} from ₹${discretionary.spent.toLocaleString('en-IN')} to ₹${(discretionary.spent - potential).toLocaleString('en-IN')} saves ₹${(potential * 12).toLocaleString('en-IN')} per year.`,
      impact: 'action',
    });
  }

  return {
    source: 'rule-based',
    headline:
      snapshot.spendingPercentage >= 80
        ? `Watch closely: ${snapshot.spendingPercentage}% of your monthly budget is already spent.`
        : `Steady control: ${snapshot.spendingPercentage}% spent with ₹${snapshot.remainingBudget.toLocaleString('en-IN')} remaining.`,
    insights,
    spendingPattern: topCat
      ? `Your primary expenditure driver is ${topCat.name} (${topCat.percentage}% of expenses), with ₹${snapshot.todaySpent.toLocaleString('en-IN')} spent today.`
      : 'Add expenses to unlock detailed spending pattern recognition.',
    savingsTip:
      'Use automated weekly transfers into your Emergency Fund right after income credits to protect your savings target.',
  };
}

export async function generateFinancialInsights(userId: number): Promise<InsightResult> {
  const dash = getDashboardData(userId, 'month');
  const analytics = getAnalyticsChartsData(userId, 'month');

  return generateFinancialInsightsFromSnapshot({
    monthlyBudget: dash.summary.monthlyBudget,
    spent: dash.summary.spent,
    spendingPercentage: dash.summary.spendingPercentage,
    remainingBudget: dash.summary.remainingBudget,
    income: dash.summary.income,
    netSavings: dash.summary.netSavings,
    savingsRate: dash.summary.savingsRate,
    todaySpent: dash.summary.todaySpent,
    predictedMonthlyExpense: analytics.prediction.predictedMonthlyExpense,
    expenseChangePct: analytics.comparison.expenseChangePct,
    topCategories: dash.categoryBreakdown
      .filter((c) => c.spent > 0)
      .slice(0, 5)
      .map((c) => ({ name: c.name, spent: c.spent, percentage: c.percentage })),
    comparisonCategories: analytics.comparison.categories.slice(0, 8),
  });
}

export interface ReceiptOcrResult {
  merchant: string;
  amount: number | null;
  date: string;
  rawText: string;
  suggestedCategory: string;
  source: 'gemini' | 'pattern-fallback';
}

export async function extractReceiptDetails(
  base64Data: string,
  mimeType: string,
  fileName: string
): Promise<ReceiptOcrResult> {
  const todayIso = new Date().toISOString().slice(0, 10);
  const ai = getAiClient();

  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64Data,
              },
            },
            {
              text: 'Extract the receipt details: merchant name, total paid amount as a number (no currency symbol), transaction date (YYYY-MM-DD if visible, else empty), full readable rawText lines from the receipt, and suggestedCategory from [Food, Shopping, Transport, Education, Bills, Entertainment, Groceries, Health, Personal Care, Travel, Rent, Subscriptions, Other].',
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              merchant: { type: Type.STRING },
              amount: { type: Type.NUMBER },
              date: { type: Type.STRING },
              rawText: { type: Type.STRING },
              suggestedCategory: { type: Type.STRING },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      return {
        merchant: String(parsed.merchant || 'Receipt Merchant'),
        amount: typeof parsed.amount === 'number' && parsed.amount > 0 ? parsed.amount : null,
        date: /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.date)) ? String(parsed.date) : todayIso,
        rawText: String(parsed.rawText || ''),
        suggestedCategory: String(parsed.suggestedCategory || 'Other'),
        source: 'gemini',
      };
    } catch (err) {
      console.error('Gemini OCR error, using fallback:', err);
    }
  }

  // Pattern extraction fallback based on filename/metadata so user can review & edit before saving
  const cleanName = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  const amountMatch = cleanName.match(/(\d{2,6}(?:\.\d{1,2})?)/);
  const dateMatch = fileName.match(/(\d{4}-\d{2}-\d{2})/);

  return {
    merchant: cleanName.replace(/\d+/g, '').trim() || 'Uploaded Receipt',
    amount: amountMatch ? Number(amountMatch[1]) : null,
    date: dateMatch ? dateMatch[1] : todayIso,
    rawText: `Uploaded file: ${fileName}\nPlease review and confirm merchant, amount, and date before saving.`,
    suggestedCategory: 'Other',
    source: 'pattern-fallback',
  };
}
