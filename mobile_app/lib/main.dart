import 'phone_push.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'staff_workspace.dart';
import 'admin_workspace.dart';
import 'edutrack_api.dart';
import 'notification_actions.dart';
import 'student_ai_chat.dart';
import 'material_preview.dart';
import 'complaint_box.dart';
import 'package:file_picker/file_picker.dart';

void main() => runApp(const EduTrackApp());

const Color primaryColor = Color(0xFF3449A5);
const Color backgroundColor = Color(0xFFF5F7FC);
const Color textColor = Color(0xFF202B45);

final GlobalKey<NavigatorState> rootNavigatorKey = EduTrackApi.navigatorKey;

class EduTrackApp extends StatelessWidget {
  const EduTrackApp({super.key,this.restoreOnStart=true});
  final bool restoreOnStart;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      navigatorKey: rootNavigatorKey,
      debugShowCheckedModeBanner: false,
      title: 'EduTrack',
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(seedColor: primaryColor),
        scaffoldBackgroundColor: backgroundColor,
        appBarTheme: const AppBarTheme(
          backgroundColor: Colors.white,
          foregroundColor: textColor,
          elevation: 0,
        ),
        inputDecorationTheme: InputDecorationTheme(
          filled: true,
          fillColor: Colors.white,
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
        ),
      ),
      home: LoginScreen(restoreOnStart:restoreOnStart),
    );
  }
}

// Keeps authentication replaceable in isolated widget tests without changing the live API.
class LoginAuth {
  const LoginAuth();
  Future<Map<String, dynamic>> signIn(String id, String password) => EduTrackApi.instance.signIn(id, password);
  Future<Map<String, dynamic>> currentProfile() => EduTrackApi.instance.currentProfile();
  Future<Map<String,dynamic>?> restoreSession()=>EduTrackApi.instance.restoreSession();
  Future<void> changePassword(String password) => EduTrackApi.instance.changePassword(password);
  Future<void> signOut() => EduTrackApi.instance.signOut();
}

class LoginScreen extends StatefulWidget {
  final LoginAuth auth;
  final bool restoreOnStart;
  const LoginScreen({super.key, this.auth = const LoginAuth(),this.restoreOnStart=false});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  String role = 'Student';
  final userController = TextEditingController();
  final passwordController = TextEditingController();

  bool _signingIn = false, _restoring = false;
  String? _firstLoginId;
  String? _firstLoginRole;
  String? _newPasswordDraft;

  void _loginMessage(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message)),
    );
  }

  Future<void> _clearLoginSession() async {
    try {
      await widget.auth.signOut();
    } catch (_) {
      // The previous session may already have expired.
    }
  }

  @override
  void initState(){
    super.initState();
    if(widget.restoreOnStart){
      _restoring=true;
      WidgetsBinding.instance.addPostFrameCallback((_)=>_restoreExistingSession());
    }
  }

  Future<void> _restoreExistingSession()async{
    if(!mounted)return;
    var openedWorkspace=false;
    try{
      final profile=await widget.auth.restoreSession();
      if(!mounted||profile==null)return;
      final actual=profile['role']?.toString().toLowerCase();
      final id=profile['loginId']?.toString().trim()??'';
      if(profile['isActive']!=true||profile['mustChangePassword']!=false||id.isEmpty||!['student','staff','admin'].contains(actual)){
        await _clearLoginSession();
        return;
      }
      final role=actual![0].toUpperCase()+actual.substring(1);
      _openWorkspace(role,id,'');
      openedWorkspace=true;
    }catch(_){if(mounted)await _clearLoginSession();}
    // Keep the loading screen until the successful replacement route disposes
    // this screen. Otherwise the login form flashes during the transition.
    finally{if(mounted&&!openedWorkspace)setState(()=>_restoring=false);}
  }

  void _openWorkspace(String role,String verifiedId,String enteredPassword){
    final auth=widget.auth;
    final navigator=Navigator.of(context,rootNavigator:true);
    Future<void> logout()async{
      try{await auth.signOut();}catch(_){}
      if(navigator.mounted)navigator.pushAndRemoveUntil(MaterialPageRoute<void>(builder:(_)=>const LoginScreen()),(route)=>false);
    }
    Navigator.pushReplacement(context,MaterialPageRoute(builder:(_){
      if(role=='Admin')return AdminWorkspaceScreen(adminId:verifiedId,initialPassword:enteredPassword,onLogout:logout);
      if(role=='Staff')return StaffWorkspaceScreen(staffId:verifiedId,initialPassword:enteredPassword,onPasswordChanged:(_){},onLogout:logout);
      return DashboardScreen(role:role,initialPassword:enteredPassword);
    }));
  }

  Future<void> login() async {
    if (_signingIn) return;
    final enteredId = userController.text.trim();
    var enteredPassword = passwordController.text;
    final enteredRole = role;
    if (enteredId.isEmpty || enteredPassword.isEmpty) {
      _loginMessage('Please enter User ID and Password.');
      return;
    }

    if(_restoring){_loginMessage('Checking your saved session. Please wait.');return;}
    _signingIn = true;
    final api = widget.auth;
    try {
      // Reuse the existing fields and button for first-login setup. No visual
      // changes to the original login screen or any workspace are required.
      if (_firstLoginId != null) {
        if (enteredId.toLowerCase() != _firstLoginId!.toLowerCase() ||
            enteredRole != _firstLoginRole) {
          await _clearLoginSession();
          _firstLoginId = null;
          _firstLoginRole = null;
          _newPasswordDraft = null;
          passwordController.clear();
          _loginMessage('Account changed. Enter your login password again.');
          return;
        }
        if (_newPasswordDraft == null) {
          final validLength = enteredPassword.length >= 8;
          final validAdmin = enteredRole != 'Admin' ||
              (RegExp(r'[A-Z]').hasMatch(enteredPassword) &&
               RegExp(r'[a-z]').hasMatch(enteredPassword) &&
               RegExp(r'[0-9]').hasMatch(enteredPassword) &&
               RegExp(r'[^A-Za-z0-9]').hasMatch(enteredPassword));
          if (!validLength || !validAdmin ||
              enteredPassword.toLowerCase() == enteredId.toLowerCase()) {
            _loginMessage(enteredRole == 'Admin'
                ? 'Choose at least 8 characters with uppercase, lowercase, a number and a symbol. Do not use your login ID.'
                : 'Choose at least 8 characters, different from your login ID.');
            return;
          }
          _newPasswordDraft = enteredPassword;
          passwordController.clear();
          _loginMessage('Confirm your new password in the Password field and tap Sign In.');
          return;
        }
        if (_newPasswordDraft != enteredPassword) {
          _newPasswordDraft = null;
          passwordController.clear();
          _loginMessage('Passwords do not match. Enter your new password again.');
          return;
        }

        Map<String, dynamic> profile;
        try {
          profile = await api.currentProfile();
        } catch (_) {
          _firstLoginId = null;
          _firstLoginRole = null;
          _newPasswordDraft = null;
          await _clearLoginSession();
          if (mounted) passwordController.clear();
          _loginMessage('Session expired. Sign in again with your initial password.');
          return;
        }
        if (profile['loginId'].toString().toLowerCase() != enteredId.toLowerCase() ||
            profile['role']?.toString().toLowerCase() != enteredRole.toLowerCase() ||
            profile['mustChangePassword'] != true) {
          _firstLoginId = null;
          _firstLoginRole = null;
          _newPasswordDraft = null;
          await _clearLoginSession();
          if (mounted) passwordController.clear();
          _loginMessage('Sign in again to continue.');
          return;
        }
        try {
          await api.changePassword(enteredPassword);
        } catch (error) {
          _newPasswordDraft = null;
          if (mounted) passwordController.clear();
          _loginMessage('Could not set password: ${error.toString().replaceFirst('Exception: ', '')}');
          return;
        }
        _firstLoginId = null;
        _firstLoginRole = null;
        _newPasswordDraft = null;
        await _clearLoginSession();
        if (mounted) passwordController.clear();
        _loginMessage('Password updated. Sign in with your new password.');
        return;
      }

      // A local preview previously accepted every non-empty ID. Always ask
      // Appwrite to authenticate the registered ID and verify its actual role.
      await _clearLoginSession();
      final profile = await api.signIn(enteredId, enteredPassword);
      if (!mounted) {
        await _clearLoginSession();
        return;
      }
      final actualRole = profile['role']?.toString().toLowerCase();
      if (actualRole != enteredRole.toLowerCase()) {
        await _clearLoginSession();
        _loginMessage('This ID is not registered for the selected role.');
        return;
      }
      final verifiedId = profile['loginId']?.toString() ?? enteredId;
      if (profile['mustChangePassword'] == true) {
        passwordController.clear();
        if (enteredRole == 'Admin') {
          // Preserve the existing admin first-login workflow.
          _firstLoginId = verifiedId;
          _firstLoginRole = enteredRole;
          _newPasswordDraft = null;
          _loginMessage('First login: enter a new password in the Password field, then tap Sign In.');
          return;
        }
        final created = await Navigator.of(context).push<String>(
          MaterialPageRoute(builder: (_) => FirstLoginPasswordPage(
            loginId: verifiedId, role: enteredRole, auth: api,
          )),
        );
        if (!mounted || created == null) {
          await _clearLoginSession();
          return;
        }
        enteredPassword = created;
      }
      passwordController.clear();
      _openWorkspace(enteredRole,verifiedId,enteredPassword);
    } catch (error) {
      if (_firstLoginId == null) await _clearLoginSession();
      _loginMessage(error.toString().replaceFirst('Exception: ', ''));
    } finally {
      _signingIn = false;
    }
  }

  @override
  void dispose() {
    userController.dispose();
    passwordController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if(_restoring){
      return const Scaffold(
        body:SafeArea(child:Center(child:Column(
          mainAxisSize:MainAxisSize.min,
          children:[
            Icon(Icons.school_rounded,color:primaryColor,size:64),
            SizedBox(height:16),
            Text('EduTrack',style:TextStyle(fontSize:28,fontWeight:FontWeight.bold,color:primaryColor)),
            SizedBox(height:24),
            CircularProgressIndicator(color:primaryColor),
            SizedBox(height:16),
            Text('Checking saved session'),
          ],
        ))),
      );
    }
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(28),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(
                children: [
                  const Icon(Icons.school, size: 75, color: primaryColor),
                  const SizedBox(height: 15),
                  const Text(
                    'EduTrack',
                    style: TextStyle(
                      fontSize: 32,
                      fontWeight: FontWeight.bold,
                      color: primaryColor,
                    ),
                  ),
                  const Text('Smart Academic Management System'),
                  const SizedBox(height: 40),
                  DropdownButtonFormField<String>(
                    initialValue: role,
                    decoration: const InputDecoration(labelText: 'Login as'),
                    items: ['Student', 'Staff', 'Admin']
                        .map((r) => DropdownMenuItem(value: r, child: Text(r)))
                        .toList(),
                    onChanged: (v) {
                      if (v != null) setState(() => role = v);
                    },
                  ),
                  const SizedBox(height: 18),
                  TextField(
                    controller: userController,
                    decoration: const InputDecoration(
                      labelText: 'User ID',
                      prefixIcon: Icon(Icons.person_outline),
                    ),
                  ),
                  const SizedBox(height: 15),
                  TextField(
                    controller: passwordController,
                    obscureText: true,
                    decoration: const InputDecoration(
                      labelText: 'Password',
                      prefixIcon: Icon(Icons.lock_outline),
                    ),
                  ),
                  const SizedBox(height: 25),
                  SizedBox(
                    width: double.infinity,
                    height: 52,
                    child: FilledButton(
                      onPressed: login,
                      child: const Text('Sign In'),
                    ),
                  ),
                  const SizedBox(height: 15),
                  const Text(
                    'Academic management made simpler.',
                    style: TextStyle(color: Colors.blueGrey, fontSize: 12),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

// First-time staff and student passwords are entered on a dedicated route.
class FirstLoginPasswordPage extends StatefulWidget {
  final String loginId, role;
  final LoginAuth auth;
  const FirstLoginPasswordPage({super.key, required this.loginId,
    required this.role, this.auth = const LoginAuth()});

  @override
  State<FirstLoginPasswordPage> createState() => _FirstLoginPasswordPageState();
}

class _FirstLoginPasswordPageState extends State<FirstLoginPasswordPage> {
  final _form = GlobalKey<FormState>();
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  bool _hideNew = true, _hideConfirm = true, _busy = false;
  String? _error, _savedPassword;

  bool _matches(Map<String, dynamic> profile) =>
      profile['loginId']?.toString().toLowerCase() == widget.loginId.toLowerCase() &&
      profile['role']?.toString().toLowerCase() == widget.role.toLowerCase();

  Future<void> _save() async {
    if (_busy || (_savedPassword == null && !_form.currentState!.validate())) return;
    setState(() { _busy = true; _error = null; });
    final auth = widget.auth;
    final password = _savedPassword ?? _password.text;
    try {
      if (_savedPassword == null) {
        final before = await auth.currentProfile();
        if (!_matches(before) || before['mustChangePassword'] != true) {
          throw Exception('Your initial session is no longer valid. Return to sign in.');
        }
        await auth.changePassword(password);
        _savedPassword = password;
      }
      // Verify a fresh sign-in with the new password, not just the local form.
      try { await auth.signOut(); } catch (_) {}
      final after = await auth.signIn(widget.loginId, password);
      if (!_matches(after) || after['mustChangePassword'] != false) {
        throw Exception('Password setup could not be verified. Please try again.');
      }
      if (mounted) Navigator.of(context).pop(password);
    } catch (error) {
      if (mounted) setState(() {
        _error = _savedPassword == null
          ? error.toString().replaceFirst('Exception: ', '')
          : 'Password saved, but sign-in could not be verified. Tap Retry sign in.';
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  void dispose() {
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_busy,
      child: Scaffold(
        appBar: AppBar(title: const Text('Create Password'), automaticallyImplyLeading: false),
        body: SafeArea(child: Center(child: SingleChildScrollView(
          padding: const EdgeInsets.all(28),
          child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 420),
            child: Form(key: _form, child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Icon(Icons.lock_reset, size: 70, color: primaryColor),
                const SizedBox(height: 16),
                const Text('Create your password', textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 27, fontWeight: FontWeight.bold, color: primaryColor)),
                const SizedBox(height: 10),
                Text('Welcome, ${widget.role}. Set a permanent password for your account before continuing.',
                  textAlign: TextAlign.center, style: const TextStyle(color: textColor)),
                const SizedBox(height: 28),
                TextFormField(key: const Key('first-new-password'), controller: _password,
                  obscureText: _hideNew, enabled: !_busy && _savedPassword == null,
                  autofillHints: const [AutofillHints.newPassword],
                  decoration: InputDecoration(labelText: 'New Password', prefixIcon: const Icon(Icons.lock_outline),
                    suffixIcon: IconButton(tooltip: _hideNew ? 'Show password' : 'Hide password',
                      icon: Icon(_hideNew ? Icons.visibility_off : Icons.visibility),
                      onPressed: () => setState(() => _hideNew = !_hideNew))),
                  validator: (value) {
                    final password = value ?? '';
                    if (password.length < 8) return 'Use at least 8 characters.';
                    if (password.toLowerCase() == widget.loginId.toLowerCase()) return 'Use a password different from your login ID.';
                    return null;
                  }),
                const SizedBox(height: 15),
                TextFormField(key: const Key('first-confirm-password'), controller: _confirm,
                  obscureText: _hideConfirm, enabled: !_busy && _savedPassword == null,
                  autofillHints: const [AutofillHints.newPassword],
                  decoration: InputDecoration(labelText: 'Confirm Password', prefixIcon: const Icon(Icons.lock_outline),
                    suffixIcon: IconButton(tooltip: _hideConfirm ? 'Show confirmation' : 'Hide confirmation',
                      icon: Icon(_hideConfirm ? Icons.visibility_off : Icons.visibility),
                      onPressed: () => setState(() => _hideConfirm = !_hideConfirm))),
                  validator: (value) => value != _password.text ? 'Passwords do not match.' : null),
                const SizedBox(height: 10),
                const Text('At least 8 characters, different from your login ID.', style: TextStyle(color: Colors.blueGrey, fontSize: 12)),
                if (_error != null) ...[
                  const SizedBox(height: 12),
                  Semantics(liveRegion: true, child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
                ],
                const SizedBox(height: 24),
                SizedBox(height: 52, child: FilledButton(onPressed: _busy ? null : _save,
                  child: _busy ? const SizedBox(height: 22, width: 22, child: CircularProgressIndicator(strokeWidth: 2)) :
                    Text(_savedPassword == null ? 'Create Password' : 'Retry sign in'))),
                const SizedBox(height: 10),
                TextButton(onPressed: _busy ? null : () => Navigator.of(context).pop(), child: const Text('Back to Sign In')),
              ],
            )),
          ),
        ))),
      ),
    );
  }
}

class StudentRecord {
  final int id;
  final String name, roll, email, phone, parentPhone, department, batch;

  const StudentRecord({
    required this.id,
    required this.name,
    required this.roll,
    required this.email,
    required this.phone,
    required this.parentPhone,
    required this.department,
    required this.batch,
  });
}

class ModuleItem {
  final String name, description;
  final IconData icon;
  const ModuleItem(this.name, this.description, this.icon);
}

const adminModules = [
  ModuleItem('Students', 'Manage student records', Icons.people_outline),
  ModuleItem('Staff', 'Manage staff members', Icons.school_outlined),
  ModuleItem('Departments', 'Manage academic departments', Icons.apartment),
  ModuleItem('HODs', 'Manage Heads of Departments', Icons.manage_accounts),
  ModuleItem('Classes', 'Manage classes and batches', Icons.menu_book),
  ModuleItem('Timetables', 'Manage academic schedules', Icons.calendar_month),
  ModuleItem('Notices', 'Publish college announcements', Icons.campaign),
  ModuleItem('Settings', 'Manage system settings', Icons.settings),
];

const staffModules = [
  ModuleItem('Attendance', 'Manage student attendance', Icons.fact_check),
  ModuleItem('Timetable', 'View teaching schedule', Icons.calendar_month),
  ModuleItem(
    'Study Materials',
    'Upload notes and materials',
    Icons.upload_file,
  ),
  ModuleItem('Assignments', 'Create and manage assignments', Icons.assignment),
  ModuleItem('Notices', 'View college announcements', Icons.campaign),
  ModuleItem('Students', 'View your students', Icons.people),
];

const studentModules = [
  ModuleItem('Attendance', 'View attendance percentage', Icons.fact_check),
  ModuleItem('Timetable', 'View your class schedule', Icons.calendar_month),
  ModuleItem('Study Materials', 'Access notes and resources', Icons.menu_book),
  ModuleItem('Assignments', 'View assigned tasks', Icons.assignment),
  ModuleItem(
    'Notices',
    'Timetables, notifications and circulars',
    Icons.campaign,
  ),
  ModuleItem('AI Assistant', 'Get academic assistance', Icons.smart_toy),
];

class DashboardScreen extends StatefulWidget {
  final String role, initialPassword;
  const DashboardScreen({super.key, required this.role, this.initialPassword = ''});

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  bool _exitDialogOpen = false;
  String active = 'Dashboard';
  int bottomIndex = 0;
  DateTime? selectedAttendanceDate;
  DateTime? submittedAttendanceDate;

  final List<StudentRecord> students = [
    const StudentRecord(
      id: 1,
      name: 'Arun Kumar',
      roll: 'STC24CS001',
      email: 'arun@example.com',
      phone: '9876543210',
      parentPhone: '9876543211',
      department: 'Computer Science',
      batch: '2024-2028',
    ),
    const StudentRecord(
      id: 2,
      name: 'Anjali S',
      roll: 'STC24EC002',
      email: 'anjali@example.com',
      phone: '9876543212',
      parentPhone: '9876543213',
      department: 'Electronics',
      batch: '2024-2028',
    ),
    const StudentRecord(
      id: 3,
      name: 'Rahul P',
      roll: 'STC23CS015',
      email: 'rahul@example.com',
      phone: '9876543214',
      parentPhone: '9876543215',
      department: 'Computer Science',
      batch: '2023-2027',
    ),
  ];

  Map<String,dynamic> _studentSummary = {};
  Map<String,dynamic> _studentAttendance = {};
  Map<String,dynamic> _studentAssignments = {};
  List<Map<String,dynamic>> _studentNotices = [], _studentMaterials = [], _studentSubjects = [], _studentNotifications = [];
  final Map<String,Set<String>> _hiddenContent = {}, _selectedPersonal = {};
  final Set<String> _showRemoved = {}, _selectingPersonal = {};
  bool _visibilityReady = false, _changingVisibility = false;
  final Set<String> _selectedNotifications = {}, _deletedNotificationIds = {};
  bool _deletingNotifications = false;
  bool _loadingStudent = false;
  bool _studentLoaded = false;
  String _studentCurrentPassword = '';
  List<Map<String,dynamic>> _rows(dynamic raw) => raw is List ? raw.map((r)=>Map<String,dynamic>.from(r as Map)).toList() : [];
  String _value(Map<String,dynamic> row,String key) => row[key]?.toString() ?? '';
  DateTime? _dateOf(dynamic value) => DateTime.tryParse(value?.toString() ?? '')?.toLocal();
  String _day(DateTime d) => '${d.year}-${d.month.toString().padLeft(2,'0')}-${d.day.toString().padLeft(2,'0')}';
  List<Map<String,dynamic>> _attendanceFor(DateTime date) => _rows(_studentAttendance['records']).where((r)=>_value(r,'attendance_date').startsWith(_day(date))).toList();
  void _studentMessage(String message){if(mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(message)));}
  @override
  void initState() { super.initState(); _studentCurrentPassword=widget.initialPassword; if(isStudent) _loadStudentData(); }
  int get _unreadStudentNotifications => _studentNotifications.where((n)=>n['is_read']==false).length;
  Future<void> _loadStudentData() async {
    if(_loadingStudent || !isStudent) return;
    _loadingStudent = true;
    try {
      final api=EduTrackApi.instance;
      final responses=await Future.wait([
        api.request('student.dashboard'),api.request('student.attendance.get'),api.request('student.assignments.list'),
        api.request('student.notices.list'),api.request('student.materials.list'),api.request('notifications.list',payload:{'includeAttendanceAbsence':true}),
        api.request('student.content.hidden.list').catchError((_) => <String,dynamic>{}),
      ]);
      if(!mounted) return;
      var notificationRows=_rows(responses[5]['notifications']);
      if(active=='Notifications')notificationRows=await readVisibleNotifications(notificationRows,includeAttendanceAbsence:true);
      if(!mounted)return;
      setState(() {
        _studentSummary=Map<String,dynamic>.from(responses[0]['summary'] as Map? ?? {});
        _studentAttendance=responses[1]; _studentAssignments=responses[2];
        _studentNotices=_rows(responses[3]['notices']); _studentMaterials=_rows(responses[4]['materials']); _studentSubjects=_rows(responses[4]['subjects']);
        final rawPreferences=responses[6]['hidden'];
        _visibilityReady=rawPreferences is List;
        if(_visibilityReady){
          _hiddenContent.clear();
          for(final row in _rows(rawPreferences)){
            final type=_value(row,'entityType'),id=_value(row,'id');
            if(type.isNotEmpty&&id.isNotEmpty)_hiddenContent.putIfAbsent(type,()=>{}).add(id);
          }
        }
        _studentNotifications=notificationRows.where((item)=>!_deletedNotificationIds.contains(_value(item,r'$id'))).toList(); _studentLoaded=true;
      });
    } catch(e) { if(mounted) _studentMessage('Could not sync academic data: $e'); }
    finally { _loadingStudent=false; }
  }
  Map<String,dynamic>? get _upcomingStudentAssignment {
    final raw=_studentSummary['upcomingAssignment'];
    return raw is Map ? Map<String,dynamic>.from(raw) : null;
  }
  String _dueLabel(dynamic value) {
    final d=_dateOf(value); return d==null?'No deadline': '${d.day.toString().padLeft(2,'0')}/${d.month.toString().padLeft(2,'0')}/${d.year}';
  }
  Future<void> _downloadFiles(dynamic raw, {bool recordMaterialOpen=false}) async {
    final files=_rows(raw);
    if(files.isEmpty){_studentMessage('No files are attached.');return;}
    try { for(final file in files) { await EduTrackApi.instance.downloadAttachment(_value(file,r'$id'),recordMaterialOpen:recordMaterialOpen); } }
    catch(e){_studentMessage('Download failed: $e');}
  }
  Future<void> _submitAssignment(Map<String,dynamic> item) async {
    final controller=TextEditingController();
    final files=<PlatformFile>[];
    try {
      final save=await showDialog<bool>(context:context,builder:(ctx)=>StatefulBuilder(builder:(ctx,refresh)=>AlertDialog(
        title:Text(_value(item,'title')),
        content:SingleChildScrollView(child:Column(mainAxisSize:MainAxisSize.min,crossAxisAlignment:CrossAxisAlignment.start,children:[
          Text(_value(item,'description')), const SizedBox(height:12),
          TextField(controller:controller,maxLines:3,decoration:const InputDecoration(labelText:'Submission')),
          const SizedBox(height:8), OutlinedButton.icon(icon:const Icon(Icons.attach_file),label:const Text('Attach File'),onPressed:()async{
            final picked=await FilePicker.pickFiles(type:FileType.any);
            if(ctx.mounted) refresh(()=>files.addAll(picked));
          }),
          for(final file in files) Text(file.name),
        ])),
        actions:[TextButton(onPressed:()=>Navigator.pop(ctx,false),child:const Text('Cancel')),FilledButton(onPressed:()=>Navigator.pop(ctx,true),child:const Text('Submit'))],
      )));
      if(save!=true||!mounted)return;
      final text=controller.text.trim();
      if(text.isEmpty&&files.isEmpty){_studentMessage('Enter submission text or attach a file.');return;}
      final api=EduTrackApi.instance;
      final prepared=await api.prepareAttachments(files);
      final response=await api.request('student.assignments.submit',payload:{'assignmentId':_value(item,r'$id'),'submissionText':text,'hasFile':prepared.isNotEmpty,'attachmentCount':prepared.length});
      final row=Map<String,dynamic>.from(response['submission'] as Map);
      final grant=response['uploadGrant'];
      if(prepared.isNotEmpty&&(grant is! String||grant.isEmpty))throw StateError('Submission saved but upload authorization not returned. Update the server or contact your admin; do not resubmit automatically.');
      final errors=await api.uploadAttachments('submission',_value(row,r'$id'),prepared.map((file)=>{...file,'uploadGrant':grant}).toList());
      _studentMessage(errors.isEmpty?'Assignment submitted.':'Submission saved; some attachments failed: ${errors.join('; ')}');
      await _loadStudentData();
    }catch(e){_studentMessage('Submission not completed: $e');}
    finally { await Future<void>.delayed(const Duration(milliseconds: 350)); controller.dispose(); }
  }

  bool get isStudent => widget.role == 'Student';

  List<ModuleItem> get modules {
    if (widget.role == 'Admin') return adminModules;
    if (widget.role == 'Staff') return staffModules;
    return studentModules;
  }

  void openPage(String page) {
    setState(() {active=page; if(isStudent){final index=['Dashboard','Notifications','Study Materials','Settings'].indexOf(page);bottomIndex=index<0?0:index;}});
    if (isStudent) _loadStudentData();
  }

  Future<void> _handleDashboardBack() async {
    if (!mounted) return;
    if (active != 'Dashboard') {
      setState(() { active = 'Dashboard'; bottomIndex = 0; });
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

  Future<void> logout() async {
    try { await EduTrackApi.instance.signOut(); } catch (_) {}
    if (!mounted) return;
    Navigator.pushAndRemoveUntil(
      context,
      MaterialPageRoute(builder: (_) => const LoginScreen()),
      (_) => false,
    );
  }

  void selectBottom(int index) {
    setState(() {
      bottomIndex = index;
      active = [
        'Dashboard',
        'Notifications',
        'Study Materials',
        'Settings',
      ][index];
    });
    if (isStudent) _loadStudentData();
  }

  Widget sectionTitle(String title, {String? subtitle}) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: const TextStyle(
            fontSize: 21,
            fontWeight: FontWeight.bold,
            color: textColor,
          ),
        ),
        if (subtitle != null) ...[
          const SizedBox(height: 5),
          Text(
            subtitle,
            style: const TextStyle(color: Colors.blueGrey, fontSize: 13),
          ),
        ],
      ],
    );
  }

  Widget alertCard() {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: const Color(0xFFFFF5E8),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFFFE0B2)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: const Color(0xFFFFE4BC),
              borderRadius: BorderRadius.circular(12),
            ),
            child: const Icon(
              Icons.notifications_active,
              color: Color(0xFFB76A00),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Upcoming deadline',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    color: Color(0xFF965500),
                  ),
                ),
                const SizedBox(height: 5),
                Text(
                  _upcomingStudentAssignment == null ? (_studentLoaded ? 'No pending assignment' : 'Loading assignments') : _value(_upcomingStudentAssignment!, 'title'),
                  style: const TextStyle(
                    fontWeight: FontWeight.w600,
                    color: textColor,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  _upcomingStudentAssignment == null ? '' : 'Submission date: ${_dueLabel(_upcomingStudentAssignment!['due_date'])}',
                  style: const TextStyle(fontSize: 12, color: Colors.black87),
                ),
                const SizedBox(height: 7),
                Text(
                  _upcomingStudentAssignment == null ? '' : 'Submission pending',
                  style: const TextStyle(
                    fontSize: 11,
                    color: Color(0xFFB76A00),
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget quickAction(
    String title,
    IconData icon,
    Color color, {
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(16),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 17, horizontal: 8),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: const Color(0xFFEDF0F6)),
        ),
        child: Column(
          children: [
            Container(
              width: 48,
              height: 48,
              decoration: BoxDecoration(
                color: color.withValues(alpha: 0.10),
                borderRadius: BorderRadius.circular(14),
              ),
              child: Icon(icon, color: color, size: 25),
            ),
            const SizedBox(height: 10),
            Text(
              title,
              textAlign: TextAlign.center,
              style: const TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: textColor,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget studentHome() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(
            gradient: const LinearGradient(
              colors: [Color(0xFF3449A5), Color(0xFF6579D5)],
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
            ),
            borderRadius: BorderRadius.circular(20),
          ),
          child: const Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'STUDENT WORKSPACE',
                style: TextStyle(
                  color: Colors.white70,
                  fontSize: 11,
                  letterSpacing: 1.2,
                ),
              ),
              SizedBox(height: 10),
              Text(
                'Welcome back!',
                style: TextStyle(
                  color: Colors.white,
                  fontSize: 23,
                  fontWeight: FontWeight.bold,
                ),
              ),
              SizedBox(height: 6),
              Text(
                'Your academic journey, all in one place.',
                style: TextStyle(color: Colors.white70, fontSize: 13),
              ),
            ],
          ),
        ),
        const SizedBox(height: 18),
        alertCard(),
        const SizedBox(height: 25),
        sectionTitle('Quick Access', subtitle: 'Your academic tools'),
        const SizedBox(height: 14),
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 12,
          crossAxisSpacing: 12,
          childAspectRatio: 1.32,
          mainAxisExtent: MediaQuery.sizeOf(context).width < 370 ? 146 : null,
          children: [
            quickAction(
              'Attendance',
              Icons.fact_check_outlined,
              const Color(0xFF168B72),
              onTap: () => openPage('Attendance'),
            ),
            quickAction(
              'Assignments',
              Icons.assignment_outlined,
              const Color(0xFFE18A26),
              onTap: () => openPage('Assignments'),
            ),
            quickAction(
              'Notices',
              Icons.campaign_outlined,
              const Color(0xFF397EB5),
              onTap: () => openPage('Notices'),
            ),
            quickAction('Complaint Box', Icons.feedback_outlined, const Color(0xFF7954A1),
              onTap:()=>Navigator.of(context).push(MaterialPageRoute<void>(builder:(_)=>const ComplaintBoxScreen(role:'student')))),
          ],
        ),
      ],
    );
  }

  Widget overviewCard(String title, String value, IconData icon, Color color) {
    return Container(
      padding: const EdgeInsets.all(15),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFEDF0F6)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: color),
          const SizedBox(height: 12),
          Text(
            value,
            style: const TextStyle(
              fontSize: 23,
              fontWeight: FontWeight.bold,
              color: textColor,
            ),
          ),
          Text(
            title,
            style: const TextStyle(fontSize: 12, color: Colors.blueGrey),
          ),
        ],
      ),
    );
  }

  Widget moduleTile(ModuleItem module) {
    return Card(
      color: Colors.white,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(15),
        side: const BorderSide(color: Color(0xFFEDF0F6)),
      ),
      child: ListTile(
        contentPadding: const EdgeInsets.symmetric(horizontal: 15, vertical: 7),
        leading: Container(
          width: 44,
          height: 44,
          decoration: BoxDecoration(
            color: const Color(0xFFEEF1FF),
            borderRadius: BorderRadius.circular(12),
          ),
          child: module.name=="Notifications" && isStudent ? Badge.count(count:_unreadStudentNotifications,isLabelVisible:_unreadStudentNotifications>0,child:Icon(module.icon,color:primaryColor)) : Icon(module.icon, color: primaryColor),
        ),
        title: Text(
          module.name,
          style: const TextStyle(fontWeight: FontWeight.bold, color: textColor),
        ),
        subtitle: Text(module.description),
        trailing: const Icon(Icons.chevron_right, color: Colors.blueGrey),
        onTap: () => openPage(module.name),
      ),
    );
  }

  // UPDATED STUDENT ATTENDANCE PAGE

  Widget attendancePage() {
    final today = DateTime.now();

    String formatDate(DateTime date) {
      return '${date.day.toString().padLeft(2, '0')}/'
          '${date.month.toString().padLeft(2, '0')}/'
          '${date.year}';
    }

    Widget statusBadge(String label, Color color) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.10),
          borderRadius: BorderRadius.circular(20),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 7,
              height: 7,
              decoration: BoxDecoration(color: color, shape: BoxShape.circle),
            ),
            const SizedBox(width: 6),
            Text(
              label,
              style: TextStyle(
                color: color,
                fontSize: 11,
                fontWeight: FontWeight.bold,
              ),
            ),
          ],
        ),
      );
    }

    Widget emptyCard({
      required IconData icon,
      required String title,
      required String message,
    }) {
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 25),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: const Color(0xFFEDF0F6)),
        ),
        child: Column(
          children: [
            Container(
              width: 58,
              height: 58,
              decoration: BoxDecoration(
                color: const Color(0xFFEEF1FF),
                borderRadius: BorderRadius.circular(18),
              ),
              child: Icon(icon, color: primaryColor, size: 30),
            ),
            const SizedBox(height: 14),
            Text(
              title,
              textAlign: TextAlign.center,
              style: const TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.bold,
                color: textColor,
              ),
            ),
            const SizedBox(height: 7),
            Text(
              message,
              textAlign: TextAlign.center,
              style: const TextStyle(
                color: Colors.blueGrey,
                fontSize: 12,
                height: 1.5,
              ),
            ),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        sectionTitle(
          'My Attendance',
          subtitle: 'Track your attendance and class participation',
        ),
        const SizedBox(height: 20),

        // TODAY'S ATTENDANCE
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(
            gradient: const LinearGradient(
              colors: [Color(0xFF3449A5), Color(0xFF6579D5)],
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
            ),
            borderRadius: BorderRadius.circular(20),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Row(
                children: [
                  Icon(Icons.calendar_today, color: Colors.white, size: 19),
                  SizedBox(width: 9),
                  Text(
                    "TODAY'S ATTENDANCE",
                    style: TextStyle(
                      color: Colors.white70,
                      fontSize: 11,
                      fontWeight: FontWeight.bold,
                      letterSpacing: 1,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 15),
              Text(
                formatDate(today),
                style: const TextStyle(
                  color: Colors.white,
                  fontSize: 25,
                  fontWeight: FontWeight.bold,
                ),
              ),
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 9,
                ),
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: 0.15),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.info_outline, color: Colors.white, size: 17),
                    const SizedBox(width: 8),
                    Text(
                      _attendanceFor(today).isEmpty ? 'Attendance not marked yet' : '${_attendanceFor(today).where((r)=>["present","late","excused"].contains(r["attendance_status"])).length}/${_attendanceFor(today).length} classes attended',
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),

        const SizedBox(height: 25),

        // STATUS LEGEND
        sectionTitle(
          'Attendance Status',
          subtitle: 'Understand your daily attendance records',
        ),
        const SizedBox(height: 12),
        Container(
          padding: const EdgeInsets.all(15),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: const Color(0xFFEDF0F6)),
          ),
          child: Wrap(
            spacing: 12,
            runSpacing: 12,
            children: [
              statusBadge('Present', const Color(0xFF168B55)),
              statusBadge('Absent', const Color(0xFFD94343)),
              statusBadge('Not Marked', Colors.blueGrey),
            ],
          ),
        ),

        const SizedBox(height: 25),

        // DATE SEARCH
        sectionTitle(
          'Search Attendance',
          subtitle: 'View your attendance for a particular date',
        ),
        const SizedBox(height: 12),
        InkWell(
          borderRadius: BorderRadius.circular(15),
          onTap: () async {
            final date = await showDatePicker(
              context: context,
              initialDate: selectedAttendanceDate ?? today,
              firstDate: DateTime(2020),
              lastDate: today,
              builder: (context, child) {
                return Theme(
                  data: Theme.of(context).copyWith(
                    colorScheme: ColorScheme.fromSeed(seedColor: primaryColor),
                  ),
                  child: child!,
                );
              },
            );

            if (date != null && mounted) {
              setState(() {
                selectedAttendanceDate = date;
                submittedAttendanceDate = null;
              });
            }
          },
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 17),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(15),
              border: Border.all(color: const Color(0xFFDFE4F0)),
            ),
            child: Row(
              children: [
                const Icon(
                  Icons.calendar_month_outlined,
                  color: primaryColor,
                  size: 23,
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    selectedAttendanceDate == null
                        ? 'Choose attendance date'
                        : formatDate(selectedAttendanceDate!),
                    style: TextStyle(
                      color: selectedAttendanceDate == null
                          ? Colors.blueGrey
                          : textColor,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                const Icon(Icons.keyboard_arrow_down, color: Colors.blueGrey),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        SizedBox(
          width: double.infinity,
          height: 49,
          child: FilledButton.icon(
            onPressed: selectedAttendanceDate == null
                ? null
                : () {
                    setState(() {
                      submittedAttendanceDate = selectedAttendanceDate;
                    });
                    _loadStudentData();
                  },
            icon: const Icon(Icons.search),
            label: const Text(
              'Search Attendance',
              style: TextStyle(fontWeight: FontWeight.bold),
            ),
          ),
        ),

        if (submittedAttendanceDate != null) ...[
          const SizedBox(height: 22),
          sectionTitle(
            'Attendance Results',
            subtitle: 'Attendance for ${formatDate(submittedAttendanceDate!)}',
          ),
          const SizedBox(height: 12),
          if (_attendanceFor(submittedAttendanceDate!).isNotEmpty)
            ..._attendanceFor(submittedAttendanceDate!).map((r)=>Card(color:Colors.white,child:ListTile(title:Text(_value(r,'subjectName')),trailing:statusBadge(_value(r,'attendance_status'),r['attendance_status']=='absent'?Colors.red:Colors.green))))
          else emptyCard(
            icon: Icons.event_busy_outlined,
            title: 'No Attendance Records',
            message:
                'There are no attendance records available for this date. '
                'Once Staff marks your attendance, your daily subject-wise '
                'status will appear here.',
          ),
        ],

        const SizedBox(height: 27),

        // SUBJECT-WISE OVERVIEW
        sectionTitle(
          'Overall Subject-wise Attendance',
          subtitle: 'Your attendance throughout the semester',
        ),
        const SizedBox(height: 12),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(17),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(17),
            border: Border.all(color: const Color(0xFFEDF0F6)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Row(
                children: [
                  Icon(Icons.analytics_outlined, color: primaryColor, size: 23),
                  SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      'Attendance Summary',
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.bold,
                        color: textColor,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 17),
              if (_rows(_studentAttendance['subjectStats']).isNotEmpty)
                ..._rows(_studentAttendance['subjectStats']).map((r)=>ListTile(leading:const Icon(Icons.analytics_outlined,color:primaryColor),title:Text(_value(r,'subjectName')),subtitle:Text('${r['present']}/${r['total']} classes'),trailing:Text('${r['percentage']}%')))
              else emptyCard(
                icon: Icons.bar_chart_rounded,
                title: 'No Subject Records Yet',
                message:
                    'Your subject-wise attendance percentage, '
                    'classes attended and total classes will appear '
                    'here after attendance records are connected.',
              ),
            ],
          ),
        ),

        const SizedBox(height: 20),

        // INFORMATION
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: const Color(0xFFEEF1FF),
            borderRadius: BorderRadius.circular(14),
          ),
          child: const Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(Icons.info_outline, color: primaryColor, size: 20),
              SizedBox(width: 10),
              Expanded(
                child: Text(
                  'Attendance information will be updated when your '
                  'Staff members mark attendance and the attendance '
                  'database is connected.',
                  style: TextStyle(color: textColor, fontSize: 12, height: 1.5),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  List<Map<String,dynamic>> _personalItems(String type,List<Map<String,dynamic>> all){
    final removed=_hiddenContent[type]??<String>{};
    return all.where((row)=>removed.contains(_value(row,r'$id'))==_showRemoved.contains(type)).toList();
  }
  Set<String> _personalSelected(String type)=>_selectedPersonal.putIfAbsent(type,()=>{});
  Future<void> _changePersonalItems(String type,List<String> ids) async {
    if(_changingVisibility||!_visibilityReady||ids.isEmpty)return;
    final hidden=!_showRemoved.contains(type);setState(()=>_changingVisibility=true);
    try{
      if(!await changeStudentContentVisibility(context,type,ids,hidden)||!mounted)return;
      setState((){final set=_hiddenContent.putIfAbsent(type,()=>{});if(hidden){set.addAll(ids);}else{set.removeAll(ids);}_personalSelected(type).clear();});
      _studentMessage(hidden?'Removed from your list only.':'Restored to your list.');
    }catch(e){if(mounted){await _loadStudentData();if(mounted)_studentMessage('Personal list update not completed: $e');}}
    finally{if(mounted)setState(()=>_changingVisibility=false);}
  }
  Widget _personalToolbar(String type,List<Map<String,dynamic>> items,{bool material=false}){
    final visible=items.map((r)=>_value(r,r'$id')).where((id)=>id.isNotEmpty).toSet();
    final selected=_personalSelected(type).intersection(visible);
    final restoring=_showRemoved.contains(type);
    final selectMode=!material||_selectingPersonal.contains(type)||restoring;
    return Wrap(spacing:8,runSpacing:4,children:[
      OutlinedButton(onPressed:!_visibilityReady||_changingVisibility?null:()=>setState((){if(restoring){_showRemoved.remove(type);}else{_showRemoved.add(type);}_personalSelected(type).clear();}),child:Text(restoring?'Back to My List':'Show Removed')),
      if(material&&!restoring)OutlinedButton(onPressed:!_visibilityReady||_changingVisibility?null:()=>setState((){if(selectMode){_selectingPersonal.remove(type);}else{_selectingPersonal.add(type);}_personalSelected(type).clear();}),child:Text(selectMode?'Done Selecting':'Select Materials')),
      if(selectMode)...[
      OutlinedButton(onPressed:!_visibilityReady||_changingVisibility||visible.isEmpty?null:()=>setState((){final set=_personalSelected(type);set.clear();if(selected.length!=visible.length)set.addAll(visible);}),child:const Text('Select All')),
      OutlinedButton(onPressed:_changingVisibility||selected.isEmpty?null:()=>setState(()=>_personalSelected(type).clear()),child:const Text('Cancel Selection')),
      FilledButton.icon(onPressed:!_visibilityReady||_changingVisibility||selected.isEmpty?null:()=>_changePersonalItems(type,selected.toList()),icon:Icon(restoring?Icons.restore:Icons.delete_outline),label:Text(restoring?'Restore Selected':'Remove Selected')),
      ],
      if(!_visibilityReady)const Text('Personal list controls unavailable until synced.'),
    ]);
  }
  Widget _personalCheckbox(String type,Map<String,dynamic> item){
    final id=_value(item,r'$id');
    return Checkbox(value:_personalSelected(type).contains(id),onChanged:!_visibilityReady||_changingVisibility||id.isEmpty?null:(checked)=>setState((){final set=_personalSelected(type);if(checked==true)set.add(id);else set.remove(id);}));
  }
  Widget _personalAction(String type,Map<String,dynamic> item){
    final id=_value(item,r'$id'),restore=_showRemoved.contains(type);
    return IconButton(tooltip:restore?'Restore to My List':'Remove from My List',icon:Icon(restore?Icons.restore:Icons.delete_outline,color:restore?primaryColor:Colors.redAccent),onPressed:!_visibilityReady||_changingVisibility||id.isEmpty?null:()=>_changePersonalItems(type,[id]));
  }

  Widget assignmentsPage() {
    final items = _personalItems('assignment',[..._rows(_studentAssignments['pending']),..._rows(_studentAssignments['submitted']),..._rows(_studentAssignments['graded'])]);
    return ListView(
      shrinkWrap:true, physics:const NeverScrollableScrollPhysics(),
      padding: const EdgeInsets.all(16),
      children: [
        const Text(
          'Assignments',
          style: TextStyle(fontSize: 23, fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 6),
        const Text(
          'View your assignments. Removing an item does not change its deadline or submission status.',
          style: TextStyle(color: Colors.blueGrey),
        ),
        const SizedBox(height: 12),
        _personalToolbar('assignment',items),
        const SizedBox(height: 12),
        if (items.isNotEmpty)
          ...items.map((item)=>Card(color:Colors.white,child:ListTile(leading:_personalCheckbox('assignment',item),title:Text(_value(item,'title')),subtitle:Text('${_value(item,'subjectName')}\nDue: ${_dueLabel(item['due_date'])}\n${item['submission'] == null ? 'Pending' : (item['submission'] as Map)['submission_status']}'),onTap:_showRemoved.contains('assignment')?null:()async { if(item['submission']==null||item['allow_resubmission']==true) {await _submitAssignment(item);} else {_studentMessage('Assignment already submitted.');} },trailing:Row(mainAxisSize:MainAxisSize.min,children:[if(_rows(item['attachments']).isNotEmpty)IconButton(icon:const Icon(Icons.download),onPressed:()=>_downloadFiles(item['attachments'])),_personalAction('assignment',item)]))))
        else Container(
          width: double.infinity,
          padding: const EdgeInsets.all(28),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: const Color(0xFFEDF0F6)),
          ),
          child: const Column(
            children: [
              Icon(Icons.assignment_outlined, size: 48, color: primaryColor),
              SizedBox(height: 12),
              Text(
                'No Pending Assignments',
                style: TextStyle(fontWeight: FontWeight.bold),
              ),
              SizedBox(height: 6),
              Text(
                'New assignments uploaded by Staff will appear here.',
                textAlign: TextAlign.center,
                style: TextStyle(color: Colors.blueGrey, fontSize: 12),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget noticesPage() {
    final notices = _personalItems('notice',_studentNotices);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        sectionTitle(
          'College Notices',
          subtitle: 'Important announcements and circulars',
        ),
        const SizedBox(height: 12),
        _personalToolbar('notice',notices),
        const SizedBox(height: 12),
        if (notices.isEmpty)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(25),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: const Color(0xFFEDF0F6)),
            ),
            child: const Column(
              children: [
                Icon(Icons.campaign_outlined, size: 48, color: primaryColor),
                SizedBox(height: 12),
                Text(
                  'No Notices Available',
                  style: TextStyle(fontWeight: FontWeight.bold),
                ),
                SizedBox(height: 6),
                Text(
                  'New notices published by Staff will appear here.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Colors.blueGrey, fontSize: 12),
                ),
              ],
            ),
          ),
        ...notices.map(
          (notice) => Card(
            color: Colors.white,
            child: ListTile(
              leading: _personalCheckbox('notice',notice),
              title: Text(_value(notice,'title')),
              subtitle: Text(_dueLabel(notice[r'$createdAt'])),
              trailing: Row(mainAxisSize:MainAxisSize.min,children:[
                IconButton(tooltip:'Download Notice',icon:const Icon(Icons.download),onPressed:()=>_downloadFiles(notice['attachments'])),
                _personalAction('notice',notice),
              ]),
            ),
          ),
        ),
      ],
    );
  }

  Widget noticePlaceholder(IconData icon, String title, String message) {
    return Center(
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(icon, size: 45, color: primaryColor),
          const SizedBox(height: 12),
          Text(
            title,
            style: const TextStyle(
              fontWeight: FontWeight.bold,
              color: textColor,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            message,
            textAlign: TextAlign.center,
            style: const TextStyle(color: Colors.blueGrey, fontSize: 12),
          ),
        ],
      ),
    );
  }

  Future<void> _deleteNotifications(List<String> ids) async {
    if(_deletingNotifications || ids.isEmpty)return;
    setState(()=>_deletingNotifications=true);
    try{
      if(!await deletePersonalNotifications(context,ids,includeAttendanceAbsence:true)||!mounted)return;
      setState((){_deletedNotificationIds.addAll(ids);_studentNotifications.removeWhere((item)=>ids.contains(_value(item,r'$id')));_selectedNotifications.clear();});
      _studentMessage('Notifications deleted.');
      await _loadStudentData();
    }catch(e){
      if(mounted){await _loadStudentData();if(mounted){setState(()=>_selectedNotifications.clear());_studentMessage('Could not delete notifications: $e');}}
    }finally{if(mounted)setState(()=>_deletingNotifications=false);}
  }

  Widget notificationsPage() {
    final now = DateTime.now();
    final notifications = _studentNotifications.map((n)=>{...n, 'createdAt':_dateOf(n[r'$createdAt']) ?? now}).toList();

    final recentNotifications = notifications.where((item) {
      final createdAt = item['createdAt'] as DateTime;
      return now.difference(createdAt).inHours < 72;
    }).toList();
    final visibleIds = recentNotifications.map((item)=>_value(item,r'$id')).where((id)=>id.isNotEmpty).toSet();
    final selected = _selectedNotifications.intersection(visibleIds);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        sectionTitle(
          'Notifications',
          subtitle: 'Everything happening in your academic account',
        ),
        const SizedBox(height: 18),
        if (visibleIds.isNotEmpty) Wrap(spacing:8,runSpacing:4,children:[
          OutlinedButton(onPressed:_deletingNotifications?null:()=>setState((){if(selected.length==visibleIds.length){_selectedNotifications.clear();}else{_selectedNotifications..clear()..addAll(visibleIds);}}),child:const Text('Select All')),
          OutlinedButton(onPressed:_deletingNotifications||selected.isEmpty?null:()=>setState(()=>_selectedNotifications.clear()),child:const Text('Cancel Selection')),
          FilledButton.icon(onPressed:_deletingNotifications||selected.isEmpty?null:()=>_deleteNotifications(selected.toList()),icon:const Icon(Icons.delete_outline),label:const Text('Delete Selected')),
        ]),
        if (recentNotifications.isEmpty)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(25),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: const Color(0xFFEDF0F6)),
            ),
            child: const Column(
              children: [
                Icon(Icons.notifications_none, size: 48, color: primaryColor),
                SizedBox(height: 12),
                Text(
                  'No Recent Notifications',
                  style: TextStyle(fontWeight: FontWeight.bold),
                ),
                SizedBox(height: 6),
                Text(
                  'Updates about new notes, assignments, notices and timetable changes will appear here.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Colors.blueGrey, fontSize: 12),
                ),
                SizedBox(height: 8),
                Text(
                  'Notifications remain visible for 3 days.',
                  style: TextStyle(color: Colors.blueGrey, fontSize: 11),
                ),
              ],
            ),
          ),
        ...recentNotifications.map(
          (item) => Card(
            color: Colors.white,
            child: ListTile(
              leading: Checkbox(value:selected.contains(_value(item,r'$id')),onChanged:_deletingNotifications||_value(item,r'$id').isEmpty?null:(checked)=>setState((){final id=_value(item,r'$id');if(checked==true){_selectedNotifications.add(id);}else{_selectedNotifications.remove(id);}})),
              title: Text(_value(item,'title')),
              subtitle: Text(_value(item,'message')),
              trailing: IconButton(tooltip:'Delete Notification',icon:const Icon(Icons.delete_outline,color:Colors.redAccent),onPressed:_deletingNotifications||_value(item,r'$id').isEmpty?null:()=>_deleteNotifications([_value(item,r'$id')])),
              onTap: () async { try { await EduTrackApi.instance.request('notifications.markRead',payload:{'id':_value(item,r'$id'),'includeAttendanceAbsence':true}); await _loadStudentData(); } catch(e){_studentMessage('Could not mark notification read: $e');} },
            ),
          ),
        ),
      ],
    );
  }

  Widget materialsPage() {
    final materialItems=_personalItems('study_material',_studentMaterials);
    final selecting=_selectingPersonal.contains('study_material')||_showRemoved.contains('study_material');
    final subjects = _studentSubjects.where((s)=>materialItems.any((m)=>m['subject_id']==s[r'$id'])).map((s)=>_value(s,'subject_name')).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        sectionTitle(
          'Study Materials',
          subtitle: 'Subject-wise notes and learning resources',
        ),
        const SizedBox(height: 8),
        const Text(
          'Opening or downloading study materials may be recorded and visible to the Staff member who posted them.',
          style: TextStyle(color: Colors.blueGrey, fontSize: 12),
        ),
        const SizedBox(height: 12),
        _personalToolbar('study_material',materialItems,material:true),
        const SizedBox(height: 12),
        if(selecting && materialItems.isNotEmpty)
          ...materialItems.map((item)=>Card(color:Colors.white,child:ListTile(leading:_personalCheckbox('study_material',item),title:Text(_value(item,'title')),subtitle:Text(_value(item,'subjectName')),trailing:_personalAction('study_material',item)))),
        if (materialItems.isEmpty)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(25),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: const Color(0xFFEDF0F6)),
            ),
            child: const Column(
              children: [
                Icon(Icons.menu_book_outlined, size: 48, color: primaryColor),
                SizedBox(height: 12),
                Text(
                  'No Study Materials Yet',
                  style: TextStyle(fontWeight: FontWeight.bold),
                ),
                SizedBox(height: 6),
                Text(
                  'Subjects and their notes uploaded by Staff will appear here.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Colors.blueGrey, fontSize: 12),
                ),
              ],
            ),
          ),
        if(!selecting) ...subjects.map(
          (subject) => Card(
            color: Colors.white,
            child: ListTile(
              leading: const CircleAvatar(
                backgroundColor: Color(0xFFEEF1FF),
                child: Icon(Icons.folder, color: primaryColor),
              ),
              title: Text(
                subject,
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
              trailing: const Icon(Icons.chevron_right),
              onTap: () {
                final materials=materialItems.where((m)=>_value(m,'subjectName')==subject).toList();
                showDialog<void>(context:context,builder:(ctx)=>AlertDialog(title:Text(subject),content:SingleChildScrollView(child:Column(mainAxisSize:MainAxisSize.min,children:[
                  for(final item in materials) Padding(
                    padding:const EdgeInsets.symmetric(vertical:8),
                    child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
                      Row(crossAxisAlignment:CrossAxisAlignment.start,children:[
                        const Padding(padding:EdgeInsets.only(top:12),child:Icon(Icons.description,color:primaryColor)),
                        const SizedBox(width:8),
                        Expanded(child:Padding(padding:const EdgeInsets.symmetric(vertical:12),child:Text(_value(item,'title'),style:const TextStyle(fontWeight:FontWeight.w600)))),
                        IconButton(tooltip:'Remove from My List',icon:const Icon(Icons.delete_outline,color:Colors.redAccent),onPressed:!_visibilityReady||_changingVisibility?null:(){Navigator.pop(ctx);_changePersonalItems('study_material',[_value(item,r'$id')]);}),
                      ]),
                      for(final file in _rows(item['attachments'])) Padding(
                        padding:const EdgeInsets.only(bottom:4),
                        child:Text(_value(file,'fileName').isNotEmpty?_value(file,'fileName'):_value(file,'file_name'),softWrap:true,style:const TextStyle(color:Colors.blueGrey)),
                      ),
                      Wrap(spacing:4,runSpacing:4,children:[
                        TextButton.icon(onPressed:_rows(item['attachments']).isEmpty?null:()=>previewStudyMaterial(ctx,item['attachments']),icon:const Icon(Icons.visibility_outlined,size:18),label:const Text('View')),
                        TextButton.icon(onPressed:_rows(item['attachments']).isEmpty?null:()=>_downloadFiles(item['attachments'],recordMaterialOpen:true),icon:const Icon(Icons.download,size:18),label:const Text('Download')),
                      ]),
                      const Divider(),
                    ]),
                  ),
                ])),actions:[TextButton(onPressed:()=>Navigator.pop(ctx),child:const Text('Close'))]));
              },
            ),
          ),
        ),
      ],
    );
  }

  Widget settingsPage() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        sectionTitle(
          'Settings',
          subtitle: 'Manage your account and preferences',
        ),
        const SizedBox(height: 20),
        PhonePushSetting(controller:EduTrackApi.instance.phonePush),
        Card(
          color: Colors.white,
          child: ListTile(
            leading: const Icon(Icons.lock_reset, color: primaryColor),
            title: const Text('Change Password'),
            subtitle: const Text('Update your account password'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () {
              Navigator.push(
                context,
                MaterialPageRoute(
                  builder: (_) => StudentChangePasswordPage(currentPassword:_studentCurrentPassword,onChanged:(value)=>_studentCurrentPassword=value),
                ),
              );
            },
          ),
        ),
        Card(
          color: Colors.white,
          child: ListTile(
            leading: const Icon(Icons.logout, color: Colors.red),
            title: const Text('Sign Out', style: TextStyle(color: Colors.red)),
            onTap: logout,
          ),
        ),
      ],
    );
  }

  Widget studentContent() {
    switch (active) {
      case 'Dashboard':
        return studentHome();
      case 'Attendance':
        return attendancePage();
      case 'Assignments':
        return assignmentsPage();
      case 'Notifications':
        return notificationsPage();
      case 'Study Materials':
        return materialsPage();
      case 'Settings':
        return settingsPage();
      case 'Notices':
        return noticesPage();
      default:
        final module = studentModules.firstWhere(
          (m) => m.name == active,
          orElse: () =>
              ModuleItem(active, 'Student academic service', Icons.school),
        );
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            sectionTitle(module.name, subtitle: module.description),
            const SizedBox(height: 18),
            if (active == 'Assignments') alertCard(),
            const SizedBox(height: 15),
            noticePlaceholder(
              module.icon,
              module.name,
              'Your ${module.name.toLowerCase()} information will appear here.',
            ),
            const SizedBox(height: 15),
          ],
        );
    }
  }

  Widget adminStaffDashboard() {
    final stats = widget.role == 'Admin'
        ? [
            ['Total Students', '${students.length}', Icons.people],
            ['Total Staff', '68', Icons.school],
            ['Departments', '8', Icons.apartment],
            ['Active Classes', '32', Icons.menu_book],
          ]
        : [
            ['My Students', '120', Icons.people],
            ['My Classes', '4', Icons.school],
            ['Assignments', '8', Icons.assignment],
            ['Pending Tasks', '5', Icons.task],
          ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          '${widget.role.toUpperCase()} WORKSPACE',
          style: const TextStyle(
            color: primaryColor,
            fontWeight: FontWeight.bold,
            letterSpacing: 1.2,
          ),
        ),
        const SizedBox(height: 10),
        sectionTitle('Welcome to your ${widget.role} dashboard'),
        const SizedBox(height: 20),
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          crossAxisSpacing: 12,
          mainAxisSpacing: 12,
          childAspectRatio: 1.25,
          children: stats
              .map(
                (s) => overviewCard(
                  s[0] as String,
                  s[1] as String,
                  s[2] as IconData,
                  primaryColor,
                ),
              )
              .toList(),
        ),
        const SizedBox(height: 25),
        sectionTitle('Management Modules'),
        const SizedBox(height: 12),
        ...modules.map(
          (m) => Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: moduleTile(m),
          ),
        ),
      ],
    );
  }

  Future<void> showStudentForm({StudentRecord? existing}) async {
    final name = TextEditingController(text: existing?.name ?? '');
    final roll = TextEditingController(text: existing?.roll ?? '');
    final email = TextEditingController(text: existing?.email ?? '');
    final phone = TextEditingController(text: existing?.phone ?? '');
    final parent = TextEditingController(text: existing?.parentPhone ?? '');
    String department = existing?.department ?? '';
    String batch = existing?.batch ?? '';

    final result = await showDialog<StudentRecord>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text(existing == null ? 'Add Student' : 'Edit Student'),
          content: SizedBox(
            width: 430,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextField(
                    controller: name,
                    decoration: const InputDecoration(labelText: 'Full Name *'),
                  ),
                  TextField(
                    controller: roll,
                    decoration: const InputDecoration(
                      labelText: 'University Roll Number *',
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
                      labelText: 'Student Phone',
                    ),
                  ),
                  TextField(
                    controller: parent,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'Parent Phone',
                    ),
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: department.isEmpty ? null : department,
                    decoration: const InputDecoration(
                      labelText: 'Department *',
                    ),
                    items:
                        [
                              'Computer Science',
                              'Electronics',
                              'Electrical',
                              'Mechanical',
                              'Civil',
                            ]
                            .map(
                              (d) => DropdownMenuItem(value: d, child: Text(d)),
                            )
                            .toList(),
                    onChanged: (v) =>
                        setDialogState(() => department = v ?? ''),
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: batch.isEmpty ? null : batch,
                    decoration: const InputDecoration(
                      labelText: 'Admission Batch *',
                    ),
                    items:
                        [
                              '2022-2026',
                              '2023-2027',
                              '2024-2028',
                              '2025-2029',
                              '2026-2030',
                            ]
                            .map(
                              (b) => DropdownMenuItem(value: b, child: Text(b)),
                            )
                            .toList(),
                    onChanged: (v) => setDialogState(() => batch = v ?? ''),
                  ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () {
                if (name.text.trim().isEmpty ||
                    roll.text.trim().isEmpty ||
                    department.isEmpty ||
                    batch.isEmpty) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(
                      content: Text('Complete all required fields.'),
                    ),
                  );
                  return;
                }
                Navigator.pop(
                  dialogContext,
                  StudentRecord(
                    id: existing?.id ?? DateTime.now().millisecondsSinceEpoch,
                    name: name.text.trim(),
                    roll: roll.text.trim(),
                    email: email.text.trim(),
                    phone: phone.text.trim(),
                    parentPhone: parent.text.trim(),
                    department: department,
                    batch: batch,
                  ),
                );
              },
              child: Text(existing == null ? 'Add Student' : 'Save Changes'),
            ),
          ],
        ),
      ),
    );

    name.dispose();
    roll.dispose();
    email.dispose();
    phone.dispose();
    parent.dispose();

    if (result == null || !mounted) return;

    final duplicate = students.any(
      (s) =>
          s.roll.toLowerCase() == result.roll.toLowerCase() &&
          s.id != existing?.id,
    );

    if (duplicate) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('This roll number already exists.')),
      );
      return;
    }

    setState(() {
      if (existing == null) {
        students.add(result);
      } else {
        final index = students.indexWhere((s) => s.id == existing.id);
        if (index != -1) students[index] = result;
      }
    });
  }

  Future<void> deleteStudent(StudentRecord student) async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Delete Student?'),
        content: Text('Delete ${student.name} from the student list?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Colors.red),
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirm == true && mounted) {
      setState(() => students.removeWhere((s) => s.id == student.id));
    }
  }

  Widget adminStudentPage() {
    return StudentManagementPage(
      students: students,
      onAdd: () => showStudentForm(),
      onEdit: (s) => showStudentForm(existing: s),
      onDelete: deleteStudent,
    );
  }

  Widget adminStaffContent() {
    if (active == 'Students' && widget.role == 'Admin') {
      return adminStudentPage();
    }
    final module = modules.firstWhere(
      (m) => m.name == active,
      orElse: () =>
          const ModuleItem('Module', 'Module details', Icons.dashboard),
    );
    return Column(
      children: [
        const SizedBox(height: 40),
        Icon(module.icon, size: 55, color: primaryColor),
        const SizedBox(height: 15),
        sectionTitle(module.name),
        const SizedBox(height: 8),
        Text(
          module.description,
          style: const TextStyle(color: Colors.blueGrey),
        ),
        const SizedBox(height: 12),
        const Text('This module is ready for frontend development.'),
        const SizedBox(height: 20),
        FilledButton(
          onPressed: () => openPage('Dashboard'),
          child: const Text('Back to Dashboard'),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final title = isStudent
        ? (active == 'Dashboard' ? 'EduTrack' : active)
        : (active == 'Dashboard' ? '${widget.role} Dashboard' : active);

    return PopScope<Object?>(
      canPop: false,
      onPopInvokedWithResult: (didPop, result) {
        if (!didPop) _handleDashboardBack();
      },
      child: Scaffold(
      drawer: isStudent
          ? null
          : Drawer(
              child: SafeArea(
                child: Column(
                  children: [
                    const ListTile(
                      leading: Icon(
                        Icons.school,
                        color: primaryColor,
                        size: 32,
                      ),
                      title: Text(
                        'EduTrack',
                        style: TextStyle(
                          color: primaryColor,
                          fontWeight: FontWeight.bold,
                          fontSize: 21,
                        ),
                      ),
                    ),
                    const Divider(),
                    ListTile(
                      leading: const Icon(Icons.dashboard_outlined),
                      title: const Text('Dashboard'),
                      selected: active == 'Dashboard',
                      onTap: () {
                        openPage('Dashboard');
                        Navigator.pop(context);
                      },
                    ),
                    Expanded(
                      child: ListView(
                        children: modules
                            .map(
                              (m) => ListTile(
                                leading: Icon(m.icon),
                                title: Text(m.name),
                                selected: active == m.name,
                                onTap: () {
                                  openPage(m.name);
                                  Navigator.pop(context);
                                },
                              ),
                            )
                            .toList(),
                      ),
                    ),
                    ListTile(
                      leading: const Icon(Icons.logout, color: Colors.red),
                      title: const Text(
                        'Sign Out',
                        style: TextStyle(color: Colors.red),
                      ),
                      onTap: logout,
                    ),
                  ],
                ),
              ),
            ),
      appBar: AppBar(
        title: Text(title, style: const TextStyle(fontWeight: FontWeight.bold)),
        leading: isStudent && active!='Dashboard' ? IconButton(tooltip:'Back to Home',onPressed:_handleDashboardBack,icon:const Icon(Icons.arrow_back)) : null,
        actions: [
          if (!isStudent)
            IconButton(onPressed: logout, icon: const Icon(Icons.logout)),
        ],
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
          child: isStudent
              ? studentContent()
              : (active == 'Dashboard'
                    ? adminStaffDashboard()
                    : adminStaffContent()),
        ),
      ),
      floatingActionButton: isStudent
          ? FloatingActionButton(
              tooltip: 'AI Assistant',
              shape: const CircleBorder(),
              backgroundColor: primaryColor,
              foregroundColor: Colors.white,
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => const StudentAIChatScreen(),
                ),
              ),
              child: const Icon(Icons.auto_awesome),
            )
          : null,
      bottomNavigationBar: isStudent
          ? NavigationBar(
              selectedIndex: bottomIndex,
              onDestinationSelected: selectBottom,
              backgroundColor: Colors.white,
              indicatorColor: const Color(0xFFEEF1FF),
              destinations: [
                const NavigationDestination(
                  icon: Icon(Icons.home_outlined),
                  selectedIcon: Icon(Icons.home),
                  label: 'Home',
                ),
                NavigationDestination(
                  icon: Badge.count(count:_unreadStudentNotifications,isLabelVisible:_unreadStudentNotifications>0,child:const Icon(Icons.notifications_outlined)),
                  selectedIcon: Badge.count(count:_unreadStudentNotifications,isLabelVisible:_unreadStudentNotifications>0,child:const Icon(Icons.notifications)),
                  label: 'Notifications',
                ),
                const NavigationDestination(
                  icon: Icon(Icons.menu_book_outlined),
                  selectedIcon: Icon(Icons.menu_book),
                  label: 'Materials',
                ),
                const NavigationDestination(
                  icon: Icon(Icons.settings_outlined),
                  selectedIcon: Icon(Icons.settings),
                  label: 'Settings',
                ),
              ],
            )
          : null,
      ),
    );
  }
}

class StudentManagementPage extends StatefulWidget {
  final List<StudentRecord> students;
  final VoidCallback onAdd;
  final ValueChanged<StudentRecord> onEdit;
  final ValueChanged<StudentRecord> onDelete;

  const StudentManagementPage({
    super.key,
    required this.students,
    required this.onAdd,
    required this.onEdit,
    required this.onDelete,
  });

  @override
  State<StudentManagementPage> createState() => _StudentManagementPageState();
}

class _StudentManagementPageState extends State<StudentManagementPage> {
  String search = '';
  String selectedDepartment = 'All';
  String selectedBatch = 'All';

  @override
  Widget build(BuildContext context) {
    final departments = widget.students
        .map((s) => s.department)
        .toSet()
        .toList();
    final batches = widget.students.map((s) => s.batch).toSet().toList();

    final filtered = widget.students.where((s) {
      final q = search.toLowerCase();
      return (s.name.toLowerCase().contains(q) ||
              s.roll.toLowerCase().contains(q)) &&
          (selectedDepartment == 'All' || s.department == selectedDepartment) &&
          (selectedBatch == 'All' || s.batch == selectedBatch);
    }).toList();

    final grouped = <String, Map<String, List<StudentRecord>>>{};
    for (final s in filtered) {
      grouped.putIfAbsent(s.batch, () => {});
      grouped[s.batch]!.putIfAbsent(s.department, () => []);
      grouped[s.batch]![s.department]!.add(s);
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text(
          'ADMINISTRATION',
          style: TextStyle(
            color: primaryColor,
            fontSize: 11,
            fontWeight: FontWeight.bold,
          ),
        ),
        const SizedBox(height: 8),
        const Text(
          'Student Management',
          style: TextStyle(
            fontSize: 23,
            fontWeight: FontWeight.bold,
            color: textColor,
          ),
        ),
        const SizedBox(height: 16),
        Row(
          children: [
            Expanded(
              child: summaryCard(
                'Students',
                '${widget.students.length}',
                Icons.people,
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: summaryCard(
                'Departments',
                '${departments.length}',
                Icons.apartment,
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: summaryCard(
                'Batches',
                '${batches.length}',
                Icons.calendar_month,
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        SizedBox(
          width: double.infinity,
          child: FilledButton.icon(
            onPressed: widget.onAdd,
            icon: const Icon(Icons.add),
            label: const Text('Add Student'),
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          decoration: const InputDecoration(
            prefixIcon: Icon(Icons.search),
            hintText: 'Search name or roll number',
          ),
          onChanged: (v) => setState(() => search = v),
        ),
        const SizedBox(height: 10),
        DropdownButtonFormField<String>(
          initialValue: selectedBatch,
          decoration: const InputDecoration(labelText: 'Admission Batch'),
          items: ['All', ...batches]
              .map(
                (b) => DropdownMenuItem(
                  value: b,
                  child: Text(b == 'All' ? 'All Batches' : b),
                ),
              )
              .toList(),
          onChanged: (v) => setState(() => selectedBatch = v ?? 'All'),
        ),
        const SizedBox(height: 10),
        DropdownButtonFormField<String>(
          initialValue: selectedDepartment,
          decoration: const InputDecoration(labelText: 'Department'),
          items: ['All', ...departments]
              .map(
                (d) => DropdownMenuItem(
                  value: d,
                  child: Text(d == 'All' ? 'All Departments' : d),
                ),
              )
              .toList(),
          onChanged: (v) => setState(() => selectedDepartment = v ?? 'All'),
        ),
        const SizedBox(height: 18),
        if (filtered.isEmpty)
          const Card(
            color: Colors.white,
            child: Padding(
              padding: EdgeInsets.all(24),
              child: Center(child: Text('No students found.')),
            ),
          ),
        ...grouped.entries.map(
          (batch) => Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: Text(
                  'Batch ${batch.key}',
                  style: const TextStyle(
                    color: primaryColor,
                    fontSize: 17,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
              ...batch.value.entries.map(
                (department) => Card(
                  color: Colors.white,
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          department.key,
                          style: const TextStyle(fontWeight: FontWeight.bold),
                        ),
                        Text(
                          '${department.value.length} students',
                          style: const TextStyle(
                            fontSize: 11,
                            color: Colors.blueGrey,
                          ),
                        ),
                        const Divider(),
                        ...department.value.map(
                          (s) => ListTile(
                            contentPadding: EdgeInsets.zero,
                            leading: CircleAvatar(
                              backgroundColor: const Color(0xFFEEF1FF),
                              child: Text(
                                s.name[0].toUpperCase(),
                                style: const TextStyle(color: primaryColor),
                              ),
                            ),
                            title: Text(
                              s.name,
                              style: const TextStyle(
                                fontWeight: FontWeight.bold,
                                fontSize: 13,
                              ),
                            ),
                            subtitle: Text(
                              '${s.roll}\n${s.email}\nPhone: ${s.phone}\nParent: ${s.parentPhone}',
                              style: const TextStyle(fontSize: 11, height: 1.5),
                            ),
                            isThreeLine: true,
                            trailing: PopupMenuButton<String>(
                              onSelected: (v) {
                                if (v == 'edit') widget.onEdit(s);
                                if (v == 'delete') widget.onDelete(s);
                              },
                              itemBuilder: (_) => const [
                                PopupMenuItem(
                                  value: 'edit',
                                  child: Text('Edit'),
                                ),
                                PopupMenuItem(
                                  value: 'delete',
                                  child: Text('Delete'),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget summaryCard(String title, String value, IconData icon) {
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFEDF0F6)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: primaryColor, size: 20),
          const SizedBox(height: 8),
          Text(
            value,
            style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 19),
          ),
          Text(
            title,
            style: const TextStyle(fontSize: 10, color: Colors.blueGrey),
          ),
        ],
      ),
    );
  }
}

class StudentChangePasswordPage extends StatefulWidget {
  final String currentPassword;
  final ValueChanged<String>? onChanged;
  const StudentChangePasswordPage({super.key, this.currentPassword='', this.onChanged});

  @override
  State<StudentChangePasswordPage> createState() =>
      _StudentChangePasswordPageState();
}

class _StudentChangePasswordPageState extends State<StudentChangePasswordPage> {
  final _formKey = GlobalKey<FormState>();
  final _studentIdController = TextEditingController();
  final _currentPasswordController=TextEditingController();
  final _newPasswordController = TextEditingController();
  bool _hidePassword = true;

  @override
  void dispose() {
    _studentIdController.dispose();
    _currentPasswordController.dispose();
    _newPasswordController.dispose();
    super.dispose();
  }

  bool _changingPassword=false;
  Future<void> _submitPasswordForm() async {
    if (_changingPassword || !_formKey.currentState!.validate()) return;
    _changingPassword=true;
    try {
      final api=EduTrackApi.instance;
      final profile=await api.currentProfile();
      if(profile['role']!='student'||profile['loginId'].toString().trim().toLowerCase()!=_studentIdController.text.trim().toLowerCase()) throw Exception('Student ID does not match this account.');
      final current=widget.currentPassword.isEmpty?_currentPasswordController.text:widget.currentPassword;
      if(current.isEmpty)throw Exception('Enter your current password.');
      final password=_newPasswordController.text;
      await api.changePassword(password,currentPassword:current);
      widget.onChanged?.call(password);
      if(mounted){ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Password updated.')));Navigator.pop(context);}
    } catch(e){if(mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text('Password not changed: $e')));}
    finally{_changingPassword=false;}
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: backgroundColor,
      appBar: AppBar(
        title: const Text(
          'Change Password',
          style: TextStyle(fontWeight: FontWeight.bold),
        ),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(22),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(16),
                ),
                child: const Column(
                  children: [
                    CircleAvatar(
                      radius: 32,
                      backgroundColor: Color(0xFFEEF1FF),
                      child: Icon(
                        Icons.lock_reset,
                        size: 36,
                        color: primaryColor,
                      ),
                    ),
                    SizedBox(height: 14),
                    Text(
                      'Update Your Password',
                      style: TextStyle(
                        fontSize: 19,
                        fontWeight: FontWeight.bold,
                        color: textColor,
                      ),
                    ),
                    SizedBox(height: 6),
                    Text(
                      'Enter your Student ID and choose a new password.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: Colors.blueGrey, fontSize: 12),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 20),
              Container(
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(16),
                ),
                child: Form(
                  key: _formKey,
                  child: Column(
                    children: [
                      TextFormField(
                        controller: _studentIdController,
                        textCapitalization: TextCapitalization.characters,
                        decoration: const InputDecoration(
                          labelText: 'Student ID',
                          prefixIcon: Icon(Icons.person_outline),
                        ),
                        validator: (value) {
                          if (value == null || value.trim().isEmpty) {
                            return 'Enter your Student ID';
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: 18),
                      if(widget.currentPassword.isEmpty)...[TextFormField(controller:_currentPasswordController,obscureText:true,decoration:const InputDecoration(labelText:'Current Password',prefixIcon:Icon(Icons.lock_outline)),validator:(value)=>value==null||value.isEmpty?'Enter current password':null),const SizedBox(height:18)],
                      TextFormField(
                        controller: _newPasswordController,
                        obscureText: _hidePassword,
                        decoration: InputDecoration(
                          labelText: 'New Password',
                          prefixIcon: const Icon(Icons.lock_outline),
                          suffixIcon: IconButton(
                            onPressed: () {
                              setState(() {
                                _hidePassword = !_hidePassword;
                              });
                            },
                            icon: Icon(
                              _hidePassword
                                  ? Icons.visibility_outlined
                                  : Icons.visibility_off_outlined,
                            ),
                          ),
                        ),
                        validator: (value) {
                          if (value == null || value.isEmpty) {
                            return 'Enter a new password';
                          }
                          if (value.length < 8) {
                            return 'Minimum 8 characters required';
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: 12),
                      const Align(
                        alignment: Alignment.centerLeft,
                        child: Text(
                          'Password must contain at least 8 characters.',
                          style: TextStyle(
                            color: Colors.blueGrey,
                            fontSize: 12,
                          ),
                        ),
                      ),
                      const SizedBox(height: 22),
                      SizedBox(
                        width: double.infinity,
                        height: 50,
                        child: FilledButton.icon(
                          onPressed: _submitPasswordForm,
                          icon: const Icon(Icons.check_circle_outline),
                          label: const Text('Submit'),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}