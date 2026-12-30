
import { useMemo, useState } from "react";
import {
  GraduationCap, Users, UserRound, Building2, Megaphone,
  Bell, Settings, LogOut, Plus, Search, Edit, Trash2,
  X, Save, Lock, Eye, EyeOff, Download, Paperclip,
  ArrowLeft, School, UserCheck, KeyRound, Home,
  Check, ChevronRight, FileText
} from "lucide-react";
import "./App.css";

const DEFAULT_DEPARTMENTS = [
  { id: 1, name: "Computer Science and Engineering", code: "CSE", hod: "Dr. Anitha" },
  { id: 2, name: "Artificial Intelligence and Machine Learning", code: "AML", hod: "Dr. Rahul" },
  { id: 3, name: "Civil Engineering", code: "CE", hod: "Not assigned" },
  { id: 4, name: "Electronics and Communication Engineering", code: "ECE", hod: "Not assigned" },
  { id: 5, name: "Electrical and Electronics Engineering", code: "EEE", hod: "Not assigned" }
];

function makeTemporaryPassword(length = 12) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#$";
  return Array.from(
    { length },
    () => chars[Math.floor(Math.random() * chars.length)]
  ).join("");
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
        <button className="icon-button" title="Sign out" onClick={onSignOut}>
          <LogOut size={19} />
        </button>
      </div>
    </header>
  );
}

function AdminModal({ title, fields, initial = {}, onClose, onSave }) {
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
          <button type="button" className="icon-button" onClick={onClose}>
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
                    <option key={option} value={option}>{option}</option>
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
          <button type="button" className="secondary" onClick={onClose}>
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
          <button type="button" className="icon-button" onClick={onCancel}>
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
          <button type="button" className="secondary" onClick={onCancel}>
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
    Object.values(row).join(" ").toLowerCase().includes(search.toLowerCase())
  );

  function toggle(id) {
    setSelected(old =>
      old.includes(id) ? old.filter(value => value !== id) : [...old, id]
    );
  }

  function selectAll() {
    setSelected(filtered.map(row => row.id));
  }

  function cancelSelection() {
    setSelected([]);
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>{title}</h2>
          {description && <p className="muted">{description}</p>}
          <p className="muted small-text">{rows.length} records</p>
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
          <button className="secondary" onClick={selectAll}>Select All</button>
          <button className="secondary" onClick={cancelSelection}>Cancel</button>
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
              {(onEdit || onDelete || onView || extraActions) && <th>Actions</th>}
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
                  <td key={column.key}>{row[column.key] || "—"}</td>
                ))}
                {(onEdit || onDelete || onView || extraActions) && (
                  <td className="action-cell">
                    {onView && (
                      <button className="icon-button" title="View" onClick={() => onView(row)}>
                        <Eye size={17} />
                      </button>
                    )}
                    {onEdit && (
                      <button className="icon-button" title="Edit" onClick={() => onEdit(row)}>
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
                <td colSpan={columns.length + (selectable ? 2 : 1)} className="empty-cell">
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

function AdminNotices({ notices, setNotices, addEvent }) {
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState([]);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState([]);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const filtered = notices.filter(item =>
    `${item.title} ${item.description || ""}`.toLowerCase().includes(search.toLowerCase())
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

  function deleteSelected(password) {
    setNotices(old => old.filter(item => !deleteTarget.ids.includes(item.id)));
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
          <p className="muted">Publish and manage college-wide notices.</p>
        </div>
        <button className="primary" onClick={() => setShowForm(value => !value)}>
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
            <p className="small-text muted" key={`${file.name}-${index}`}>{file.name}</p>
          ))}
          <div className="modal-actions">
            <button className="secondary" type="button" onClick={() => setShowForm(false)}>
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
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search notices..." />
        </div>
        <div className="selection-actions">
          <button className="secondary" onClick={() => setSelected(filtered.map(item => item.id))}>Select All</button>
          <button className="secondary" onClick={() => setSelected([])}>Cancel</button>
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
                old.includes(item.id) ? old.filter(id => id !== item.id) : [...old, item.id]
              )}
            />
            <div className="managed-item-icon"><Megaphone /></div>
            <div className="managed-item-body">
              <strong>{item.title}</strong>
              <p>{item.description}</p>
              <span className="muted small-text">{item.date}</span>
              {item.files?.map((file, index) => (
                <span className="staff-attachment-list" key={`${file.name}-${index}`}>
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
        {!filtered.length && <p className="empty-cell">No notices available.</p>}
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

function AdminNotifications({ events, setEvents }) {
  const [selected, setSelected] = useState([]);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [search, setSearch] = useState("");

  const filtered = events.filter(item =>
    `${item.title} ${item.date}`.toLowerCase().includes(search.toLowerCase())
  );

  function remove(password) {
    setEvents(old => old.filter(item => !deleteTarget.ids.includes(item.id)));
    setSelected([]);
    setDeleteTarget(null);
    alert("Frontend preview: password verification is not connected to authentication.");
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Notifications</h2>
          <p className="muted">Admin account and workspace activity.</p>
        </div>
      </div>

      <div className="list-toolbar">
        <div className="search-box">
          <Search size={17} />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search notifications..." />
        </div>
        <div className="selection-actions">
          <button className="secondary" onClick={() => setSelected(filtered.map(item => item.id))}>Select All</button>
          <button className="secondary" onClick={() => setSelected([])}>Cancel</button>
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
                old.includes(item.id) ? old.filter(id => id !== item.id) : [...old, item.id]
              )}
            />
            <div className="managed-item-icon"><Bell /></div>
            <div className="managed-item-body">
              <strong>{item.title}</strong>
              <span className="muted small-text">{item.date}</span>
            </div>
          </div>
        ))}
        {!filtered.length && <p className="empty-cell">No notifications available.</p>}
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
        <p className="muted">Manage your administrator account.</p>

        <div className="profile-row">
          <div className="avatar large">{userId?.charAt(0)?.toUpperCase() || "A"}</div>
          <div>
            <h3>{userId}</h3>
            <p className="muted">Administrator Account</p>
          </div>
        </div>

        <form className="settings-form" onSubmit={updatePassword}>
          <h3><Lock size={18} /> Change Admin Password</h3>

          <label>Current Password
            <input
              required
              type={show ? "text" : "password"}
              value={currentPassword}
              onChange={e => setCurrentPassword(e.target.value)}
            />
          </label>

          <label>New Password
            <input
              required
              type={show ? "text" : "password"}
              maxLength={16}
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              placeholder="Exactly 16 characters"
            />
          </label>

          <label>Confirm New Password
            <input
              required
              type={show ? "text" : "password"}
              maxLength={16}
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
            />
          </label>

          <label className="inline-check">
            <input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} />
            Show passwords
          </label>

          <button className="primary" type="submit">
            <Save size={17} /> Update Password
          </button>
        </form>
      </section>

      <section className="panel danger-panel">
        <h3>Sign Out</h3>
        <p className="muted">Sign out of your current Admin session.</p>
        <button className="danger-button" onClick={onSignOut}>
          <LogOut size={18} /> Sign Out
        </button>
      </section>
    </div>
  );
}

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
  const [studentModal, setStudentModal] = useState(null);
  const [staffModal, setStaffModal] = useState(null);
  const [departmentModal, setDepartmentModal] = useState(null);
  const [hodModal, setHodModal] = useState(null);
  const [detailStudent, setDetailStudent] = useState(null);
  const [detailStaff, setDetailStaff] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [temporaryPassword, setTemporaryPassword] = useState(null);

  const [notices, setNotices] = useState([]);
  const [events, setEvents] = useState([
    { id: 1, title: "Admin workspace session started", date: new Date().toLocaleString() }
  ]);

  const [deleteAction, setDeleteAction] = useState(null);

  function addEvent(title) {
    setEvents(old => [
      { id: Date.now() + Math.random(), title, date: new Date().toLocaleString() },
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
    window.scrollTo?.({ top: 0, behavior: "smooth" });
  }

  function askDelete(ids, action) {
    if (!ids.length) return;
    setDeleteAction(action);
    setDeleteTarget({ ids });
  }

  function confirmBulkDelete(password) {
    if (!deleteTarget || !deleteAction) return;

    deleteAction(deleteTarget.ids);
    addEvent(`Deleted ${deleteTarget.ids.length} record(s)`);
    setDeleteTarget(null);
    setDeleteAction(null);

    alert("Frontend preview only: connect password verification to your authentication backend.");
  }

  function removeStudent(row) {
    askDelete([row.id], ids => setStudents(old => old.filter(item => !ids.includes(item.id))));
  }

  function removeStaff(row) {
    askDelete([row.id], ids => setStaff(old => old.filter(item => !ids.includes(item.id))));
  }

  function removeDepartments(ids) {
    setDepartments(old => old.filter(item => !ids.includes(item.id)));
    if (selectedDepartment && ids.includes(selectedDepartment.id)) {
      setSelectedDepartment(null);
    }
  }

  const departmentStudents = useMemo(() => {
    if (!selectedDepartment) return [];
    return students.filter(student => student.department === selectedDepartment.code);
  }, [students, selectedDepartment]);

  const batches = [...new Set(departmentStudents.map(student => student.batch))].sort();

  const departmentStaff = selectedDepartment
    ? staff.filter(person => person.department === selectedDepartment.code)
    : [];

  function saveStudent(values) {
    const data = {
      ...values,
      department: selectedDepartment.code,
      id: studentModal?.id || Date.now()
    };

    setStudents(old =>
      studentModal?.id
        ? old.map(item => item.id === studentModal.id ? data : item)
        : [...old, data]
    );

    addEvent(`${studentModal?.id ? "Updated" : "Added"} student ${data.roll}`);
    setStudentModal(null);
  }

  function saveStaff(values) {
    const data = {
      ...values,
      department: selectedDepartment.code,
      id: staffModal?.id || Date.now()
    };

    setStaff(old =>
      staffModal?.id
        ? old.map(item => item.id === staffModal.id ? data : item)
        : [...old, data]
    );

    addEvent(`${staffModal?.id ? "Updated" : "Added"} staff ${data.staffId}`);
    setStaffModal(null);
  }

  function generatePassword(person, type) {
    const password = makeTemporaryPassword();
    setTemporaryPassword({
      name: person.name,
      loginId: type === "Student" ? person.roll : person.staffId,
      type,
      password
    });
    addEvent(`Temporary password generated for ${type} ${type === "Student" ? person.roll : person.staffId}`);
  }

  const studentFields = [
    { key: "name", label: "Student Name" },
    { key: "roll", label: "Student ID / Roll Number" },
    { key: "email", label: "Email", type: "email" },
    { key: "phone", label: "Phone Number" },
    { key: "parentPhone", label: "Parent Phone", required: false },
    { key: "batch", label: "Admission Batch", options: ["2022", "2023", "2024", "2025", "2026"] }
  ];

  const staffFields = [
    { key: "name", label: "Staff Name" },
    { key: "staffId", label: "Staff ID" },
    { key: "email", label: "Email", type: "email" },
    { key: "phone", label: "Phone Number", required: false }
  ];

  const departmentFields = [
    { key: "name", label: "Department Name" },
    { key: "code", label: "Department Code" }
  ];

  const content = () => {
    if (active === "Home") {
      return (
        <>
          <section className="welcome-banner">
            <div>
              <span className="eyebrow">ADMIN WORKSPACE</span>
              <h1>Welcome back, Admin!</h1>
              <p>Manage departments, accounts and college announcements.</p>
            </div>
            <GraduationCap size={72} />
          </section>

          <div className="section-heading"><h2>Quick Access</h2></div>
          <div className="student-tile-grid">
            {[
              ["Departments", Building2],
              ["Notices", Megaphone]
            ].map(([name, Icon]) => (
              <button className="student-tile" key={name} onClick={() => navigate(name)}>
                <div className="module-icon"><Icon size={27} /></div>
                <strong>{name}</strong>
                <span>Open section</span>
              </button>
            ))}
          </div>

          <div className="section-heading"><h2>Overview</h2></div>
          <div className="stats-grid">
            {[
              ["Departments", departments.length, Building2],
              ["Students", students.length, Users],
              ["Staff", staff.length, UserRound],
              ["Notices", notices.length, Megaphone]
            ].map(([label, value, Icon]) => (
              <div className="stat-card" key={label}>
                <div className="stat-icon"><Icon /></div>
                <div><strong>{value}</strong><span>{label}</span></div>
              </div>
            ))}
          </div>
        </>
      );
    }

    if (active === "Departments" && !selectedDepartment) {
      return (
        <AdminTable
          title="Department Management"
          description="Select a department to manage its students, staff and HOD."
          rows={departments}
          columns={[
            { key: "name", label: "Department" },
            { key: "code", label: "Code" },
            { key: "hod", label: "HOD" }
          ]}
          onAdd={() => setDepartmentModal({})}
          onView={row => setSelectedDepartment(row)}
          onEdit={row => setDepartmentModal(row)}
          selectable
          onBulkDelete={ids => askDelete(ids, removeDepartments)}
        />
      );
    }

    if (active === "Departments" && selectedDepartment && !selectedBatch) {
      return (
        <>
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>{selectedDepartment.name}</h2>
                <p className="muted">Department Code: {selectedDepartment.code}</p>
                <p className="muted">HOD: {selectedDepartment.hod || "Not assigned"}</p>
              </div>
              <button className="secondary" onClick={() => setSelectedDepartment(null)}>
                <ArrowLeft size={16} /> Departments
              </button>
            </div>

            <div className="student-tile-grid">
              {[
                ["Students", Users],
                ["Staff", UserRound],
                ["HOD", GraduationCap]
              ].map(([name, Icon]) => (
                <button
                  className="student-tile"
                  key={name}
                  onClick={() => {
                    if (name === "HOD") setHodModal(selectedDepartment);
                    else setActive(name);
                  }}
                >
                  <div className="module-icon"><Icon size={26} /></div>
                  <strong>{name}</strong>
                  <span>Manage department {name.toLowerCase()}</span>
                </button>
              ))}
            </div>

            <div className="section-heading"><h2>Admission Batches</h2></div>
            <div className="module-grid">
              {batches.map(batch => (
                <button className="module-card" key={batch} onClick={() => setSelectedBatch(batch)}>
                  <div className="module-icon"><School size={25} /></div>
                  <h3>{batch} Admission</h3>
                  <p>{departmentStudents.filter(student => student.batch === batch).length} students</p>
                </button>
              ))}
              {!batches.length && <p className="muted">No admission batches have been added yet.</p>}
            </div>
            <button className="primary top-gap" onClick={() => setStudentModal({ batch: "2026" })}>
              <Plus size={17} /> Add Student / New Batch
            </button>
          </section>
        </>
      );
    }

    if (active === "Departments" && selectedDepartment && selectedBatch) {
      const rows = departmentStudents.filter(student => student.batch === selectedBatch);
      return (
        <AdminTable
          title={`${selectedDepartment.code} · ${selectedBatch} Admission`}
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
          onBulkDelete={ids => askDelete(ids, selectedIds =>
            setStudents(old => old.filter(item => !selectedIds.includes(item.id))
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

    if (active === "Students") {
      return (
        <AdminTable
          title="Student Management"
          description="Select a department and admission batch to manage students."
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
          onBulkDelete={ids => askDelete(ids, selectedIds =>
            setStudents(old => old.filter(item => !selectedIds.includes(item.id))
            )
          )}
          extraActions={row => (
            <button className="icon-button" title="Generate temporary password" onClick={() => generatePassword(row, "Student")}>
              <KeyRound size={17} />
            </button>
          )}
        />
      );
    }

    if (active === "Staff") {
      const rows = selectedDepartment
        ? departmentStaff
        : staff;

      return (
        <AdminTable
          title={`${selectedDepartment ? selectedDepartment.code + " " : ""}Staff Management`}
          description="Manage staff accounts and department assignments."
          rows={rows}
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
          onBulkDelete={ids => askDelete(ids, selectedIds =>
            setStaff(old => old.filter(item => !selectedIds.includes(item.id))
            )
          )}
          extraActions={row => (
            <button className="icon-button" title="Generate temporary password" onClick={() => generatePassword(row, "Staff")}>
              <KeyRound size={17} />
            </button>
          )}
        />
      );
    }

    if (active === "HODs") {
      return (
        <AdminTable
          title="Department Heads"
          description="Assign and manage the HOD of each department."
          rows={departments}
          columns={[
            { key: "code", label: "Department" },
            { key: "name", label: "Department Name" },
            { key: "hod", label: "HOD" }
          ]}
          onEdit={setHodModal}
          selectable
          onBulkDelete={ids => askDelete(ids, selectedIds =>
            setDepartments(old => old.map(item =>
              selectedIds.includes(item.id) ? { ...item, hod: "Not assigned" } : item
            ))
          )}
        />
      );
    }

    if (active === "Notices") {
      return <AdminNotices notices={notices} setNotices={setNotices} addEvent={addEvent} />;
    }

    if (active === "Notifications") {
      return <AdminNotifications events={events} setEvents={setEvents} />;
    }

    if (active === "Settings") {
      return <AdminSettings userId={userId} onSignOut={onSignOut} addEvent={addEvent} />;
    }

    return <section className="panel"><h2>{active}</h2><p className="muted">This section is not available in the Admin workspace.</p></section>;
  };

  return (
    <div className="student-layout">
      <AdminHeader userId={userId} onSignOut={onSignOut} />

      <main className="student-main">
        {active !== "Home" && (
          <div className="section-heading">
            <button
              className="secondary"
              onClick={() => {
                if (active === "Departments" && selectedBatch) setSelectedBatch(null);
                else if (active === "Departments" && selectedDepartment) setSelectedDepartment(null);
                else navigate("Home");
              }}
            >
              <ArrowLeft size={16} /> Back
            </button>
          </div>
        )}

        {content()}
      </main>

      {departmentModal && (
        <AdminModal
          title={departmentModal.id ? "Edit Department" : "Add Department"}
          fields={departmentFields}
          initial={departmentModal}
          onClose={() => setDepartmentModal(null)}
          onSave={values => {
            if (departmentModal.id) {
              setDepartments(old => old.map(item =>
                item.id === departmentModal.id ? { ...item, ...values } : item
              ));
              if (selectedDepartment?.id === departmentModal.id) {
                setSelectedDepartment(old => ({ ...old, ...values }));
              }
            } else {
              setDepartments(old => [...old, {
                id: Date.now(),
                ...values,
                hod: "Not assigned"
              }]);
            }
            addEvent(`${departmentModal.id ? "Updated" : "Added"} department ${values.code}`);
            setDepartmentModal(null);
          }}
        />
      )}

      {studentModal && (
        <AdminModal
          title={studentModal.id ? "Edit Student" : "Add Student"}
          fields={studentFields}
          initial={studentModal}
          onClose={() => setStudentModal(null)}
          onSave={saveStudent}
        />
      )}

      {staffModal && (
        <AdminModal
          title={staffModal.id ? "Edit Staff" : "Add Staff"}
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
              item.id === hodModal.id ? { ...item, hod: values.hod } : item
            ));
            if (selectedDepartment?.id === hodModal.id) {
              setSelectedDepartment(old => ({ ...old, hod: values.hod }));
            }
            addEvent(`HOD updated for ${hodModal.code}`);
            setHodModal(null);
          }}
        />
      )}

      {detailStudent && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header">
              <h2>Student Details</h2>
              <button className="icon-button" onClick={() => setDetailStudent(null)}><X /></button>
            </div>
            {[
              ["Name", detailStudent.name],
              ["Student ID", detailStudent.roll],
              ["Email", detailStudent.email],
              ["Phone", detailStudent.phone],
              ["Parent Phone", detailStudent.parentPhone],
              ["Department", detailStudent.department],
              ["Admission Batch", detailStudent.batch]
            ].map(([label, value]) => (
              <p key={label}><strong>{label}:</strong> {value || "—"}</p>
            ))}
            <div className="modal-actions">
              <button className="secondary" onClick={() => setDetailStudent(null)}>Close</button>
              <button className="primary" onClick={() => {
                setStudentModal(detailStudent);
                setDetailStudent(null);
              }}><Edit size={16} /> Edit</button>
            </div>
          </div>
        </div>
      )}

      {detailStaff && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header">
              <h2>Staff Details</h2>
              <button className="icon-button" onClick={() => setDetailStaff(null)}><X /></button>
            </div>
            {[
              ["Name", detailStaff.name],
              ["Staff ID", detailStaff.staffId],
              ["Email", detailStaff.email],
              ["Phone", detailStaff.phone],
              ["Department", detailStaff.department]
            ].map(([label, value]) => (
              <p key={label}><strong>{label}:</strong> {value || "—"}</p>
            ))}
            <div className="modal-actions">
              <button className="secondary" onClick={() => setDetailStaff(null)}>Close</button>
              <button className="primary" onClick={() => {
                setStaffModal(detailStaff);
                setDetailStaff(null);
              }}><Edit size={16} /> Edit</button>
            </div>
          </div>
        </div>
      )}

      {temporaryPassword && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header">
              <h2>Temporary Password</h2>
              <button className="icon-button" onClick={() => setTemporaryPassword(null)}><X /></button>
            </div>
            <p><strong>Name:</strong> {temporaryPassword.name}</p>
            <p><strong>Account type:</strong> {temporaryPassword.type}</p>
            <p><strong>Login ID:</strong> {temporaryPassword.loginId}</p>
            <div className="password-field">
              <input readOnly value={temporaryPassword.password} />
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  navigator.clipboard?.writeText(temporaryPassword.password);
                  alert("Temporary password copied.");
                }}
              >
                Copy
              </button>
            </div>
            <p className="muted small-text">
              Preview only. This password is generated in the browser and has not been saved to an account.
            </p>
            <div className="modal-actions">
              <button className="primary" onClick={() => setTemporaryPassword(null)}>Done</button>
            </div>
          </div>
        </div>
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
