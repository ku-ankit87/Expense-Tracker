# PennyWise – Personal Expense & Savings Manager

PennyWise is a multi-user personal finance management web application for tracking expenses, income, monthly/weekly/daily/category budgets, savings goals, recurring bills, calendar spending, financial reports, and receipt scanning.

## Features

- **Spending Overview Dashboard**: Animated circular progress ring (`plasma-flags-circle-shuffle-spin-interaction` inspiration) with smooth number counting, date range filters (`Today`, `This Week`, `This Month`, `This Year`, `Custom`), 4 KPI summary cards, category breakdown, and recent transactions.
- **Interactive Budget Slider**: Adapted Uiverse.io (`hadjer_1061/sour-rabbit-95`) stepped INR budget slider (`₹0` to `₹1,00,000`) with dynamic `On Track`, `Approaching Limit`, and `Budget Exceeded` states persisted to SQL.
- **7 Chart.js Analytics Views**: Daily spending bar chart, weekly income vs expense, monthly income vs expense line chart, category doughnut, savings growth chart, yearly spending overview, and payment-method breakdown.
- **Multi-User Authentication & Isolation**: Salted `scrypt` password hashing, session token verification, password reset flow, and strict per-user SQL query isolation.
- **Savings Goals, Challenges & Net Worth**: Non-double-counted savings goal deposits/withdrawals, no-spend challenges, and separate Assets vs Liabilities net worth calculator.
- **Reports, Calendar & Receipt OCR**: Monthly spending heatmap calendar, PDF/Excel/CSV report exports, print view, and JPG/PNG receipt OCR review workbench.

## Local Development

```bash
npm install
npm run dev
```

The Express + Vite full-stack server runs on `http://localhost:3000`.

A normalized MySQL 8.0 reference DDL schema using `DECIMAL(12,2)` for monetary columns is also included in `database/mysql_schema.sql`.
