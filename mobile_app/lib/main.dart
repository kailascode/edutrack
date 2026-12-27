import 'package:flutter/material.dart';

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

// -----------------------------------------------------------------------------
// LOGIN
// -----------------------------------------------------------------------------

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
    final userId = userController.text.trim();
    final password = passwordController.text;

    if (userId.isEmpty || password.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please enter User ID and Password.')),
      );
      return;
    }

    Navigator.pushReplacement(
      context,
      MaterialPageRoute(
        builder: (_) {
          // ADMIN LOGIN
          if (role == 'Admin') {
            return AdminWorkspaceScreen(
              adminId: userId,
              initialPassword: password,
              onLogout: () {
                rootNavigatorKey.currentState?.pushAndRemoveUntil(
                  MaterialPageRoute<void>(builder: (_) => const LoginScreen()),
                  (route) => false,
                );
              },
            );
          }

          // STAFF LOGIN
          if (role == 'Staff') {
            return StaffWorkspaceScreen(
              staffId: userId,
              initialPassword: password,
              onPasswordChanged: (newPassword) {},
              onLogout: () {
                rootNavigatorKey.currentState?.pushAndRemoveUntil(
                  MaterialPageRoute<void>(builder: (_) => const LoginScreen()),
                  (route) => false,
                );
              },
            );
          }

          // STUDENT LOGIN
          return DashboardScreen(
            role: 'Student',
            studentId: userId,
            studentPassword: password,
          );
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
                        .map(
                          (r) => DropdownMenuItem<String>(
                            value: r,
                            child: Text(r),
                          ),
                        )
                        .toList(),
                    onChanged: (value) {
                      if (value != null) {
                        setState(() {
                          role = value;
                        });
                      }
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
                    onSubmitted: (_) => login(),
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

// -----------------------------------------------------------------------------
// SHARED MODELS AND MODULES
// -----------------------------------------------------------------------------

class StudentRecord {
  final int id;
  final String name;
  final String roll;
  final String email;
  final String phone;
  final String parentPhone;
  final String department;
  final String batch;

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
  final String name;
  final String description;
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

// -----------------------------------------------------------------------------
// DASHBOARD
// -----------------------------------------------------------------------------

class DashboardScreen extends StatefulWidget {
  final String role;
  final String studentId;
  final String studentPassword;

  const DashboardScreen({
    super.key,
    required this.role,
    this.studentId = '',
    this.studentPassword = '',
  });

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  String active = 'Dashboard';
  int bottomIndex = 0;

  DateTime? selectedAttendanceDate;
  DateTime? submittedAttendanceDate;

  late String currentStudentPassword;

  final List<Map<String, dynamic>> studentNotices = [];
  final List<Map<String, dynamic>> studentNotifications = [];
  final List<Map<String, dynamic>> studentMaterials = [];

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

  @override
  void initState() {
    super.initState();
    currentStudentPassword = widget.studentPassword;
  }

  List<ModuleItem> get modules {
    if (widget.role == 'Admin') return adminModules;
    if (widget.role == 'Staff') return staffModules;
    return studentModules;
  }

  void openPage(String page) {
    setState(() => active = page);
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
      child: const Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(Icons.notifications_active, color: Color(0xFFB76A00), size: 35),
          SizedBox(width: 12),
          Expanded(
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

  // ---------------------------------------------------------------------------
  // STUDENT ATTENDANCE
  // ---------------------------------------------------------------------------

  Widget attendancePage() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        sectionTitle('My Attendance', subtitle: 'Your attendance overview'),
        const SizedBox(height: 20),
        sectionTitle("Today's Attendance"),
        const SizedBox(height: 12),
        Card(
          color: Colors.white,
          child: Padding(
            padding: const EdgeInsets.all(18),
            child: Column(
              children: [
                const Icon(Icons.calendar_today, size: 35, color: primaryColor),
                const SizedBox(height: 10),
                Text(
                  '${DateTime.now().day}/${DateTime.now().month}/${DateTime.now().year}',
                  style: const TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 17,
                  ),
                ),
                const SizedBox(height: 8),
                const Text(
                  'No attendance records available for today.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Colors.blueGrey),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 24),
        sectionTitle(
          'Search Attendance',
          subtitle: 'Find attendance for a particular date',
        ),
        const SizedBox(height: 12),
        InkWell(
          onTap: () async {
            final date = await showDatePicker(
              context: context,
              initialDate: selectedAttendanceDate ?? DateTime.now(),
              firstDate: DateTime(2020),
              lastDate: DateTime.now(),
            );

            if (date != null && mounted) {
              setState(() {
                selectedAttendanceDate = date;
                submittedAttendanceDate = null;
              });
            }
          },
          child: Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFFDFE4F0)),
            ),
            child: Row(
              children: [
                const Icon(Icons.calendar_month, color: primaryColor),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    selectedAttendanceDate == null
                        ? 'Select date'
                        : '${selectedAttendanceDate!.day}/${selectedAttendanceDate!.month}/${selectedAttendanceDate!.year}',
                  ),
                ),
                const Icon(Icons.arrow_drop_down),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        SizedBox(
          width: double.infinity,
          child: FilledButton.icon(
            onPressed: selectedAttendanceDate == null
                ? null
                : () {
                    setState(() {
                      submittedAttendanceDate = selectedAttendanceDate;
                    });
                  },
            icon: const Icon(Icons.search),
            label: const Text('Submit'),
          ),
        ),
        if (submittedAttendanceDate != null) ...[
          const SizedBox(height: 15),
          sectionTitle('Attendance Results'),
          const SizedBox(height: 10),
          const Card(
            color: Colors.white,
            child: Padding(
              padding: EdgeInsets.all(18),
              child: Center(
                child: Text(
                  'No attendance records found for this date.',
                  textAlign: TextAlign.center,
                ),
              ),
            ),
          ),
        ],
        const SizedBox(height: 25),
        sectionTitle(
          'Overall Subject-wise Attendance',
          subtitle: 'Your attendance throughout the semester',
        ),
        const SizedBox(height: 12),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(15),
            border: Border.all(color: const Color(0xFFEDF0F6)),
          ),
          child: const Column(
            children: [
              Icon(Icons.analytics_outlined, size: 42, color: primaryColor),
              SizedBox(height: 12),
              Text(
                'Subject attendance will appear here',
                style: TextStyle(fontWeight: FontWeight.bold),
              ),
              SizedBox(height: 6),
              Text(
                'Attendance percentages, attended classes and total classes will be displayed subject-wise.',
                textAlign: TextAlign.center,
                style: TextStyle(color: Colors.blueGrey, fontSize: 12),
              ),
            ],
          ),
        ),
      ],
    );
  }

  // ---------------------------------------------------------------------------
  // STUDENT ASSIGNMENTS
  // ---------------------------------------------------------------------------

  Widget assignmentsPage() {
    return ListView(
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      padding: EdgeInsets.zero,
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

  // ---------------------------------------------------------------------------
  // STUDENT PASSWORD CONFIRMATION AND DELETION
  // ---------------------------------------------------------------------------

  Future<bool> confirmStudentPassword() async {
    final controller = TextEditingController();
    final formKey = GlobalKey<FormState>();

    final result = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) {
        return AlertDialog(
          title: const Text('Confirm Your Password'),
          content: Form(
            key: formKey,
            child: TextFormField(
              controller: controller,
              obscureText: true,
              autofocus: true,
              decoration: const InputDecoration(
                labelText: 'Student login password',
                prefixIcon: Icon(Icons.lock_outline),
              ),
              validator: (value) {
                if (value == null || value.isEmpty) {
                  return 'Enter your password';
                }
                if (value != currentStudentPassword) {
                  return 'Incorrect password';
                }
                return null;
              },
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () {
                if (formKey.currentState!.validate()) {
                  Navigator.pop(dialogContext, true);
                }
              },
              child: const Text('Confirm'),
            ),
          ],
        );
      },
    );

    controller.dispose();
    return result == true;
  }

  Future<void> deleteOneStudentItem(
    List<Map<String, dynamic>> items,
    Map<String, dynamic> item,
    String type,
  ) async {
    final confirmed = await confirmStudentPassword();

    if (!confirmed || !mounted) return;

    setState(() {
      items.remove(item);
    });

    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text('$type deleted.')));
  }

  Future<bool> deleteManyStudentItems(
    List<Map<String, dynamic>> items,
    List<Map<String, dynamic>> chosenItems,
    String type,
  ) async {
    final confirmed = await confirmStudentPassword();

    if (!confirmed || !mounted) return false;

    setState(() {
      items.removeWhere(chosenItems.contains);
    });

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('${chosenItems.length} $type item(s) deleted.')),
    );

    return true;
  }

  Widget studentManageableList({
    required String title,
    required String subtitle,
    required List<Map<String, dynamic>> items,
    required String itemType,
    required IconData icon,
    required String emptyTitle,
    required String emptyMessage,
  }) {
    return StudentSelectableSection(
      title: title,
      subtitle: subtitle,
      items: items,
      itemType: itemType,
      icon: icon,
      emptyTitle: emptyTitle,
      emptyMessage: emptyMessage,
      onDeleteOne: (item) {
        return deleteOneStudentItem(items, item, itemType);
      },
      onDeleteMany: (chosenItems) {
        return deleteManyStudentItems(items, chosenItems, itemType);
      },
    );
  }

  Widget noticesPage() {
    return studentManageableList(
      title: 'College Notices',
      subtitle: 'Important announcements and circulars',
      items: studentNotices,
      itemType: 'Notice',
      icon: Icons.description_outlined,
      emptyTitle: 'No Notices Available',
      emptyMessage: 'New notices published by Staff will appear here.',
    );
  }

  Widget notificationsPage() {
    final now = DateTime.now();

    studentNotifications.removeWhere((item) {
      final createdAt = item['createdAt'];

      if (createdAt is! DateTime) return false;

      return now.difference(createdAt).inHours >= 72;
    });

    return studentManageableList(
      title: 'Notifications',
      subtitle: 'Everything happening in your academic account',
      items: studentNotifications,
      itemType: 'Notification',
      icon: Icons.notifications_active_outlined,
      emptyTitle: 'No Recent Notifications',
      emptyMessage: 'Updates about new notes, assignments, notices and timetable changes will appear here. Notifications remain visible for 3 days.',
    );
  }

  Widget materialsPage() {
    return studentManageableList(
      title: 'Study Materials',
      subtitle: 'Subject-wise notes and learning resources',
      items: studentMaterials,
      itemType: 'Study material',
      icon: Icons.menu_book_outlined,
      emptyTitle: 'No Study Materials Yet',
      emptyMessage:
          'Subjects and their notes uploaded by Staff will appear here.',
    );
  }

  // ---------------------------------------------------------------------------
  // STUDENT SETTINGS AND PASSWORD CHANGE
  // ---------------------------------------------------------------------------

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
                  builder: (_) => StudentChangePasswordPage(
                    studentId: widget.studentId,
                    onPasswordChanged: (newPassword) {
                      setState(() {
                        currentStudentPassword = newPassword;
                      });
                    },
                  ),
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
            noticePlaceholder(
              module.icon,
              module.name,
              'Your ${module.name.toLowerCase()} information will appear here.',
            ),
          ],
        );
    }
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

  // ---------------------------------------------------------------------------
  // ADMIN AND STAFF DASHBOARD
  // ---------------------------------------------------------------------------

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
          children: stats.map((s) {
            return overviewCard(
              s[0] as String,
              s[1] as String,
              s[2] as IconData,
              primaryColor,
            );
          }).toList(),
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

  // ---------------------------------------------------------------------------
  // ADMIN STUDENT MANAGEMENT
  // ---------------------------------------------------------------------------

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
      builder: (dialogContext) {
        return StatefulBuilder(
          builder: (context, setDialogState) {
            return AlertDialog(
              title: Text(existing == null ? 'Add Student' : 'Edit Student'),
              content: SizedBox(
                width: 430,
                child: SingleChildScrollView(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      TextField(
                        controller: name,
                        decoration: const InputDecoration(
                          labelText: 'Full Name *',
                        ),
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
                            ].map((d) {
                              return DropdownMenuItem(value: d, child: Text(d));
                            }).toList(),
                        onChanged: (v) {
                          setDialogState(() {
                            department = v ?? '';
                          });
                        },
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
                            ].map((b) {
                              return DropdownMenuItem(value: b, child: Text(b));
                            }).toList(),
                        onChanged: (v) {
                          setDialogState(() {
                            batch = v ?? '';
                          });
                        },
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
                        id:
                            existing?.id ??
                            DateTime.now().millisecondsSinceEpoch,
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
                  child: Text(
                    existing == null ? 'Add Student' : 'Save Changes',
                  ),
                ),
              ],
            );
          },
        );
      },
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

        if (index != -1) {
          students[index] = result;
        }
      }
    });
  }

  Future<void> deleteStudent(StudentRecord student) async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (dialogContext) {
        return AlertDialog(
          title: const Text('Delete Student?'),
          content: Text('Delete ${student.name} from the student list?'),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: Colors.red),
              onPressed: () => Navigator.pop(dialogContext, true),
              child: const Text('Delete'),
            ),
          ],
        );
      },
    );

    if (confirm == true && mounted) {
      setState(() {
        students.removeWhere((s) => s.id == student.id);
      });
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

  // ---------------------------------------------------------------------------
  // MAIN BUILD
  // ---------------------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    final title = isStudent
        ? (active == 'Dashboard' ? 'EduTrack' : active)
        : (active == 'Dashboard' ? '${widget.role} Dashboard' : active);

    return Scaffold(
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
                        children: modules.map((m) {
                          return ListTile(
                            leading: Icon(m.icon),
                            title: Text(m.name),
                            selected: active == m.name,
                            onTap: () {
                              openPage(m.name);
                              Navigator.pop(context);
                            },
                          );
                        }).toList(),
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
    );
  }
}

// -----------------------------------------------------------------------------
// STUDENT SELECTABLE SECTION
// -----------------------------------------------------------------------------

class StudentSelectableSection extends StatefulWidget {
  final String title;
  final String subtitle;
  final String itemType;
  final String emptyTitle;
  final String emptyMessage;

  final List<Map<String, dynamic>> items;
  final IconData icon;

  final Future<void> Function(Map<String, dynamic>) onDeleteOne;
  final Future<bool> Function(List<Map<String, dynamic>>) onDeleteMany;

  const StudentSelectableSection({
    super.key,
    required this.title,
    required this.subtitle,
    required this.items,
    required this.itemType,
    required this.icon,
    required this.emptyTitle,
    required this.emptyMessage,
    required this.onDeleteOne,
    required this.onDeleteMany,
  });

  @override
  State<StudentSelectableSection> createState() =>
      _StudentSelectableSectionState();
}

class _StudentSelectableSectionState extends State<StudentSelectableSection> {
  bool selectionMode = false;
  final Set<int> selectedIndexes = {};

  @override
  void didUpdateWidget(covariant StudentSelectableSection oldWidget) {
    super.didUpdateWidget(oldWidget);

    selectedIndexes.removeWhere((index) => index >= widget.items.length);

    if (widget.items.isEmpty) {
      selectionMode = false;
      selectedIndexes.clear();
    }
  }

  void toggleSelection(int index, bool? selected) {
    setState(() {
      if (selected == true) {
        selectedIndexes.add(index);
      } else {
        selectedIndexes.remove(index);
      }

      if (selectedIndexes.isEmpty) {
        selectionMode = false;
      }
    });
  }

  void selectAll() {
    setState(() {
      selectionMode = true;

      if (selectedIndexes.length == widget.items.length) {
        selectedIndexes.clear();
      } else {
        selectedIndexes
          ..clear()
          ..addAll(List.generate(widget.items.length, (index) => index));
      }
    });
  }

  Future<void> deleteSelected() async {
    if (selectedIndexes.isEmpty) return;

    final chosen = selectedIndexes
        .where((index) => index >= 0 && index < widget.items.length)
        .map((index) => widget.items[index])
        .toList();

    final deleted = await widget.onDeleteMany(chosen);

    if (deleted && mounted) {
      setState(() {
        selectedIndexes.clear();
        selectionMode = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          widget.title,
          style: const TextStyle(
            fontSize: 21,
            fontWeight: FontWeight.bold,
            color: textColor,
          ),
        ),
        const SizedBox(height: 5),
        Text(
          widget.subtitle,
          style: const TextStyle(color: Colors.blueGrey, fontSize: 13),
        ),
        const SizedBox(height: 14),
        if (widget.items.isNotEmpty) ...[
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              OutlinedButton.icon(
                onPressed: () {
                  setState(() {
                    selectionMode = !selectionMode;

                    if (!selectionMode) {
                      selectedIndexes.clear();
                    }
                  });
                },
                icon: Icon(selectionMode ? Icons.close : Icons.checklist),
                label: Text(selectionMode ? 'Cancel' : 'Select'),
              ),
              OutlinedButton.icon(
                onPressed: selectAll,
                icon: const Icon(Icons.select_all),
                label: Text(
                  selectedIndexes.length == widget.items.length
                      ? 'Deselect All'
                      : 'Select All',
                ),
              ),
              if (selectionMode)
                FilledButton.icon(
                  onPressed: selectedIndexes.isEmpty ? null : deleteSelected,
                  style: FilledButton.styleFrom(backgroundColor: Colors.red),
                  icon: const Icon(Icons.delete_outline),
                  label: Text('Delete Selected (${selectedIndexes.length})'),
                ),
            ],
          ),
          const SizedBox(height: 10),
        ],
        if (widget.items.isEmpty)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(25),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: const Color(0xFFEDF0F6)),
            ),
            child: Column(
              children: [
                Icon(widget.icon, size: 48, color: primaryColor),
                const SizedBox(height: 12),
                Text(
                  widget.emptyTitle,
                  style: const TextStyle(fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 6),
                Text(
                  widget.emptyMessage,
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Colors.blueGrey, fontSize: 12),
                ),
              ],
            ),
          )
        else
          ...List.generate(widget.items.length, (index) {
            final item = widget.items[index];

            final title = (item['title'] ?? item['name'] ?? widget.itemType)
                .toString();

            final subtitle =
                (item['message'] ?? item['date'] ?? item['description'] ?? '')
                    .toString();

            return Card(
              color: Colors.white,
              child: Row(
                children: [
                  if (selectionMode)
                    Checkbox(
                      value: selectedIndexes.contains(index),
                      onChanged: (value) {
                        toggleSelection(index, value);
                      },
                    )
                  else
                    Padding(
                      padding: const EdgeInsets.only(left: 14),
                      child: Icon(widget.icon, color: primaryColor),
                    ),
                  Expanded(
                    child: ListTile(
                      title: Text(
                        title,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      subtitle: subtitle.isEmpty ? null : Text(subtitle),
                      onTap: selectionMode
                          ? () {
                              toggleSelection(
                                index,
                                !selectedIndexes.contains(index),
                              );
                            }
                          : null,
                    ),
                  ),
                  if (!selectionMode)
                    PopupMenuButton<String>(
                      onSelected: (value) {
                        if (value == 'delete') {
                          widget.onDeleteOne(item);
                        }

                        if (value == 'download') {
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(
                              content: Text(
                                'Connect file download with the backend to download this item.',
                              ),
                            ),
                          );
                        }
                      },
                      itemBuilder: (_) => [
                        if (widget.itemType == 'Notice' ||
                            widget.itemType == 'Study material')
                          const PopupMenuItem(
                            value: 'download',
                            child: Text('Download'),
                          ),
                        const PopupMenuItem(
                          value: 'delete',
                          child: Text('Delete'),
                        ),
                      ],
                    ),
                ],
              ),
            );
          }),
      ],
    );
  }
}

// -----------------------------------------------------------------------------
// ADMIN STUDENT MANAGEMENT PAGE
// -----------------------------------------------------------------------------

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

    for (final student in filtered) {
      grouped.putIfAbsent(student.batch, () => {});
      grouped[student.batch]!.putIfAbsent(student.department, () => []);
      grouped[student.batch]![student.department]!.add(student);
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
          items: ['All', ...batches].map((b) {
            return DropdownMenuItem(
              value: b,
              child: Text(b == 'All' ? 'All Batches' : b),
            );
          }).toList(),
          onChanged: (v) {
            setState(() => selectedBatch = v ?? 'All');
          },
        ),
        const SizedBox(height: 10),
        DropdownButtonFormField<String>(
          initialValue: selectedDepartment,
          decoration: const InputDecoration(labelText: 'Department'),
          items: ['All', ...departments].map((d) {
            return DropdownMenuItem(
              value: d,
              child: Text(d == 'All' ? 'All Departments' : d),
            );
          }).toList(),
          onChanged: (v) {
            setState(() => selectedDepartment = v ?? 'All');
          },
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
        ...grouped.entries.map((batch) {
          return Column(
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
              ...batch.value.entries.map((department) {
                return Card(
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
                        ...department.value.map((s) {
                          return ListTile(
                            contentPadding: EdgeInsets.zero,
                            leading: CircleAvatar(
                              backgroundColor: const Color(0xFFEEF1FF),
                              child: Text(
                                s.name.isEmpty ? '?' : s.name[0].toUpperCase(),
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
                                if (v == 'edit') {
                                  widget.onEdit(s);
                                }
                                if (v == 'delete') {
                                  widget.onDelete(s);
                                }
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
                          );
                        }),
                      ],
                    ),
                  ),
                );
              }),
            ],
          );
        }),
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

// -----------------------------------------------------------------------------
// STUDENT CHANGE PASSWORD
// -----------------------------------------------------------------------------

class StudentChangePasswordPage extends StatefulWidget {
  final String studentId;
  final ValueChanged<String> onPasswordChanged;

  const StudentChangePasswordPage({
    super.key,
    required this.studentId,
    required this.onPasswordChanged,
  });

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

    widget.onPasswordChanged(_newPasswordController.text);

    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text(
          'Password updated for this session. Connect Appwrite authentication to save it permanently.',
        ),
      ),
    );

    Navigator.pop(context);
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

                          if (value.trim().toLowerCase() !=
                              widget.studentId.trim().toLowerCase()) {
                            return 'Student ID does not match your login';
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
