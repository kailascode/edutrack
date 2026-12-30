import { useMemo, useState } from "react";
import {
  GraduationCap, LayoutDashboard, Users, School, Building2,
  UserRound, BookOpen, CalendarDays, Bell, LogOut, Menu,
  Plus, Search, Edit, Trash2, X, Megaphone, Settings,
  ClipboardCheck, FileText, Upload, ChevronDown
} from "lucide-react";
import "./App.css";

const initialStudents = [
  {
    id: 1,
    name: "Arun Kumar",
    roll: "STC24CS001",
    email: "arun@example.com",
    phone: "9876543210",
    parentPhone: "9876543211",
    department: "Computer Science",
    batch: "2024-2028",
  },
  {
    id: 2,
    name: "Anjali S",
    roll: "STC24EC002",
    email: "anjali@example.com",
    phone: "9876543212",
    parentPhone: "9876543213",
    department: "Electronics",
    batch: "2024-2028",
  },
  {
    id: 3,
    name: "Rahul P",
    roll: "STC23CS015",
    email: "rahul@example.com",
    phone: "9876543214",
    parentPhone: "9876543215",
    department: "Computer Science",
    batch: "2023-2027",
  },
];

const roleData = {
  Admin: {
    subtitle: "Manage your institution",
    stats: [
      ["Total Students", "1,240", Users],
      ["Total Staff", "68", School],
      ["Departments", "8", Building2],
      ["Active Classes", "32", BookOpen],
    ],
    modules: [
      ["Students", "Manage student records", Users],
      ["Staff", "Manage staff members", School],
      ["Departments", "Manage academic departments", Building2],
      ["HODs", "Manage Heads of Departments", UserRound],
      ["Classes", "Manage classes and batches", BookOpen],
      ["Timetables", "Manage academic schedules", CalendarDays],
      ["Notices", "Publish college announcements", Megaphone],
      ["Settings", "Manage system settings", Settings],
    ],
  },
  Staff: {
    subtitle: "Your teaching workspace",
    stats: [
      ["My Students", "120", Users],
      ["My Classes", "4", BookOpen],
      ["Assignments", "8", FileText],
      ["Pending Tasks", "5", ClipboardCheck],
    ],
    modules: [
      ["Attendance", "Manage student attendance", ClipboardCheck],
      ["Timetable", "View teaching schedule", CalendarDays],
      ["Study Materials", "Upload notes and materials", Upload],
      ["Assignments", "Create and manage assignments", FileText],
      ["Notices", "View college announcements", Megaphone],
      ["Students", "View your students", Users],
    ],
  },
  Student: {
    subtitle: "Your academic overview",
    stats: [
      ["Attendance", "92%", ClipboardCheck],
      ["Assignments", "5", FileText],
      ["Study Materials", "18", BookOpen],
      ["Notifications", "3", Bell],
    ],
    modules: [
      ["Attendance", "View attendance percentage", ClipboardCheck],
      ["Timetable", "View your class schedule", CalendarDays],
      ["Study Materials", "Access notes and resources", BookOpen],
      ["Assignments", "View assigned tasks", FileText],
      ["Notices", "Read college announcements", Megaphone],
      ["AI Assistant", "Get academic assistance", GraduationCap],
    ],
  },
};

const emptyStudent = {
  name: "",
  roll: "",
  email: "",
  phone: "",
  parentPhone: "",
  department: "",
  batch: "",
};

function StudentManagement({ students, setStudents }) {
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("All");
  const [batch, setBatch] = useState("All");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyStudent);

  const departments = [...new Set(students.map(s => s.department))];
  const batches = [...new Set(students.map(s => s.batch))];

  const filtered = useMemo(() => students.filter(student => {
    const matchesSearch =
      student.name.toLowerCase().includes(search.toLowerCase()) ||
      student.roll.toLowerCase().includes(search.toLowerCase());

    return matchesSearch &&
      (department === "All" || student.department === department) &&
      (batch === "All" || student.batch === batch);
  }), [students, search, department, batch]);

  function openAdd() {
    setEditingId(null);
    setForm(emptyStudent);
    setShowForm(true);
  }

  function openEdit(student) {
    setEditingId(student.id);
    setForm({ ...student });
    setShowForm(true);
  }

  function saveStudent(event) {
    event.preventDefault();

    if (!form.name.trim() || !form.roll.trim() ||
        !form.department || !form.batch) {
      alert("Please complete all required fields.");
      return;
    }

    const duplicate = students.some(s =>
      s.roll.toLowerCase() === form.roll.trim().toLowerCase() &&
      s.id !== editingId
    );

    if (duplicate) {
      alert("This roll number already exists.");
      return;
    }

    if (editingId !== null) {
      setStudents(previous => previous.map(s =>
        s.id === editingId ? { ...form, id: editingId } : s
      ));
    } else {
      setStudents(previous => [
        ...previous,
        { ...form, id: Date.now() }
      ]);
    }

    setShowForm(false);
    setForm(emptyStudent);
    setEditingId(null);
  }

  function deleteStudent(id) {
    if (window.confirm("Are you sure you want to delete this student?")) {
      setStudents(previous => previous.filter(s => s.id !== id));
    }
  }

  const grouped = filtered.reduce((groups, student) => {
    if (!groups[student.batch]) groups[student.batch] = {};
    if (!groups[student.batch][student.department]) {
      groups[student.batch][student.department] = [];
    }
    groups[student.batch][student.department].push(student);
    return groups;
  }, {});

  return (
    <div className="student-management">
      <div className="student-heading">
        <div>
          <p className="eyebrow">ADMINISTRATION</p>
          <h1>Student Management</h1>
          <p className="muted">Manage student records, batches and departments.</p>
        </div>
        <button className="primary" onClick={openAdd}>
          <Plus size={17} /> Add Student
        </button>
      </div>

      <div className="student-summary">
        <div className="student-summary-card">
          <Users size={22} />
          <div><strong>{students.length}</strong><span>Total Students</span></div>
        </div>
        <div className="student-summary-card">
          <Building2 size={22} />
          <div><strong>{departments.length}</strong><span>Departments</span></div>
        </div>
        <div className="student-summary-card">
          <CalendarDays size={22} />
          <div><strong>{batches.length}</strong><span>Admission Batches</span></div>
        </div>
      </div>

      <div className="student-toolbar">
        <div className="student-search">
          <Search size={18} />
          <input
            placeholder="Search name or roll number..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>

        <select value={batch} onChange={e => setBatch(e.target.value)}>
          <option value="All">All Batches</option>
          {batches.map(b => <option key={b}>{b}</option>)}
        </select>

        <select value={department} onChange={e => setDepartment(e.target.value)}>
          <option value="All">All Departments</option>
          {departments.map(d => <option key={d}>{d}</option>)}
        </select>
      </div>

      {Object.keys(grouped).length === 0 && (
        <div className="panel student-empty">
          <Users size={35} />
          <h3>No students found</h3>
          <p>Try changing your search or filters, or add a student.</p>
        </div>
      )}

      {Object.entries(grouped).map(([batchName, departmentsInBatch]) => (
        <div className="student-batch" key={batchName}>
          <h2><CalendarDays size={19} /> Batch {batchName}</h2>

          {Object.entries(departmentsInBatch).map(([dept, records]) => (
            <div className="panel student-department" key={dept}>
              <div className="student-department-heading">
                <h3>{dept}</h3>
                <span>{records.length} students</span>
              </div>

              <div className="student-table-wrap">
                <table className="student-table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Roll Number</th>
                      <th>Email</th>
                      <th>Phone</th>
                      <th>Parent Phone</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.map(student => (
                      <tr key={student.id}>
                        <td><strong>{student.name}</strong></td>
                        <td>{student.roll}</td>
                        <td>{student.email || "—"}</td>
                        <td>{student.phone || "—"}</td>
                        <td>{student.parentPhone || "—"}</td>
                        <td>
                          <div className="student-actions">
                            <button title="Edit" onClick={() => openEdit(student)}>
                              <Edit size={16} />
                            </button>
                            <button
                              title="Delete"
                              className="delete-action"
                              onClick={() => deleteStudent(student.id)}
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      ))}

      {showForm && (
        <div className="student-modal-backdrop">
          <form className="student-modal" onSubmit={saveStudent}>
            <div className="student-modal-heading">
              <div>
                <h2>{editingId !== null ? "Edit Student" : "Add New Student"}</h2>
                <p className="muted">Enter the student's academic and contact details.</p>
              </div>
              <button type="button" onClick={() => setShowForm(false)}>
                <X size={22} />
              </button>
            </div>

            <div className="student-form-grid">
              <label>
                Full Name *
                <input required value={form.name}
                  onChange={e => setForm({ ...form, name: e.target.value })} />
              </label>
              <label>
                University Roll Number *
                <input required value={form.roll}
                  onChange={e => setForm({ ...form, roll: e.target.value })} />
              </label>
              <label>
                Email Address
                <input type="email" value={form.email}
                  onChange={e => setForm({ ...form, email: e.target.value })} />
              </label>
              <label>
                Student Phone
                <input type="tel" value={form.phone}
                  onChange={e => setForm({ ...form, phone: e.target.value })} />
              </label>
              <label>
                Parent Phone
                <input type="tel" value={form.parentPhone}
                  onChange={e => setForm({ ...form, parentPhone: e.target.value })} />
              </label>
              <label>
                Department *
                <select required value={form.department}
                  onChange={e => setForm({ ...form, department: e.target.value })}>
                  <option value="">Select Department</option>
                  {["Computer Science", "Electronics", "Electrical", "Mechanical", "Civil"].map(d =>
                    <option key={d}>{d}</option>
                  )}
                </select>
              </label>
              <label>
                Admission Batch *
                <select required value={form.batch}
                  onChange={e => setForm({ ...form, batch: e.target.value })}>
                  <option value="">Select Batch</option>
                  {["2022-2026", "2023-2027", "2024-2028", "2025-2029", "2026-2030"].map(b =>
                    <option key={b}>{b}</option>
                  )}
                </select>
              </label>
            </div>

            <div className="student-form-actions">
              <button type="button" className="secondary"
                onClick={() => setShowForm(false)}>Cancel</button>
              <button type="submit" className="primary">
                {editingId !== null ? "Save Changes" : "Add Student"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function App() {
  const [role, setRole] = useState("Student");
  const [loggedIn, setLoggedIn] = useState(false);
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [active, setActive] = useState("Dashboard");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [students, setStudents] = useState(initialStudents);

  const current = roleData[role];

  function openModule(name) {
    setActive(name);
    setSidebarOpen(false);
  }

  function login(event) {
    event.preventDefault();
    if (!userId.trim() || !password.trim()) {
      alert("Please enter your User ID and Password.");
      return;
    }
    setLoggedIn(true);
    setActive("Dashboard");
  }

  function logout() {
    setLoggedIn(false);
    setUserId("");
    setPassword("");
    setActive("Dashboard");
  }

  const ActiveIcon =
    current.modules.find(item => item[0] === active)?.[2] || LayoutDashboard;

  if (!loggedIn) {
    return (
      <div className="login-page">
        <div className="login-brand">
          <div className="brand-icon"><GraduationCap size={30} /></div>
          <h1>EduTrack</h1>
          <p>Smart Academic Management System</p>
        </div>
        <form className="login-card" onSubmit={login}>
          <h2>Welcome back</h2>
          <p className="muted">Sign in to access your academic workspace.</p>
          <label>Login as</label>
          <select value={role} onChange={e => setRole(e.target.value)}>
            <option>Student</option><option>Staff</option><option>Admin</option>
          </select>
          <label>User ID</label>
          <input value={userId} onChange={e => setUserId(e.target.value)}
            placeholder="Enter your user ID" />
          <label>Password</label>
          <input type="password" value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder="Enter your password" />
          <button className="primary full" type="submit">Sign In</button>
          <p className="login-note">Academic management made simpler.</p>
        </form>
        <div className="login-footer">© 2026 EduTrack. All rights reserved.</div>
      </div>
    );
  }

  return (
    <div className="layout">
      <aside className={`sidebar ${sidebarOpen ? "show" : ""}`}>
        <div className="brand">
          <div className="brand-icon"><GraduationCap size={25} /></div>
          <span>EduTrack</span>
        </div>
        <div className="workspace-label">WORKSPACE</div>
        <button className={`nav-item ${active === "Dashboard" ? "selected" : ""}`}
          onClick={() => openModule("Dashboard")}>
          <LayoutDashboard size={19} /> Dashboard
        </button>
        <div className="workspace-label">
          {role === "Admin" ? "ADMINISTRATION" : "MODULES"}
        </div>
        {current.modules.map(([name, , Icon]) => (
          <button key={name}
            className={`nav-item ${active === name ? "selected" : ""}`}
            onClick={() => openModule(name)}>
            <Icon size={19} /> {name}
          </button>
        ))}
        <div className="sidebar-bottom">
          <button className="nav-item logout" onClick={logout}>
            <LogOut size={19} /> Sign Out
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <button className="menu-button"
            onClick={() => setSidebarOpen(!sidebarOpen)}><Menu /></button>
          <div className="breadcrumb">EduTrack <span>/</span> {active}</div>
          <div className="top-actions">
            <button className="icon-button"><Bell /></button>
            <div className="profile">
              <div className="avatar">{role[0]}</div>
              <div><strong>{role}</strong><small>{role} Account</small></div>
            </div>
          </div>
        </header>

        <section className="content">
          {active === "Dashboard" ? (
            <>
              <div className="welcome-row">
                <div>
                  <p className="eyebrow">{role.toUpperCase()} WORKSPACE</p>
                  <h1>Welcome to your {role} dashboard</h1>
                  <p className="muted">{current.subtitle}</p>
                </div>
                {role === "Admin" && (
                  <button className="primary" onClick={() => openModule("Students")}>
                    <Plus size={17} /> Manage Students
                  </button>
                )}
              </div>

              <div className="stats-grid">
                {current.stats.map(([title, value, Icon]) => (
                  <div className="stat-card" key={title}>
                    <div className="stat-top">
                      <span>{title}</span>
                      <div className="stat-icon"><Icon /></div>
                    </div>
                    <h2>{title === "Total Students" && role === "Admin"
                      ? students.length : value}</h2>
                    <small>Overview</small>
                  </div>
                ))}
              </div>

              <div className="section-heading">
                <div>
                  <h2>{role === "Admin" ? "Management Modules" : "Quick Access"}</h2>
                  <p className="muted">Explore your available modules</p>
                </div>
              </div>

              <div className="module-grid">
                {current.modules.map(([name, description, Icon]) => (
                  <button className="module-card" key={name}
                    onClick={() => openModule(name)}>
                    <div className="module-icon"><Icon size={23} /></div>
                    <h3>{name}</h3>
                    <p>{description}</p>
                    <span className="module-arrow">Explore →</span>
                  </button>
                ))}
              </div>

              {role === "Admin" && (
                <div className="bottom-grid">
                  <div className="panel">
                    <h3>Announcements</h3>
                    <div className="empty-state">
                      <Megaphone size={25} />
                      <p>College announcements will appear here.</p>
                      <button className="secondary"
                        onClick={() => openModule("Notices")}>Manage Notices</button>
                    </div>
                  </div>
                  <div className="panel">
                    <h3>Institution Overview</h3>
                    <div className="empty-state">
                      <Building2 size={25} />
                      <p>Manage your academic institution.</p>
                      <button className="secondary"
                        onClick={() => openModule("Departments")}>View Departments</button>
                    </div>
                  </div>
                </div>
              )}

              {role !== "Admin" && (
                <div className="bottom-grid">
                  <div className="panel">
                    <h3>Announcements</h3>
                    <div className="empty-state">
                      <Megaphone size={25} />
                      <p>Announcements will appear here.</p>
                    </div>
                  </div>
                  <div className="panel">
                    <h3>Upcoming Activities</h3>
                    <div className="empty-state">
                      <CalendarDays size={25} />
                      <p>Upcoming activities will appear here.</p>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : active === "Students" && role === "Admin" ? (
            <StudentManagement students={students} setStudents={setStudents} />
          ) : (
            <div className="panel module-placeholder">
              <div className="module-icon"><ActiveIcon size={28} /></div>
              <h2>{active}</h2>
              <p className="muted">
                {current.modules.find(item => item[0] === active)?.[1]}
              </p>
              <p className="muted">This module is ready for frontend development.</p>
              <button className="secondary"
                onClick={() => openModule("Dashboard")}>Back to Dashboard</button>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

export default App;
