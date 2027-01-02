import { enqueuePhonePublication } from './phone-push-outbox.js';
import { ID, Query } from 'node-appwrite';
import { stageAdminNoticePublication } from './admin-notice-notifications.js';
import { academicPublicationTransaction } from './academic-notifications.js';
import { isComplaintAudit } from './complaints.js';
import { isAbsenceAudit } from './attendance-absence-notifications.js';
import { deleteNotices, updateNoticeSafely } from './notice-mutations.js';
import {
  DB_ID,
  HttpError,
  TEMP_PASSWORD_TTL_MS,
  createNotification,
  generateTemporaryPassword,
  listAllRows,
  normalizeEmail,
  normalizeLoginId,
  requirePasswordChanged,
  requireRole,
  sha256Hex,
  verifyPermanentPassword,
  writeAuditLog,
} from './helpers.js';
import { initialAcademicPassword } from './password-policy.js';
import { validateStudentSection, isCanonicalBatch, hasClassDependencies, listSectionRows } from './class-sections.js';
import { verifyMutationPassword } from './mutation-password.js';
import { deleteConfirmedStudents } from './student-deletion.js';
import { archiveConfirmedStaff, assertStaffNotArchiving, isArchivedStaffRecord } from './staff-deletion.js';

function assertAdmin(caller) {
  requireRole(caller, ['admin']);
  requirePasswordChanged(caller);
}

function normalizeBatchYear(value) {
  const text = String(value || '').trim();
  const match = text.match(/(\d{4})/);
  const year = match ? Number(match[1]) : NaN;
  if (!Number.isFinite(year) || year < 1990 || year > 2100) {
    throw new HttpError(400, 'Admission batch must be a valid 4-digit year (e.g. 2024).');
  }
  return year;
}

export async function handleAdminDashboard(ctx, caller) {
  assertAdmin(caller);
  const { tablesDB } = ctx;
  const [students, staff, departments, classes, subjects, notices, activeStudents, activeStaff] = await Promise.all([
    tablesDB.listRows({ databaseId: DB_ID, tableId: 'students', queries: [Query.limit(1)] }),
    tablesDB.listRows({ databaseId: DB_ID, tableId: 'staff', queries: [Query.limit(1)] }),
    tablesDB.listRows({ databaseId: DB_ID, tableId: 'departments', queries: [Query.limit(1)] }),
    tablesDB.listRows({ databaseId: DB_ID, tableId: 'classes', queries: [Query.limit(1)] }),
    tablesDB.listRows({ databaseId: DB_ID, tableId: 'subjects', queries: [Query.limit(1)] }),
    tablesDB.listRows({ databaseId: DB_ID, tableId: 'notices', queries: [Query.limit(1)] }),
    tablesDB.listRows({ databaseId: DB_ID, tableId: 'students', queries: [Query.equal('account_status', 'active'), Query.limit(1)] }),
    tablesDB.listRows({ databaseId: DB_ID, tableId: 'staff', queries: [Query.equal('account_status', 'active'), Query.limit(1)] }),
  ]);

  return {
    stats: {
      totalStudents: students.total,
      activeStudents: activeStudents.total,
      totalStaff: staff.total,
      activeStaff: activeStaff.total,
      totalDepartments: departments.total,
      totalClasses: classes.total,
      totalSubjects: subjects.total,
      totalNotices: notices.total,
      activeAccounts: activeStudents.total + activeStaff.total,
    },
  };
}

export async function handleAdminDepartmentsList(ctx, caller) {
  assertAdmin(caller);
  const departments = await listAllRows(ctx.tablesDB, 'departments', [Query.orderAsc('department_code')]);
  return { departments };
}

export async function handleAdminDepartmentSave(ctx, caller, body) {
  assertAdmin(caller);
  const { tablesDB } = ctx;
  const id = body.id ? String(body.id) : null;
  const name = String(body.departmentName || '').trim();
  const code = String(body.departmentCode || '').trim().toUpperCase();
  const description = String(body.description || '').trim() || null;
  const isActive = body.isActive === undefined ? true : Boolean(body.isActive);

  if (!name || !code) throw new HttpError(400, 'Department name and code are required.');

  const existing = await tablesDB.listRows({
    databaseId: DB_ID,
    tableId: 'departments',
    queries: [Query.equal('department_code', code), Query.limit(1)],
  });
  if (existing.total > 0 && existing.rows[0].$id !== id) {
    throw new HttpError(409, `Department code ${code} already exists.`);
  }

  let row;
  if (id) {
    const old=await tablesDB.getRow({databaseId:DB_ID,tableId:'departments',rowId:id});
    if(old.is_active!==isActive)throw new HttpError(409,'Use the dedicated department removal or activation flow.');
    row = await tablesDB.updateRow({
      databaseId: DB_ID,
      tableId: 'departments',
      rowId: id,
      data: { department_name: name, department_code: code, description, is_active: isActive },
    });
  } else {
    row = await tablesDB.createRow({
      databaseId: DB_ID,
      tableId: 'departments',
      rowId: ID.unique(),
      data: { department_name: name, department_code: code, description, is_active: isActive, hod_staff_id: null },
      permissions: [],
    });
  }

  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: 'admin',
    action: id ? 'department_updated' : 'department_created',
    entityType: 'departments',
    entityId: row.$id,
    details: { code, name, isActive },
  });

  return { department: row };
}

export async function handleAdminDepartmentRemove(ctx,caller,body={}){
 assertAdmin(caller);
 if(body.confirm!==true)throw new HttpError(400,'Confirm removing this empty department.');
 const departmentId=String(body.departmentId||'').trim();
 if(!departmentId)throw new HttpError(400,'Select a department.');
 await verifyMutationPassword(ctx,caller,body);
 const db=ctx.tablesDB;
 const department=await db.getRow({databaseId:DB_ID,tableId:'departments',rowId:departmentId});
 if(department.$id!==departmentId||department.is_active!==true)throw new HttpError(400,'Select an active department.');
 const hasReferences=async()=>{
  const latest=await db.getRow({databaseId:DB_ID,tableId:'departments',rowId:departmentId});
  if(latest.hod_staff_id)return true;
  for(const tableId of ['students','subjects','notices']){
   const result=await db.listRows({databaseId:DB_ID,tableId,queries:[Query.equal('department_id',departmentId),Query.limit(1)]});
   if(result.total>0||result.rows.length)return true;
  }
  const staffRows=await listSectionRows(db,'staff',[Query.equal('department_id',departmentId)]);
  for(const row of staffRows){
   if(row.department_id!==departmentId||!isArchivedStaffRecord(row))return true;
   // A corrupt or still-active HOD reference cannot be disregarded merely because
   // the account itself was archived. Keep both historical records intact.
   const hods=await listSectionRows(db,'departments',[Query.equal('hod_staff_id',row.$id)]);
   if(hods.some(d=>d.hod_staff_id!==row.$id||d.is_active!==false))return true;
  }
  const classes=await listSectionRows(db,'classes',[Query.equal('department_id',departmentId)]);
  for(const cls of classes)if(cls.department_id!==departmentId||cls.is_active!==false||await hasClassDependencies(db,cls.$id))return true;
  return false;
 };
 if(await hasReferences())throw new HttpError(409,'Department has students, staff, classes, batches, notices or a HOD. Remove only an unused department.');
 await db.updateRow({databaseId:DB_ID,tableId:'departments',rowId:departmentId,data:{is_active:false}});
 if(await hasReferences()){
  await db.updateRow({databaseId:DB_ID,tableId:'departments',rowId:departmentId,data:{is_active:true}});
  throw new HttpError(409,'Department was linked during removal and remains active.');
 }
 await writeAuditLog(db,{actorUserId:caller.authUserId,actorRole:'admin',action:'department_removed',entityType:'departments',entityId:departmentId});
 return {removed:true,departmentId};
}
export async function handleAdminAssignHod(ctx, caller, body) {
  assertAdmin(caller);
  const { tablesDB } = ctx;
  const departmentId = String(body.departmentId || '');
  const staffId = body.staffId ? String(body.staffId) : null;
  if (!departmentId) throw new HttpError(400, 'departmentId is required.');

  await tablesDB.getRow({ databaseId: DB_ID, tableId: 'departments', rowId: departmentId });

  if (staffId) {
    const member = await tablesDB.getRow({ databaseId: DB_ID, tableId: 'staff', rowId: staffId });
    await assertStaffNotArchiving(tablesDB,member);
    if (member.department_id !== departmentId) {
      throw new HttpError(400, 'Selected HOD must belong to this department.');
    }
    if (member.account_status !== 'active') {
      throw new HttpError(400, 'Selected HOD account must be active.');
    }
  }

  const updated = await tablesDB.updateRow({
    databaseId: DB_ID,
    tableId: 'departments',
    rowId: departmentId,
    data: { hod_staff_id: staffId },
  });

  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: 'admin',
    action: staffId ? 'hod_assigned' : 'hod_removed',
    entityType: 'departments',
    entityId: departmentId,
    details: { hodStaffId: staffId },
  });

  return { department: updated };
}

export async function handleAdminAcademicCapabilities(ctx, caller) {
  assertAdmin(caller);
  return { version: 'academic-relationships-v1' };
}

export async function handleAdminClassesList(ctx, caller, body) {
  assertAdmin(caller);
  const queries = [Query.orderAsc('class_code')];
  if (body.departmentId) queries.push(Query.equal('department_id', String(body.departmentId)));
  const classes = await listAllRows(ctx.tablesDB, 'classes', queries);
  return { classes };
}

export async function handleAdminClassSave(ctx, caller, body) {
  assertAdmin(caller);
  const { tablesDB } = ctx;
  const id = body.id ? String(body.id) : null;
  const className = String(body.className || '').trim();
  const classCode = String(body.classCode || '').trim().toUpperCase();
  const departmentId = String(body.departmentId || '').trim();
  const semester = Number(body.semester || 1);
  const academicYear = String(body.academicYear || '').trim();
  const isActive = body.isActive === undefined ? true : Boolean(body.isActive);

  if (!className || !classCode || !departmentId || !academicYear || !Number.isInteger(semester) || semester < 1 || semester > 8) {
    throw new HttpError(400, 'Class name, code, active department, academic year and semester 1–8 are required.');
  }
  await validateAcademicDepartment(tablesDB, departmentId);
  if(!id)throw new HttpError(400,'Create class sections from their registered batch.');
  const current=await tablesDB.getRow({databaseId:DB_ID,tableId:'classes',rowId:id});
  if(isCanonicalBatch(current)||current.parent_batch_id)throw new HttpError(409,'Manage this class from its batch.');
  if((departmentId!==current.department_id||academicYear!==current.academic_year||semester!==current.semester||isActive!==current.is_active)&&await hasClassDependencies(tablesDB,id))
    throw new HttpError(409,'This class has linked academic records.');

  let row;
  try {
    if (id) {
      row = await tablesDB.updateRow({
        databaseId: DB_ID,
        tableId: 'classes',
        rowId: id,
        data: { class_name: className, class_code: classCode, department_id: departmentId, semester, academic_year: academicYear, is_active: isActive },
      });
    } else {
      row = await tablesDB.createRow({
        databaseId: DB_ID,
        tableId: 'classes',
        rowId: ID.unique(),
        data: { class_name: className, class_code: classCode, department_id: departmentId, semester, academic_year: academicYear, is_active: isActive },
        permissions: [],
      });
    }
  } catch (err) {
    if (err?.code === 409) throw new HttpError(409, 'A class with this code and academic year already exists in the department.');
    throw err;
  }

  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: 'admin',
    action: id ? 'class_updated' : 'class_created',
    entityType: 'classes',
    entityId: row.$id,
    details: { classCode, departmentId, academicYear, semester },
  });

  return { class: row };
}

export async function handleAdminSubjectsList(ctx, caller, body) {
  assertAdmin(caller);
  const queries = [Query.orderAsc('subject_code')];
  if (body.classId) queries.push(Query.equal('class_id', String(body.classId)));
  if (body.departmentId) queries.push(Query.equal('department_id', String(body.departmentId)));
  const subjects = await listAllRows(ctx.tablesDB, 'subjects', queries);
  return { subjects };
}

export async function handleAdminSubjectSave(ctx, caller, body) {
  assertAdmin(caller);
  const { tablesDB } = ctx;
  const id = body.id ? String(body.id) : null;
  const subjectName = String(body.subjectName || '').trim();
  const subjectCode = String(body.subjectCode || '').trim().toUpperCase();
  const departmentId = String(body.departmentId || '').trim();
  const classId = String(body.classId || '').trim();
  const semester = Number(body.semester || 1);
  const isActive = body.isActive === undefined ? true : Boolean(body.isActive);

  if (!subjectName || !subjectCode || !departmentId || !classId || !Number.isInteger(semester) || semester < 1 || semester > 8) {
    throw new HttpError(400, 'Subject name, code, active department, class, and semester 1–8 are required.');
  }
  await validateAcademicDepartment(tablesDB, departmentId, classId);

  let row;
  try {
    if (id) {
      row = await tablesDB.updateRow({
        databaseId: DB_ID,
        tableId: 'subjects',
        rowId: id,
        data: { subject_name: subjectName, subject_code: subjectCode, department_id: departmentId, class_id: classId, semester, is_active: isActive },
      });
    } else {
      row = await tablesDB.createRow({
        databaseId: DB_ID,
        tableId: 'subjects',
        rowId: ID.unique(),
        data: { subject_name: subjectName, subject_code: subjectCode, department_id: departmentId, class_id: classId, semester, is_active: isActive },
        permissions: [],
      });
    }
  } catch (err) {
    if (err?.code === 409) throw new HttpError(409, 'This subject code already exists in the selected class.');
    throw err;
  }

  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: 'admin',
    action: id ? 'subject_updated' : 'subject_created',
    entityType: 'subjects',
    entityId: row.$id,
    details: { subjectCode, classId, departmentId },
  });

  return { subject: row };
}

async function validateAcademicDepartment(tablesDB, departmentId, classId = null) {
  const department = await tablesDB.getRow({ databaseId: DB_ID, tableId: 'departments', rowId: departmentId });
  if (department.is_active !== true) throw new HttpError(400, 'Select an active department.');
  if (classId) {
    const assignedClass = await tablesDB.getRow({ databaseId: DB_ID, tableId: 'classes', rowId: classId });
    if (assignedClass.department_id !== departmentId || assignedClass.is_active !== true) {
      throw new HttpError(400, 'Class must belong to the active department.');
    }
  }
}

function validateAcademicIdentityFields({fullName, loginId, email, phone, parentPhone, designation}) {
  if (fullName.length > 128) throw new HttpError(400, 'Name must be at most 128 characters.');
  if (loginId.length > 30) throw new HttpError(400, 'Login ID must be at most 30 characters.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new HttpError(400, 'Enter a valid, unused email address.');
  }
  if (phone && phone.length > 20) throw new HttpError(400, 'Phone number must be at most 20 characters.');
  if (parentPhone && parentPhone.length > 20) throw new HttpError(400, 'Parent phone number must be at most 20 characters.');
  if (designation && designation.length > 100) throw new HttpError(400, 'Designation must be at most 100 characters.');
}

async function createAcademicAuthUser(users, {loginId, email, fullName}) {
  try {
    return await users.create({ userId: ID.unique(), email, password: initialAcademicPassword(loginId), name: fullName });
  } catch (err) {
    if (Number(err?.code) === 409) throw new HttpError(409, 'This email already has an account. Use a different email.');
    if (Number(err?.code) === 400 || Number(err?.code) === 422) {
      throw new HttpError(400, 'Registration rejected by authentication. Check the email address, name, and Login ID.');
    }
    throw err;
  }
}
async function assertNewAcademicIdentity(tablesDB, users, loginId, email) {
  const roles = [['admins', 'login_id'], ['staff', 'employee_id'], ['students', 'roll_number']];
  const checks = await Promise.all(roles.map(([tableId, key]) => tablesDB.listRows({
    databaseId: DB_ID, tableId, queries: [Query.equal(key, loginId), Query.limit(1)]
  })));
  if (checks.some(result => result.total > 0)) throw new HttpError(409, 'This Login ID is already registered.');
  const existing = await users.list({ queries: [Query.equal('email', email), Query.limit(1)] });
  if (existing.total > 0) throw new HttpError(409, 'This email is already registered to an Auth account. Use an unused college email.');
}

export async function handleAdminRegistrationCapabilities(ctx, caller) {
  assertAdmin(caller);
  return { version: 'academic-registration-v1', requiresPasswordChange: true };
}

export async function handleAdminStaffList(ctx, caller, body) {
  assertAdmin(caller);
  const queries = [Query.orderAsc('full_name')];
  if (body.departmentId) queries.push(Query.equal('department_id', String(body.departmentId)));
  const staff = await listAllRows(ctx.tablesDB, 'staff', queries);
  return { staff: staff.filter(row=>!row.archived_at) };
}

export async function handleAdminStaffSave(ctx, caller, body) {
  assertAdmin(caller);
  const { tablesDB, users } = ctx;
  const id = body.id ? String(body.id) : null;
  const fullName = String(body.fullName || '').trim();
  const employeeId = normalizeLoginId(body.employeeId);
  const email = normalizeEmail(body.email);
  const phone = String(body.phone || '').trim() || null;
  const departmentId = String(body.departmentId || '').trim();
  const designation = String(body.designation || 'Assistant Professor').trim();
  const accountStatus = ['active', 'inactive', 'suspended'].includes(body.accountStatus) ? body.accountStatus : 'active';

  if (!fullName || !employeeId || !email || !departmentId) {
    throw new HttpError(400, 'fullName, employeeId, email, and departmentId are required.');
  }

  await validateAcademicDepartment(tablesDB, departmentId);

  if (id) {
    const existing = await tablesDB.getRow({ databaseId: DB_ID, tableId: 'staff', rowId: id });
    await assertStaffNotArchiving(tablesDB,existing);
    if (employeeId !== normalizeLoginId(existing.employee_id) || email !== normalizeEmail(existing.email)) {
      throw new HttpError(409, 'Changing a Login ID or email requires a separate account update.');
    }
    const row = await tablesDB.updateRow({
      databaseId: DB_ID,
      tableId: 'staff',
      rowId: id,
      data: { full_name: fullName, phone, department_id: departmentId, designation, account_status: accountStatus },
    });
    if (existing.auth_user_id && existing.account_status !== accountStatus) {
      await users.updateStatus({ userId: existing.auth_user_id, status: accountStatus === 'active' }).catch(() => {});
    }
    await writeAuditLog(tablesDB, {
      actorUserId: caller.authUserId,
      actorRole: 'admin',
      action: 'staff_updated',
      entityType: 'staff',
      entityId: row.$id,
      details: { employeeId, departmentId, accountStatus },
    });
    return { staff: row };
  }

  validateAcademicIdentityFields({fullName, loginId: employeeId, email, phone, designation});
  await assertNewAcademicIdentity(tablesDB, users, employeeId, email);
  // Preserve the approved ID-based initial credential and mandatory change.
  const authUser = await createAcademicAuthUser(users, {loginId: employeeId, email, fullName});
  await users.updateLabels({ userId: authUser.$id, labels: ['staff'] });
  if (accountStatus !== 'active') await users.updateStatus({ userId: authUser.$id, status: false });

  const row = await tablesDB.createRow({
    databaseId: DB_ID,
    tableId: 'staff',
    rowId: ID.unique(),
    data: {
      full_name: fullName,
      email,
      phone,
      employee_id: employeeId,
      department_id: departmentId,
      designation,
      account_status: accountStatus,
      auth_user_id: authUser.$id,
      must_change_password: true,
    },
    permissions: [],
  });

  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: 'admin',
    action: 'staff_created',
    entityType: 'staff',
    entityId: row.$id,
    details: { employeeId, departmentId },
  });

  return { staff: row };
}

export async function handleAdminStudentsList(ctx, caller, body) {
  assertAdmin(caller);
  const queries = [Query.orderAsc('roll_number')];
  if (body.departmentId) queries.push(Query.equal('department_id', String(body.departmentId)));
  if (body.classId) queries.push(Query.equal('class_id', String(body.classId)));
  if (body.admissionBatch) queries.push(Query.equal('admission_batch', Number(body.admissionBatch)));
  const students = await listAllRows(ctx.tablesDB, 'students', queries);
  return { students };
}

async function createSingleStudentRecord(tablesDB, users, input) {
  const fullName = String(input.fullName || '').trim();
  const rollNumber = normalizeLoginId(input.rollNumber);
  const email = normalizeEmail(input.email);
  const phone = String(input.phone || '').trim() || null;
  const parentPhone = String(input.parentPhone || '').trim() || null;
  const departmentId = String(input.departmentId || '').trim();
  const admissionBatch = normalizeBatchYear(input.admissionBatch);
  const classId = input.classId ? String(input.classId).trim() : null;
  const accountStatus = ['active', 'inactive', 'suspended'].includes(input.accountStatus) ? input.accountStatus : 'active';

  if (!fullName || !rollNumber || !email || !departmentId) {
    throw new HttpError(400, 'fullName, rollNumber, email, and departmentId are required.');
  }

  await validateAcademicDepartment(tablesDB, departmentId, classId);
  if(classId)await validateStudentSection(tablesDB,classId,departmentId,admissionBatch);
  validateAcademicIdentityFields({fullName, loginId: rollNumber, email, phone, parentPhone});
  await assertNewAcademicIdentity(tablesDB, users, rollNumber, email);
  const authUser = await createAcademicAuthUser(users, {loginId: rollNumber, email, fullName});
  await users.updateLabels({ userId: authUser.$id, labels: ['student'] });
  if (accountStatus !== 'active') await users.updateStatus({ userId: authUser.$id, status: false });

  return tablesDB.createRow({
    databaseId: DB_ID,
    tableId: 'students',
    rowId: ID.unique(),
    data: {
      full_name: fullName,
      roll_number: rollNumber,
      email,
      phone,
      parent_phone: parentPhone,
      department_id: departmentId,
      class_id: classId,
      admission_batch: admissionBatch,
      account_status: accountStatus,
      auth_user_id: authUser.$id,
      must_change_password: true,
    },
    permissions: [],
  });
}

export async function handleAdminStudentSave(ctx, caller, body) {
  assertAdmin(caller);
  const { tablesDB, users } = ctx;
  const id = body.id ? String(body.id) : null;

  if (id) {
    const existing = await tablesDB.getRow({ databaseId: DB_ID, tableId: 'students', rowId: id });
    if (normalizeLoginId(body.rollNumber ?? existing.roll_number) !== normalizeLoginId(existing.roll_number) ||
        normalizeEmail(body.email ?? existing.email) !== normalizeEmail(existing.email)) {
      throw new HttpError(409, 'Changing a Login ID or email requires a separate account update.');
    }
    const targetDepartment=String(body.departmentId || existing.department_id).trim();
    const targetBatch=body.admissionBatch !== undefined ? normalizeBatchYear(body.admissionBatch) : existing.admission_batch;
    if(existing.class_id && (targetDepartment!==existing.department_id||targetBatch!==existing.admission_batch))throw new HttpError(409,'Student is already enrolled; review class reassignment before changing department or batch.');
    const targetClass=body.classId!==undefined ? (body.classId?String(body.classId).trim():null) : (existing.class_id || null);
    if(existing.class_id && targetClass!==existing.class_id)throw new HttpError(409,'Existing class records cannot be moved by an ordinary student edit. Review the class reassignment separately.');
    if(targetClass && targetClass!==existing.class_id)await validateStudentSection(tablesDB,targetClass,targetDepartment,targetBatch);
    await validateAcademicDepartment(tablesDB,targetDepartment,targetClass);
    const accountStatus = ['active', 'inactive', 'suspended'].includes(body.accountStatus)
      ? body.accountStatus
      : existing.account_status;
    const row = await tablesDB.updateRow({
      databaseId: DB_ID,
      tableId: 'students',
      rowId: id,
      data: {
        full_name: String(body.fullName || existing.full_name).trim(),


        phone: body.phone !== undefined ? (String(body.phone || '').trim() || null) : existing.phone,
        parent_phone: body.parentPhone !== undefined ? (String(body.parentPhone || '').trim() || null) : existing.parent_phone,
        department_id: targetDepartment,
        class_id: targetClass,
        admission_batch: targetBatch,
        account_status: accountStatus,
      },
    });
    if (existing.auth_user_id && existing.account_status !== accountStatus) {
      await users.updateStatus({ userId: existing.auth_user_id, status: accountStatus === 'active' }).catch(() => {});
    }
    await writeAuditLog(tablesDB, {
      actorUserId: caller.authUserId,
      actorRole: 'admin',
      action: 'student_updated',
      entityType: 'students',
      entityId: row.$id,
      details: { rollNumber: row.roll_number, accountStatus },
    });
    return { student: row };
  }

  const row = await createSingleStudentRecord(tablesDB, users, body);
  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: 'admin',
    action: 'student_created',
    entityType: 'students',
    entityId: row.$id,
    details: { rollNumber: row.roll_number, departmentId: row.department_id, admissionBatch: row.admission_batch },
  });
  return { student: row };
}

export async function handleAdminStudentsImport(ctx, caller, body) {
  assertAdmin(caller);
  const { tablesDB, users } = ctx;
  const rows = Array.isArray(body.students) ? body.students : [];
  if (rows.length === 0) throw new HttpError(400, 'No student rows provided.');
  if (rows.length > 200) throw new HttpError(400, 'Import up to 200 students per batch.');

  const departments = await listAllRows(tablesDB, 'departments');
  const deptByKey = new Map();
  for (const d of departments) {
    deptByKey.set(d.$id, d);
    deptByKey.set(d.department_code.toLowerCase(), d);
    deptByKey.set(d.department_name.toLowerCase(), d);
  }

  const existingStudents = await listAllRows(tablesDB, 'students');
  const seenRolls = new Set(existingStudents.map(s => s.roll_number.toLowerCase()));
  const seenEmails = new Set(existingStudents.map(s => s.email.toLowerCase()));

  const created = [];
  const skipped = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const roll = normalizeLoginId(r.rollNumber);
    const email = normalizeEmail(r.email);
    const deptKey = String(r.departmentId || r.department || '').trim().toLowerCase();
    const dept = deptByKey.get(r.departmentId) || deptByKey.get(deptKey);

    if (!r.fullName || !roll || !email || !dept) {
      skipped.push({ row: i + 1, rollNumber: roll, reason: !dept ? 'Unknown department' : 'Missing required fields' });
      continue;
    }
    if (seenRolls.has(roll) || seenEmails.has(email)) {
      skipped.push({ row: i + 1, rollNumber: roll, reason: 'Duplicate roll number or email' });
      continue;
    }

    try {
      const student = await createSingleStudentRecord(tablesDB, users, {
        ...r,
        rollNumber: roll,
        email,
        departmentId: dept.$id,
        classId: r.classId || body.classId || null,
      });
      seenRolls.add(roll);
      seenEmails.add(email);
      created.push(student);
    } catch (err) {
      skipped.push({ row: i + 1, rollNumber: roll, reason: err?.message || 'Insert failed' });
    }
  }

  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: 'admin',
    action: 'students_bulk_imported',
    entityType: 'students',
    details: { total: rows.length, created: created.length, skipped: skipped.length },
  });

  return { createdCount: created.length, skippedCount: skipped.length, created, skipped };
}

export async function handleAdminSetAccountStatus(ctx, caller, body) {
  assertAdmin(caller);
  const { tablesDB, users } = ctx;
  const role = String(body.role || '');
  const id = String(body.id || '');
  const status = String(body.status || '');
  if (!['staff', 'student'].includes(role) || !id || !['active', 'inactive', 'suspended'].includes(status)) {
    throw new HttpError(400, 'role (staff|student), id, and status (active|inactive|suspended) are required.');
  }
  const tableId=role==='staff'?'staff':'students';
  const ref={databaseId:DB_ID,tableId,rowId:id};
  const original=await tablesDB.getRow(ref);
  if(role==='staff')await assertStaffNotArchiving(tablesDB,original);
  const linked=(row)=>row?.$id===id&&typeof row.auth_user_id==='string'&&!!row.auth_user_id&&!!normalizeEmail(row.email)&&row.auth_user_id===original.auth_user_id&&normalizeEmail(row.email)===normalizeEmail(original.email);
  if(!linked(original)||!['active','inactive','suspended'].includes(original.account_status))throw new HttpError(409,'Account identity or status requires administrator review.','ACCOUNT_STATUS_REVIEW');
  const getLinkedAuth=async()=>{
    const identity=await users.get({userId:original.auth_user_id});
    if(identity?.$id!==original.auth_user_id||normalizeEmail(identity.email)!==normalizeEmail(original.email)||!identity.labels?.includes(role)||typeof identity.status!=='boolean')
      throw new HttpError(409,'Linked authentication identity could not be verified.','ACCOUNT_STATUS_REVIEW');
    return identity;
  };
  // Confirm the correct Auth identity and profile before any status mutation.
  await getLinkedAuth();
  const setAuthVerified=async(enabled)=>{
    let identity=await getLinkedAuth();
    if(identity.status===enabled)return identity;
    try{await users.updateStatus({userId:original.auth_user_id,status:enabled});}catch{/* response may have been lost; verify exact account */}
    identity=await getLinkedAuth();
    if(identity.status!==enabled)throw new HttpError(503,'Authentication status was not confirmed.','ACCOUNT_STATUS_REVIEW');
    return identity;
  };
  const setProfileVerified=async(next)=>{
    let row=await tablesDB.getRow(ref);
    if(!linked(row))throw new HttpError(409,'Account identity changed. Reload and retry.','ACCOUNT_STATUS_REVIEW');
    if(role==='staff')await assertStaffNotArchiving(tablesDB,row);
    if(row.account_status!==next){
      try{await tablesDB.updateRow({...ref,data:{account_status:next}});}catch{/* response may have been lost; verify exact account */}
      row=await tablesDB.getRow(ref);
    }
    if(!linked(row)||row.account_status!==next)throw new HttpError(503,'Profile status was not confirmed.','ACCOUNT_STATUS_REVIEW');
    return row;
  };
  const auditReview=async(stage,profileBlocked,authBlocked)=>writeAuditLog(tablesDB,{
    actorUserId:caller.authUserId,actorRole:'admin',action:'account_status_review',
    entityType:tableId,entityId:id,details:{role,requestedStatus:status,stage,profileBlocked,authBlocked}
  });
  let row;
  if(status==='active'){
    try{
      // Keep the profile blocked until Auth is confirmed enabled.
      await setAuthVerified(true);
      row=await setProfileVerified('active');
    }catch{
      let profileBlocked=false,authBlocked=false;
      // Roll back to a disabled profile even if an activation write's response
      // was lost. Never claim an active account when Auth is unconfirmed.
      const safe=original.account_status==='active'?'inactive':original.account_status;
      try{profileBlocked=(await setProfileVerified(safe)).account_status!=='active';}catch{}
      try{authBlocked=(await setAuthVerified(false)).status===false;}catch{}
      await auditReview('activate',profileBlocked,authBlocked);
      throw new HttpError(503,profileBlocked&&authBlocked?'Activation failed; the account remains disabled.':'Activation could not be completed. Account status needs administrator review.','ACCOUNT_STATUS_REVIEW');
    }
  }else{
    // Block the EduTrack profile first so failed external Auth changes cannot
    // leave access to academic data. Confirm both before reporting success.
    let profileBlocked=false,authBlocked=false;
    try{row=await setProfileVerified(status);profileBlocked=true;}catch{}
    try{authBlocked=(await setAuthVerified(false)).status===false;}catch{}
    if(!profileBlocked){try{row=await setProfileVerified(status);profileBlocked=true;}catch{}}
    if(!profileBlocked||!authBlocked){
      await auditReview('deactivate',profileBlocked,authBlocked);
      throw new HttpError(503,profileBlocked?'Account is blocked in EduTrack, but authentication disabling is unconfirmed. Review and retry.':'Account disabling could not be fully verified. Review and retry.','ACCOUNT_STATUS_REVIEW');
    }
  }
  await writeAuditLog(tablesDB,{actorUserId:caller.authUserId,actorRole:'admin',
    action:status==='active'?'account_reactivated':'account_deactivated',entityType:tableId,entityId:id,details:{role,status}});
  return {record:row};
}

export async function handleAdminAccountsDelete(ctx, caller, body) {
  assertAdmin(caller);
  const { tablesDB, users } = ctx;
  const role=String(body.role||'');
  const ids=Array.isArray(body.ids)?body.ids.map(String):(body.id?[String(body.id)]:[]);
  if (!['staff','student'].includes(role)||!ids.length||ids.length>100||new Set(ids).size!==ids.length||ids.some(id=>!id.trim())) {
    throw new HttpError(400,'Select up to 100 distinct staff or student accounts.');
  }
  if(role==='student' && body.confirmCascade!==true)throw new HttpError(400,'Confirm permanent student account and linked record deletion.','CASCADE_CONFIRMATION_REQUIRED');
  if(role==='staff' && body.confirmStaffRemoval!==true)throw new HttpError(400,'Confirm permanent staff account removal while retaining academic history.','STAFF_REMOVAL_CONFIRMATION_REQUIRED');
  const password=String(body.confirmPassword||'');
  if(!password)throw new HttpError(400,'Current Admin password confirmation is required.');
  const confirmed=await verifyPermanentPassword({endpoint:ctx.endpoint,projectId:ctx.projectId,users,authUserId:caller.authUserId,email:caller.profile.email,password});
  if(!confirmed)throw new HttpError(401,'Password confirmation failed.');
  if(role==='student')return deleteConfirmedStudents(ctx,caller,ids);
  return archiveConfirmedStaff(ctx,caller,ids);
}
export async function handleAdminGenerateTempPassword(ctx, caller, body) {
  assertAdmin(caller);
  const { tablesDB } = ctx;
  const role = String(body.role || '');
  const id = String(body.id || '');
  if (!['staff', 'student'].includes(role) || !id) {
    throw new HttpError(400, 'role (staff|student) and id are required.');
  }

  const tableId = role === 'staff' ? 'staff' : 'students';
  const row = await tablesDB.getRow({ databaseId: DB_ID, tableId, rowId: id });
  if(role==='staff')await assertStaffNotArchiving(tablesDB,row);
  const loginId = role === 'staff' ? row.employee_id : row.roll_number;

  // Revoke any previous active temporary credentials for this account
  const existing = await tablesDB.listRows({
    databaseId: DB_ID,
    tableId: 'temporary_credentials',
    queries: [Query.equal('login_id', loginId), Query.equal('status', 'active'), Query.limit(20)],
  });
  const now = new Date();
  for (const prev of existing.rows) {
    await tablesDB.updateRow({
      databaseId: DB_ID,
      tableId: 'temporary_credentials',
      rowId: prev.$id,
      data: { status: 'revoked', revoked_at: now.toISOString() },
    });
  }

  const temporaryPassword = generateTemporaryPassword(12);
  const expiresAt = new Date(now.getTime() + TEMP_PASSWORD_TTL_MS).toISOString();

  await tablesDB.createRow({
    databaseId: DB_ID,
    tableId: 'temporary_credentials',
    rowId: ID.unique(),
    data: {
      account_id: row.$id,
      account_role: role,
      login_id: loginId,
      token_hash: sha256Hex(temporaryPassword),
      expires_at: expiresAt,
      issued_by: caller.authUserId,
      used_at: null,
      revoked_at: null,
      status: 'active',
    },
    permissions: [],
  });

  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: 'admin',
    action: 'temp_password_generated',
    entityType: tableId,
    entityId: row.$id,
    details: { loginId, role, expiresAt },
  });

  // Returned ONCE to issuing Admin; only hash is persisted in DB
  return {
    loginId,
    role,
    name: row.full_name,
    temporaryPassword,
    expiresAt,
  };
}

export async function handleAdminClassAssignmentsList(ctx, caller) {
  assertAdmin(caller);
  const assignments = await listAllRows(ctx.tablesDB, 'class_assignments');
  return { assignments };
}

export async function handleAdminClassAssignmentSave(ctx, caller, body) {
  assertAdmin(caller);
  const { tablesDB } = ctx;
  const id = body.id ? String(body.id) : null;
  const staffId = String(body.staffId || '').trim();
  const classId = String(body.classId || '').trim();
  const subjectId = String(body.subjectId || '').trim();
  const academicYear = String(body.academicYear || '').trim();
  const isActive = body.isActive === undefined ? true : Boolean(body.isActive);

  if (!staffId || !classId || !subjectId || !academicYear) {
    throw new HttpError(400, 'staffId, classId, subjectId, and academicYear are required.');
  }
  const [staffMember, assignedClass, subject] = await Promise.all([
    tablesDB.getRow({databaseId: DB_ID, tableId: 'staff', rowId: staffId}),
    tablesDB.getRow({databaseId: DB_ID, tableId: 'classes', rowId: classId}),
    tablesDB.getRow({databaseId: DB_ID, tableId: 'subjects', rowId: subjectId}),
  ]);
  if(staffMember.archived_at)throw new HttpError(409,'Removed staff cannot be assigned to a class.');
  if(id){
    const previous=await tablesDB.getRow({databaseId:DB_ID,tableId:'class_assignments',rowId:id});
    if(previous.staff_id!==staffId){
      const previousStaff=await tablesDB.getRow({databaseId:DB_ID,tableId:'staff',rowId:previous.staff_id});
      await assertStaffNotArchiving(tablesDB,previousStaff);
    }
  }
  if (staffMember.account_status !== 'active' || assignedClass.is_active !== true ||
      subject.is_active !== true || subject.class_id !== classId ||
      subject.department_id !== assignedClass.department_id || assignedClass.academic_year !== academicYear) {
    throw new HttpError(400, 'Choose an active staff member, class and subject belonging to the same class and academic year.');
  }

  await assertStaffNotArchiving(tablesDB,staffMember);
  let row;
  try {
    if (id) {
      row = await tablesDB.updateRow({
        databaseId: DB_ID,
        tableId: 'class_assignments',
        rowId: id,
        data: { staff_id: staffId, class_id: classId, subject_id: subjectId, academic_year: academicYear, is_active: isActive },
      });
    } else {
      row = await tablesDB.createRow({
        databaseId: DB_ID,
        tableId: 'class_assignments',
        rowId: ID.unique(),
        data: { staff_id: staffId, class_id: classId, subject_id: subjectId, academic_year: academicYear, is_active: isActive },
        permissions: [],
      });
      const staffRow = await tablesDB.getRow({ databaseId: DB_ID, tableId: 'staff', rowId: staffId }).catch(() => null);
      if (staffRow?.auth_user_id) {
        await createNotification(tablesDB, {
          userId: staffRow.auth_user_id,
          title: 'New class assigned',
          message: 'Admin assigned you to a new class and subject.',
          type: 'general',
          relatedId: row.$id,
        }).catch(() => {});
      }
    }
  } catch (err) {
    if (err?.code === 409) throw new HttpError(409, 'This staff/class/subject assignment already exists for that academic year.');
    throw err;
  }

  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: 'admin',
    action: id ? 'class_assignment_updated' : 'class_assignment_created',
    entityType: 'class_assignments',
    entityId: row.$id,
    details: { staffId, classId, subjectId, academicYear, isActive },
  });

  return { assignment: row };
}

export async function handleAdminNoticesList(ctx, caller) {
  assertAdmin(caller);
  const notices = await listAllRows(ctx.tablesDB, 'notices', [Query.orderDesc('$createdAt')]);
  const withFiles = await Promise.all(notices.map(async notice => ({
    ...notice,
    attachments: await listAllRows(ctx.tablesDB, 'file_attachments', [
      Query.equal('entity_type', 'notice'), Query.equal('entity_id', notice.$id)
    ]),
  })));
  return { notices: withFiles };
}

export async function handleAdminNoticeSave(ctx, caller, body) {
  assertAdmin(caller);
  const { tablesDB } = ctx;
  const id = body.id ? String(body.id) : null;
  const title = String(body.title || '').trim();
  const content = String(body.content || '').trim();
  const audience = ['all', 'students', 'staff', 'class', 'department'].includes(body.audience) ? body.audience : 'all';
  const classId = audience === 'class' ? (String(body.classId || '').trim() || null) : null;
  const departmentId = audience === 'department' ? (String(body.departmentId || '').trim() || null) : null;
  const isPublished = body.isPublished === undefined ? true : Boolean(body.isPublished);
  const expiresAt = body.expiresAt ? new Date(body.expiresAt).toISOString() : null;

  if (!title || !content) throw new HttpError(400, 'Notice title and content are required.');

  let row;
  let newPublication=false;
  if (id) {
    const existing=await tablesDB.getRow({databaseId:DB_ID,tableId:'notices',rowId:id});
    newPublication=existing.is_published!==true&&isPublished;
    row=await updateNoticeSafely(ctx,caller,existing,{title,content,audience,class_id:classId,department_id:departmentId,is_published:isPublished,expires_at:expiresAt},async (saved,t)=>{if(existing.is_published!==true&&isPublished)await stageAdminNoticePublication(tablesDB,caller,saved,t);});
  } else {
    newPublication=isPublished;
    row = await academicPublicationTransaction(tablesDB,async transactionId=>{
    const saved=await tablesDB.createRow({
      databaseId: DB_ID,
      tableId: 'notices',
      rowId: ID.unique(),
      data: {
        title,
        content,
        published_by: caller.authUserId,
        audience,
        class_id: classId,
        department_id: departmentId,
        is_published: isPublished,
        expires_at: expiresAt,
      },
      permissions: [],transactionId,
    });
    if(isPublished)await stageAdminNoticePublication(tablesDB,caller,saved,transactionId);
    return saved;
    });
  }

  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: 'admin',
    action: id ? 'notice_updated' : 'notice_created',
    entityType: 'notices',
    entityId: row.$id,
    details: { title, audience, isPublished },
  });

  const phonePush=newPublication?await enqueuePhonePublication(ctx,{kind:'notice',source:row,publisherRole:'admin',publishedAt:new Date().toISOString()}):{status:'not-new'};
  return { notice: row,...(!['disabled','not-new'].includes(phonePush.status)?{phonePush}:{}) };
}

export async function handleAdminNoticeDelete(ctx, caller, body) {
  assertAdmin(caller);
  return deleteNotices(ctx,caller,body);
}

export async function handleAdminAuditLogs(ctx, caller, body) {
  assertAdmin(caller);
  const limit=Math.min(Number(body.limit||100),200);
  if(!Number.isSafeInteger(limit)||limit<1)throw new HttpError(400,'Invalid audit limit.');
  const logs=[];
  for(let page=0;page<10&&logs.length<limit;page++){
    const result=await ctx.tablesDB.listRows({databaseId:DB_ID,tableId:'audit_logs',queries:[Query.orderDesc('$createdAt'),Query.limit(100),Query.offset(page*100)]});
    for(const row of result.rows){if(!isComplaintAudit(row)&&!isAbsenceAudit(row))logs.push(row);if(logs.length===limit)break;}
    if(result.rows.length<100)break;
  }
  return {logs,total:logs.length};
}
