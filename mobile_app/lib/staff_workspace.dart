import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:file_picker/file_picker.dart';
import 'dart:convert';
import 'attendance_excel.dart';
import 'edutrack_api.dart';
import 'notification_actions.dart';
import 'complaint_box.dart';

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

  final List<_StaffClass> _classes = [];
  bool _loadingStaff = false;
  final List<_Assignment> _assignments = [];
  final List<_Notice> _notices = [];
  final List<_Material> _materials = [];
  final List<_AttendanceRecord> _attendance = [];
  final List<_StaffNotification> _notifications = [];
  int get _unreadNotifications => _notifications.where((n)=>!n.isRead).length;

  @override
  void initState() {
    super.initState();
    _currentPassword = widget.initialPassword;
    _loadStaffData();
  }

  Future<void> _loadStaffData() async {
    if (_loadingStaff) return;
    _loadingStaff = true;
    try {
      final api = EduTrackApi.instance;
      final responses = await Future.wait([
        api.request('staff.classes.list'), api.request('staff.assignments.list'), api.request('staff.notices.list'),
        api.request('staff.materials.list'), api.request('notifications.list'),
      ]);
      final rows = _maps(responses[0]['classes']);
      final classes = rows.map((r) {
        final subjectRows = _maps(r['subjects']);
        final students = _maps(r['students']).where((s) => s['accountStatus'] == 'active').toList();
        final label = _str(r,'className');
        final duplicate = rows.where((c) => _str(c,'className') == label).length > 1;
        return _StaffClass(
          id: _str(r,'id'), name: duplicate ? '$label (${_str(r,'classCode')})' : label,
          department: _str(r,'departmentName'), batch: students.isEmpty ? _str(r,'academicYear') : '${students.first['admissionBatch']} - ${(int.tryParse(students.first['admissionBatch'].toString()) ?? 0) + 4}',
          subjects: subjectRows.map((s) => _str(s,'name')).toList(),
          subjectIds: {for (final s in subjectRows) _str(s,'name'): _str(s,'id')},
          students: students.map((s) => _Student(_str(s,'fullName'),_str(s,'rollNumber'),_str(s,'email'),_str(s,'phone'),_str(s,'parentPhone'),_str(s,'id'))).toList(),
        );
      }).toList();
      final names = {for(final c in classes) c.id:c.name};
      var notificationRows=_maps(responses[4]['notifications']);
      if(_navigationIndex==1)notificationRows=await readVisibleNotifications(notificationRows);
      if (!mounted) return;
      setState(() {
        _classes..clear()..addAll(classes);
        _assignments..clear()..addAll(_maps(responses[1]['assignments']).map((r)=>_Assignment(
          id: _str(r,r'$id'), title:_str(r,'title'), description:_str(r,'description'), className:names[_str(r,'class_id')] ?? '', deadline:_dateValue(r['due_date']), reminderDays:(r['reminder_days'] as num?)?.toInt() ?? 3, attachments:_remoteFiles(r['attachments']))));
        _notices..clear()..addAll(_maps(responses[2]['notices']).map((r)=>_Notice(
          id:_str(r,r'$id'), title:_str(r,'title'), description:_str(r,'content'), className:names[_str(r,'class_id')] ?? '', createdAt:_dateValue(r[r'$createdAt']), attachments:_remoteFiles(r['attachments']))));
        _materials..clear()..addAll(_maps(responses[3]['materials']).map((r)=>_Material(
          id:_str(r,r'$id'), title:_str(r,'title'), className:names[_str(r,'class_id')] ?? '', attachments:_remoteFiles(r['attachments']))));
        _notifications..clear()..addAll(notificationRows.map((r)=>_StaffNotification(_str(r,'message'),_dateValue(r[r'$createdAt']),_str(r,r'$id'),r['is_read']!=false)));
      });
    } catch (e) { if (mounted) _showMessage(context,'Could not sync staff database: $e'); }
    finally { _loadingStaff = false; }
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
    final entered=await _askForPassword(context,widget.initialPassword.isEmpty?'':_currentPassword);
    if(entered==null)return false;
    _currentPassword=entered; // memory only; server performs the real verification
    return true;
  }

  void _addNotification(String message) {
    setState(() {
      _notifications.insert(0, _StaffNotification(message, DateTime.now()));
    });
  }

  Future<void> _openPage(Widget page) async {
    await _loadStaffData();
    if (!mounted) return;
    await Navigator.push(context, MaterialPageRoute(builder: (_) => page));
    if (mounted) await _loadStaffData();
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
        refresh: _loadStaffData,
      ),
      _MaterialsPage(
        classes: _classes,
        materials: _materials,
        confirmPassword: _confirmPassword,
        currentPassword: () => _currentPassword,
        refresh: _loadStaffData,
        onAdd: (item) => setState(() => _materials.add(item)),
      ),
      _SettingsPage(
        staffId: widget.staffId,
        onLogout: widget.onLogout,
        onPasswordChanged: (password) async {
          if(widget.initialPassword.isEmpty&&!await _confirmPassword())throw Exception('Password change cancelled.');
          await EduTrackApi.instance.changePassword(password,currentPassword:_currentPassword);
          if(mounted) setState(() => _currentPassword = password);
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
          _loadStaffData();
        },
        backgroundColor: Colors.white,
        indicatorColor: staffBlue.withValues(alpha: 0.12),
        destinations: [
          const NavigationDestination(
            icon: Icon(Icons.home_outlined),
            selectedIcon: Icon(Icons.home, color: staffBlue),
            label: 'Home',
          ),
          NavigationDestination(
            icon: Badge.count(count:_unreadNotifications,isLabelVisible:_unreadNotifications>0,child:const Icon(Icons.notifications_outlined)),
            selectedIcon: Badge.count(count:_unreadNotifications,isLabelVisible:_unreadNotifications>0,child:const Icon(Icons.notifications, color: staffBlue)),
            label: 'Notifications',
          ),
          const NavigationDestination(
            icon: Icon(Icons.menu_book_outlined),
            selectedIcon: Icon(Icons.menu_book, color: staffBlue),
            label: 'Study Materials',
          ),
          const NavigationDestination(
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
              onPressed: () {setState(() => _navigationIndex = 1);_loadStaffData();},
              icon: Badge.count(count:_unreadNotifications,isLabelVisible:_unreadNotifications>0,child:const Icon(Icons.notifications_none_rounded,color:staffBlue,size:27)),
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
                  refresh: _loadStaffData,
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
                  currentPassword: () => _currentPassword,
                  onChanged: () => setState(() {}),
                  onAddNotification: _addNotification,
                ),
              ),
            ),
            _homeTile(
              'Materials',
              'Upload and manage files',
              Icons.menu_book_outlined,
              const Color(0xFFE9EEFF),
              () {setState(() => _navigationIndex = 2); _loadStaffData();},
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
                  currentPassword: () => _currentPassword,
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
                  refresh: _loadStaffData,
                  onChanged: () => setState(() {}),
                ),
              ),
            ),
            _homeTile(
              'Notifications',
              'View recent notifications',
              Icons.notifications_outlined,
              const Color(0xFFFFF0E4),
              () {setState(() => _navigationIndex = 1); _loadStaffData();},
            ),
            _homeTile(
              'Settings',
              'Manage your account',
              Icons.settings_outlined,
              const Color(0xFFE5F7EF),
              () {setState(() => _navigationIndex = 3); _loadStaffData();},
            ),
            _homeTile('Complaint Box','View and post campus complaints',Icons.feedback_outlined,const Color(0xFFF2EAFE),()=>Navigator.of(context).push(MaterialPageRoute<void>(builder:(_)=>const ComplaintBoxScreen(role:'staff')))),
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
                child: title=='Notifications' ? Badge.count(count:_unreadNotifications,isLabelVisible:_unreadNotifications>0,child:Icon(icon,color:staffBlue,size:25)) : Icon(icon, color: staffBlue, size: 25),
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
              Flexible(child: LayoutBuilder(builder: (context, constraints) {
                return FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft,
                  child: ConstrainedBox(constraints: BoxConstraints(maxWidth: constraints.maxWidth),
                    child: Text(subtitle, style: const TextStyle(color: staffMuted, fontSize: 11))));
              })),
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

class _MyClassesPage extends StatefulWidget {
  final List<_StaffClass> classes;
  final Future<bool> Function() confirmPassword;
  final Future<void> Function() refresh;
  const _MyClassesPage({required this.classes,required this.confirmPassword,required this.refresh});
  @override
  State<_MyClassesPage> createState()=>_MyClassesPageState();
}
class _MyClassesPageState extends State<_MyClassesPage>{
  bool _busy=false;
  Future<void> _addClass() async {
    if(_busy)return;
    setState(()=>_busy=true);
    try {
      final chosen=await _classToAdd(context,allowRemove:true);
      if(chosen==null || !mounted)return;
      if(chosen.remove) {
        final approved=await showDialog<bool>(context:context,builder:(ctx)=>AlertDialog(
          title:const Text('Remove Class?'),content:Text('Remove ${chosen.name} from My Class only? Shared records will remain.'),
          actions:[TextButton(onPressed:()=>Navigator.pop(ctx,false),child:const Text('Cancel')),
            FilledButton(onPressed:()=>Navigator.pop(ctx,true),child:const Text('Remove'))],
        ));
        if(approved!=true || !mounted)return;
      }
      await EduTrackApi.instance.request(chosen.remove?'staff.classes.remove':'staff.classes.select',payload:{'classId':chosen.id});
      await widget.refresh();
      if(mounted)_showMessage(context,chosen.remove?'Class removed from My Class.':'Class added.');
    }catch(e){if(mounted)_showMessage(context,'Could not update class selection: $e');}
    finally{if(mounted)setState(()=>_busy=false);}
  }
  Future<void> _removeClass(_StaffClass cls) async {
    if(_busy)return;
    final approved=await showDialog<bool>(context:context,builder:(ctx)=>AlertDialog(
      title:const Text('Remove Class?'),content:Text('Remove '+cls.name+' from My Class only? Shared records will remain.'),
      actions:[TextButton(onPressed:()=>Navigator.pop(ctx,false),child:const Text('Cancel')),
        FilledButton(onPressed:()=>Navigator.pop(ctx,true),child:const Text('Remove'))],
    ));
    if(approved!=true || !mounted)return;
    setState(()=>_busy=true);
    try{
      await EduTrackApi.instance.request('staff.classes.remove',payload:{'classId':cls.id});
      await widget.refresh();
      if(mounted)_showMessage(context,'Class removed from My Class.');
    }catch(e){if(mounted)_showMessage(context,'Could not remove class: $e');}
    finally{if(mounted)setState(()=>_busy=false);}
  }
  @override
  Widget build(BuildContext context){
    return _pageScaffold(title:'My Class',child:ListView(padding:const EdgeInsets.all(18),children:[
      Row(children:[const Expanded(child:Text('Classes assigned to you',style:TextStyle(color:staffMuted))),
        FilledButton.icon(onPressed:_busy?null:_addClass,icon:const Icon(Icons.add),label:const Text('Add Class'))]),
      const SizedBox(height:15),
      if(widget.classes.isEmpty)const _EmptyState(icon:Icons.school_outlined,title:'No classes',message:'Choose an admin-created class using Add Class.'),
      ...widget.classes.map((item)=>Card(elevation:0,color:Colors.white,margin:const EdgeInsets.only(bottom:12),
        child:ListTile(contentPadding:const EdgeInsets.all(15),
          leading:CircleAvatar(backgroundColor:const Color(0xFFE9EEFF),child:FittedBox(child:Text(item.name,style:const TextStyle(color:staffBlue,fontWeight:FontWeight.bold)))),
          title:Text('Class '+item.name,style:const TextStyle(fontWeight:FontWeight.bold)),
          subtitle:Text(item.department+'\n'+item.batch+' • '+item.students.length.toString()+' students'),isThreeLine:true,
          trailing:Row(mainAxisSize:MainAxisSize.min,children:[
            PopupMenuButton<String>(
              tooltip:'Class options',enabled:!_busy,icon:const Icon(Icons.more_vert,color:staffMuted),
              onSelected:(_)=>_removeClass(item),
              itemBuilder:(_)=>const [PopupMenuItem(value:'remove',child:Text('Remove class'))],
            ),
            const Icon(Icons.arrow_forward_ios,size:16)]),
          onTap:()=>Navigator.push(context,MaterialPageRoute(builder:(_)=>_ClassDetailsPage(staffClass:item,confirmPassword:widget.confirmPassword)))))),
    ]));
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

    _showMessage(context, 'Only Admin can add or edit student records. No changes were saved.');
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

    _showMessage(context, 'Only Admin can remove student records. No changes were saved.');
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
          const SizedBox(height:12),
          SizedBox(width:double.infinity,child:OutlinedButton.icon(
            onPressed:()=>_downloadAttendance(context,staffClass),
            icon:const Icon(Icons.download),label:const Text('Export Attendance'))),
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
  final String Function() currentPassword;
  final VoidCallback onChanged;
  final void Function(String) onAddNotification;

  const _AssignmentsPage({
    required this.classes,
    required this.assignments,
    required this.date,
    required this.confirmPassword,
    required this.currentPassword,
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
    if(items.isEmpty || items.any((item)=>item.id.isEmpty)) { _showMessage(context,'Select synced assignments first.'); return; }
    if(!await widget.confirmPassword() || !mounted)return;
    try {
      final api=EduTrackApi.instance;
      for (final item in items) {
        final response=await api.request('staff.submissions.list',payload:{'assignmentId':item.id});
        if (_maps(response['submissions']).isNotEmpty) { if(mounted) _showMessage(context,'Assignments with student submissions cannot be deleted here.'); return; }
      }
      await api.request('staff.assignments.delete',payload:{'ids':items.map((item)=>item.id).toList(),'confirmPassword':widget.currentPassword()});
      if(!mounted)return;
      setState(() {widget.assignments.removeWhere(items.contains); _selected.clear(); _selectionMode=false;});
      widget.onChanged();
      _showMessage(context,'Selected assignments deleted.');
    } catch(e) {if(mounted)_showMessage(context,'Delete not completed: $e');}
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
    try {
      final cls = _classFor(widget.classes,result.className);
      final subject = await _chooseSubject(context,cls);
      if (subject == null || !mounted) return;
      final api = EduTrackApi.instance;
      final files = await api.prepareAttachments(result.attachments);
      final response = await api.request('staff.assignments.save', payload:{
        'title':result.title,'description':result.description,'classId':cls.id,'subjectId':subject,
        'dueDate':DateTime(result.deadline.year,result.deadline.month,result.deadline.day,23,59,59).toUtc().toIso8601String(),
        'assignmentStatus':'published','maxMarks':100,'reminderDays':result.reminderDays,
      });
      final row = Map<String,dynamic>.from(response['assignment'] as Map);
      final id = _str(row,r'$id');
      final errors = await api.uploadAttachments('assignment',id,files);
      final attached = await _readAttachments('assignment',id);
      if (!mounted) return;
      setState(()=>widget.assignments.add(_Assignment(id:id,title:result.title,description:result.description,className:result.className,deadline:result.deadline,reminderDays:result.reminderDays,attachments:attached)));
      widget.onChanged();
      _showMessage(context,errors.isEmpty ? 'Assignment published.' : 'Assignment saved; some attachments failed: ${errors.join('; ')}');
    } catch (e) { if (mounted) _showMessage(context,'Assignment not completed: $e'); }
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
  final String Function() currentPassword;
  final VoidCallback onChanged;
  final void Function(String) onAddNotification;

  const _NoticesPage({
    required this.classes,
    required this.notices,
    required this.date,
    required this.confirmPassword,
    required this.currentPassword,
    required this.onChanged,
    required this.onAddNotification,
  });

  @override
  State<_NoticesPage> createState() => _NoticesPageState();
}

class _NoticesPageState extends State<_NoticesPage> {
  bool _publishingNotice=false;
  String _noticeLabel='';
  double? _noticeProgress;
  String _search = '';
  String? _selectedClass;
  final Set<_Notice> _selected = {};
  bool _selectionMode = false;

  Future<void> _deleteItems(List<_Notice> items) async {
    if(items.isEmpty || items.any((item)=>item.id.isEmpty)) { _showMessage(context,'Select synced notices first.'); return; }
    if(!await widget.confirmPassword() || !mounted)return;
    try {
      final api=EduTrackApi.instance;
      await api.request('staff.notices.delete',payload:{'ids':items.map((item)=>item.id).toList(),'confirmPassword':widget.currentPassword()});
      if(!mounted)return;
      setState(() {widget.notices.removeWhere(items.contains); _selected.clear(); _selectionMode=false;});
      widget.onChanged();
      _showMessage(context,'Selected notices deleted.');
    } catch(e) {if(mounted)_showMessage(context,'Delete not completed: $e');}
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
              onPressed: _publishingNotice?null:_selectedClass == null
                  ? () => _showMessage(context, 'Select a class first.')
                  : _createNotice,
              icon: const Icon(Icons.add),
              label: const Text('Create Notice'),
              style: FilledButton.styleFrom(backgroundColor: staffBlue),
            ),
          ),
          if(_publishingNotice)Padding(padding:const EdgeInsets.symmetric(vertical:12),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[Text(_noticeLabel),const SizedBox(height:8),LinearProgressIndicator(value:_noticeProgress,semanticsLabel:'Notice upload progress'),if(_noticeProgress!=null)Text('${(_noticeProgress!*100).floor()}%')])),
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
    if(_publishingNotice)return;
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

    try {
      final cls = _classFor(widget.classes,result.className);
      final api = EduTrackApi.instance;
      setState((){_publishingNotice=true;_noticeLabel='Preparing files';_noticeProgress=null;});
      final files = await api.prepareAttachments(result.attachments,entityType:'notice');
      if(mounted)setState(()=>_noticeLabel='Publishing');
      final response = await api.request('staff.notices.save',payload:{'title':result.title,'content':result.description.isEmpty?result.title:result.description,'audience':'class','classId':cls.id,'isPublished':true});
      final id = _str(Map<String,dynamic>.from(response['notice'] as Map),r'$id');
      final errors = await api.uploadAttachments('notice',id,files,onProgress:(label,progress){if(mounted)setState((){_noticeLabel=label;_noticeProgress=progress;});});
      final attached = await _readAttachments('notice',id);
      if (!mounted) return;
      setState(()=>widget.notices.add(_Notice(id:id,title:result.title,description:result.description,className:result.className,createdAt:result.createdAt,attachments:attached)));
      widget.onChanged();
      _showMessage(context,errors.isEmpty ? 'Notice published.' : 'Notice saved; some attachments failed: ${errors.join('; ')}');
    } catch (e) { if(mounted) _showMessage(context,'Notice not completed: $e'); }
    finally {if(mounted)setState(()=>_publishingNotice=false);}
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
  final Future<void> Function() refresh;

  const _AttendancePage({
    required this.classes,
    required this.records,
    required this.date,
    required this.onChanged,
    required this.refresh,
  });

  @override
  State<_AttendancePage> createState() => _AttendancePageState();
}

class _AttendancePageState extends State<_AttendancePage> {
  String _search = '';
  String? _selectedClass;
  DateTime _selectedDate = DateTime.now();
  String? _selectedSubject;
  bool _loadingAttendance = false;
  bool _choosingSubject = false;
  int _attendanceRequest = 0;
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
            onSelected: (v) async {
              if (_choosingSubject || _loadingAttendance) return;
              if (v == null) {
                _attendanceRequest++;
                setState(() { _selectedClass = null; _selectedSubject = null; _marked.clear(); });
                return;
              }
              await _openSubjectPicker(_classFor(widget.classes,v));
            },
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
          const SizedBox(height:10),
          OutlinedButton.icon(
            onPressed: _choosingSubject || _loadingAttendance ? null : () => _openSubjectPicker(currentClass),
            icon:const Icon(Icons.book_outlined),
            label:const Text('Choose / Add Subject'),
          ),
          if (currentClass != null) ...[
            OutlinedButton.icon(onPressed:()=>_downloadAttendance(context,_classFor(widget.classes,_selectedClass!)),icon:const Icon(Icons.download),label:const Text('Export Attendance')),
            const SizedBox(height:18),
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
            _EmptyState(
              icon: Icons.fact_check_outlined,
              title: 'Select a class',
              message: widget.classes.isEmpty
                  ? 'No classes selected yet. Tap Choose / Add Subject to add a class first.'
                  : 'Choose a class above, or tap Choose / Add Subject to select one.',
            ),
        ],
      ),
    );
  }

  Future<void> _openSubjectPicker(_StaffClass? selected) async {
    if (_choosingSubject || _loadingAttendance) return;
    setState(() => _choosingSubject = true);
    try {
      var cls = selected;
      if (cls == null && widget.classes.isEmpty) {
        final choice = await _classToAdd(context);
        if (choice == null || choice.remove || !mounted) return;
        final id=choice.id;
        await EduTrackApi.instance.request('staff.classes.select',payload:{'classId':id});
        await widget.refresh();
        if (!mounted) return;
        for (final item in widget.classes) {
          if (item.id == id) cls = item;
        }
        if (cls == null) {
          _showMessage(context,'Class added. Refresh My Class and try again.');
          return;
        }
      } else if (cls == null) {
        cls = await showDialog<_StaffClass>(
          context:context,
          builder:(ctx)=>AlertDialog(
            title:const Text('Choose a class'),
            content:SingleChildScrollView(child:Column(mainAxisSize:MainAxisSize.min,children:[
              for(final item in widget.classes) ListTile(
                title:Text(item.name),subtitle:Text(item.department),
                onTap:()=>Navigator.pop(ctx,item),
              ),
            ])),
            actions:[TextButton(onPressed:()=>Navigator.pop(ctx),child:const Text('Cancel'))],
          ),
        );
      }
      if (!mounted || cls == null || !widget.classes.any((item)=>item.id == cls!.id)) return;
      final selectedClass = cls;
      if (_selectedClass != selectedClass.name) {
        _attendanceRequest++;
        setState(() {
          _selectedClass = selectedClass.name;
          _selectedSubject = null;
          _marked.clear();
        });
      }
      final subject = await _chooseAttendanceSubject(context,selectedClass,widget.refresh);
      if (!mounted || subject == null || _selectedClass != selectedClass.name) return;
      setState(()=>_selectedSubject=subject);
      await _loadExistingAttendance();
    } catch(e) {
      if (mounted) _showMessage(context,'Could not select class or subject: $e');
    } finally {
      if (mounted) setState(()=>_choosingSubject=false);
    }
  }

  Future<void> _loadExistingAttendance() async {
    final subject = _selectedSubject;
    if (_selectedClass == null || subject == null) return;
    final request = ++_attendanceRequest;
    setState(() { _marked.clear(); _loadingAttendance = true; });
    try {
      final cls = _classFor(widget.classes,_selectedClass);
      final response = await EduTrackApi.instance.request('staff.attendance.get',payload:{'classId':cls.id,'subjectId':subject,'date':_dayValue(_selectedDate)});
      if(!mounted || request != _attendanceRequest || _selectedSubject != subject) return;
      final rollById = {for(final s in cls.students)s.id:s.rollNumber};
      setState(() {
        for(final row in _maps(response['records'])) {
          final roll = rollById[_str(row,'student_id')];
          if(roll != null) _marked[roll] = ['present','late','excused'].contains(row['attendance_status']);
        }
      });
    } catch(e) { if(mounted) _showMessage(context,'Could not load attendance: $e'); }
    finally { if(mounted && request == _attendanceRequest) setState(()=>_loadingAttendance=false); }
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
      setState(() => _selectedDate = value);
      await _loadExistingAttendance();
    }
  }

  Future<void> _saveAttendance() async {
    final subject = _selectedSubject;
    if (_loadingAttendance || subject == null) { _showMessage(context,'Select a subject and wait for attendance to load.'); return; }
    try {
      final cls = _classFor(widget.classes,_selectedClass);
      if (cls.students.isEmpty || cls.students.any((s)=>!_marked.containsKey(s.rollNumber))) { _showMessage(context,'Mark attendance for each active student.'); return; }
      setState(()=>_loadingAttendance=true);
      await EduTrackApi.instance.request('staff.attendance.save',payload:{
        'classId':cls.id,'subjectId':subject,'date':_dayValue(_selectedDate),
        'entries':cls.students.map((s)=>{'studentId':s.id,'status':_marked[s.rollNumber]==true?'present':'absent'}).toList(),
      });
      if(!mounted) return;
      widget.onChanged();
      _showMessage(context,'Attendance saved for class $_selectedClass.');
    } catch(e) { if(mounted) _showMessage(context,'Attendance not saved: $e'); }
    finally { if(mounted) setState(()=>_loadingAttendance=false); }
  }
}

// -----------------------------------------------------------------------------
// STUDY MATERIALS
// -----------------------------------------------------------------------------

class _MaterialsPage extends StatefulWidget {
  final List<_StaffClass> classes;
  final List<_Material> materials;
  final Future<bool> Function() confirmPassword;
  final String Function() currentPassword;
  final void Function(_Material) onAdd;
  final Future<void> Function() refresh;

  const _MaterialsPage({
    required this.classes,
    required this.materials,
    required this.confirmPassword,
    required this.currentPassword,
    required this.onAdd,
    required this.refresh,
  });

  @override
  State<_MaterialsPage> createState() => _MaterialsPageState();
}

class _MaterialsPageState extends State<_MaterialsPage> {
  bool _uploadingMaterial=false;
  String _uploadLabel='';
  double? _uploadProgress;
  String _search = '';
  String? _selectedClass;
  final Set<_Material> _selected = {};
  bool _selectionMode = false;
  bool _mutating = false;

  Future<void> _renameItem(_Material item) async {
    if(_mutating || item.id.isEmpty)return;
    final controller=TextEditingController(text:item.title);
    final route=DialogRoute<String>(context:context,builder:(ctx)=>AlertDialog(
      title:const Text('Edit Material Name'),
      content:TextField(controller:controller,autofocus:true,maxLength:200,decoration:const InputDecoration(labelText:'Material title')),
      actions:[
        TextButton(onPressed:()=>Navigator.pop(ctx),child:const Text('Cancel')),
        FilledButton(onPressed:(){final value=controller.text.trim();if(value.isNotEmpty)Navigator.pop(ctx,value);},child:const Text('Save Name')),
      ],
    ));
    final value=await Navigator.of(context).push(route);await route.completed;controller.dispose();
    if(value==null || value==item.title || !mounted || _mutating)return;
    setState(()=>_mutating=true);
    try {
      if(!await widget.confirmPassword() || !mounted)return;
      final result=await EduTrackApi.instance.request('staff.materials.rename',payload:{'id':item.id,'title':value,'confirmPassword':widget.currentPassword()});
      final material=result['material'];
      if(material is! Map || material[r'$id']!=item.id || material['title']!=value)throw StateError('Server did not confirm the new title.');
      if(!mounted)return;
      setState(() {
        final index=widget.materials.indexWhere((m)=>m.id==item.id);
        if(index>=0){final current=widget.materials[index];widget.materials[index]=_Material(id:current.id,title:value,className:current.className,attachments:current.attachments);}
        _selected.clear();_selectionMode=false;
      });
      _showMessage(context,'Material renamed.');
    } catch(e){if(mounted)_showMessage(context,'Rename not completed: $e');}
    finally {if(mounted)setState(()=>_mutating=false);}
  }

  Future<void> _deleteItems(List<_Material> items) async {
    if(_mutating)return;
    if(items.isEmpty || items.any((item)=>item.id.isEmpty)) { _showMessage(context,'Select synced materials first.'); return; }
    final approved=await showDialog<bool>(context:context,builder:(ctx)=>AlertDialog(
      title:const Text('Delete Study Materials?'),
      content:Text('Permanently delete ${items.length} selected material(s) and their attachments? Students will no longer be able to access them.'),
      actions:[TextButton(onPressed:()=>Navigator.pop(ctx,false),child:const Text('Cancel')),FilledButton(onPressed:()=>Navigator.pop(ctx,true),child:const Text('Delete Materials'))],
    ));
    if(approved!=true || !mounted || _mutating)return;
    setState(()=>_mutating=true);
    try {
      if(!await widget.confirmPassword() || !mounted)return;
      final api=EduTrackApi.instance;
      final ids=items.map((item)=>item.id).toList();
      final result=await api.request('staff.materials.delete',payload:{'ids':ids,'confirmPassword':widget.currentPassword()});
      if(result['deletedCount']!=ids.length)throw StateError('Not all selected materials were confirmed deleted.');
      if(!mounted)return;
      setState(() {widget.materials.removeWhere((item)=>ids.contains(item.id)); _selected.clear(); _selectionMode=false;});
      _showMessage(context,'Selected materials deleted.');
    } catch(e) {if(mounted){await widget.refresh();if(mounted){setState((){_selected.clear();_selectionMode=false;});_showMessage(context,'Delete not completed: $e');}}}
    finally {if(mounted)setState(()=>_mutating=false);}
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
              onPressed: _uploadingMaterial ? null : _selectedClass == null
                  ? () => _showMessage(context, 'Select a class first.')
                  : _uploadMaterial,
              icon: const Icon(Icons.upload_file),
              label: const Text('Upload Study Material'),
              style: FilledButton.styleFrom(backgroundColor: staffBlue),
            ),
          ),
          if(_uploadingMaterial) Padding(padding: const EdgeInsets.symmetric(vertical:12),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[Text(_uploadLabel),const SizedBox(height:8),LinearProgressIndicator(value:_uploadProgress,semanticsLabel:'File upload progress'),if(_uploadProgress!=null) Text('${(_uploadProgress!*100).floor()}%')])),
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
                      : Row(mainAxisSize:MainAxisSize.min,children:[
                          IconButton(tooltip:'Edit Material Name',icon:const Icon(Icons.edit_outlined,color:staffBlue),onPressed:_mutating?null:()=>_renameItem(item)),
                          IconButton(tooltip:'Delete Material',icon:const Icon(Icons.delete_outline,color:Colors.redAccent),onPressed:_mutating?null:()=>_deleteItems([item])),
                        ]),
                ),
              );
            }),
        ],
      ),
    );
  }

  Future<void> _uploadMaterial() async {
    if(_uploadingMaterial)return;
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
    try {
      final cls = _classFor(widget.classes,result.className);
      final subject = await _chooseSubject(context,cls);
      if(subject == null || !mounted) return;
      final api = EduTrackApi.instance;
      setState((){_uploadingMaterial=true;_uploadLabel='Preparing files';_uploadProgress=null;});
      final files = await api.prepareAttachments(result.attachments, entityType: 'study_material');
      if(mounted)setState(()=>_uploadLabel='Publishing');
      final response = await api.request('staff.materials.create',payload:{'title':result.title,'classId':cls.id,'subjectId':subject,'materialType':'notes'});
      final id = _str(Map<String,dynamic>.from(response['material'] as Map),r'$id');
      final errors = await api.uploadAttachments('study_material',id,files,onProgress:(label,progress){if(mounted)setState((){_uploadLabel=label;_uploadProgress=progress;});});
      final attached = await _readAttachments('study_material',id);
      if(!mounted) return;
      widget.onAdd(_Material(id:id,title:result.title,className:result.className,attachments:attached));
      setState(() {});
      _showMessage(context,errors.isEmpty ? 'Material added.' : 'Material saved; some attachments failed: ${errors.join('; ')}');
    } catch(e) { if(mounted) _showMessage(context,'Material not completed: $e'); }
    finally { if(mounted)setState(()=>_uploadingMaterial=false); }
  }
}

// -----------------------------------------------------------------------------
// NOTIFICATIONS
// -----------------------------------------------------------------------------

class _NotificationsPage extends StatefulWidget {
  final List<_StaffNotification> notifications;
  final Future<void> Function() refresh;

  const _NotificationsPage({
    required this.notifications,
    required this.refresh,
  });

  @override
  State<_NotificationsPage> createState() => _NotificationsPageState();
}

class _NotificationsPageState extends State<_NotificationsPage> {
  final Set<_StaffNotification> _selected = {};
  final Set<String> _deletedIds = {};
  bool _selectionMode = false;
  bool _deleting = false;

  Future<void> _deleteItems(List<_StaffNotification> items) async {
    if(_deleting)return;
    if(items.isEmpty||items.any((item)=>item.id.isEmpty)){_showMessage(context,'Select synced notifications.');return;}
    setState(()=>_deleting=true);
    try {
      final ids=items.map((item)=>item.id).toList();
      if(!await deletePersonalNotifications(context,ids)||!mounted)return;
      setState((){_deletedIds.addAll(ids);widget.notifications.removeWhere((item)=>ids.contains(item.id));_selected.clear();_selectionMode=false;});
      _showMessage(context,'Notifications deleted.');
      await widget.refresh();
    } catch(e){if(mounted){await widget.refresh();if(mounted){setState((){_selected.clear();_selectionMode=false;});_showMessage(context,'Could not delete notifications: $e');}}}
    finally {if(mounted)setState(()=>_deleting=false);}
  }

  @override
  Widget build(BuildContext context) {
    final items = widget.notifications.where((item)=>!_deletedIds.contains(item.id)).toList();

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
  final Future<void> Function(String) onPasswordChanged;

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
  Future<void> Function(String) onPasswordChanged,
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
    try { await onPasswordChanged(result); if(context.mounted) _showMessage(context,'Password updated.'); } catch(e) { if(context.mounted) _showMessage(context,'Password not changed: $e'); }
  }
}

// -----------------------------------------------------------------------------
// PASSWORD CONFIRMATION
// -----------------------------------------------------------------------------

Future<String?> _askForPassword(
  BuildContext context,
  String correctPassword,
) async {
  final controller = TextEditingController();
  bool obscure = true;

  final result = await showDialog<String>(
    context: context,
    builder: (dialogContext) => StatefulBuilder(
      builder: (context, setDialogState) => AlertDialog(
        title: const Text('Confirm Your Password'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text(
              'Enter your current Staff password to confirm this change.',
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
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: staffBlue),
            onPressed: () {
              if (controller.text.isNotEmpty && (correctPassword.isEmpty || controller.text == correctPassword)) {
                Navigator.pop(dialogContext, controller.text);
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

  controller.clear();controller.dispose();
  return result;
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
              child: InkWell(onTap: file is _RemoteFile ? () async { try { await EduTrackApi.instance.downloadAttachment(file.attachmentId); } catch(e) { debugPrint('Attachment download failed: $e'); } } : null, child: Text(
                file.name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  color: staffText,
                  fontWeight: FontWeight.w600,
                  fontSize: 12,
                ),
              )),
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

List<Map<String,dynamic>> _maps(dynamic value) => value is List ? value.map((r)=>Map<String,dynamic>.from(r as Map)).toList() : [];
String _str(Map<String,dynamic> row, String key) => row[key]?.toString() ?? '';
DateTime _dateValue(dynamic date) => DateTime.tryParse(date?.toString() ?? '')?.toLocal() ?? DateTime.now();
String _dayValue(DateTime d) => '${d.year}-${d.month.toString().padLeft(2,'0')}-${d.day.toString().padLeft(2,'0')}';
Future<List<PlatformFile>> _readAttachments(String type,String id) async {
  final response=await EduTrackApi.instance.request('files.list',payload:{'entityType':type,'entityId':id});
  return _remoteFiles(response['files']);
}
List<PlatformFile> _remoteFiles(dynamic raw) => _maps(raw).map((r)=>_RemoteFile(_str(r,r'$id'),_str(r,'file_name'),(r['file_size'] as num?)?.toInt() ?? 0)).toList();
final class _RemoteFile extends PlatformFile {
  final String attachmentId;
  @override final String name;
  final int size;
  _RemoteFile(this.attachmentId,this.name,this.size);
  @override Uri get uri => Uri(scheme:'edutrack', path:attachmentId);
  @override Never get xFile => throw UnsupportedError('Use secure attachment download.');
  @override int lengthSync() => size;
  @override Future<int?> length() async => size;
  @override Future<Uint8List> readAsBytes() async {
    final data = await EduTrackApi.instance.request('files.download',payload:{'attachmentId':attachmentId});
    return base64Decode(data['base64'].toString());
  }
  @override Stream<Uint8List> readAsByteStream() async* { yield await readAsBytes(); }
}
_StaffClass _classFor(List<_StaffClass> classes, String? name) => classes.firstWhere((c)=>c.name == name, orElse:()=>throw Exception('Choose an assigned class.'));
Future<void> _downloadAttendance(BuildContext context,_StaffClass cls) async {
  try{
    final result=await EduTrackApi.instance.request('staff.attendance.export',payload:{'classId':cls.id});
    final bytes=buildAttendanceExcel(result);
    final filename='attendance-'+cls.name.replaceAll(RegExp(r'[^A-Za-z0-9_-]'),'_')+'.xlsx';
    final path=await FilePicker.saveFile(dialogTitle:'Save Attendance',fileName:filename,type:FileType.custom,allowedExtensions:['xlsx'],bytes:bytes);
    if(context.mounted && path!=null)_showMessage(context,'Attendance sheet saved.');
  }catch(e){if(context.mounted)_showMessage(context,'Attendance export failed: $e');}
}

typedef _StaffClassCatalogChoice = ({String id,String name,bool remove});

String _catalogDepartmentKey(Map<String,dynamic> row) =>
    _str(row,'departmentCode').trim().isNotEmpty?_str(row,'departmentCode').trim():_str(row,'departmentName').trim();
String _catalogDepartmentLabel(Map<String,dynamic> row) {
  final code=_catalogDepartmentKey(row),name=_str(row,'departmentName');
  return name.isNotEmpty&&name!=code?'$name ($code)':code;
}
String _catalogYear(Map<String,dynamic> row) =>
    _str(row,'academicYear').isNotEmpty?_str(row,'academicYear'):'Year not listed';
String _catalogBatchKey(Map<String,dynamic> row) =>
    _str(row,'batchId').isNotEmpty?'batch:${_str(row,'batchId')}':'existing:${_catalogYear(row)}';
String _catalogBatchLabel(Map<String,dynamic> row) {
  if(_str(row,'batchId').isEmpty)return 'Existing classes · ${_catalogYear(row)}';
  return _str(row,'batchLabel').isNotEmpty?_str(row,'batchLabel'):_catalogYear(row);
}
Map<String,List<Map<String,dynamic>>> _groupCatalog(List<Map<String,dynamic>> rows,String Function(Map<String,dynamic>) key) {
  final groups=<String,List<Map<String,dynamic>>>{};
  for(final row in rows){
    final id=key(row);
    if(id.isNotEmpty && _str(row,'id').isNotEmpty) (groups[id]??=[]).add(row);
  }
  return groups;
}
String _selectedCount(List<Map<String,dynamic>> rows) {
  final count=rows.where((row)=>row['selected']==true).length;
  return count>0?' ($count added)':'';
}

Future<_StaffClassCatalogChoice?> _classToAdd(BuildContext context,{bool allowRemove=false}) async {
  final data=await EduTrackApi.instance.request('staff.classes.catalog');
  if(!context.mounted)return null;
  var rows=_maps(data['classes']);
  String? department,batch;
  var loading=false;
  String error='';
  return showDialog<_StaffClassCatalogChoice>(context:context,builder:(ctx)=>StatefulBuilder(builder:(ctx,update){
    final departments=_groupCatalog(rows,_catalogDepartmentKey);
    final departmentRows=departments[department]??[];
    final batches=_groupCatalog(departmentRows,_catalogBatchKey);
    final classRows=batches[batch]??[];
    final departmentKeys=departments.keys.toList()..sort((a,b)=>_catalogDepartmentLabel(departments[a]!.first).compareTo(_catalogDepartmentLabel(departments[b]!.first)));
    String batchLabel(String key) {
      final label=_catalogBatchLabel(batches[key]!.first);
      final duplicates=batches.values.where((items)=>_catalogBatchLabel(items.first)==label).length;
      return duplicates>1?'$label · ${key.length>8?key.substring(key.length-8):key}':label;
    }
    final batchKeys=batches.keys.toList()..sort((a,b)=>batchLabel(a).compareTo(batchLabel(b)));
    Future<void> refreshCatalog() async {
      if(loading)return;
      update((){loading=true;error='';});
      try{
        final refreshed=await EduTrackApi.instance.request('staff.classes.catalog');
        if(!ctx.mounted)return;
        update((){
          rows=_maps(refreshed['classes']);
          final updatedDepartments=_groupCatalog(rows,_catalogDepartmentKey);
          if(!updatedDepartments.containsKey(department)){department=null;batch=null;}
          else if(!_groupCatalog(updatedDepartments[department]!,_catalogBatchKey).containsKey(batch)){batch=null;}
        });
      }catch(e){if(ctx.mounted)update(()=>error='Could not refresh classes: $e');}
      finally{if(ctx.mounted)update(()=>loading=false);}
    }
    return AlertDialog(
      title:const Text('Add Class'),
      content:SizedBox(width:420,height:400,child:Column(mainAxisSize:MainAxisSize.min,children:[
        const Text('Select a department, then a batch, then a class.'),
        InputDecorator(decoration:const InputDecoration(labelText:'Department'),child:DropdownButtonHideUnderline(
          child:DropdownButton<String>(isExpanded:true,key:const Key('staff-catalog-department'),
            hint:const Text('Select Department'),value:departments.containsKey(department)?department:null,
            items:[for(final key in departmentKeys)DropdownMenuItem(value:key,child:Text(_catalogDepartmentLabel(departments[key]!.first)+_selectedCount(departments[key]!),maxLines:1,overflow:TextOverflow.ellipsis))],
            onChanged:loading?null:(value)=>update((){department=value;batch=null;}),
          ),
        )),
        InputDecorator(decoration:const InputDecoration(labelText:'Batch'),child:DropdownButtonHideUnderline(
          child:DropdownButton<String>(isExpanded:true,key:const Key('staff-catalog-batch'),
            hint:const Text('Select Batch'),value:batches.containsKey(batch)?batch:null,
            items:[for(final key in batchKeys)DropdownMenuItem(value:key,child:Text(batchLabel(key)+_selectedCount(batches[key]!),maxLines:1,overflow:TextOverflow.ellipsis))],
            onChanged:loading||department==null?null:(value)=>update(()=>batch=value),
          ),
        )),
        if(error.isNotEmpty)Text(error,style:const TextStyle(color:Colors.red)),
        Expanded(child:ListView(children:[
          if(loading)const Center(child:CircularProgressIndicator()),
          if(rows.isEmpty&&!loading)const Text('No active admin-created classes found. Ask Admin to create a class in a batch, then refresh.'),
          if(rows.isNotEmpty&&batch==null&&!loading)const Padding(padding:EdgeInsets.symmetric(vertical:12),child:Text('Choose a department and batch to view available classes.')),
          if(!loading) for(final row in classRows)
            ListTile(title:Text(_str(row,'className')),subtitle:Text(_str(row,'classCode')+(row['selected']==true?' · Added to My Classes':'')),
              trailing:TextButton(
                onPressed:row['selected']==true&&!allowRemove?null:()=>Navigator.pop(ctx,(id:_str(row,'id'),name:_str(row,'className'),remove:row['selected']==true)),
                child:Text(row['selected']==true?(allowRemove?'Remove':'Added'):'Add'),
              ),
              enabled:row['selected']!=true||allowRemove,
              onTap:row['selected']==true&&!allowRemove?null:()=>Navigator.pop(ctx,(id:_str(row,'id'),name:_str(row,'className'),remove:row['selected']==true)),
            ),
        ])),
      ])),
      actions:[
        TextButton(onPressed:loading?null:refreshCatalog,child:const Text('Refresh Classes')),
        TextButton(onPressed:()=>Navigator.pop(ctx),child:const Text('Cancel')),
      ],
    );
  }));
}

Future<String?> _chooseAttendanceSubject(BuildContext context,_StaffClass cls,Future<void> Function() refresh) async {
  try{
    final result=await EduTrackApi.instance.request('staff.subjects.catalog',payload:{'classId':cls.id});
    if(!context.mounted)return null;
    final rows=_maps(result['subjects']);
    String query='';
    final choice=await showDialog<String>(context:context,builder:(ctx)=>StatefulBuilder(builder:(ctx,update){
      final term=query.trim();
      final filtered=rows.where((r)=>(_str(r,'name')+' '+_str(r,'code')).toLowerCase().contains(term.toLowerCase())).toList();
      void addSubject()=>Navigator.pop(ctx,'__create__');
      return AlertDialog(
        title:const Text('Choose subject'),
        content:SizedBox(width:420,height:320,child:Column(mainAxisSize:MainAxisSize.min,children:[
          TextField(decoration:const InputDecoration(labelText:'Search subjects'),onChanged:(v)=>update(()=>query=v)),
          const SizedBox(height:8),
          SizedBox(width:double.infinity,child:FilledButton.icon(
            onPressed:addSubject,icon:const Icon(Icons.add),label:const Text('Add Subject'),
            style:FilledButton.styleFrom(backgroundColor:staffBlue),
          )),
          Expanded(child:ListView(children:[
            if(filtered.isEmpty) ...[
              const Padding(padding:EdgeInsets.symmetric(vertical:8),child:Text('No matching subject found.')),
              if(term.isNotEmpty) TextButton.icon(onPressed:addSubject,icon:const Icon(Icons.add),
                label:Text('Add “$term”',maxLines:2,overflow:TextOverflow.ellipsis)),
            ],
            for(final row in filtered)
              ListTile(title:Text(_str(row,'name')),subtitle:Text(_str(row,'code')),trailing:row['selected']==true?const Icon(Icons.check,color:staffBlue):null,
                onTap:()=>Navigator.pop(ctx,_str(row,'id'))),
          ])),
        ])),actions:[TextButton(onPressed:()=>Navigator.pop(ctx),child:const Text('Cancel'))],
      );
    }));
    if(choice==null || !context.mounted)return null;
    if(choice=='__create__'){
      final name=TextEditingController(text:query.trim()),code=TextEditingController();
      final route=DialogRoute<Map<String,String>>(context:context,builder:(ctx)=>AlertDialog(
        title:const Text('Add Subject'),content:Column(mainAxisSize:MainAxisSize.min,children:[
          TextField(controller:name,maxLength:120,decoration:const InputDecoration(labelText:'Subject Name')),
          TextField(controller:code,maxLength:30,decoration:const InputDecoration(labelText:'Subject Code')),
        ]),actions:[TextButton(onPressed:()=>Navigator.pop(ctx),child:const Text('Cancel')),
          FilledButton(onPressed:(){if(name.text.trim().isNotEmpty && code.text.trim().isNotEmpty)Navigator.pop(ctx,{'subjectName':name.text.trim(),'subjectCode':code.text.trim()});},child:const Text('Create Subject'))],
      ));
      final input=await Navigator.of(context).push(route);
      await route.completed;
      name.dispose();code.dispose();
      if(input==null || !context.mounted)return null;
      final created=await EduTrackApi.instance.request('staff.subjects.create',payload:{'classId':cls.id,...input});
      await refresh();
      final row=created['subject'];
      if(row is Map){
        final id=row['id']??row[r'$id'];
        if(id!=null)return id.toString();
      }
      final subjectId=created['subjectId'];
      if(subjectId!=null)return subjectId.toString();
      throw Exception('Created subject response did not include an ID.');
    }
    await EduTrackApi.instance.request('staff.subjects.select',payload:{'classId':cls.id,'subjectId':choice});
    await refresh();
    return choice;
  }catch(e){if(context.mounted)_showMessage(context,'Could not select subject: $e');return null;}
}

Future<String?> _chooseSubject(BuildContext context, _StaffClass cls) async {
  if (cls.subjectIds.isEmpty) { _showMessage(context,'No subject has been assigned to this class.'); return null; }
  if (cls.subjectIds.length == 1) return cls.subjectIds.values.single;
  return showDialog<String>(context:context,builder:(ctx)=>AlertDialog(
    title:const Text('Choose subject'),
    content:SingleChildScrollView(child:Column(mainAxisSize:MainAxisSize.min,children:[
      for(final entry in cls.subjectIds.entries) ListTile(title:Text(entry.key),onTap:()=>Navigator.pop(ctx,entry.value)),
    ])),
    actions:[TextButton(onPressed:()=>Navigator.pop(ctx),child:const Text('Cancel'))],
  ));
}

class _StaffClass {
  final String id;
  final Map<String,String> subjectIds;
  final String name;
  final String department;
  final String batch;
  final List<String> subjects;
  final List<_Student> students;

  _StaffClass({
    this.id = '', this.subjectIds = const {},
    required this.name,
    required this.department,
    required this.batch,
    required this.subjects,
    required this.students,
  });
}

class _Student {
  final String id;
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
    this.parentPhone = '', this.id = '',
  ]);
}

class _Assignment {
  final String id;
  final String title;
  final String description;
  final String className;
  final DateTime deadline;
  final int reminderDays;
  final List<PlatformFile> attachments;

  _Assignment({
    this.id = '',
    required this.title,
    required this.description,
    required this.className,
    required this.deadline,
    required this.reminderDays,
    this.attachments = const [],
  });
}

class _Notice {
  final String id;
  final String title;
  final String description;
  final String className;
  final DateTime createdAt;
  final List<PlatformFile> attachments;

  _Notice({
    this.id = '',
    required this.title,
    required this.description,
    required this.className,
    required this.createdAt,
    this.attachments = const [],
  });
}

class _Material {
  final String id;
  final String title;
  final String className;
  final List<PlatformFile> attachments;

  _Material({
    this.id = '',
    required this.title,
    required this.className,
    this.attachments = const [],
  });
}

class _StaffNotification {
  final String id;
  final String message;
  final DateTime createdAt;

  final bool isRead;
  _StaffNotification(this.message, this.createdAt, [this.id = '',this.isRead=false]);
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