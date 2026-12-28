import 'dart:async';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:file_picker/file_picker.dart';

import 'admin_excel_import.dart';

const Color adminBlue = Color(0xFF3449A5);
const Color adminBg = Color(0xFFF5F7FC);
const Color adminText = Color(0xFF202B45);

final List<_AdminNotice> _sharedAdminNotices = [];
final List<_AdminEvent> _sharedAdminEvents = [];
final Map<String, String> _sharedAdminHods = {};

class AdminStudent {
  final String name, roll, email, phone, parentPhone, department, batch;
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
  final String name, staffId, email, phone, department;
  const AdminStaff({
    required this.name,
    required this.staffId,
    required this.email,
    required this.phone,
    required this.department,
  });
}

class _TemporaryCredential {
  final String password;
  final DateTime expiresAt;
  const _TemporaryCredential(this.password, this.expiresAt);
  bool get expired => !DateTime.now().isBefore(expiresAt);
  Duration get remaining => expiresAt.difference(DateTime.now());
}

class _AdminNotice {
  final String id, title, fileName, createdAt;
  _AdminNotice(this.id, this.title, this.fileName, this.createdAt);
}

class _AdminEvent {
  final String id, title, details, createdAt;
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
  bool _exitDialogOpen = false;
  int _tab = 0;
  String _page = 'Home';
  String _password = '';
  String? _department, _section, _batch;
  Timer? _credentialTimer;

  final Set<String> _selectedStudents = {};
  final Set<String> _selectedStaff = {};
  final Set<String> _selectedHods = {};
  final Set<String> _selectedEvents = {};
  final Set<String> _selectedNotices = {};
  final Map<String, _TemporaryCredential> _studentCredentials = {};
  final Map<String, String> _staffTemporaryPasswords = {};

  final List<String> _departments = ['CSE', 'Civil', 'ECE', 'EEE'];
  final Map<String, List<String>> _batches = {
    'CSE': ['2023-2027', '2024-2028'],
    'Civil': [],
    'ECE': ['2024-2028'],
    'EEE': [],
  };

  final List<AdminStudent> _students = [
    const AdminStudent(name: 'Arun Kumar', roll: 'STC24CS001', email: 'arun@example.com', phone: '9876543210', parentPhone: '9876543211', department: 'CSE', batch: '2024-2028'),
    const AdminStudent(name: 'Anjali S', roll: 'STC24EC002', email: 'anjali@example.com', phone: '9876543212', parentPhone: '9876543213', department: 'ECE', batch: '2024-2028'),
    const AdminStudent(name: 'Rahul P', roll: 'STC23CS015', email: 'rahul@example.com', phone: '9876543214', parentPhone: '9876543215', department: 'CSE', batch: '2023-2027'),
  ];
  final List<AdminStaff> _staff = [];
  final List<_AdminNotice> _notices = _sharedAdminNotices;
  final List<_AdminEvent> _events = _sharedAdminEvents;
  final Map<String, String> _hods = _sharedAdminHods;

  @override
  void initState() {
    super.initState();
    _password = widget.initialPassword;
    for (final d in _departments) {
      _hods.putIfAbsent(d, () => '');
      _batches.putIfAbsent(d, () => []);
    }
    _addEvent('Admin session login', 'Admin ID: ${widget.adminId}');
    _credentialTimer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted && _studentCredentials.isNotEmpty) setState(() {});
    });
  }

  @override
  void dispose() {
    _credentialTimer?.cancel();
    super.dispose();
  }

  String _id() => DateTime.now().microsecondsSinceEpoch.toString();
  String _stamp() {
    final d = DateTime.now();
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(d.day)}/${two(d.month)}/${d.year} ${two(d.hour)}:${two(d.minute)}';
  }
  void _addEvent(String title, String details) => _events.insert(0, _AdminEvent(_id(), title, details, _stamp()));
  void _message(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  }
  void _go(String page) {
    setState(() {
      _page = page;
      _department = null;
      _section = null;
      _batch = null;
      _tab = page == 'Home' ? 0 : page == 'Notifications' ? 1 : page == 'Settings' ? 2 : 0;
      _clearSelections();
    });
  }
  void _clearSelections() {
    _selectedStudents.clear(); _selectedStaff.clear(); _selectedHods.clear();
    _selectedEvents.clear(); _selectedNotices.clear();
  }
  bool get _isNested => _department != null || _section != null || _batch != null;
  void _goBack() {
    setState(() {
      if (_batch != null) { _batch = null; }
      else if (_section != null) { _section = null; }
      else if (_department != null) { _department = null; }
      else { _page = 'Home'; _tab = 0; }
      _clearSelections();
    });
  }

  Future<void> _handleSystemBack() async {
    if (!mounted) return;
    if (_isNested) { _goBack(); return; }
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
            TextButton(onPressed: () => Navigator.pop(dialogContext, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(dialogContext, true), child: const Text('Exit')),
          ],
        ),
      );
      if (shouldExit == true && mounted) await SystemNavigator.pop();
    } finally {
      _exitDialogOpen = false;
    }
  }

  Future<bool> _confirmPassword(String action) async {
    final c = TextEditingController();
    final ok = await showDialog<bool>(context: context, builder: (ctx) => AlertDialog(
      title: Text('Confirm $action'),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Enter the current Admin password to $action.'), const SizedBox(height: 12),
        TextField(controller: c, obscureText: true, autofocus: true, decoration: const InputDecoration(labelText: 'Admin password')),
      ]),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(ctx, c.text == _password), child: const Text('Confirm'))],
    ));
    c.dispose();
    if (ok == false) _message('Incorrect password. Nothing was deleted.');
    return ok == true;
  }

  String _generateTemporaryPassword() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#';
    final random = Random.secure();
    return List.generate(12, (_) => chars[random.nextInt(chars.length)]).join();
  }

  Future<void> _generateStudentTemporaryPassword(AdminStudent student) async {
    final password = _generateTemporaryPassword();
    final expiry = DateTime.now().add(const Duration(minutes: 5));
    setState(() => _studentCredentials[student.roll] = _TemporaryCredential(password, expiry));
    _addEvent('Student temporary password generated', '${student.roll}; expires in 5 minutes');
    await showDialog<void>(context: context, builder: (ctx) => AlertDialog(
      title: const Text('Temporary Student Password'),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(student.name, style: const TextStyle(fontWeight: FontWeight.bold)),
        Text('Student ID: ${student.roll}'), const SizedBox(height: 12),
        SelectableText(password, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold, color: adminBlue, letterSpacing: 1)),
        const SizedBox(height: 10),
        const Text('Valid for 5 minutes from generation. The student must set a new password after logging in.', style: TextStyle(fontSize: 12)),
        const SizedBox(height: 8),
        const Text('Frontend preview only: login acceptance and expiry must be enforced by your authentication backend.', style: TextStyle(fontSize: 11, color: Colors.redAccent)),
      ]),
      actions: [TextButton(onPressed: () { Clipboard.setData(ClipboardData(text: password)); Navigator.pop(ctx); _message('Temporary password copied.'); }, child: const Text('Copy & Close')),
        FilledButton(onPressed: () => Navigator.pop(ctx), child: const Text('Done'))],
    ));
  }

  Widget _credentialInfo(String roll) {
    final credential = _studentCredentials[roll];
    if (credential == null) return const SizedBox.shrink();
    if (credential.expired) {
      return const Padding(
        padding: EdgeInsets.only(bottom: 6),
        child: Text('Temporary password expired', style: TextStyle(color: Colors.red, fontSize: 11)),
      );
    }
    final seconds = credential.remaining.inSeconds;
    final time = '${(seconds ~/ 60).toString().padLeft(2, '0')}:${(seconds % 60).toString().padLeft(2, '0')}';
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(color: const Color(0xFFFFF5E8), borderRadius: BorderRadius.circular(10)),
        child: Row(children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('5-minute temporary password', style: TextStyle(fontSize: 10, color: Colors.deepOrange, fontWeight: FontWeight.w700)),
            SelectableText(credential.password, style: const TextStyle(fontSize: 14, color: adminText, fontWeight: FontWeight.bold, letterSpacing: 1)),
            Text('Expires in $time', style: const TextStyle(fontSize: 10, color: Colors.deepOrange)),
          ])),
          IconButton(tooltip: 'Copy temporary password', onPressed: () { Clipboard.setData(ClipboardData(text: credential.password)); _message('Temporary password copied.'); }, icon: const Icon(Icons.copy, color: adminBlue)),
        ]),
      ),
    );
  }

  // Departments and admission batches
  Future<void> _addDepartment() async {
    final c = TextEditingController();
    final value = await showDialog<String>(context: context, builder: (ctx) => AlertDialog(
      title: const Text('Add Department'), content: TextField(controller: c, autofocus: true, textCapitalization: TextCapitalization.words,
        decoration: const InputDecoration(labelText: 'Department name', hintText: 'Example: Mechanical')),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
        FilledButton(onPressed: () { if (c.text.trim().isNotEmpty) Navigator.pop(ctx, c.text.trim()); }, child: const Text('Add'))],
    ));
    c.dispose();
    if (value == null || !mounted) return;
    if (_departments.any((d) => d.toLowerCase() == value.toLowerCase())) { _message('This department already exists.'); return; }
    setState(() { _departments.add(value); _batches[value] = []; _hods[value] = ''; });
    _addEvent('Department added', value); _message('$value department added.');
  }

  Future<String?> _chooseBatch(String department) async {
    int? admission = 2025;
    int? graduation = 2029;
    final years = List<int>.generate(51, (i) => 2000 + i);
    return showDialog<String>(context: context, builder: (ctx) => StatefulBuilder(builder: (ctx, setDialog) => AlertDialog(
      title: const Text('Create Admission Batch'),
      content: Column(mainAxisSize: MainAxisSize.min, children: [
        Align(alignment: Alignment.centerLeft, child: Text('Department: $department', style: const TextStyle(fontWeight: FontWeight.w600))),
        const SizedBox(height: 12),
        DropdownButtonFormField<int>(value: admission, decoration: const InputDecoration(labelText: 'Admission Year'),
          items: years.map((y) => DropdownMenuItem(value: y, child: Text('$y'))).toList(),
          onChanged: (v) { if (v == null) return; setDialog(() { admission = v; if (graduation != null && graduation! <= v) graduation = v + 4; }); }),
        const SizedBox(height: 12),
        DropdownButtonFormField<int>(value: graduation, decoration: const InputDecoration(labelText: 'Graduation Year'),
          items: years.where((y) => admission == null || y > admission!).map((y) => DropdownMenuItem(value: y, child: Text('$y'))).toList(),
          onChanged: (v) => setDialog(() => graduation = v)),
        const SizedBox(height: 12),
        Text('Batch: ${admission ?? '—'}-${graduation ?? '—'}', style: const TextStyle(fontWeight: FontWeight.bold, color: adminBlue)),
      ]),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
        FilledButton(onPressed: admission != null && graduation != null && graduation! > admission! ? () => Navigator.pop(ctx, '$admission-$graduation') : null, child: const Text('Create Batch'))],
    )));
  }

  Future<void> _addBatch() async {
    if (_department == null) return;
    final department = _department!;
    final value = await _chooseBatch(department);
    if (value == null || !mounted) return;
    final batches = _batches.putIfAbsent(department, () => []);
    if (batches.contains(value)) { _message('This batch already exists.'); return; }
    setState(() { batches.add(value); batches.sort((a, b) => b.compareTo(a)); });
    _addEvent('Admission batch created', '$department · $value'); _message('New batch created.');
  }

  // Student add/edit/import
  Future<void> _editStudent({AdminStudent? student}) async {
    final name = TextEditingController(text: student?.name ?? '');
    final roll = TextEditingController(text: student?.roll ?? '');
    final email = TextEditingController(text: student?.email ?? '');
    final phone = TextEditingController(text: student?.phone ?? '');
    final parent = TextEditingController(text: student?.parentPhone ?? '');
    String department = student?.department ?? _department ?? _departments.first;
    String batch = student?.batch ?? ((_batches[department] ?? []).isNotEmpty ? _batches[department]!.first : '');
    final result = await showDialog<bool>(context: context, builder: (ctx) => StatefulBuilder(builder: (ctx, setDialog) => AlertDialog(
      title: Text(student == null ? 'Add Student' : 'Edit Student'),
      content: SizedBox(width: 460, child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        TextField(controller: name, decoration: const InputDecoration(labelText: 'Student Name')),
        TextField(controller: roll, decoration: const InputDecoration(labelText: 'Roll Number / Student ID')),
        TextField(controller: email, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: 'Email')),
        TextField(controller: phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Phone Number')),
        TextField(controller: parent, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Parent Phone Number')),
        const SizedBox(height: 12),
        DropdownButtonFormField<String>(value: department, decoration: const InputDecoration(labelText: 'Department'),
          items: _departments.map((d) => DropdownMenuItem(value: d, child: Text(d))).toList(),
          onChanged: (v) { if (v == null) return; setDialog(() { department = v; final bs = _batches[v] ?? []; batch = bs.isNotEmpty ? bs.first : ''; }); }),
        const SizedBox(height: 10),
        DropdownButtonFormField<String>(value: batch.isEmpty ? null : batch, decoration: const InputDecoration(labelText: 'Admission Batch'),
          items: (_batches[department] ?? []).map((b) => DropdownMenuItem(value: b, child: Text(b))).toList(),
          onChanged: (v) { if (v != null) setDialog(() => batch = v); }),
        Align(alignment: Alignment.centerLeft, child: TextButton.icon(onPressed: () async {
          final newBatch = await _chooseBatch(department);
          if (newBatch == null || !mounted) return;
          final bs = _batches.putIfAbsent(department, () => []);
          if (!bs.contains(newBatch)) setState(() => bs.add(newBatch));
          setDialog(() => batch = newBatch);
        }, icon: const Icon(Icons.add), label: const Text('Create a batch'))),
      ]))),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
        FilledButton(onPressed: name.text.trim().isNotEmpty && roll.text.trim().isNotEmpty && batch.isNotEmpty ? () => Navigator.pop(ctx, true) : null, child: const Text('Save Student'))],
    )));
    if (result == true && mounted) {
      final newRoll = roll.text.trim();
      final duplicate = _students.any((s) => s.roll.toLowerCase() == newRoll.toLowerCase() && s.roll != student?.roll);
      if (duplicate) { _message('This student ID already exists.'); }
      else {
        final updated = AdminStudent(name: name.text.trim(), roll: newRoll, email: email.text.trim(), phone: phone.text.trim(), parentPhone: parent.text.trim(), department: department, batch: batch);
        setState(() { if (student == null) { _students.add(updated); } else { final i = _students.indexWhere((s) => s.roll == student.roll); if (i >= 0) _students[i] = updated; } _selectedStudents.clear(); });
        _addEvent(student == null ? 'Student added' : 'Student updated', '${updated.name} · ${updated.roll}');
        _message(student == null ? 'Student added successfully.' : 'Student details updated.');
      }
    }
    name.dispose(); roll.dispose(); email.dispose(); phone.dispose(); parent.dispose();
  }

  Future<void> _importStudents() async {
    final result = await importStudentsFromExcel(context: context, departments: _departments, existingRolls: _students.map((s) => s.roll).toSet());
    if (result == null || !mounted) return;
    setState(() {
      for (final item in result.students) {
        final batches = _batches.putIfAbsent(item.department, () => []);
        if (!batches.contains(item.batch)) batches.add(item.batch);
        _students.add(AdminStudent(name: item.name, roll: item.roll, email: item.email, phone: item.phone, parentPhone: item.parentPhone, department: item.department, batch: item.batch));
      }
    });
    _addEvent('Excel student import', '${result.students.length} added; ${result.duplicates} duplicates; ${result.invalid} invalid');
    _message('${result.students.length} students imported. ${result.duplicates} duplicates and ${result.invalid} invalid rows skipped.');
  }

  Future<void> _deleteStudent(AdminStudent student) async {
    if (!await _confirmPassword('delete ${student.name}') || !mounted) return;
    setState(() { _students.removeWhere((s) => s.roll == student.roll); _selectedStudents.remove(student.roll); _studentCredentials.remove(student.roll); });
    _addEvent('Student deleted', '${student.name} · ${student.roll}'); _message('Student deleted.');
  }
  Future<void> _deleteSelectedStudents() async {
    if (_selectedStudents.isEmpty || !await _confirmPassword('delete selected students') || !mounted) return;
    final count = _selectedStudents.length;
    setState(() { _students.removeWhere((s) => _selectedStudents.contains(s.roll)); for (final id in _selectedStudents) { _studentCredentials.remove(id); } _selectedStudents.clear(); });
    _addEvent('Students deleted', '$count student records removed'); _message('$count students deleted.');
  }

  // Staff
  Future<void> _editStaff({AdminStaff? member}) async {
    final name = TextEditingController(text: member?.name ?? '');
    final id = TextEditingController(text: member?.staffId ?? '');
    final email = TextEditingController(text: member?.email ?? '');
    final phone = TextEditingController(text: member?.phone ?? '');
    String department = member?.department ?? _department ?? _departments.first;
    String temporaryPassword = '';
    final result = await showDialog<bool>(context: context, builder: (ctx) => StatefulBuilder(builder: (ctx, setDialog) => AlertDialog(
      title: Text(member == null ? 'Add Staff' : 'Edit Staff'),
      content: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        TextField(controller: name, decoration: const InputDecoration(labelText: 'Staff Name')),
        TextField(controller: id, decoration: const InputDecoration(labelText: 'Staff ID')),
        TextField(controller: email, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: 'Email')),
        TextField(controller: phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Phone Number')),
        const SizedBox(height: 12),
        DropdownButtonFormField<String>(value: department, decoration: const InputDecoration(labelText: 'Department'), items: _departments.map((d) => DropdownMenuItem(value: d, child: Text(d))).toList(), onChanged: (v) { if (v != null) setDialog(() => department = v); }),
        if (member != null) ...[
          const Divider(height: 28),
          OutlinedButton.icon(onPressed: () => setDialog(() => temporaryPassword = _generateTemporaryPassword()), icon: const Icon(Icons.key), label: const Text('Generate Temporary Password')),
          if (temporaryPassword.isNotEmpty) SelectableText(temporaryPassword, style: const TextStyle(color: adminBlue, fontWeight: FontWeight.bold)),
          const Text('Preview only: staff login reset requires backend authentication.', style: TextStyle(fontSize: 11, color: Colors.blueGrey)),
        ],
      ])),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
        FilledButton(onPressed: name.text.trim().isNotEmpty && id.text.trim().isNotEmpty ? () => Navigator.pop(ctx, true) : null, child: const Text('Save Staff'))],
    )));
    if (result == true && mounted) {
      final newId = id.text.trim();
      final duplicate = _staff.any((s) => s.staffId.toLowerCase() == newId.toLowerCase() && s.staffId != member?.staffId);
      if (duplicate) { _message('This Staff ID already exists.'); }
      else {
        final updated = AdminStaff(name: name.text.trim(), staffId: newId, email: email.text.trim(), phone: phone.text.trim(), department: department);
        setState(() {
          if (member == null) { _staff.add(updated); }
          else { final i = _staff.indexWhere((s) => s.staffId == member.staffId); if (i >= 0) _staff[i] = updated; if (_hods[member.department] == member.name || _hods[member.department] == member.staffId) _hods[member.department] = newId; }
          _selectedStaff.clear(); if (temporaryPassword.isNotEmpty) _staffTemporaryPasswords[newId] = temporaryPassword;
        });
        _addEvent(member == null ? 'Staff added' : 'Staff updated', '${updated.name} · $newId · $department'); _message(member == null ? 'Staff added.' : 'Staff details updated.');
      }
    }
    name.dispose(); id.dispose(); email.dispose(); phone.dispose();
  }
  Future<void> _deleteStaffMember(AdminStaff member) async {
    if (!await _confirmPassword('delete ${member.name}') || !mounted) return;
    setState(() { _staff.removeWhere((s) => s.staffId == member.staffId); _selectedStaff.remove(member.staffId); _staffTemporaryPasswords.remove(member.staffId); if (_hods[member.department] == member.name || _hods[member.department] == member.staffId) _hods[member.department] = ''; });
    _addEvent('Staff deleted', '${member.name} · ${member.staffId}'); _message('Staff member deleted.');
  }
  Future<void> _deleteSelectedStaff() async {
    if (_selectedStaff.isEmpty || !await _confirmPassword('delete selected staff') || !mounted) return;
    final count = _selectedStaff.length;
    setState(() { for (final m in _staff.where((s) => _selectedStaff.contains(s.staffId)).toList()) { if (_hods[m.department] == m.name || _hods[m.department] == m.staffId) _hods[m.department] = ''; _staffTemporaryPasswords.remove(m.staffId); } _staff.removeWhere((s) => _selectedStaff.contains(s.staffId)); _selectedStaff.clear(); });
    _addEvent('Staff deleted', '$count staff records removed'); _message('$count staff members deleted.');
  }

  // HOD
  Future<void> _editHod(String department) async {
    final c = TextEditingController(text: _hods[department] ?? '');
    final value = await showDialog<String>(context: context, builder: (ctx) => AlertDialog(
      title: Text('Assign HOD · $department'), content: TextField(controller: c, decoration: const InputDecoration(labelText: 'HOD name or Staff ID')),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')), FilledButton(onPressed: () { if (c.text.trim().isNotEmpty) Navigator.pop(ctx, c.text.trim()); }, child: const Text('Save'))],
    ));
    c.dispose();
    if (value != null && mounted) { setState(() { _hods[department] = value; _selectedHods.clear(); }); _addEvent('HOD assignment updated', '$department: $value'); _message('HOD assignment updated.'); }
  }
  Future<void> _removeHod(String department) async {
    final current = _hods[department] ?? '';
    if (current.isEmpty) { _message('No HOD is assigned.'); return; }
    if (!await _confirmPassword('remove the HOD from $department') || !mounted) return;
    setState(() { _hods[department] = ''; _selectedHods.remove(department); });
    _addEvent('HOD removed', '$department · $current'); _message('HOD assignment removed.');
  }
  Future<void> _deleteSelectedHods() async {
    if (_selectedHods.isEmpty || !await _confirmPassword('remove selected HOD assignments') || !mounted) return;
    final count = _selectedHods.length;
    setState(() { for (final d in _selectedHods) { _hods[d] = ''; } _selectedHods.clear(); });
    _addEvent('HOD assignments removed', '$count assignments removed'); _message('$count HOD assignments removed.');
  }

  // Notices and notifications
  Future<void> _addNotice() async {
    final title = TextEditingController(); PlatformFile? picked;
    final created = await showDialog<bool>(context: context, builder: (ctx) => StatefulBuilder(builder: (ctx, setDialog) => AlertDialog(
      title: const Text('Publish Notice'), content: Column(mainAxisSize: MainAxisSize.min, children: [
        TextField(controller: title, onChanged: (_) => setDialog(() {}), decoration: const InputDecoration(labelText: 'Notice title')),
        const SizedBox(height: 12), OutlinedButton.icon(onPressed: () async { final result = await FilePicker.pickFiles(type: FileType.any); if (result.isNotEmpty && mounted) setDialog(() => picked = result.first); }, icon: const Icon(Icons.attach_file), label: Text(picked?.name ?? 'Choose media from device')),
        if (picked != null) Align(alignment: Alignment.centerLeft, child: Text(picked!.name, style: const TextStyle(fontSize: 12))),
      ]),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')), FilledButton(onPressed: title.text.trim().isEmpty && picked == null ? null : () => Navigator.pop(ctx, true), child: const Text('Publish'))],
    )));
    if (created == true && mounted) { final t = title.text.trim().isEmpty ? picked!.name : title.text.trim(); setState(() => _notices.insert(0, _AdminNotice(_id(), t, picked?.name ?? 'No attachment', _stamp()))); _addEvent('Notice published', t); _message('Notice published.'); }
    title.dispose();
  }
  Future<void> _deleteSelectedNotices() async {
    if (_selectedNotices.isEmpty || !await _confirmPassword('delete selected notices') || !mounted) return;
    setState(() { _notices.removeWhere((n) => _selectedNotices.contains(n.id)); _selectedNotices.clear(); });
    _addEvent('Notices deleted', 'Selected notices removed'); _message('Selected notices deleted.');
  }
  Future<void> _deleteSelectedEvents() async {
    if (_selectedEvents.isEmpty || !await _confirmPassword('delete selected notifications') || !mounted) return;
    setState(() { _events.removeWhere((e) => _selectedEvents.contains(e.id)); _selectedEvents.clear(); }); _message('Selected notifications deleted.');
  }

  // Settings
  Future<void> _changePassword() async {
    final old = TextEditingController(); final next = TextEditingController();
    final result = await showDialog<bool>(context: context, builder: (ctx) => AlertDialog(
      title: const Text('Change Admin Password'), content: Column(mainAxisSize: MainAxisSize.min, children: [
        TextField(controller: old, obscureText: true, decoration: const InputDecoration(labelText: 'Current password')),
        const SizedBox(height: 10), TextField(controller: next, obscureText: true, decoration: const InputDecoration(labelText: 'New password')),
        const SizedBox(height: 8), const Text('The new password must contain exactly 16 characters.', style: TextStyle(fontSize: 12, color: Colors.blueGrey)),
      ]),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')), FilledButton(onPressed: () { if (old.text == _password && next.text.length == 16) Navigator.pop(ctx, true); }, child: const Text('Update'))],
    ));
    if (result == true && mounted) { setState(() => _password = next.text); _addEvent('Admin password changed', 'Password changed for Admin ID: ${widget.adminId}'); _message('Password updated for this session.'); }
    else if (result == false && mounted) { _message(old.text != _password ? 'Current password is incorrect.' : 'New password must contain exactly 16 characters.'); }
    old.dispose(); next.dispose();
  }
  void _logout() { _addEvent('Admin session logout', 'Admin ID: ${widget.adminId}'); widget.onLogout(); }

  // Reusable UI
  Widget _heading(String title, String subtitle) => Padding(padding: const EdgeInsets.only(bottom: 18), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
    Text(title, style: const TextStyle(fontSize: 23, fontWeight: FontWeight.bold, color: adminText)), const SizedBox(height: 5), Text(subtitle, style: const TextStyle(color: Colors.blueGrey)),
  ]));
  Widget _menuTile(String title, String subtitle, IconData icon, VoidCallback tap) => Card(color: Colors.white, elevation: 0, margin: const EdgeInsets.only(bottom: 10), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: const BorderSide(color: Color(0xFFE8ECF5))), child: ListTile(
    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 5), leading: CircleAvatar(backgroundColor: const Color(0xFFEEF1FF), child: Icon(icon, color: adminBlue)),
    title: Text(title, style: const TextStyle(fontWeight: FontWeight.w700, color: adminText)), subtitle: Text(subtitle), trailing: const Icon(Icons.chevron_right), onTap: tap,
  ));
  Widget _selectionActions({required int selectedCount, required int totalCount, required VoidCallback onSelectAll, required VoidCallback onCancel, required VoidCallback onDelete}) {
    final all = totalCount > 0 && selectedCount == totalCount;
    return Column(children: [Row(children: [TextButton.icon(onPressed: onSelectAll, icon: const Icon(Icons.select_all), label: Text(all ? 'Deselect All' : 'Select All')), const Spacer(), if (selectedCount > 0) Text('$selectedCount selected', style: const TextStyle(color: adminBlue, fontWeight: FontWeight.w600))]),
      if (selectedCount > 0) Row(children: [TextButton(onPressed: onCancel, child: const Text('Cancel')), const Spacer(), FilledButton.tonalIcon(onPressed: onDelete, icon: const Icon(Icons.delete_outline), label: const Text('Delete Selected'))])]);
  }
  Widget _adminHomeCard({required String title, required String description, required IconData icon, required VoidCallback onTap}) => Card(color: Colors.white, elevation: 0, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18), side: BorderSide(color: Colors.grey.shade200)), clipBehavior: Clip.antiAlias, child: InkWell(onTap: onTap, child: Padding(padding: const EdgeInsets.all(14), child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.center, children: [
    Container(padding: const EdgeInsets.all(12), decoration: BoxDecoration(color: const Color(0xFFEEF1FF), borderRadius: BorderRadius.circular(14)), child: Icon(icon, color: adminBlue, size: 28)), const SizedBox(height: 16),
    Text(title, style: const TextStyle(color: adminText, fontSize: 17, fontWeight: FontWeight.bold)), const SizedBox(height: 6), Text(description, style: TextStyle(color: Colors.blueGrey.shade600, fontSize: 11), maxLines: 3, overflow: TextOverflow.ellipsis),
  ]))));

  Widget _home() => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
    _heading('Admin Dashboard', 'Welcome to EduTrack Admin Workspace.'), const SizedBox(height: 8),
    GridView.count(crossAxisCount: 2, crossAxisSpacing: 12, mainAxisSpacing: 12, childAspectRatio: 0.85, shrinkWrap: true, physics: const NeverScrollableScrollPhysics(), children: [
      _adminHomeCard(title: 'Departments', description: 'Manage departments, students, staff and HODs', icon: Icons.apartment, onTap: () => _go('Departments')),
      _adminHomeCard(title: 'Upload Student Data', description: 'Import student records from an Excel sheet', icon: Icons.table_view, onTap: _importStudents),
      _adminHomeCard(title: 'Notices', description: 'Publish and manage college notices', icon: Icons.campaign, onTap: () => _go('Notices')),
    ]),
  ]);

  Widget _departmentsPage() {
    if (_department != null) {
      if (_section == 'Students') return _batch == null ? _batchListPage() : _studentListPage();
      if (_section == 'Staff') return _staffPage();
      if (_section == 'HOD') return _hodPage();
      return _departmentPage();
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      _heading('Departments', 'Choose a department to manage its records.'),
      GridView.builder(shrinkWrap: true, physics: const NeverScrollableScrollPhysics(), itemCount: _departments.length + 1,
        gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 2, crossAxisSpacing: 12, mainAxisSpacing: 12, childAspectRatio: 0.80),
        itemBuilder: (ctx, index) {
          if (index == _departments.length) return InkWell(onTap: _addDepartment, borderRadius: BorderRadius.circular(16), child: Container(decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16), border: Border.all(color: adminBlue, width: 1.4)), child: const Column(mainAxisAlignment: MainAxisAlignment.center, children: [Icon(Icons.add_circle_outline, size: 36, color: adminBlue), SizedBox(height: 10), Text('Add Department', style: TextStyle(color: adminBlue, fontWeight: FontWeight.bold))])));
          final d = _departments[index]; final sc = _students.where((s) => s.department == d).length; final stc = _staff.where((s) => s.department == d).length;
          return InkWell(onTap: () => setState(() { _department = d; _section = null; _batch = null; }), borderRadius: BorderRadius.circular(16), child: Container(decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16), border: Border.all(color: const Color(0xFFE8ECF5))), child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [const Icon(Icons.apartment, size: 38, color: adminBlue), const SizedBox(height: 12), Text(d, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.bold, color: adminText)), const SizedBox(height: 5), Text('$sc students · $stc staff', style: const TextStyle(color: Colors.blueGrey, fontSize: 11))])));
        }),
    ]);
  }

  Widget _departmentPage() {
    final d = _department!; final sc = _students.where((s) => s.department == d).length; final stc = _staff.where((s) => s.department == d).length;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      _heading('$d Department', 'Manage students, staff and department leadership.'),
      _menuTile('Students', '$sc student records · ${(_batches[d] ?? []).length} admission batches', Icons.people, () => setState(() { _section = 'Students'; _batch = null; })),
      _menuTile('Staff', '$stc staff records', Icons.school, () => setState(() => _section = 'Staff')),
      _menuTile('HOD', (_hods[d] ?? '').isEmpty ? 'No HOD assigned' : _hods[d]!, Icons.manage_accounts, () => setState(() => _section = 'HOD')),
      const SizedBox(height: 8),
      const Text('Department staff are managed here and are also listed under the Staff section above.', style: TextStyle(fontSize: 12, color: Colors.blueGrey)),
    ]);
  }

  Widget _batchListPage() {
    final d = _department!; final batches = _batches[d] ?? [];
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      _heading('$d Students', 'Create an admission batch or select an existing batch.'),
      SizedBox(width: double.infinity, child: FilledButton.icon(onPressed: _addBatch, icon: const Icon(Icons.add), label: const Text('Add New Batch'))),
      const SizedBox(height: 16),
      if (batches.isEmpty) const Card(color: Colors.white, child: Padding(padding: EdgeInsets.all(22), child: Center(child: Text('No admission batches available.')))),
      ...batches.map((b) { final count = _students.where((s) => s.department == d && s.batch == b).length; return _menuTile(b, '$count students', Icons.calendar_month, () => setState(() { _batch = b; _selectedStudents.clear(); })); }),
    ]);
  }

  Widget _studentListPage() {
    final d = _department!, b = _batch!; final students = _students.where((s) => s.department == d && s.batch == b).toList();
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      _heading('$d · $b', '${students.length} student records'),
      SizedBox(width: double.infinity, child: FilledButton.icon(onPressed: () => _editStudent(), icon: const Icon(Icons.person_add_alt_1), label: const Text('Add Student'))),
      SizedBox(width: double.infinity, child: OutlinedButton.icon(onPressed: _importStudents, icon: const Icon(Icons.upload_file), label: const Text('Import Students from Excel'))),
      _selectionActions(selectedCount: _selectedStudents.where((id) => students.any((s) => s.roll == id)).length, totalCount: students.length,
        onSelectAll: () => setState(() { final ids = students.map((s) => s.roll); if (ids.every(_selectedStudents.contains)) { _selectedStudents.removeAll(ids); } else { _selectedStudents.addAll(ids); } }),
        onCancel: () => setState(() => _selectedStudents.clear()), onDelete: _deleteSelectedStudents),
      if (students.isEmpty) const Card(color: Colors.white, child: Padding(padding: EdgeInsets.all(22), child: Center(child: Text('No students in this batch.')))),
      ...students.map((s) => Card(color: Colors.white, elevation: 0, margin: const EdgeInsets.only(bottom: 10), child: Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: Column(children: [
        CheckboxListTile(value: _selectedStudents.contains(s.roll), onChanged: (v) => setState(() { if (v == true) { _selectedStudents.add(s.roll); } else { _selectedStudents.remove(s.roll); } }),
          secondary: const CircleAvatar(backgroundColor: Color(0xFFEEF1FF), child: Icon(Icons.person, color: adminBlue)),
          title: Text(s.name, style: const TextStyle(fontWeight: FontWeight.bold)), subtitle: Text('${s.roll}\n${s.email}', maxLines: 2), isThreeLine: true, controlAffinity: ListTileControlAffinity.leading),
        Padding(padding: const EdgeInsets.fromLTRB(16, 0, 8, 8), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          _credentialInfo(s.roll),
          Row(children: [Expanded(child: Text(s.roll, style: const TextStyle(color: Colors.blueGrey, fontSize: 11))),
            IconButton(tooltip: 'View details', onPressed: () => _showStudent(s), icon: const Icon(Icons.visibility_outlined, color: adminBlue)),
            IconButton(tooltip: 'Generate 5-minute password', onPressed: () => _generateStudentTemporaryPassword(s), icon: const Icon(Icons.key, color: Colors.deepOrange)),
            IconButton(tooltip: 'Edit student', onPressed: () => _editStudent(student: s), icon: const Icon(Icons.edit_outlined, color: adminBlue)),
            IconButton(tooltip: 'Delete student', onPressed: () => _deleteStudent(s), icon: const Icon(Icons.delete_outline, color: Colors.red)),
          ]),
        ])),
      ])))),
      const Padding(padding: EdgeInsets.only(top: 4), child: Text('Temporary passwords shown here are a frontend preview until backend login validation and expiry are implemented.', style: TextStyle(fontSize: 11, color: Colors.blueGrey))),
    ]);
  }

  void _showStudent(AdminStudent s) => showDialog<void>(context: context, builder: (ctx) => AlertDialog(title: Text(s.name), content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
    Text('Roll number: ${s.roll}'), Text('Email: ${s.email}'), Text('Phone: ${s.phone}'), Text('Parent phone: ${s.parentPhone}'), Text('Department: ${s.department}'), Text('Batch: ${s.batch}'),
  ]), actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close'))]));

  Widget _staffPage() {
    final d = _department!; final members = _staff.where((s) => s.department == d).toList();
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      _heading('$d Staff', 'Staff details assigned to this department.'),
      SizedBox(width: double.infinity, child: FilledButton.icon(onPressed: () => _editStaff(), icon: const Icon(Icons.person_add_alt_1), label: const Text('Add Staff'))),
      _selectionActions(selectedCount: _selectedStaff.where((id) => members.any((s) => s.staffId == id)).length, totalCount: members.length,
        onSelectAll: () => setState(() { final ids = members.map((s) => s.staffId); if (ids.every(_selectedStaff.contains)) { _selectedStaff.removeAll(ids); } else { _selectedStaff.addAll(ids); } }),
        onCancel: () => setState(() => _selectedStaff.clear()), onDelete: _deleteSelectedStaff),
      if (members.isEmpty) const Card(color: Colors.white, child: Padding(padding: EdgeInsets.all(22), child: Center(child: Text('No staff records are available for this department.')))),
      ...members.map((m) => Card(color: Colors.white, elevation: 0, margin: const EdgeInsets.only(bottom: 10), child: CheckboxListTile(
        value: _selectedStaff.contains(m.staffId), onChanged: (v) => setState(() { if (v == true) { _selectedStaff.add(m.staffId); } else { _selectedStaff.remove(m.staffId); } }),
        secondary: const CircleAvatar(backgroundColor: Color(0xFFEEF1FF), child: Icon(Icons.school, color: adminBlue)),
        title: Text(m.name, style: const TextStyle(fontWeight: FontWeight.bold)), subtitle: Text('Staff ID: ${m.staffId}\n${m.email}\nPhone: ${m.phone}'), isThreeLine: true,
      ))),
      ...members.map((m) => Row(children: [Expanded(child: Text(m.staffId, style: const TextStyle(color: Colors.blueGrey, fontSize: 12))), IconButton(tooltip: 'Edit staff', onPressed: () => _editStaff(member: m), icon: const Icon(Icons.edit_outlined, color: adminBlue)), IconButton(tooltip: 'Delete staff', onPressed: () => _deleteStaffMember(m), icon: const Icon(Icons.delete_outline, color: Colors.red))])),
    ]);
  }

  Widget _hodPage() {
    final d = _department!; final hod = _hods[d] ?? ''; final assigned = hod.isNotEmpty;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      _heading('$d · HOD', 'Assign and manage the Head of Department.'),
      _selectionActions(selectedCount: _selectedHods.contains(d) ? 1 : 0, totalCount: assigned ? 1 : 0,
        onSelectAll: () => setState(() { if (_selectedHods.contains(d)) { _selectedHods.remove(d); } else if (assigned) { _selectedHods.add(d); } }), onCancel: () => setState(() => _selectedHods.clear()), onDelete: _deleteSelectedHods),
      Card(color: Colors.white, elevation: 0, child: Padding(padding: const EdgeInsets.all(18), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Icon(Icons.manage_accounts, size: 38, color: adminBlue), const SizedBox(height: 12), Text(assigned ? hod : 'No HOD assigned', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: adminText)),
        const SizedBox(height: 5), Text('Department: $d', style: const TextStyle(color: Colors.blueGrey)), const SizedBox(height: 18),
        Row(children: [Expanded(child: OutlinedButton.icon(onPressed: () => _editHod(d), icon: const Icon(Icons.edit_outlined), label: Text(assigned ? 'Edit HOD' : 'Assign HOD'))), if (assigned) ...[const SizedBox(width: 8), IconButton(tooltip: 'Remove HOD', onPressed: () => _removeHod(d), icon: const Icon(Icons.delete_outline, color: Colors.red))]]),
      ]))),
    ]);
  }

  Widget _noticesPage() => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
    _heading('College Notices', 'Publish notices and manage their attachments.'),
    SizedBox(width: double.infinity, child: OutlinedButton.icon(onPressed: _addNotice, icon: const Icon(Icons.upload_file), label: const Text('Upload Notice / Media'))),
    _selectionActions(selectedCount: _selectedNotices.length, totalCount: _notices.length,
      onSelectAll: () => setState(() { if (_selectedNotices.length == _notices.length && _notices.isNotEmpty) { _selectedNotices.clear(); } else { _selectedNotices.addAll(_notices.map((n) => n.id)); } }),
      onCancel: () => setState(() => _selectedNotices.clear()), onDelete: _deleteSelectedNotices),
    if (_notices.isEmpty) const Card(color: Colors.white, child: Padding(padding: EdgeInsets.all(24), child: Center(child: Text('No notices have been published.')))),
    ..._notices.map((n) => Card(color: Colors.white, elevation: 0, child: CheckboxListTile(value: _selectedNotices.contains(n.id), onChanged: (v) => setState(() { if (v == true) { _selectedNotices.add(n.id); } else { _selectedNotices.remove(n.id); } }), title: Text(n.title, style: const TextStyle(fontWeight: FontWeight.w700)), subtitle: Text('${n.fileName}\n${n.createdAt}'), secondary: const Icon(Icons.campaign, color: adminBlue), isThreeLine: true))),
  ]);

  Widget _notificationsPage() => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
    _heading('Admin Notifications', 'Security events and account activity.'),
    _selectionActions(selectedCount: _selectedEvents.length, totalCount: _events.length,
      onSelectAll: () => setState(() { if (_selectedEvents.length == _events.length && _events.isNotEmpty) { _selectedEvents.clear(); } else { _selectedEvents.addAll(_events.map((e) => e.id)); } }),
      onCancel: () => setState(() => _selectedEvents.clear()), onDelete: _deleteSelectedEvents),
    if (_events.isEmpty) const Card(color: Colors.white, child: Padding(padding: EdgeInsets.all(24), child: Text('No notifications available.'))),
    ..._events.map((e) => Card(color: Colors.white, elevation: 0, child: CheckboxListTile(value: _selectedEvents.contains(e.id), onChanged: (v) => setState(() { if (v == true) { _selectedEvents.add(e.id); } else { _selectedEvents.remove(e.id); } }), title: Text(e.title, style: const TextStyle(fontWeight: FontWeight.w700)), subtitle: Text('${e.details}\n${e.createdAt}'), secondary: const Icon(Icons.security, color: adminBlue), isThreeLine: true))),
    const Padding(padding: EdgeInsets.only(top: 8), child: Text('Deleting notifications requires the current Admin password.', style: TextStyle(color: Colors.blueGrey, fontSize: 12))),
  ]);

  Widget _settingsPage() => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
    _heading('Settings', 'Manage your Admin account.'),
    _menuTile('Change Password', 'Update your Admin password', Icons.lock_reset, _changePassword),
    _menuTile('Sign Out', 'End the current Admin session', Icons.logout, _logout),
  ]);

  Widget _content() {
    if (_page == 'Home') return _home();
    if (_page == 'Departments') return _departmentsPage();
    if (_page == 'Notices') return _noticesPage();
    if (_page == 'Notifications') return _notificationsPage();
    if (_page == 'Settings') return _settingsPage();
    return _home();
  }

  @override
  Widget build(BuildContext context) {
    final title = _batch != null ? '$_department · $_batch' : _section != null ? '$_department · $_section' : _department != null ? _department! : _page;
    return PopScope<Object?>(
      canPop: false,
      onPopInvokedWithResult: (didPop, result) {
        if (!didPop) _handleSystemBack();
      },
      child: Scaffold(
      backgroundColor: adminBg,
      appBar: AppBar(leading: _isNested ? IconButton(onPressed: _goBack, icon: const Icon(Icons.arrow_back)) : null, title: Text(title, style: const TextStyle(fontWeight: FontWeight.bold)), backgroundColor: Colors.white, foregroundColor: adminText, elevation: 0),
      body: SafeArea(child: SingleChildScrollView(padding: const EdgeInsets.all(16), child: _content())),
      bottomNavigationBar: NavigationBar(selectedIndex: _tab, backgroundColor: Colors.white, indicatorColor: const Color(0xFFEEF1FF), onDestinationSelected: (i) => _go(['Home', 'Notifications', 'Settings'][i]), destinations: const [
        NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: 'Home'),
        NavigationDestination(icon: Icon(Icons.notifications_outlined), selectedIcon: Icon(Icons.notifications), label: 'Notifications'),
        NavigationDestination(icon: Icon(Icons.settings_outlined), selectedIcon: Icon(Icons.settings), label: 'Settings'),
      ]),
      ),
    );
  }
}


