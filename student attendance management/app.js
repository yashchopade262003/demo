'use strict';

const storageKey = 'attendly-student-attendance-v1';
const attendanceStatuses = new Set(['present', 'absent']);

const elements = {
    addButtons: [
        document.getElementById('add-student-button'),
        document.getElementById('panel-add-button')
    ],
    dialog: document.getElementById('student-dialog'),
    form: document.getElementById('student-form'),
    formTitle: document.getElementById('dialog-title'),
    formError: document.getElementById('form-error'),
    closeDialog: document.getElementById('dialog-close'),
    cancelDialog: document.getElementById('dialog-cancel'),
    nameInput: document.getElementById('student-name'),
    idInput: document.getElementById('student-id'),
    ageInput: document.getElementById('student-age'),
    rollInput: document.getElementById('student-roll'),
    dateInput: document.getElementById('attendance-date'),
    searchInput: document.getElementById('student-search'),
    studentRows: document.getElementById('student-rows'),
    statusMessage: document.getElementById('status-message'),
    todayDate: document.getElementById('today-date'),
    totalCount: document.getElementById('total-count'),
    presentCount: document.getElementById('present-count'),
    absentCount: document.getElementById('absent-count'),
    unmarkedCount: document.getElementById('unmarked-count')
};

function emptyState() {
    return { students: [], attendance: {} };
}

function loadState() {
    try {
        const savedState = localStorage.getItem(storageKey);
        if (!savedState) {
            return emptyState();
        }

        const parsedState = JSON.parse(savedState);
        if (
            !parsedState ||
            !Array.isArray(parsedState.students) ||
            !parsedState.attendance ||
            typeof parsedState.attendance !== 'object' ||
            Array.isArray(parsedState.attendance)
        ) {
            throw new TypeError('Saved attendance data has an invalid format.');
        }

        return parsedState;
    } catch (error) {
        console.error('Unable to load saved student data.', error);
        elements.statusMessage.textContent = 'Saved data could not be loaded. New changes may replace invalid browser data.';
        return emptyState();
    }
}

const state = loadState();
let editingRecordId = null;

function localDateString(date = new Date()) {
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return localDate.toISOString().slice(0, 10);
}

function makeRecordId() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function saveState() {
    try {
        localStorage.setItem(storageKey, JSON.stringify(state));
        return true;
    } catch (error) {
        console.error('Unable to save student attendance data.', error);
        elements.statusMessage.textContent = 'Changes could not be saved in this browser.';
        return false;
    }
}

function setMessage(message) {
    elements.statusMessage.textContent = message;
}

function attendanceForDate(date) {
    return state.attendance[date] || {};
}

function renderSummary() {
    const statuses = attendanceForDate(elements.dateInput.value);
    const present = state.students.filter((student) => statuses[student.recordId] === 'present').length;
    const absent = state.students.filter((student) => statuses[student.recordId] === 'absent').length;

    elements.totalCount.textContent = String(state.students.length);
    elements.presentCount.textContent = String(present);
    elements.absentCount.textContent = String(absent);
    elements.unmarkedCount.textContent = String(state.students.length - present - absent);
}

function createTextCell(value, className) {
    const cell = document.createElement('td');
    if (className) {
        cell.className = className;
    }
    cell.textContent = value;
    return cell;
}

function createAttendanceCell(student, status) {
    const cell = document.createElement('td');
    const select = document.createElement('select');
    select.className = `attendance-select${status ? ` ${status}` : ''}`;
    select.dataset.recordId = student.recordId;
    select.setAttribute('aria-label', `Attendance for ${student.name}`);

    const options = [
        ['', 'Not marked'],
        ['present', 'Present'],
        ['absent', 'Absent']
    ];
    for (const [value, label] of options) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        option.selected = value === status;
        select.append(option);
    }

    cell.append(select);
    return cell;
}

function createActionCell(student) {
    const cell = document.createElement('td');
    const actions = document.createElement('div');
    actions.className = 'row-actions';

    const editButton = document.createElement('button');
    editButton.className = 'action-button';
    editButton.type = 'button';
    editButton.dataset.action = 'edit';
    editButton.dataset.recordId = student.recordId;
    editButton.setAttribute('aria-label', `Edit ${student.name}`);
    editButton.textContent = 'Edit';

    const deleteButton = document.createElement('button');
    deleteButton.className = 'action-button delete';
    deleteButton.type = 'button';
    deleteButton.dataset.action = 'delete';
    deleteButton.dataset.recordId = student.recordId;
    deleteButton.setAttribute('aria-label', `Delete ${student.name}`);
    deleteButton.textContent = 'Delete';

    actions.append(editButton, deleteButton);
    cell.append(actions);
    return cell;
}

function renderStudents() {
    const query = elements.searchInput.value.trim().toLocaleLowerCase();
    const statuses = attendanceForDate(elements.dateInput.value);
    const visibleStudents = state.students.filter((student) =>
        [student.name, student.studentId, student.rollNo]
            .some((value) => String(value).toLocaleLowerCase().includes(query))
    );
    const rows = document.createDocumentFragment();

    if (visibleStudents.length === 0) {
        const row = document.createElement('tr');
        row.className = 'empty-row';
        const cell = document.createElement('td');
        cell.colSpan = 6;
        cell.textContent = state.students.length === 0
            ? 'No students yet. Add a student to start taking attendance.'
            : 'No students match your search.';
        row.append(cell);
        rows.append(row);
    } else {
        for (const student of visibleStudents) {
            const row = document.createElement('tr');
            const nameCell = document.createElement('td');
            nameCell.className = 'student-name';

            const initials = student.name
                .trim()
                .split(/\s+/)
                .slice(0, 2)
                .map((part) => part.charAt(0).toLocaleUpperCase())
                .join('');
            const avatar = document.createElement('span');
            avatar.className = 'student-initial';
            avatar.setAttribute('aria-hidden', 'true');
            avatar.textContent = initials || '?';

            const name = document.createElement('span');
            name.textContent = student.name;
            nameCell.append(avatar, name);

            row.append(
                nameCell,
                createTextCell(student.studentId, 'student-id'),
                createTextCell(String(student.age), 'student-age'),
                createTextCell(student.rollNo, 'roll-number'),
                createAttendanceCell(student, statuses[student.recordId] || ''),
                createActionCell(student)
            );
            rows.append(row);
        }
    }

    elements.studentRows.replaceChildren(rows);
    renderSummary();
}

function openStudentDialog(student = null) {
    editingRecordId = student ? student.recordId : null;
    elements.form.reset();
    elements.formError.textContent = '';
    elements.formTitle.textContent = student ? 'Edit student' : 'Add a student';

    if (student) {
        elements.nameInput.value = student.name;
        elements.idInput.value = student.studentId;
        elements.ageInput.value = String(student.age);
        elements.rollInput.value = student.rollNo;
    }

    elements.dialog.showModal();
    elements.nameInput.focus();
}

function closeStudentDialog() {
    elements.dialog.close();
    editingRecordId = null;
}

function handleStudentSave(event) {
    event.preventDefault();

    const wasEditing = Boolean(editingRecordId);
    const student = {
        name: elements.nameInput.value.trim(),
        studentId: elements.idInput.value.trim(),
        age: Number(elements.ageInput.value),
        rollNo: elements.rollInput.value.trim()
    };

    const duplicateStudentId = state.students.some((existing) =>
        existing.recordId !== editingRecordId &&
        existing.studentId.toLocaleLowerCase() === student.studentId.toLocaleLowerCase()
    );
    const duplicateRollNo = state.students.some((existing) =>
        existing.recordId !== editingRecordId &&
        existing.rollNo.toLocaleLowerCase() === student.rollNo.toLocaleLowerCase()
    );

    if (duplicateStudentId) {
        elements.formError.textContent = 'That student ID is already in use.';
        elements.idInput.focus();
        return;
    }
    if (duplicateRollNo) {
        elements.formError.textContent = 'That roll number is already in use.';
        elements.rollInput.focus();
        return;
    }

    if (editingRecordId) {
        const existingStudent = state.students.find((item) => item.recordId === editingRecordId);
        Object.assign(existingStudent, student);
    } else {
        state.students.push({ ...student, recordId: makeRecordId() });
    }

    const saved = saveState();
    renderStudents();
    closeStudentDialog();
    setMessage(saved
        ? (wasEditing ? 'Student details updated.' : 'Student added.')
        : 'Student details were updated, but could not be saved in this browser.');
}

function updateAttendance(recordId, status) {
    const studentExists = state.students.some((student) => student.recordId === recordId);
    if (!studentExists || (status && !attendanceStatuses.has(status))) {
        setMessage('Could not update attendance. Please try again.');
        return;
    }

    const date = elements.dateInput.value;
    if (!state.attendance[date]) {
        state.attendance[date] = {};
    }

    if (status) {
        state.attendance[date][recordId] = status;
    } else {
        delete state.attendance[date][recordId];
        if (Object.keys(state.attendance[date]).length === 0) {
            delete state.attendance[date];
        }
    }

    const saved = saveState();
    renderStudents();
    const student = state.students.find((item) => item.recordId === recordId);
    setMessage(status
        ? `${student.name} marked ${status} for ${date}${saved ? '.' : ', but could not be saved in this browser.'}`
        : `Attendance cleared for ${student.name} on ${date}${saved ? '.' : ', but could not be saved in this browser.'}`);
}

function deleteStudent(recordId) {
    const studentIndex = state.students.findIndex((student) => student.recordId === recordId);
    if (studentIndex === -1) {
        return;
    }

    const [student] = state.students.splice(studentIndex, 1);
    for (const date of Object.keys(state.attendance)) {
        delete state.attendance[date][recordId];
        if (Object.keys(state.attendance[date]).length === 0) {
            delete state.attendance[date];
        }
    }

    const saved = saveState();
    renderStudents();
    setMessage(saved
        ? `${student.name} removed from the class list.`
        : `${student.name} was removed, but the change could not be saved in this browser.`);
}

elements.dateInput.value = localDateString();
elements.todayDate.textContent = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
}).format(new Date());

for (const button of elements.addButtons) {
    button.addEventListener('click', () => openStudentDialog());
}

elements.closeDialog.addEventListener('click', closeStudentDialog);
elements.cancelDialog.addEventListener('click', closeStudentDialog);
elements.form.addEventListener('submit', handleStudentSave);
elements.searchInput.addEventListener('input', renderStudents);
elements.dateInput.addEventListener('change', renderStudents);
elements.studentRows.addEventListener('change', (event) => {
    const select = event.target.closest('select[data-record-id]');
    if (select) {
        updateAttendance(select.dataset.recordId, select.value);
    }
});

elements.studentRows.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) {
        return;
    }

    const student = state.students.find((item) => item.recordId === button.dataset.recordId);
    if (!student) {
        return;
    }

    if (button.dataset.action === 'edit') {
        openStudentDialog(student);
    } else if (button.dataset.action === 'delete') {
        deleteStudent(student.recordId);
    }
});

renderStudents();
