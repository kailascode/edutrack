
import { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import {
  GraduationCap, Users, UserRound, Building2, Megaphone,
  Bell, LogOut, Plus, Search, Edit, Trash2, X, Save,
  Lock, Eye, EyeOff, Paperclip, ArrowLeft, School,
  KeyRound, Check, ChevronRight, FileSpreadsheet,
  Upload, AlertCircle
} from "lucide-react";
import "./App.css";

function makeTemporaryPassword(length = 12) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#$";
  return Array.from(
    { length },
    () => chars[Math.floor(Math.random() * chars.length)]
  ).join("");
}

function normalizeBatch(value) {
  if (!value) return "";

  const text = String(value).trim();

  if (/^\d{4}\s*[-–]\s*\d{4}$/.test(text)) {
    return text.replace(/\s/g, "").replace("–", "-");
  }

  const year = Number(text);

  if (Number.isFinite(year) && year >= 1900 && year <= 2200) {
    return `${year}-${year + 4}`;
  }

  return text;
}

function normalizeHeader(value) {
  return String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]/g, "");
}

function getCell(row, aliases) {
  const normalized = {};

  Object.entries(row).forEach(([key, value]) => {
    normalized[normalizeHeader(key)] = value;
  });

  for (const alias of aliases) {
    const key = normalizeHeader(alias);

    if (
      normalized[key] !== undefined &&
      normalized[key] !== null &&
      String(normalized[key]).trim() !== ""
    ) {
      return String(normalized[key]).trim();
    }
  }

  return "";
}

function matchDepartment(value, departments) {
  const search = String(value || "").trim().toLowerCase();

  if (!search) return null;

  return departments.find(department =>
    String(department.code || "").trim().toLowerCase() === search ||
    String(department.name || "").trim().toLowerCase() === search
  ) || null;
}

function AdminHeader({ userId, onSignOut }) {
  return (
    <header className="topbar">
      <div className="brand">
        <GraduationCap size={28} />
        <span>EduTrack</span>
      </div>

      <div className="topbar-user">
        <div className="avatar">
          {userId?.charAt(0)?.toUpperCase() || "A"}
        </div>
        <span>{userId}</span>
        <button
          className="icon-button"
          title="Sign out"
          onClick={onSignOut}
        >
          <LogOut size={19} />
        </button>
      </div>
    </header>
  );
}

function AdminModal({
  title,
  fields,
  initial = {},
  onClose,
  onSave
}) {
  const [values, setValues] = useState(initial);

  function update(key, value) {
    setValues(old => ({ ...old, [key]: value }));
  }

  function submit(e) {
    e.preventDefault();
    onSave(values);
  }

  return (
    <div className="modal-backdrop">
      <form className="modal-card" onSubmit={submit}>
        <div className="modal-header">
          <h2>{title}</h2>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
          >
            <X />
          </button>
        </div>

        <div className="form-grid">
          {fields.map(field => (
            <label key={field.key}>
              {field.label}

              {field.options ? (
                <select
                  required={field.required !== false}
                  value={values[field.key] || ""}
                  onChange={e => update(field.key, e.target.value)}
                >
                  <option value="">Select {field.label}</option>

                  {field.options.map(option => (
                    <option key={option.value ?? option} value={option.value ?? option}>
                      {option.label ?? option}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  required={field.required !== false}
                  type={field.type || "text"}
                  value={values[field.key] || ""}
                  placeholder={field.placeholder || field.label}
                  onChange={e => update(field.key, e.target.value)}
                />
              )}
            </label>
          ))}
        </div>

        <div className="modal-actions">
          <button
            type="button"
            className="secondary"
            onClick={onClose}
          >
            Cancel
          </button>

          <button className="primary" type="submit">
            <Save size={17} /> Save
          </button>
        </div>
      </form>
    </div>
  );
}

function AdminPasswordConfirm({ count, onCancel, onConfirm }) {
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);

  return (
    <div className="modal-backdrop">
      <form
        className="modal-card"
        onSubmit={e => {
          e.preventDefault();
          if (password.trim()) onConfirm(password);
        }}
      >
        <div className="modal-header">
          <h2>Confirm Deletion</h2>

          <button
            type="button"
            className="icon-button"
            onClick={onCancel}
          >
            <X />
          </button>
        </div>

        <p className="muted">
          Enter your current Admin password to confirm deletion of {count} item(s).
        </p>

        <label>Admin Password</label>

        <div className="password-field">
          <input
            autoFocus
            required
            type={show ? "text" : "password"}
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder="Enter your current password"
          />

          <button
            type="button"
            className="icon-button"
            onClick={() => setShow(value => !value)}
          >
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>

        <p className="muted small-text">
          Frontend preview only. Real password verification must be handled by your authentication backend.
        </p>

        <div className="modal-actions">
          <button
            type="button"
            className="secondary"
            onClick={onCancel}
          >
            Cancel
          </button>

          <button type="submit" className="danger-button">
            <Trash2 size={16} /> Confirm Delete
          </button>
        </div>
      </form>
    </div>
  );
}

/* Excel student import */

function ExcelStudentImport({
  departments,
  students,
  onClose,
  onImport
}) {
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [sheetName, setSheetName] = useState("");

  async function readFile(file) {
    if (!file) return;

    setError("");
    setRows([]);
    setFileName(file.name);
    setLoading(true);

    try {
      const extension = file.name.split(".").pop().toLowerCase();

      if (!["xlsx", "xls"].includes(extension)) {
        throw new Error("Please select an Excel file (.xlsx or .xls).");
      }

      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array" });
      const firstSheet = workbook.SheetNames[0];

      if (!firstSheet) {
        throw new Error("The selected Excel file does not contain a worksheet.");
      }

      setSheetName(firstSheet);

      const worksheet = workbook.Sheets[firstSheet];

      const data = XLSX.utils.sheet_to_json(worksheet, {
        defval: "",
        raw: false
      });

      if (!data.length) {
        throw new Error("No student records were found in the first worksheet.");
      }

      const existingIds = new Set(
        students.map(student =>
          String(student.roll || "").trim().toLowerCase()
        )
      );

      const uploadedIds = new Map();

      data.forEach(record => {
        const roll = getCell(record, [
          "Student ID",
          "Student Id",
          "Roll Number",
          "Roll No",
          "Roll",
          "University ID",
          "Admission Number"
        ]).toLowerCase();

        if (roll) {
          uploadedIds.set(roll, (uploadedIds.get(roll) || 0) + 1);
        }
      });

      const processed = data.map((record, index) => {
        const name = getCell(record, [
          "Student Name",
          "Name",
          "Full Name"
        ]);

        const roll = getCell(record, [
          "Student ID",
          "Student Id",
          "Roll Number",
          "Roll No",
          "Roll",
          "University ID",
          "Admission Number"
        ]);

        const email = getCell(record, [
          "Email",
          "Email Address",
          "Student Email"
        ]);

        const phone = getCell(record, [
          "Phone",
          "Phone Number",
          "Mobile",
          "Mobile Number",
          "Contact Number"
        ]);

        const parentPhone = getCell(record, [
          "Parent Phone",
          "Parent Mobile",
          "Guardian Phone",
          "Parent Contact"
        ]);

        const departmentValue = getCell(record, [
          "Department Code",
          "Department",
          "Department Name",
          "Dept",
          "Dept Code"
        ]);

        const batchValue = getCell(record, [
          "Batch",
          "Admission Batch",
          "Admission Year",
          "Joining Year",
          "Academic Batch"
        ]);

        const department = matchDepartment(
          departmentValue,
          departments
        );

        const batch = normalizeBatch(batchValue);
        const errors = [];

        if (!name) errors.push("Missing student name");
        if (!roll) errors.push("Missing Student ID");
        if (!email) errors.push("Missing email");
        if (!phone) errors.push("Missing phone number");

        if (!departmentValue) {
          errors.push("Missing department");
        } else if (!department) {
          errors.push(`Unknown department: ${departmentValue}`);
        }

        if (!batch) {
          errors.push("Missing admission batch");
        }

        const normalizedRoll = roll.toLowerCase();

        const duplicate = Boolean(
          normalizedRoll &&
          (
            existingIds.has(normalizedRoll) ||
            uploadedIds.get(normalizedRoll) > 1
          )
        );

        return {
          rowNumber: index + 2,
          name,
          roll,
          email,
          phone,
          parentPhone,
          department: department?.code || "",
          departmentName: department?.name || departmentValue,
          batch,
          errors,
          duplicate
        };
      });

      setRows(processed);
    } catch (err) {
      setError(err.message || "Unable to read this Excel file.");
    } finally {
      setLoading(false);
    }
  }

  const validRows = rows.filter(
    row => !row.errors.length && !row.duplicate
  );

  const invalidRows = rows.filter(
    row => row.errors.length > 0
  );

  const duplicateRows = rows.filter(
    row => row.duplicate
  );

  function confirmImport() {
    if (!validRows.length) return;

    onImport(validRows);
    onClose();
  }

  return (
    <div className="modal-backdrop">
      <div
        className="modal-card"
        style={{ maxWidth: 950, width: "95%" }}
      >
        <div className="modal-header">
          <div>
            <h2>Import Students from Excel</h2>
            <p className="muted">
              Upload a spreadsheet to automatically organize students by department and batch.
            </p>
          </div>

          <button
            className="icon-button"
            onClick={onClose}
          >
            <X />
          </button>
        </div>

        <div
          style={{
            border: "2px dashed #b9c4df",
            borderRadius: 12,
            padding: 24,
            textAlign: "center",
            marginBottom: 18
          }}
        >
          <FileSpreadsheet size={42} color="#3449A5" />

          <h3>Upload Excel Spreadsheet</h3>

          <p className="muted small-text">
            Supported formats: .xlsx and .xls
          </p>

          <label
            className="primary"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              padding: "10px 16px",
              borderRadius: 8,
              cursor: "pointer"
            }}
          >
            <Upload size={17} />
            Choose Excel File

            <input
              type="file"
              accept=".xlsx,.xls"
              hidden
              onChange={e => readFile(e.target.files?.[0])}
            />
          </label>

          {fileName && (
            <p className="muted small-text" style={{ marginTop: 12 }}>
              <FileSpreadsheet size={15} style={{ verticalAlign: "middle" }} />
              {" "}{fileName}
            </p>
          )}

          {loading && (
            <p className="muted">Reading spreadsheet...</p>
          )}
        </div>

        <div className="panel" style={{ marginBottom: 18 }}>
          <h3>Expected Excel Columns</h3>

          <p className="muted small-text">
            Use these column headings in the first row. The importer also recognizes common alternative headings.
          </p>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 8,
              marginTop: 10
            }}
          >
            {[
              "Student Name",
              "Student ID",
              "Email",
              "Phone",
              "Parent Phone",
              "Department Code",
              "Admission Year"
            ].map(item => (
              <span
                key={item}
                style={{
                  background: "#eef1fb",
                  color: "#3449A5",
                  borderRadius: 6,
                  padding: "6px 10px",
                  fontSize: 12
                }}
              >
                {item}
              </span>
            ))}
          </div>

          <p className="muted small-text" style={{ marginTop: 12 }}>
            Department must match an existing department name or code. Admission year 2024 becomes batch 2024-2028.
          </p>
        </div>

        {error && (
          <div
            className="panel"
            style={{
              border: "1px solid #e2a0a0",
              color: "#a52a2a",
              marginBottom: 16
            }}
          >
            <AlertCircle size={17} style={{ verticalAlign: "middle" }} />
            {" "}{error}
          </div>
        )}

        {rows.length > 0 && (
          <>
            <div className="stats-grid" style={{ marginBottom: 18 }}>
              <div className="stat-card">
                <div className="stat-icon"><Users /></div>
                <div>
                  <strong>{rows.length}</strong>
                  <span>Total Rows</span>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-icon"><Check /></div>
                <div>
                  <strong>{validRows.length}</strong>
                  <span>Ready to Import</span>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-icon"><AlertCircle /></div>
                <div>
                  <strong>{invalidRows.length}</strong>
                  <span>Invalid Rows</span>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-icon"><X /></div>
                <div>
                  <strong>{duplicateRows.length}</strong>
                  <span>Duplicates</span>
                </div>
              </div>
            </div>

            <div className="panel" style={{ marginBottom: 18 }}>
              <h3>Import Summary</h3>

              <p className="muted small-text">
                Worksheet: {sheetName}
              </p>

              {Object.entries(
                validRows.reduce((result, row) => {
                  const key = `${row.departmentName} · ${row.batch}`;
                  result[key] = (result[key] || 0) + 1;
                  return result;
                }, {})
              ).map(([key, count]) => (
                <p key={key}>
                  <strong>{key}</strong>: {count} student(s)
                </p>
              ))}

              {!validRows.length && (
                <p className="muted">
                  There are no valid records ready to import.
                </p>
              )}
            </div>

            <div className="panel">
              <h3>Student Preview</h3>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Excel Row</th>
                      <th>Name</th>
                      <th>Student ID</th>
                      <th>Department</th>
                      <th>Batch</th>
                      <th>Status</th>
                    </tr>
                  </thead>

                  <tbody>
                    {rows.map(row => (
                      <tr key={row.rowNumber}>
                        <td>{row.rowNumber}</td>
                        <td>{row.name || "—"}</td>
                        <td>{row.roll || "—"}</td>
                        <td>{row.departmentName || "—"}</td>
                        <td>{row.batch || "—"}</td>
                        <td>
                          {row.duplicate ? (
                            <span style={{ color: "#b45309" }}>
                              Duplicate
                            </span>
                          ) : row.errors.length ? (
                            <span
                              title={row.errors.join(", ")}
                              style={{ color: "#b91c1c" }}
                            >
                              Invalid: {row.errors.join(", ")}
                            </span>
                          ) : (
                            <span style={{ color: "#15803d" }}>
                              Ready
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        <div className="modal-actions">
          <button
            className="secondary"
            onClick={onClose}
          >
            Cancel
          </button>

          <button
            className="primary"
            disabled={!validRows.length || loading}
            onClick={confirmImport}
          >
            <Check size={17} />
            Import {validRows.length} Students
          </button>
        </div>
      </div>
    </div>
  );
}

/* Reusable management table */

function AdminTable({
  title,
  description,
  rows,
  columns,
  onAdd,
  onEdit,
  onDelete,
  onView,
  extraActions,
  selectable = false,
  onBulkDelete
}) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState([]);

  const filtered = rows.filter(row =>
    Object.values(row)
      .join(" ")
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  function toggle(id) {
    setSelected(old =>
      old.includes(id)
        ? old.filter(value => value !== id)
        : [...old, id]
    );
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>{title}</h2>
          {description && <p className="muted">{description}</p>}
          <p className="muted small-text">
            {rows.length} records
          </p>
        </div>

        {onAdd && (
          <button className="primary" onClick={onAdd}>
            <Plus size={17} /> Add New
          </button>
        )}
      </div>

      <div className="table-tools">
        <div className="search-box">
          <Search size={17} />

          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search..."
          />
        </div>
      </div>

      {selectable && (
        <div className="selection-actions">
          <button
            className="secondary"
            onClick={() => setSelected(filtered.map(row => row.id))}
          >
            Select All
          </button>

          <button
            className="secondary"
            onClick={() => setSelected([])}
          >
            Cancel
          </button>

          <button
            className="danger-button"
            disabled={!selected.length}
            onClick={() => {
              onBulkDelete(selected);
              setSelected([]);
            }}
          >
            <Trash2 size={16} /> Delete Selected ({selected.length})
          </button>
        </div>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {selectable && <th>Select</th>}

              {columns.map(column => (
                <th key={column.key}>{column.label}</th>
              ))}

              {(onEdit || onDelete || onView || extraActions) && (
                <th>Actions</th>
              )}
            </tr>
          </thead>

          <tbody>
            {filtered.map(row => (
              <tr key={row.id}>
                {selectable && (
                  <td>
                    <input
                      type="checkbox"
                      checked={selected.includes(row.id)}
                      onChange={() => toggle(row.id)}
                    />
                  </td>
                )}

                {columns.map(column => (
                  <td key={column.key}>
                    {row[column.key] || "—"}
                  </td>
                ))}

                {(onEdit || onDelete || onView || extraActions) && (
                  <td className="action-cell">
                    {onView && (
                      <button
                        className="icon-button"
                        title="View"
                        onClick={() => onView(row)}
                      >
                        <Eye size={17} />
                      </button>
                    )}

                    {onEdit && (
                      <button
                        className="icon-button"
                        title="Edit"
                        onClick={() => onEdit(row)}
                      >
                        <Edit size={17} />
                      </button>
                    )}

                    {extraActions?.(row)}

                    {onDelete && (
                      <button
                        className="icon-button danger-text"
                        title="Delete"
                        onClick={() => onDelete(row)}
                      >
                        <Trash2 size={17} />
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}

            {!filtered.length && (
              <tr>
                <td
                  colSpan={columns.length + (selectable ? 2 : 1)}
                  className="empty-cell"
                >
                  No records found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* Year selector */

function YearPicker({ title, value, onChange }) {
  const [startYear, setStartYear] = useState(2020);

  const years = Array.from(
    { length: 16 },
    (_, index) => startYear + index
  );

  return (
    <div className="panel" style={{ padding: 16 }}>
      <div className="panel-header">
        <strong>{title}: {value || "Choose year"}</strong>

        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            className="secondary"
            onClick={() => setStartYear(year => year - 16)}
          >
            ‹
          </button>

          <button
            type="button"
            className="secondary"
            onClick={() => setStartYear(year => year + 16)}
          >
            ›
          </button>
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
          gap: 8
        }}
      >
        {years.map(year => (
          <button
            key={year}
            type="button"
            className={Number(value) === year ? "primary" : "secondary"}
            onClick={() => onChange(String(year))}
            style={{ justifyContent: "center" }}
          >
            {year}
          </button>
        ))}
      </div>
    </div>
  );
}

function CreateBatchModal({ onClose, onCreate }) {
  const [admissionYear, setAdmissionYear] = useState("");
  const [graduationYear, setGraduationYear] = useState("");

  const valid =
    admissionYear &&
    graduationYear &&
    Number(graduationYear) > Number(admissionYear);

  return (
    <div className="modal-backdrop">
      <div className="modal-card" style={{ maxWidth: 620 }}>
        <div className="modal-header">
          <h2>Create New Batch</h2>

          <button
            className="icon-button"
            onClick={onClose}
          >
            <X />
          </button>
        </div>

        <p className="muted">
          Select the admission year and graduation year for this batch.
        </p>

        <YearPicker
          title="Admission Year"
          value={admissionYear}
          onChange={setAdmissionYear}
        />

        <YearPicker
          title="Graduation Year"
          value={graduationYear}
          onChange={setGraduationYear}
        />

        <div className="panel" style={{ marginTop: 12 }}>
          <strong>Selected Batch</strong>

          <h2 style={{ margin: "8px 0" }}>
            {valid
              ? `${admissionYear}–${graduationYear}`
              : "Select both years"}
          </h2>

          {!valid && admissionYear && graduationYear && (
            <p className="muted small-text">
              Graduation year must be later than admission year.
            </p>
          )}
        </div>

        <div className="modal-actions">
          <button className="secondary" onClick={onClose}>
            Cancel
          </button>

          <button
            className="primary"
            disabled={!valid}
            onClick={() => onCreate(`${admissionYear}-${graduationYear}`)}
          >
            <Check size={17} /> OK
          </button>
        </div>
      </div>
    </div>
  );
}

/* Notices */

function AdminNotices({ notices, setNotices, addEvent }) {
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState([]);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState([]);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const filtered = notices.filter(item =>
    `${item.title} ${item.description || ""}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  function publish(e) {
    e.preventDefault();

    const notice = {
      id: Date.now(),
      title: title.trim(),
      description: description.trim(),
      date: new Date().toLocaleDateString(),
      files
    };

    setNotices(old => [notice, ...old]);
    addEvent(`Published notice: ${notice.title}`);

    setTitle("");
    setDescription("");
    setFiles([]);
    setShowForm(false);
  }

  function deleteSelected() {
    if (!deleteTarget) return;

    setNotices(old =>
      old.filter(item => !deleteTarget.ids.includes(item.id))
    );

    addEvent(`Deleted ${deleteTarget.ids.length} notice(s)`);
    setSelected([]);
    setDeleteTarget(null);

    alert("Frontend preview: password verification is not connected to authentication.");
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>College Notices</h2>
          <p className="muted">
            Publish and manage college-wide notices.
          </p>
        </div>

        <button
          className="primary"
          onClick={() => setShowForm(value => !value)}
        >
          <Plus size={17} /> Publish Notice
        </button>
      </div>

      {showForm && (
        <form className="inline-add-form" onSubmit={publish}>
          <input
            required
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder="Notice title"
          />

          <textarea
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder="Notice details"
            rows={3}
          />

          <label className="staff-file-picker">
            <Paperclip size={18} /> Attach files

            <input
              type="file"
              multiple
              onChange={e => setFiles(Array.from(e.target.files || []))}
            />
          </label>

          {files.map((file, index) => (
            <p
              className="small-text muted"
              key={`${file.name}-${index}`}
            >
              {file.name}
            </p>
          ))}

          <div className="modal-actions">
            <button
              className="secondary"
              type="button"
              onClick={() => setShowForm(false)}
            >
              Cancel
            </button>

            <button className="primary" type="submit">
              <Megaphone size={17} /> Publish
            </button>
          </div>
        </form>
      )}

      <div className="list-toolbar">
        <div className="search-box">
          <Search size={17} />

          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search notices..."
          />
        </div>

        <div className="selection-actions">
          <button
            className="secondary"
            onClick={() => setSelected(filtered.map(item => item.id))}
          >
            Select All
          </button>

          <button
            className="secondary"
            onClick={() => setSelected([])}
          >
            Cancel
          </button>

          <button
            className="danger-button"
            disabled={!selected.length}
            onClick={() => setDeleteTarget({ ids: selected })}
          >
            <Trash2 size={16} /> Delete Selected
          </button>
        </div>
      </div>

      <div className="managed-list">
        {filtered.map(item => (
          <div className="managed-item" key={item.id}>
            <input
              type="checkbox"
              checked={selected.includes(item.id)}
              onChange={() => setSelected(old =>
                old.includes(item.id)
                  ? old.filter(id => id !== item.id)
                  : [...old, item.id]
              )}
            />

            <div className="managed-item-icon">
              <Megaphone />
            </div>

            <div className="managed-item-body">
              <strong>{item.title}</strong>
              <p>{item.description}</p>

              <span className="muted small-text">
                {item.date}
              </span>

              {item.files?.map((file, index) => (
                <span
                  className="staff-attachment-list"
                  key={`${file.name}-${index}`}
                >
                  <Paperclip size={14} /> {file.name}
                </span>
              ))}
            </div>

            <button
              className="icon-button danger-text"
              title="Delete"
              onClick={() => setDeleteTarget({ ids: [item.id] })}
            >
              <Trash2 size={17} />
            </button>
          </div>
        ))}

        {!filtered.length && (
          <p className="empty-cell">No notices available.</p>
        )}
      </div>

      {deleteTarget && (
        <AdminPasswordConfirm
          count={deleteTarget.ids.length}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={deleteSelected}
        />
      )}
    </section>
  );
}

/* Notifications */

function AdminNotifications({ events, setEvents }) {
  const [selected, setSelected] = useState([]);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [search, setSearch] = useState("");

  const filtered = events.filter(item =>
    `${item.title} ${item.date}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  function remove() {
    if (!deleteTarget) return;

    setEvents(old =>
      old.filter(item => !deleteTarget.ids.includes(item.id))
    );

    setSelected([]);
    setDeleteTarget(null);

    alert("Frontend preview: password verification is not connected to authentication.");
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Notifications</h2>
          <p className="muted">
            Admin account and workspace activity.
          </p>
        </div>
      </div>

      <div className="list-toolbar">
        <div className="search-box">
          <Search size={17} />

          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search notifications..."
          />
        </div>

        <div className="selection-actions">
          <button
            className="secondary"
            onClick={() => setSelected(filtered.map(item => item.id))}
          >
            Select All
          </button>

          <button
            className="secondary"
            onClick={() => setSelected([])}
          >
            Cancel
          </button>

          <button
            className="danger-button"
            disabled={!selected.length}
            onClick={() => setDeleteTarget({ ids: selected })}
          >
            <Trash2 size={16} /> Delete Selected
          </button>
        </div>
      </div>

      <div className="managed-list">
        {filtered.map(item => (
          <div className="managed-item" key={item.id}>
            <input
              type="checkbox"
              checked={selected.includes(item.id)}
              onChange={() => setSelected(old =>
                old.includes(item.id)
                  ? old.filter(id => id !== item.id)
                  : [...old, item.id]
              )}
            />

            <div className="managed-item-icon">
              <Bell />
            </div>

            <div className="managed-item-body">
              <strong>{item.title}</strong>
              <span className="muted small-text">{item.date}</span>
            </div>
          </div>
        ))}

        {!filtered.length && (
          <p className="empty-cell">No notifications available.</p>
        )}
      </div>

      {deleteTarget && (
        <AdminPasswordConfirm
          count={deleteTarget.ids.length}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={remove}
        />
      )}
    </section>
  );
}

/* Settings */

function AdminSettings({ userId, onSignOut, addEvent }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [show, setShow] = useState(false);

  function updatePassword(e) {
    e.preventDefault();

    if (!currentPassword.trim()) {
      alert("Enter your current password.");
      return;
    }

    if (newPassword.length !== 16) {
      alert("Admin password must contain exactly 16 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      alert("New passwords do not match.");
      return;
    }

    alert("Password change preview submitted. No password has been changed because backend authentication is not connected.");

    addEvent("Admin password change requested");

    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
  }

  return (
    <div className="settings-layout">
      <section className="panel">
        <h2>Admin Account Settings</h2>
        <p className="muted">
          Manage your administrator account.
        </p>

        <div className="profile-row">
          <div className="avatar large">
            {userId?.charAt(0)?.toUpperCase() || "A"}
          </div>

          <div>
            <h3>{userId}</h3>
            <p className="muted">Administrator Account</p>
          </div>
        </div>

        <form className="settings-form" onSubmit={updatePassword}>
          <h3>
            <Lock size={18} /> Change Admin Password
          </h3>

          <label>
            Current Password
            <input
              required
              type={show ? "text" : "password"}
              value={currentPassword}
              onChange={e => setCurrentPassword(e.target.value)}
            />
          </label>

          <label>
            New Password
            <input
              required
              type={show ? "text" : "password"}
              maxLength={16}
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              placeholder="Exactly 16 characters"
            />
          </label>

          <label>
            Confirm New Password
            <input
              required
              type={show ? "text" : "password"}
              maxLength={16}
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
            />
          </label>

          <label className="inline-check">
            <input
              type="checkbox"
              checked={show}
              onChange={e => setShow(e.target.checked)}
            />
            Show passwords
          </label>

          <button className="primary" type="submit">
            <Save size={17} /> Update Password
          </button>
        </form>
      </section>

      <section className="panel danger-panel">
        <h3>Sign Out</h3>

        <p className="muted">
          Sign out of your current Admin session.
        </p>

        <button className="danger-button" onClick={onSignOut}>
          <LogOut size={18} /> Sign Out
        </button>
      </section>
    </div>
  );
}

/* Main Admin Workspace */

export default function AdminWorkspace({
  userId,
  onSignOut,
  students,
  setStudents,
  staff,
  setStaff,
  departments,
  setDepartments
}) {
  const [active, setActive] = useState("Home");
  const [selectedDepartment, setSelectedDepartment] = useState(null);
  const [selectedBatch, setSelectedBatch] = useState(null);
  const [batchModal, setBatchModal] = useState(false);
  const [createdBatches, setCreatedBatches] = useState({});
  const [studentModal, setStudentModal] = useState(null);
  const [staffModal, setStaffModal] = useState(null);
  const [departmentModal, setDepartmentModal] = useState(null);
  const [hodModal, setHodModal] = useState(null);
  const [detailStudent, setDetailStudent] = useState(null);
  const [detailStaff, setDetailStaff] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [temporaryPassword, setTemporaryPassword] = useState(null);
  const [notices, setNotices] = useState([]);
  const [excelImportOpen, setExcelImportOpen] = useState(false);

  const [events, setEvents] = useState([
    {
      id: 1,
      title: "Admin workspace session started",
      date: new Date().toLocaleString()
    }
  ]);

  const [deleteAction, setDeleteAction] = useState(null);
  // Browser Back/Forward navigation for the Admin workspace.
  const adminHistoryRestoring = useRef(false);
  const adminPreviousLocation = useRef(null);

  useEffect(() => {
    const initialLocation = {
      edutrackAdminWorkspace: true,
      active: "Home",
      selectedDepartment: null,
      selectedBatch: null
    };

    window.history.pushState(
      initialLocation,
      "",
      window.location.href
    );

    adminPreviousLocation.current = initialLocation;

    function handleAdminPopState(event) {
      const location = event.state;

      adminHistoryRestoring.current = true;

      if (location?.edutrackAdminWorkspace) {
        setActive(location.active || "Home");
        setSelectedDepartment(location.selectedDepartment || null);
        setSelectedBatch(location.selectedBatch || null);
      } else {
        setActive("Home");
        setSelectedDepartment(null);
        setSelectedBatch(null);
      }
    }

    window.addEventListener("popstate", handleAdminPopState);

    return () => {
      window.removeEventListener("popstate", handleAdminPopState);
    };
  }, []);

  // Save each Admin navigation state, including department and batch selection.
  useEffect(() => {
    const currentLocation = {
      edutrackAdminWorkspace: true,
      active,
      selectedDepartment,
      selectedBatch
    };

    if (adminHistoryRestoring.current) {
      adminHistoryRestoring.current = false;
      adminPreviousLocation.current = currentLocation;
      return;
    }

    const previous = adminPreviousLocation.current;

    if (!previous) {
      adminPreviousLocation.current = currentLocation;
      return;
    }

    if (JSON.stringify(previous) === JSON.stringify(currentLocation)) {
      return;
    }

    window.history.pushState(
      currentLocation,
      "",
      window.location.href
    );

    adminPreviousLocation.current = currentLocation;
  }, [active, selectedDepartment, selectedBatch]);

  function addEvent(title) {
    setEvents(old => [
      {
        id: Date.now() + Math.random(),
        title,
        date: new Date().toLocaleString()
      },
      ...old
    ]);
  }

  function navigate(page) {
    setActive(page);
    setSelectedDepartment(null);
    setSelectedBatch(null);
    setStudentModal(null);
    setStaffModal(null);
    setDepartmentModal(null);
    setHodModal(null);

    window.scrollTo?.({
      top: 0,
      behavior: "smooth"
    });
  }

  function askDelete(ids, action) {
    if (!ids.length) return;

    setDeleteAction(() => action);
    setDeleteTarget({ ids });
  }

  function confirmBulkDelete() {
    if (!deleteTarget || !deleteAction) return;

    deleteAction(deleteTarget.ids);

    addEvent(`Deleted ${deleteTarget.ids.length} record(s)`);

    setDeleteTarget(null);
    setDeleteAction(null);

    alert("Frontend preview only: connect password verification to your authentication backend.");
  }

  function removeStudent(row) {
    askDelete(
      [row.id],
      ids => setStudents(old =>
        old.filter(item => !ids.includes(item.id))
      )
    );
  }

  function removeStaff(row) {
    askDelete(
      [row.id],
      ids => setStaff(old =>
        old.filter(item => !ids.includes(item.id))
      )
    );
  }

  function importStudents(importedRows) {
    const newStudents = importedRows.map((row, index) => ({
      id: Date.now() + index + Math.random(),
      name: row.name,
      roll: row.roll,
      email: row.email,
      phone: row.phone,
      parentPhone: row.parentPhone,
      department: row.department,
      batch: row.batch
    }));

    setStudents(old => [...old, ...newStudents]);

    const newBatches = {};

    newStudents.forEach(student => {
      const department = departments.find(
        item => item.code === student.department
      );

      if (!department) return;

      if (!newBatches[department.id]) {
        newBatches[department.id] = [];
      }

      newBatches[department.id].push(student.batch);
    });

    setCreatedBatches(old => {
      const updated = { ...old };

      Object.entries(newBatches).forEach(([departmentId, batchList]) => {
        updated[departmentId] = [
          ...new Set([
            ...(updated[departmentId] || []),
            ...batchList
          ])
        ];
      });

      return updated;
    });

    addEvent(`Imported ${newStudents.length} students from Excel`);

    alert(
      `Successfully imported ${newStudents.length} student(s). They are now grouped by department and admission batch.`
    );
  }

  const departmentStudents = useMemo(() => {
    if (!selectedDepartment) return [];

    return students.filter(
      student => student.department === selectedDepartment.code
    );
  }, [students, selectedDepartment]);

  const batches = useMemo(() => {
    if (!selectedDepartment) return [];

    const studentBatches = departmentStudents
      .map(student => normalizeBatch(student.batch))
      .filter(Boolean);

    const manuallyCreated = createdBatches[selectedDepartment.id] || [];

    return [
      ...new Set([
        ...studentBatches,
        ...manuallyCreated
      ])
    ].sort();
  }, [selectedDepartment, departmentStudents, createdBatches]);

  const departmentStaff = selectedDepartment
    ? staff.filter(person => person.department === selectedDepartment.code)
    : [];

  /* Student saving: works from both department and global pages. */

  function saveStudent(values) {
    const existingStudent = studentModal?.id
      ? students.find(item => item.id === studentModal.id)
      : null;

    const departmentCode =
      selectedDepartment?.code ||
      existingStudent?.department ||
      studentModal?.department ||
      values.department ||
      "";

    const data = {
      ...existingStudent,
      ...studentModal,
      ...values,
      batch: normalizeBatch(
        values.batch ||
        selectedBatch ||
        existingStudent?.batch ||
        studentModal?.batch
      ),
      department: departmentCode,
      id: studentModal?.id || Date.now()
    };

    setStudents(old =>
      studentModal?.id
        ? old.map(item =>
            item.id === studentModal.id ? data : item
          )
        : [...old, data]
    );

    addEvent(
      `${studentModal?.id ? "Updated" : "Added"} student ${data.roll}`
    );

    setStudentModal(null);
  }

  /* Staff saving: works from department and global pages. */

  function saveStaff(values) {
    const existingStaff = staffModal?.id
      ? staff.find(item => item.id === staffModal.id)
      : null;

    const departmentCode =
      selectedDepartment?.code ||
      existingStaff?.department ||
      staffModal?.department ||
      values.department ||
      "";

    const data = {
      ...existingStaff,
      ...staffModal,
      ...values,
      department: departmentCode,
      id: staffModal?.id || Date.now()
    };

    setStaff(old =>
      staffModal?.id
        ? old.map(item =>
            item.id === staffModal.id ? data : item
          )
        : [...old, data]
    );

    addEvent(
      `${staffModal?.id ? "Updated" : "Added"} staff ${data.staffId}`
    );

    setStaffModal(null);
  }

  /* Temporary password preview with five-minute expiry. */

  function generatePassword(person, type) {
    const password = makeTemporaryPassword();

    const expiresAt = Date.now() + 5 * 60 * 1000;

    setTemporaryPassword({
      name: person.name,
      loginId: type === "Student" ? person.roll : person.staffId,
      type,
      password,
      expiresAt
    });

    addEvent(
      `Temporary password generated for ${type} ${
        type === "Student" ? person.roll : person.staffId
      }`
    );
  }

  function createBatch(batch) {
    if (!selectedDepartment) return;

    setCreatedBatches(old => ({
      ...old,
      [selectedDepartment.id]: [
        ...new Set([
          ...(old[selectedDepartment.id] || []),
          batch
        ])
      ]
    }));

    setSelectedBatch(batch);
    setBatchModal(false);

    addEvent(
      `Created batch ${batch} for ${selectedDepartment.code}`
    );
  }

  const studentFields = [
    { key: "name", label: "Student Name" },
    { key: "roll", label: "Student ID / Roll Number" },
    { key: "email", label: "Email", type: "email" },
    { key: "phone", label: "Phone Number" },
    {
      key: "parentPhone",
      label: "Parent Phone",
      required: false
    },
    {
      key: "batch",
      label: "Admission Batch",
      options: batches.length
        ? batches
        : selectedBatch
          ? [selectedBatch]
          : [
              "2022-2026",
              "2023-2027",
              "2024-2028",
              "2025-2029",
              "2026-2030"
            ]
    }
  ];

  const staffFields = [
    { key: "name", label: "Staff Name" },
    { key: "staffId", label: "Staff ID" },
    { key: "email", label: "Email", type: "email" },
    {
      key: "phone",
      label: "Phone Number",
      required: false
    },
    ...(!selectedDepartment
      ? [{
          key: "department",
          label: "Department",
          options: departments.map(department => ({
            value: department.code,
            label: `${department.name} (${department.code})`
          }))
        }]
      : [])
  ];

  const departmentFields = [
    { key: "name", label: "Department Name" },
    { key: "code", label: "Department Code" }
  ];

  function renderDepartments() {
    return (
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Department Management</h2>
            <p className="muted">
              Select a department to manage its students and staff.
            </p>
          </div>

          <button
            className="primary"
            onClick={() => setDepartmentModal({})}
          >
            <Plus size={17} /> Add Department
          </button>
        </div>

        <div className="module-grid">
          {departments.map(department => (
            <button
              className="module-card"
              key={department.id}
              onClick={() => {
                setSelectedDepartment(department);
                setSelectedBatch(null);
              }}
              style={{
                textAlign: "left",
                cursor: "pointer"
              }}
            >
              <div className="module-icon">
                <Building2 size={26} />
              </div>

              <h3>{department.name}</h3>
              <p>Department Code: {department.code}</p>

              <p>
                <strong>HOD:</strong> {department.hod || "Not assigned"}
              </p>

              <span className="muted small-text">
                Open department <ChevronRight size={14} />
              </span>
            </button>
          ))}

          {!departments.length && (
            <p className="muted">
              No departments have been added.
            </p>
          )}
        </div>
      </section>
    );
  }

  function renderSelectedDepartment() {
    return (
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>{selectedDepartment.name}</h2>

            <p className="muted">
              Department Code: {selectedDepartment.code}
            </p>

            <p className="muted">
              <GraduationCap
                size={17}
                style={{ verticalAlign: "middle" }}
              />
              <strong> HOD:</strong>{" "}
              {selectedDepartment.hod || "Not assigned"}
            </p>
          </div>

          <button
            className="secondary"
            onClick={() => setHodModal(selectedDepartment)}
          >
            <Edit size={16} /> Edit HOD
          </button>
        </div>

        <div className="student-tile-grid">
          <button
            className="student-tile"
            onClick={() => {
              setActive("Department Students");
              setSelectedBatch(null);
            }}
          >
            <div className="module-icon">
              <Users size={27} />
            </div>

            <strong>Students</strong>
            <span>Manage department students and batches</span>
          </button>

          <button
            className="student-tile"
            onClick={() => setActive("Department Staff")}
          >
            <div className="module-icon">
              <UserRound size={27} />
            </div>

            <strong>Staff</strong>
            <span>Manage department staff accounts</span>
          </button>
        </div>
      </section>
    );
  }

  function renderDepartmentStudents() {
    if (!selectedBatch) {
      return (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>{selectedDepartment.code} · Student Batches</h2>

              <p className="muted">
                Select an admission batch to view its students.
              </p>
            </div>

            <button
              className="primary"
              onClick={() => setBatchModal(true)}
            >
              <Plus size={17} /> Create New Batch
            </button>
          </div>

          <div className="module-grid">
            {batches.map(batch => (
              <button
                className="module-card"
                key={batch}
                onClick={() => setSelectedBatch(batch)}
                style={{ textAlign: "left" }}
              >
                <div className="module-icon">
                  <School size={26} />
                </div>

                <h3>{batch.replace("-", "–")}</h3>

                <p>
                  {departmentStudents.filter(
                    student => normalizeBatch(student.batch) === batch
                  ).length} students
                </p>

                <span className="muted small-text">
                  Select batch <ChevronRight size={14} />
                </span>
              </button>
            ))}

            {!batches.length && (
              <p className="muted">
                No batches found. Create a new batch to get started.
              </p>
            )}
          </div>
        </section>
      );
    }

    const rows = departmentStudents.filter(
      student => normalizeBatch(student.batch) === selectedBatch
    );

    return (
      <AdminTable
        title={`${selectedDepartment.code} · ${selectedBatch.replace("-", "–")}`}
        description="Manage student accounts in this admission batch."
        rows={rows}
        columns={[
          { key: "name", label: "Name" },
          { key: "roll", label: "Student ID" },
          { key: "email", label: "Email" },
          { key: "phone", label: "Phone" }
        ]}
        onAdd={() => setStudentModal({ batch: selectedBatch })}
        onView={setDetailStudent}
        onEdit={setStudentModal}
        onDelete={removeStudent}
        selectable
        onBulkDelete={ids => askDelete(
          ids,
          selectedIds => setStudents(old =>
            old.filter(item => !selectedIds.includes(item.id))
          )
        )}
        extraActions={row => (
          <button
            className="icon-button"
            title="Generate temporary password"
            onClick={() => generatePassword(row, "Student")}
          >
            <KeyRound size={17} />
          </button>
        )}
      />
    );
  }

  function renderDepartmentStaff() {
    return (
      <AdminTable
        title={`${selectedDepartment.code} · Staff Management`}
        description="Manage staff accounts belonging to this department."
        rows={departmentStaff}
        columns={[
          { key: "name", label: "Name" },
          { key: "staffId", label: "Staff ID" },
          { key: "email", label: "Email" },
          { key: "phone", label: "Phone" }
        ]}
        onAdd={() => setStaffModal({})}
        onView={setDetailStaff}
        onEdit={setStaffModal}
        onDelete={removeStaff}
        selectable
        onBulkDelete={ids => askDelete(
          ids,
          selectedIds => setStaff(old =>
            old.filter(item => !selectedIds.includes(item.id))
          )
        )}
        extraActions={row => (
          <button
            className="icon-button"
            title="Generate temporary password"
            onClick={() => generatePassword(row, "Staff")}
          >
            <KeyRound size={17} />
          </button>
        )}
      />
    );
  }

  function content() {
    if (active === "Home") {
      return (
        <>
          <section className="welcome-banner">
            <div>
              <span className="eyebrow">ADMIN WORKSPACE</span>
              <h1>Welcome back, Admin!</h1>
              <p>
                Manage departments, accounts and college announcements.
              </p>
            </div>

            <GraduationCap size={72} />
          </section>

          <div className="section-heading">
            <h2>Quick Access</h2>
          </div>

          <div className="student-tile-grid">
            {[
              ["Departments", Building2],
              ["Notices", Megaphone]
            ].map(([name, Icon]) => (
              <button
                className="student-tile"
                key={name}
                onClick={() => navigate(name)}
              >
                <div className="module-icon">
                  <Icon size={27} />
                </div>

                <strong>{name}</strong>
                <span>Open section</span>
              </button>
            ))}

            <button
              className="student-tile"
              onClick={() => setExcelImportOpen(true)}
            >
              <div className="module-icon">
                <FileSpreadsheet size={27} />
              </div>

              <strong>Import Students from Excel</strong>

              <span>
                Upload a spreadsheet and automatically assign departments and batches
              </span>
            </button>
          </div>

          <div className="section-heading">
            <h2>Overview</h2>
          </div>

          <div className="stats-grid">
            {[
              ["Departments", departments.length, Building2],
              ["Students", students.length, Users],
              ["Staff", staff.length, UserRound],
              ["Notices", notices.length, Megaphone]
            ].map(([label, value, Icon]) => (
              <div className="stat-card" key={label}>
                <div className="stat-icon">
                  <Icon />
                </div>

                <div>
                  <strong>{value}</strong>
                  <span>{label}</span>
                </div>
              </div>
            ))}
          </div>
        </>
      );
    }

    if (active === "Departments" && !selectedDepartment) {
      return renderDepartments();
    }

    if (active === "Departments" && selectedDepartment) {
      return renderSelectedDepartment();
    }

    if (active === "Department Students" && selectedDepartment) {
      return renderDepartmentStudents();
    }

    if (active === "Department Staff" && selectedDepartment) {
      return renderDepartmentStaff();
    }

    if (active === "Students") {
      return (
        <AdminTable
          title="Student Management"
          description="All registered students."
          rows={students}
          columns={[
            { key: "name", label: "Name" },
            { key: "roll", label: "Student ID" },
            { key: "department", label: "Department" },
            { key: "batch", label: "Batch" },
            { key: "email", label: "Email" }
          ]}
          onView={setDetailStudent}
          onEdit={setStudentModal}
          onDelete={removeStudent}
          selectable
          onBulkDelete={ids => askDelete(
            ids,
            selectedIds => setStudents(old =>
              old.filter(item => !selectedIds.includes(item.id))
            )
          )}
          extraActions={row => (
            <button
              className="icon-button"
              title="Generate temporary password"
              onClick={() => generatePassword(row, "Student")}
            >
              <KeyRound size={17} />
            </button>
          )}
        />
      );
    }

    if (active === "Staff") {
      return (
        <AdminTable
          title="Staff Management"
          description="All registered staff accounts."
          rows={staff}
          columns={[
            { key: "name", label: "Name" },
            { key: "staffId", label: "Staff ID" },
            { key: "department", label: "Department" },
            { key: "email", label: "Email" }
          ]}
          onAdd={() => setStaffModal({})}
          onView={setDetailStaff}
          onEdit={setStaffModal}
          onDelete={removeStaff}
          selectable
          onBulkDelete={ids => askDelete(
            ids,
            selectedIds => setStaff(old =>
              old.filter(item => !selectedIds.includes(item.id))
            )
          )}
          extraActions={row => (
            <button
              className="icon-button"
              title="Generate temporary password"
              onClick={() => generatePassword(row, "Staff")}
            >
              <KeyRound size={17} />
            </button>
          )}
        />
      );
    }

    if (active === "Notices") {
      return (
        <AdminNotices
          notices={notices}
          setNotices={setNotices}
          addEvent={addEvent}
        />
      );
    }

    if (active === "Notifications") {
      return (
        <AdminNotifications
          events={events}
          setEvents={setEvents}
        />
      );
    }

    if (active === "Settings") {
      return (
        <AdminSettings
          userId={userId}
          onSignOut={onSignOut}
          addEvent={addEvent}
        />
      );
    }

    return (
      <section className="panel">
        <h2>{active}</h2>
        <p className="muted">
          This section is not available in the Admin workspace.
        </p>
      </section>
    );
  }

  function handleBack() {
    window.history.back();
  }

  return (
    <div className="student-layout">
      <AdminHeader
        userId={userId}
        onSignOut={onSignOut}
      />

      <main className="student-main">
        {active !== "Home" && (
          <div className="section-heading">
            <button
              className="secondary"
              onClick={handleBack}
            >
              <ArrowLeft size={16} /> Back
            </button>
          </div>
        )}

        {content()}
      </main>

      {excelImportOpen && (
        <ExcelStudentImport
          departments={departments}
          students={students}
          onClose={() => setExcelImportOpen(false)}
          onImport={importStudents}
        />
      )}

      {departmentModal && (
        <AdminModal
          title={
            departmentModal.id
              ? "Edit Department"
              : "Add Department"
          }
          fields={departmentFields}
          initial={departmentModal}
          onClose={() => setDepartmentModal(null)}
          onSave={values => {
            if (departmentModal.id) {
              setDepartments(old => old.map(item =>
                item.id === departmentModal.id
                  ? { ...item, ...values }
                  : item
              ));

              if (selectedDepartment?.id === departmentModal.id) {
                setSelectedDepartment(old => ({
                  ...old,
                  ...values
                }));
              }
            } else {
              setDepartments(old => [
                ...old,
                {
                  id: Date.now(),
                  ...values,
                  hod: "Not assigned"
                }
              ]);
            }

            addEvent(
              `${departmentModal.id ? "Updated" : "Added"} department ${values.code}`
            );

            setDepartmentModal(null);
          }}
        />
      )}

      {studentModal && (
        <AdminModal
          title={
            studentModal.id
              ? "Edit Student"
              : "Add Student"
          }
          fields={studentFields}
          initial={{
            ...studentModal,
            batch: normalizeBatch(
              studentModal.batch || selectedBatch
            )
          }}
          onClose={() => setStudentModal(null)}
          onSave={saveStudent}
        />
      )}

      {staffModal && (
        <AdminModal
          title={
            staffModal.id
              ? "Edit Staff"
              : "Add Staff"
          }
          fields={staffFields}
          initial={staffModal}
          onClose={() => setStaffModal(null)}
          onSave={saveStaff}
        />
      )}

      {hodModal && (
        <AdminModal
          title={`Assign HOD · ${hodModal.code}`}
          fields={[
            {
              key: "hod",
              label: "HOD Name or Staff ID",
              required: true,
              placeholder: "Enter HOD name or registered Staff ID"
            }
          ]}
          initial={hodModal}
          onClose={() => setHodModal(null)}
          onSave={values => {
            setDepartments(old => old.map(item =>
              item.id === hodModal.id
                ? { ...item, hod: values.hod }
                : item
            ));

            if (selectedDepartment?.id === hodModal.id) {
              setSelectedDepartment(old => ({
                ...old,
                hod: values.hod
              }));
            }

            addEvent(`HOD updated for ${hodModal.code}`);
            setHodModal(null);
          }}
        />
      )}

      {batchModal && selectedDepartment && (
        <CreateBatchModal
          onClose={() => setBatchModal(false)}
          onCreate={createBatch}
        />
      )}

      {detailStudent && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header">
              <h2>Student Details</h2>

              <button
                className="icon-button"
                onClick={() => setDetailStudent(null)}
              >
                <X />
              </button>
            </div>

            {[
              ["Name", detailStudent.name],
              ["Student ID", detailStudent.roll],
              ["Email", detailStudent.email],
              ["Phone", detailStudent.phone],
              ["Parent Phone", detailStudent.parentPhone],
              ["Department", detailStudent.department],
              ["Admission Batch", normalizeBatch(detailStudent.batch)]
            ].map(([label, value]) => (
              <p key={label}>
                <strong>{label}:</strong> {value || "—"}
              </p>
            ))}

            <div className="modal-actions">
              <button
                className="secondary"
                onClick={() => setDetailStudent(null)}
              >
                Close
              </button>

              <button
                className="primary"
                onClick={() => {
                  setStudentModal(detailStudent);
                  setDetailStudent(null);
                }}
              >
                <Edit size={16} /> Edit
              </button>
            </div>
          </div>
        </div>
      )}

      {detailStaff && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header">
              <h2>Staff Details</h2>

              <button
                className="icon-button"
                onClick={() => setDetailStaff(null)}
              >
                <X />
              </button>
            </div>

            {[
              ["Name", detailStaff.name],
              ["Staff ID", detailStaff.staffId],
              ["Email", detailStaff.email],
              ["Phone", detailStaff.phone],
              ["Department", detailStaff.department]
            ].map(([label, value]) => (
              <p key={label}>
                <strong>{label}:</strong> {value || "—"}
              </p>
            ))}

            <div className="modal-actions">
              <button
                className="secondary"
                onClick={() => setDetailStaff(null)}
              >
                Close
              </button>

              <button
                className="primary"
                onClick={() => {
                  setStaffModal(detailStaff);
                  setDetailStaff(null);
                }}
              >
                <Edit size={16} /> Edit
              </button>
            </div>
          </div>
        </div>
      )}

      {temporaryPassword && (
        <TemporaryPasswordModal
          data={temporaryPassword}
          onClose={() => setTemporaryPassword(null)}
        />
      )}

      {deleteTarget && (
        <AdminPasswordConfirm
          count={deleteTarget.ids.length}
          onCancel={() => {
            setDeleteTarget(null);
            setDeleteAction(null);
          }}
          onConfirm={confirmBulkDelete}
        />
      )}
    </div>
  );
}

/* Temporary password display and expiry countdown */

function TemporaryPasswordModal({ data, onClose }) {
  const [remaining, setRemaining] = useState(
    Math.max(0, Math.ceil((data.expiresAt - Date.now()) / 1000))
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setRemaining(
        Math.max(0, Math.ceil((data.expiresAt - Date.now()) / 1000))
      );
    }, 1000);

    return () => clearInterval(timer);
  }, [data.expiresAt]);

  const expired = remaining <= 0;

  const formattedTime =
    `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`;

  return (
    <div className="modal-backdrop">
      <div className="modal-card">
        <div className="modal-header">
          <h2>Temporary Password</h2>

          <button
            className="icon-button"
            onClick={onClose}
          >
            <X />
          </button>
        </div>

        <p><strong>Name:</strong> {data.name}</p>
        <p><strong>Account type:</strong> {data.type}</p>
        <p><strong>Login ID:</strong> {data.loginId}</p>

        <div className="password-field">
          <input
            readOnly
            value={expired ? "EXPIRED" : data.password}
          />

          <button
            type="button"
            className="secondary"
            disabled={expired}
            onClick={() => {
              navigator.clipboard?.writeText(data.password);
              alert("Temporary password copied.");
            }}
          >
            Copy
          </button>
        </div>

        <p
          style={{
            color: expired ? "#b91c1c" : "#15803d",
            fontWeight: 600
          }}
        >
          {expired
            ? "This temporary password has expired."
            : `Expires in ${formattedTime}`}
        </p>

        <p className="muted small-text">
          Frontend preview only. The countdown is displayed in this browser, but it does not enforce login expiry. The backend must generate, store, validate and expire temporary passwords securely.
        </p>

        <div className="modal-actions">
          <button
            className="primary"
            onClick={onClose}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
