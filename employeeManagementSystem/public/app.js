'use strict';

const state = {
    employees: [],
    currency: 'INR',
    editingEmployeeId: null
};

const pages = {
    dashboard: 'Dashboard',
    employees: 'Employees',
    attendance: 'Attendance',
    leaves: 'Leave requests',
    promotions: 'Promotions',
    payroll: 'Payroll & payslips'
};

const elements = {
    pageTitle: document.getElementById('page-title'),
    toast: document.getElementById('toast'),
    connectionStatus: document.getElementById('connection-status'),
    mobileMenu: document.getElementById('mobile-menu'),
    sidebar: document.getElementById('sidebar'),
    todayChip: document.getElementById('today-chip'),
    dashboardDate: document.getElementById('dashboard-date'),
    pendingLeaveBadge: document.getElementById('pending-leave-badge'),
    employeeRows: document.getElementById('employee-rows'),
    attendanceRows: document.getElementById('attendance-rows'),
    leaveRows: document.getElementById('leave-rows'),
    promotionRows: document.getElementById('promotion-rows'),
    payrollRows: document.getElementById('payroll-rows'),
    employeeDialog: document.getElementById('employee-dialog'),
    employeeForm: document.getElementById('employee-form'),
    employeeDialogTitle: document.getElementById('employee-dialog-title'),
    employeeFormError: document.getElementById('employee-form-error'),
    payslipDialog: document.getElementById('payslip-dialog'),
    payslipSheet: document.getElementById('payslip-sheet'),
    attendanceDate: document.getElementById('attendance-date'),
    employeeSearch: document.getElementById('employee-search'),
    includeInactive: document.getElementById('include-inactive'),
    leaveEmployee: document.getElementById('leave-employee'),
    promotionEmployee: document.getElementById('promotion-employee'),
    payrollEmployee: document.getElementById('payroll-employee'),
    payrollBase: document.getElementById('payroll-base'),
    payrollMonth: document.getElementById('payroll-month'),
    payrollFilterMonth: document.getElementById('payroll-filter-month')
};

let toastTimer;

function localDateString(date = new Date()) {
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function localMonthString(date = new Date()) {
    return localDateString(date).slice(0, 7);
}

function showToast(message, type = 'success') {
    clearTimeout(toastTimer);
    elements.toast.textContent = message;
    elements.toast.className = `toast visible${type === 'error' ? ' error' : ''}`;
    toastTimer = setTimeout(() => {
        elements.toast.className = 'toast';
    }, 5000);
}

function setConnectionStatus(connected) {
    elements.connectionStatus.classList.toggle('connected', connected);
    elements.connectionStatus.classList.toggle('disconnected', !connected);
    elements.connectionStatus.lastChild.textContent = connected
        ? ' MySQL connected'
        : ' MySQL unavailable';
}

async function api(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        headers: {
            ...(options.body ? { 'Content-Type': 'application/json' } : {}),
            ...options.headers
        }
    });

    let payload;
    try {
        payload = await response.json();
    } catch (error) {
        throw new Error(`The server returned an unreadable response (${response.status}).`);
    }

    if (!response.ok) {
        throw new Error(payload.error || `Request failed with status ${response.status}.`);
    }
    return payload;
}

function jsonOptions(method, body) {
    return { method, body: JSON.stringify(body) };
}

function formatMoney(value, currencyCode = state.currency) {
    const amount = Number(value);
    return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: currencyCode,
        maximumFractionDigits: 2
    }).format(Number.isFinite(amount) ? amount : 0);
}

function formatDate(value) {
    if (!value) {
        return '—';
    }
    const datePart = String(value).slice(0, 10);
    const date = new Date(`${datePart}T00:00:00`);
    return Number.isNaN(date.getTime())
        ? datePart
        : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}

function formatMonth(value) {
    if (!value) {
        return '—';
    }
    const monthPart = String(value).slice(0, 7);
    const date = new Date(`${monthPart}-01T00:00:00`);
    return Number.isNaN(date.getTime())
        ? monthPart
        : new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(date);
}

function makeCell(value, className = '') {
    const cell = document.createElement('td');
    if (className) {
        cell.className = className;
    }
    cell.textContent = value === null || value === undefined || value === ''
        ? '—'
        : String(value);
    return cell;
}

function emptyRow(body, columnCount, message) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.className = 'empty-cell';
    cell.colSpan = columnCount;
    cell.textContent = message;
    row.append(cell);
    body.replaceChildren(row);
}

function makeButton(label, action, id, className = 'small-action') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.dataset.action = action;
    button.dataset.id = String(id);
    button.textContent = label;
    return button;
}

function makePill(value) {
    const pill = document.createElement('span');
    pill.className = `pill ${String(value || 'pending').toLowerCase().replace(/[^a-z]/g, '')}`;
    pill.textContent = value || 'Pending';
    return pill;
}

function renderEmployeeOptions() {
    const selects = [elements.leaveEmployee, elements.promotionEmployee, elements.payrollEmployee];
    for (const select of selects) {
        const selected = select.value;
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = state.employees.length ? 'Select employee' : 'Add an employee first';
        select.replaceChildren(placeholder);

        for (const employee of state.employees) {
            if (employee.status !== 'active') {
                continue;
            }
            const option = document.createElement('option');
            option.value = String(employee.id);
            option.textContent = `${employee.name} (#${employee.id})`;
            select.append(option);
        }
        if (selected && Array.from(select.options).some((option) => option.value === selected)) {
            select.value = selected;
        }
    }
    updatePayrollBase();
}

function renderEmployees() {
    const query = elements.employeeSearch.value.trim().toLocaleLowerCase();
    const includeInactive = elements.includeInactive.checked;
    const employees = state.employees.filter((employee) =>
        (includeInactive || employee.status === 'active') &&
        `${employee.name} ${employee.email} ${employee.id}`.toLocaleLowerCase().includes(query)
    );

    if (employees.length === 0) {
        emptyRow(elements.employeeRows, 8, state.employees.length
            ? 'No employees match this filter.'
            : 'No employee profiles yet. Add your first employee to get started.');
        return;
    }

    const rows = document.createDocumentFragment();
    for (const employee of employees) {
        const row = document.createElement('tr');
        const employeeCell = document.createElement('td');
        const employeeInfo = document.createElement('div');
        employeeInfo.className = 'employee-cell';
        const avatar = document.createElement('span');
        avatar.className = 'employee-avatar';
        avatar.setAttribute('aria-hidden', 'true');
        avatar.textContent = employee.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
        const name = document.createElement('span');
        const nameStrong = document.createElement('strong');
        nameStrong.textContent = employee.name;
        const email = document.createElement('small');
        email.textContent = employee.email;
        name.append(nameStrong, email);
        employeeInfo.append(avatar, name);
        employeeCell.append(employeeInfo);

        const statusCell = document.createElement('td');
        statusCell.append(makePill(employee.status));
        const actionsCell = document.createElement('td');
        const actions = document.createElement('div');
        actions.className = 'row-actions';
        actions.append(makeButton('Edit', 'edit-employee', employee.id));
        actions.append(makeButton(
            employee.status === 'active' ? 'Deactivate' : 'Reactivate',
            'toggle-employee',
            employee.id,
            `small-action${employee.status === 'active' ? ' danger' : ''}`
        ));
        actionsCell.append(actions);

        row.append(
            makeCell(employee.id, 'table-muted'),
            employeeCell,
            makeCell(employee.age, 'table-muted'),
            makeCell(employee.email, 'table-muted'),
            makeCell(employee.jobTitle, 'table-muted'),
            makeCell(formatMoney(employee.baseSalary), 'table-amount'),
            statusCell,
            actionsCell
        );
        rows.append(row);
    }
    elements.employeeRows.replaceChildren(rows);
}

function renderAttendance(records) {
    if (records.length === 0) {
        emptyRow(elements.attendanceRows, 5, 'Add an active employee to start recording attendance.');
        return;
    }
    const rows = document.createDocumentFragment();
    for (const record of records) {
        const row = document.createElement('tr');
        const employee = document.createElement('td');
        employee.className = 'table-muted';
        employee.textContent = `${record.name} · #${record.employeeId}`;

        const statusCell = document.createElement('td');
        const statusSelect = document.createElement('select');
        statusSelect.dataset.attendanceStatus = '';
        statusSelect.className = 'status-select';
        statusSelect.setAttribute('aria-label', `Attendance status for ${record.name}`);
        const statusOptions = [
            ['', 'Not recorded'],
            ['present', 'Present'],
            ['absent', 'Absent'],
            ['leave', 'On leave'],
            ['holiday', 'Holiday']
        ];
        for (const [value, label] of statusOptions) {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = label;
            option.selected = value === (record.status || '');
            statusSelect.append(option);
        }
        statusCell.append(statusSelect);

        const checkInCell = document.createElement('td');
        const checkIn = document.createElement('input');
        checkIn.type = 'time';
        checkIn.value = record.checkIn || '';
        checkIn.dataset.checkIn = '';
        checkIn.setAttribute('aria-label', `Check-in time for ${record.name}`);
        checkInCell.append(checkIn);

        const checkOutCell = document.createElement('td');
        const checkOut = document.createElement('input');
        checkOut.type = 'time';
        checkOut.value = record.checkOut || '';
        checkOut.dataset.checkOut = '';
        checkOut.setAttribute('aria-label', `Check-out time for ${record.name}`);
        checkOutCell.append(checkOut);

        const actionCell = document.createElement('td');
        actionCell.append(makeButton('Save', 'save-attendance', record.employeeId, 'small-action attendance-save'));
        row.dataset.employeeId = String(record.employeeId);
        row.append(employee, statusCell, checkInCell, checkOutCell, actionCell);
        rows.append(row);
    }
    elements.attendanceRows.replaceChildren(rows);
}

function renderLeaves(requests) {
    if (requests.length === 0) {
        emptyRow(elements.leaveRows, 6, 'No leave requests have been recorded.');
        return;
    }
    const rows = document.createDocumentFragment();
    for (const request of requests) {
        const row = document.createElement('tr');
        const dates = `${formatDate(request.startDate)} – ${formatDate(request.endDate)}`;
        const status = document.createElement('td');
        status.append(makePill(request.status));
        const actions = document.createElement('td');
        const actionGroup = document.createElement('div');
        actionGroup.className = 'row-actions';
        if (request.status === 'pending') {
            actionGroup.append(
                makeButton('Approve', 'review-leave', request.id, 'small-action approve'),
                makeButton('Reject', 'reject-leave', request.id, 'small-action reject')
            );
        } else {
            actionGroup.textContent = 'Reviewed';
            actionGroup.className = 'table-muted';
        }
        actions.append(actionGroup);

        row.append(
            makeCell(`${request.employeeName} · #${request.employeeId}`, 'table-muted'),
            makeCell(request.leaveType, 'table-muted'),
            makeCell(dates, 'table-muted'),
            makeCell(request.reason, 'table-muted'),
            status,
            actions
        );
        rows.append(row);
    }
    elements.leaveRows.replaceChildren(rows);
}

function renderPromotions(promotions) {
    if (promotions.length === 0) {
        emptyRow(elements.promotionRows, 6, 'Promotion history will appear here.');
        return;
    }
    const rows = document.createDocumentFragment();
    for (const promotion of promotions) {
        const salaryChange = promotion.newSalary === null
            ? 'No salary change'
            : `${formatMoney(promotion.oldSalary)} → ${formatMoney(promotion.newSalary)}`;
        const row = document.createElement('tr');
        const state = document.createElement('td');
        state.append(makePill(promotion.appliedAt ? 'Applied' : 'Scheduled'));
        row.append(
            makeCell(`${promotion.employeeName} · #${promotion.employeeId}`, 'table-muted'),
            makeCell(promotion.oldTitle, 'table-muted'),
            makeCell(promotion.newTitle, 'table-muted'),
            makeCell(formatDate(promotion.effectiveDate), 'table-muted'),
            makeCell(salaryChange, 'table-amount'),
            state
        );
        rows.append(row);
    }
    elements.promotionRows.replaceChildren(rows);
}

function renderPayroll(payslips) {
    if (payslips.length === 0) {
        emptyRow(elements.payrollRows, 6, 'No payslips match this month.');
        return;
    }
    const rows = document.createDocumentFragment();
    for (const payslip of payslips) {
        const row = document.createElement('tr');
        row.append(
            makeCell(`${payslip.employeeName} · #${payslip.employeeId}`, 'table-muted'),
            makeCell(formatMonth(payslip.payMonth), 'table-muted'),
            makeCell(formatMoney(payslip.grossSalary, payslip.currency), 'table-amount'),
            makeCell(formatMoney(payslip.deductions, payslip.currency), 'table-amount'),
            makeCell(formatMoney(payslip.netSalary, payslip.currency), 'table-amount')
        );
        const actionCell = document.createElement('td');
        actionCell.append(makeButton('View', 'view-payslip', payslip.id));
        row.append(actionCell);
        rows.append(row);
    }
    elements.payrollRows.replaceChildren(rows);
}

async function loadEmployees() {
    state.employees = await api(`/api/employees?includeInactive=${elements.includeInactive.checked}`);
    renderEmployees();
    renderEmployeeOptions();
}

async function loadAttendance() {
    const records = await api(`/api/attendance?date=${encodeURIComponent(elements.attendanceDate.value)}`);
    renderAttendance(records);
}

async function loadLeaves() {
    const requests = await api('/api/leaves');
    renderLeaves(requests);
    const pending = requests.filter((request) => request.status === 'pending').length;
    elements.pendingLeaveBadge.textContent = String(pending);
}

async function loadPromotions() {
    const promotions = await api('/api/promotions');
    renderPromotions(promotions);
}

async function loadPayroll() {
    const month = elements.payrollFilterMonth.value;
    const query = month ? `?month=${encodeURIComponent(month)}` : '';
    const payslips = await api(`/api/payroll${query}`);
    renderPayroll(payslips);
}

async function loadDashboard() {
    const date = localDateString();
    const dashboard = await api(`/api/dashboard?date=${date}`);
    elements.dashboardDate.textContent = formatDate(dashboard.date);
    document.getElementById('metric-employees').textContent = String(dashboard.activeEmployees);
    document.getElementById('metric-present').textContent = String(dashboard.present);
    document.getElementById('metric-leaves').textContent = String(dashboard.pendingLeaves);
    document.getElementById('metric-payroll').textContent = formatMoney(dashboard.monthlyPayroll);
}

function loadPageData(page) {
    const loaders = {
        dashboard: loadDashboard,
        employees: loadEmployees,
        attendance: loadAttendance,
        leaves: loadLeaves,
        promotions: loadPromotions,
        payroll: loadPayroll
    };
    loaders[page]().catch((error) => showToast(error.message, 'error'));
}

function setPage(page) {
    if (!pages[page]) {
        return;
    }
    document.querySelectorAll('[data-page-view]').forEach((view) => {
        const active = view.dataset.pageView === page;
        view.classList.toggle('active', active);
        view.hidden = !active;
    });
    document.querySelectorAll('[data-page-link]').forEach((link) => {
        link.classList.toggle('active', link.dataset.pageLink === page);
    });
    elements.pageTitle.textContent = pages[page];
    elements.sidebar.classList.remove('mobile-open');
    elements.mobileMenu.setAttribute('aria-expanded', 'false');
    loadPageData(page);
}

function openEmployeeDialog(employee = null) {
    state.editingEmployeeId = employee ? employee.id : null;
    elements.employeeForm.reset();
    elements.employeeFormError.textContent = '';
    elements.employeeDialogTitle.textContent = employee ? 'Edit employee' : 'Add employee';
    document.getElementById('employee-name').value = employee ? employee.name : '';
    document.getElementById('employee-age').value = employee ? employee.age : '';
    document.getElementById('employee-email').value = employee ? employee.email : '';
    document.getElementById('employee-title').value = employee ? employee.jobTitle : 'Employee';
    document.getElementById('employee-salary').value = employee ? employee.baseSalary : '0';
    elements.employeeDialog.showModal();
    document.getElementById('employee-name').focus();
}

function closeEmployeeDialog() {
    elements.employeeDialog.close();
    state.editingEmployeeId = null;
}

async function saveEmployee(event) {
    event.preventDefault();
    const wasEditing = Boolean(state.editingEmployeeId);
    const body = {
        name: document.getElementById('employee-name').value.trim(),
        age: Number(document.getElementById('employee-age').value),
        email: document.getElementById('employee-email').value.trim(),
        jobTitle: document.getElementById('employee-title').value.trim(),
        baseSalary: Number(document.getElementById('employee-salary').value)
    };
    try {
        await api(
            state.editingEmployeeId ? `/api/employees/${state.editingEmployeeId}` : '/api/employees',
            jsonOptions(state.editingEmployeeId ? 'PUT' : 'POST', body)
        );
        closeEmployeeDialog();
        await Promise.all([loadEmployees(), loadDashboard()]);
        showToast(wasEditing ? 'Employee details updated.' : 'Employee added.');
    } catch (error) {
        elements.employeeFormError.textContent = error.message;
    }
}

function updatePayrollBase() {
    const selected = state.employees.find((employee) => String(employee.id) === elements.payrollEmployee.value);
    if (selected) {
        elements.payrollBase.value = Number(selected.baseSalary || 0).toFixed(2);
    }
}

async function saveAttendance(row) {
    const employeeId = Number(row.dataset.employeeId);
    const status = row.querySelector('[data-attendance-status]').value;
    if (!status) {
        throw new Error('Choose an attendance status before saving.');
    }
    const body = {
        employeeId,
        date: elements.attendanceDate.value,
        status,
        checkIn: row.querySelector('[data-check-in]').value || null,
        checkOut: row.querySelector('[data-check-out]').value || null
    };
    await api('/api/attendance', jsonOptions('POST', body));
    showToast('Attendance saved.');
    await Promise.all([loadAttendance(), loadDashboard()]);
}

async function createLeave(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = {
        employeeId: Number(elements.leaveEmployee.value),
        leaveType: document.getElementById('leave-type').value,
        startDate: document.getElementById('leave-start').value,
        endDate: document.getElementById('leave-end').value,
        reason: document.getElementById('leave-reason').value.trim()
    };
    await api('/api/leaves', jsonOptions('POST', body));
    form.reset();
    document.getElementById('leave-start').value = localDateString();
    document.getElementById('leave-end').value = localDateString();
    await Promise.all([loadLeaves(), loadDashboard()]);
    showToast('Leave request recorded as pending.');
}

async function reviewLeave(id, status) {
    await api(`/api/leaves/${id}/status`, jsonOptions('PATCH', { status }));
    await Promise.all([loadLeaves(), loadDashboard()]);
    showToast(`Leave request ${status}.`);
}

async function createPromotion(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const salaryValue = document.getElementById('promotion-salary').value;
    const body = {
        employeeId: Number(elements.promotionEmployee.value),
        newTitle: document.getElementById('promotion-title').value.trim(),
        effectiveDate: document.getElementById('promotion-date').value,
        newSalary: salaryValue === '' ? null : Number(salaryValue),
        notes: document.getElementById('promotion-notes').value.trim()
    };
    await api('/api/promotions', jsonOptions('POST', body));
    form.reset();
    document.getElementById('promotion-date').value = localDateString();
    await Promise.all([loadPromotions(), loadEmployees(), loadDashboard()]);
    showToast('Promotion recorded and employee profile updated.');
}

async function createPayslip(event) {
    event.preventDefault();
    const body = {
        employeeId: Number(elements.payrollEmployee.value),
        payMonth: elements.payrollMonth.value,
        baseSalary: Number(elements.payrollBase.value),
        allowances: Number(document.getElementById('payroll-allowances').value),
        deductions: Number(document.getElementById('payroll-deductions').value)
    };
    const payslip = await api('/api/payroll', jsonOptions('POST', body));
    elements.payrollFilterMonth.value = elements.payrollMonth.value;
    await Promise.all([loadPayroll(), loadDashboard()]);
    showToast(`Payslip generated. Net pay: ${formatMoney(payslip.netSalary, payslip.currency)}.`);
}

function payslipLine(label, value, isTotal = false) {
    const row = document.createElement('tr');
    if (isTotal) {
        row.className = 'total-row';
    }
    const labelCell = document.createElement('td');
    labelCell.textContent = label;
    const valueCell = document.createElement('td');
    valueCell.textContent = value;
    row.append(labelCell, valueCell);
    return row;
}

function openPayslip(payslip) {
    elements.payslipSheet.replaceChildren();

    const brand = document.createElement('div');
    brand.className = 'payslip-brand';
    const mark = document.createElement('span');
    mark.className = 'payslip-brand-mark';
    mark.textContent = 'P';
    const company = document.createElement('span');
    const companyName = document.createElement('strong');
    companyName.textContent = 'PeopleDesk';
    const companyCaption = document.createElement('small');
    companyCaption.textContent = 'EMPLOYEE MANAGEMENT';
    company.append(companyName, companyCaption);
    brand.append(mark, company);

    const titleRow = document.createElement('div');
    titleRow.className = 'payslip-title-row';
    const titleGroup = document.createElement('div');
    const title = document.createElement('h2');
    title.id = 'payslip-title';
    title.textContent = 'Salary payslip';
    const month = document.createElement('p');
    month.textContent = formatMonth(payslip.payMonth);
    titleGroup.append(title, month);
    const payslipId = document.createElement('p');
    payslipId.textContent = `Payslip #${payslip.id}`;
    titleRow.append(titleGroup, payslipId);

    const metadata = document.createElement('div');
    metadata.className = 'payslip-meta';
    for (const [label, value] of [
        ['Employee', payslip.employeeName],
        ['Employee ID', String(payslip.employeeId)],
        ['Email', payslip.email],
        ['Pay period', formatMonth(payslip.payMonth)]
    ]) {
        const item = document.createElement('div');
        const itemLabel = document.createElement('span');
        itemLabel.textContent = label;
        const itemValue = document.createElement('strong');
        itemValue.textContent = value;
        item.append(itemLabel, itemValue);
        metadata.append(item);
    }

    const lines = document.createElement('table');
    lines.className = 'payslip-lines';
    const body = document.createElement('tbody');
    body.append(
        payslipLine('Base salary', formatMoney(payslip.baseSalary, payslip.currency)),
        payslipLine('Allowances', formatMoney(payslip.allowances, payslip.currency)),
        payslipLine('Gross salary', formatMoney(payslip.grossSalary, payslip.currency), true),
        payslipLine('Manual deductions', `− ${formatMoney(payslip.deductions, payslip.currency)}`),
        payslipLine('Net pay', formatMoney(payslip.netSalary, payslip.currency), true)
    );
    lines.append(body);

    const footnote = document.createElement('p');
    footnote.className = 'payslip-footnote';
    footnote.textContent = 'Generated from manually entered salary components. Tax and statutory deductions are not calculated.';
    elements.payslipSheet.append(brand, titleRow, metadata, lines, footnote);
    elements.payslipDialog.showModal();
}

async function handleEmployeeAction(event) {
    const button = event.target.closest('button[data-action]');
    if (!button) {
        return;
    }
    const employee = state.employees.find((item) => item.id === Number(button.dataset.id));
    if (!employee) {
        return;
    }
    if (button.dataset.action === 'edit-employee') {
        openEmployeeDialog(employee);
        return;
    }
    if (button.dataset.action === 'toggle-employee') {
        const status = employee.status === 'active' ? 'inactive' : 'active';
        await api(`/api/employees/${employee.id}/status`, jsonOptions('PATCH', { status }));
        await Promise.all([loadEmployees(), loadDashboard()]);
        showToast(`${employee.name} is now ${status}.`);
    }
}

async function handleAttendanceAction(event) {
    const button = event.target.closest('button[data-action="save-attendance"]');
    if (!button) {
        return;
    }
    await saveAttendance(button.closest('tr'));
}

async function handleLeaveAction(event) {
    const button = event.target.closest('button[data-action]');
    if (!button || !['review-leave', 'reject-leave'].includes(button.dataset.action)) {
        return;
    }
    await reviewLeave(button.dataset.id, button.dataset.action === 'review-leave' ? 'approved' : 'rejected');
}

async function handlePayslipAction(event) {
    const button = event.target.closest('button[data-action="view-payslip"]');
    if (!button) {
        return;
    }
    const payslips = await api(`/api/payroll`);
    const payslip = payslips.find((item) => item.id === Number(button.dataset.id));
    if (!payslip) {
        throw new Error('Payslip not found. Refresh the payroll list and try again.');
    }
    openPayslip(payslip);
}

function runSafely(action) {
    return (...args) => {
        action(...args).catch((error) => showToast(error.message, 'error'));
    };
}

async function initialize() {
    elements.todayChip.textContent = new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
    }).format(new Date());
    elements.attendanceDate.value = localDateString();
    document.getElementById('leave-start').value = localDateString();
    document.getElementById('leave-end').value = localDateString();
    document.getElementById('promotion-date').value = localDateString();
    elements.payrollMonth.value = localMonthString();
    elements.payrollFilterMonth.value = localMonthString();

    try {
        const configuration = await api('/api/config');
        state.currency = configuration.currency;
        document.querySelectorAll('.currency-label').forEach((label) => {
            label.textContent = state.currency;
        });
        await api('/api/health');
        setConnectionStatus(true);
        await Promise.all([
            loadEmployees(),
            loadAttendance(),
            loadLeaves(),
            loadPromotions(),
            loadPayroll(),
            loadDashboard()
        ]);
    } catch (error) {
        setConnectionStatus(false);
        showToast(`Cannot load workspace data: ${error.message}`, 'error');
    }
}

document.querySelectorAll('[data-page-link]').forEach((link) => {
    link.addEventListener('click', () => setPage(link.dataset.pageLink));
});

elements.mobileMenu.addEventListener('click', () => {
    const open = elements.sidebar.classList.toggle('mobile-open');
    elements.mobileMenu.setAttribute('aria-expanded', String(open));
});

document.getElementById('add-employee-button').addEventListener('click', () => openEmployeeDialog());
document.getElementById('employee-dialog-close').addEventListener('click', () => closeEmployeeDialog());
document.getElementById('employee-dialog-cancel').addEventListener('click', () => closeEmployeeDialog());
elements.employeeForm.addEventListener('submit', runSafely(saveEmployee));
elements.employeeRows.addEventListener('click', runSafely(handleEmployeeAction));
elements.attendanceRows.addEventListener('click', runSafely(handleAttendanceAction));
elements.leaveRows.addEventListener('click', runSafely(handleLeaveAction));
elements.payrollRows.addEventListener('click', runSafely(handlePayslipAction));
document.getElementById('leave-form').addEventListener('submit', runSafely(createLeave));
document.getElementById('promotion-form').addEventListener('submit', runSafely(createPromotion));
document.getElementById('payroll-form').addEventListener('submit', runSafely(createPayslip));
elements.employeeSearch.addEventListener('input', renderEmployees);
elements.includeInactive.addEventListener('change', runSafely(loadEmployees));
elements.attendanceDate.addEventListener('change', runSafely(loadAttendance));
elements.payrollEmployee.addEventListener('change', updatePayrollBase);
elements.payrollFilterMonth.addEventListener('change', runSafely(loadPayroll));
document.getElementById('payslip-close').addEventListener('click', () => elements.payslipDialog.close());
document.getElementById('payslip-print').addEventListener('click', () => window.print());

initialize();
