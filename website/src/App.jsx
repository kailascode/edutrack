
import AdminWorkspace from "./AdminWorkspace";
import StudentAIChat from "./StudentAIChat";
import MaterialPreview from "./MaterialPreview.jsx";
import MaterialViewers from "./MaterialViewers.jsx";
import ComplaintBox from "./ComplaintBox.jsx";
import { fetchComplaintUnreadCount } from "./complaintBoxData.js";
import { unreadCount, readVisibleNotifications } from "./notificationRead.js";
import { MANAGED_LIST_BATCH_LIMIT, canManageListItem, visibleManagedSelection, staffNoticeInfo } from "./managedListSelection.js";
import { canRestoreWebsiteSession, markWebsiteSignIn, clearWebsiteSignIn, websiteSessionAccount } from "./websiteSessionMarker.js";
import useWorkspaceHistory from "./useWorkspaceHistory";
import * as XLSX from "xlsx";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  changeEduTrackPassword,
  execute, deleteNotificationBatches, preparePrivateAttachments, attachPrivateFiles, downloadPrivateAttachment,
  loginWithId,
  logoutEduTrack,
  restoreEduTrackSession, EDU_TRACK_SESSION_CHANGED,
} from "./appwriteClient";
import {
  GraduationCap, LayoutDashboard, Users, School, Building2,
  UserRound, BookOpen, CalendarDays, Bell, LogOut, Menu,
  Plus, Search, Edit, Trash2, X, Megaphone, Settings,
  ClipboardCheck, FileText, Upload, Bot, Clock,
  Download, Lock, Eye, EyeOff, Save, Paperclip, EllipsisVertical, MessageSquare
} from "lucide-react";
import "./App.css";

const initialDepartments = [
  { id: 1, name: "Computer Science and Engineering", code: "CSE", hod: "Dr. Anitha" },
  { id: 2, name: "Artificial Intelligence and Machine Learning", code: "AML", hod: "Dr. Rahul" }
];

const initialClasses = [
  { id: 1, name: "CSE A", department: "CSE", batch: "2024", subjects: "DS, DBMS, CN", students: 4 },
  { id: 2, name: "AML", department: "AML", batch: "2024", subjects: "ML, AI", students: 3 }
];

const adminModules = [
  ["Students", "Manage student accounts and details", Users],
  ["Staff", "Manage staff accounts and details", UserRound],
  ["Departments", "Manage college departments", Building2],
  ["HODs", "Assign department heads", GraduationCap],
  ["Classes", "Manage batches and classes", School],
  ["Timetables", "View and manage timetables", CalendarDays],
  ["Notices", "Publish college notices", Megaphone],
  ["Access Logs", "View account access activity", ClipboardCheck],
  ["AI Assistant", "EduTrack AI assistance", Bot],
  ["Settings", "Account and application settings", Settings]
];

const staffModules = [
  ["My Classes", "View assigned classes", School],
  ["Attendance", "Record and manage attendance", ClipboardCheck],
  ["Timetable", "View your teaching timetable", CalendarDays],
  ["Study Materials", "Upload and manage study materials", BookOpen],
  ["Assignments", "Create and manage assignments", FileText],
  ["Notices", "Publish notices for your classes", Megaphone],
  ["Students", "View and edit student details", Users],
  ["Notifications", "View notifications", Bell],
  ["AI Assistant", "EduTrack AI assistance", Bot],
  ["Settings", "Account and application settings", Settings]
];

function Header({ title, userId, onMenu, onSignOut }) {
  return (
    <header className="topbar">
      {onMenu && <button className="icon-button mobile-menu" onClick={onMenu}><Menu /></button>}
      <div>
        <h2>{title}</h2>
        <p className="muted small-text">Welcome to EduTrack</p>
      </div>
      <div className="topbar-user">
        <div className="avatar">{userId?.charAt(0)?.toUpperCase() || "U"}</div>
        <span>{userId}</span>
        <button className="icon-button" title="Sign out" onClick={onSignOut}><LogOut size={19} /></button>
      </div>
    </header>
  );
}

function Login({ onLogin, sessionNotice }) {
  const [role, setRole] = useState("Student");
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (!userId.trim() || !password) {
      setError("Please enter your login ID and password.");
      return;
    }
    setBusy(true);
    try {
      await onLogin(role, userId.trim(), password);
    } catch (cause) {
      setError(cause?.message || "Sign in failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-logo"><GraduationCap size={34} /></div>
        <h1>EduTrack</h1>
        <p className="muted">College Management Portal</p>
        <form onSubmit={submit}>
          <label>Login as</label>
          <select value={role} onChange={e => setRole(e.target.value)}>
            <option>Student</option>
            <option>Staff</option>
            <option>Admin</option>
          </select>
          <label>{role === "Student" ? "Student ID / Roll Number" : role === "Staff" ? "Staff ID" : "Admin Login ID"}</label>
          <input value={userId} onChange={e => setUserId(e.target.value)} placeholder="Enter your login ID" />
          <label>Password</label>
          <div className="password-field">
            <input type={showPassword ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter password" />
            <button type="button" className="icon-button" onClick={() => setShowPassword(!showPassword)}>
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {(error || sessionNotice) && <p className="form-error" role="alert">{error || sessionNotice}</p>}
          <button className="primary full-width" type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign In"}</button>
        </form>
        <p className="muted small-text">Use the login ID provided by your college administrator.</p>
      </div>
    </div>
  );
}

function RequiredPasswordChange({ role, userId, onSave, onSignOut }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [passwordSaved, setPasswordSaved] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    const validAdmin = password.length >= 8
      && /[A-Z]/.test(password)
      && /[a-z]/.test(password)
      && /\d/.test(password)
      && /[^A-Za-z0-9]/.test(password);
    if (role === "Admin" ? !validAdmin : password.length < 8) {
      setError(role === "Admin"
        ? "Admin passwords must be at least 8 characters and include uppercase, lowercase, a number, and a symbol."
        : "Use at least 8 characters for your password.");
      return;
    }
    if (role !== "Admin" && password.toLowerCase() === userId.toLowerCase()) {
      setError("Use a password different from your login ID.");
      return;
    }
    if (password !== confirm) {
      setError("The passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      if (!passwordSaved) {
        await changeEduTrackPassword(password);
        setPasswordSaved(true);
      }
      if (role === "Admin") {
        onSave();
      } else {
        // Verify a fresh sign-in using the newly saved password before opening the workspace.
        try { await logoutEduTrack(); } catch { /* Session may already be invalid. */ }
        const profile = await loginWithId(userId, password, role);
        if (profile.mustChangePassword !== false || profile.loginId?.toLowerCase() !== userId.toLowerCase() || profile.role?.toLowerCase() !== role.toLowerCase()) {
          throw new Error("Password setup could not be verified. Try signing in again.");
        }
        markWebsiteSignIn(window, profile.authUserId);
        onSave(profile);
      }
    } catch (cause) {
      setError(cause?.message || "Password could not be changed.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="login-page"><div className="login-card">
    <div className="login-logo"><Lock size={30} /></div>
    <h1>{role === "Admin" ? "Change your password" : "Create your password"}</h1>
    <p className="muted">Set a permanent password before opening your {role} workspace.</p>
    <form onSubmit={submit}>
      <label>New password</label>
      <input type="password" autoComplete="new-password" value={password} disabled={busy || passwordSaved} onChange={event => setPassword(event.target.value)} />
      <label>Confirm new password</label>
      <input type="password" autoComplete="new-password" value={confirm} disabled={busy || passwordSaved} onChange={event => setConfirm(event.target.value)} />
      <p className="muted small-text">{role === "Admin" ? "At least 8 characters with uppercase, lowercase, a number, and a symbol." : "At least 8 characters."}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary full-width" type="submit" disabled={busy}>{busy ? "Saving…" : role === "Admin" ? "Save password" : passwordSaved ? "Retry sign in" : "Create password"}</button>
    </form>
    <button className="secondary full-width" type="button" onClick={onSignOut}>Sign out</button>
  </div></div>;
}

// Retained legacy layout component for archived screens.
// eslint-disable-next-line no-unused-vars
function Sidebar({ role, active, setActive, onSignOut, open }) {
  const modules = role === "Admin" ? adminModules : staffModules;
  return (
    <aside className={`sidebar ${open ? "sidebar-open" : ""}`}>
      <div className="brand"><GraduationCap size={28} /><span>EduTrack</span></div>
      <div className="sidebar-role">{role} Workspace</div>
      <button className={`nav-item ${active === "Dashboard" ? "active" : ""}`} onClick={() => setActive("Dashboard")}>
        <LayoutDashboard size={19} /> Dashboard
      </button>
      {modules.map(([name, , IconComponent]) => (
        <button key={name} className={`nav-item ${active === name ? "active" : ""}`} onClick={() => setActive(name)}>
          <IconComponent size={19} /> {name}
        </button>
      ))}
      <button className="nav-item signout-nav" onClick={onSignOut}><LogOut size={19} /> Sign Out</button>
    </aside>
  );
}

// eslint-disable-next-line no-unused-vars
function Dashboard({ role, setActive, students, staff, classes }) {
  const stats = [
    ["Total Students", students.length, Users],
    ["Total Staff", staff.length, UserRound],
    ["Departments", initialDepartments.length, Building2],
    ["Active Classes", classes.length, School]
  ];

  return (
    <div className="workspace-content">
      <section className="welcome-banner">
        <div><span className="eyebrow">{role} WORKSPACE</span><h1>Welcome back!</h1><p>Manage your academic activities from one place.</p></div>
        <GraduationCap size={72} />
      </section>
      <div className="section-heading"><h2>Overview</h2></div>
      <div className="stats-grid">
        {stats.map(([label, value, IconComponent]) => (
          <div className="stat-card" key={label}><div className="stat-icon"><IconComponent /></div><div><strong>{value}</strong><span>{label}</span></div></div>
        ))}
      </div>
      <div className="section-heading"><h2>Quick Access</h2></div>
      <div className="module-grid">
        {adminModules.map(([name, description, IconComponent]) => (
          <button className="module-card" key={name} onClick={() => setActive(name)}>
            <div className="module-icon"><IconComponent size={25} /></div>
            <h3>{name}</h3><p>{description}</p>
          </button>
        ))}
      </div>
    </div>
  );
}

function DataTable({ title, rows, columns, onEdit, onDelete, onAdd, searchPlaceholder = "Search..." }) {
  const [search, setSearch] = useState("");
  const filtered = rows.filter(row => Object.values(row).join(" ").toLowerCase().includes(search.toLowerCase()));

  return (
    <section className="panel">
      <div className="panel-header"><div><h2>{title}</h2><p className="muted">{rows.length} records</p></div>
        {onAdd && <button className="primary" onClick={onAdd}><Plus size={17} /> Add New</button>}
      </div>
      <div className="table-tools"><div className="search-box"><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder={searchPlaceholder} /></div></div>
      <div className="table-wrap"><table><thead><tr>{columns.map(c => <th key={c.key}>{c.label}</th>)}<th>Actions</th></tr></thead>
        <tbody>{filtered.map((row, index) => <tr key={row.id ?? index}>{columns.map(c => <td key={c.key}>{row[c.key] || "—"}</td>)}<td className="action-cell">
          {onEdit && <button className="icon-button" title="Edit" onClick={() => onEdit(row)}><Edit size={17} /></button>}
          {onDelete && <button className="icon-button danger-text" title="Delete" onClick={() => onDelete(row)}><Trash2 size={17} /></button>}
        </td></tr>)}
        {filtered.length === 0 && <tr><td colSpan={columns.length + 1} className="empty-cell">No records found.</td></tr>}</tbody>
      </table></div>
    </section>
  );
}

function RecordModal({ title, fields, initial = {}, onClose, onSave }) {
  const [values, setValues] = useState(initial);
  function submit(e) {
    e.preventDefault();
    onSave(values);
  }
  return (
    <div className="modal-backdrop"><form className="modal-card" onSubmit={submit}>
      <div className="modal-header"><h2>{title}</h2><button type="button" className="icon-button" onClick={onClose}><X /></button></div>
      <div className="form-grid">{fields.map(field => <label key={field.key}>{field.label}
        {field.options ? <select value={values[field.key] || ""} onChange={e => setValues({ ...values, [field.key]: e.target.value })}>{field.options.map(option => <option key={option}>{option}</option>)}</select> :
          <input required={field.required !== false} type={field.type || "text"} value={values[field.key] || ""} onChange={e => setValues({ ...values, [field.key]: e.target.value })} placeholder={field.placeholder || field.label} />}
      </label>)}</div>
      <div className="modal-actions"><button type="button" className="secondary" onClick={onClose}>Cancel</button><button className="primary" type="submit"><Save size={17} /> Save</button></div>
    </form></div>
  );
}

function StudentManagement({ students, setStudents }) {
  const [modal, setModal] = useState(null);
  const fields = [
    { key: "name", label: "Student Name" }, { key: "roll", label: "Student ID / Roll Number" },
    { key: "email", label: "Email", type: "email" }, { key: "phone", label: "Phone Number" },
    { key: "parentPhone", label: "Parent Phone" }, { key: "department", label: "Department", options: ["CSE", "AML", "ECE", "EEE", "ME"] },
    { key: "batch", label: "Admission Batch", options: ["2023", "2024", "2025", "2026"] }
  ];
  return <>
    <DataTable title="Student Management" rows={students} columns={[{ key: "name", label: "Name" }, { key: "roll", label: "Student ID" }, { key: "department", label: "Department" }, { key: "batch", label: "Batch" }, { key: "email", label: "Email" }]}
      onAdd={() => setModal({})} onEdit={row => setModal(row)} onDelete={row => { if (confirm(`Delete ${row.name}?`)) setStudents(old => old.filter(s => s.id !== row.id)); }} />
    {modal && <RecordModal title={modal.id ? "Edit Student" : "Add Student"} fields={fields} initial={modal} onClose={() => setModal(null)} onSave={values => {
      setStudents(old => modal.id ? old.map(s => s.id === modal.id ? { ...s, ...values } : s) : [...old, { ...values, id: Date.now() }]);
      setModal(null);
    }} />}
  </>;
}

function SettingsPage({ role, userId, onSignOut, resetMode = false }) {
  const [staffId, setStaffId] = useState(userId || "");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [show, setShow] = useState(false);

  function changePassword(e) {
    e.preventDefault();

    if (resetMode) {
      if (!staffId.trim()) return alert("Please enter your Staff ID.");
      if (!newPassword.trim()) return alert("Please enter a new password.");
      if (newPassword.length < 8) return alert("Use at least 8 characters.");

      alert("Password reset preview submitted. Connect your backend to verify the Staff ID and save the new password.");
      return;
    }

    if (newPassword.length < 8) return alert("Use at least 8 characters.");
    if (newPassword !== confirmPassword) return alert("Passwords do not match.");
    alert("Password change requires backend authentication. No password has been changed.");
  }

  return <div className="settings-layout">
    <section className="panel">
      <h2>Account Settings</h2>
      <p className="muted">Manage your EduTrack account.</p>

      <div className="profile-row">
        <div className="avatar large">{userId.charAt(0).toUpperCase()}</div>
        <div><h3>{userId}</h3><p className="muted">{role} Account</p></div>
      </div>

      <form className="settings-form" onSubmit={changePassword}>
        <h3><Lock size={18} /> {resetMode ? "Reset Password" : "Change Password"}</h3>

        <label>{resetMode ? "Staff ID" : `${role} ID`}
          <input
            value={resetMode ? staffId : userId}
            readOnly={!resetMode}
            onChange={e => resetMode && setStaffId(e.target.value)}
            placeholder="Enter your Staff ID"
          />
        </label>

        <label>New Password
          <input
            type={show ? "text" : "password"}
            value={newPassword}
            onChange={e => setNewPassword(e.target.value)}
            placeholder="Enter new password"
          />
        </label>

        {!resetMode && (
          <label>Confirm New Password
            <input
              type={show ? "text" : "password"}
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
            />
          </label>
        )}

        <label className="inline-check">
          <input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} />
          Show password
        </label>

        <button className="primary" type="submit">
          <Save size={17} /> {resetMode ? "Save New Password" : "Update Password"}
        </button>

        {resetMode && (
          <p className="muted small-text">
            This is a frontend preview. Your backend must verify the Staff ID and securely save the new password.
          </p>
        )}
      </form>
    </section>

    <section className="panel danger-panel">
      <h3>Sign Out</h3>
      <p className="muted">Sign out of your current EduTrack session.</p>
      <button className="danger-button" onClick={onSignOut}><LogOut size={18} /> Sign Out</button>
    </section>
  </div>;
}

// eslint-disable-next-line no-unused-vars
function AttendancePage() {
  const [className, setClassName] = useState("CSE A");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [records, setRecords] = useState([
    { id: 1, name: "Arun Kumar", roll: "STU001", status: "Present" },
    { id: 2, name: "Anjali S", roll: "STU002", status: "Present" },
    { id: 3, name: "Rahul P", roll: "STU003", status: "Absent" },
    { id: 4, name: "Meera K", roll: "STU004", status: "Present" }
  ]);
  const [search, setSearch] = useState("");
  const visible = records.filter(r => `${r.name} ${r.roll}`.toLowerCase().includes(search.toLowerCase()));

  return <section className="panel">
    <div className="panel-header"><div><h2>Attendance</h2><p className="muted">Mark and manage class attendance.</p></div></div>
    <div className="filter-row">
      <label>Class<select value={className} onChange={e => setClassName(e.target.value)}><option>CSE A</option><option>AML</option></select></label>
      <label>Date<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      <div className="search-box"><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search student" /></div>
    </div>
    <div className="table-wrap">
      <table><thead><tr><th>Student</th><th>Student ID</th><th>Attendance</th></tr></thead>
        <tbody>{visible.map(student => <tr key={student.id}>
          <td>{student.name}</td><td>{student.roll}</td>
          <td><select value={student.status} onChange={e => setRecords(old => old.map(r => r.id === student.id ? { ...r, status: e.target.value } : r))}><option>Present</option><option>Absent</option></select></td>
        </tr>)}</tbody>
      </table>
    </div>
    <button className="primary top-gap" onClick={() => alert("Attendance is currently stored only in this page. Connect the backend to save it permanently.")}><Save size={17} /> Save Attendance</button>
  </section>;
}

/* Password confirmation is a frontend-only preview until authentication is connected. */
function PasswordConfirmModal({ count, onCancel, onConfirm }) {
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);

  return (
    <div className="modal-backdrop">
      <form className="modal-card" onSubmit={e => { e.preventDefault(); if (password.trim()) onConfirm(); }}>
        <div className="modal-header">
          <h2>Confirm Deletion</h2>
          <button type="button" className="icon-button" onClick={onCancel}><X /></button>
        </div>
        <p className="muted">Enter your current Staff password to confirm deletion of {count} item(s).</p>
        <label>Password</label>
        <div className="password-field">
          <input autoFocus required type={show ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" />
          <button type="button" className="icon-button" onClick={() => setShow(v => !v)}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
        </div>
        <p className="muted small-text">Password verification must be connected to your authentication backend. This preview only demonstrates the confirmation interface.</p>
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
          <button type="submit" className="danger-button"><Trash2 size={16} /> Confirm Delete</button>
        </div>
      </form>
    </div>
  );
}

async function downloadMaterial(item, file, recordMaterialOpen=false) {
  try { await downloadPrivateAttachment(file?.attachmentId,{recordMaterialOpen}); }
  catch (error) { alert("Could not download attachment: " + error.message); }
}
function formatFileSize(bytes) {
  if (!Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function StaffListManager({
  title,
  description,
  items,
  setItems,
  allowUpload = false,
  allowClass = false,
  allowAdd = true,
  allowDownload = false,
  allowPreview = false,
  allowViewers = false,
  discloseMaterialTracking = false,
  readOnly = false,
  onSubmitAssignment,
  classes = [],
  onPublish,
  onRename,
  onDelete,
  personalAction = null
}) {
  const [selected, setSelected] = useState([]);
  const [previewFile, setPreviewFile] = useState(null);
  const [viewerMaterial, setViewerMaterial] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [dueDate, setDueDate] = useState("");
  const publishing = useRef(false);
  const [publishProgress,setPublishProgress] = useState(null);
  const [className, setClassName] = useState("");
  const [subject, setSubject] = useState("");
  const [files, setFiles] = useState([]);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [mutationBusy, setMutationBusy] = useState(false);
  const materialMutation = useRef(false);

  const filtered = items.filter(item =>
    `${item.title} ${item.description || ""} ${item.className || ""} ${item.subject || ""}`
      .toLowerCase().includes(search.toLowerCase())
  );

  const maxSelection = title === "Notices" ? MANAGED_LIST_BATCH_LIMIT : Infinity;
  const eligibleIds = visibleManagedSelection(filtered.map(item => item.id), filtered, readOnly);
  const currentSelected = visibleManagedSelection(selected, filtered, readOnly, maxSelection);
  function toggle(id) {
    setSelected(old => {
      const current = visibleManagedSelection(old, filtered, readOnly, maxSelection);
      return current.includes(id) ? current.filter(x => x !== id) :
        visibleManagedSelection([...current, id], filtered, readOnly, maxSelection);
    });
  }

  function addSelectedFiles(fileList) {
    const incoming = Array.from(fileList || []);
    setFiles(old => [...old, ...incoming]);
  }

  function removeSelectedFile(indexToRemove) {
    setFiles(old => old.filter((_, index) => index !== indexToRemove));
  }

  async function addItem(e) {
    e.preventDefault();
    if (publishing.current || !newTitle.trim()) return;
    if (!onPublish) { alert("This operation is not connected to the database yet."); return; }

    publishing.current = true;
    setPublishProgress({phase:"Preparing files",percent:null});
    try {
      const prepared = await preparePrivateAttachments(files, title === "Study Materials" ? "study_material" : title === "Assignments" ? "assignment" : "notice"); setPublishProgress({phase:"Publishing",percent:null}); const result=await onPublish({ title: newTitle.trim(), description: newDescription.trim(), classId: className, subjectId: subject, dueDate, prepared, onProgress:setPublishProgress });
      if(result?.attachmentCount<prepared.length) alert("Record saved with "+result.attachmentCount+" of "+prepared.length+" attachments. Do not publish it again as a new record; review the saved record first.");
      setNewTitle(""); setNewDescription(""); setFiles([]); setDueDate(""); setShowForm(false);
    } catch (error) { alert("Not saved: " + error.message); }
    finally { publishing.current = false; setPublishProgress(null); }
  }
  function confirmDelete() {
    const ids = deleteTarget.ids;
    setItems(old => old.filter(item => !ids.includes(item.id)));
    setSelected(old => old.filter(id => !ids.includes(id)));
    setDeleteTarget(null);
  }

  async function requestDelete(ids) {
    const eligible = visibleManagedSelection(ids, filtered, readOnly, maxSelection);
    if (!eligible.length || eligible.length !== ids.length || materialMutation.current) return;
    if (!onDelete) { setDeleteTarget({ ids }); return; }
    const message = personalAction === "restore" ? `Restore ${ids.length} selected item(s) to your list?` :
      personalAction === "hide" ? `Remove ${ids.length} selected item(s) from your list only? Staff records and assignment deadlines stay unchanged.` :
      title === "Notifications" ? `Permanently delete ${ids.length} selected notification(s) from your own inbox?` :
      title === "Assignments" ? `Permanently delete ${ids.length} selected assignment(s) and their attachments? Assignments with student submissions are protected; eligible items may be deleted before a protected item stops the request.` :
      title === "Notices" ? `Permanently delete ${ids.length} selected notice(s) and their attachments? Students will no longer be able to access them.` :
      `Permanently delete ${ids.length} selected material(s) and their attachments? Students will no longer be able to access them.`;
    if (!window.confirm(message)) return;
    materialMutation.current = true; setMutationBusy(true);
    try {
      await onDelete(ids);
      setSelected(old => old.filter(id => !ids.includes(id)));
    } catch (error) {
      if (error?.code !== "MUTATION_CANCELLED") alert("Delete not completed: " + error.message);
    } finally { materialMutation.current = false; setMutationBusy(false); }
  }

  async function renameMaterial(event) {
    event.preventDefault();
    const nextTitle = renameTitle.trim();
    if (!renameTarget || !nextTitle || !onRename || materialMutation.current || !canManageListItem(items.find(item => item.id === renameTarget.id), readOnly)) return;
    if (nextTitle === renameTarget.title) { setRenameTarget(null); return; }
    materialMutation.current = true; setMutationBusy(true);
    try {
      await onRename(renameTarget.id, nextTitle);
      setRenameTarget(null);
    } catch (error) {
      if (error?.code !== "MUTATION_CANCELLED") alert("Rename not completed: " + error.message);
    } finally { materialMutation.current = false; setMutationBusy(false); }
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <div><h2>{title}</h2><p className="muted">{description}</p></div>
        {allowAdd && (
          <button className="primary" disabled={!!publishProgress} onClick={() => setShowForm(v => !v)}>
            <Plus size={17} /> {title === "Study Materials" ? "Upload Study Material" : "Add New"}
          </button>
        )}
      </div>

      {discloseMaterialTracking && <p className="muted small-text material-tracking-notice">Opening or downloading Study Material files may be recorded and visible to the uploading staff member for your class.</p>}

      {allowAdd && showForm && (
        <form className="inline-add-form" onSubmit={addItem}>
          <fieldset disabled={!!publishProgress} style={{display:"contents"}}>
          <input value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder={title === "Study Materials" ? "Material title" : "Title"} required />
          {title !== "Study Materials" && <input value={newDescription} onChange={e => setNewDescription(e.target.value)} placeholder="Description / details" />}

          {allowClass && (
            <>
              <label>Class
                <select value={className} onChange={e => {
                  const nextClass = e.target.value;
                  setClassName(nextClass);
                  const nextSubjects = classes.find(c => c.id === nextClass)?.subjectRows || [];
                  setSubject(nextSubjects[0]?.id || "");
                }}>
                  <option value="">Select a class</option>
                  {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>

              {allowUpload && title !== "Notices" && (
                <label>Subject
                  <select value={subject} onChange={e => setSubject(e.target.value)}>
                    <option value="">Select a subject</option>
                    {(classes.find(c => c.id === className)?.subjectRows || []).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
              )}
            </>
          )}

          {title === "Assignments" && <label>Due date <input type="datetime-local" value={dueDate} onChange={e => setDueDate(e.target.value)} required /></label>}
          {allowUpload && (
            <div className="staff-upload-area">
              <label className="staff-file-picker">
                <Upload size={18} />
                <span>Attach Media / Files</span>
                <span className="muted small-text">Choose multiple files from your device</span>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.zip,.jpg,.jpeg,.png,.webp,.mp4,.mp3,.m4a"
                  onChange={e => {
                    addSelectedFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>

              <p className="muted small-text">
                {["Study Materials","Notices"].includes(title) ? "Secure attachments: up to 50 MB per file when enabled by the server." : "Secure attachments: up to 512 KiB per file."} The active limit is checked before upload.
              </p>

              {files.length > 0 && (
                <div className="staff-selected-files">
                  <div className="staff-selected-files-heading">
                    <strong>Selected attachments ({files.length})</strong>
                  </div>

                  {files.map((file, index) => (
                    <div className="staff-selected-file" key={`${file.name}-${file.size}-${index}`}>
                      <div className="staff-selected-file-info">
                        <Paperclip size={16} />
                        <div>
                          <strong>{file.name}</strong>
                          <span className="muted small-text">{formatFileSize(file.size)}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="icon-button danger-text"
                        title={`Remove ${file.name}`}
                        onClick={() => removeSelectedFile(index)}
                      >
                        <X size={17} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="modal-actions">
            <button className="primary" type="submit">{publishProgress ? "Publishing…" : "Publish"}</button>
            <button type="button" className="secondary" onClick={() => {
              setShowForm(false);
              setFiles([]);
              setNewTitle("");
              setNewDescription("");
            }}>Cancel</button>
          </div>
          </fieldset>
          {publishProgress && <div className="upload-progress" role="status" aria-live="polite"><strong>{publishProgress.phase}{publishProgress.fileName ? " "+publishProgress.index+"/"+publishProgress.total+": "+publishProgress.fileName : "…"}</strong><progress aria-label="File upload progress" max={100} {...(publishProgress.percent == null ? {} : {value:publishProgress.percent})}/><span>{publishProgress.percent==null ? "Please wait…" : publishProgress.percent+"%"}</span></div>}
        </form>
      )}

      <div className="list-toolbar">
        <div className="search-box"><Search size={17} /><input value={search} onChange={e => {setSearch(e.target.value);setSelected([]);}} placeholder="Search..." /></div>
        <div className="selection-actions" style={readOnly ? { display: "none" } : undefined}>
          <button className="secondary" disabled={!eligibleIds.length || mutationBusy} onClick={() => setSelected(eligibleIds.slice(0,maxSelection))}>Select All</button>
          <button className="secondary" onClick={() => setSelected([])}>Cancel</button>
          <button className="danger-button" disabled={!currentSelected.length || mutationBusy} onClick={() => requestDelete(currentSelected)}><Trash2 size={16} /> {personalAction === "restore" ? "Restore Selected" : personalAction === "hide" ? "Remove Selected" : "Delete Selected"}</button>
        </div>
        {!readOnly && eligibleIds.length > maxSelection && <span className="muted small-text">Select up to {maxSelection} at a time ({currentSelected.length} selected).</span>}
      </div>

      <div className="managed-list">
        {filtered.map(item => (
          <div className="managed-item staff-managed-item" key={item.id}>
            <div className="staff-managed-leading">
              {canManageListItem(item,readOnly) && <input type="checkbox" aria-label={`Select ${item.title}`} checked={currentSelected.includes(item.id)} disabled={mutationBusy || (!currentSelected.includes(item.id) && currentSelected.length >= maxSelection)} onChange={() => toggle(item.id)} />}
              <div className="managed-item-icon">{allowUpload || title === "Study Materials" ? <BookOpen /> : title === "Notifications" ? <Bell /> : <Megaphone />}</div>
            </div>
            <div className="managed-item-body staff-managed-details">
              <strong>{item.title}</strong>
              {item.publisherRole === "admin" && <p className="muted small-text">Admin notice · Read-only{item.audienceLabel ? ` · Audience: ${item.audienceLabel}` : ""}</p>}
              <p>{item.description}</p>
              {(item.className || item.subject) && <p className="muted small-text">{item.className}{item.subject ? ` · ${item.subject}` : ""}</p>}
              <span className="muted small-text">{item.date}</span>

              {item.files?.length > 0 && (
                <div className="staff-attachment-list managed-file-list">
                  {item.files.map((file, index) => (
                    <div className="managed-file" key={`${file.name}-${index}`}>
                      <div className="managed-file-details">
                        <Paperclip size={14} aria-hidden="true" />
                        <div className="managed-file-text"><span className="managed-file-name">{file.name}</span><span className="muted small-text">({formatFileSize(file.size)})</span></div>
                      </div>
                      <div className="managed-file-actions">
                        {allowPreview && <button type="button" className="secondary" onClick={()=>setPreviewFile(file)} disabled={!file.attachmentId} aria-label={`View ${file.name}`}>View</button>}
                        <button type="button" className="secondary" onClick={() => downloadMaterial(item, file, discloseMaterialTracking)} aria-label={`Download ${file.name}`} disabled={!file.attachmentId}>
                          <Download size={16} /> Download
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {allowDownload && !item.files?.length && (
                <div className="managed-file-actions">
                  <button type="button" className="secondary" onClick={() => downloadMaterial(item, undefined, discloseMaterialTracking)}><Download size={16} /> Download</button>
                </div>
              )}
            </div>

            {((onSubmitAssignment && item.canSubmit) || canManageListItem(item,readOnly)) && <div className="staff-managed-controls">
              {onSubmitAssignment && item.canSubmit && <button className="secondary" onClick={() => onSubmitAssignment(item)}>Submit work</button>}
              {allowViewers && title === "Study Materials" && canManageListItem(item,readOnly) && <button type="button" className="icon-button material-viewers-button" aria-label={`View student opening status for ${item.title}`} disabled={mutationBusy} onClick={()=>setViewerMaterial(item)}><Eye size={20}/></button>}
              {onRename && canManageListItem(item,readOnly) && <button type="button" className="secondary" disabled={mutationBusy} onClick={() => { setRenameTarget(item); setRenameTitle(item.title); }}><Edit size={16} /> Edit Name</button>}
              {canManageListItem(item,readOnly) && <button type="button" className={personalAction === "restore" ? "secondary" : "icon-button danger-text"} aria-label={`${personalAction === "restore" ? "Restore" : personalAction === "hide" ? "Remove" : "Delete"} ${item.title}`} aria-description={personalAction === "hide" ? "Remove from My List" : undefined} disabled={mutationBusy} onClick={() => requestDelete([item.id])}>{personalAction === "restore" ? "Restore" : <Trash2 size={17} />}</button>}
            </div>}
          </div>
        ))}
        {filtered.length === 0 && <p className="empty-cell">Nothing here yet.</p>}
      </div>

      {viewerMaterial && <MaterialViewers key={viewerMaterial.id} material={viewerMaterial} onClose={()=>setViewerMaterial(null)}/>}
      {previewFile && <MaterialPreview key={previewFile.attachmentId} file={previewFile} recordMaterialOpen={discloseMaterialTracking} onClose={()=>setPreviewFile(null)}/>}
      {renameTarget && <div className="modal-backdrop"><form className="modal-card" onSubmit={renameMaterial}>
        <div className="modal-header"><h2>Edit Material Name</h2><button type="button" className="icon-button" disabled={mutationBusy} onClick={()=>setRenameTarget(null)} aria-label="Close"><X/></button></div>
        <label>Material title<input autoFocus value={renameTitle} maxLength={200} onChange={e=>setRenameTitle(e.target.value)} required disabled={mutationBusy}/></label>
        <div className="modal-actions"><button type="button" className="secondary" disabled={mutationBusy} onClick={()=>setRenameTarget(null)}>Cancel</button><button className="primary" disabled={mutationBusy || !renameTitle.trim()} type="submit">Save Name</button></div>
      </form></div>}
      {deleteTarget && <PasswordConfirmModal count={deleteTarget.ids.length} onCancel={() => setDeleteTarget(null)} onConfirm={confirmDelete} />}
    </section>
  );
}

// Group by authoritative batch ID, not the displayed year. Existing
// standalone classes do not have a parent ID, so group those by year.
 // eslint-disable-next-line react-refresh/only-export-components
export function groupStaffClassCatalog(classes) {
  const departments=new Map();
  for(const item of classes || []) {
    const deptKey=String(item.departmentCode || item.departmentName || "").trim();
    if(!deptKey || !item.id) continue;
    const deptLabel=item.departmentName && item.departmentName!==deptKey ? item.departmentName+" ("+deptKey+")" : deptKey;
    if(!departments.has(deptKey)) departments.set(deptKey,{key:deptKey,label:deptLabel,batches:new Map(),selectedCount:0});
    const department=departments.get(deptKey);
    const year=String(item.academicYear || "Year not listed");
    const batchKey=item.batchId ? "batch:"+item.batchId : "existing:"+year;
    const batchLabel=item.batchId ? String(item.batchLabel || year) : "Existing classes · "+year;
    if(!department.batches.has(batchKey)) department.batches.set(batchKey,{key:batchKey,label:batchLabel,classes:[],selectedCount:0});
    const batch=department.batches.get(batchKey);
    batch.classes.push(item);
    if(item.selected) { batch.selectedCount++;department.selectedCount++; }
  }
  return [...departments.values()].sort((a,b)=>a.label.localeCompare(b.label)).map(department=>{
    const raw=[...department.batches.values()];
    const batches=raw.map(batch=>({
      ...batch,
      label:raw.filter(other=>other.label===batch.label).length>1 ? batch.label+" · "+batch.key.slice(-8) : batch.label,
      classes:[...batch.classes].sort((a,b)=>String(a.className).localeCompare(String(b.className)) || String(a.classCode).localeCompare(String(b.classCode))),
    })).sort((a,b)=>a.label.localeCompare(b.label));
    return {...department,batches};
  });
}

export function ClassCatalog({onClose, onChanged, onAdded}) {
  const [catalog,setCatalog] = useState(null);
  const [department,setDepartment] = useState("");
  const [batch,setBatch] = useState("");
  const [search,setSearch] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [reload,setReload] = useState(0);
  const departments=groupStaffClassCatalog(catalog);
  const selectedDepartment=departments.find(item=>item.key===department);
  const selectedBatch=selectedDepartment?.batches.find(item=>item.key===batch);
  const visible=(selectedBatch?.classes || []).filter(c=>[c.className,c.classCode].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  useEffect(()=>{
    let cancelled=false;
    execute("staff.classes.catalog",{},true).then(result=>{if(!cancelled){setCatalog(result.classes);setError("");}})
      .catch(err=>{if(!cancelled)setError(err.message);});
    return ()=>{cancelled=true;};
  },[reload]);
  function refreshCatalog(){setError("");setCatalog(null);setReload(x=>x+1);}
  async function choose(item) {
    if(busy)return;
    if(item.selected && !window.confirm("Remove this class from My Classes? Its records will not be deleted."))return;
    setBusy(true);setError("");
    try{
      await execute(item.selected?"staff.classes.remove":"staff.classes.select",{classId:item.id},true);
      onChanged();
      if(!item.selected && onAdded){onAdded(item.id);return;}
      refreshCatalog();
    } catch(err){setError(err.message);} finally{setBusy(false);}
  }
  return <div className="modal-backdrop"><div className="modal-card">
    <div className="modal-header"><h2>Add Class</h2><button className="icon-button" disabled={busy} onClick={onClose}><X/></button></div>
    <p className="muted">Select a department, then a batch, then a class.</p>
    <div className="form-grid">
      <label>Department<select aria-label="Department" value={selectedDepartment?.key || ""} disabled={busy||!catalog} onChange={e=>{setDepartment(e.target.value);setBatch("");setSearch("");}}>
        <option value="">Select Department</option>{departments.map(d=><option key={d.key} value={d.key}>{d.label}{d.selectedCount ? " ("+d.selectedCount+" added)" : ""}</option>)}
      </select></label>
      <label>Batch<select aria-label="Batch" value={selectedBatch?.key || ""} disabled={busy||!selectedDepartment} onChange={e=>{setBatch(e.target.value);setSearch("");}}>
        <option value="">Select Batch</option>{(selectedDepartment?.batches || []).map(b=><option key={b.key} value={b.key}>{b.label}{b.selectedCount ? " ("+b.selectedCount+" added)" : ""}</option>)}
      </select></label>
    </div>
    <button className="secondary top-gap" disabled={busy} onClick={refreshCatalog}>Refresh Classes</button>
    {error && <p role="alert">{error}</p>}
    {!catalog && !error && <p role="status">Loading classes...</p>}
    {catalog?.length===0 && <p className="muted">No active admin-created classes found. Ask Admin to create a class in a batch, then refresh.</p>}
    {selectedBatch && <>
      <div className="search-box top-gap" style={{minWidth:0,maxWidth:"100%"}}><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search classes in this batch"/></div>
      <div className="managed-list" style={{maxHeight:"36vh",overflowY:"auto"}}>{visible.map(c=><div className="managed-item" key={c.id}>
        <div className="managed-item-icon"><School size={22}/></div><div className="managed-item-body"><strong>{c.className}</strong><p>{c.classCode}{c.selected ? " · Added to My Classes" : ""}</p></div>
        <button className={c.selected?"secondary":"primary"} disabled={busy || Boolean(onAdded && c.selected)} onClick={()=>choose(c)}>{c.selected?(onAdded?"Added":"Remove"):"Add"}</button>
      </div>)}</div>
      {!visible.length && <p className="muted">No matching classes in this batch.</p>}
    </>}
    {catalog?.length>0 && !selectedBatch && <p className="muted top-gap">Choose a department and batch to view available classes.</p>}
  </div></div>;
}

export function SubjectCatalog({classId,onClose,onChosen}) {
  const [catalog,setCatalog]=useState(null);
  const [search,setSearch]=useState("");
  const [creating,setCreating]=useState(false);
  const [name,setName]=useState("");
  const [code,setCode]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [reload,setReload]=useState(0);
  useEffect(()=>{
    let cancelled=false;
    execute("staff.subjects.catalog",{classId},true).then(result=>{if(!cancelled){setCatalog(result.subjects);setError("");}})
      .catch(err=>{if(!cancelled)setError(err.message);});
    return()=>{cancelled=true;};
  },[classId,reload]);
  async function select(subject) {
    if(busy)return;
    setBusy(true);setError("");
    try {
      if(!subject.selected)await execute("staff.subjects.select",{classId,subjectId:subject.id},true);
      onChosen(subject.id);
    }catch(err){setError(err.message);}finally{setBusy(false);}
  }
  async function create(e) {
    e.preventDefault();
    if(busy||!name.trim()||!code.trim())return;
    setBusy(true);setError("");
    try {
      const result=await execute("staff.subjects.create",{classId,subjectName:name.trim(),subjectCode:code.trim()},true);
      const id=result.subject?.id || result.subject?.$id || result.subjectId;
      if(!id)throw new Error("Subject saved; reopen the subject list to select it.");
      onChosen(id);
    }catch(err){setError(err.message);}finally{setBusy(false);}
  }
  const searchTerm=search.trim();
  const filtered=(catalog||[]).filter(s=>[s.name,s.code].join(" ").toLowerCase().includes(searchTerm.toLowerCase()));
  function beginCreate() { setCreating(true);setName(searchTerm); }
  return <div className="modal-backdrop"><div className="modal-card">
    <div className="modal-header"><h2>Select Subject</h2><button className="icon-button" disabled={busy} onClick={onClose}><X/></button></div>
    <div className="search-box" style={{minWidth:0,maxWidth:"100%"}}><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search subject name or code" aria-label="Search subject name or code"/></div>
    <button className="primary top-gap" disabled={busy||!catalog} onClick={beginCreate}><Plus size={17}/> Add Subject</button>
    {!catalog && !error && <p role="status">Loading subjects...</p>}
    {error && <p role="alert">{error} <button className="secondary" disabled={busy} onClick={()=>{setError("");setReload(x=>x+1);}}>Retry</button></p>}
    {creating && <form className="top-gap" onSubmit={create}><div className="form-grid"><label>Subject Name<input required maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label><label>Subject Code<input required maxLength={30} value={code} onChange={e=>setCode(e.target.value)}/></label></div><button className="primary top-gap" disabled={busy}><Save size={17}/> Save Shared Subject</button></form>}
    {catalog && !filtered.length && <div className="top-gap"><p className="muted">No matching subject found.</p>
      {searchTerm && !creating && <button className="secondary" disabled={busy} onClick={beginCreate} style={{maxWidth:"100%",whiteSpace:"normal",overflowWrap:"anywhere"}}><Plus size={17}/> Add “{searchTerm}”</button>}
    </div>}
    <div className="managed-list" style={{maxHeight:"36vh",overflowY:"auto"}}>{filtered.map(s=><div className="managed-item" key={s.id}><div className="managed-item-icon"><BookOpen size={22}/></div><div className="managed-item-body"><strong>{s.name}</strong><p>{s.code}</p></div><button className="primary" disabled={busy} onClick={()=>select(s)}>Choose</button></div>)}</div>
  </div></div>;
}

async function downloadAttendanceReport(classId, className) {
  const report=await execute("staff.attendance.export",{classId},true);
  const heading=["Student Name","Roll Number",...report.subjects.map(s=>s.subjectName+" ("+s.subjectCode+")"),"Overall Attendance"];
  const percentage=value=>value===null||value===undefined?null:{t:"n",v:value/100,z:"0%"};
  const rows=report.rows.map(row=>[String(row.studentName||""),String(row.rollNumber||""),...report.subjects.map(s=>percentage(row.subjectStats.find(x=>x.subjectId===s.subjectId)?.percentage)),percentage(row.overall.percentage)]);
  const worksheet=XLSX.utils.aoa_to_sheet([heading,...rows]);
  worksheet["!cols"]=heading.map(title=>({wch:Math.max(16,title.length+4)}));
  const workbook=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook,worksheet,"Attendance");
  XLSX.writeFile(workbook,"Attendance-"+String(className||classId).replace(/[^\w.-]+/g,"-")+".xlsx");
}


export function StaffAttendance({ classes, onChanged }) {
  const [classId, setClassId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [records, setRecords] = useState([]);
  const [changes, setChanges] = useState({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const selected = classes.find(item => item.id === classId);
  const [search, setSearch] = useState("");
  const [saved, setSaved] = useState(false);
  const [subjectPicker, setSubjectPicker] = useState(false);
  const [classCatalogOpen, setClassCatalogOpen] = useState(false);
  const [classGuide, setClassGuide] = useState("");
  const classSelectRef = useRef(null);
  const visible = (selected?.students || []).filter(s => (s.name + " " + s.roll).toLowerCase().includes(search.toLowerCase()));
  useEffect(() => {
    let cancelled = false;
    if (!classId || !subjectId) return;
    execute("staff.attendance.get", { classId, subjectId, date }, true)
      .then(result => { if (!cancelled) { setRecords(result.records); setError(""); } })
      .catch(err => { if (!cancelled) { setRecords([]); setError(err.message); } });
    return () => { cancelled = true; };
  }, [classId, subjectId, date]);
  function reset() { setRecords([]); setChanges({}); setSaved(false); }
  function openSubjectPicker() {
    if (selected) { setClassGuide(""); setSubjectPicker(true); return; }
    if (!classes.length) { setClassGuide("Add a class before choosing a subject."); setClassCatalogOpen(true); return; }
    setClassGuide("Select a class first, then choose or add a subject.");
    const select = classSelectRef.current;
    select?.focus();
    try { select?.showPicker?.(); } catch { /* Native picker is not supported in every browser. */ }
  }
  async function saveAttendance() {
    if (saving || !Object.keys(changes).length) return;
    setSaving(true);
    try {
      const capability = await execute("staff.attendance.capabilities", {}, true);
      if (capability.version !== "class-attendance-v1") throw new Error("The updated attendance API is not active.");
      await execute("staff.attendance.save", { classId, subjectId, date,
        entries: Object.entries(changes).map(([studentId, status]) => ({ studentId, status }))
      }, true);
      const data = await execute("staff.attendance.get", { classId, subjectId, date }, true);
      setRecords(data.records); setChanges({});
      setSaved(true);
    } catch (err) { setError("Attendance not saved: " + err.message); }
    finally { setSaving(false); }
  }
  return <section className="panel">
    <div className="panel-header"><div><h2>Attendance</h2><p className="muted">Mark and manage attendance for your assigned classes.</p></div></div>
    <div className="filter-row">
      <label>Class<select disabled={saving} ref={classSelectRef} value={classId} onChange={e => { setClassId(e.target.value); setSubjectId(""); setClassGuide(""); reset(); }}><option value="">Select class</option>{classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>Subject<select disabled={saving} value={subjectId} onChange={e => { setSubjectId(e.target.value); reset(); }}><option value="">Select subject</option>{(selected?.subjectRows || []).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <button className="secondary" disabled={saving} onClick={openSubjectPicker}><Plus size={17}/> Search / Add Subject</button>
      {classCatalogOpen && <ClassCatalog onClose={()=>setClassCatalogOpen(false)} onChanged={onChanged} onAdded={id=>{
        setClassId(id);setSubjectId("");reset();setClassGuide("");setClassCatalogOpen(false);setSubjectPicker(true);
      }}/>}
      {subjectPicker && selected && <SubjectCatalog classId={selected.id} onClose={()=>setSubjectPicker(false)} onChosen={id=>{setSubjectId(id);reset();setSubjectPicker(false);onChanged();}}/>}
            <label>Date<input disabled={saving} type="date" value={date} onChange={e => { setDate(e.target.value); reset(); }} /></label>
      <div className="search-box"><Search size={17} /><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search student" /></div>
    </div>
    {!selected && <p role="status" className="muted">{classGuide || (classes.length ? "Select a class before choosing or adding a subject." : "No classes selected yet. Use Search / Add Subject to add a class first.")}</p>}
    {error && <p role="alert">{error}</p>}
    <div className="table-wrap"><table><thead><tr><th>Student</th><th>Student ID</th><th>Attendance</th></tr></thead>
      <tbody>{visible.map(student => <tr key={student.id}>
      <td>{student.name}</td><td>{student.roll}</td><td><select disabled={!subjectId || saving}
      value={changes[student.id] || records.find(record => record.student_id === student.id)?.attendance_status || ""}
      onChange={e => { setChanges(old => ({...old,[student.id]:e.target.value})); setSaved(false); }}>
      <option disabled value="">Not marked</option><option value="present">Present</option><option value="absent">Absent</option><option value="late">Late</option><option value="excused">Excused</option>
      </select></td></tr>)}</tbody>
    </table></div>
    <button className="primary top-gap" disabled={saving || !subjectId || !Object.keys(changes).length} onClick={saveAttendance}><Save size={17} /> Save Attendance</button>
    {saved && <p className="muted small-text">Attendance saved for {selected?.name} on {date}.</p>}
  </section>;
}
function StaffClasses({ classes, onChanged }) {
  const [selectedClassId, setSelectedClassId] = useState(null);
  const selectedClass = classes.find(c=>c.id===selectedClassId);
  const [catalogOpen,setCatalogOpen] = useState(false);
  const [removingId,setRemovingId] = useState(null);
  const [removeError,setRemoveError] = useState("");
  async function removeOwnClass(item) {
    if(removingId || !window.confirm("Remove this class from My Classes? Its records will not be deleted.")) return;
    setRemovingId(item.id);setRemoveError("");
    try { await execute("staff.classes.remove",{classId:item.id},true);onChanged(); }
    catch(err){setRemoveError(err.message);}finally{setRemovingId(null);}
  }
  const [exportBusy,setExportBusy] = useState(false);
  const [exportError,setExportError] = useState("");
  async function exportClass() {
    if (!selectedClass || exportBusy) return;
    setExportBusy(true);setExportError("");
    try { await downloadAttendanceReport(selectedClass.id,selectedClass.name); }
    catch(err){setExportError(err.message);} finally{setExportBusy(false);}
  }
  const [search, setSearch] = useState("");

  const filteredClasses = classes.filter(c => `${c.name} ${c.department} ${c.batch}`.toLowerCase().includes(search.toLowerCase()));

  if (selectedClass) {
    return (
      <section className="panel">
        <div className="panel-header">
          <div><h2>Class {selectedClass.name}</h2><p className="muted">{selectedClass.department} · {selectedClass.batch}</p></div>
          <button className="secondary" onClick={() => setSelectedClassId(null)}>Back to My Classes</button>
          <button className="primary" disabled={exportBusy} onClick={exportClass}><Download size={17}/>{exportBusy?"Exporting...":"Export Attendance"}</button>
        </div>
        {exportError && <p role="alert">{exportError}</p>}
        <h3>Subjects</h3>
        <div className="managed-list" role="list">
          {selectedClass.subjects.map(subject => (
            <div className="managed-item" role="listitem" key={subject}>
              <div className="managed-item-icon"><BookOpen size={22}/></div>
              <div className="managed-item-body"><strong>{subject}</strong></div>
            </div>
          ))}
          {!selectedClass.subjects.length && <p className="muted">No assigned subjects.</p>}
        </div>
        <div className="section-heading"><h2>Students ({selectedClass.students.length})</h2></div>
        <div className="table-wrap">
          <table><thead><tr><th>Name</th><th>Roll Number</th><th>Email</th><th>Phone</th></tr></thead>
            <tbody>{selectedClass.students.map(student => <tr key={student.roll}><td>{student.name}</td><td>{student.roll}</td><td>{student.email}</td><td>{student.phone}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
    );
  }

  return (
    <section className="panel">
      <div className="panel-header"><div><h2>My Classes</h2><p className="muted">Add or remove classes and view their students.</p></div><button className="primary" onClick={()=>setCatalogOpen(true)}><Plus size={17}/> Add Class</button></div>
      {catalogOpen && <ClassCatalog onClose={()=>setCatalogOpen(false)} onChanged={onChanged}/>}
      {!classes.length && <p className="muted">No classes selected. Use Add Class to choose one.</p>}
      {removeError && <p role="alert">{removeError}</p>}
      <div className="search-box"><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search classes..." /></div>
      <div className="module-grid">
        {filteredClasses.map(c => (
          <div key={c.id} style={{position:"relative"}}>
          <button className="module-card" style={{width:"100%",height:"100%"}} onClick={() => {setSelectedClassId(c.id);setExportError("");}}>
            <div className="module-icon"><School size={25} /></div>
            <h3>Class {c.name}</h3>
            <p>{c.department}</p>
            <p>{c.batch}</p>
            <p>{c.students.length} Students · {c.subjects.length} Subjects</p>
          </button>
          <details style={{position:"absolute",top:8,right:8,zIndex:2}}>
            <summary className="icon-button" aria-label={"Options for "+c.name} title="Class options" style={{listStyle:"none"}}><EllipsisVertical size={20}/></summary>
            <button className="secondary" style={{position:"absolute",right:0,whiteSpace:"nowrap"}} disabled={Boolean(removingId)} onClick={()=>removeOwnClass(c)}>{removingId===c.id?"Removing...":"Remove class"}</button>
          </details>
          </div>
        ))}
      </div>
    </section>
  );
}

function StaffStudents({ classes }) {
  const [className, setClassName] = useState("All");
  const [search, setSearch] = useState("");
  const students = classes.flatMap(c => c.students.map(s => ({ ...s, className: c.name })));
  const filtered = students.filter(s => (className === "All" || s.className === className) &&
    (s.name + " " + s.roll).toLowerCase().includes(search.toLowerCase()));
  return (
    <section className="panel">
      <div className="panel-header"><div><h2>Students</h2><p className="muted">Read-only student details for your assigned classes.</p></div></div>
      <div className="filter-row">
        <label>Class<select value={className} onChange={e => setClassName(e.target.value)}><option>All</option>{classes.map(c => <option key={c.id}>{c.name}</option>)}</select></label>
        <div className="search-box"><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search student" /></div>
      </div>
      <div className="table-wrap"><table><thead><tr><th>Name</th><th>Roll</th><th>Class</th><th>Email</th><th>Phone</th><th>Actions</th></tr></thead>
        <tbody>{filtered.map(s => <tr key={s.id}><td>{s.name}</td><td>{s.roll}</td><td>{s.className}</td><td>{s.email}</td><td>{s.phone}</td><td><button className="icon-button" disabled title="Student details are view-only"><Edit size={17}/></button></td></tr>)}</tbody>
      </table></div>
      {!filtered.length && <p className="muted">No students in your assigned classes.</p>}
    </section>
  );
}
function StaffTimetable() {
  return <section className="panel"><h2>Timetable</h2><p className="muted">Your teaching timetable overview.</p>
    <div className="table-wrap"><table><thead><tr><th>Day</th><th>9:00–10:00</th><th>10:00–11:00</th><th>11:15–12:15</th></tr></thead>
      <tbody><tr><td colSpan={4}>No timetable records configured.</td></tr></tbody>
    </table></div>
  </section>;
}
// The private unread badge is scoped to the signed-in workspace. Only
// authenticated server totals can change it; feed listing never marks read.
function useComplaintUnread(active) {
  const [count,setCount]=useState(null);
  const request=useRef(0);
  const refresh=useCallback(()=>{
    const current=++request.current;
    fetchComplaintUnreadCount(execute).then(value=>{
      if(current===request.current)setCount(value);
    }).catch(()=>{
      if(current===request.current)setCount(null);
    });
  },[]);
  const invalidate=useCallback(()=>{request.current++;},[]);
  useEffect(()=>{
    if(active==="Home"||active==="Complaint Box")refresh();
    return invalidate;
  },[active,refresh,invalidate]);
  return {count,refresh};
}
export function ComplaintUnreadBadge({count}){
  return count>0?<span className="notification-count" aria-label={count+" unread complaints"}>{count}</span>:null;
}
function StaffWorkspace({ userId, onSignOut }) {
  const [active, setActive] = useState("Home");
  const complaintUnread=useComplaintUnread(active);
  const notificationPage = useRef(false);
  const [classes, setClasses] = useState([]);
  const [lists, setLists] = useState({ Notifications: [], "Study Materials": [], Notices: [], Assignments: [] });
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      execute("staff.classes.list", {}, true), execute("staff.assignments.list", {}, true),
      execute("staff.notices.list", {}, true), execute("staff.materials.list", {}, true), execute("notifications.list", {}, true)
    ]).then(async ([classData, assignmentData, noticeData, materialData, notificationData]) => {
      if (cancelled) return;
      const assigned = classData.classes.map(c => ({
        id: c.id, name: c.className, department: c.departmentName, batch: c.academicYear,
        subjects: c.subjects.map(s => s.name), subjectRows: c.subjects,
        students: c.students.map(s => ({ id: s.id, name: s.fullName, roll: s.rollNumber, email: s.email, phone: s.phone }))
      }));
      const mapItem = (row, text) => ({
        id: row.$id, title: row.title, description: text || "",
        date: row.due_date ? new Date(row.due_date).toLocaleDateString() : new Date(row.$createdAt).toLocaleDateString(),
        className: assigned.find(c => c.id === row.class_id)?.name || "",
        subject: assigned.flatMap(c => c.subjectRows).find(s => s.id === row.subject_id)?.name || "",
        files: (row.attachments || []).map(f => ({name: f.file_name, size: f.file_size, fileId: f.file_id, attachmentId: f.$id}))
      });
      const notificationRows=notificationPage.current?await readVisibleNotifications(notificationData.notifications,execute):notificationData.notifications;
      if(cancelled)return;
      setClasses(assigned);
      setLists({
        Assignments: assignmentData.assignments.map(row => mapItem(row, row.description)),
        Notices: noticeData.notices.map(row => ({...mapItem(row, row.content), ...staffNoticeInfo(row)})),
        "Study Materials": materialData.materials.map(row => mapItem(row, row.description)),
        Notifications: notificationRows.map(row => ({...mapItem(row,row.message),is_read:row.is_read}))
      });
      setLoadError(""); setLoading(false);
    }).catch(error => { if (!cancelled) { setLoadError(error.message); setLoading(false); } });
    return () => { cancelled = true; };
  }, [reload]);

  function refreshStaff() { setLoading(true); setReload(value => value + 1); }

  async function publishAssignment(values) {
    const {prepared, onProgress, ...body} = values;
    const {assignment} = await execute("staff.assignments.save", {...body, dueDate: new Date(body.dueDate).toISOString()}, true);
    const attachments=await attachPrivateFiles("assignment", assignment.$id, prepared,onProgress);
    refreshStaff();
    return {attachmentCount:attachments.length};
  }

  async function publishNotice(values) {
    const {notice} = await execute("staff.notices.save", { title: values.title, content: values.description || values.title, audience: "class", classId: values.classId }, true);
    const attachments=await attachPrivateFiles("notice", notice.$id, values.prepared,values.onProgress);
    refreshStaff();
    return {attachmentCount:attachments.length};
  }

  async function publishMaterial(values) {
    if (!values.prepared.length) throw new Error("Select an attachment.");
    const {material} = await execute("staff.materials.create", {title:values.title,description:values.description,classId:values.classId,subjectId:values.subjectId}, true);
    const attachments=await attachPrivateFiles("study_material", material.$id, values.prepared,values.onProgress);
    refreshStaff();
    return {attachmentCount:attachments.length};
  }
  const quickTiles = [
    ["My Classes", School],
    ["Assignments", FileText],
    ["Study Materials", BookOpen],
    ["Notices", Megaphone],
    ["Attendance", ClipboardCheck],
    ["Notifications", Bell],
    ["Complaint Box", MessageSquare],
    ["Settings", Settings]
  ];

  const openPage = useWorkspaceHistory("staff", [...quickTiles.map(([name])=>name),"Timetable","Students","AI Assistant"], page => {
    setActive(page);
    window.scrollTo?.({ top: 0, behavior: "smooth" });
    notificationPage.current=page==="Notifications";
    if(page==="Home"||page==="Notifications") refreshStaff();
  });

  async function deleteStaffItems(section,action,ids) {
    let result;
    try { result=await execute(action,{ids},true); }
    catch(error) { if(error?.code!=="MUTATION_CANCELLED") {refreshStaff(); throw new Error(error.message+" The list is refreshing; check which items remain before retrying.",{cause:error});} throw error; }
    if(result?.deletedCount!==ids.length) {refreshStaff();throw new Error("Not all selected items were confirmed deleted. Review refreshed list before retrying.");}
    setLists(old=>({...old,[section]:old[section].filter(item=>!ids.includes(item.id))}));
  }

  const pageContent = {
    "My Classes": <StaffClasses classes={classes} onChanged={refreshStaff} />,
    "Attendance": <StaffAttendance classes={classes} onChanged={refreshStaff} />,
    "Timetable": <StaffTimetable />,
    "Students": <StaffStudents classes={classes} />,

    "Assignments": (
      <StaffListManager
        title="Assignments"
        description="Create and manage assignments for your classes. Attach supporting media and documents."
        items={lists.Assignments}
        classes={classes} onPublish={publishAssignment}
        onDelete={ids=>deleteStaffItems("Assignments","staff.assignments.delete",ids)}
        setItems={items => setLists(old => ({ ...old, Assignments: items }))}
        allowClass
        allowUpload
      />
    ),

    "Notices": (
      <StaffListManager
        title="Notices"
        description="Read Admin notices and publish notices with attachments for your classes."
        items={lists.Notices}
        classes={classes} onPublish={publishNotice}
        onDelete={ids=>deleteStaffItems("Notices","staff.notices.delete",ids)}
        setItems={items => setLists(old => ({ ...old, Notices: items }))}
        allowClass
        allowUpload
      />
    ),

    "Study Materials": (
      <StaffListManager
        title="Study Materials"
        description="Upload and manage learning resources."
        items={lists["Study Materials"]}
        allowViewers
        allowPreview
        classes={classes} onPublish={publishMaterial}
        onRename={async (id,title) => {
          const {material}=await execute("staff.materials.rename",{id,title},true);
          if(material?.$id!==id || material?.title!==title) throw new Error("The server did not confirm the new title.");
          setLists(old=>({...old,"Study Materials":old["Study Materials"].map(item=>item.id===id?{...item,title:material.title}:item)}));
        }}
        onDelete={async ids => {
          let result; try { result=await execute("staff.materials.delete",{ids},true); } catch(error) { if(error?.code!=="MUTATION_CANCELLED") refreshStaff(); throw error; }
          if(result?.deletedCount!==ids.length) { refreshStaff(); throw new Error("Not all selected materials were confirmed deleted."); }
          setLists(old=>({...old,"Study Materials":old["Study Materials"].filter(item=>!ids.includes(item.id))}));
        }}
        setItems={items => setLists(old => ({ ...old, "Study Materials": items }))}
        allowClass
        allowUpload
      />
    ),

    "Notifications": (
      <StaffListManager
        title="Notifications"
        description="Select notifications and delete them after password confirmation."
        items={lists.Notifications}
        allowAdd={false}
        onDelete={async ids => {
          try {
            const result=await deleteNotificationBatches(ids);
            if(result?.deletedCount!==ids.length) throw new Error("The server did not confirm the entire selection. Review the refreshed inbox before retrying.");
            setLists(old=>({...old,Notifications:old.Notifications.filter(item=>!ids.includes(item.id))}));
          } catch(error) { if(error?.code!=="MUTATION_CANCELLED") refreshStaff(); throw error; }
        }}
        setItems={items => setLists(old => ({ ...old, Notifications: items }))}
      />
    ),

    "AI Assistant": <section className="panel ai-panel"><div className="ai-heading"><Bot size={30} /><div><h2>EduTrack AI Assistant</h2><p className="muted">Your academic assistant</p></div></div><div className="ai-message"><Bot size={22} /><p>Hello! I’m the EduTrack AI Assistant. AI integration is not connected yet. Once your backend AI service is connected, you can ask academic and college-related questions here.</p></div><div className="ai-input"><input disabled placeholder="AI assistant integration is not connected yet" /><button className="primary" disabled><Plus size={17} /></button></div></section>,
    "Complaint Box": <ComplaintBox role="Staff" onUnreadChanged={complaintUnread.refresh} />,
    "Settings": <SettingsPage role="Staff" userId={userId} onSignOut={onSignOut} resetMode />
  };

  return (
    <div className="student-layout">
      <Header title="Staff Workspace" userId={userId} onSignOut={onSignOut} />
      <main className="student-main">
        {loading && <p role="status">Loading your assigned classes and records...</p>}
        {loadError && <p role="alert">{loadError} <button className="secondary" onClick={refreshStaff}>Retry</button></p>}
        {active === "Home" && <>
          <section className="welcome-banner">
            <div><span className="eyebrow">STAFF WORKSPACE</span><h1>Hello, Staff!</h1><p>Manage your classes and academic activities.</p></div>
            <GraduationCap size={70} />
          </section>

          <section className="deadline-banner">
            <div><Clock size={23} /><div><strong>Upcoming Assignment</strong><p>{lists.Assignments[0] ? lists.Assignments[0].title + " - " + lists.Assignments[0].date : "No assignments found."}</p></div></div>
            <button onClick={() => openPage("Assignments")}>View</button>
          </section>

          <div className="section-heading"><h2>Quick Access</h2></div>
          <div className="student-tile-grid">
            {quickTiles.map(([name, IconComponent]) => (
              <button className="student-tile" key={name} onClick={() => openPage(name)}>
                <div className="module-icon"><IconComponent size={26} />{name==="Notifications"&&unreadCount(lists.Notifications)>0&&<span className="notification-count" aria-label={unreadCount(lists.Notifications)+" notifications"}>{unreadCount(lists.Notifications)}</span>}{name==="Complaint Box"&&<ComplaintUnreadBadge count={complaintUnread.count}/>}</div>
                <strong>{name}</strong><span>Open section</span>
              </button>
            ))}
          </div>
        </>}

        {active !== "Home" && (
          <>
            <div className="section-heading">
              <button className="secondary" onClick={() => openPage("Home")}>← Back to Home</button>
            </div>
            {pageContent[active]}
          </>
        )}
      </main>
    </div>
  );
}

// eslint-disable-next-line no-unused-vars
function GenericModule({ active, students, setStudents, staff, setStaff, departments, setDepartments, classes, setClasses }) {
  if (active === "Students") return <StudentManagement students={students} setStudents={setStudents} />;

  if (active === "Staff") {
    return <DataTable title="Staff Management" rows={staff} columns={[{ key: "name", label: "Name" }, { key: "staffId", label: "Staff ID" }, { key: "department", label: "Department" }, { key: "email", label: "Email" }]}
      onAdd={() => {
        const name = prompt("Staff name"); if (!name) return;
        const staffId = prompt("Staff ID"); if (!staffId) return;
        setStaff(old => [...old, { id: Date.now(), name, staffId, department: "CSE", email: "" }]);
      }}
      onDelete={row => { if (confirm(`Delete ${row.name}?`)) setStaff(old => old.filter(s => s.id !== row.id)); }} />;
  }

  if (active === "Departments") return <DataTable title="Department Management" rows={departments} columns={[{ key: "name", label: "Department" }, { key: "code", label: "Code" }, { key: "hod", label: "HOD" }]}
    onAdd={() => { const code = prompt("Department code"); if (!code) return; const name = prompt("Department name") || code; setDepartments(old => [...old, { id: Date.now(), name, code, hod: "Not assigned" }]); }}
    onDelete={row => setDepartments(old => old.filter(d => d.id !== row.id))} />;

  if (active === "HODs") return <DataTable title="Department Heads" rows={departments} columns={[{ key: "code", label: "Department" }, { key: "name", label: "Department Name" }, { key: "hod", label: "HOD" }]}
    onEdit={row => { const hod = prompt("Enter HOD name", row.hod); if (hod !== null) setDepartments(old => old.map(d => d.id === row.id ? { ...d, hod } : d)); }} />;

  if (active === "Classes") return <DataTable title="Class Management" rows={classes} columns={[{ key: "name", label: "Class" }, { key: "department", label: "Department" }, { key: "batch", label: "Batch" }, { key: "subjects", label: "Subjects" }, { key: "students", label: "Students" }]}
    onAdd={() => { const name = prompt("Class name"); if (name) setClasses(old => [...old, { id: Date.now(), name, department: "CSE", batch: "2025", subjects: "To be assigned", students: 0 }]); }}
    onDelete={row => setClasses(old => old.filter(c => c.id !== row.id))} />;

  if (active === "Timetables") return <StaffTimetable />;

  if (active === "Notices") return <section className="panel"><h2>College Notices</h2><p className="muted">College-wide notices are managed here.</p></section>;

  if (active === "Access Logs") return <section className="panel"><h2>Access Logs</h2><p className="muted">Login and account activity will appear here when authentication logging is connected.</p><div className="empty-state"><ClipboardCheck size={38} /><p>No access logs available.</p></div></section>;

  if (active === "AI Assistant") return <section className="panel ai-panel"><div className="ai-heading"><div className="module-icon"><Bot size={30} /></div><div><h2>EduTrack AI Assistant</h2><p className="muted">Your academic assistant</p></div></div><div className="ai-message"><Bot size={22} /><p>Hello! I’m the EduTrack AI Assistant. AI integration is not connected yet.</p></div></section>;

  return <section className="panel"><h2>{active}</h2><p className="muted">This section is not configured yet.</p></section>;
}

function StudentWorkspace({ userId, onSignOut }) {
  const [active, setActive] = useState("Home");
  const complaintUnread=useComplaintUnread(active);
  const [attendanceDate, setAttendanceDate] = useState(new Date().toISOString().slice(0, 10));
  const [lists, setLists] = useState({ Assignments: [], "Study Materials": [], Notifications: [], Notices: [] });
  const [hiddenContent,setHiddenContent]=useState(null);
  const [showHidden,setShowHidden]=useState(false);
  const [attendance, setAttendance] = useState({ records: [], subjectStats: [] });
  const [summary, setSummary] = useState({});
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const submitting = useRef(false);
  const notificationPage = useRef(false);
  useEffect(() => {
    let cancelled = false;
    const mapItem = (row, description, extra = {}) => ({
      id: row.$id, title: row.title, description: description || "",
      date: row.due_date ? new Date(row.due_date).toLocaleDateString() : new Date(row.$createdAt).toLocaleDateString(),
      subject: row.subjectName || "", files: (row.attachments || []).map(file => ({
        name: file.file_name, size: file.file_size, fileId: file.file_id, attachmentId: file.$id
      })), ...extra
    });
    Promise.all([
      execute("student.dashboard", {}, true),
      execute("student.attendance.get", {}, true),
      execute("student.assignments.list", {}, true),
      execute("student.materials.list", {}, true),
      execute("student.notices.list", {}, true),
      execute("notifications.list", {}, true),
      execute("student.content.hidden.list",{},true).catch(()=>null)
    ]).then(async ([dashboard, attendanceData, assignments, materials, notices, notifications, visibility]) => {
      if (cancelled) return;
      const notificationRows=notificationPage.current?await readVisibleNotifications(notifications.notifications,execute):notifications.notifications;
      if(cancelled)return;
      setSummary(dashboard.summary);
      setAttendance(attendanceData);
      setHiddenContent(Array.isArray(visibility?.hidden)?visibility.hidden:null);
      setLists({
        Assignments: [
          ...assignments.pending.map(row => mapItem(row, row.description, { canSubmit: true })),
          ...assignments.submitted.map(row => mapItem(row, (row.description || "") + " (Submitted)")),
          ...assignments.graded.map(row => mapItem(row, (row.description || "") + " (Graded)"))
        ],
        "Study Materials": materials.materials.map(row => mapItem(row, row.description)),
        Notices: notices.notices.map(row => mapItem(row, row.content)),
        Notifications: notificationRows.map(row => ({...mapItem(row,row.message),is_read:row.is_read}))
      });
      setLoadError(""); setLoading(false);
    }).catch(error => { if (!cancelled) { setLoadError(error.message); setLoading(false); } });
    return () => { cancelled = true; };
  }, [reload]);

  function refreshStudent() {
    setLoading(true);
    setReload(value => value + 1);
  }

  async function submitAssignment(item) {
    if (submitting.current) return;
    const text = window.prompt("Enter your assignment submission text");
    if (!text?.trim()) return;
    submitting.current = true;
    try {
      await execute("student.assignments.submit", { assignmentId: item.id, submissionText: text.trim() }, true);
      refreshStudent();
      alert("Assignment submitted.");
    } catch (error) { alert("Could not submit assignment: " + error.message); }
    finally { submitting.current = false; }
  }
  const tiles = [
    ["Attendance", ClipboardCheck],
    ["Assignments", FileText],
    ["Study Materials", BookOpen],
    ["Notifications", Bell],
    ["Notices", Megaphone],
    ["Complaint Box", MessageSquare],
    ["AI Assistant", Bot],
    ["Settings", Settings]
  ];

  const overallAttendance = attendance.subjectStats.map(row => ({
    subject: row.subjectName, subjectId: row.subjectId, present: row.present,
    total: row.total, percentage: row.percentage
  }));
  const selectedDateRecords = attendance.subjectStats.map(subject => {
    const record = attendance.records.find(row => row.subject_id === subject.subjectId &&
      String(row.attendance_date).slice(0, 10) === attendanceDate);
    const status = record?.attendance_status;
    return { subject: subject.subjectName, status: status ? status[0].toUpperCase() + status.slice(1) : "Not Marked" };
  });
  const openPage = useWorkspaceHistory("student",tiles.map(([name])=>name), page=>{
    setActive(page); setShowHidden(false);
    window.scrollTo?.({ top: 0, behavior: "smooth" });
    notificationPage.current=page==="Notifications";
    if (page === "Home" || page === "Notifications" || ["Assignments","Study Materials","Notices"].includes(page)) refreshStudent();
  });
  const entityType={"Assignments":"assignment","Study Materials":"study_material","Notices":"notice"}[active];
  const hiddenIds=new Set((hiddenContent||[]).filter(item=>item.entityType===entityType).map(item=>item.id));
  const displayItems = entityType&&hiddenContent ? (lists[active]||[]).filter(item=>hiddenIds.has(item.id)===showHidden) : lists[active];
  async function changeContentVisibility(ids) {
    const hidden=!showHidden;
    try {
      const result=await execute("student.content.visibility",{entityType,ids,hidden},true);
      if(result?.updatedCount!==ids.length || result.hidden!==hidden || result.entityType!==entityType || !Array.isArray(result.ids) || ids.some(id=>!result.ids.includes(id))) throw new Error("The server did not confirm the entire selection.");
      setHiddenContent(old=>{const next=(old||[]).filter(item=>item.entityType!==entityType||!ids.includes(item.id)); return hidden?[...next,...ids.map(id=>({entityType,id}))]:next;});
    }catch(error){if(error?.code!=="MUTATION_CANCELLED")refreshStudent();throw error;}
  }

  return (
    <div className="student-layout">
      <Header title="Student Workspace" userId={userId} onSignOut={onSignOut} />

      <main className="student-main">
        {loading && <p role="status">Loading your academic records...</p>}
        {loadError && <p role="alert">{loadError} <button className="secondary" onClick={refreshStudent}>Retry</button></p>}
        {active === "Home" && <>
          <section className="welcome-banner">
            <div>
              <span className="eyebrow">STUDENT WORKSPACE</span>
              <h1>Welcome back!</h1>
              <p>Here’s what’s happening with your academics.</p>
            </div>
            <GraduationCap size={70} />
          </section>

          <section className="deadline-banner">
            <div>
              <Clock size={23} />
              <div>
                <strong>Upcoming Deadline</strong>
                <p>{summary.upcomingAssignment ? summary.upcomingAssignment.title + " - " + new Date(summary.upcomingAssignment.due_date).toLocaleDateString() : "No pending assignment deadline."}</p>
              </div>
            </div>
            <button onClick={() => openPage("Assignments")}>View</button>
          </section>

          <div className="section-heading"><h2>Quick Access</h2></div>

          <div className="student-tile-grid">
            {tiles.map(([name, IconComponent]) => (
              <button className="student-tile" key={name} onClick={() => openPage(name)}>
                <div className="module-icon"><IconComponent size={26} />{name==="Notifications"&&unreadCount(lists.Notifications)>0&&<span className="notification-count" aria-label={unreadCount(lists.Notifications)+" notifications"}>{unreadCount(lists.Notifications)}</span>}{name==="Complaint Box"&&<ComplaintUnreadBadge count={complaintUnread.count}/>}</div>
                <strong>{name}</strong>
                <span>Open section</span>
              </button>
            ))}
          </div>
        </>}

        {active !== "Home" && <>
          <div className="section-heading">
            <button className="secondary" onClick={() => openPage("Home")}>
              ← Back to Home
            </button>
          </div>

          {active === "Attendance" && (
            <div className="attendance-page">
              <section className="panel">
                <div className="panel-header">
                  <div>
                    <h2>Overall Subject-wise Attendance</h2>
                    <p className="muted">Your attendance percentage for each subject.</p>
                  </div>
                </div>

                <div className="attendance-summary">
                  {overallAttendance.map(item => (
                    <div className="attendance-subject" key={item.subject}>
                      <div>
                        <strong>{item.subject}</strong>
                        <p className="muted small-text">
                          Present {item.present} of {item.total} recorded classes
                        </p>
                      </div>
                      <strong>{item.percentage}%</strong>
                    </div>
                  ))}
                </div>
              </section>

              <section className="panel">
                <div className="panel-header">
                  <div>
                    <h2>Date-wise Attendance</h2>
                    <p className="muted">Select a date to see attendance for every subject.</p>
                  </div>

                  <label className="date-filter">
                    Select Date
                    <input
                      type="date"
                      value={attendanceDate}
                      onChange={e => setAttendanceDate(e.target.value)}
                    />
                  </label>
                </div>

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Subject</th>
                        <th>Attendance Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedDateRecords.map(record => (
                        <tr key={record.subject}>
                          <td>{record.subject}</td>
                          <td>
                            <span className={`attendance-status ${record.status.toLowerCase().replace(" ", "-")}`}>
                              {record.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <p className="muted small-text">
                  Attendance records are loaded from your authenticated EduTrack account.
                </p>
              </section>
            </div>
          )}

          {["Assignments", "Study Materials", "Notifications", "Notices"].includes(active) && (
            <>
              {entityType && <div className="section-heading" style={{gap:8,flexWrap:"wrap"}}>
                <button className="secondary" onClick={()=>setShowHidden(old=>!old)} disabled={!hiddenContent}>{showHidden?"Back to My List":"Show Removed Items"}</button>
                {!hiddenContent && <span className="muted small-text">Personal list controls are unavailable until synced.</span>}
                {entityType==="assignment" && <span className="muted small-text">Removing an assignment does not change its deadline or submission status.</span>}
              </div>}
            <StaffListManager key={active+":"+showHidden}
              title={active}
              description={entityType ? (showHidden?"Removed from your list only. Select to restore.":"Select items to remove from your own list only.") : "Your notifications."}
              items={displayItems}
              setItems={items => setLists(old => ({ ...old, [active]: items }))}
              allowAdd={false}
              allowUpload={false}
              allowPreview={active === "Study Materials" && !showHidden}
              discloseMaterialTracking={active === "Study Materials"}
              readOnly={active !== "Notifications" && (!entityType || !hiddenContent)}
              personalAction={entityType && hiddenContent?(showHidden?"restore":"hide"):null}
              onDelete={active === "Notifications" ? async ids => {
                try {
                  const result=await deleteNotificationBatches(ids);
                  if(result?.deletedCount!==ids.length) throw new Error("The server did not confirm the entire selection. Review the refreshed inbox before retrying.");
                  setLists(old=>({...old,Notifications:old.Notifications.filter(item=>!ids.includes(item.id))}));
                } catch(error){if(error?.code!=="MUTATION_CANCELLED")refreshStudent();throw error;}
              } : (entityType && hiddenContent ? changeContentVisibility : undefined)}
              onSubmitAssignment={active === "Assignments" && !showHidden ? submitAssignment : undefined}
            />
            </>
          )}

          {active === "Complaint Box" && <ComplaintBox role="Student" onUnreadChanged={complaintUnread.refresh} />}
          {active === "AI Assistant" && <StudentAIChat />}

          {active === "Settings" && (
            <SettingsPage role="Student" userId={userId} onSignOut={onSignOut} />
          )}
        </>}
      </main>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [restoring, setRestoring] = useState(true);
  const [sessionNotice,setSessionNotice] = useState("");
  const [students, setStudents] = useState([]);
  const [staff, setStaff] = useState([]);
  const [departments, setDepartments] = useState([]);
  // Retained with the legacy module state while its backend CRUD is wired.
  // eslint-disable-next-line no-unused-vars
  const [classes, setClasses] = useState(initialClasses);

  useEffect(() => {
    let active = true, invalidated = false;
    function clearStaleWorkspace(event) {
      if(!active)return;
      invalidated=true;
      clearWebsiteSignIn(window);
      setSession(null);
      setStudents([]);setStaff([]);setDepartments([]);setClasses(initialClasses);
      setSessionNotice(event.detail || "Your session changed. Sign in again.");
      setRestoring(false);
    }
    window.addEventListener(EDU_TRACK_SESSION_CHANGED,clearStaleWorkspace);
    Promise.resolve().then(()=>canRestoreWebsiteSession(window)?restoreEduTrackSession(websiteSessionAccount(window)):null)
      .then(profile => {
        if (active && !invalidated && profile) {
          const role = profile.role[0].toUpperCase() + profile.role.slice(1);
          setSession({ role, userId: profile.loginId, profile });
        }
      })
      .catch(() => { if(active)clearWebsiteSignIn(window); })
      .finally(() => { if (active) setRestoring(false); });
    return () => {
      active = false;
      window.removeEventListener(EDU_TRACK_SESSION_CHANGED,clearStaleWorkspace);
    };
  }, []);

  async function login(expectedRole, userId, password) {
    const profile = await loginWithId(userId, password, expectedRole);
    markWebsiteSignIn(window, profile.authUserId);
    const role = profile.role[0].toUpperCase() + profile.role.slice(1);
    setSessionNotice("");
    setSession({ role, userId: profile.loginId, profile });
  }

  async function signOut() {
    clearWebsiteSignIn(window);
    try { await logoutEduTrack(); } catch { /* Always clear local app state. */ }
    setSession(null);
    setStudents([]);setStaff([]);setDepartments([]);setClasses(initialClasses);
    setSessionNotice("");
  }

  if (restoring) return <div className="login-page"><div className="login-card"><h1>EduTrack</h1><p className="muted">Restoring your secure session…</p></div></div>;
  if (!session) return <Login onLogin={login} sessionNotice={sessionNotice} />;
  if (session.profile.mustChangePassword) {
    return <RequiredPasswordChange role={session.role} userId={session.userId} onSave={profile => setSession(current => current ? ({ ...current, profile: profile ?? { ...current.profile, mustChangePassword: false } }) : null)} onSignOut={signOut} />;
  }

  if (session.role === "Student") {
    return <StudentWorkspace userId={session.userId} onSignOut={signOut} />;
  }

  if (session.role === "Staff") {
    return <StaffWorkspace userId={session.userId} onSignOut={signOut} />;
  }

  return (
    <AdminWorkspace
      userId={session.userId}
      onSignOut={signOut}
      students={students}
      setStudents={setStudents}
      staff={staff}
      setStaff={setStaff}
      departments={departments}
      setDepartments={setDepartments}
    />
  );
}
