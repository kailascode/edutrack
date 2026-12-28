import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:file_picker/file_picker.dart';

const Color staffBlue = Color(0xFF3449A5);
const Color staffBg = Color(0xFFF5F7FC);
const Color staffText = Color(0xFF20243A);
const Color staffMuted = Color(0xFF747B91);

class StaffWorkspaceScreen extends StatefulWidget {
  final String staffId;
  final String initialPassword;
  final ValueChanged<String> onPasswordChanged;
  final VoidCallback onLogout;

  const StaffWorkspaceScreen({
    super.key,
    required this.staffId,
    required this.initialPassword,
    required this.onPasswordChanged,
    required this.onLogout,
  });

  @override
  State<StaffWorkspaceScreen> createState() => _StaffWorkspaceScreenState();
}

class _StaffWorkspaceScreenState extends State<StaffWorkspaceScreen> {
  bool _exitDialogOpen = false;
  int _navigationIndex = 0;
  late String _currentPassword;

  final List<_StaffClass> _classes = [
    _StaffClass(
      name: 'C',
      department: 'Computer Science',
      batch: '2024 - 2028',
      subjects: ['Data Structures', 'Database Management', 'Computer Networks'],
      students: [
        _Student(
          'Akhil Raj',
          'STC24CS001',
          'akhil@example.com',
          '9876543210',
          '9876500001',
        ),
        _Student(
          'Ananya S',
          'STC24CS002',
          'ananya@example.com',
          '9876543211',
          '9876500002',
        ),
        _Student(
          'Arjun K',
          'STC24CS003',
          'arjun@example.com',
          '9876543212',
          '9876500003',
        ),
        _Student(
          'Devika P',
          'STC24CS004',
          'devika@example.com',
          '9876543213',
          '9876500004',
        ),
      ],
    ),
    _StaffClass(
      name: 'CA',
      department: 'Computer Science',
      batch: '2024 - 2028',
      subjects: ['Artificial Intelligence', 'Machine Learning'],
      students: [
        _Student(
          'Meera S',
          'STC24CA001',
          'meera@example.com',
          '9876543220',
          '9876500010',
        ),
        _Student(
          'Nikhil R',
          'STC24CA002',
          'nikhil@example.com',
          '9876543221',
          '9876500011',
        ),
        _Student(
          'Rahul M',
          'STC24CA003',
          'rahul@example.com',
          '9876543222',
          '9876500012',
        ),
      ],
    ),
    _StaffClass(
      name: 'CCB',
      department: 'Computer Science',
      batch: '2024 - 2028',
      subjects: ['Operating Systems', 'Software Engineering'],
      students: [
        _Student(
          'Aparna V',
          'STC24CCB001',
          'aparna@example.com',
          '9876543230',
          '9876500020',
        ),
        _Student(
          'Fathima N',
          'STC24CCB002',
          'fathima@example.com',
          '9876543231',
          '9876500021',
        ),
      ],
    ),
  ];

  final List<_Assignment> _assignments = [];
  final List<_Notice> _notices = [];
  final List<_Material> _materials = [];
  final List<_AttendanceRecord> _attendance = [];
  final List<_StaffNotification> _notifications = [];

  @override
  void initState() {
    super.initState();
    _currentPassword = widget.initialPassword;
    _notifications.add(
      _StaffNotification('Welcome to EduTrack Staff Workspace', DateTime.now()),
    );
  }

  String _date(DateTime value) =>
      '${value.day.toString().padLeft(2, '0')}/'
      '${value.month.toString().padLeft(2, '0')}/${value.year}';

  List<_Assignment> get _upcomingAssignments {
    final now = DateTime.now();
    return _assignments.where((a) {
      final days = a.deadline.difference(now).inDays;
      return !a.deadline.isBefore(DateTime(now.year, now.month, now.day)) &&
          days <= a.reminderDays;
    }).toList()..sort((a, b) => a.deadline.compareTo(b.deadline));
  }

  Future<bool> _confirmPassword() async {
    return _askForPassword(context, _currentPassword);
  }

  void _addNotification(String message) {
    setState(() {
      _notifications.insert(0, _StaffNotification(message, DateTime.now()));
    });
  }

  void _openPage(Widget page) {
    Navigator.push(context, MaterialPageRoute(builder: (_) => page));
  }

  Future<void> _handleSystemBack() async {
    if (!mounted) return;
    if (_navigationIndex != 0) {
      setState(() => _navigationIndex = 0);
      return;
    }
    if (_exitDialogOpen) return;
    _exitDialogOpen = true;
    try {
      final shouldExit = await showDialog<bool>(
        context: context,
        barrierDismissible: false,
        builder: (dialogContext) => AlertDialog(
          title: const Text('Exit EduTrack?'),
          content: const Text('Do you want to close the app? You will remain signed in if you cancel.'),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(dialogContext, true),
              child: const Text('Exit'),
            ),
          ],
        ),
      );
      if (shouldExit == true && mounted) await SystemNavigator.pop();
    } finally {
      _exitDialogOpen = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    final pages = [
      _buildHome(),
      _NotificationsPage(
        notifications: _notifications,
        confirmPassword: _confirmPassword,
      ),
      _MaterialsPage(
        classes: _classes,
        materials: _materials,
        confirmPassword: _confirmPassword,
        onAdd: (item) => setState(() => _materials.add(item)),
      ),
      _SettingsPage(
        staffId: widget.staffId,
        onLogout: widget.onLogout,
        onPasswordChanged: (password) {
          setState(() => _currentPassword = password);
          widget.onPasswordChanged(password);
        },
      ),
    ];

    return PopScope<Object?>(
      canPop: false,
      onPopInvokedWithResult: (didPop, result) {
        if (!didPop) _handleSystemBack();
      },
      child: Scaffold(
      backgroundColor: staffBg,
      body: SafeArea(child: pages[_navigationIndex]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _navigationIndex,
        onDestinationSelected: (index) {
          setState(() => _navigationIndex = index);
        },
        backgroundColor: Colors.white,
        indicatorColor: staffBlue.withValues(alpha: 0.12),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.home_outlined),
            selectedIcon: Icon(Icons.home, color: staffBlue),
            label: 'Home',
          ),
          NavigationDestination(
            icon: Icon(Icons.notifications_outlined),
            selectedIcon: Icon(Icons.notifications, color: staffBlue),
            label: 'Notifications',
          ),
          NavigationDestination(
            icon: Icon(Icons.menu_book_outlined),
            selectedIcon: Icon(Icons.menu_book, color: staffBlue),
            label: 'Study Materials',
          ),
          NavigationDestination(
            icon: Icon(Icons.settings_outlined),
            selectedIcon: Icon(Icons.settings, color: staffBlue),
            label: 'Settings',
          ),
        ],
      ),
      ),
    );
  }

  Widget _buildHome() {
    final reminders = _upcomingAssignments;

    return ListView(
      padding: const EdgeInsets.fromLTRB(18, 18, 18, 24),
      children: [
        Row(
          children: [
            const Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Hello, Staff',
                    style: TextStyle(
                      fontSize: 25,
                      fontWeight: FontWeight.bold,
                      color: staffText,
                    ),
                  ),
                  SizedBox(height: 5),
                  Text(
                    'Welcome to your workspace',
                    style: TextStyle(color: staffMuted, fontSize: 14),
                  ),
                ],
              ),
            ),
            IconButton(
              onPressed: () => setState(() => _navigationIndex = 1),
              icon: const Icon(
                Icons.notifications_none_rounded,
                color: staffBlue,
                size: 27,
              ),
            ),
          ],
        ),
        const SizedBox(height: 20),
        _homeBanner(),
        if (reminders.isNotEmpty) ...[
          const SizedBox(height: 20),
          const Text(
            'Assignment reminders',
            style: TextStyle(
              fontWeight: FontWeight.bold,
              fontSize: 17,
              color: staffText,
            ),
          ),
          const SizedBox(height: 10),
          ...reminders.map(_reminderCard),
        ],
        const SizedBox(height: 22),
        const Text(
          'Quick Access',
          style: TextStyle(
            fontSize: 19,
            fontWeight: FontWeight.bold,
            color: staffText,
          ),
        ),
        const SizedBox(height: 14),
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          crossAxisSpacing: 13,
          mainAxisSpacing: 13,
          childAspectRatio: 1.28,
          children: [
            _homeTile(
              'My Class',
              'Manage assigned students',
              Icons.school_outlined,
              const Color(0xFFE9EEFF),
              () => _openPage(
                _MyClassesPage(
                  classes: _classes,
                  confirmPassword: _confirmPassword,
                ),
              ),
            ),
            _homeTile(
              'Assignment',
              'Create and manage',
              Icons.assignment_outlined,
              const Color(0xFFFFF0E4),
              () => _openPage(
                _AssignmentsPage(
                  classes: _classes,
                  assignments: _assignments,
                  date: _date,
                  confirmPassword: _confirmPassword,
                  onChanged: () => setState(() {}),
                  onAddNotification: _addNotification,
                ),
              ),
            ),
            _homeTile(
              'Notice',
              'Publish class notices',
              Icons.campaign_outlined,
              const Color(0xFFE5F7EF),
              () => _openPage(
                _NoticesPage(
                  classes: _classes,
                  notices: _notices,
                  date: _date,
                  confirmPassword: _confirmPassword,
                  onChanged: () => setState(() {}),
                  onAddNotification: _addNotification,
                ),
              ),
            ),
            _homeTile(
              'Attendance',
              'Mark student attendance',
              Icons.fact_check_outlined,
              const Color(0xFFF2EAFE),
              () => _openPage(
                _AttendancePage(
                  classes: _classes,
                  records: _attendance,
                  date: _date,
                  onChanged: () => setState(() {}),
                ),
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _homeBanner() {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          colors: [Color(0xFF3449A5), Color(0xFF596CC5)],
        ),
        borderRadius: BorderRadius.circular(20),
      ),
      child: const Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Staff Workspace',
                  style: TextStyle(
                    color: Colors.white,
                    fontWeight: FontWeight.bold,
                    fontSize: 19,
                  ),
                ),
                SizedBox(height: 7),
                Text(
                  'Manage your assigned classes and academic activities.',
                  style: TextStyle(color: Colors.white70, height: 1.4),
                ),
              ],
            ),
          ),
          Icon(Icons.school_rounded, color: Colors.white, size: 48),
        ],
      ),
    );
  }

  Widget _reminderCard(_Assignment assignment) {
    final remaining = assignment.deadline.difference(DateTime.now()).inDays;
    return Card(
      elevation: 0,
      color: Colors.white,
      margin: const EdgeInsets.only(bottom: 9),
      child: ListTile(
        leading: const Icon(Icons.alarm, color: Color(0xFFB66A00)),
        title: Text(
          assignment.title,
          style: const TextStyle(fontWeight: FontWeight.bold),
        ),
        subtitle: Text(
          'Class ${assignment.className} ΓÇó Due ${_date(assignment.deadline)}',
        ),
        trailing: Text(
          remaining <= 0 ? 'Due today' : '$remaining days left',
          style: const TextStyle(
            fontSize: 11,
            color: Color(0xFFB66A00),
            fontWeight: FontWeight.bold,
          ),
        ),
      ),
    );
  }

  Widget _homeTile(
    String title,
    String subtitle,
    IconData icon,
    Color color,
    VoidCallback onTap,
  ) {
    return Material(
      color: Colors.white,
      borderRadius: BorderRadius.circular(17),
      child: InkWell(
        borderRadius: BorderRadius.circular(17),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.all(15),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(17),
            border: Border.all(color: const Color(0xFFE9ECF4)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: color,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Icon(icon, color: staffBlue, size: 25),
              ),
              const SizedBox(height: 12),
              Text(
                title,
                style: const TextStyle(
                  fontWeight: FontWeight.bold,
                  color: staffText,
                  fontSize: 15,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                subtitle,
                style: const TextStyle(color: staffMuted, fontSize: 11),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// -----------------------------------------------------------------------------
// MY CLASSES AND STUDENT MANAGEMENT
// -----------------------------------------------------------------------------

class _MyClassesPage extends StatelessWidget {
  final List<_StaffClass> classes;
  final Future<bool> Function() confirmPassword;

  const _MyClassesPage({required this.classes, required this.confirmPassword});

  @override
  Widget build(BuildContext context) {
    return _pageScaffold(
      title: 'My Class',
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          const Text(
            'Classes assigned to you',
            style: TextStyle(color: staffMuted),
          ),
          const SizedBox(height: 15),
          ...classes.map(
            (item) => Card(
              elevation: 0,
              color: Colors.white,
              margin: const EdgeInsets.only(bottom: 12),
              child: ListTile(
                contentPadding: const EdgeInsets.all(15),
                leading: CircleAvatar(
                  backgroundColor: const Color(0xFFE9EEFF),
                  child: Text(
                    item.name,
                    style: const TextStyle(
                      color: staffBlue,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
                title: Text(
                  'Class ${item.name}',
                  style: const TextStyle(fontWeight: FontWeight.bold),
                ),
                subtitle: Text(
                  '${item.department}\n${item.batch} ΓÇó ${item.students.length} students',
                ),
                isThreeLine: true,
                trailing: const Icon(Icons.arrow_forward_ios, size: 16),
                onTap: () => Navigator.push(
                  context,
                  MaterialPageRoute(
                    builder: (_) => _ClassDetailsPage(
                      staffClass: item,
                      confirmPassword: confirmPassword,
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _ClassDetailsPage extends StatefulWidget {
  final _StaffClass staffClass;
  final Future<bool> Function() confirmPassword;

  const _ClassDetailsPage({
    required this.staffClass,
    required this.confirmPassword,
  });

  @override
  State<_ClassDetailsPage> createState() => _ClassDetailsPageState();
}

class _ClassDetailsPageState extends State<_ClassDetailsPage> {
  Future<void> _editStudent(_Student? student) async {
    final name = TextEditingController(text: student?.name ?? '');
    final roll = TextEditingController(text: student?.rollNumber ?? '');
    final email = TextEditingController(text: student?.email ?? '');
    final phone = TextEditingController(text: student?.phone ?? '');
    final parentPhone = TextEditingController(text: student?.parentPhone ?? '');

    final result = await showDialog<_Student>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(student == null ? 'Add Student' : 'Edit Student'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              _editField(name, 'Student name'),
              _editField(roll, 'Student ID / Roll number'),
              _editField(email, 'Email'),
              _editField(phone, 'Phone number'),
              _editField(parentPhone, 'Parent phone number'),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () {
              if (name.text.trim().isEmpty || roll.text.trim().isEmpty) {
                _showMessage(context, 'Name and Student ID are required.');
                return;
              }
              Navigator.pop(
                dialogContext,
                _Student(
                  name.text.trim(),
                  roll.text.trim(),
                  email.text.trim(),
                  phone.text.trim(),
                  parentPhone.text.trim(),
                ),
              );
            },
            child: const Text('Save'),
          ),
        ],
      ),
    );

    await Future<void>.delayed(const Duration(milliseconds: 300));

    name.dispose();
    roll.dispose();
    email.dispose();
    phone.dispose();
    parentPhone.dispose();

    if (result == null || !mounted) return;

    if (student == null) {
      if (widget.staffClass.students.any(
        (s) => s.rollNumber.toLowerCase() == result.rollNumber.toLowerCase(),
      )) {
        _showMessage(context, 'This Student ID already exists in this class.');
        return;
      }
      setState(() => widget.staffClass.students.add(result));
      _showMessage(context, 'Student added successfully.');
    } else {
      final index = widget.staffClass.students.indexOf(student);
      if (index >= 0) {
        setState(() => widget.staffClass.students[index] = result);
        _showMessage(context, 'Student details updated.');
      }
    }
  }

  Future<void> _deleteStudent(_Student student) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Remove Student?'),
        content: Text('Remove ${student.name} from this class?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Colors.red),
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('Continue'),
          ),
        ],
      ),
    );

    if (confirmed != true || !mounted) return;
    if (!await widget.confirmPassword() || !mounted) return;

    setState(() => widget.staffClass.students.remove(student));
    _showMessage(context, 'Student removed.');
  }

  @override
  Widget build(BuildContext context) {
    final staffClass = widget.staffClass;

    return _pageScaffold(
      title: 'Class ${staffClass.name}',
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          Container(
            padding: const EdgeInsets.all(19),
            decoration: BoxDecoration(
              color: staffBlue,
              borderRadius: BorderRadius.circular(17),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Class ${staffClass.name}',
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 23,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  '${staffClass.department} ΓÇó ${staffClass.batch}',
                  style: const TextStyle(color: Colors.white70),
                ),
                const SizedBox(height: 17),
                Text(
                  '${staffClass.students.length}',
                  style: const TextStyle(
                    color: Colors.white,
                    fontWeight: FontWeight.bold,
                    fontSize: 30,
                  ),
                ),
                const Text(
                  'Total students',
                  style: TextStyle(color: Colors.white70),
                ),
              ],
            ),
          ),
          const SizedBox(height: 22),
          const Text(
            'Subjects',
            style: TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.bold,
              color: staffText,
            ),
          ),
          const SizedBox(height: 10),
          ...staffClass.subjects.map(
            (subject) => Card(
              elevation: 0,
              color: Colors.white,
              child: ListTile(
                leading: const Icon(Icons.book_outlined, color: staffBlue),
                title: Text(subject),
              ),
            ),
          ),
          const SizedBox(height: 22),
          Row(
            children: [
              Expanded(
                child: Text(
                  'Students (${staffClass.students.length})',
                  style: const TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.bold,
                    color: staffText,
                  ),
                ),
              ),
              FilledButton.icon(
                onPressed: () => _editStudent(null),
                icon: const Icon(Icons.add, size: 18),
                label: const Text('Add'),
                style: FilledButton.styleFrom(backgroundColor: staffBlue),
              ),
            ],
          ),
          const SizedBox(height: 10),
          if (staffClass.students.isEmpty)
            const _EmptyState(
              icon: Icons.people_outline,
              title: 'No students',
              message: 'Add students to this class.',
            ),
          ...staffClass.students.map(
            (student) => Card(
              elevation: 0,
              color: Colors.white,
              margin: const EdgeInsets.only(bottom: 10),
              child: ExpansionTile(
                leading: CircleAvatar(
                  backgroundColor: const Color(0xFFE9EEFF),
                  child: Text(
                    student.name.isNotEmpty
                        ? student.name[0].toUpperCase()
                        : '?',
                    style: const TextStyle(
                      color: staffBlue,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
                title: Text(
                  student.name,
                  style: const TextStyle(fontWeight: FontWeight.bold),
                ),
                subtitle: Text(student.rollNumber),
                childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
                children: [
                  _detailRow(
                    Icons.badge_outlined,
                    'Roll number',
                    student.rollNumber,
                  ),
                  _detailRow(Icons.email_outlined, 'Email', student.email),
                  _detailRow(Icons.phone_outlined, 'Phone', student.phone),
                  _detailRow(
                    Icons.family_restroom,
                    'Parent phone',
                    student.parentPhone,
                  ),
                  const SizedBox(height: 8),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.end,
                    children: [
                      TextButton.icon(
                        onPressed: () => _editStudent(student),
                        icon: const Icon(Icons.edit_outlined),
                        label: const Text('Edit'),
                      ),
                      TextButton.icon(
                        onPressed: () => _deleteStudent(student),
                        icon: const Icon(
                          Icons.delete_outline,
                          color: Colors.red,
                        ),
                        label: const Text(
                          'Remove',
                          style: TextStyle(color: Colors.red),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

// -----------------------------------------------------------------------------
// ASSIGNMENTS
// -----------------------------------------------------------------------------

class _AssignmentsPage extends StatefulWidget {
  final List<_StaffClass> classes;
  final List<_Assignment> assignments;
  final String Function(DateTime) date;
  final Future<bool> Function() confirmPassword;
  final VoidCallback onChanged;
  final void Function(String) onAddNotification;

  const _AssignmentsPage({
    required this.classes,
    required this.assignments,
    required this.date,
    required this.confirmPassword,
    required this.onChanged,
    required this.onAddNotification,
  });

  @override
  State<_AssignmentsPage> createState() => _AssignmentsPageState();
}

class _AssignmentsPageState extends State<_AssignmentsPage> {
  String _search = '';
  String? _selectedClass;
  final Set<_Assignment> _selected = {};
  bool _selectionMode = false;

  Future<void> _deleteItems(List<_Assignment> items) async {
    if (items.isEmpty) {
      _showMessage(context, 'Select assignments to delete.');
      return;
    }

    if (!await widget.confirmPassword() || !mounted) return;

    setState(() {
      widget.assignments.removeWhere(items.contains);
      _selected.clear();
      _selectionMode = false;
    });
    widget.onChanged();
    _showMessage(context, '${items.length} assignment(s) deleted.');
  }

  @override
  Widget build(BuildContext context) {
    final filteredClasses = widget.classes
        .where((c) => c.name.toLowerCase().contains(_search.toLowerCase()))
        .toList();

    final items = widget.assignments
        .where((a) => _selectedClass == null || a.className == _selectedClass)
        .toList();

    return _pageScaffold(
      title: 'Assignments',
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          _searchField(
            hint: 'Search classes...',
            onChanged: (v) => setState(() => _search = v),
          ),
          const SizedBox(height: 12),
          _classFilter(
            classes: filteredClasses,
            selected: _selectedClass,
            onSelected: (v) {
              setState(() {
                _selectedClass = v;
                _selected.clear();
                _selectionMode = false;
              });
            },
          ),
          const SizedBox(height: 16),
          SizedBox(
            width: double.infinity,
            child: FilledButton.icon(
              onPressed: _selectedClass == null
                  ? () => _showMessage(context, 'Select a class first.')
                  : _createAssignment,
              icon: const Icon(Icons.add),
              label: const Text('Create Assignment'),
              style: FilledButton.styleFrom(
                backgroundColor: staffBlue,
                padding: const EdgeInsets.symmetric(vertical: 14),
              ),
            ),
          ),
          _selectionBar(
            selectionMode: _selectionMode,
            selectedCount: _selected.length,
            totalCount: items.length,
            onToggle: () => setState(() {
              _selectionMode = !_selectionMode;
              _selected.clear();
            }),
            onSelectAll: () => setState(() {
              if (_selected.length == items.length) {
                _selected.clear();
              } else {
                _selected.addAll(items);
              }
            }),
            onDelete: () => _deleteItems(_selected.toList()),
          ),
          const SizedBox(height: 10),
          Text(
            _selectedClass == null
                ? 'All assignments'
                : 'Class $_selectedClass assignments',
            style: const TextStyle(
              fontSize: 17,
              fontWeight: FontWeight.bold,
              color: staffText,
            ),
          ),
          const SizedBox(height: 10),
          if (items.isEmpty)
            const _EmptyState(
              icon: Icons.assignment_outlined,
              title: 'No assignments found',
              message: 'Select a class and create an assignment.',
            )
          else
            ...items.map((item) {
              final selected = _selected.contains(item);
              return Card(
                elevation: 0,
                color: Colors.white,
                margin: const EdgeInsets.only(bottom: 10),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                  side: BorderSide(
                    color: selected ? staffBlue : const Color(0xFFE9ECF4),
                  ),
                ),
                child: ListTile(
                  onLongPress: () => setState(() {
                    _selectionMode = true;
                    _selected.add(item);
                  }),
                  onTap: _selectionMode
                      ? () => setState(() {
                          selected
                              ? _selected.remove(item)
                              : _selected.add(item);
                        })
                      : null,
                  leading: _selectionMode
                      ? Checkbox(
                          value: selected,
                          activeColor: staffBlue,
                          onChanged: (_) => setState(() {
                            selected
                                ? _selected.remove(item)
                                : _selected.add(item);
                          }),
                        )
                      : const CircleAvatar(
                          backgroundColor: Color(0xFFFFF0E4),
                          child: Icon(
                            Icons.assignment_outlined,
                            color: staffBlue,
                          ),
                        ),
                  title: Text(
                    item.title,
                    style: const TextStyle(fontWeight: FontWeight.bold),
                  ),
                  subtitle: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Class ${item.className}\nDue: ${widget.date(item.deadline)}\n'
                        'Reminder: ${item.reminderDays} days before\n${item.description}',
                      ),
                      if (item.attachments.isNotEmpty) ...[
                        const SizedBox(height: 8),
                        _attachmentList(item.attachments),
                      ],
                    ],
                  ),
                  isThreeLine: false,
                  trailing: _selectionMode
                      ? null
                      : IconButton(
                          icon: const Icon(
                            Icons.delete_outline,
                            color: Colors.redAccent,
                          ),
                          onPressed: () => _deleteItems([item]),
                        ),
                ),
              );
            }),
        ],
      ),
    );
  }

  Future<void> _createAssignment() async {
    final title = TextEditingController();
    final description = TextEditingController();
    DateTime deadline = DateTime.now().add(const Duration(days: 7));
    int reminderDays = 3;
    final attachments = <PlatformFile>[];

    final result = await showDialog<_Assignment>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text('Assignment for class $_selectedClass'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                _editField(title, 'Assignment title'),
                _editField(
                  description,
                  'Description / instructions',
                  maxLines: 3,
                ),
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Submission deadline'),
                  subtitle: Text(widget.date(deadline)),
                  trailing: const Icon(Icons.calendar_month),
                  onTap: () async {
                    final picked = await showDatePicker(
                      context: context,
                      initialDate: deadline,
                      firstDate: DateTime.now(),
                      lastDate: DateTime.now().add(const Duration(days: 730)),
                    );
                    if (picked != null) setDialogState(() => deadline = picked);
                  },
                ),
                DropdownButtonFormField<int>(
                  initialValue: reminderDays,
                  decoration: const InputDecoration(
                    labelText: 'Remind students before deadline',
                    border: OutlineInputBorder(),
                  ),
                  items: [1, 2, 3, 5, 7]
                      .map(
                        (d) => DropdownMenuItem(
                          value: d,
                          child: Text('$d days before'),
                        ),
                      )
                      .toList(),
                  onChanged: (v) {
                    if (v != null) setDialogState(() => reminderDays = v);
                  },
                ),
                const SizedBox(height: 12),
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    onPressed: () async {
                      final files = await _pickFiles();
                      if (files.isEmpty) return;
                      setDialogState(() {
                        for (final file in files) {
                          if (!attachments.any((f) => f.name == file.name)) {
                            attachments.add(file);
                          }
                        }
                      });
                    },
                    icon: const Icon(Icons.attach_file),
                    label: const Text('Attach Media / Files'),
                  ),
                ),
                _attachmentList(
                  attachments,
                  onRemove: (file) =>
                      setDialogState(() => attachments.remove(file)),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () {
                if (title.text.trim().isEmpty) {
                  _showMessage(context, 'Enter an assignment title.');
                  return;
                }
                Navigator.pop(
                  dialogContext,
                  _Assignment(
                    title: title.text.trim(),
                    description: description.text.trim(),
                    className: _selectedClass!,
                    deadline: deadline,
                    reminderDays: reminderDays,
                    attachments: List.of(attachments),
                  ),
                );
              },
              child: const Text('Publish'),
            ),
          ],
        ),
      ),
    );

    await Future<void>.delayed(const Duration(milliseconds: 300));

    await Future<void>.delayed(const Duration(milliseconds: 300));

    await Future<void>.delayed(const Duration(milliseconds: 300));

    title.dispose();
    description.dispose();

    if (result == null || !mounted) return;
    setState(() => widget.assignments.add(result));
    widget.onChanged();
    widget.onAddNotification(
      'New assignment "${result.title}" published for class ${result.className}.',
    );
  }
}

// -----------------------------------------------------------------------------
// NOTICES
// -----------------------------------------------------------------------------

class _NoticesPage extends StatefulWidget {
  final List<_StaffClass> classes;
  final List<_Notice> notices;
  final String Function(DateTime) date;
  final Future<bool> Function() confirmPassword;
  final VoidCallback onChanged;
  final void Function(String) onAddNotification;

  const _NoticesPage({
    required this.classes,
    required this.notices,
    required this.date,
    required this.confirmPassword,
    required this.onChanged,
    required this.onAddNotification,
  });

  @override
  State<_NoticesPage> createState() => _NoticesPageState();
}

class _NoticesPageState extends State<_NoticesPage> {
  String _search = '';
  String? _selectedClass;
  final Set<_Notice> _selected = {};
  bool _selectionMode = false;

  Future<void> _deleteItems(List<_Notice> items) async {
    if (items.isEmpty) {
      _showMessage(context, 'Select notices to delete.');
      return;
    }
    if (!await widget.confirmPassword() || !mounted) return;

    setState(() {
      widget.notices.removeWhere(items.contains);
      _selected.clear();
      _selectionMode = false;
    });
    widget.onChanged();
    _showMessage(context, '${items.length} notice(s) deleted.');
  }

  @override
  Widget build(BuildContext context) {
    final filteredClasses = widget.classes
        .where((c) => c.name.toLowerCase().contains(_search.toLowerCase()))
        .toList();
    final items = widget.notices
        .where((n) => _selectedClass == null || n.className == _selectedClass)
        .toList();

    return _pageScaffold(
      title: 'Notices',
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          _searchField(
            hint: 'Search classes...',
            onChanged: (v) => setState(() => _search = v),
          ),
          const SizedBox(height: 12),
          _classFilter(
            classes: filteredClasses,
            selected: _selectedClass,
            onSelected: (v) => setState(() {
              _selectedClass = v;
              _selected.clear();
              _selectionMode = false;
            }),
          ),
          const SizedBox(height: 16),
          SizedBox(
            width: double.infinity,
            child: FilledButton.icon(
              onPressed: _selectedClass == null
                  ? () => _showMessage(context, 'Select a class first.')
                  : _createNotice,
              icon: const Icon(Icons.add),
              label: const Text('Create Notice'),
              style: FilledButton.styleFrom(backgroundColor: staffBlue),
            ),
          ),
          _selectionBar(
            selectionMode: _selectionMode,
            selectedCount: _selected.length,
            totalCount: items.length,
            onToggle: () => setState(() {
              _selectionMode = !_selectionMode;
              _selected.clear();
            }),
            onSelectAll: () => setState(() {
              if (_selected.length == items.length) {
                _selected.clear();
              } else {
                _selected.addAll(items);
              }
            }),
            onDelete: () => _deleteItems(_selected.toList()),
          ),
          const SizedBox(height: 10),
          if (items.isEmpty)
            const _EmptyState(
              icon: Icons.campaign_outlined,
              title: 'No notices found',
              message: 'Select a class and publish a notice.',
            )
          else
            ...items.map((item) {
              final selected = _selected.contains(item);
              return Card(
                elevation: 0,
                color: Colors.white,
                margin: const EdgeInsets.only(bottom: 10),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                  side: BorderSide(
                    color: selected ? staffBlue : const Color(0xFFE9ECF4),
                  ),
                ),
                child: ListTile(
                  onLongPress: () => setState(() {
                    _selectionMode = true;
                    _selected.add(item);
                  }),
                  onTap: _selectionMode
                      ? () => setState(() {
                          selected
                              ? _selected.remove(item)
                              : _selected.add(item);
                        })
                      : null,
                  leading: _selectionMode
                      ? Checkbox(
                          value: selected,
                          activeColor: staffBlue,
                          onChanged: (_) => setState(() {
                            selected
                                ? _selected.remove(item)
                                : _selected.add(item);
                          }),
                        )
                      : const CircleAvatar(
                          backgroundColor: Color(0xFFE5F7EF),
                          child: Icon(
                            Icons.campaign_outlined,
                            color: staffBlue,
                          ),
                        ),
                  title: Text(
                    item.title,
                    style: const TextStyle(fontWeight: FontWeight.bold),
                  ),
                  subtitle: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Class ${item.className}\n${item.description}\n${widget.date(item.createdAt)}',
                      ),
                      _attachmentList(item.attachments),
                    ],
                  ),
                  isThreeLine: true,
                  trailing: _selectionMode
                      ? null
                      : IconButton(
                          icon: const Icon(
                            Icons.delete_outline,
                            color: Colors.redAccent,
                          ),
                          onPressed: () => _deleteItems([item]),
                        ),
                ),
              );
            }),
        ],
      ),
    );
  }

  Future<void> _createNotice() async {
    final title = TextEditingController();
    final description = TextEditingController();
    final attachments = <PlatformFile>[];

    final result = await showDialog<_Notice>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text('Notice for class $_selectedClass'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                _editField(title, 'Notice title'),
                _editField(description, 'Notice details', maxLines: 4),
                OutlinedButton.icon(
                  onPressed: () async {
                    final files = await _pickFiles();
                    setDialogState(() {
                      for (final file in files) {
                        if (!attachments.any((f) => f.name == file.name)) {
                          attachments.add(file);
                        }
                      }
                    });
                  },
                  icon: const Icon(Icons.attach_file),
                  label: const Text('Attach Media / Files'),
                ),
                _attachmentList(
                  attachments,
                  onRemove: (file) =>
                      setDialogState(() => attachments.remove(file)),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () {
                if (title.text.trim().isEmpty) {
                  _showMessage(context, 'Enter a notice title.');
                  return;
                }
                Navigator.pop(
                  dialogContext,
                  _Notice(
                    title: title.text.trim(),
                    description: description.text.trim(),
                    className: _selectedClass!,
                    createdAt: DateTime.now(),
                    attachments: List.of(attachments),
                  ),
                );
              },
              child: const Text('Publish'),
            ),
          ],
        ),
      ),
    );

    title.dispose();
    description.dispose();
    if (result == null || !mounted) return;

    setState(() => widget.notices.add(result));
    widget.onChanged();
    widget.onAddNotification(
      'New notice "${result.title}" published for class ${result.className}.',
    );
    _showMessage(context, 'Notice published.');
  }
}

// -----------------------------------------------------------------------------
// ATTENDANCE
// -----------------------------------------------------------------------------

class _AttendancePage extends StatefulWidget {
  final List<_StaffClass> classes;
  final List<_AttendanceRecord> records;
  final String Function(DateTime) date;
  final VoidCallback onChanged;

  const _AttendancePage({
    required this.classes,
    required this.records,
    required this.date,
    required this.onChanged,
  });

  @override
  State<_AttendancePage> createState() => _AttendancePageState();
}

class _AttendancePageState extends State<_AttendancePage> {
  String _search = '';
  String? _selectedClass;
  DateTime _selectedDate = DateTime.now();
  final Map<String, bool> _marked = {};

  @override
  Widget build(BuildContext context) {
    final filtered = widget.classes
        .where((c) => c.name.toLowerCase().contains(_search.toLowerCase()))
        .toList();
    _StaffClass? currentClass;
    for (final item in widget.classes) {
      if (item.name == _selectedClass) currentClass = item;
    }

    final present = _marked.values.where((v) => v).length;
    final absent = _marked.values.where((v) => !v).length;

    return _pageScaffold(
      title: 'Attendance',
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          _searchField(
            hint: 'Search classes...',
            onChanged: (v) => setState(() => _search = v),
          ),
          const SizedBox(height: 12),
          _classFilter(
            classes: filtered,
            selected: _selectedClass,
            onSelected: (v) => setState(() {
              _selectedClass = v;
              _loadExistingAttendance();
            }),
          ),
          const SizedBox(height: 12),
          Card(
            elevation: 0,
            color: Colors.white,
            child: ListTile(
              leading: const Icon(Icons.calendar_month, color: staffBlue),
              title: const Text('Attendance date'),
              subtitle: Text(widget.date(_selectedDate)),
              trailing: const Icon(Icons.edit_calendar),
              onTap: _pickDate,
            ),
          ),
          if (currentClass != null) ...[
            const SizedBox(height: 18),
            Row(
              children: [
                Expanded(child: _countCard('Present', present, Colors.green)),
                const SizedBox(width: 10),
                Expanded(child: _countCard('Absent', absent, Colors.redAccent)),
              ],
            ),
            const SizedBox(height: 18),
            Text(
              'Class ${currentClass.name} ΓÇó ${currentClass.students.length} students',
              style: const TextStyle(
                fontSize: 17,
                fontWeight: FontWeight.bold,
                color: staffText,
              ),
            ),
            const SizedBox(height: 10),
            ...currentClass.students.map((student) {
              final status = _marked[student.rollNumber];
              return Card(
                elevation: 0,
                color: Colors.white,
                margin: const EdgeInsets.only(bottom: 9),
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              student.name,
                              style: const TextStyle(
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                            Text(
                              student.rollNumber,
                              style: const TextStyle(
                                color: staffMuted,
                                fontSize: 12,
                              ),
                            ),
                          ],
                        ),
                      ),
                      _statusButton(
                        'P',
                        status == true,
                        Colors.green,
                        () =>
                            setState(() => _marked[student.rollNumber] = true),
                      ),
                      const SizedBox(width: 8),
                      _statusButton(
                        'A',
                        status == false,
                        Colors.redAccent,
                        () =>
                            setState(() => _marked[student.rollNumber] = false),
                      ),
                    ],
                  ),
                ),
              );
            }),
            const SizedBox(height: 10),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: _marked.length != currentClass.students.length
                    ? () => _showMessage(
                        context,
                        'Mark attendance for every student first.',
                      )
                    : _saveAttendance,
                icon: const Icon(Icons.save_outlined),
                label: const Text('Save Attendance'),
                style: FilledButton.styleFrom(backgroundColor: staffBlue),
              ),
            ),
          ] else
            const _EmptyState(
              icon: Icons.fact_check_outlined,
              title: 'Select a class',
              message: 'Search and select a class to mark attendance.',
            ),
        ],
      ),
    );
  }

  void _loadExistingAttendance() {
    _marked.clear();
    for (final record in widget.records) {
      if (record.className == _selectedClass &&
          record.date.year == _selectedDate.year &&
          record.date.month == _selectedDate.month &&
          record.date.day == _selectedDate.day) {
        _marked.addAll(record.statuses);
      }
    }
  }

  Widget _countCard(String title, int count, Color color) {
    return Container(
      padding: const EdgeInsets.all(15),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
      ),
      child: Column(
        children: [
          Text(
            '$count',
            style: TextStyle(
              fontSize: 25,
              fontWeight: FontWeight.bold,
              color: color,
            ),
          ),
          Text(title, style: const TextStyle(color: staffMuted)),
        ],
      ),
    );
  }

  Widget _statusButton(
    String label,
    bool selected,
    Color color,
    VoidCallback onTap,
  ) {
    return SizedBox(
      width: 42,
      height: 38,
      child: OutlinedButton(
        onPressed: onTap,
        style: OutlinedButton.styleFrom(
          padding: EdgeInsets.zero,
          backgroundColor: selected ? color : Colors.white,
          foregroundColor: selected ? Colors.white : color,
          side: BorderSide(color: color),
        ),
        child: Text(label, style: const TextStyle(fontWeight: FontWeight.bold)),
      ),
    );
  }

  Future<void> _pickDate() async {
    final value = await showDatePicker(
      context: context,
      initialDate: _selectedDate,
      firstDate: DateTime(2020),
      lastDate: DateTime.now().add(const Duration(days: 365)),
    );
    if (value != null) {
      setState(() {
        _selectedDate = value;
        _loadExistingAttendance();
      });
    }
  }

  void _saveAttendance() {
    final index = widget.records.indexWhere(
      (r) =>
          r.className == _selectedClass &&
          r.date.year == _selectedDate.year &&
          r.date.month == _selectedDate.month &&
          r.date.day == _selectedDate.day,
    );

    final record = _AttendanceRecord(
      className: _selectedClass!,
      date: _selectedDate,
      statuses: Map.of(_marked),
    );

    if (index >= 0) {
      widget.records[index] = record;
    } else {
      widget.records.add(record);
    }
    widget.onChanged();
    _showMessage(context, 'Attendance saved for class $_selectedClass.');
  }
}

// -----------------------------------------------------------------------------
// STUDY MATERIALS
// -----------------------------------------------------------------------------

class _MaterialsPage extends StatefulWidget {
  final List<_StaffClass> classes;
  final List<_Material> materials;
  final Future<bool> Function() confirmPassword;
  final void Function(_Material) onAdd;

  const _MaterialsPage({
    required this.classes,
    required this.materials,
    required this.confirmPassword,
    required this.onAdd,
  });

  @override
  State<_MaterialsPage> createState() => _MaterialsPageState();
}

class _MaterialsPageState extends State<_MaterialsPage> {
  String _search = '';
  String? _selectedClass;
  final Set<_Material> _selected = {};
  bool _selectionMode = false;

  Future<void> _deleteItems(List<_Material> items) async {
    if (items.isEmpty) {
      _showMessage(context, 'Select materials to delete.');
      return;
    }
    if (!await widget.confirmPassword() || !mounted) return;

    setState(() {
      widget.materials.removeWhere(items.contains);
      _selected.clear();
      _selectionMode = false;
    });
    _showMessage(context, '${items.length} material(s) deleted.');
  }

  @override
  Widget build(BuildContext context) {
    final filteredClasses = widget.classes
        .where((c) => c.name.toLowerCase().contains(_search.toLowerCase()))
        .toList();
    final items = widget.materials
        .where((m) => _selectedClass == null || m.className == _selectedClass)
        .toList();

    return _pageScaffold(
      title: 'Study Materials',
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          const Text(
            'Upload materials to your assigned class',
            style: TextStyle(color: staffMuted),
          ),
          const SizedBox(height: 14),
          _searchField(
            hint: 'Search classes...',
            onChanged: (v) => setState(() => _search = v),
          ),
          const SizedBox(height: 12),
          _classFilter(
            classes: filteredClasses,
            selected: _selectedClass,
            onSelected: (v) => setState(() {
              _selectedClass = v;
              _selected.clear();
              _selectionMode = false;
            }),
          ),
          const SizedBox(height: 16),
          SizedBox(
            width: double.infinity,
            child: FilledButton.icon(
              onPressed: _selectedClass == null
                  ? () => _showMessage(context, 'Select a class first.')
                  : _uploadMaterial,
              icon: const Icon(Icons.upload_file),
              label: const Text('Upload Study Material'),
              style: FilledButton.styleFrom(backgroundColor: staffBlue),
            ),
          ),
          _selectionBar(
            selectionMode: _selectionMode,
            selectedCount: _selected.length,
            totalCount: items.length,
            onToggle: () => setState(() {
              _selectionMode = !_selectionMode;
              _selected.clear();
            }),
            onSelectAll: () => setState(() {
              if (_selected.length == items.length) {
                _selected.clear();
              } else {
                _selected.addAll(items);
              }
            }),
            onDelete: () => _deleteItems(_selected.toList()),
          ),
          const SizedBox(height: 10),
          if (items.isEmpty)
            const _EmptyState(
              icon: Icons.menu_book_outlined,
              title: 'No materials found',
              message: 'Select a class and upload study materials.',
            )
          else
            ...items.map((item) {
              final selected = _selected.contains(item);
              return Card(
                elevation: 0,
                color: Colors.white,
                margin: const EdgeInsets.only(bottom: 10),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                  side: BorderSide(
                    color: selected ? staffBlue : const Color(0xFFE9ECF4),
                  ),
                ),
                child: ListTile(
                  onLongPress: () => setState(() {
                    _selectionMode = true;
                    _selected.add(item);
                  }),
                  onTap: _selectionMode
                      ? () => setState(() {
                          selected
                              ? _selected.remove(item)
                              : _selected.add(item);
                        })
                      : null,
                  leading: _selectionMode
                      ? Checkbox(
                          value: selected,
                          activeColor: staffBlue,
                          onChanged: (_) => setState(() {
                            selected
                                ? _selected.remove(item)
                                : _selected.add(item);
                          }),
                        )
                      : const CircleAvatar(
                          backgroundColor: Color(0xFFE9EEFF),
                          child: Icon(
                            Icons.insert_drive_file_outlined,
                            color: staffBlue,
                          ),
                        ),
                  title: Text(
                    item.title,
                    style: const TextStyle(fontWeight: FontWeight.bold),
                  ),
                  subtitle: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Class ${item.className}'),
                      _attachmentList(item.attachments),
                    ],
                  ),
                  trailing: _selectionMode
                      ? null
                      : IconButton(
                          icon: const Icon(
                            Icons.delete_outline,
                            color: Colors.redAccent,
                          ),
                          onPressed: () => _deleteItems([item]),
                        ),
                ),
              );
            }),
        ],
      ),
    );
  }

  Future<void> _uploadMaterial() async {
    final title = TextEditingController();
    final attachments = <PlatformFile>[];

    final result = await showDialog<_Material>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text('Upload to class $_selectedClass'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                _editField(title, 'Material title'),
                OutlinedButton.icon(
                  onPressed: () async {
                    final files = await _pickFiles();
                    setDialogState(() {
                      for (final file in files) {
                        if (!attachments.any((f) => f.name == file.name)) {
                          attachments.add(file);
                        }
                      }
                    });
                  },
                  icon: const Icon(Icons.upload_file),
                  label: const Text('Choose Files from Device'),
                ),
                _attachmentList(
                  attachments,
                  onRemove: (file) =>
                      setDialogState(() => attachments.remove(file)),
                ),
                const SizedBox(height: 8),
                const Text(
                  'You can select multiple files at once.',
                  style: TextStyle(fontSize: 11, color: staffMuted),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () {
                if (title.text.trim().isEmpty || attachments.isEmpty) {
                  _showMessage(
                    context,
                    'Enter a title and choose at least one file.',
                  );
                  return;
                }
                Navigator.pop(
                  dialogContext,
                  _Material(
                    title: title.text.trim(),
                    className: _selectedClass!,
                    attachments: List.of(attachments),
                  ),
                );
              },
              child: const Text('Add Material'),
            ),
          ],
        ),
      ),
    );

    title.dispose();
    if (result == null || !mounted) return;
    widget.onAdd(result);
    setState(() {});
    _showMessage(context, 'Material added for class ${result.className}.');
  }
}

// -----------------------------------------------------------------------------
// NOTIFICATIONS
// -----------------------------------------------------------------------------

class _NotificationsPage extends StatefulWidget {
  final List<_StaffNotification> notifications;
  final Future<bool> Function() confirmPassword;

  const _NotificationsPage({
    required this.notifications,
    required this.confirmPassword,
  });

  @override
  State<_NotificationsPage> createState() => _NotificationsPageState();
}

class _NotificationsPageState extends State<_NotificationsPage> {
  final Set<_StaffNotification> _selected = {};
  bool _selectionMode = false;

  Future<void> _deleteItems(List<_StaffNotification> items) async {
    if (items.isEmpty) {
      _showMessage(context, 'Select notifications to delete.');
      return;
    }
    if (!await widget.confirmPassword() || !mounted) return;

    setState(() {
      widget.notifications.removeWhere(items.contains);
      _selected.clear();
      _selectionMode = false;
    });
    _showMessage(context, '${items.length} notification(s) deleted.');
  }

  @override
  Widget build(BuildContext context) {
    final items = widget.notifications;

    return _pageScaffold(
      title: 'Notifications',
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          _selectionBar(
            selectionMode: _selectionMode,
            selectedCount: _selected.length,
            totalCount: items.length,
            onToggle: () => setState(() {
              _selectionMode = !_selectionMode;
              _selected.clear();
            }),
            onSelectAll: () => setState(() {
              if (_selected.length == items.length) {
                _selected.clear();
              } else {
                _selected.addAll(items);
              }
            }),
            onDelete: () => _deleteItems(_selected.toList()),
          ),
          if (items.isEmpty)
            const _EmptyState(
              icon: Icons.notifications_none,
              title: 'No notifications',
              message: 'Your notifications will appear here.',
            )
          else
            ...items.map((item) {
              final selected = _selected.contains(item);
              return Card(
                elevation: 0,
                color: Colors.white,
                margin: const EdgeInsets.only(bottom: 9),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                  side: BorderSide(
                    color: selected ? staffBlue : const Color(0xFFE9ECF4),
                  ),
                ),
                child: ListTile(
                  onLongPress: () => setState(() {
                    _selectionMode = true;
                    _selected.add(item);
                  }),
                  onTap: _selectionMode
                      ? () => setState(() {
                          selected
                              ? _selected.remove(item)
                              : _selected.add(item);
                        })
                      : null,
                  leading: _selectionMode
                      ? Checkbox(
                          value: selected,
                          activeColor: staffBlue,
                          onChanged: (_) => setState(() {
                            selected
                                ? _selected.remove(item)
                                : _selected.add(item);
                          }),
                        )
                      : const Icon(
                          Icons.notifications_active_outlined,
                          color: staffBlue,
                        ),
                  title: Text(item.message),
                  subtitle: Text(
                    'EduTrack ΓÇó ${_formatDateTime(item.createdAt)}',
                  ),
                  trailing: _selectionMode
                      ? null
                      : IconButton(
                          icon: const Icon(
                            Icons.delete_outline,
                            color: Colors.redAccent,
                          ),
                          onPressed: () => _deleteItems([item]),
                        ),
                ),
              );
            }),
        ],
      ),
    );
  }
}

// -----------------------------------------------------------------------------
// SETTINGS AND CHANGE PASSWORD
// -----------------------------------------------------------------------------

class _SettingsPage extends StatelessWidget {
  final String staffId;
  final VoidCallback onLogout;
  final ValueChanged<String> onPasswordChanged;

  const _SettingsPage({
    required this.staffId,
    required this.onLogout,
    required this.onPasswordChanged,
  });

  @override
  Widget build(BuildContext context) {
    return _pageScaffold(
      title: 'Settings',
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(17),
            ),
            child: Column(
              children: [
                const CircleAvatar(
                  radius: 34,
                  backgroundColor: Color(0xFFE9EEFF),
                  child: Icon(Icons.person, size: 38, color: staffBlue),
                ),
                const SizedBox(height: 12),
                const Text(
                  'Staff Account',
                  style: TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.bold,
                    color: staffText,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  'Staff ID: $staffId',
                  style: const TextStyle(color: staffMuted),
                ),
              ],
            ),
          ),
          const SizedBox(height: 15),
          Card(
            elevation: 0,
            color: Colors.white,
            child: ListTile(
              leading: const Icon(Icons.lock_outline, color: staffBlue),
              title: const Text('Change Password'),
              trailing: const Icon(Icons.arrow_forward_ios, size: 15),
              onTap: () => _changePassword(context, staffId, onPasswordChanged),
            ),
          ),
          const SizedBox(height: 20),
          SizedBox(
            width: double.infinity,
            child: OutlinedButton.icon(
              onPressed: onLogout,
              icon: const Icon(Icons.logout, color: Colors.redAccent),
              label: const Text(
                'Sign Out',
                style: TextStyle(color: Colors.redAccent),
              ),
              style: OutlinedButton.styleFrom(
                padding: const EdgeInsets.symmetric(vertical: 14),
                side: const BorderSide(color: Colors.redAccent),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

Future<void> _changePassword(
  BuildContext context,
  String loggedInStaffId,
  ValueChanged<String> onPasswordChanged,
) async {
  final idController = TextEditingController();
  final passwordController = TextEditingController();
  final confirmController = TextEditingController();
  bool obscure = true;

  final result = await showDialog<String>(
    context: context,
    builder: (dialogContext) => StatefulBuilder(
      builder: (context, setDialogState) => AlertDialog(
        title: const Text('Change Password'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              _editField(idController, 'Staff ID'),
              TextField(
                controller: passwordController,
                obscureText: obscure,
                decoration: InputDecoration(
                  labelText: 'New Password',
                  prefixIcon: const Icon(Icons.lock_outline),
                  border: const OutlineInputBorder(),
                  suffixIcon: IconButton(
                    onPressed: () => setDialogState(() => obscure = !obscure),
                    icon: Icon(
                      obscure ? Icons.visibility : Icons.visibility_off,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: confirmController,
                obscureText: true,
                decoration: const InputDecoration(
                  labelText: 'Confirm New Password',
                  prefixIcon: Icon(Icons.lock_reset),
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 8),
              const Text(
                'Enter your Staff ID and your new password.',
                style: TextStyle(fontSize: 11, color: staffMuted),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: staffBlue),
            onPressed: () {
              if (idController.text.trim().toLowerCase() !=
                  loggedInStaffId.trim().toLowerCase()) {
                _showMessage(context, 'Staff ID does not match this account.');
                return;
              }
              if (passwordController.text.length < 8) {
                _showMessage(
                  context,
                  'Password must contain at least 8 characters.',
                );
                return;
              }
              if (passwordController.text != confirmController.text) {
                _showMessage(context, 'Passwords do not match.');
                return;
              }
              Navigator.pop(dialogContext, passwordController.text);
            },
            child: const Text('Update Password'),
          ),
        ],
      ),
    ),
  );

  await Future<void>.delayed(const Duration(milliseconds: 300));

  idController.dispose();
  passwordController.dispose();
  confirmController.dispose();

  if (result != null) {
    onPasswordChanged(result);
    if (context.mounted) {
      _showMessage(context, 'Password updated for this session.');
    }
  }
}

// -----------------------------------------------------------------------------
// PASSWORD CONFIRMATION
// -----------------------------------------------------------------------------

Future<bool> _askForPassword(
  BuildContext context,
  String correctPassword,
) async {
  final controller = TextEditingController();
  bool obscure = true;

  final result = await showDialog<bool>(
    context: context,
    builder: (dialogContext) => StatefulBuilder(
      builder: (context, setDialogState) => AlertDialog(
        title: const Text('Confirm Your Password'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text(
              'Enter your current Staff password to confirm deletion.',
              style: TextStyle(color: staffMuted),
            ),
            const SizedBox(height: 14),
            TextField(
              controller: controller,
              obscureText: obscure,
              autofocus: true,
              decoration: InputDecoration(
                labelText: 'Current Password',
                border: const OutlineInputBorder(),
                prefixIcon: const Icon(Icons.lock_outline),
                suffixIcon: IconButton(
                  onPressed: () => setDialogState(() => obscure = !obscure),
                  icon: Icon(obscure ? Icons.visibility : Icons.visibility_off),
                ),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: staffBlue),
            onPressed: () {
              if (controller.text == correctPassword) {
                Navigator.pop(dialogContext, true);
              } else {
                _showMessage(context, 'Incorrect password. Try again.');
              }
            },
            child: const Text('Confirm'),
          ),
        ],
      ),
    ),
  );

  await Future<void>.delayed(const Duration(milliseconds: 300));

  controller.dispose();
  return result == true;
}

// -----------------------------------------------------------------------------
// REUSABLE UI
// -----------------------------------------------------------------------------

Widget _pageScaffold({required String title, required Widget child}) {
  return Scaffold(
    backgroundColor: staffBg,
    appBar: AppBar(
      backgroundColor: staffBg,
      elevation: 0,
      foregroundColor: staffText,
      title: Text(
        title,
        style: const TextStyle(color: staffText, fontWeight: FontWeight.bold),
      ),
    ),
    body: child,
  );
}

Widget _editField(
  TextEditingController controller,
  String label, {
  int maxLines = 1,
}) {
  return Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: TextField(
      controller: controller,
      maxLines: maxLines,
      decoration: InputDecoration(
        labelText: label,
        border: const OutlineInputBorder(),
      ),
    ),
  );
}

Widget _searchField({
  required String hint,
  required ValueChanged<String> onChanged,
}) {
  return TextField(
    onChanged: onChanged,
    decoration: InputDecoration(
      hintText: hint,
      prefixIcon: const Icon(Icons.search, color: staffMuted),
      filled: true,
      fillColor: Colors.white,
      contentPadding: const EdgeInsets.symmetric(vertical: 14),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide.none,
      ),
    ),
  );
}

Widget _classFilter({
  required List<_StaffClass> classes,
  required String? selected,
  required ValueChanged<String?> onSelected,
}) {
  return Wrap(
    spacing: 8,
    runSpacing: 8,
    children: [
      ChoiceChip(
        label: const Text('All classes'),
        selected: selected == null,
        onSelected: (_) => onSelected(null),
        selectedColor: const Color(0xFFE2E8FF),
      ),
      ...classes.map(
        (item) => ChoiceChip(
          label: Text(item.name),
          selected: selected == item.name,
          onSelected: (_) => onSelected(item.name),
          selectedColor: const Color(0xFFE2E8FF),
        ),
      ),
    ],
  );
}

Widget _selectionBar({
  required bool selectionMode,
  required int selectedCount,
  required int totalCount,
  required VoidCallback onToggle,
  required VoidCallback onSelectAll,
  required VoidCallback onDelete,
}) {
  if (totalCount == 0) return const SizedBox.shrink();

  if (!selectionMode) {
    return Align(
      alignment: Alignment.centerRight,
      child: TextButton.icon(
        onPressed: onToggle,
        icon: const Icon(Icons.checklist),
        label: const Text('Select'),
      ),
    );
  }

  return Container(
    margin: const EdgeInsets.symmetric(vertical: 8),
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
    decoration: BoxDecoration(
      color: staffBlue.withValues(alpha: 0.07),
      borderRadius: BorderRadius.circular(10),
    ),
    child: Wrap(
      crossAxisAlignment: WrapCrossAlignment.center,
      spacing: 8,
      runSpacing: 4,
      children: [
        Text(
          '$selectedCount selected',
          style: const TextStyle(color: staffBlue, fontWeight: FontWeight.w600),
        ),
        TextButton(onPressed: onSelectAll, child: const Text('Select All')),
        TextButton.icon(
          onPressed: selectedCount == 0 ? null : onDelete,
          icon: const Icon(Icons.delete_outline),
          label: const Text('Delete Selected'),
          style: TextButton.styleFrom(foregroundColor: Colors.red),
        ),
        TextButton(onPressed: onToggle, child: const Text('Cancel')),
      ],
    ),
  );
}

Widget _detailRow(IconData icon, String label, String value) {
  return Padding(
    padding: const EdgeInsets.symmetric(vertical: 7),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, size: 18, color: staffBlue),
        const SizedBox(width: 10),
        SizedBox(
          width: 100,
          child: Text(
            label,
            style: const TextStyle(color: staffMuted, fontSize: 12),
          ),
        ),
        Expanded(
          child: Text(
            value.isEmpty ? 'Not provided' : value,
            style: const TextStyle(
              color: staffText,
              fontSize: 12,
              fontWeight: FontWeight.w500,
            ),
          ),
        ),
      ],
    ),
  );
}

class _EmptyState extends StatelessWidget {
  final IconData icon;
  final String title;
  final String message;

  const _EmptyState({
    required this.icon,
    required this.title,
    required this.message,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 35, horizontal: 20),
      child: Column(
        children: [
          Icon(icon, size: 45, color: Colors.blueGrey.shade200),
          const SizedBox(height: 12),
          Text(
            title,
            style: const TextStyle(
              fontWeight: FontWeight.bold,
              color: staffText,
              fontSize: 16,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            message,
            textAlign: TextAlign.center,
            style: const TextStyle(color: staffMuted, fontSize: 13),
          ),
        ],
      ),
    );
  }
}

void _showMessage(BuildContext context, String message) {
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
}

String _formatDateTime(DateTime value) {
  return '${value.day.toString().padLeft(2, '0')}/'
      '${value.month.toString().padLeft(2, '0')}/${value.year} '
      '${value.hour.toString().padLeft(2, '0')}:'
      '${value.minute.toString().padLeft(2, '0')}';
}

Future<List<PlatformFile>> _pickFiles() async {
  try {
    return await FilePicker.pickFiles(type: FileType.any);
  } catch (e) {
    debugPrint('File selection failed: $e');
    return <PlatformFile>[];
  }
}

Widget _attachmentList(
  List<PlatformFile> files, {
  ValueChanged<PlatformFile>? onRemove,
}) {
  if (files.isEmpty) return const SizedBox.shrink();

  return Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: files.map((file) {
      return Container(
        margin: const EdgeInsets.only(top: 6),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
        decoration: BoxDecoration(
          color: staffBg,
          borderRadius: BorderRadius.circular(9),
          border: Border.all(color: Colors.black12),
        ),
        child: Row(
          children: [
            const Icon(Icons.attach_file, color: staffBlue, size: 19),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                file.name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  color: staffText,
                  fontWeight: FontWeight.w600,
                  fontSize: 12,
                ),
              ),
            ),
            if (onRemove != null)
              IconButton(
                visualDensity: VisualDensity.compact,
                icon: const Icon(Icons.close, size: 18),
                onPressed: () => onRemove(file),
              ),
          ],
        ),
      );
    }).toList(),
  );
}

// -----------------------------------------------------------------------------
// DATA MODELS
// -----------------------------------------------------------------------------

class _StaffClass {
  final String name;
  final String department;
  final String batch;
  final List<String> subjects;
  final List<_Student> students;

  _StaffClass({
    required this.name,
    required this.department,
    required this.batch,
    required this.subjects,
    required this.students,
  });
}

class _Student {
  final String name;
  final String rollNumber;
  final String email;
  final String phone;
  final String parentPhone;

  _Student(
    this.name,
    this.rollNumber,
    this.email,
    this.phone, [
    this.parentPhone = '',
  ]);
}

class _Assignment {
  final String title;
  final String description;
  final String className;
  final DateTime deadline;
  final int reminderDays;
  final List<PlatformFile> attachments;

  _Assignment({
    required this.title,
    required this.description,
    required this.className,
    required this.deadline,
    required this.reminderDays,
    this.attachments = const [],
  });
}

class _Notice {
  final String title;
  final String description;
  final String className;
  final DateTime createdAt;
  final List<PlatformFile> attachments;

  _Notice({
    required this.title,
    required this.description,
    required this.className,
    required this.createdAt,
    this.attachments = const [],
  });
}

class _Material {
  final String title;
  final String className;
  final List<PlatformFile> attachments;

  _Material({
    required this.title,
    required this.className,
    this.attachments = const [],
  });
}

class _StaffNotification {
  final String message;
  final DateTime createdAt;

  _StaffNotification(this.message, this.createdAt);
}

class _AttendanceRecord {
  final String className;
  final DateTime date;
  final Map<String, bool> statuses;

  _AttendanceRecord({
    required this.className,
    required this.date,
    required this.statuses,
  });
}