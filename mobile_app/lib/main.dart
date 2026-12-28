import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'staff_workspace.dart';
import 'admin_workspace.dart';

void main() => runApp(const EduTrackApp());

const Color primaryColor = Color(0xFF3449A5);
const Color backgroundColor = Color(0xFFF5F7FC);
const Color textColor = Color(0xFF202B45);

final GlobalKey<NavigatorState> rootNavigatorKey = GlobalKey<NavigatorState>();

class EduTrackApp extends StatelessWidget {
  const EduTrackApp({super.key});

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
      home: const LoginScreen(),
    );
  }
}

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  String role = 'Student';
  final userController = TextEditingController();
  final passwordController = TextEditingController();

  void login() {
    if (userController.text.trim().isEmpty ||
        passwordController.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please enter User ID and Password.')),
      );
      return;
    }
    Navigator.pushReplacement(
      context,
      MaterialPageRoute(

builder: (_) {
  if (role == 'Admin') {
    return AdminWorkspaceScreen(
      adminId: userController.text.trim(),
      initialPassword: passwordController.text,
      onLogout: () {
        rootNavigatorKey.currentState?.pushAndRemoveUntil(
          MaterialPageRoute<void>(
            builder: (_) => const LoginScreen(),
          ),
          (route) => false,
        );
      },
    );
  }

  if (role == 'Staff') {
    return StaffWorkspaceScreen(
      staffId: userController.text.trim(),
      initialPassword: passwordController.text,
      onPasswordChanged: (newPassword) {},
      onLogout: () {
        rootNavigatorKey.currentState?.pushAndRemoveUntil(
          MaterialPageRoute<void>(
            builder: (_) => const LoginScreen(),
          ),
          (route) => false,
        );
      },
    );
  }

  return DashboardScreen(role: role);
},

       
      ),
    );
  }

  @override
  void dispose() {
    userController.dispose();
    passwordController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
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
                  const SizedBox(height: 28),
                  const Text(
                    'Kailas',
                    style: TextStyle(
                      color: Color(0xFF9AA3B5),
                      fontSize: 11,
                      letterSpacing: 1.1,
                      fontWeight: FontWeight.w500,
                    ),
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
  final String role;
  const DashboardScreen({super.key, required this.role});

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

  bool get isStudent => widget.role == 'Student';

  List<ModuleItem> get modules {
    if (widget.role == 'Admin') return adminModules;
    if (widget.role == 'Staff') return staffModules;
    return studentModules;
  }

  void openPage(String page) {
    setState(() => active = page);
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

  void logout() {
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
          const Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Upcoming deadline',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    color: Color(0xFF965500),
                  ),
                ),
                SizedBox(height: 5),
                Text(
                  'Data Structures Assignment',
                  style: TextStyle(
                    fontWeight: FontWeight.w600,
                    color: textColor,
                  ),
                ),
                SizedBox(height: 4),
                Text(
                  'Submission date: 13 August',
                  style: TextStyle(fontSize: 12, color: Colors.black87),
                ),
                SizedBox(height: 7),
                Text(
                  'Submission pending',
                  style: TextStyle(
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
          child: Icon(module.icon, color: primaryColor),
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
                child: const Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.info_outline, color: Colors.white, size: 17),
                    SizedBox(width: 8),
                    Text(
                      'Attendance not marked yet',
                      style: TextStyle(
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
          emptyCard(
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
              emptyCard(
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

  Widget assignmentsPage() {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        const Text(
          'Assignments',
          style: TextStyle(fontSize: 23, fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 6),
        const Text(
          'View your pending assignments.',
          style: TextStyle(color: Colors.blueGrey),
        ),
        const SizedBox(height: 20),
        Container(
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
    final notices = <Map<String, String>>[];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        sectionTitle(
          'College Notices',
          subtitle: 'Important announcements and circulars',
        ),
        const SizedBox(height: 18),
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
              leading: const Icon(Icons.description, color: primaryColor),
              title: Text(notice['title'] ?? ''),
              subtitle: Text(notice['date'] ?? ''),
              trailing: PopupMenuButton<String>(
                onSelected: (value) {
                  if (value == 'delete') {
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text('Notice removed from your view.'),
                      ),
                    );
                  }
                },
                itemBuilder: (_) => const [
                  PopupMenuItem(
                    value: 'download',
                    child: Text('Download Notice'),
                  ),
                  PopupMenuItem(value: 'delete', child: Text('Delete Notice')),
                ],
              ),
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

  Widget notificationsPage() {
    final now = DateTime.now();
    final notifications = <Map<String, dynamic>>[];

    final recentNotifications = notifications.where((item) {
      final createdAt = item['createdAt'] as DateTime;
      return now.difference(createdAt).inHours < 72;
    }).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        sectionTitle(
          'Notifications',
          subtitle: 'Everything happening in your academic account',
        ),
        const SizedBox(height: 18),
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
              leading: const Icon(
                Icons.notifications_active,
                color: primaryColor,
              ),
              title: Text(item['title']),
              subtitle: Text(item['message']),
            ),
          ),
        ),
      ],
    );
  }

  Widget materialsPage() {
    final subjects = <String>[];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        sectionTitle(
          'Study Materials',
          subtitle: 'Subject-wise notes and learning resources',
        ),
        const SizedBox(height: 18),
        if (subjects.isEmpty)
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
        ...subjects.map(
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
                ScaffoldMessenger.of(
                  context,
                ).showSnackBar(SnackBar(content: Text('$subject materials')));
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
                  builder: (_) => const StudentChangePasswordPage(),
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
        leading: isStudent ? null : null,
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
      bottomNavigationBar: isStudent
          ? NavigationBar(
              selectedIndex: bottomIndex,
              onDestinationSelected: selectBottom,
              backgroundColor: Colors.white,
              indicatorColor: const Color(0xFFEEF1FF),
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
                  icon: Icon(Icons.menu_book_outlined),
                  selectedIcon: Icon(Icons.menu_book),
                  label: 'Materials',
                ),
                NavigationDestination(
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
  const StudentChangePasswordPage({super.key});

  @override
  State<StudentChangePasswordPage> createState() =>
      _StudentChangePasswordPageState();
}

class _StudentChangePasswordPageState extends State<StudentChangePasswordPage> {
  final _formKey = GlobalKey<FormState>();
  final _studentIdController = TextEditingController();
  final _newPasswordController = TextEditingController();
  bool _hidePassword = true;

  @override
  void dispose() {
    _studentIdController.dispose();
    _newPasswordController.dispose();
    super.dispose();
  }

  void _submitPasswordForm() {
    if (!_formKey.currentState!.validate()) return;

    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text(
          'Form validated. Connect Appwrite authentication to update the password.',
        ),
      ),
    );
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