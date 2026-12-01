'use strict';

require('dotenv').config();

const express = require('express');
const mysql = require('mysql2/promise');
const path = require('node:path');

const app = express();
const databaseName = process.env.DB_NAME || 'employee_management_system';
const databaseHost = process.env.DB_HOST || '127.0.0.1';
const databasePort = Number(process.env.DB_PORT || 3306);
const databaseUser = process.env.DB_USER || 'root';
const databasePassword = process.env.DB_PASSWORD || '';
const allowLocalPublicKeyRetrieval = ['127.0.0.1', 'localhost', '::1'].includes(databaseHost.toLowerCase());
const appHost = process.env.APP_HOST || '127.0.0.1';
const appPort = Number(process.env.APP_PORT || 5051);
const currency = process.env.CURRENCY || 'INR';
const publicDirectory = path.join(__dirname, 'public');

if (!/^[A-Za-z0-9_]+$/.test(databaseName)) {
    throw new Error('DB_NAME may contain only letters, numbers, and underscores.');
}

let pool;
let promotionSweepRunning = false;
let promotionSweep;

class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function asyncRoute(handler) {
    return (request, response, next) => {
        Promise.resolve(handler(request, response, next)).catch(next);
    };
}

function text(value, label, maxLength = 255) {
    if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > maxLength) {
        throw new HttpError(400, `${label} is required and must be at most ${maxLength} characters.`);
    }
    return value.trim();
}

function positiveId(value, label = 'ID') {
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
        throw new HttpError(400, `${label} must be a positive whole number.`);
    }
    return parsed;
}

function ageValue(value) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 120) {
        throw new HttpError(400, 'Age must be a whole number between 1 and 120.');
    }
    return parsed;
}

function moneyValue(value, label, defaultValue = 0) {
    if (value === undefined || value === null || value === '') {
        return defaultValue;
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 9999999999) {
        throw new HttpError(400, `${label} must be a non-negative amount.`);
    }
    return Math.round((parsed + Number.EPSILON) * 100) / 100;
}

function dateValue(value, label) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new HttpError(400, `${label} must use YYYY-MM-DD format.`);
    }
    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
        throw new HttpError(400, `${label} is not a valid date.`);
    }
    return value;
}

function monthValue(value) {
    if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
        throw new HttpError(400, 'Pay month must use YYYY-MM format.');
    }
    return `${value}-01`;
}

function timeValue(value, label) {
    if (value === undefined || value === null || value === '') {
        return null;
    }
    if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
        throw new HttpError(400, `${label} must use HH:MM 24-hour format.`);
    }
    return value;
}

function validEmail(value) {
    const email = text(value, 'Email', 190);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new HttpError(400, 'Enter a valid email address.');
    }
    return email;
}

async function initializeDatabase() {
    const connection = await mysql.createConnection({
        host: databaseHost,
        port: databasePort,
        user: databaseUser,
        password: databasePassword,
        allowPublicKeyRetrieval: allowLocalPublicKeyRetrieval
    });

    try {
        await connection.query(
            `CREATE DATABASE IF NOT EXISTS \`${databaseName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
        );
    } finally {
        await connection.end();
    }

    pool = mysql.createPool({
        host: databaseHost,
        port: databasePort,
        user: databaseUser,
        password: databasePassword,
        allowPublicKeyRetrieval: allowLocalPublicKeyRetrieval,
        database: databaseName,
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0,
        decimalNumbers: true,
        dateStrings: true
    });

    const schema = [
        `CREATE TABLE IF NOT EXISTS employees (
            id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(120) NOT NULL,
            age TINYINT UNSIGNED NOT NULL,
            email VARCHAR(190) NOT NULL UNIQUE,
            job_title VARCHAR(120) NOT NULL DEFAULT 'Employee',
            base_salary DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
            status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            CONSTRAINT chk_employee_age CHECK (age BETWEEN 1 AND 120),
            CONSTRAINT chk_employee_salary CHECK (base_salary >= 0)
        ) ENGINE=InnoDB`,
        `CREATE TABLE IF NOT EXISTS attendance (
            id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
            employee_id INT UNSIGNED NOT NULL,
            work_date DATE NOT NULL,
            status ENUM('present', 'absent', 'leave', 'holiday') NOT NULL,
            check_in TIME NULL,
            check_out TIME NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_attendance_employee_date (employee_id, work_date),
            CONSTRAINT fk_attendance_employee FOREIGN KEY (employee_id) REFERENCES employees(id)
        ) ENGINE=InnoDB`,
        `CREATE TABLE IF NOT EXISTS leave_requests (
            id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
            employee_id INT UNSIGNED NOT NULL,
            leave_type VARCHAR(60) NOT NULL,
            start_date DATE NOT NULL,
            end_date DATE NOT NULL,
            reason VARCHAR(1000) NOT NULL,
            status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
            reviewed_at DATETIME NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT fk_leave_employee FOREIGN KEY (employee_id) REFERENCES employees(id)
        ) ENGINE=InnoDB`,
        `CREATE TABLE IF NOT EXISTS promotions (
            id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
            employee_id INT UNSIGNED NOT NULL,
            old_title VARCHAR(120) NOT NULL,
            new_title VARCHAR(120) NOT NULL,
            old_salary DECIMAL(12, 2) NOT NULL,
            new_salary DECIMAL(12, 2) NULL,
            effective_date DATE NOT NULL,
            notes VARCHAR(1000) NULL,
            applied_at DATETIME NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT fk_promotion_employee FOREIGN KEY (employee_id) REFERENCES employees(id)
        ) ENGINE=InnoDB`,
        `CREATE TABLE IF NOT EXISTS payslips (
            id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
            employee_id INT UNSIGNED NOT NULL,
            pay_month DATE NOT NULL,
            base_salary DECIMAL(12, 2) NOT NULL,
            allowances DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
            deductions DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
            gross_salary DECIMAL(12, 2) NOT NULL,
            net_salary DECIMAL(12, 2) NOT NULL,
            currency CHAR(3) NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_payslip_employee_month (employee_id, pay_month),
            CONSTRAINT fk_payslip_employee FOREIGN KEY (employee_id) REFERENCES employees(id)
        ) ENGINE=InnoDB`
    ];

    for (const statement of schema) {
        await pool.query(statement);
    }
}

async function applyDuePromotions() {
    if (promotionSweepRunning) {
        return;
    }
    promotionSweepRunning = true;

    try {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            const [duePromotions] = await connection.query(
                `SELECT id, employee_id AS employeeId, new_title AS newTitle, new_salary AS newSalary
                 FROM promotions
                 WHERE applied_at IS NULL AND effective_date <= CURRENT_DATE()
                 ORDER BY effective_date, id
                 FOR UPDATE`
            );
            for (const promotion of duePromotions) {
                await connection.execute(
                    'UPDATE employees SET job_title = ?, base_salary = COALESCE(?, base_salary) WHERE id = ?',
                    [promotion.newTitle, promotion.newSalary, promotion.employeeId]
                );
                await connection.execute(
                    'UPDATE promotions SET applied_at = CURRENT_TIMESTAMP WHERE id = ?',
                    [promotion.id]
                );
            }
            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    } finally {
        promotionSweepRunning = false;
    }
}

app.use(express.json({ limit: '1mb' }));
app.use((request, response, next) => {
    if (!request.body) {
        request.body = {};
    }
    next();
});
app.use(express.static(publicDirectory));

app.get('/api/health', (request, response) => {
    response.json({ status: 'ok' });
});

app.get('/api/config', (request, response) => {
    response.json({ currency });
});

app.get('/api/dashboard', asyncRoute(async (request, response) => {
    const date = request.query.date
        ? dateValue(request.query.date, 'Date')
        : new Date().toISOString().slice(0, 10);
    const month = `${date.slice(0, 7)}-01`;
    const [[employees]] = await pool.query(
        "SELECT COUNT(*) AS total FROM employees WHERE status = 'active'"
    );
    const [[attendanceSummary]] = await pool.execute(
        `SELECT
            SUM(status = 'present') AS present,
            SUM(status = 'absent') AS absent,
            SUM(status = 'leave') AS on_leave
         FROM attendance WHERE work_date = ?`,
        [date]
    );
    const [[leaves]] = await pool.query(
        "SELECT COUNT(*) AS pending FROM leave_requests WHERE status = 'pending'"
    );
    const [[payroll]] = await pool.execute(
        'SELECT COALESCE(SUM(net_salary), 0) AS total FROM payslips WHERE pay_month = ?',
        [month]
    );

    response.json({
        date,
        activeEmployees: employees.total,
        present: attendanceSummary.present || 0,
        absent: attendanceSummary.absent || 0,
        onLeave: attendanceSummary.on_leave || 0,
        pendingLeaves: leaves.pending,
        monthlyPayroll: payroll.total
    });
}));

app.get('/api/employees', asyncRoute(async (request, response) => {
    const includeInactive = request.query.includeInactive === 'true';
    const [employees] = await pool.query(
        `SELECT id, name, age, email, job_title AS jobTitle, base_salary AS baseSalary, status
         FROM employees ${includeInactive ? '' : "WHERE status = 'active'"} ORDER BY name, id`
    );
    response.json(employees);
}));

app.post('/api/employees', asyncRoute(async (request, response) => {
    const name = text(request.body.name, 'Name', 120);
    const age = ageValue(request.body.age);
    const email = validEmail(request.body.email);
    const jobTitle = text(request.body.jobTitle || 'Employee', 'Job title', 120);
    const baseSalary = moneyValue(request.body.baseSalary, 'Base salary');

    const [result] = await pool.execute(
        'INSERT INTO employees (name, age, email, job_title, base_salary) VALUES (?, ?, ?, ?, ?)',
        [name, age, email, jobTitle, baseSalary]
    );
    const [rows] = await pool.execute(
        `SELECT id, name, age, email, job_title AS jobTitle, base_salary AS baseSalary, status
         FROM employees WHERE id = ?`,
        [result.insertId]
    );
    response.status(201).json(rows[0]);
}));

app.put('/api/employees/:id', asyncRoute(async (request, response) => {
    const id = positiveId(request.params.id, 'Employee ID');
    const name = text(request.body.name, 'Name', 120);
    const age = ageValue(request.body.age);
    const email = validEmail(request.body.email);
    const jobTitle = text(request.body.jobTitle || 'Employee', 'Job title', 120);
    const baseSalary = moneyValue(request.body.baseSalary, 'Base salary');

    const [result] = await pool.execute(
        `UPDATE employees
         SET name = ?, age = ?, email = ?, job_title = ?, base_salary = ?
         WHERE id = ?`,
        [name, age, email, jobTitle, baseSalary, id]
    );
    if (result.affectedRows === 0) {
        const [existing] = await pool.execute('SELECT id FROM employees WHERE id = ?', [id]);
        if (existing.length === 0) {
            throw new HttpError(404, 'Employee not found.');
        }
    }

    const [rows] = await pool.execute(
        `SELECT id, name, age, email, job_title AS jobTitle, base_salary AS baseSalary, status
         FROM employees WHERE id = ?`,
        [id]
    );
    response.json(rows[0]);
}));

app.patch('/api/employees/:id/status', asyncRoute(async (request, response) => {
    const id = positiveId(request.params.id, 'Employee ID');
    const status = request.body.status;
    if (!['active', 'inactive'].includes(status)) {
        throw new HttpError(400, 'Status must be active or inactive.');
    }

    const [result] = await pool.execute('UPDATE employees SET status = ? WHERE id = ?', [status, id]);
    if (result.affectedRows === 0) {
        const [existing] = await pool.execute('SELECT id FROM employees WHERE id = ?', [id]);
        if (existing.length === 0) {
            throw new HttpError(404, 'Employee not found.');
        }
    }
    response.json({ id, status });
}));

app.get('/api/attendance', asyncRoute(async (request, response) => {
    const date = request.query.date
        ? dateValue(request.query.date, 'Date')
        : new Date().toISOString().slice(0, 10);
    const [rows] = await pool.execute(
        `SELECT e.id AS employeeId, e.name, e.job_title AS jobTitle,
                a.status, TIME_FORMAT(a.check_in, '%H:%i') AS checkIn,
                TIME_FORMAT(a.check_out, '%H:%i') AS checkOut
         FROM employees e
         LEFT JOIN attendance a ON a.employee_id = e.id AND a.work_date = ?
         WHERE e.status = 'active'
         ORDER BY e.name, e.id`,
        [date]
    );
    response.json(rows);
}));

app.post('/api/attendance', asyncRoute(async (request, response) => {
    const employeeId = positiveId(request.body.employeeId, 'Employee ID');
    const date = dateValue(request.body.date, 'Date');
    const status = request.body.status;
    if (!['present', 'absent', 'leave', 'holiday'].includes(status)) {
        throw new HttpError(400, 'Attendance status must be present, absent, leave, or holiday.');
    }
    const checkIn = timeValue(request.body.checkIn, 'Check-in time');
    const checkOut = timeValue(request.body.checkOut, 'Check-out time');
    if (checkIn && checkOut && checkOut < checkIn) {
        throw new HttpError(400, 'Check-out time must be after check-in time.');
    }

    const [result] = await pool.execute(
        `INSERT INTO attendance (employee_id, work_date, status, check_in, check_out)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE status = VALUES(status), check_in = VALUES(check_in),
                                 check_out = VALUES(check_out)`,
        [employeeId, date, status, checkIn, checkOut]
    );
    response.json({ saved: true, employeeId, date, status, attendanceId: result.insertId || null });
}));

app.get('/api/leaves', asyncRoute(async (request, response) => {
    const [rows] = await pool.query(
        `SELECT l.id, l.employee_id AS employeeId, e.name AS employeeName,
                l.leave_type AS leaveType, l.start_date AS startDate, l.end_date AS endDate,
                l.reason, l.status, l.created_at AS createdAt
         FROM leave_requests l
         JOIN employees e ON e.id = l.employee_id
         ORDER BY l.created_at DESC, l.id DESC`
    );
    response.json(rows);
}));

app.post('/api/leaves', asyncRoute(async (request, response) => {
    const employeeId = positiveId(request.body.employeeId, 'Employee');
    const leaveType = text(request.body.leaveType, 'Leave type', 60);
    const startDate = dateValue(request.body.startDate, 'Start date');
    const endDate = dateValue(request.body.endDate, 'End date');
    const reason = text(request.body.reason, 'Reason', 1000);
    if (endDate < startDate) {
        throw new HttpError(400, 'End date must be on or after the start date.');
    }

    const [result] = await pool.execute(
        `INSERT INTO leave_requests (employee_id, leave_type, start_date, end_date, reason)
         SELECT id, ?, ?, ?, ? FROM employees WHERE id = ? AND status = 'active'`,
        [leaveType, startDate, endDate, reason, employeeId]
    );
    if (result.affectedRows === 0) {
        throw new HttpError(404, 'Active employee not found.');
    }
    response.status(201).json({ id: result.insertId, status: 'pending' });
}));

app.patch('/api/leaves/:id/status', asyncRoute(async (request, response) => {
    const id = positiveId(request.params.id, 'Leave request ID');
    const status = request.body.status;
    if (!['approved', 'rejected'].includes(status)) {
        throw new HttpError(400, 'Leave status must be approved or rejected.');
    }
    const [result] = await pool.execute(
        `UPDATE leave_requests SET status = ?, reviewed_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'pending'`,
        [status, id]
    );
    if (result.affectedRows === 0) {
        const [rows] = await pool.execute('SELECT status FROM leave_requests WHERE id = ?', [id]);
        if (rows.length === 0) {
            throw new HttpError(404, 'Leave request not found.');
        }
        throw new HttpError(409, 'This leave request has already been reviewed.');
    }
    response.json({ id, status });
}));

app.get('/api/promotions', asyncRoute(async (request, response) => {
    const [rows] = await pool.query(
        `SELECT p.id, p.employee_id AS employeeId, e.name AS employeeName,
                p.old_title AS oldTitle, p.new_title AS newTitle,
                p.old_salary AS oldSalary, p.new_salary AS newSalary,
                p.effective_date AS effectiveDate, p.applied_at AS appliedAt, p.notes
         FROM promotions p
         JOIN employees e ON e.id = p.employee_id
         ORDER BY p.effective_date DESC, p.id DESC`
    );
    response.json(rows);
}));

app.post('/api/promotions', asyncRoute(async (request, response) => {
    const employeeId = positiveId(request.body.employeeId, 'Employee');
    const newTitle = text(request.body.newTitle, 'New title', 120);
    const effectiveDate = dateValue(request.body.effectiveDate, 'Effective date');
    const newSalary = request.body.newSalary === undefined || request.body.newSalary === ''
        ? null
        : moneyValue(request.body.newSalary, 'New base salary');
    const notes = request.body.notes ? text(request.body.notes, 'Notes', 1000) : null;
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();
        const [[currentDate]] = await connection.query('SELECT CURRENT_DATE() AS today');
        const shouldApplyNow = effectiveDate <= String(currentDate.today).slice(0, 10);
        const [employees] = await connection.execute(
            'SELECT job_title AS jobTitle, base_salary AS baseSalary FROM employees WHERE id = ? AND status = ? FOR UPDATE',
            [employeeId, 'active']
        );
        if (employees.length === 0) {
            throw new HttpError(404, 'Active employee not found.');
        }

        const employee = employees[0];
        const [result] = await connection.execute(
            `INSERT INTO promotions
                (employee_id, old_title, new_title, old_salary, new_salary, effective_date, notes, applied_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, IF(? <= CURRENT_DATE(), CURRENT_TIMESTAMP, NULL))`,
            [employeeId, employee.jobTitle, newTitle, employee.baseSalary, newSalary, effectiveDate, notes, effectiveDate]
        );
        if (shouldApplyNow) {
            await connection.execute(
                'UPDATE employees SET job_title = ?, base_salary = COALESCE(?, base_salary) WHERE id = ?',
                [newTitle, newSalary, employeeId]
            );
        }
        await connection.commit();
        response.status(201).json({ id: result.insertId, employeeId, newTitle, newSalary, effectiveDate, applied: shouldApplyNow });
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}));

app.get('/api/payroll', asyncRoute(async (request, response) => {
    const values = [];
    let monthFilter = '';
    if (request.query.month) {
        values.push(monthValue(request.query.month));
        monthFilter = 'WHERE p.pay_month = ?';
    }

    const [rows] = await pool.execute(
        `SELECT p.id, p.employee_id AS employeeId, e.name AS employeeName,
                e.email, p.pay_month AS payMonth, p.base_salary AS baseSalary,
                p.allowances, p.deductions, p.gross_salary AS grossSalary,
                p.net_salary AS netSalary, p.currency, p.created_at AS createdAt
         FROM payslips p
         JOIN employees e ON e.id = p.employee_id
         ${monthFilter}
         ORDER BY p.pay_month DESC, e.name, p.id DESC`,
        values
    );
    response.json(rows);
}));

app.post('/api/payroll', asyncRoute(async (request, response) => {
    const employeeId = positiveId(request.body.employeeId, 'Employee');
    const payMonth = monthValue(request.body.payMonth);
    const allowances = moneyValue(request.body.allowances, 'Allowances');
    const deductions = moneyValue(request.body.deductions, 'Deductions');
    const [employees] = await pool.execute(
        `SELECT id, base_salary AS baseSalary
         FROM employees WHERE id = ? AND status = 'active'`,
        [employeeId]
    );
    if (employees.length === 0) {
        throw new HttpError(404, 'Active employee not found.');
    }

    const baseSalary = request.body.baseSalary === undefined || request.body.baseSalary === ''
        ? Number(employees[0].baseSalary)
        : moneyValue(request.body.baseSalary, 'Base salary');
    const grossSalary = Math.round((baseSalary + allowances + Number.EPSILON) * 100) / 100;
    const netSalary = Math.round((grossSalary - deductions + Number.EPSILON) * 100) / 100;
    if (deductions > grossSalary) {
        throw new HttpError(400, 'Deductions cannot exceed gross salary.');
    }

    const [result] = await pool.execute(
        `INSERT INTO payslips
            (employee_id, pay_month, base_salary, allowances, deductions,
             gross_salary, net_salary, currency)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [employeeId, payMonth, baseSalary, allowances, deductions, grossSalary, netSalary, currency]
    );
    response.status(201).json({ id: result.insertId, employeeId, payMonth, baseSalary, allowances, deductions, grossSalary, netSalary, currency });
}));

app.use('/api', (request, response) => {
    response.status(404).json({ error: 'API endpoint not found.' });
});

app.use((error, request, response, next) => {
    if (response.headersSent) {
        next(error);
        return;
    }
    if (error.code === 'ER_DUP_ENTRY') {
        response.status(409).json({ error: 'A record with the same unique value already exists.' });
        return;
    }

    const status = Number.isInteger(error.status) ? error.status : 500;
    if (status >= 500) {
        console.error('Request failed.', error);
    }
    response.status(status).json({ error: status === 500 ? 'A server error occurred.' : error.message });
});

async function startServer() {
    await initializeDatabase();
    await applyDuePromotions();
    const server = app.listen(appPort, appHost);
    try {
        await new Promise((resolve, reject) => {
            server.once('listening', resolve);
            server.once('error', reject);
        });
    } catch (error) {
        await pool.end();
        throw error;
    }

    console.log(`Employee Management System listening on http://${appHost}:${appPort}`);
    console.log(`Database "${databaseName}" is ready.`);
    promotionSweep = setInterval(() => {
        applyDuePromotions().catch((error) => console.error('Unable to apply due promotions.', error));
    }, 60_000);
    promotionSweep.unref();

    const shutdown = async () => {
        clearInterval(promotionSweep);
        server.close(async () => {
            await pool.end();
            process.exit(0);
        });
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
}

startServer().catch(async (error) => {
    console.error('Unable to start Employee Management System.', error);
    if (pool) {
        await pool.end();
    }
    process.exitCode = 1;
});
