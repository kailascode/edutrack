import { execute, changeEduTrackPassword, preparePrivateAttachments, attachPrivateFiles, downloadPrivateAttachment } from "./appwriteClient";
import ComplaintBox from "./ComplaintBox.jsx";
import { deleteAcademicAccounts } from "./accountDeletion";
import { saveStudentProfile, studentIdentityChanged, identityCredentialNotice } from "./studentIdentity";
import { saveStaffProfile, staffIdentityChanged } from "./staffIdentity";
import { batchLabel, batchSavePayload, importRowsForClass, batchSelectionKey, resolveSelectedBatch, saveClassInBatch } from "./adminBatchHierarchy";

import { useEffect, useRef, useState } from "react";
import { readStudentWorkbook, resolveExcelImportScope } from "./studentExcelImport";
import {
  GraduationCap, Users, UserRound, Building2, Megaphone,
  Bell, LogOut, Plus, Search, Edit, Trash2, X, Save,
  Lock, Eye, EyeOff, Paperclip, ArrowLeft, School,
  KeyRound, Check, ChevronRight, FileSpreadsheet,
  Upload, AlertCircle, Settings, EllipsisVertical, MessageSquare
} from "lucide-react";
import "./App.css";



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
  onSave,
  busy = false
}) {
  const [values, setValues] = useState(initial);

  function update(key, value) {
    setValues(old => ({ ...old, [key]: value }));
  }

  function submit(e) {
    e.preventDefault();
    if (!busy) onSave(values);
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
                  autoComplete={field.autoComplete}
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

          <button className="primary" type="submit" disabled={busy}>
            <Save size={17} /> Save
          </button>
        </div>
      </form>
    </div>
  );
}

function AdminPasswordConfirm({ count, onCancel, onConfirm, serverVerified = false, busy = false, cascadeStudent = false, staffRemoval = false, activityDismiss = false }) {
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [cascadeConfirmed, setCascadeConfirmed] = useState(false);

  return (
    <div className="modal-backdrop">
      <form
        className="modal-card"
        onSubmit={e => {
          e.preventDefault();
          if (!busy && password.trim() && (!(cascadeStudent || staffRemoval) || cascadeConfirmed)) onConfirm(password, cascadeConfirmed);
        }}
      >
        <div className="modal-header">
          <h2>{activityDismiss ? "Confirm Notification Removal" : "Confirm Deletion"}</h2>

          <button
            type="button"
            className="icon-button"
            onClick={onCancel}
          >
            <X />
          </button>
        </div>

        <p className="muted">
          {activityDismiss ? `Enter your current Admin password to remove ${count} notification(s) from your view.` : `Enter your current Admin password to confirm deletion of ${count} item(s).`}
        </p>

        {cascadeStudent && (
          <div role="alert" style={{ padding: 12, marginBottom: 14, borderRadius: 8, background: "#fff1f0", color: "#9b1c1c" }}>
            <strong>This action is permanent and cannot be undone.</strong>
            <p>Deleting the selected student account(s) also permanently deletes their attendance, assignment submissions and associated academic files. The student will no longer be able to sign in. Audit records are retained.</p>
            <label style={{ display: "flex", flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
              <input type="checkbox" checked={cascadeConfirmed} onChange={e => setCascadeConfirmed(e.target.checked)} disabled={busy} style={{ width: "auto", flexShrink: 0 }} />
              <span>I understand and authorize permanent deletion of the selected student records and linked data.</span>
            </label>
          </div>
        )}

        {staffRemoval && (
          <div role="alert" style={{ padding: 12, marginBottom: 14, borderRadius: 8, background: "#fff1f0", color: "#9b1c1c" }}>
            <strong>This action is permanent and cannot be undone.</strong>
            <p>The selected staff member(s) will permanently lose account access and their personal profile will be removed. Student attendance, assignments, submissions and other academic records are retained, with any required historical staff reference anonymized.</p>
            <label style={{ display: "flex", flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
              <input type="checkbox" checked={cascadeConfirmed} onChange={e => setCascadeConfirmed(e.target.checked)} disabled={busy} style={{ width: "auto", flexShrink: 0 }} />
              <span>I understand and authorize permanent removal of these staff accounts and personal profiles.</span>
            </label>
          </div>
        )}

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
          {activityDismiss ? "Your current password is verified by the server. This hides notifications from your view only; security audit records are retained." : serverVerified ? "Your current password is verified by the server before deleting registered accounts." : "Frontend preview only. Real password verification must be handled by your authentication backend."}
        </p>

        <div className="modal-actions">
          <button
            type="button"
            className="secondary"
            onClick={onCancel}
          >
            Cancel
          </button>

          <button type="submit" className="danger-button" disabled={busy || ((cascadeStudent || staffRemoval) && !cascadeConfirmed)}>
            <Trash2 size={16} /> {busy ? "Deleting..." : "Confirm Delete"}
          </button>
        </div>
      </form>
    </div>
  );
}

function AcademicIdentityConfirm({ role = "student", values, onCancel, onConfirm, busy }) {
  const staff = role === "staff";
  const label = staff ? "Staff" : "Student";
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);

  return (
    <div className="modal-backdrop">
      <form className="modal-card" onSubmit={event => {
        event.preventDefault();
        if (!busy && password.trim()) onConfirm(password);
      }}>
        <div className="modal-header">
          <h2>Confirm {label} Account Update</h2>
          <button type="button" className="icon-button" disabled={busy} onClick={onCancel}><X /></button>
        </div>
        <p>Changing the {role} login ID or email also updates their sign-in account. If the initial password is still untouched, it will be updated to match the new Login ID. An existing personal password remains unchanged. If recovery is required, you will be notified. They must sign in again.</p>
        <div style={{ padding: 12, background: "#f2f4fc", borderRadius: 8, marginBottom: 12 }}>
          <p><strong>New {label} ID:</strong> {staff ? values.staffId : values.roll}</p>
          <p style={{ marginBottom: 0 }}><strong>New Email:</strong> {values.email}</p>
        </div>
        <label htmlFor={role + "-identity-admin-password"}>Current Admin Password</label>
        <div className="password-field">
          <input
            id={role + "-identity-admin-password"}
            type={show ? "text" : "password"}
            autoComplete="current-password"
            value={password}
            onChange={event => setPassword(event.target.value)}
            autoFocus
            required
            disabled={busy}
            placeholder="Enter current Admin password"
          />
          <button type="button" className="icon-button" onClick={() => setShow(value => !value)}>{show ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
        </div>
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onCancel} disabled={busy}>Cancel</button>
          <button className="primary" type="submit" disabled={busy || !password.trim()}><Save size={16}/>{busy ? "Saving..." : "Confirm Account Update"}</button>
        </div>
      </form>
    </div>
  );
}

/* Excel student import */

export function AdminHomeImportTile({ onOpen }) {
  return <button className="student-tile" onClick={onOpen}>
    <div className="module-icon"><FileSpreadsheet size={27}/></div>
    <strong>Import Students from Excel</strong>
    <span>Choose a department, batch and class to import students</span>
  </button>;
}

export function ExcelImportScopePicker({
  departments, departmentStatus, departmentError, batchCatalog, classCatalog,
  departmentId, batchId, classId, onDepartment, onBatch, onClass,
  onRetryDepartments, onRetryBatches, onRetryClasses, onClose, onContinue
}) {
  const activeDepartments = departments.filter(row => row.is_active === true);
  const batches = batchCatalog.departmentId === departmentId ? batchCatalog.batches.filter(row =>
    row.id && row.departmentId === departmentId && row.isActive === true && !row.legacy
  ) : [];
  const classes = classCatalog.batchId === batchId ? classCatalog.classes.filter(row =>
    row.id && row.batchId === batchId && row.departmentId === departmentId && row.isActive === true && !row.legacy
  ) : [];
  const scope = resolveExcelImportScope(activeDepartments, batches, classes, departmentId, batchId, classId);

  return <div className="modal-backdrop"><div className="modal-card">
    <div className="modal-header"><div><h2>Import Students from Excel</h2><p className="muted">Choose the exact class that should receive these student accounts.</p></div>
      <button className="icon-button" onClick={onClose}><X/></button>
    </div>
    <div className="form-grid">
      <label>Department<select value={departmentId} onChange={event=>onDepartment(event.target.value)} disabled={departmentStatus !== "ready"}>
        <option value="">Select Department</option>
        {activeDepartments.map(row=><option key={row.id} value={row.id}>{row.name} ({row.code})</option>)}
      </select></label>
      {departmentStatus === "loading" && <p role="status">Loading departments...</p>}
      {departmentStatus === "error" && <p role="alert">{departmentError} <button className="secondary" onClick={onRetryDepartments}>Retry</button></p>}
      {departmentStatus === "ready" && !activeDepartments.length && <p className="muted">No active departments. Cancel and add a department in Department Management, then return here.</p>}
      <label>Batch<select value={batchId} onChange={event=>onBatch(event.target.value)} disabled={!departmentId || batchCatalog.departmentId !== departmentId || batchCatalog.status !== "ready"}>
        <option value="">Select Batch</option>
        {batches.map(row=><option key={row.id} value={row.id}>{batchLabel(row)}</option>)}
      </select></label>
      {departmentId && (batchCatalog.departmentId !== departmentId || batchCatalog.status === "loading") && <p role="status">Loading batches...</p>}
      {departmentId && batchCatalog.departmentId === departmentId && batchCatalog.status === "error" && <p role="alert">{batchCatalog.error} <button className="secondary" onClick={onRetryBatches}>Retry</button></p>}
      {departmentId && batchCatalog.departmentId === departmentId && batchCatalog.status === "ready" && !batches.length && <p className="muted">No active saved batches in this department. Cancel and add a batch and class first.</p>}
      <label>Class<select value={classId} onChange={event=>onClass(event.target.value)} disabled={!batchId || classCatalog.batchId !== batchId || classCatalog.status !== "ready"}>
        <option value="">Select Class</option>
        {classes.map(row=><option key={row.id} value={row.id}>{row.className}</option>)}
      </select></label>
      {batchId && (classCatalog.batchId !== batchId || classCatalog.status === "loading") && <p role="status">Loading classes...</p>}
      {batchId && classCatalog.batchId === batchId && classCatalog.status === "error" && <p role="alert">{classCatalog.error} <button className="secondary" onClick={onRetryClasses}>Retry</button></p>}
      {batchId && classCatalog.batchId === batchId && classCatalog.status === "ready" && !classes.length && <p className="muted">No active admin-created classes in this batch. Cancel and add a class before importing.</p>}
    </div>
    <div className="modal-actions">
      <button className="secondary" onClick={onClose}>Cancel</button>
      <button className="primary" disabled={!scope} onClick={()=>{if(scope) onContinue(scope);}}>Continue <ChevronRight size={16}/></button>
    </div>
  </div></div>;
}

export function ExcelImportFlow({ departments, departmentStatus, departmentError, students, preselectedScope, busy, onClose, onImport, onRetryDepartments }) {
  const [departmentId, setDepartmentId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [classId, setClassId] = useState("");
  const [scope, setScope] = useState(preselectedScope || null);
  const [batchCatalog, setBatchCatalog] = useState({ departmentId: "", status: "loading", batches: [] });
  const [classCatalog, setClassCatalog] = useState({ batchId: "", status: "loading", classes: [] });
  const [batchRefresh, setBatchRefresh] = useState(0);
  const [classRefresh, setClassRefresh] = useState(0);

  useEffect(()=>{
    if (!departmentId || scope) return;
    let cancelled = false;
    execute("admin.batches.list", { departmentId }, true)
      .then(result=>{ if (!Array.isArray(result.batches)) throw new Error("Could not load batches."); if(!cancelled) setBatchCatalog({departmentId,status:"ready",batches:result.batches}); })
      .catch(error=>{if(!cancelled) setBatchCatalog({departmentId,status:"error",batches:[],error:error.message});});
    return ()=>{cancelled=true;};
  }, [departmentId, batchRefresh, scope]);
  useEffect(()=>{
    if (!batchId || scope) return;
    let cancelled = false;
    execute("admin.batchClasses.list", { batchId }, true)
      .then(result=>{if (!Array.isArray(result.classes)) throw new Error("Could not load classes."); if(!cancelled) setClassCatalog({batchId,status:"ready",classes:result.classes});})
      .catch(error=>{if(!cancelled) setClassCatalog({batchId,status:"error",classes:[],error:error.message});});
    return ()=>{cancelled=true;};
  }, [batchId, classRefresh, scope]);

  if (scope) return <ExcelStudentImport departments={departments} students={students} classScope={scope}
    busy={busy} onImport={onImport} onClose={onClose} onChangeScope={preselectedScope ? undefined : ()=>setScope(null)}/>;

  return <ExcelImportScopePicker departments={departments} departmentStatus={departmentStatus} departmentError={departmentError}
    batchCatalog={batchCatalog} classCatalog={classCatalog} departmentId={departmentId} batchId={batchId} classId={classId}
    onDepartment={id=>{setDepartmentId(id);setBatchId("");setClassId("");setBatchCatalog({departmentId:id,status:"loading",batches:[]});}}
    onBatch={id=>{setBatchId(id);setClassId("");setClassCatalog({batchId:id,status:"loading",classes:[]});}}
    onClass={setClassId} onContinue={setScope} onClose={onClose}
    onRetryDepartments={onRetryDepartments}
    onRetryBatches={()=>{setBatchCatalog({departmentId,status:"loading",batches:[]});setBatchRefresh(value=>value+1);}}
    onRetryClasses={()=>{setClassCatalog({batchId,status:"loading",classes:[]});setClassRefresh(value=>value+1);}}/>;
}

export function ExcelStudentImport({
  departments,
  students,
  classScope,
  onClose,
  onImport,
  onChangeScope,
  busy = false
}) {
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [sheetName, setSheetName] = useState("");

  async function readFile(file) {
    if (!file || busy) return;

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
      const parsed = readStudentWorkbook(buffer, classScope, departments, students);
      setSheetName(parsed.sheetName);
      setRows(parsed.rows);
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
    if (!validRows.length || busy) return;

    onImport(validRows, classScope);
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
              Import students into the selected class only: {classScope.className} · {classScope.batchLabel}.
            </p>
            {onChangeScope && <button className="secondary" disabled={busy || loading} onClick={onChangeScope}>Change class</button>}
          </div>

          <button
            className="icon-button"
            disabled={busy}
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
            Supported formats: .xlsx and .xls. Format IDs and phone numbers as Text to preserve leading zeros.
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
              disabled={busy || loading}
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
            Department, admission year and class columns are optional; if present they must match the selected class. All imported records are assigned to this class.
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
            disabled={!validRows.length || loading || busy}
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

// Legacy admission groups open their Classes page without mutating the batch.
export function DepartmentCard({ department, onOpen, onEdit, onDelete }) {
  return (
    <div className="module-card">
      <div className="module-icon"><Building2 size={26} /></div>
      <button type="button" style={{textAlign:"left", background:"none", border:0, color:"inherit", padding:0, cursor:"pointer", width:"100%"}} onClick={() => onOpen(department)}>
        <h3>{department.name}</h3>
        <p>Department Code: {department.code}</p>
        <p><strong>HOD:</strong> {department.hod || "Not assigned"}</p>
        <span className="muted small-text">Open department <ChevronRight size={14}/></span>
      </button>
      <div role="group" aria-label={`Actions for ${department.name}`} style={{display:"flex",flexWrap:"wrap",gap:8,marginTop:12}}>
        <button type="button" className="secondary" aria-label={`Edit department ${department.name}`} onClick={()=>onEdit(department)} style={{flex:"1 1 72px",padding:"8px",minHeight:44}}><Edit size={16}/> Edit</button>
        <button type="button" className="danger-button" aria-label={`Delete department ${department.name}`} onClick={()=>onDelete(department)} style={{flex:"1 1 72px",padding:"8px",minHeight:44}}><Trash2 size={16}/> Delete</button>
      </div>
    </div>
  );
}

export function AdminBatchCard({ batch, busy, onSetup, onOpen, onRemove }) {
  return <div className="module-card">
    <div style={{display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:8}}>
      <div className="module-icon"><School size={26}/></div>
      <details><summary className="icon-button" aria-label="Batch options" title="Batch options"><EllipsisVertical size={19}/></summary>
        <div style={{display:"grid", gap:6}}>
          <button className="secondary" disabled={busy} onClick={()=>onSetup({...batch, editing:true})}><Edit size={16}/> Edit Batch</button>
          <button className="danger-button" disabled={busy} onClick={()=>onRemove(batch)}><Trash2 size={16}/> Delete Batch</button>
        </div>
      </details>
    </div>
    <h3>{batchLabel(batch)}</h3><p>{batch.studentCount} students</p>
    {batch.legacy && <p className="muted small-text">No saved batch yet. Open Classes to manage its class sections.</p>}
    {!batch.legacy && !batch.isActive && <p className="muted small-text">Inactive batch</p>}
    <div className="modal-actions"><button className="secondary" disabled={busy || (!batch.legacy && (!batch.id || !batch.isActive))}
      onClick={()=>onOpen(batchSelectionKey(batch))}>Classes <ChevronRight size={14}/></button></div>
  </div>;
}

export function AdminBatchClassesPanel({ department, batch, catalogue, busy, onAdd, onRetry, onOpenClass, onEditClass, onRemoveClass, onLink, onBlocked = message => window.alert(message) }) {
  const label = batchLabel(batch);
  return <section className="panel">
    <div className="panel-header"><div><h2>{department.code} · {label} Classes</h2><p className="muted">Add or edit class sections, then open a class to manage students.</p></div><button className="primary" disabled={busy} onClick={onAdd}><Plus size={17}/> Add Class</button></div>
    {batch.legacy && <p className="muted">This admission cohort does not have a saved batch yet. Adding its first class will save the academic years and create the class. Existing student records will not be reassigned.</p>}
    {batch.unassignedCount > 0 && <p className="muted">{batch.unassignedCount} students are not assigned to a class yet. Select a class to link them explicitly.</p>}
    {catalogue.status === "loading" && <p role="status">Loading classes...</p>}
    {catalogue.status === "error" && <p role="alert">{catalogue.error} <button className="secondary" onClick={onRetry}>Retry</button></p>}
    {catalogue.status === "ready" && !catalogue.classes.length && <p className="muted">No classes yet. Add a class to get started.</p>}
    <div className="module-grid">{catalogue.classes.map(row => <div className="module-card" key={row.id}>
      <div style={{display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:8}}>
        <div className="module-icon"><Users size={26}/></div>
        <details>
          <summary className="icon-button" aria-label="Class options" title="Class options"><EllipsisVertical size={19}/></summary>
          <div style={{display:"grid", gap:6}}>
            <button className="secondary" disabled={busy} onClick={()=>{
              if (row.legacy) return onBlocked("This existing class is protected to preserve its academic records. It cannot be edited here.");
              if (!row.isActive) return onBlocked("This class is inactive and cannot be edited.");
              onEditClass(row);
            }}><Edit size={16}/> Edit Class</button>
            <button className="danger-button" disabled={busy} onClick={()=>{
              if (row.legacy) return onBlocked("This existing class is protected to preserve its academic records. It cannot be removed here.");
              if (!row.isActive) return onBlocked("This class is already inactive.");
              if (row.studentCount > 0) return onBlocked("This class has linked students and cannot be removed. No records were changed.");
              onRemoveClass(row);
            }}><Trash2 size={16}/> Remove Class</button>
          </div>
        </details>
      </div>
      <h3>{row.className}</h3><p>{row.studentCount} students</p>
      {row.legacy && <p className="muted small-text">Existing class preserved. Editing and removal are protected.</p>}
      {!row.isActive && <p className="muted small-text">Inactive class</p>}
      <div className="modal-actions"><button className="secondary" disabled={!row.isActive} onClick={()=>onOpenClass(row.id)}>Students <ChevronRight size={14}/></button></div>
      {row.isActive && batch.unassignedCount > 0 && <button className="primary" disabled={busy} onClick={()=>onLink(row)}>Link {batch.unassignedCount} unassigned students</button>}
    </div>)}</div>
  </section>;
}

export function LegacyClassCreateModal({ batch, onClose, onCreate, busy }) {
  const startYear = Number(batch.startYear || batch.admissionBatch);
  const [values, setValues] = useState({ className: "", endYear: batch.endYear || startYear + 4 });
  return <div className="modal-backdrop"><form className="modal-card" onSubmit={event=>{event.preventDefault(); if(!busy) onCreate(values);}}>
    <div className="modal-header"><h2>Add Class</h2><button type="button" className="icon-button" disabled={busy} onClick={onClose}><X/></button></div>
    <p className="muted">Saving this first class also registers the batch's academic years. It does not move existing students into this class.</p>
    <div className="form-grid">
      <label>Class Name<input required placeholder="CSE A" value={values.className} onChange={event=>setValues(old=>({...old,className:event.target.value}))}/></label>
      <label>Academic Start Year<input type="number" readOnly value={startYear}/></label>
      <label>Academic End Year<input type="number" required min={startYear+1} max="2199" value={values.endYear} onChange={event=>setValues(old=>({...old,endYear:event.target.value}))}/></label>
    </div>
    <div className="modal-actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>Cancel</button><button className="primary" disabled={busy}><Save size={17}/>{busy ? "Saving..." : "Save"}</button></div>
  </form></div>;
}

export function CreateBatchModal({ initial, onClose, onCreate, busy }) {
  const [values, setValues] = useState({
    id: initial?.legacy ? undefined : initial?.id,
    startYear: initial?.startYear || initial?.admissionBatch || "",
    endYear: initial?.endYear || String(initial?.label || "").match(/-(\d{4})$/)?.[1] || (initial?.legacy && initial.admissionBatch ? Number(initial.admissionBatch) + 4 : "")
  });
  const update = (key, value) => setValues(old => ({ ...old, [key]: value }));
  return <div className="modal-backdrop"><form className="modal-card" onSubmit={e => { e.preventDefault(); if (!busy) onCreate(values); }}>
    <div className="modal-header"><h2>{values.id || initial?.editing || initial?.legacy ? "Edit Batch" : "Create New Batch"}</h2><button type="button" className="icon-button" disabled={busy} onClick={onClose}><X /></button></div>
    <div className="form-grid">
      <label>Academic Start Year<input required type="number" min="1900" max="2199" readOnly={Boolean(values.id || initial?.legacy)} value={values.startYear} onChange={e=>update("startYear",e.target.value)} /></label>
      <label>Academic End Year<input required type="number" min="1901" max="2200" value={values.endYear} onChange={e=>update("endYear",e.target.value)} /></label>
    </div>
    <div className="modal-actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>Cancel</button><button className="primary" disabled={busy}><Save size={17}/>{busy ? "Saving..." : "Save"}</button></div>
  </form></div>;
}

/* Notices */

function AdminNotices({ notices, setNotices, addEvent }) {
  const noticeSaving = useRef(false);
  const [publishing, setPublishing] = useState(false);
  const [noticeProgress,setNoticeProgress]=useState(null);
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

  async function publish(e) {
    e.preventDefault();
    if (noticeSaving.current) return;
    if (!title.trim() || !description.trim()) {
      alert("Enter both the notice title and details.");
      return;
    }

    noticeSaving.current = true;
    setPublishing(true);setNoticeProgress({phase:"Preparing files",percent:null});
    try {
      const prepared = await preparePrivateAttachments(files,"notice");
      setNoticeProgress({phase:"Publishing",percent:null});
      const { notice: row } = await execute("admin.notices.save", {
        title: title.trim(), content: description.trim(), audience: "all", isPublished: true
      }, true);
      const attachments = await attachPrivateFiles("notice", row.$id, prepared,setNoticeProgress);
      if(attachments.length<prepared.length)alert("Notice saved with "+attachments.length+" of "+prepared.length+" attachments. Review it before retrying.");
      const notice = { id: row.$id, title: row.title, description: row.content,
        date: new Date(row.$createdAt).toLocaleDateString(), files: attachments.map(a=>({name:a.file_name,attachmentId:a.$id})) };
      setNotices(old => [notice, ...old.filter(item => item.id !== notice.id)]);
      addEvent("Published notice: " + notice.title);
      setTitle(""); setDescription(""); setFiles([]); setShowForm(false);
    } catch (error) {
      alert("Could not publish notice: " + error.message);
    } finally {
      noticeSaving.current = false;
      setPublishing(false);setNoticeProgress(null);
    }
  }
  function deleteSelected() {
    if (!deleteTarget) return;
    setDeleteTarget(null);
    setSelected([]);
    alert("Secure server-side deletion is not verified. No notices were deleted.");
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
          className="primary" disabled={publishing}
          onClick={() => setShowForm(value => !value)}
        >
          <Plus size={17} /> Publish Notice
        </button>
      </div>

      {showForm && (
        <form className="inline-add-form" onSubmit={publish}>
          <fieldset disabled={publishing} style={{display:"contents"}}>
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
              accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.zip,.jpg,.jpeg,.png,.webp,.mp4,.mp3,.m4a"
              onChange={e => setFiles(Array.from(e.target.files || []))}
            />
          </label>

          <p className="muted small-text">Up to 50 MB per attachment when enabled by the server.</p>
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

            <button className="primary" type="submit" disabled={publishing}>
              <Megaphone size={17} /> Publish
            </button>
          </div>
          </fieldset>
          {noticeProgress&&<div className="upload-progress" role="status"><strong>{noticeProgress.phase}{noticeProgress.fileName?" "+noticeProgress.index+"/"+noticeProgress.total+": "+noticeProgress.fileName:"…"}</strong><progress aria-label="File upload progress" max={100} {...(noticeProgress.percent==null?{}:{value:noticeProgress.percent})}/><span>{noticeProgress.percent==null?"Please wait…":noticeProgress.percent+"%"}</span></div>}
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
                  <Paperclip size={14} /> {file.name}{file.attachmentId && <button className="secondary" onClick={() => downloadPrivateAttachment(file.attachmentId).catch(e=>alert(e.message))}>Download</button>}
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

function AdminNotifications({ revision }) {
  const [selected, setSelected] = useState([]);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [search, setSearch] = useState("");
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const dismissInFlight = useRef(false);

  useEffect(() => {
    let cancelled = false;
    execute("admin.activity.list", { limit: 100 }, true)
      .then(result => {
        if (cancelled) return;
        if (!Array.isArray(result.logs)) throw new Error("Activity records were not returned.");
        setLogs(result.logs.filter(log => typeof log.$id === "string"));
        setError("");
        setLoading(false);
      })
      .catch(err => {
        if (cancelled) return;
        setLogs([]);
        setError(err.message);
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [reload, revision]);

  function titleFor(log) {
    const labels = {
      student_account_deleted: "Student account and linked records deleted",
      unused_account_deleted: "Unused account deleted",
      account_cleanup_incomplete: "Account cleanup incomplete"
    };
    const action = String(log.action || "Workspace activity");
    return Object.hasOwn(labels, action) ? labels[action] : action
      .replace(/[._-]+/g, " ")
      .replace(/^./, letter => letter.toUpperCase());
  }
  function dateFor(log) {
    const date = new Date(log.$createdAt);
    return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString();
  }
  const events = logs.map(log => ({
    id: log.$id,
    title: titleFor(log),
    date: dateFor(log),
    role: String(log.actor_role || ""),
  }));
  const validIds = new Set(events.map(item => item.id));
  const selectedIds = selected.filter(id => validIds.has(id));
  const filtered = events.filter(item =>
    `${item.title} ${item.date} ${item.role}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  function refresh() {
    setLoading(true);
    setError("");
    setReload(value => value + 1);
  }

  async function remove(password) {
    if (!deleteTarget || dismissInFlight.current) return;
    const ids = deleteTarget.ids;
    dismissInFlight.current = true;
    setBusy(true);
    try {
      const result = await execute("admin.activity.dismiss", { ids, confirmPassword: password }, true);
      if (!Number.isInteger(result?.dismissedCount) || result.dismissedCount !== ids.length) {
        throw new Error("Notification removal could not be fully confirmed. The list has been refreshed.");
      }
      setSelected([]);
      setDeleteTarget(null);
      setLogs(old => old.filter(log => !ids.includes(log.$id)));
    } catch (err) {
      alert("Notification removal not completed: " + err.message);
    } finally {
      refresh();
      dismissInFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Notifications</h2>
          <p className="muted">
            Recent account and workspace activity. Removing a notification hides it from your view without deleting the audit record.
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
            aria-label="Search notifications"
          />
        </div>

        <div className="selection-actions">
          <button
            className="secondary"
            disabled={loading || busy || !filtered.length}
            onClick={() => setSelected(filtered.map(item => item.id))}
          >
            Select All
          </button>

          <button
            className="secondary"
            disabled={busy}
            onClick={() => setSelected([])}
          >
            Cancel
          </button>

          <button
            className="danger-button"
            disabled={loading || busy || !selectedIds.length}
            onClick={() => setDeleteTarget({ ids: selectedIds })}
          >
            <Trash2 size={16} /> Delete Selected{selectedIds.length ? ` (${selectedIds.length})` : ""}
          </button>
        </div>
      </div>

      {loading && <p className="muted" role="status">Loading recent activity...</p>}
      {error && <div role="alert"><p className="muted">{error}</p><button className="secondary" onClick={refresh}>Retry</button></div>}
      {!loading && !error && (
        <div className="managed-list">
          {filtered.map(item => (
            <div className="managed-item" key={item.id}>
              <input
                type="checkbox"
                aria-label={`Select ${item.title}`}
                disabled={busy}
                checked={selectedIds.includes(item.id)}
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
                <span className="muted small-text">{[item.role, item.date].filter(Boolean).join(" · ")}</span>
              </div>
            </div>
          ))}

          {!filtered.length && (
            <p className="empty-cell">No notifications available.</p>
          )}
        </div>
      )}

      {deleteTarget && (
        <AdminPasswordConfirm
          count={deleteTarget.ids.length}
          serverVerified
          activityDismiss
          busy={busy}
          onCancel={() => { if (!dismissInFlight.current) setDeleteTarget(null); }}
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

  async function updatePassword(e) {
    e.preventDefault();

    if (!currentPassword.trim()) {
      alert("Enter your current password.");
      return;
    }

    if (newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) ||
        !/\d/.test(newPassword) || !/[^A-Za-z0-9]/.test(newPassword)) {
      alert("Admin password must contain at least 8 characters, uppercase, lowercase, a number and a symbol.");
      return;
    }

    if (newPassword !== confirmPassword) {
      alert("New passwords do not match.");
      return;
    }

    try {
      await changeEduTrackPassword(newPassword, currentPassword);
      addEvent("Admin password changed");
      alert("Password changed successfully.");
    } catch (error) {
      alert("Password was not changed: " + error.message);
      return;
    }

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
              minLength={8}
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              placeholder="At least 8 characters"
            />
          </label>

          <label>
            Confirm New Password
            <input
              required
              type={show ? "text" : "password"}
              minLength={8}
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

/* Academic setup uses stable backend IDs; it never creates placeholder records. */
function AcademicSetup({ department, staff, students, onRefreshDirectory }) {
  const [data, setData] = useState({ classes: [], subjects: [], assignments: [] });
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const saving = useRef(false);
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      execute("admin.classes.list", { departmentId: department.id }, true),
      execute("admin.subjects.list", { departmentId: department.id }, true),
      execute("admin.classAssignments.list", {}, true)
    ]).then(([classes, subjects, assignments]) => {
      if (cancelled) return;
      const classIds = new Set(classes.classes.map(row => row.$id));
      setData({ classes: classes.classes, subjects: subjects.subjects,
        assignments: assignments.assignments.filter(row => classIds.has(row.class_id)) });
      setError(""); setLoading(false);
    }).catch(err => { if (!cancelled) { setError(err.message); setLoading(false); } });
    return () => { cancelled = true; };
  }, [department.id, reload]);
  const eligibleStaff = staff.filter(row => row.accountStatus === "active");
  const eligibleStudents = students.filter(row => row.departmentId === department.id && row.accountStatus === "active");

  function refresh() { setLoading(true); setReload(value => value + 1); }
  async function save(values) {
    if (saving.current) return;
    saving.current = true;
    try {
      const capability = await execute("admin.academic.capabilities", {}, true);
      if (capability.version !== "academic-relationships-v1") throw new Error("Academic validation API is not active yet.");
      if (form.type === "class") {
        await execute("admin.classes.save", { ...values, id: form.row?.$id, departmentId: department.id, semester: Number(values.semester), isActive: true }, true);
      } else if (form.type === "subject") {
        const cls = data.classes.find(row => row.$id === values.classId);
        if (!cls) throw new Error("Select a class in this department.");
        await execute("admin.subjects.save", { ...values, id: form.row?.$id, departmentId: department.id, semester: cls.semester, isActive: true }, true);
      } else if (form.type === "assignment") {
        const subject = data.subjects.find(row => row.$id === values.subjectId);
        const cls = data.classes.find(row => row.$id === subject?.class_id);
        if (!cls || !values.staffId) throw new Error("Select a class subject and an active staff member.");
        await execute("admin.classAssignments.save", { staffId: values.staffId, subjectId: subject.$id, classId: cls.$id, academicYear: cls.academic_year, isActive: true }, true);
      } else if (form.type === "studentClass") {
        const student = eligibleStudents.find(row => row.id === values.studentId);
        const cls = data.classes.find(row => row.$id === values.classId);
        if (!student || !cls) throw new Error("Select a student and class from this department.");
        await execute("admin.students.save", { id: student.id, classId: cls.$id, departmentId: department.id }, true);
        onRefreshDirectory();
      }
      setForm(null); refresh();
    } catch (err) { alert("Could not save: " + err.message); }
    finally { saving.current = false; }
  }
  const classOptions = data.classes.filter(row => row.is_active).map(row => ({ value: row.$id, label: row.class_name + " (" + row.class_code + ")" }));
  const subjectOptions = data.subjects.filter(row => row.is_active).map(row => ({ value: row.$id, label: row.subject_name + " - " + (data.classes.find(c => c.$id === row.class_id)?.class_code || "") }));
  const formFields = form?.type === "class" ? [
    {key:"className",label:"Class name"}, {key:"classCode",label:"Class code"},
    {key:"semester",label:"Semester",type:"number"}, {key:"academicYear",label:"Academic year"}
  ] : form?.type === "subject" ? [
    {key:"subjectName",label:"Subject name"}, {key:"subjectCode",label:"Subject code"},
    {key:"classId",label:"Class",options:classOptions}
  ] : form?.type === "assignment" ? [
    {key:"staffId",label:"Staff",options:eligibleStaff.map(row=>({value:row.id,label:row.name + " (" + row.staffId + ")"}))},
    {key:"subjectId",label:"Class subject",options:subjectOptions}
  ] : [
    {key:"studentId",label:"Student",options:eligibleStudents.map(row=>({value:row.id,label:row.name + " (" + row.roll + ")"}))},
    {key:"classId",label:"Class",options:classOptions}
  ];
  return <section className="panel">
    <h2>{department.name}: Academic setup</h2>
    <p className="muted">Create actual classes and subjects, assign teaching staff, and enroll students into classes.</p>
    {loading && <p role="status">Loading academic records...</p>}
    {error && <p role="alert">{error} <button className="secondary" onClick={refresh}>Retry</button></p>}
    <div className="modal-actions">
      <button className="primary" disabled={loading} onClick={()=>setForm({type:"class"})}>Add Class</button>
      <button className="secondary" disabled={!classOptions.length || loading} onClick={()=>setForm({type:"subject"})}>Add Subject</button>
      <button className="secondary" disabled={!subjectOptions.length || !eligibleStaff.length || loading} onClick={()=>setForm({type:"assignment"})}>Assign Staff</button>
      <button className="secondary" disabled={!classOptions.length || !eligibleStudents.length || loading} onClick={()=>setForm({type:"studentClass"})}>Assign Student</button>
    </div>
    <h3>Classes</h3>
    {data.classes.map(row=><div className="managed-item" key={row.$id}><div className="managed-item-body"><strong>{row.class_name} ({row.class_code})</strong><p>Semester {row.semester} · {row.academic_year}</p></div><button className="secondary" onClick={()=>setForm({type:"class",row,initial:{className:row.class_name,classCode:row.class_code,semester:row.semester,academicYear:row.academic_year}})}>Edit</button></div>)}
    {!loading && !data.classes.length && <p className="muted">No classes yet.</p>}
    <h3>Subjects</h3>
    {data.subjects.map(row=><div className="managed-item" key={row.$id}><div className="managed-item-body"><strong>{row.subject_name} ({row.subject_code})</strong><p>{data.classes.find(c=>c.$id===row.class_id)?.class_name}</p></div><button className="secondary" onClick={()=>setForm({type:"subject",row,initial:{subjectName:row.subject_name,subjectCode:row.subject_code,classId:row.class_id}})}>Edit</button></div>)}
    {!loading && !data.subjects.length && <p className="muted">No subjects yet.</p>}
    <h3>Teaching assignments</h3>
    {data.assignments.map(row=><div className="managed-item" key={row.$id}><div className="managed-item-body"><strong>{staff.find(s=>s.id===row.staff_id)?.name || "Staff"}</strong><p>{data.subjects.find(s=>s.$id===row.subject_id)?.subject_name} · {row.academic_year}</p></div></div>)}
    {!loading && !data.assignments.length && <p className="muted">No teaching assignments yet.</p>}
    {form && <AdminModal title={{class:"Class details",subject:"Subject details",assignment:"Assign staff",studentClass:"Assign student"}[form.type]} fields={formFields} initial={form.initial || {}} onClose={()=>setForm(null)} onSave={save}/>}
  </section>;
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
  const [selectedClass, setSelectedClass] = useState(null);
  const [classCatalog, setClassCatalog] = useState({ batchId: "", classes: [], status: "loading" });
  const [classModal, setClassModal] = useState(null);
  const [batchModal, setBatchModal] = useState(false);
  const [batchCatalog, setBatchCatalog] = useState({ departmentId: "", batches: [], status: "loading" });
  const [batchRoster, setBatchRoster] = useState({ key: "", students: [], status: "loading" });
  const [batchReload, setBatchReload] = useState(0);
  const [batchBusy, setBatchBusy] = useState(false);
  const [studentModal, setStudentModal] = useState(null);
  const [studentIdentityTarget, setStudentIdentityTarget] = useState(null);
  const [staffModal, setStaffModal] = useState(null);
  const [staffIdentityTarget, setStaffIdentityTarget] = useState(null);
  const [departmentModal, setDepartmentModal] = useState(null);
  const [hodModal, setHodModal] = useState(null);
  const [detailStudent, setDetailStudent] = useState(null);
  const [detailStaff, setDetailStaff] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [temporaryPassword, setTemporaryPassword] = useState(null);
  const temporaryPasswordInFlight = useRef(false);
  const [notices, setNotices] = useState([]);
  const [noticeError, setNoticeError] = useState("");
  useEffect(() => {
    let cancelled = false;
    execute("admin.notices.list", {}, true)
      .then(result => {
        if (!cancelled) setNotices(result.notices.map(row => ({
          id: row.$id, title: row.title, description: row.content,
          date: new Date(row.$createdAt).toLocaleDateString(), files: (row.attachments || []).map(a=>({name:a.file_name,attachmentId:a.$id}))
        })));
      })
      .catch(error => { if (!cancelled) setNoticeError(error.message); });
    return () => { cancelled = true; };
  }, []);
  const [excelImportOpen, setExcelImportOpen] = useState(false);

  const [activityRevision, setActivityRevision] = useState(0);

  const accountDeleteInFlight = useRef(false);
  const [deletingAccounts, setDeletingAccounts] = useState(false);
  const departmentSaving = useRef(false);
  const [departmentStatus, setDepartmentStatus] = useState("loading");
  const [departmentError, setDepartmentError] = useState("");
  const [departmentReload, setDepartmentReload] = useState(0);
  const [directoryStatus, setDirectoryStatus] = useState("loading");
  const [directoryError, setDirectoryError] = useState("");
  const [directoryReload, setDirectoryReload] = useState(0);
  const accountSaving = useRef(false);
  const [savingAccount, setSavingAccount] = useState(false);
  const [registrationReady, setRegistrationReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    execute("admin.registration.capabilities", {}, true)
      .then(result => { if (!cancelled) setRegistrationReady(result.version === "academic-registration-v1"); })
      .catch(() => { if (!cancelled) setRegistrationReady(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (departmentStatus !== "ready") return;
    const codeById = new Map(departments.map(department => [department.id, department.code]));
    Promise.all([
      execute("admin.students.list", {}, true),
      execute("admin.staff.list", {}, true)
    ]).then(([studentResult, staffResult]) => {
      if (cancelled) return;
      setStudents(studentResult.students.map(row => ({
        id: row.$id, name: row.full_name, roll: row.roll_number,
        email: row.email, phone: row.phone || "", parentPhone: row.parent_phone || "",
        departmentId: row.department_id, department: codeById.get(row.department_id) || "",
        batch: normalizeBatch(row.admission_batch), classId: row.class_id || null, accountStatus: row.account_status
      })));
      setStaff(staffResult.staff.map(row => ({
        id: row.$id, name: row.full_name, staffId: row.employee_id,
        email: row.email, phone: row.phone || "",
        departmentId: row.department_id, department: codeById.get(row.department_id) || "",
        designation: row.designation, accountStatus: row.account_status
      })));
      setDirectoryError("");
      setDirectoryStatus("ready");
    }).catch(error => {
      if (cancelled) return;
      setStudents([]);
      setStaff([]);
      setDirectoryError(error.message);
      setDirectoryStatus("error");
    });
    return () => { cancelled = true; };
  }, [departmentStatus, departments, directoryReload, setStudents, setStaff]);

  function retryDirectories() {
    setDirectoryStatus("loading");
    setDirectoryError("");
    setDirectoryReload(value => value + 1);
  }
  useEffect(() => {
    let cancelled = false;
    execute("admin.departments.list", {}, true)
      .then(({ departments: rows }) => {
        if (cancelled) return;
        setDepartments(rows.map(row => ({
          ...row, id: row.$id, name: row.department_name,
          code: row.department_code, hod: row.hod_staff_id ? "Assigned" : "Not assigned"
        })));
        setDepartmentStatus("ready");
      })
      .catch(error => {
        if (cancelled) return;
        setDepartments([]);
        setDepartmentError(error.message);
        setDepartmentStatus("error");
      });
    return () => { cancelled = true; };
  }, [setDepartments, departmentReload]);

  function retryDepartments() {
    setDepartmentError("");
    setDepartmentStatus("loading");
    setDepartmentReload(value => value + 1);
  }
  // Browser Back/Forward navigation for the Admin workspace.
    const adminHistoryRestoring = useRef(false);
  const adminPreviousLocation = useRef(null);

  useEffect(() => {
    const initialLocation = {
      edutrackAdminWorkspace: true,
      active: "Home",
      selectedDepartment: null,
      selectedBatch: null,
      selectedClass: null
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
        setSelectedClass(location.selectedClass || null);
      } else {
        setActive("Home");
        setSelectedDepartment(null);
        setSelectedBatch(null);
        setSelectedClass(null);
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
      selectedBatch,
      selectedClass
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
  }, [active, selectedDepartment, selectedBatch, selectedClass]);

  // Activity is recorded by the backend; refresh the persisted feed, never fabricate it.
  function addEvent() { setActivityRevision(value => value + 1); }

  function navigate(page) {
    setActive(page);
    setSelectedDepartment(null);
    setSelectedBatch(null);
    setSelectedClass(null);
    setClassModal(null);
    setExcelImportOpen(false);
    setStudentIdentityTarget(null);
    setStudentModal(null);
    setStaffIdentityTarget(null);
    setStaffModal(null);
    setDepartmentModal(null);
    setHodModal(null);

    window.scrollTo?.({
      top: 0,
      behavior: "smooth"
    });
  }

  function askDelete(ids, role) {
    if (!ids.length || accountDeleteInFlight.current) return;
    setDeleteTarget({ ids, role });
  }

  async function confirmBulkDelete(password, cascadeConfirmed) {
    if (!deleteTarget || accountDeleteInFlight.current) return;
    const target = deleteTarget;
    accountDeleteInFlight.current = true;
    setDeletingAccounts(true);
    try {
      const result = await deleteAcademicAccounts(execute, { ...target, ...(target.role === "student" ? { confirmCascade: cascadeConfirmed === true } : { confirmStaffRemoval: cascadeConfirmed === true }) }, password);
      addEvent(`Deleted ${result.deletedCount} ${target.role} account(s)`);
      setDeleteTarget(null);
    } catch (error) {
      alert("Account deletion not completed: " + error.message);
    } finally {
      // Never remove a local row optimistically; refresh even after a partial server error.
      retryDirectories();
      accountDeleteInFlight.current = false;
      setDeletingAccounts(false);
    }
  }

  function removeStudent(row) {
    askDelete([row.id], "student");
  }

  function removeStaff(row) {
    askDelete([row.id], "staff");
  }

  async function requireRegistrationBackend() {
    try {
      const result = await execute("admin.registration.capabilities", {}, true);
      if (result.version === "academic-registration-v1") return;
    } catch {
      // Older live API has no registration capability.
    }
    throw new Error("The updated registration API is not active yet. No account was created.");
  }

  async function importStudents(importedRows, targetScope) {
    if (accountSaving.current) return false;
    accountSaving.current = true;
    setSavingAccount(true);
    try {
      await requireRegistrationBackend();
      const rows = importRowsForClass(targetScope, targetScope?.isActive && !targetScope?.legacy, importedRows);
      if (rows.length > 200) throw new Error("Import up to 200 students at a time.");
      const result = await execute("admin.students.import", { students: rows }, true);
      retryDirectories();
      addEvent("Imported " + result.createdCount + " student records");
      alert("Created: " + result.createdCount + "; skipped: " + result.skippedCount);
      setExcelImportOpen(false);
      return true;
    } catch (error) {
      alert("Import not completed: " + error.message);
      return false;
    } finally {
      accountSaving.current = false;
      setSavingAccount(false);
    }
  }

  const batchDepartmentId = selectedDepartment?.id || "";
  useEffect(() => {
    if (!batchDepartmentId) return;
    let cancelled = false;
    execute("admin.batches.list", { departmentId: batchDepartmentId }, true)
      .then(result => { if (!cancelled) setBatchCatalog({ departmentId: batchDepartmentId, batches: result.batches, status: "ready" }); })
      .catch(error => { if (!cancelled) setBatchCatalog({ departmentId: batchDepartmentId, batches: [], status: "error", error: error.message }); });
    return () => { cancelled = true; };
  }, [batchDepartmentId, batchReload, directoryReload]);
  const currentBatchCatalog = batchCatalog.departmentId === batchDepartmentId ? batchCatalog : { batches: [], status: "loading" };
  const batchRecords = currentBatchCatalog.batches;
  const selectedBatchRecord = resolveSelectedBatch(batchRecords, selectedBatch);
  const selectedBatchId = selectedBatchRecord?.id || "";
  const selectedBatchLabel = batchLabel(selectedBatchRecord);
  // Refresh an inferred cohort while its Classes page is open, so another
  // administrator's registration becomes visible without opening a form.
  useEffect(() => {
    if (active !== "Department Classes" || !selectedBatchRecord?.legacy || classModal || batchBusy) return;
    const refresh = () => { if (document.visibilityState === "visible") setBatchReload(value => value + 1); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [active, selectedBatchRecord?.legacy, classModal, batchBusy]);
  useEffect(() => {
    if (!selectedBatchId) return;
    let cancelled = false;
    execute("admin.batchClasses.list", { batchId: selectedBatchId }, true)
      .then(result => { if (!cancelled) setClassCatalog({ batchId: selectedBatchId, classes: result.classes, status: "ready" }); })
      .catch(error => { if (!cancelled) setClassCatalog({ batchId: selectedBatchId, classes: [], status: "error", error: error.message }); });
    return () => { cancelled = true; };
  }, [selectedBatchId, batchReload, directoryReload]);
  const currentClassCatalog = selectedBatchRecord?.legacy && !selectedBatchId ? { classes: [], status: "ready" } : classCatalog.batchId === selectedBatchId && selectedBatchId ? classCatalog : { classes: [], status: "loading" };
  const selectedClassRecord = currentClassCatalog.classes.find(row => row.id === selectedClass);
  const classScope = selectedClassRecord && selectedBatchRecord && selectedDepartment ? {
    classId: selectedClassRecord.id, className: selectedClassRecord.className, classCode: selectedClassRecord.classCode,
    batchId: selectedBatchId, batchLabel: selectedBatchLabel,
    startYear: Number(selectedBatchRecord.startYear || selectedBatchRecord.admissionBatch), department: selectedDepartment,
    isActive: selectedClassRecord.isActive === true, legacy: selectedClassRecord.legacy === true
  } : null;
  const rosterKey = selectedBatchId && selectedClass ? selectedBatchId + ":" + selectedClass : "";
  useEffect(() => {
    if (!selectedBatchId || !selectedClass) return;
    let cancelled = false;
    execute("admin.batchClasses.students", { batchId: selectedBatchId, classId: selectedClass }, true)
      .then(result => { if (!cancelled) setBatchRoster({ key: rosterKey, students: result.students, status: "ready" }); })
      .catch(error => { if (!cancelled) setBatchRoster({ key: rosterKey, students: [], status: "error", error: error.message }); });
    return () => { cancelled = true; };
  }, [selectedBatchId, selectedClass, rosterKey, batchReload, directoryReload]);
  const departmentStaff = selectedDepartment
    ? staff.filter(person => person.department === selectedDepartment.code)
    : [];

  /* Student saving: works from both department and global pages. */

  async function saveStudent(values, confirmPassword) {
    if (accountSaving.current || !studentModal) return;
    const original = studentModal;
    if (studentIdentityChanged(original, values) && !confirmPassword) {
      setStudentIdentityTarget(values);
      return;
    }
    accountSaving.current = true;
    setSavingAccount(true);
    try {
      const department = selectedDepartment || departments.find(item => item.code === values.department) ||
        departments.find(item => item.id === original.departmentId);
      const admissionBatch = selectedClassRecord ? Number(selectedBatchRecord.startYear || selectedBatchRecord.admissionBatch) : Number(String(values.batch || "").match(/^\d{4}/)?.[0]);
      if (!department || !Number.isFinite(admissionBatch)) throw new Error("Select a valid department and admission year.");
      if (!original.id && (!selectedClassRecord?.id || !selectedClassRecord.isActive)) throw new Error("Select an active class before adding a student.");
      await requireRegistrationBackend();
      const result = await saveStudentProfile(execute, {
        original, values, confirmPassword,
        profile: {
          fullName: values.name, phone: values.phone, parentPhone: values.parentPhone,
          departmentId: department.id, admissionBatch,
          ...(!original.id ? { classId: selectedClassRecord.id } : {}),
          accountStatus: original.accountStatus || "active"
        }
      });
      retryDirectories();
      addEvent((original.id ? "Updated" : "Added") + " student " + values.roll);
      setStudentIdentityTarget(null);
      setStudentModal(null);
      const credentialNotice = identityCredentialNotice(result);
      if (credentialNotice) alert("Student details saved." + credentialNotice);
    } catch (error) {
      if (error.identityApplied) {
        retryDirectories();
        setStudentIdentityTarget(null);
        setStudentModal(null);
        alert(error.message + " Student records have been refreshed." + identityCredentialNotice(error));
      } else {
        if (confirmPassword) retryDirectories();
        alert("Student save not completed: " + error.message);
      }
    } finally {
      accountSaving.current = false;
      setSavingAccount(false);
    }
  }

  /* Staff saving: works from department and global pages. */

  async function saveStaff(values, confirmPassword) {
    if (accountSaving.current || !staffModal) return;
    const original = staffModal;
    if (staffIdentityChanged(original, values) && !confirmPassword) {
      setStaffIdentityTarget(values);
      return;
    }
    accountSaving.current = true;
    setSavingAccount(true);
    try {
      const department = selectedDepartment || departments.find(item => item.code === values.department) ||
        departments.find(item => item.id === original.departmentId);
      if (!department) throw new Error("Select a valid department.");
      await requireRegistrationBackend();
      const result = await saveStaffProfile(execute, {
        original, values, confirmPassword,
        profile: {
          fullName: values.name, phone: values.phone, departmentId: department.id,
          designation: values.designation || original.designation || "Assistant Professor",
          accountStatus: original.accountStatus || "active"
        }
      });
      retryDirectories();
      addEvent((original.id ? "Updated" : "Added") + " staff " + values.staffId);
      setStaffIdentityTarget(null);
      setStaffModal(null);
      const credentialNotice = identityCredentialNotice(result);
      if (credentialNotice) alert("Staff details saved." + credentialNotice);
    } catch (error) {
      if (error.identityApplied) {
        retryDirectories();
        setStaffIdentityTarget(null);
        setStaffModal(null);
        alert(error.message + " Staff records have been refreshed." + identityCredentialNotice(error));
      } else {
        if (confirmPassword) retryDirectories();
        alert("Staff save not completed: " + error.message);
      }
    } finally {
      accountSaving.current = false;
      setSavingAccount(false);
    }
  }

  /* Temporary credentials are generated, verified and expired by the server. */

  async function generatePassword(row, type) {
    if (temporaryPasswordInFlight.current) return;
    const role = String(type).toLowerCase();
    if (!row?.id || !["student", "staff"].includes(role)) return;
    temporaryPasswordInFlight.current = true;
    try {
      const result = await execute("admin.accounts.generateTempPassword", { role, id: row.id }, true);
      const expiresAt = Date.parse(result.expiresAt);
      if (result.role !== role || !result.temporaryPassword || !result.loginId || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        throw new Error("The server did not return a valid temporary credential.");
      }
      setTemporaryPassword({ name: result.name, type, loginId: result.loginId, password: result.temporaryPassword, expiresAt });
    } catch (error) {
      alert("Temporary password not issued: " + error.message);
    } finally {
      temporaryPasswordInFlight.current = false;
    }
  }

  async function saveBatch(values) {
    if (batchBusy || !selectedDepartment) return;
    setBatchBusy(true);
    try {
      const result = await execute("admin.batches.save", batchSavePayload(selectedDepartment.id, values), true);
      const saved = result?.batch;
      if (!saved?.id || saved.legacy || saved.departmentId !== selectedDepartment.id) {
        throw new Error("Batch save could not be confirmed. Refresh the batch list.");
      }
      setBatchCatalog(old => ({
        departmentId: selectedDepartment.id, status: "ready",
        batches: [...(old.departmentId === selectedDepartment.id ? old.batches.filter(batch =>
          Number(batch.startYear || batch.admissionBatch) !== Number(saved.startYear || saved.admissionBatch)
        ) : []), saved].sort((a,b)=>Number(a.startYear || a.admissionBatch)-Number(b.startYear || b.admissionBatch))
      }));

      setBatchReload(x => x + 1);
      retryDirectories();
      setBatchModal(false);
      addEvent("Saved batch");
    } catch(error) { alert("Batch not saved: " + error.message); }
    finally { setBatchBusy(false); }
  }

  async function removeBatch(batch) {
    if (batchBusy) return;
    if (batch.legacy || !batch.id) {
      alert("This admission group is inferred from existing student records. It cannot be deleted while those records exist. No students, classes or linked records were changed.");
      return;
    }
    if (!window.confirm("Remove batch " + batchLabel(batch) + "? Only batches without linked classes or academic records can be removed.")) return;
    setBatchBusy(true);
    try {
      await execute("admin.batches.remove", { batchId: batch.id, confirm: true }, true);
      setBatchReload(x => x + 1);
      retryDirectories();
    } catch(error) { alert("Batch not removed: " + error.message); }
    finally { setBatchBusy(false); }
  }

  async function saveClass(values) {
    if (batchBusy || !selectedBatchRecord || !selectedDepartment) return;
    setBatchBusy(true);
    try {
      await saveClassInBatch(execute, {
        departmentId: selectedDepartment.id, batch: selectedBatchRecord,
        values: {...values, id: classModal.id}
      }, saved => {
        setBatchCatalog(old => ({
          departmentId: selectedDepartment.id, status: "ready",
          batches: [...(old.departmentId === selectedDepartment.id ? old.batches.filter(batch =>
            Number(batch.startYear || batch.admissionBatch) !== Number(saved.startYear || saved.admissionBatch)
          ) : []), saved].sort((a,b)=>Number(a.startYear || a.admissionBatch)-Number(b.startYear || b.admissionBatch))
        }));
      });
      setClassModal(null);
      setBatchReload(x => x + 1);
      retryDirectories();
    } catch(error) {
      if (error.batchRegistered) {
        setClassModal(null);
        alert(error.message + " You can now add the class again without recreating the batch.");
      } else {
        alert("Class not saved: " + error.message);
      }
      // Re-fetch even on errors to catch a successful parent registration whose
      // response was interrupted, and avoid trying to create the batch twice.
      setBatchReload(x => x + 1);
      retryDirectories();
    } finally { setBatchBusy(false); }
  }

  async function removeClass(row) {
    if (!selectedBatchId || !row.id || batchBusy) return;
    if (!window.confirm("Remove " + row.className + " from this batch? Only an unused class can be removed; linked records will not be deleted.")) return;
    setBatchBusy(true);
    try {
      await execute("admin.batchClasses.remove", { batchId: selectedBatchId, classId: row.id, confirm: true }, true);
      setBatchReload(x => x + 1);
      retryDirectories();
    } catch(error) { alert("Class not removed: " + error.message); }
    finally { setBatchBusy(false); }
  }

  async function linkBatchStudents(row) {
    const count = selectedBatchRecord?.unassignedCount || 0;
    if (!selectedBatchId || !row.id || !count || batchBusy) return;
    if (!window.confirm("Link " + count + " currently unassigned students in this batch to " + row.className + "? Existing class assignments will not be changed.")) return;
    setBatchBusy(true);
    try {
      await execute("admin.batches.linkStudents", { batchId: selectedBatchId, classId: row.id, confirm: true }, true);
      setBatchReload(x => x + 1);
      retryDirectories();
    } catch(error) { alert("Students not linked: " + error.message); }
    finally { setBatchBusy(false); }
  }
  const studentFields = [
    ...(!selectedDepartment ? [{
      key: "department", label: "Department",
      options: departments.map(item => ({ value: item.code, label: item.name + " (" + item.code + ")" }))
    }] : []),
    { key: "name", label: "Student Name" },
    { key: "roll", label: "Student ID / Roll Number", autoComplete: "off" },
    { key: "email", label: "Email", type: "email", autoComplete: "off" },
    { key: "phone", label: "Phone Number" },
    {
      key: "parentPhone",
      label: "Parent Phone",
      required: false
    },
    ...(!selectedClassRecord ? [{
      key: "batch",
      label: "Admission Batch",
      options: [...new Set([studentModal?.batch, ...batchRecords.map(batchLabel), "2022-2026", "2023-2027", "2024-2028", "2025-2029", "2026-2030"].filter(Boolean))]
    }] : [])
  ];

  const staffFields = [
    { key: "name", label: "Staff Name" },
    { key: "staffId", label: "Staff ID", autoComplete: "off" },
    { key: "email", label: "Email", type: "email", autoComplete: "off" },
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

  async function removeDepartment(department) {
    if (departmentSaving.current || !department.id) return;
    if (!window.confirm("Delete department " + department.name + "? Only an unused department can be removed. Linked students, staff, classes and academic records will not be deleted.")) return;
    departmentSaving.current = true;
    try {
      await execute("admin.departments.remove", { departmentId: department.id, confirm: true }, true);
      retryDepartments();
      retryDirectories();
    } catch(error) {
      alert("Department not deleted: " + error.message);
    } finally {
      departmentSaving.current = false;
    }
  }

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
            disabled={departmentStatus !== "ready"}
            onClick={() => setDepartmentModal({})}
          >
            <Plus size={17} /> Add Department
          </button>
        </div>

        <div className="module-grid">
          {departments.map(department => (
            <DepartmentCard key={department.id} department={department}
              onOpen={item => { setSelectedDepartment(item); setSelectedBatch(null); setSelectedClass(null); }}
              onEdit={setDepartmentModal} onDelete={removeDepartment}/>
          ))}
          {departmentStatus === "loading" && <p className="muted" role="status">Loading departments...</p>}
          {departmentStatus === "error" && (
            <div role="alert">
              <p className="muted">Could not load departments: {departmentError}</p>
              <button className="secondary" type="button" onClick={retryDepartments}>Retry</button>
            </div>
          )}
          {departmentStatus === "ready" && !departments.length && (
            <p className="muted">No departments have been added.</p>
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
            onClick={() => setActive("Department Staff")}
          >
            <div className="module-icon">
              <UserRound size={27} />
            </div>

            <strong>Staff</strong>
            <span>Manage department staff accounts</span>
          </button>
        </div>
        {renderBatchList()}
      </section>
    );
  }

  function renderBatchList() {
    return <div className="top-gap">
      <div className="panel-header"><div><h2>Batches</h2><p className="muted">Select a batch to manage its classes.</p></div><button className="primary" disabled={batchBusy} onClick={()=>setBatchModal({})}><Plus size={17}/> Add Batch</button></div>
      {currentBatchCatalog.status === "loading" && <p role="status">Loading batches...</p>}
      {currentBatchCatalog.status === "error" && <p role="alert">{currentBatchCatalog.error} <button className="secondary" onClick={()=>setBatchReload(x=>x+1)}>Retry</button></p>}
      {currentBatchCatalog.status === "ready" && !batchRecords.length && <p className="muted">No batches found. Add a batch to get started.</p>}
      <div className="module-grid">{batchRecords.map(batch => <AdminBatchCard
        key={batch.id || batch.admissionBatch}
        batch={batch}
        busy={batchBusy}
        onSetup={setBatchModal}
        onOpen={id=>{setSelectedBatch(id);setSelectedClass(null);setActive("Department Classes");}}
        onRemove={removeBatch}
      />)}</div>
    </div>;
  }

  function renderBatchClasses() {
    if (!selectedBatchRecord) {
      return <section className="panel"><p role="status">{currentBatchCatalog.status === "loading" ? "Loading batch..." : "Select a valid batch to continue."}</p></section>;
    }
    return <AdminBatchClassesPanel department={selectedDepartment} batch={selectedBatchRecord}
      catalogue={currentClassCatalog} busy={batchBusy}
      onAdd={()=>setClassModal({})} onRetry={()=>setBatchReload(x=>x+1)}
      onOpenClass={id=>{setSelectedClass(id);setActive("Department Students");}}
      onEditClass={setClassModal} onRemoveClass={removeClass} onLink={linkBatchStudents}/>;
  }
  function renderDepartmentStudents() {
    const roster = batchRoster.key === rosterKey ? batchRoster : { status: "loading", students: [] };
    if (!selectedClassRecord || !selectedBatchRecord || roster.status !== "ready") {
      return <section className="panel">
        {roster.status === "error" ? <p role="alert">{roster.error} <button className="secondary" onClick={()=>setBatchReload(x=>x+1)}>Retry</button></p> : <p role="status">Loading class students...</p>}
      </section>;
    }
    const rows = roster.students.map(row => ({
      id: row.$id, name: row.full_name, roll: row.roll_number, email: row.email,
      phone: row.phone || "", parentPhone: row.parent_phone || "", departmentId: row.department_id,
      department: selectedDepartment.code, batch: selectedBatchLabel, classId: row.class_id,
      accountStatus: row.account_status
    }));
    return (
      <><div className="modal-actions"><button className="secondary" disabled={!selectedClassRecord.isActive || selectedClassRecord.legacy} onClick={()=>setExcelImportOpen("class")}><FileSpreadsheet size={16}/> Import Students from Excel</button></div><AdminTable
        title={`${selectedClassRecord.className} · ${selectedBatchLabel}`}
        description="Manage student accounts in this class."
        rows={rows}
        columns={[
          { key: "name", label: "Name" },
          { key: "roll", label: "Student ID" },
          { key: "email", label: "Email" },
          { key: "phone", label: "Phone" }
        ]}
        onAdd={() => setStudentModal({ batch: selectedBatchLabel, classId: selectedClassRecord.id })}
        onView={setDetailStudent}
        onEdit={setStudentModal}
        onDelete={removeStudent}
        selectable
        onBulkDelete={ids => askDelete(ids, "student")}
        extraActions={row => (
          <button className="icon-button" title="Generate temporary password" onClick={() => generatePassword(row, "Student")}><KeyRound size={17}/></button>
        )}
      /></>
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
        onBulkDelete={ids => askDelete(ids, "staff")}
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
              ["Notices", Megaphone],
              ["Notifications", Bell],
              ["Complaint Box", MessageSquare],
              ["Settings", Settings]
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

            <AdminHomeImportTile onOpen={()=>setExcelImportOpen("global")} />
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

    if (active === "Department Classes" && selectedDepartment) {
      return renderBatchClasses();
    }

    if (active === "Department Students" && selectedDepartment) {
      return renderDepartmentStudents();
    }

    if (active === "Academic Setup" && selectedDepartment) {
      return <AcademicSetup department={selectedDepartment} staff={staff} students={students} onRefreshDirectory={retryDirectories} />;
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
          onBulkDelete={ids => askDelete(ids, "student")}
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
          onBulkDelete={ids => askDelete(ids, "staff")}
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
        <AdminNotifications revision={activityRevision} />
      );
    }

    if (active === "Complaint Box") return <ComplaintBox role="Admin" />;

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

        {directoryStatus === "error" && (
          <section className="panel" role="alert">
            <p>Could not load student/staff records: {directoryError}</p>
            <button type="button" className="secondary" onClick={retryDirectories}>Retry</button>
          </section>
        )}
        {directoryStatus === "loading" && <p className="muted" role="status">Loading student and staff records...</p>}
        <p className="muted small-text" role="status">
          {registrationReady ? "Account registration API connected." : "Registration API is not confirmed yet."}
        </p>
        {noticeError && <p className="muted" role="alert">Could not load notices: {noticeError}</p>}
        {content()}
      </main>

      {excelImportOpen && (
        <ExcelImportFlow key={excelImportOpen}
          departments={departments} departmentStatus={departmentStatus} departmentError={departmentError}
          students={students} preselectedScope={excelImportOpen === "class" ? classScope : null}
          busy={savingAccount} onRetryDepartments={retryDepartments}
          onClose={() => { if (!savingAccount) setExcelImportOpen(false); }}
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
          onSave={async values => { if (departmentSaving.current) return; departmentSaving.current = true; try { const { department: row } = await execute("admin.departments.save", { id: departmentModal.id || undefined, departmentName: values.name, departmentCode: values.code, description: departmentModal.description || "", isActive: departmentModal.is_active ?? true }, true); const saved = { ...row, id: row.$id, name: row.department_name, code: row.department_code, hod: departmentModal.hod || (row.hod_staff_id ? "Assigned" : "Not assigned") }; setDepartments(old => departmentModal.id ? old.map(item => item.id === saved.id ? saved : item) : [...old, saved]); if (selectedDepartment?.id === saved.id) setSelectedDepartment(saved); addEvent(`${departmentModal.id ? "Updated" : "Added"} department ${saved.code}`); setDepartmentModal(null); } catch (error) { alert(`Could not save department: ${error.message}`); } finally { departmentSaving.current = false; } }}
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
              studentModal.batch || selectedBatchLabel
            )
          }}
          onClose={() => { if (!savingAccount && !studentIdentityTarget) setStudentModal(null); }}
          onSave={saveStudent} busy={savingAccount || Boolean(studentIdentityTarget)}
        />
      )}

      {studentIdentityTarget && studentModal && (
        <AcademicIdentityConfirm
          values={studentIdentityTarget}
          busy={savingAccount}
          onCancel={() => { if (!accountSaving.current) setStudentIdentityTarget(null); }}
          onConfirm={password => saveStudent(studentIdentityTarget, password)}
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
          onClose={() => { if (!savingAccount && !staffIdentityTarget) setStaffModal(null); }}
          onSave={saveStaff} busy={savingAccount || Boolean(staffIdentityTarget)}
        />
      )}

      {staffIdentityTarget && staffModal && (
        <AcademicIdentityConfirm
          role="staff"
          values={staffIdentityTarget}
          busy={savingAccount}
          onCancel={() => { if (!accountSaving.current) setStaffIdentityTarget(null); }}
          onConfirm={password => saveStaff(staffIdentityTarget, password)}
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
              options: staff.filter(item => item.departmentId === hodModal.id && item.accountStatus === "active")
                .map(item => ({ value: item.id, label: item.name + " (" + item.staffId + ")" }))
            }
          ]}
          initial={{ ...hodModal, hod: hodModal.hod_staff_id || "" }}
          onClose={() => setHodModal(null)}
          onSave={async values => {
            if (departmentSaving.current) return;
            const member = staff.find(item => item.id === values.hod && item.departmentId === hodModal.id);
            if (!member) { alert("Select an active staff member from this department."); return; }
            departmentSaving.current = true;
            try {
              const { department: row } = await execute("admin.departments.assignHod", {
                departmentId: hodModal.id, staffId: member.id
              }, true);
              const saved = { ...row, id: row.$id, name: row.department_name, code: row.department_code, hod: member.name };
              setDepartments(old => old.map(item => item.id === saved.id ? saved : item));
              if (selectedDepartment?.id === saved.id) setSelectedDepartment(saved);
              addEvent("HOD updated for " + saved.code);
              setHodModal(null);
            } catch (error) {
              alert("Could not assign HOD: " + error.message);
            } finally { departmentSaving.current = false; }
          }}
        />
      )}

      {batchModal && selectedDepartment && (
        <CreateBatchModal
          onClose={() => {if (!batchBusy) setBatchModal(false);}}
          initial={batchModal}
          onCreate={saveBatch}
          busy={batchBusy}
        />
      )}

      {classModal && selectedBatchRecord && (
        selectedBatchRecord.legacy && !selectedBatchId ?
        <LegacyClassCreateModal
          batch={selectedBatchRecord}
          busy={batchBusy}
          onClose={() => { if (!batchBusy) setClassModal(null); }}
          onCreate={saveClass}
        /> :
        <AdminModal
          title={classModal.id ? "Edit Class" : "Add Class"}
          fields={[{ key: "className", label: "Class Name", placeholder: "CSE A" }]}
          initial={classModal}
          onClose={() => { if (!batchBusy) setClassModal(null); }}
          onSave={saveClass}
          busy={batchBusy}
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
          serverVerified
          cascadeStudent={deleteTarget.role === "student"}
          staffRemoval={deleteTarget.role === "staff"}
          busy={deletingAccounts}
          onCancel={() => {
            if (!accountDeleteInFlight.current) setDeleteTarget(null);
          }}
          onConfirm={confirmBulkDelete}
        />
      )}
    </div>
  );
}

/* Temporary password display and expiry countdown */

function TemporaryPasswordModal({ data, onClose }) {
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    const updateRemaining = () => {
      setRemaining(Math.max(0, Math.ceil((data.expiresAt - Date.now()) / 1000)));
    };
    updateRemaining();
    const timer = setInterval(() => {
      updateRemaining();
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
          The secure backend enforces the expiry and one-time use. Share this password privately with the account holder.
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
