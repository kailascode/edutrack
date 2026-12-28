
import AdminWorkspace from "./AdminWorkspace";
import { useMemo, useState } from "react";
import {
  GraduationCap, LayoutDashboard, Users, School, Building2,
  UserRound, BookOpen, CalendarDays, Bell, LogOut, Menu,
  Plus, Search, Edit, Trash2, X, Megaphone, Settings,
  ClipboardCheck, FileText, Upload, Check, Bot, Clock,
  Download, Lock, Eye, EyeOff, Save, Paperclip
} from "lucide-react";
import "./App.css";

const initialStudents = [
  { id: 1, name: "Arun Kumar", roll: "STU001", email: "arun@example.com", phone: "9876543210", parentPhone: "9876500001", department: "CSE", batch: "2024" },
  { id: 2, name: "Anjali S", roll: "STU002", email: "anjali@example.com", phone: "9876543211", parentPhone: "9876500002", department: "CSE", batch: "2024" },
  { id: 3, name: "Rahul P", roll: "STU003", email: "rahul@example.com", phone: "9876543212", parentPhone: "9876500003", department: "AML", batch: "2023" }
];

const initialStaff = [
  { id: 1, name: "Anitha Teacher", staffId: "STF001", email: "anitha@college.edu", department: "CSE" },
  { id: 2, name: "Rahul Teacher", staffId: "STF002", email: "rahul@college.edu", department: "AML" }
];

const initialDepartments = [
  { id: 1, name: "Computer Science and Engineering", code: "CSE", hod: "Dr. Anitha" },
  { id: 2, name: "Artificial Intelligence and Machine Learning", code: "AML", hod: "Dr. Rahul" }
];

const initialClasses = [
  { id: 1, name: "CSE A", department: "CSE", batch: "2024", subjects: "DS, DBMS, CN", students: 4 },
  { id: 2, name: "AML", department: "AML", batch: "2024", subjects: "ML, AI", students: 3 }
];

const staffClasses = [
  {
    id: "C",
    name: "C",
    department: "Computer Science",
    batch: "2024 - 2028",
    subjects: ["Data Structures", "Database Management", "Computer Networks"],
    students: [
      { name: "Akhil Raj", roll: "C001", email: "akhil@example.com", phone: "9876543210" },
      { name: "Ananya S", roll: "C002", email: "ananya@example.com", phone: "9876543211" },
      { name: "Arjun K", roll: "C003", email: "arjun@example.com", phone: "9876543212" },
      { name: "Devika P", roll: "C004", email: "devika@example.com", phone: "9876543213" }
    ]
  },
  {
    id: "CA",
    name: "CA",
    department: "Computer Science",
    batch: "2024 - 2028",
    subjects: ["Artificial Intelligence", "Machine Learning"],
    students: [
      { name: "Meera S", roll: "CA001", email: "meera@example.com", phone: "9876543214" },
      { name: "Nikhil R", roll: "CA002", email: "nikhil@example.com", phone: "9876543215" },
      { name: "Rahul M", roll: "CA003", email: "rahul@example.com", phone: "9876543216" }
    ]
  },
  {
    id: "CCB",
    name: "CCB",
    department: "Computer Science",
    batch: "2024 - 2028",
    subjects: ["Operating Systems", "Software Engineering"],
    students: [
      { name: "Aparna V", roll: "CCB001", email: "aparna@example.com", phone: "9876543217" },
      { name: "Fathima N", roll: "CCB002", email: "fathima@example.com", phone: "9876543218" }
    ]
  }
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

function Login({ onLogin }) {
  const [role, setRole] = useState("Student");
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  function submit(e) {
    e.preventDefault();
    if (!userId.trim() || !password.trim()) {
      alert("Please enter your login ID and password.");
      return;
    }
    onLogin(role, userId.trim());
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
          <label>{role === "Student" ? "Student ID / Roll Number" : role === "Staff" ? "Staff ID" : "College Code"}</label>
          <input value={userId} onChange={e => setUserId(e.target.value)} placeholder="Enter your login ID" />
          <label>Password</label>
          <div className="password-field">
            <input type={showPassword ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter password" />
            <button type="button" className="icon-button" onClick={() => setShowPassword(!showPassword)}>
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          <button className="primary full-width" type="submit">Sign In</button>
        </form>
        <p className="muted small-text">Frontend preview: connect authentication to your backend before deployment.</p>
        <p style={{ margin: "22px 0 0", color: "#9AA3B5", fontSize: "11px", letterSpacing: "1.1px", fontWeight: 500 }}>Kailas</p>
      </div>
    </div>
  );
}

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

function downloadMaterial(item, file) {
  let url;
  let filename;

  if (file instanceof Blob) {
    url = URL.createObjectURL(file);
    filename = file.name || "study-material";
  } else {
    const content = [
      item.title || "Study Material",
      "",
      item.description || "No additional description available.",
      item.subject ? `Subject: ${item.subject}` : "",
      item.className ? `Class: ${item.className}` : ""
    ].filter(Boolean).join("\n");

    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    url = URL.createObjectURL(blob);
    filename = `${(item.title || "study-material").replace(/[^a-z0-9-_]/gi, "_")}.txt`;
  }

  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function StaffListManager({
  title,
  description,
  items,
  setItems,
  allowUpload = false,
  allowClass = false,
  allowAdd = true,
  allowDownload = false
}) {
  const [selected, setSelected] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [className, setClassName] = useState("C");
  const [subject, setSubject] = useState("Data Structures");
  const [files, setFiles] = useState([]);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const filtered = items.filter(item =>
    `${item.title} ${item.description || ""} ${item.className || ""} ${item.subject || ""}`
      .toLowerCase().includes(search.toLowerCase())
  );

  function toggle(id) {
    setSelected(old => old.includes(id) ? old.filter(x => x !== id) : [...old, id]);
  }

  function addSelectedFiles(fileList) {
    const incoming = Array.from(fileList || []);
    setFiles(old => [...old, ...incoming]);
  }

  function removeSelectedFile(indexToRemove) {
    setFiles(old => old.filter((_, index) => index !== indexToRemove));
  }

  function addItem(e) {
    e.preventDefault();
    if (!newTitle.trim()) return;

    const newItem = {
      id: Date.now(),
      title: newTitle.trim(),
      description: newDescription.trim(),
      date: new Date().toLocaleDateString(),
      className,
      subject,
      files
    };

    setItems(old => [newItem, ...old]);
    setNewTitle("");
    setNewDescription("");
    setFiles([]);
    setShowForm(false);
  }

  function confirmDelete() {
    const ids = deleteTarget.ids;
    setItems(old => old.filter(item => !ids.includes(item.id)));
    setSelected(old => old.filter(id => !ids.includes(id)));
    setDeleteTarget(null);
  }

  function requestDelete(ids) {
    if (!ids.length) return;
    setDeleteTarget({ ids });
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <div><h2>{title}</h2><p className="muted">{description}</p></div>
        {allowAdd && (
          <button className="primary" onClick={() => setShowForm(v => !v)}>
            <Plus size={17} /> Add New
          </button>
        )}
      </div>

      {allowAdd && showForm && (
        <form className="inline-add-form" onSubmit={addItem}>
          <input value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="Title" required />
          <input value={newDescription} onChange={e => setNewDescription(e.target.value)} placeholder="Description / details" />

          {allowClass && (
            <>
              <label>Class
                <select value={className} onChange={e => {
                  const nextClass = e.target.value;
                  setClassName(nextClass);
                  const nextSubjects = staffClasses.find(c => c.name === nextClass)?.subjects || [];
                  setSubject(nextSubjects[0] || "");
                }}>
                  {staffClasses.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                </select>
              </label>

              {allowUpload && (
                <label>Subject
                  <select value={subject} onChange={e => setSubject(e.target.value)}>
                    {(staffClasses.find(c => c.name === className)?.subjects || []).map(s => <option key={s}>{s}</option>)}
                  </select>
                </label>
              )}
            </>
          )}

          {allowUpload && (
            <div className="staff-upload-area">
              <label className="staff-file-picker">
                <Upload size={18} />
                <span>Attach Media / Files</span>
                <span className="muted small-text">Choose multiple files from your device</span>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.jpg,.jpeg,.png,.gif,.webp,.mp4,.mov,.avi,.mkv,.mp3,.wav,.m4a"
                  onChange={e => {
                    addSelectedFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>

              <p className="muted small-text">
                Supported: PDF, Word, PowerPoint, Excel, TXT, images, videos and audio.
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
            <button className="primary" type="submit">Publish</button>
            <button type="button" className="secondary" onClick={() => {
              setShowForm(false);
              setFiles([]);
              setNewTitle("");
              setNewDescription("");
            }}>Cancel</button>
          </div>
        </form>
      )}

      <div className="list-toolbar">
        <div className="search-box"><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search..." /></div>
        <div className="selection-actions">
          <button className="secondary" onClick={() => setSelected(filtered.map(i => i.id))}>Select All</button>
          <button className="secondary" onClick={() => setSelected([])}>Cancel</button>
          <button className="danger-button" disabled={!selected.length} onClick={() => requestDelete(selected)}><Trash2 size={16} /> Delete Selected</button>
        </div>
      </div>

      <div className="managed-list">
        {filtered.map(item => (
          <div className="managed-item" key={item.id}>
            <input type="checkbox" checked={selected.includes(item.id)} onChange={() => toggle(item.id)} />
            <div className="managed-item-icon">{allowUpload ? <BookOpen /> : title === "Notifications" ? <Bell /> : <Megaphone />}</div>
            <div className="managed-item-body">
              <strong>{item.title}</strong>
              <p>{item.description}</p>
              {(item.className || item.subject) && <p className="muted small-text">{item.className}{item.subject ? ` · ${item.subject}` : ""}</p>}
              <span className="muted small-text">{item.date}</span>

              {item.files?.length > 0 && (
                <div className="staff-attachment-list">
                  {item.files.map((file, index) => (
                    <span key={`${file.name}-${index}`}>
                      <Paperclip size={14} />
                      {file.name} ({formatFileSize(file.size)})
                    </span>
                  ))}
                </div>
              )}
            </div>

            {(allowDownload || item.files?.length > 0) && (
              <div className="material-download-actions">
                {item.files?.length > 0 ? (
                  item.files.map((file, index) => (
                    <button
                      className="secondary"
                      key={`${file.name}-${index}`}
                      onClick={() => downloadMaterial(item, file)}
                      title={`Download ${file.name}`}
                    >
                      <Download size={16} /> {item.files.length > 1 ? file.name : "Download"}
                    </button>
                  ))
                ) : allowDownload ? (
                  <button className="secondary" onClick={() => downloadMaterial(item)}>
                    <Download size={16} /> Download
                  </button>
                ) : null}
              </div>
            )}

            <button className="icon-button danger-text" title="Delete" onClick={() => requestDelete([item.id])}><Trash2 size={17} /></button>
          </div>
        ))}
        {filtered.length === 0 && <p className="empty-cell">Nothing here yet.</p>}
      </div>

      {deleteTarget && <PasswordConfirmModal count={deleteTarget.ids.length} onCancel={() => setDeleteTarget(null)} onConfirm={confirmDelete} />}
    </section>
  );
}

function StaffAttendance() {
  const [className, setClassName] = useState("C");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [search, setSearch] = useState("");
  const [saved, setSaved] = useState(false);
  const [records, setRecords] = useState(() => Object.fromEntries(
    staffClasses.map(c => [c.name, c.students.map(s => ({ ...s, status: "Present" }))])
  ));

  const students = records[className] || [];
  const visible = students.filter(s => `${s.name} ${s.roll}`.toLowerCase().includes(search.toLowerCase()));

  function updateStatus(roll, status) {
    setRecords(old => ({
      ...old,
      [className]: old[className].map(s => s.roll === roll ? { ...s, status } : s)
    }));
    setSaved(false);
  }

  return (
    <section className="panel">
      <div className="panel-header"><div><h2>Attendance</h2><p className="muted">Mark and manage attendance for your assigned classes.</p></div></div>
      <div className="filter-row">
        <label>Class<select value={className} onChange={e => setClassName(e.target.value)}>{staffClasses.map(c => <option key={c.id}>{c.name}</option>)}</select></label>
        <label>Date<input type="date" value={date} onChange={e => { setDate(e.target.value); setSaved(false); }} /></label>
        <div className="search-box"><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search student" /></div>
      </div>
      <div className="table-wrap">
        <table><thead><tr><th>Student</th><th>Student ID</th><th>Attendance</th></tr></thead>
          <tbody>{visible.map(student => (
            <tr key={student.roll}>
              <td>{student.name}</td><td>{student.roll}</td>
              <td><select value={student.status} onChange={e => updateStatus(student.roll, e.target.value)}><option>Present</option><option>Absent</option></select></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <button className="primary top-gap" onClick={() => { setSaved(true); alert("Attendance is currently stored only in this page. Connect the backend to save it permanently."); }}><Save size={17} /> Save Attendance</button>
      {saved && <p className="muted small-text">Attendance preview saved for {className} on {date}.</p>}
    </section>
  );
}

function StaffClasses() {
  const [selectedClass, setSelectedClass] = useState(null);
  const [search, setSearch] = useState("");

  const filteredClasses = staffClasses.filter(c => `${c.name} ${c.department} ${c.batch}`.toLowerCase().includes(search.toLowerCase()));

  if (selectedClass) {
    return (
      <section className="panel">
        <div className="panel-header">
          <div><h2>Class {selectedClass.name}</h2><p className="muted">{selectedClass.department} · {selectedClass.batch}</p></div>
          <button className="secondary" onClick={() => setSelectedClass(null)}>Back to My Classes</button>
        </div>
        <h3>Subjects</h3>
        <div className="module-grid">
          {selectedClass.subjects.map(subject => <div className="module-card" key={subject}><div className="module-icon"><BookOpen /></div><h3>{subject}</h3></div>)}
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
      <div className="panel-header"><div><h2>My Classes</h2><p className="muted">View your assigned classes and students.</p></div></div>
      <div className="search-box"><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search classes..." /></div>
      <div className="module-grid">
        {filteredClasses.map(c => (
          <button className="module-card" key={c.id} onClick={() => setSelectedClass(c)}>
            <div className="module-icon"><School size={25} /></div>
            <h3>Class {c.name}</h3>
            <p>{c.department}</p>
            <p>{c.batch}</p>
            <p>{c.students.length} Students · {c.subjects.length} Subjects</p>
          </button>
        ))}
      </div>
    </section>
  );
}

function StaffStudents() {
  const [className, setClassName] = useState("C");
  const [search, setSearch] = useState("");
  const [students, setStudents] = useState(staffClasses.flatMap(c => c.students.map(s => ({ ...s, className: c.name }))));
  const [editing, setEditing] = useState(null);

  const filtered = students.filter(s => (className === "All" || s.className === className) && `${s.name} ${s.roll}`.toLowerCase().includes(search.toLowerCase()));

  function saveStudent(e) {
    e.preventDefault();
    setStudents(old => old.map(s => s.roll === editing.roll ? editing : s));
    setEditing(null);
  }

  return (
    <section className="panel">
      <div className="panel-header"><div><h2>Students</h2><p className="muted">View and edit students in your assigned classes.</p></div></div>
      <div className="filter-row">
        <label>Class<select value={className} onChange={e => setClassName(e.target.value)}><option>All</option>{staffClasses.map(c => <option key={c.id}>{c.name}</option>)}</select></label>
        <div className="search-box"><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search student" /></div>
      </div>
      <div className="table-wrap"><table><thead><tr><th>Name</th><th>Roll</th><th>Class</th><th>Email</th><th>Phone</th><th>Actions</th></tr></thead>
        <tbody>{filtered.map(s => <tr key={s.roll}><td>{s.name}</td><td>{s.roll}</td><td>{s.className}</td><td>{s.email}</td><td>{s.phone}</td><td><button className="icon-button" onClick={() => setEditing({ ...s })}><Edit size={17} /></button></td></tr>)}</tbody>
      </table></div>
      {editing && (
        <div className="modal-backdrop"><form className="modal-card" onSubmit={saveStudent}>
          <div className="modal-header"><h2>Edit Student</h2><button type="button" className="icon-button" onClick={() => setEditing(null)}><X /></button></div>
          <label>Name<input required value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} /></label>
          <label>Email<input type="email" value={editing.email} onChange={e => setEditing({ ...editing, email: e.target.value })} /></label>
          <label>Phone<input value={editing.phone} onChange={e => setEditing({ ...editing, phone: e.target.value })} /></label>
          <div className="modal-actions"><button type="button" className="secondary" onClick={() => setEditing(null)}>Cancel</button><button className="primary"><Save size={17} /> Save</button></div>
        </form></div>
      )}
    </section>
  );
}

function StaffTimetable() {
  return <section className="panel"><h2>Timetable</h2><p className="muted">Your teaching timetable overview.</p>
    <div className="table-wrap"><table><thead><tr><th>Day</th><th>9:00–10:00</th><th>10:00–11:00</th><th>11:15–12:15</th></tr></thead>
      <tbody><tr><td>Monday</td><td>Data Structures</td><td>DBMS</td><td>Computer Networks</td></tr><tr><td>Tuesday</td><td>DBMS</td><td>Computer Networks</td><td>Data Structures</td></tr><tr><td>Wednesday</td><td>Computer Networks</td><td>Data Structures</td><td>DBMS</td></tr></tbody>
    </table></div>
  </section>;
}

function StaffWorkspace({ userId, onSignOut }) {
  const [active, setActive] = useState("Home");
  const [lists, setLists] = useState({
    Notifications: [
      { id: 1, title: "New assignment posted", description: "Data Structures assignment", date: "Today" },
      { id: 2, title: "Class reminder", description: "Computer Networks class", date: "Today" }
    ],
    "Study Materials": [
      { id: 3, title: "Computer Networks Notes", description: "Unit 1 study material", date: "Today", className: "C", subject: "Computer Networks", files: [] }
    ],
    Notices: [
      { id: 4, title: "College reopening notice", description: "Please check the academic calendar.", date: "Today", className: "C", files: [] }
    ],
    Assignments: [
      { id: 5, title: "Data Structures Assignment", description: "Submission deadline: 13 August", date: "Today", className: "C", subject: "Data Structures", files: [] }
    ]
  });

  const quickTiles = [
    ["My Classes", School],
    ["Assignments", FileText],
    ["Notices", Megaphone],
    ["Attendance", ClipboardCheck],
    ["Notifications", Bell],
    ["Settings", Settings]
  ];

  function openPage(page) {
    setActive(page);
    window.scrollTo?.({ top: 0, behavior: "smooth" });
  }

  const pageContent = {
    "My Classes": <StaffClasses />,
    "Attendance": <StaffAttendance />,
    "Timetable": <StaffTimetable />,
    "Students": <StaffStudents />,

    "Assignments": (
      <StaffListManager
        title="Assignments"
        description="Create and manage assignments for your classes. Attach supporting media and documents."
        items={lists.Assignments}
        setItems={items => setLists(old => ({ ...old, Assignments: items }))}
        allowClass
        allowUpload
      />
    ),

    "Notices": (
      <StaffListManager
        title="Notices"
        description="Publish notices and attach media for your classes."
        items={lists.Notices}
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
        setItems={items => setLists(old => ({ ...old, Notifications: items }))}
      />
    ),

    "AI Assistant": <section className="panel ai-panel"><div className="ai-heading"><Bot size={30} /><div><h2>EduTrack AI Assistant</h2><p className="muted">Your academic assistant</p></div></div><div className="ai-message"><Bot size={22} /><p>Hello! I’m the EduTrack AI Assistant. AI integration is not connected yet. Once your backend AI service is connected, you can ask academic and college-related questions here.</p></div><div className="ai-input"><input disabled placeholder="AI assistant integration is not connected yet" /><button className="primary" disabled><Plus size={17} /></button></div></section>,
    "Settings": <SettingsPage role="Staff" userId={userId} onSignOut={onSignOut} resetMode />
  };

  return (
    <div className="student-layout">
      <Header title="Staff Workspace" userId={userId} onSignOut={onSignOut} />
      <main className="student-main">
        {active === "Home" && <>
          <section className="welcome-banner">
            <div><span className="eyebrow">STAFF WORKSPACE</span><h1>Hello, Staff!</h1><p>Manage your classes and academic activities.</p></div>
            <GraduationCap size={70} />
          </section>

          <section className="deadline-banner">
            <div><Clock size={23} /><div><strong>Upcoming Assignment</strong><p>Data Structures Assignment · Submission deadline: 13 August</p></div></div>
            <button onClick={() => openPage("Assignments")}>View</button>
          </section>

          <div className="section-heading"><h2>Quick Access</h2></div>
          <div className="student-tile-grid">
            {quickTiles.map(([name, IconComponent]) => (
              <button className="student-tile" key={name} onClick={() => openPage(name)}>
                <div className="module-icon"><IconComponent size={26} /></div>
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
  const [attendanceDate, setAttendanceDate] = useState(new Date().toISOString().slice(0, 10));

  const [lists, setLists] = useState({
    Assignments: [
      { id: 1, title: "Data Structures Assignment", description: "Submit before 13 August", date: "Upcoming", files: [] }
    ],
    "Study Materials": [
      { id: 2, title: "Computer Networks Notes", description: "Unit 1 materials", date: "Available", subject: "Computer Networks", files: [] }
    ],
    Notifications: [
      { id: 3, title: "New assignment posted", description: "Data Structures", date: "Today" }
    ],
    Notices: [
      { id: 4, title: "College notice", description: "Check the latest announcement.", date: "Today" }
    ]
  });

  const tiles = [
    ["Attendance", ClipboardCheck],
    ["Assignments", FileText],
    ["Study Materials", BookOpen],
    ["Notifications", Bell],
    ["Notices", Megaphone],
    ["AI Assistant", Bot],
    ["Settings", Settings]
  ];

  const subjects = [
    "Data Structures",
    "DBMS",
    "Computer Networks",
    "Mathematics"
  ];

  const attendanceRecords = useMemo(() => {
    const today = new Date();
    const todayKey = today.toISOString().slice(0, 10);
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayKey = yesterday.toISOString().slice(0, 10);

    return [
      { date: todayKey, subject: "Data Structures", status: "Present" },
      { date: todayKey, subject: "DBMS", status: "Absent" },
      { date: todayKey, subject: "Computer Networks", status: "Present" },
      { date: todayKey, subject: "Mathematics", status: "Present" },
      { date: yesterdayKey, subject: "Data Structures", status: "Present" },
      { date: yesterdayKey, subject: "DBMS", status: "Present" },
      { date: yesterdayKey, subject: "Computer Networks", status: "Absent" },
      { date: yesterdayKey, subject: "Mathematics", status: "Present" }
    ];
  }, []);

  const overallAttendance = subjects.map(subject => {
    const records = attendanceRecords.filter(record => record.subject === subject);
    const present = records.filter(record => record.status === "Present").length;
    const total = records.length;

    return {
      subject,
      present,
      total,
      percentage: total ? Math.round((present / total) * 100) : 0
    };
  });

  const selectedDateRecords = subjects.map(subject => {
    const record = attendanceRecords.find(
      item => item.date === attendanceDate && item.subject === subject
    );

    return {
      subject,
      status: record?.status || "Not Marked"
    };
  });

  function openPage(page) {
    setActive(page);
    window.scrollTo?.({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="student-layout">
      <Header title="Student Workspace" userId={userId} onSignOut={onSignOut} />

      <main className="student-main">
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
                <p>Data Structures Assignment · 13 August · Submission pending</p>
              </div>
            </div>
            <button onClick={() => openPage("Assignments")}>View</button>
          </section>

          <div className="section-heading"><h2>Quick Access</h2></div>

          <div className="student-tile-grid">
            {tiles.map(([name, IconComponent]) => (
              <button className="student-tile" key={name} onClick={() => openPage(name)}>
                <div className="module-icon"><IconComponent size={26} /></div>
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
                  Sample attendance preview. Actual attendance records will load from the college database after backend integration.
                </p>
              </section>
            </div>
          )}

          {["Assignments", "Study Materials", "Notifications", "Notices"].includes(active) && (
            <StaffListManager
              title={active}
              description={`Your ${active.toLowerCase()} section.`}
              items={lists[active]}
              setItems={items => setLists(old => ({ ...old, [active]: items }))}
              allowAdd={false}
              allowUpload={false}
              allowDownload={active === "Study Materials"}
            />
          )}

          {active === "AI Assistant" && (
            <section className="panel ai-panel">
              <div className="ai-heading">
                <Bot size={30} />
                <div>
                  <h2>AI Assistant</h2>
                  <p className="muted">Your academic assistant</p>
                </div>
              </div>
              <p>AI integration is not connected yet. Connect your AI service to start asking questions.</p>
            </section>
          )}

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
  const [students, setStudents] = useState(initialStudents);
  const [staff, setStaff] = useState(initialStaff);
  const [departments, setDepartments] = useState(initialDepartments);
  const [classes, setClasses] = useState(initialClasses);

  function login(role, userId) {
    setSession({ role, userId });
  }

  function signOut() {
    setSession(null);
  }

  if (!session) return <Login onLogin={login} />;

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
