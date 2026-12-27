import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:file_picker/file_picker.dart';

const Color adminBlue = Color(0xFF3449A5);
const Color adminBg = Color(0xFFF5F7FC);
const Color adminText = Color(0xFF202B45);

final List<_AdminNotice> _sharedAdminNotices = [];
final List<_AdminEvent> _sharedAdminEvents = [];
final Map<String, String> _sharedAdminHods = {};

class AdminStudent {
  final String name;
  final String roll;
  final String email;
  final String phone;
  final String parentPhone;
  final String department;
  final String batch;

  const AdminStudent({
    required this.name,
    required this.roll,
    required this.email,
    required this.phone,
    required this.parentPhone,
    required this.department,
    required this.batch,
  });
}

class AdminStaff {
  final String name;
  final String staffId;
  final String email;
  final String phone;
  final String department;

  const AdminStaff({
    required this.name,
    required this.staffId,
    required this.email,
    required this.phone,
    required this.department,
  });
}

class _AdminNotice {
  final String id;
  final String title;
  final String fileName;
  final String createdAt;

  _AdminNotice(this.id, this.title, this.fileName, this.createdAt);
}

class _AdminEvent {
  final String id;
  final String title;
  final String details;
  final String createdAt;

  _AdminEvent(this.id, this.title, this.details, this.createdAt);
}

class AdminWorkspaceScreen extends StatefulWidget {
  final String adminId;
  final String initialPassword;
  final VoidCallback onLogout;

  const AdminWorkspaceScreen({
    super.key,
    required this.adminId,
    required this.initialPassword,
    required this.onLogout,
  });

  @override
  State<AdminWorkspaceScreen> createState() => _AdminWorkspaceScreenState();
}

class _AdminWorkspaceScreenState extends State<AdminWorkspaceScreen> {
  int _tab = 0;
  String _page = 'Home';
  String _password = '';

  String? _department;
  String? _section;
  String? _batch;

  final Set<String> _selectedStudents = {};
  final Set<String> _selectedStaff = {};
  final Set<String> _selectedHods = {};
  final Set<String> _selectedEvents = {};
  final Set<String> _selectedNotices = {};

  final List<String> _departments = ['CSE', 'Civil', 'ECE', 'EEE'];

  final Map<String, List<String>> _batches = {
    'CSE': ['2023-2027', '2024-2028'],
    'Civil': [],
    'ECE': ['2024-2028'],
    'EEE': [],
  };

  final List<AdminStudent> _students = [
    const AdminStudent(
      name: 'Arun Kumar',
      roll: 'STC24CS001',
      email: 'arun@example.com',
      phone: '9876543210',
      parentPhone: '9876543211',
      department: 'CSE',
      batch: '2024-2028',
    ),
    const AdminStudent(
      name: 'Anjali S',
      roll: 'STC24EC002',
      email: 'anjali@example.com',
      phone: '9876543212',
      parentPhone: '9876543213',
      department: 'ECE',
      batch: '2024-2028',
    ),
    const AdminStudent(
      name: 'Rahul P',
      roll: 'STC23CS015',
      email: 'rahul@example.com',
      phone: '9876543214',
      parentPhone: '9876543215',
      department: 'CSE',
      batch: '2023-2027',
    ),
  ];

  final List<AdminStaff> _staff = [];

  final List<_AdminNotice> _notices = _sharedAdminNotices;
  final List<_AdminEvent> _events = _sharedAdminEvents;
  final Map<String, String> _hods = _sharedAdminHods;

  @override
  void initState() {
    super.initState();

    _password = widget.initialPassword;

    for (final department in _departments) {
      _hods.putIfAbsent(department, () => '');
      _batches.putIfAbsent(department, () => []);
    }

    _addEvent('Admin session login', 'Admin ID: ${widget.adminId}');
  }

  String _id() {
    return DateTime.now().microsecondsSinceEpoch.toString();
  }

  String _stamp() {
    final d = DateTime.now();

    String two(int n) => n.toString().padLeft(2, '0');

    return '${two(d.day)}/${two(d.month)}/${d.year} '
        '${two(d.hour)}:${two(d.minute)}';
  }

  void _addEvent(String title, String details) {
    _events.insert(0, _AdminEvent(_id(), title, details, _stamp()));
  }

  void _message(String message) {
    if (!mounted) return;

    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(message)));
  }

  void _go(String page) {
    setState(() {
      _page = page;
      _department = null;
      _section = null;
      _batch = null;

      _tab = page == 'Home'
          ? 0
          : page == 'Notifications'
          ? 1
          : page == 'Settings'
          ? 2
          : 0;

      _clearSelections();
    });
  }

  void _clearSelections() {
    _selectedStudents.clear();
    _selectedStaff.clear();
    _selectedHods.clear();
    _selectedEvents.clear();
    _selectedNotices.clear();
  }

  bool get _isNested {
    return _department != null || _section != null || _batch != null;
  }

  void _goBack() {
    setState(() {
      if (_batch != null) {
        _batch = null;
      } else if (_section != null) {
        _section = null;
      } else if (_department != null) {
        _department = null;
      } else {
        _page = 'Home';
        _tab = 0;
      }

      _clearSelections();
    });
  }

  Future<bool> _confirmPassword(String action) async {
    final controller = TextEditingController();

    final ok = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text('Confirm $action'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Enter the current Admin password to $action.'),
            const SizedBox(height: 12),
            TextField(
              controller: controller,
              obscureText: true,
              autofocus: true,
              decoration: const InputDecoration(labelText: 'Admin password'),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () {
              Navigator.pop(dialogContext, controller.text == _password);
            },
            child: const Text('Confirm'),
          ),
        ],
      ),
    );

    await Future<void>.delayed(const Duration(milliseconds: 300));

    controller.dispose();

    if (ok == false && mounted) {
      _message('Incorrect password. Nothing was deleted.');
    }

    return ok == true;
  }

  String _generateTemporaryPassword() {
    const characters =
        'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#';
    final random = Random.secure();

    return List.generate(
      12,
      (_) => characters[random.nextInt(characters.length)],
    ).join();
  }

  Widget _temporaryPasswordSection(String password, VoidCallback onGenerate) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Divider(height: 28),
        const Align(
          alignment: Alignment.centerLeft,
          child: Text(
            'Account Access',
            style: TextStyle(fontWeight: FontWeight.bold, color: adminText),
          ),
        ),
        const SizedBox(height: 8),
        SizedBox(
          width: double.infinity,
          child: OutlinedButton.icon(
            onPressed: onGenerate,
            icon: const Icon(Icons.key),
            label: const Text('Generate Temporary Password'),
          ),
        ),
        if (password.isNotEmpty) ...[
          const SizedBox(height: 8),
          SelectableText(
            password,
            style: const TextStyle(
              fontSize: 17,
              fontWeight: FontWeight.bold,
              color: adminBlue,
              letterSpacing: 1,
            ),
          ),
          Align(
            alignment: Alignment.centerRight,
            child: TextButton.icon(
              onPressed: () {
                Clipboard.setData(ClipboardData(text: password));
                _message('Temporary password copied.');
              },
              icon: const Icon(Icons.copy, size: 16),
              label: const Text('Copy Password'),
            ),
          ),
        ],
        const Text(
          'Preview only: actual account password reset requires backend authentication.',
          style: TextStyle(fontSize: 11, color: Colors.blueGrey),
        ),
      ],
    );
  }
  // ---------------------------------------------------------
  // DEPARTMENT MANAGEMENT
  // ---------------------------------------------------------

  Future<void> _addDepartment() async {
    final controller = TextEditingController();

    final value = await showDialog<String>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Add Department'),
        content: TextField(
          controller: controller,
          autofocus: true,
          textCapitalization: TextCapitalization.words,
          decoration: const InputDecoration(
            labelText: 'Department name',
            hintText: 'Example: Mechanical',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () {
              if (controller.text.trim().isNotEmpty) {
                Navigator.pop(dialogContext, controller.text.trim());
              }
            },
            child: const Text('Add'),
          ),
        ],
      ),
    );

    await Future<void>.delayed(const Duration(milliseconds: 300));

    controller.dispose();

    if (value == null || !mounted) return;

    final name = value.trim();

    if (_departments.any((d) => d.toLowerCase() == name.toLowerCase())) {
      _message('This department already exists.');
      return;
    }

    setState(() {
      _departments.add(name);
      _batches[name] = [];
      _hods[name] = '';
    });

    _addEvent('Department added', name);
    _message('$name department added successfully.');
  }

  // ---------------------------------------------------------
  // BATCH MANAGEMENT
  // ---------------------------------------------------------

  Future<void> _addBatch() async {
    if (_department == null) return;

    final controller = TextEditingController();

    final value = await showDialog<String>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Add New Batch'),
        content: TextField(
          controller: controller,
          autofocus: true,
          decoration: const InputDecoration(
            labelText: 'Admission batch',
            hintText: 'Example: 2025-2029',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () {
              if (controller.text.trim().isNotEmpty) {
                Navigator.pop(dialogContext, controller.text.trim());
              }
            },
            child: const Text('Create Batch'),
          ),
        ],
      ),
    );

    await Future<void>.delayed(const Duration(milliseconds: 300));

    controller.dispose();

    if (value == null || !mounted) return;

    final batchName = value.trim();

    final departmentBatches = _batches[_department!]!;

    if (departmentBatches.any(
      (b) => b.toLowerCase() == batchName.toLowerCase(),
    )) {
      _message('This batch already exists.');
      return;
    }

    setState(() {
      departmentBatches.add(batchName);
      departmentBatches.sort((a, b) => b.compareTo(a));
    });

    _addEvent('Admission batch created', '$_department Â· $batchName');

    _message('New batch created.');
  }

  // ---------------------------------------------------------
  // STUDENT MANAGEMENT
  // ---------------------------------------------------------

  Future<void> _editStudent({AdminStudent? student}) async {
    if (_department == null) return;

    final name = TextEditingController(text: student?.name ?? '');

    final roll = TextEditingController(text: student?.roll ?? '');

    final email = TextEditingController(text: student?.email ?? '');

    final phone = TextEditingController(text: student?.phone ?? '');

    final parentPhone = TextEditingController(text: student?.parentPhone ?? '');

    String department = student?.department ?? _department!;
    String batch =
        student?.batch ??
        (_batches[_department!]!.isNotEmpty
            ? _batches[_department!]!.first
            : '');

    String temporaryPassword = '';

    final result = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text(student == null ? 'Add Student' : 'Edit Student'),
          content: SizedBox(
            width: 450,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextField(
                    controller: name,
                    decoration: const InputDecoration(
                      labelText: 'Student Name',
                    ),
                  ),
                  TextField(
                    controller: roll,
                    decoration: const InputDecoration(
                      labelText: 'Roll Number / Student ID',
                    ),
                  ),
                  TextField(
                    controller: email,
                    keyboardType: TextInputType.emailAddress,
                    decoration: const InputDecoration(labelText: 'Email'),
                  ),
                  TextField(
                    controller: phone,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'Phone Number',
                    ),
                  ),
                  TextField(
                    controller: parentPhone,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'Parent Phone Number',
                    ),
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    value: department,
                    decoration: const InputDecoration(labelText: 'Department'),
                    items: _departments
                        .map((d) => DropdownMenuItem(value: d, child: Text(d)))
                        .toList(),
                    onChanged: (value) {
                      if (value == null) return;

                      setDialogState(() {
                        department = value;

                        final available = _batches[department] ?? [];

                        batch = available.isNotEmpty ? available.first : '';
                      });
                    },
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    value: batch.isEmpty ? null : batch,
                    decoration: const InputDecoration(
                      labelText: 'Admission Batch',
                    ),
                    items: (_batches[department] ?? [])
                        .map((b) => DropdownMenuItem(value: b, child: Text(b)))
                        .toList(),
                    onChanged: (value) {
                      if (value != null) {
                        setDialogState(() => batch = value);
                      }
                    },
                  ),
                  if ((_batches[department] ?? []).isEmpty)
                    Align(
                      alignment: Alignment.centerLeft,
                      child: TextButton.icon(
                        onPressed: () async {
                          final newBatch = await _askForBatchName();

                          if (newBatch == null) return;

                          if (!mounted) return;

                          setState(() {
                            _batches[department]!.add(newBatch);
                          });

                          setDialogState(() {
                            batch = newBatch;
                          });
                        },
                        icon: const Icon(Icons.add),
                        label: const Text('Create a batch'),
                      ),
                    ),
                  if (student != null)
                    _temporaryPasswordSection(temporaryPassword, () {
                      setDialogState(() {
                        temporaryPassword = _generateTemporaryPassword();
                      });
                    }),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () {
                if (name.text.trim().isEmpty ||
                    roll.text.trim().isEmpty ||
                    batch.isEmpty) {
                  return;
                }

                Navigator.pop(dialogContext, true);
              },
              child: const Text('Save Student'),
            ),
          ],
        ),
      ),
    );

    await Future<void>.delayed(const Duration(milliseconds: 400));

    if (result == true && mounted) {
      final newRoll = roll.text.trim();

      final duplicate = _students.any(
        (s) =>
            s.roll.toLowerCase() == newRoll.toLowerCase() &&
            s.roll != student?.roll,
      );

      if (duplicate) {
        _message('This student ID already exists.');
      } else {
        setState(() {
          final updated = AdminStudent(
            name: name.text.trim(),
            roll: newRoll,
            email: email.text.trim(),
            phone: phone.text.trim(),
            parentPhone: parentPhone.text.trim(),
            department: department,
            batch: batch,
          );

          if (student == null) {
            _students.add(updated);
          } else {
            final index = _students.indexWhere((s) => s.roll == student.roll);

            if (index != -1) {
              _students[index] = updated;
            }
          }

          _selectedStudents.clear();
        });

        _addEvent(
          student == null ? 'Student added' : 'Student updated',
          '${name.text.trim()} Â· $newRoll',
        );

        _message(
          student == null
              ? 'Student added successfully.'
              : 'Student details updated.',
        );
      }
    }

    name.dispose();
    roll.dispose();
    email.dispose();
    phone.dispose();
    parentPhone.dispose();
  }

  Future<String?> _askForBatchName() async {
    final controller = TextEditingController();

    final value = await showDialog<String>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Create Admission Batch'),
        content: TextField(
          controller: controller,
          decoration: const InputDecoration(
            labelText: 'Batch name',
            hintText: '2025-2029',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () {
              if (controller.text.trim().isNotEmpty) {
                Navigator.pop(dialogContext, controller.text.trim());
              }
            },
            child: const Text('Create'),
          ),
        ],
      ),
    );

    await Future<void>.delayed(const Duration(milliseconds: 300));

    controller.dispose();

    if (value == null) return null;

    final batches = _batches[_department] ?? [];

    if (batches.any((b) => b.toLowerCase() == value.toLowerCase())) {
      _message('This batch already exists.');
      return null;
    }

    return value;
  }

  Future<void> _deleteStudent(AdminStudent student) async {
    final confirmed = await _confirmPassword('delete ${student.name}');

    if (!confirmed || !mounted) return;

    setState(() {
      _students.removeWhere((s) => s.roll == student.roll);
      _selectedStudents.remove(student.roll);
    });

    _addEvent('Student deleted', '${student.name} Â· ${student.roll}');

    _message('Student deleted.');
  }

  Future<void> _deleteSelectedStudents() async {
    if (_selectedStudents.isEmpty) return;

    final confirmed = await _confirmPassword('delete selected students');

    if (!confirmed || !mounted) return;

    final count = _selectedStudents.length;

    setState(() {
      _students.removeWhere((s) => _selectedStudents.contains(s.roll));

      _selectedStudents.clear();
    });

    _addEvent('Students deleted', '$count student records removed');

    _message('$count students deleted.');
  }

  // ---------------------------------------------------------
  // STAFF MANAGEMENT
  // ---------------------------------------------------------

  Future<void> _editStaff({AdminStaff? member}) async {
    if (_department == null) return;

    final name = TextEditingController(text: member?.name ?? '');

    final staffId = TextEditingController(text: member?.staffId ?? '');

    final email = TextEditingController(text: member?.email ?? '');

    final phone = TextEditingController(text: member?.phone ?? '');

    String department = member?.department ?? _department!;

    String temporaryPassword = '';

    final result = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text(member == null ? 'Add Staff' : 'Edit Staff'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: name,
                  decoration: const InputDecoration(labelText: 'Staff Name'),
                ),
                TextField(
                  controller: staffId,
                  decoration: const InputDecoration(labelText: 'Staff ID'),
                ),
                TextField(
                  controller: email,
                  keyboardType: TextInputType.emailAddress,
                  decoration: const InputDecoration(labelText: 'Email'),
                ),
                TextField(
                  controller: phone,
                  keyboardType: TextInputType.phone,
                  decoration: const InputDecoration(labelText: 'Phone Number'),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  value: department,
                  decoration: const InputDecoration(labelText: 'Department'),
                  items: _departments
                      .map((d) => DropdownMenuItem(value: d, child: Text(d)))
                      .toList(),
                  onChanged: (value) {
                    if (value != null) {
                      setDialogState(() => department = value);
                    }
                  },
                ),
                if (member != null)
                  _temporaryPasswordSection(temporaryPassword, () {
                    setDialogState(() {
                      temporaryPassword = _generateTemporaryPassword();
                    });
                  }),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () {
                if (name.text.trim().isNotEmpty &&
                    staffId.text.trim().isNotEmpty) {
                  Navigator.pop(dialogContext, true);
                }
              },
              child: const Text('Save Staff'),
            ),
          ],
        ),
      ),
    );

    if (result == true && mounted) {
      final newId = staffId.text.trim();

      final duplicate = _staff.any(
        (s) =>
            s.staffId.toLowerCase() == newId.toLowerCase() &&
            s.staffId != member?.staffId,
      );

      if (duplicate) {
        _message('This Staff ID already exists.');
      } else {
        setState(() {
          final updated = AdminStaff(
            name: name.text.trim(),
            staffId: newId,
            email: email.text.trim(),
            phone: phone.text.trim(),
            department: department,
          );

          if (member == null) {
            _staff.add(updated);
          } else {
            final index = _staff.indexWhere((s) => s.staffId == member.staffId);

            if (index != -1) {
              _staff[index] = updated;
            }

            if (_hods[member.department] == member.name ||
                _hods[member.department] == member.staffId) {
              _hods[member.department] = newId;
            }
          }

          _selectedStaff.clear();
        });

        _addEvent(
          member == null ? 'Staff added' : 'Staff updated',
          '${name.text.trim()} Â· $newId Â· $department',
        );

        _message(
          member == null
              ? 'Staff added successfully.'
              : 'Staff details updated.',
        );
      }
    }

    name.dispose();
    staffId.dispose();
    email.dispose();
    phone.dispose();
  }

  Future<void> _deleteStaffMember(AdminStaff member) async {
    final confirmed = await _confirmPassword('delete ${member.name}');

    if (!confirmed || !mounted) return;

    setState(() {
      _staff.removeWhere((s) => s.staffId == member.staffId);

      _selectedStaff.remove(member.staffId);

      if (_hods[member.department] == member.name ||
          _hods[member.department] == member.staffId) {
        _hods[member.department] = '';
      }
    });

    _addEvent('Staff deleted', '${member.name} Â· ${member.staffId}');

    _message('Staff member deleted.');
  }

  Future<void> _deleteSelectedStaff() async {
    if (_selectedStaff.isEmpty) return;

    final confirmed = await _confirmPassword('delete selected staff');

    if (!confirmed || !mounted) return;

    final count = _selectedStaff.length;

    setState(() {
      for (final member
          in _staff.where((s) => _selectedStaff.contains(s.staffId)).toList()) {
        if (_hods[member.department] == member.name ||
            _hods[member.department] == member.staffId) {
          _hods[member.department] = '';
        }
      }

      _staff.removeWhere((s) => _selectedStaff.contains(s.staffId));

      _selectedStaff.clear();
    });

    _addEvent('Staff deleted', '$count staff records removed');

    _message('$count staff members deleted.');
  }

  // ---------------------------------------------------------
  // HOD MANAGEMENT
  // ---------------------------------------------------------

  Future<void> _editHod(String department) async {
    final controller = TextEditingController(text: _hods[department] ?? '');

    final value = await showDialog<String>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text('Assign HOD Â· $department'),
        content: TextField(
          controller: controller,
          decoration: const InputDecoration(labelText: 'HOD name or Staff ID'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () {
              if (controller.text.trim().isNotEmpty) {
                Navigator.pop(dialogContext, controller.text.trim());
              }
            },
            child: const Text('Save'),
          ),
        ],
      ),
    );

    await Future<void>.delayed(const Duration(milliseconds: 300));

    controller.dispose();

    if (value != null && mounted) {
      setState(() {
        _hods[department] = value;
        _selectedHods.clear();
      });

      _addEvent('HOD assignment updated', '$department: $value');

      _message('HOD assignment updated.');
    }
  }

  Future<void> _removeHod(String department) async {
    final current = _hods[department] ?? '';

    if (current.isEmpty) {
      _message('No HOD is assigned to this department.');
      return;
    }

    final confirmed = await _confirmPassword('remove the HOD from $department');

    if (!confirmed || !mounted) return;

    setState(() {
      _hods[department] = '';
      _selectedHods.remove(department);
    });

    _addEvent('HOD removed', '$department Â· $current');

    _message('HOD assignment removed.');
  }

  Future<void> _deleteSelectedHods() async {
    if (_selectedHods.isEmpty) return;

    final confirmed = await _confirmPassword('remove selected HOD assignments');

    if (!confirmed || !mounted) return;

    final count = _selectedHods.length;

    setState(() {
      for (final department in _selectedHods) {
        _hods[department] = '';
      }

      _selectedHods.clear();
    });

    _addEvent('HOD assignments removed', '$count assignments removed');

    _message('$count HOD assignments removed.');
  }

  // ---------------------------------------------------------
  // NOTICE MANAGEMENT
  // ---------------------------------------------------------

  Future<void> _deleteSelectedNotices() async {
    if (_selectedNotices.isEmpty) return;

    final confirmed = await _confirmPassword('delete selected notices');

    if (!confirmed || !mounted) return;

    setState(() {
      _notices.removeWhere((n) => _selectedNotices.contains(n.id));

      _selectedNotices.clear();
    });

    _addEvent('Notices deleted', 'Selected notices removed');

    _message('Selected notices deleted.');
  }

  Future<void> _addNotice() async {
    final title = TextEditingController();
    PlatformFile? picked;

    final created = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('Publish Notice'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: title,
                onChanged: (_) => setDialogState(() {}),
                decoration: const InputDecoration(labelText: 'Notice title'),
              ),
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: () async {
                  final result = await FilePicker.pickFiles(type: FileType.any);

                  if (result.isEmpty || !mounted) {
                    return;
                  }

                  setDialogState(() {
                    picked = result.first;
                  });
                },
                icon: const Icon(Icons.attach_file),
                label: Text(picked?.name ?? 'Choose media from device'),
              ),
              if (picked != null)
                Align(
                  alignment: Alignment.centerLeft,
                  child: Text(
                    picked!.name,
                    style: const TextStyle(
                      fontSize: 12,
                      color: Colors.blueGrey,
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
              onPressed: title.text.trim().isEmpty && picked == null
                  ? null
                  : () => Navigator.pop(dialogContext, true),
              child: const Text('Publish'),
            ),
          ],
        ),
      ),
    );

    await Future<void>.delayed(const Duration(milliseconds: 300));

    if (created == true && mounted) {
      final noticeTitle = title.text.trim().isEmpty
          ? picked!.name
          : title.text.trim();

      setState(() {
        _notices.insert(
          0,
          _AdminNotice(
            _id(),
            noticeTitle,
            picked?.name ?? 'No attachment',
            _stamp(),
          ),
        );
      });

      _addEvent('Notice published', noticeTitle);

      _message('Notice published successfully.');
    }

    title.dispose();
  }

  // ---------------------------------------------------------
  // NOTIFICATION MANAGEMENT
  // ---------------------------------------------------------

  Future<void> _deleteSelectedEvents() async {
    if (_selectedEvents.isEmpty) return;

    final confirmed = await _confirmPassword('delete selected notifications');

    if (!confirmed || !mounted) return;

    setState(() {
      _events.removeWhere((e) => _selectedEvents.contains(e.id));

      _selectedEvents.clear();
    });

    _message('Selected notifications deleted.');
  }

  // ---------------------------------------------------------
  // PASSWORD AND LOGOUT
  // ---------------------------------------------------------

  Future<void> _changePassword() async {
    final old = TextEditingController();
    final next = TextEditingController();

    final result = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Change Admin Password'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: old,
              obscureText: true,
              decoration: const InputDecoration(labelText: 'Current password'),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: next,
              obscureText: true,
              decoration: const InputDecoration(labelText: 'New password'),
            ),
            const SizedBox(height: 8),
            const Text(
              'The new password must contain exactly 16 characters.',
              style: TextStyle(fontSize: 12, color: Colors.blueGrey),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () {
              if (old.text == _password && next.text.length == 16) {
                Navigator.pop(dialogContext, true);
              }
            },
            child: const Text('Update'),
          ),
        ],
      ),
    );

    if (result == true && mounted) {
      setState(() {
        _password = next.text;

        _addEvent(
          'Admin password changed',
          'Password changed for Admin ID: ${widget.adminId}',
        );
      });

      _message('Password updated for this session.');
    } else if (result == false && mounted) {
      if (old.text != _password) {
        _message('Current password is incorrect.');
      } else if (next.text.length != 16) {
        _message('New password must contain exactly 16 characters.');
      }
    }

    await Future<void>.delayed(const Duration(milliseconds: 300));

    old.dispose();
    next.dispose();
  }

  void _logout() {
    _addEvent('Admin session logout', 'Admin ID: ${widget.adminId}');

    widget.onLogout();
  }

  // ---------------------------------------------------------
  // COMMON UI WIDGETS
  // ---------------------------------------------------------

  Widget _heading(String title, String subtitle) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            style: const TextStyle(
              fontSize: 23,
              fontWeight: FontWeight.bold,
              color: adminText,
            ),
          ),
          const SizedBox(height: 5),
          Text(subtitle, style: const TextStyle(color: Colors.blueGrey)),
        ],
      ),
    );
  }

  Widget _menuTile(
    String title,
    String subtitle,
    IconData icon,
    VoidCallback tap,
  ) {
    return Card(
      color: Colors.white,
      elevation: 0,
      margin: const EdgeInsets.only(bottom: 10),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: const BorderSide(color: Color(0xFFE8ECF5)),
      ),
      child: ListTile(
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 5),
        leading: CircleAvatar(
          backgroundColor: const Color(0xFFEEF1FF),
          child: Icon(icon, color: adminBlue),
        ),
        title: Text(
          title,
          style: const TextStyle(fontWeight: FontWeight.w700, color: adminText),
        ),
        subtitle: Text(subtitle),
        trailing: const Icon(Icons.chevron_right),
        onTap: tap,
      ),
    );
  }

  Widget _actionButton({
    required String label,
    required IconData icon,
    required VoidCallback onPressed,
  }) {
    return OutlinedButton.icon(
      onPressed: onPressed,
      icon: Icon(icon, size: 18),
      label: Text(label),
    );
  }

  Widget _selectionActions({
    required int selectedCount,
    required int totalCount,
    required VoidCallback onSelectAll,
    required VoidCallback onCancel,
    required VoidCallback onDelete,
  }) {
    final allSelected = totalCount > 0 && selectedCount == totalCount;

    return Column(
      children: [
        Row(
          children: [
            TextButton.icon(
              onPressed: onSelectAll,
              icon: const Icon(Icons.select_all),
              label: Text(allSelected ? 'Deselect All' : 'Select All'),
            ),
            const Spacer(),
            if (selectedCount > 0)
              Text(
                '$selectedCount selected',
                style: const TextStyle(
                  color: adminBlue,
                  fontWeight: FontWeight.w600,
                ),
              ),
          ],
        ),
        if (selectedCount > 0)
          Row(
            children: [
              TextButton(onPressed: onCancel, child: const Text('Cancel')),
              const Spacer(),
              FilledButton.tonalIcon(
                onPressed: onDelete,
                icon: const Icon(Icons.delete_outline),
                label: const Text('Delete Selected'),
              ),
            ],
          ),
      ],
    );
  }

  // ---------------------------------------------------------
  // ADMIN HOME
  // ---------------------------------------------------------

  Widget _home() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _heading('Admin Dashboard', 'Welcome to EduTrack Admin Workspace.'),
        const SizedBox(height: 16),
        GridView.count(
          crossAxisCount: 2,
          crossAxisSpacing: 12,
          mainAxisSpacing: 12,
          childAspectRatio: 1,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          children: [
            _adminHomeCard(
              title: 'Departments',
              description: 'Manage departments, students, staff and HODs',
              icon: Icons.apartment,
              onTap: () => _go('Departments'),
            ),
            _adminHomeCard(
              title: 'Notices',
              description: 'Publish and manage college notices',
              icon: Icons.campaign,
              onTap: () => _go('Notices'),
            ),
          ],
        ),
      ],
    );
  }

  Widget _adminHomeCard({
    required String title,
    required String description,
    required IconData icon,
    required VoidCallback onTap,
  }) {
    return Card(
      color: Colors.white,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: BorderSide(color: Colors.grey.shade200),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: const Color(0xFFEEF1FF),
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Icon(icon, color: adminBlue, size: 28),
              ),
              const SizedBox(height: 16),
              Text(
                title,
                style: const TextStyle(
                  color: adminText,
                  fontSize: 17,
                  fontWeight: FontWeight.bold,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                description,
                style: TextStyle(color: Colors.blueGrey.shade600, fontSize: 11),
                maxLines: 3,
                overflow: TextOverflow.ellipsis,
              ),
            ],
          ),
        ),
      ),
    );
  }
  // ---------------------------------------------------------
  // DEPARTMENTS PAGE
  // ---------------------------------------------------------

  Widget _departmentsPage() {
    if (_department != null) {
      if (_section == 'Students') {
        if (_batch != null) {
          return _studentListPage();
        }

        return _batchListPage();
      }

      if (_section == 'Staff') {
        return _staffPage();
      }

      if (_section == 'HOD') {
        return _hodPage();
      }

      return _departmentPage();
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _heading('Departments', 'Choose a department to manage its records.'),
        GridView.builder(
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          itemCount: _departments.length + 1,
          gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: 2,
            crossAxisSpacing: 12,
            mainAxisSpacing: 12,
            childAspectRatio: 1,
          ),
          itemBuilder: (context, index) {
            if (index == _departments.length) {
              return InkWell(
                onTap: _addDepartment,
                borderRadius: BorderRadius.circular(16),
                child: Container(
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: adminBlue, width: 1.4),
                  ),
                  child: const Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(
                        Icons.add_circle_outline,
                        size: 36,
                        color: adminBlue,
                      ),
                      SizedBox(height: 10),
                      Text(
                        'Add Department',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          color: adminBlue,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ],
                  ),
                ),
              );
            }

            final department = _departments[index];

            final count = _students
                .where((s) => s.department == department)
                .length;

            return InkWell(
              onTap: () {
                setState(() {
                  _department = department;
                  _section = null;
                  _batch = null;
                });
              },
              borderRadius: BorderRadius.circular(16),
              child: Container(
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: const Color(0xFFE8ECF5)),
                ),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const Icon(Icons.apartment, size: 38, color: adminBlue),
                    const SizedBox(height: 12),
                    Text(
                      department,
                      style: const TextStyle(
                        fontSize: 19,
                        fontWeight: FontWeight.bold,
                        color: adminText,
                      ),
                    ),
                    const SizedBox(height: 5),
                    Text(
                      '$count students',
                      style: const TextStyle(
                        color: Colors.blueGrey,
                        fontSize: 12,
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        ),
      ],
    );
  }

  // ---------------------------------------------------------
  // DEPARTMENT DETAIL PAGE
  // ---------------------------------------------------------

  Widget _departmentPage() {
    final department = _department!;

    final studentCount = _students
        .where((s) => s.department == department)
        .length;

    final staffCount = _staff.where((s) => s.department == department).length;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _heading('$department Department', 'Manage the department records.'),
        _menuTile(
          'Students',
          '$studentCount student records',
          Icons.people,
          () {
            setState(() {
              _section = 'Students';
              _batch = null;
            });
          },
        ),
        _menuTile('Staff', '$staffCount staff records', Icons.school, () {
          setState(() {
            _section = 'Staff';
          });
        }),
        _menuTile(
          'HOD',
          (_hods[department] ?? '').isEmpty
              ? 'No HOD assigned'
              : _hods[department]!,
          Icons.manage_accounts,
          () {
            setState(() {
              _section = 'HOD';
            });
          },
        ),
      ],
    );
  }

  // ---------------------------------------------------------
  // ADMISSION BATCH LIST
  // ---------------------------------------------------------

  Widget _batchListPage() {
    final department = _department!;
    final batches = _batches[department] ?? [];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _heading(
          '$department Students',
          'Create an admission batch or select an existing batch.',
        ),
        SizedBox(
          width: double.infinity,
          child: FilledButton.icon(
            onPressed: _addBatch,
            icon: const Icon(Icons.add),
            label: const Text('Add New Batch'),
          ),
        ),
        const SizedBox(height: 16),
        if (batches.isEmpty)
          const Card(
            color: Colors.white,
            child: Padding(
              padding: EdgeInsets.all(22),
              child: Center(child: Text('No admission batches available.')),
            ),
          ),
        ...batches.map((batch) {
          final count = _students
              .where((s) => s.department == department && s.batch == batch)
              .length;

          return _menuTile(batch, '$count students', Icons.calendar_month, () {
            setState(() {
              _batch = batch;
              _selectedStudents.clear();
            });
          });
        }),
      ],
    );
  }

  // ---------------------------------------------------------
  // STUDENT LIST
  // ---------------------------------------------------------

  Widget _studentListPage() {
    final department = _department!;
    final batch = _batch!;

    final students = _students
        .where((s) => s.department == department && s.batch == batch)
        .toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _heading('$department Â· $batch', '${students.length} student records'),
        SizedBox(
          width: double.infinity,
          child: FilledButton.icon(
            onPressed: () => _editStudent(),
            icon: const Icon(Icons.person_add_alt_1),
            label: const Text('Add Student'),
          ),
        ),
        _selectionActions(
          selectedCount: _selectedStudents.length,
          totalCount: students.length,
          onSelectAll: () {
            setState(() {
              if (_selectedStudents.length == students.length &&
                  students.isNotEmpty) {
                _selectedStudents.removeAll(students.map((s) => s.roll));
              } else {
                _selectedStudents.addAll(students.map((s) => s.roll));
              }
            });
          },
          onCancel: () {
            setState(() => _selectedStudents.clear());
          },
          onDelete: _deleteSelectedStudents,
        ),
        if (students.isEmpty)
          const Card(
            color: Colors.white,
            child: Padding(
              padding: EdgeInsets.all(22),
              child: Center(child: Text('No students in this batch.')),
            ),
          ),
        ...students.map(
          (student) => Card(
            color: Colors.white,
            elevation: 0,
            margin: const EdgeInsets.only(bottom: 10),
            child: CheckboxListTile(
              value: _selectedStudents.contains(student.roll),
              onChanged: (value) {
                setState(() {
                  if (value == true) {
                    _selectedStudents.add(student.roll);
                  } else {
                    _selectedStudents.remove(student.roll);
                  }
                });
              },
              secondary: const CircleAvatar(
                backgroundColor: Color(0xFFEEF1FF),
                child: Icon(Icons.person, color: adminBlue),
              ),
              title: Text(
                student.name,
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
              subtitle: Text('${student.roll}\n${student.email}'),
              isThreeLine: true,
              controlAffinity: ListTileControlAffinity.leading,
            ),
          ),
        ),
        if (students.isNotEmpty)
          const Padding(
            padding: EdgeInsets.only(top: 4),
            child: Text(
              'Tap a student to select them. Use the edit button to update details.',
              style: TextStyle(fontSize: 12, color: Colors.blueGrey),
            ),
          ),
        ...students.map((student) => const SizedBox.shrink()),
        if (students.isNotEmpty) const SizedBox(height: 4),
        if (students.isNotEmpty) _studentEditList(students),
      ],
    );
  }

  Widget _studentEditList(List<AdminStudent> students) {
    return Column(
      children: students.map((student) {
        return Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  student.roll,
                  style: const TextStyle(color: Colors.blueGrey, fontSize: 12),
                ),
              ),
              IconButton(
                tooltip: 'View details',
                onPressed: () => _showStudent(student),
                icon: const Icon(Icons.visibility_outlined, color: adminBlue),
              ),
              IconButton(
                tooltip: 'Edit student',
                onPressed: () => _editStudent(student: student),
                icon: const Icon(Icons.edit_outlined, color: adminBlue),
              ),
              IconButton(
                tooltip: 'Delete student',
                onPressed: () => _deleteStudent(student),
                icon: const Icon(Icons.delete_outline, color: Colors.red),
              ),
            ],
          ),
        );
      }).toList(),
    );
  }

  void _showStudent(AdminStudent student) {
    showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(student.name),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Roll number: ${student.roll}'),
            Text('Email: ${student.email}'),
            Text('Phone: ${student.phone}'),
            Text('Parent phone: ${student.parentPhone}'),
            Text('Department: ${student.department}'),
            Text('Batch: ${student.batch}'),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  // ---------------------------------------------------------
  // STAFF PAGE
  // ---------------------------------------------------------

  Widget _staffPage() {
    final department = _department!;

    final members = _staff.where((s) => s.department == department).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _heading(
          '$department Staff',
          'Manage staff assigned to this department.',
        ),
        SizedBox(
          width: double.infinity,
          child: FilledButton.icon(
            onPressed: () => _editStaff(),
            icon: const Icon(Icons.person_add_alt_1),
            label: const Text('Add Staff'),
          ),
        ),
        _selectionActions(
          selectedCount: _selectedStaff.length,
          totalCount: members.length,
          onSelectAll: () {
            setState(() {
              if (_selectedStaff.length == members.length &&
                  members.isNotEmpty) {
                _selectedStaff.removeAll(members.map((s) => s.staffId));
              } else {
                _selectedStaff.addAll(members.map((s) => s.staffId));
              }
            });
          },
          onCancel: () {
            setState(() => _selectedStaff.clear());
          },
          onDelete: _deleteSelectedStaff,
        ),
        if (members.isEmpty)
          const Card(
            color: Colors.white,
            child: Padding(
              padding: EdgeInsets.all(22),
              child: Center(
                child: Text(
                  'No staff records are available for this department.',
                ),
              ),
            ),
          ),
        ...members.map(
          (member) => Card(
            color: Colors.white,
            elevation: 0,
            margin: const EdgeInsets.only(bottom: 10),
            child: CheckboxListTile(
              value: _selectedStaff.contains(member.staffId),
              onChanged: (value) {
                setState(() {
                  if (value == true) {
                    _selectedStaff.add(member.staffId);
                  } else {
                    _selectedStaff.remove(member.staffId);
                  }
                });
              },
              secondary: const CircleAvatar(
                backgroundColor: Color(0xFFEEF1FF),
                child: Icon(Icons.school, color: adminBlue),
              ),
              title: Text(
                member.name,
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
              subtitle: Text('Staff ID: ${member.staffId}\n${member.email}'),
              isThreeLine: true,
            ),
          ),
        ),
        ...members.map(
          (member) => Row(
            children: [
              Expanded(
                child: Text(
                  member.staffId,
                  style: const TextStyle(color: Colors.blueGrey, fontSize: 12),
                ),
              ),
              IconButton(
                tooltip: 'Edit staff',
                onPressed: () => _editStaff(member: member),
                icon: const Icon(Icons.edit_outlined, color: adminBlue),
              ),
              IconButton(
                tooltip: 'Delete staff',
                onPressed: () => _deleteStaffMember(member),
                icon: const Icon(Icons.delete_outline, color: Colors.red),
              ),
            ],
          ),
        ),
      ],
    );
  }

  // ---------------------------------------------------------
  // HOD PAGE
  // ---------------------------------------------------------

  Widget _hodPage() {
    final department = _department!;
    final hod = _hods[department] ?? '';

    final assigned = hod.isNotEmpty;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _heading(
          '$department Â· HOD',
          'Assign and manage the Head of Department.',
        ),
        _selectionActions(
          selectedCount: _selectedHods.contains(department) ? 1 : 0,
          totalCount: assigned ? 1 : 0,
          onSelectAll: () {
            setState(() {
              if (_selectedHods.contains(department)) {
                _selectedHods.remove(department);
              } else if (assigned) {
                _selectedHods.add(department);
              }
            });
          },
          onCancel: () {
            setState(() => _selectedHods.clear());
          },
          onDelete: _deleteSelectedHods,
        ),
        Card(
          color: Colors.white,
          elevation: 0,
          child: Padding(
            padding: const EdgeInsets.all(18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(Icons.manage_accounts, size: 38, color: adminBlue),
                const SizedBox(height: 12),
                Text(
                  assigned ? hod : 'No HOD assigned',
                  style: const TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.bold,
                    color: adminText,
                  ),
                ),
                const SizedBox(height: 5),
                Text(
                  'Department: $department',
                  style: const TextStyle(color: Colors.blueGrey),
                ),
                const SizedBox(height: 18),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () => _editHod(department),
                        icon: const Icon(Icons.edit_outlined),
                        label: Text(assigned ? 'Edit HOD' : 'Assign HOD'),
                      ),
                    ),
                    if (assigned) ...[
                      const SizedBox(width: 8),
                      IconButton(
                        tooltip: 'Remove HOD',
                        onPressed: () => _removeHod(department),
                        icon: const Icon(
                          Icons.delete_outline,
                          color: Colors.red,
                        ),
                      ),
                    ],
                  ],
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  // ---------------------------------------------------------
  // NOTICES PAGE
  // ---------------------------------------------------------

  Widget _noticesPage() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _heading(
          'College Notices',
          'Publish notices and manage their attachments.',
        ),
        SizedBox(
          width: double.infinity,
          child: OutlinedButton.icon(
            onPressed: _addNotice,
            icon: const Icon(Icons.upload_file),
            label: const Text('Upload Notice / Media'),
          ),
        ),
        _selectionActions(
          selectedCount: _selectedNotices.length,
          totalCount: _notices.length,
          onSelectAll: () {
            setState(() {
              if (_selectedNotices.length == _notices.length &&
                  _notices.isNotEmpty) {
                _selectedNotices.clear();
              } else {
                _selectedNotices.addAll(_notices.map((n) => n.id));
              }
            });
          },
          onCancel: () {
            setState(() => _selectedNotices.clear());
          },
          onDelete: _deleteSelectedNotices,
        ),
        if (_notices.isEmpty)
          const Card(
            color: Colors.white,
            child: Padding(
              padding: EdgeInsets.all(24),
              child: Center(child: Text('No notices have been published.')),
            ),
          ),
        ..._notices.map(
          (notice) => Card(
            color: Colors.white,
            elevation: 0,
            child: CheckboxListTile(
              value: _selectedNotices.contains(notice.id),
              onChanged: (value) {
                setState(() {
                  if (value == true) {
                    _selectedNotices.add(notice.id);
                  } else {
                    _selectedNotices.remove(notice.id);
                  }
                });
              },
              title: Text(
                notice.title,
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
              subtitle: Text('${notice.fileName}\n${notice.createdAt}'),
              secondary: const Icon(Icons.campaign, color: adminBlue),
              isThreeLine: true,
            ),
          ),
        ),
      ],
    );
  }

  // ---------------------------------------------------------
  // NOTIFICATIONS PAGE
  // ---------------------------------------------------------

  Widget _notificationsPage() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _heading(
          'Admin Notifications',
          'Security events and account activity.',
        ),
        _selectionActions(
          selectedCount: _selectedEvents.length,
          totalCount: _events.length,
          onSelectAll: () {
            setState(() {
              if (_selectedEvents.length == _events.length &&
                  _events.isNotEmpty) {
                _selectedEvents.clear();
              } else {
                _selectedEvents.addAll(_events.map((e) => e.id));
              }
            });
          },
          onCancel: () {
            setState(() => _selectedEvents.clear());
          },
          onDelete: _deleteSelectedEvents,
        ),
        if (_events.isEmpty)
          const Card(
            color: Colors.white,
            child: Padding(
              padding: EdgeInsets.all(24),
              child: Text('No notifications available.'),
            ),
          ),
        ..._events.map(
          (event) => Card(
            color: Colors.white,
            elevation: 0,
            child: CheckboxListTile(
              value: _selectedEvents.contains(event.id),
              onChanged: (value) {
                setState(() {
                  if (value == true) {
                    _selectedEvents.add(event.id);
                  } else {
                    _selectedEvents.remove(event.id);
                  }
                });
              },
              title: Text(
                event.title,
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
              subtitle: Text('${event.details}\n${event.createdAt}'),
              secondary: const Icon(Icons.security, color: adminBlue),
              isThreeLine: true,
            ),
          ),
        ),
        const Padding(
          padding: EdgeInsets.only(top: 8),
          child: Text(
            'Deleting notifications requires the current Admin password.',
            style: TextStyle(color: Colors.blueGrey, fontSize: 12),
          ),
        ),
      ],
    );
  }

  // ---------------------------------------------------------
  // SETTINGS PAGE
  // ---------------------------------------------------------

  Widget _settingsPage() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _heading('Settings', 'Manage your Admin account.'),
        _menuTile(
          'Change Password',
          'Update your Admin password',
          Icons.lock_reset,
          _changePassword,
        ),
        _menuTile(
          'Sign Out',
          'End the current Admin session',
          Icons.logout,
          _logout,
        ),
      ],
    );
  }

  // ---------------------------------------------------------
  // PAGE CONTENT
  // ---------------------------------------------------------

  Widget _content() {
    if (_page == 'Home') {
      return _home();
    }

    if (_page == 'Departments') {
      return _departmentsPage();
    }

    if (_page == 'Notices') {
      return _noticesPage();
    }

    if (_page == 'Notifications') {
      return _notificationsPage();
    }

    if (_page == 'Settings') {
      return _settingsPage();
    }

    return _home();
  }

  // ---------------------------------------------------------
  // BUILD
  // ---------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    final title = _batch != null
        ? '$_department Â· $_batch'
        : _section != null
        ? '$_department Â· $_section'
        : _department != null
        ? _department!
        : _page;

    return Scaffold(
      backgroundColor: adminBg,
      appBar: AppBar(
        leading: _isNested
            ? IconButton(onPressed: _goBack, icon: const Icon(Icons.arrow_back))
            : null,
        title: Text(title, style: const TextStyle(fontWeight: FontWeight.bold)),
        backgroundColor: Colors.white,
        foregroundColor: adminText,
        elevation: 0,
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: _content(),
        ),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        backgroundColor: Colors.white,
        indicatorColor: const Color(0xFFEEF1FF),
        onDestinationSelected: (index) {
          _go(['Home', 'Notifications', 'Settings'][index]);
        },
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.home_outlined),
            selectedIcon: Icon(Icons.home),
            label: 'Home',
          ),
          NavigationDestination(
            icon: Icon(Icons.notifications_outlined),
            selectedIcon: Icon(Icons.notifications),
            label: 'Notifications',
          ),
          NavigationDestination(
            icon: Icon(Icons.settings_outlined),
            selectedIcon: Icon(Icons.settings),
            label: 'Settings',
          ),
        ],
      ),
    );
  }
}
