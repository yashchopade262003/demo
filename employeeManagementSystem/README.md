# Employee Management System

A local HR dashboard for employee records, attendance, leave approvals, promotions, and printable monthly payslips.

## Requirements

- Node.js 18 or newer
- MySQL 8 running locally

## Run locally

1. Check the local `.env` settings. The example uses MySQL on `127.0.0.1:3306`, the `root` account, and a local-only app on port `5051`.
2. Install dependencies with `npm install`.
3. Start the app with `npm start`.
4. Open `http://localhost:5051`.

On startup the app creates the configured database and its tables if they do not already exist. The MySQL account must have permission to create databases and tables.

The `.env` file is intentionally ignored by Git. Never commit database passwords. Copy `.env.example` when configuring another machine.

Payroll records use the employee's base salary plus manually entered allowances; deductions are entered manually and net pay is calculated. No tax, overtime, or statutory deductions are inferred. Leave requests can be approved or rejected, but no leave accrual or balance policy is assumed. Promotion salary changes are entered explicitly.

This app binds to `127.0.0.1` by default and has no authentication; keep it on a trusted local machine.
