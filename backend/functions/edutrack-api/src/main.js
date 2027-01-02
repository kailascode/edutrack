import { handleStaffMaterialViewers } from './material-viewers.js';
import {phonePushEventId,runPhonePushJob} from './phone-push-outbox.js';
import { handlePhonePushRegister, handlePhonePushUnregister } from './phone-push-registry.js';
import { handleStudentHiddenContentList, handleStudentContentVisibility } from './student-content-visibility.js';
import { HttpError, authenticateCaller, createServerClients, parseBody, lookupProfileByLoginId } from './helpers.js';
import { handleComplaintsList, handleComplaintsCreate, handleComplaintsPublish, handleComplaintsDelete, handleComplaintsOpen, handleComplaintsUnreadCount } from './complaints.js';
import { handleStaffClassCatalog,handleStaffClassSelect,handleStaffClassRemove,handleStaffSubjectCatalog,handleStaffSubjectSelect,handleStaffSubjectCreate } from './staff-class-selection.js';
import { handleStaffAttendanceExport } from './attendance-report.js';
import { handleStudentAiChat } from './student-ai.js';
import { handleAdminStudentIdentityUpdate, handleAdminStaffIdentityUpdate } from './admin-student-identity.js';
import { authorizeMutationPassword } from './mutation-password.js';
import { assertExpectedSession } from './session-guard.js';
import { handleAdminActivityList, handleAdminActivityDismiss } from './admin-activity.js';
import { handleAdminBatchesList,handleAdminBatchSave,handleAdminBatchStudents,handleAdminBatchLinkStudents,handleAdminBatchRemove } from './admin-batches.js';
import { handleAdminBatchClassesList,handleAdminBatchClassSave,handleAdminBatchClassRemove,handleAdminBatchClassStudents } from './class-sections.js';
import {
  handleAuthChangePassword,
  handleAuthLogin,
  handleAuthLogout,
  handleAuthMe,
} from './auth.js';
import {
  handleAdminAssignHod,
  handleAdminAuditLogs,
  handleAdminClassAssignmentSave,
  handleAdminClassAssignmentsList,
  handleAdminClassSave,
  handleAdminAcademicCapabilities,
  handleAdminClassesList,
  handleAdminDashboard,
  handleAdminDepartmentSave,
  handleAdminDepartmentRemove,
  handleAdminDepartmentsList,
  handleAdminGenerateTempPassword,
  handleAdminNoticeDelete,
  handleAdminNoticeSave,
  handleAdminNoticesList,
  handleAdminSetAccountStatus,
  handleAdminAccountsDelete,
  handleAdminRegistrationCapabilities,
  handleAdminStaffList,
  handleAdminStaffSave,
  handleAdminStudentSave,
  handleAdminStudentsImport,
  handleAdminStudentsList,
  handleAdminSubjectSave,
  handleAdminSubjectsList,
} from './admin.js';
import {
  handleStaffAssignmentDelete,
  handleStaffAssignmentSave,
  handleStaffAssignmentsList,
  handleStaffAttendanceGet,
  handleStaffAttendanceSave,
  handleStaffAttendanceCapabilities,
  handleStaffGradeSubmission,
  handleStaffMaterialCreate,
  handleStaffMaterialDelete,
  handleStaffMaterialRename,
  handleStaffMaterialsList,
  handleStaffMyClasses,
  handleStaffNoticeDelete,
  handleStaffNoticeSave,
  handleStaffNoticesList,
  handleStaffSubmissionsList,
} from './staff.js';
import {
  handleStudentAssignments,
  handleStudentAttendance,
  handleStudentDashboard,
  handleStudentMaterials,
  handleStudentNotices,
  handleStudentSubmitAssignment,
  handleUserNotificationDelete,
  handleUserNotificationRead,
  handleUserNotificationsList,
} from './student.js';
import { handleFilesCapabilities, handleFilesDelete, handleFilesDownload, handleFilesList, handleFilesRegister, handleFilesUpload, transferHandlers } from './files.js';

import { handleDepartmentSagaPreview, handleDepartmentSagaStart, handleDepartmentSagaContinue, handleDepartmentSagaStatus, handleDepartmentSagaTakeover } from './department-deletion-saga.js';
import { enabled as departmentSagaEnabled, withNormalRequest, readGuard, GATE_ID } from './department-deletion-guard.js';

const AUTH_ROUTES = {
  'phonePush.register':handlePhonePushRegister,
  'phonePush.unregister':handlePhonePushUnregister,
  'auth.me': handleAuthMe,
  'auth.changePassword': handleAuthChangePassword,
  'auth.logout': handleAuthLogout,

  'admin.dashboard': handleAdminDashboard,
  'admin.departments.list': handleAdminDepartmentsList,
  'admin.departments.save': handleAdminDepartmentSave,
  'admin.departments.remove': handleAdminDepartmentRemove,
  'admin.departments.deletePreview': handleDepartmentSagaPreview,
  'admin.departments.deleteConfirmed': handleDepartmentSagaStart,
  'admin.departments.deleteContinue': handleDepartmentSagaContinue,
  'admin.departments.deleteStatus': handleDepartmentSagaStatus,
  'admin.departments.deleteTakeover': handleDepartmentSagaTakeover,
  'admin.departments.assignHod': handleAdminAssignHod,
  'admin.academic.capabilities': handleAdminAcademicCapabilities,
  'admin.classes.list': handleAdminClassesList,
  'admin.batches.list': handleAdminBatchesList,
  'admin.batches.save': handleAdminBatchSave,
  'admin.batches.students': handleAdminBatchStudents,
  'admin.batches.linkStudents': handleAdminBatchLinkStudents,
  'admin.batches.remove': handleAdminBatchRemove,
  'admin.batchClasses.list': handleAdminBatchClassesList,
  'admin.batchClasses.save': handleAdminBatchClassSave,
  'admin.batchClasses.remove': handleAdminBatchClassRemove,
  'admin.batchClasses.students': handleAdminBatchClassStudents,
  'admin.classes.save': handleAdminClassSave,
  'admin.subjects.list': handleAdminSubjectsList,
  'admin.subjects.save': handleAdminSubjectSave,
  'admin.registration.capabilities': handleAdminRegistrationCapabilities,
  'admin.staff.list': handleAdminStaffList,
  'admin.staff.save': handleAdminStaffSave,
  'admin.staff.identity.update': handleAdminStaffIdentityUpdate,
  'admin.students.list': handleAdminStudentsList,
  'admin.students.save': handleAdminStudentSave,
  'admin.students.identity.update': handleAdminStudentIdentityUpdate,
  'admin.students.import': handleAdminStudentsImport,
  'admin.accounts.setStatus': handleAdminSetAccountStatus,
  'admin.accounts.delete': handleAdminAccountsDelete,
  'admin.accounts.generateTempPassword': handleAdminGenerateTempPassword,
  'admin.classAssignments.list': handleAdminClassAssignmentsList,
  'admin.classAssignments.save': handleAdminClassAssignmentSave,
  'admin.notices.list': handleAdminNoticesList,
  'admin.notices.save': handleAdminNoticeSave,
  'admin.notices.delete': handleAdminNoticeDelete,
  'admin.auditLogs.list': handleAdminAuditLogs,
  'admin.activity.list': handleAdminActivityList,
  'admin.activity.dismiss': handleAdminActivityDismiss,

  'staff.classes.list': handleStaffMyClasses,
  'staff.classes.catalog': handleStaffClassCatalog,
  'staff.classes.select': handleStaffClassSelect,
  'staff.classes.remove': handleStaffClassRemove,
  'staff.subjects.catalog': handleStaffSubjectCatalog,
  'staff.subjects.select': handleStaffSubjectSelect,
  'staff.subjects.create': handleStaffSubjectCreate,
  'staff.attendance.export': handleStaffAttendanceExport,
  'staff.attendance.get': handleStaffAttendanceGet,
  'staff.attendance.save': handleStaffAttendanceSave,
  'staff.attendance.capabilities': handleStaffAttendanceCapabilities,
  'staff.assignments.list': handleStaffAssignmentsList,
  'staff.assignments.save': handleStaffAssignmentSave,
  'staff.assignments.delete': handleStaffAssignmentDelete,
  'staff.submissions.list': handleStaffSubmissionsList,
  'staff.submissions.grade': handleStaffGradeSubmission,
  'staff.notices.list': handleStaffNoticesList,
  'staff.notices.save': handleStaffNoticeSave,
  'staff.notices.delete': handleStaffNoticeDelete,
  'staff.materials.list': handleStaffMaterialsList,
  'staff.materials.viewers': handleStaffMaterialViewers,
  'staff.materials.create': handleStaffMaterialCreate,
  'staff.materials.rename': handleStaffMaterialRename,
  'staff.materials.delete': handleStaffMaterialDelete,

  'student.dashboard': handleStudentDashboard,
  'student.content.hidden.list': handleStudentHiddenContentList,
  'student.content.visibility': handleStudentContentVisibility,
  'student.ai.chat': handleStudentAiChat,
  'student.attendance.get': handleStudentAttendance,
  'student.assignments.list': handleStudentAssignments,
  'student.assignments.submit': handleStudentSubmitAssignment,
  'student.materials.list': handleStudentMaterials,
  'student.notices.list': handleStudentNotices,

  'complaints.list': handleComplaintsList,
  'complaints.open': handleComplaintsOpen,
  'complaints.unread.count': handleComplaintsUnreadCount,
  'complaints.create': handleComplaintsCreate,
  'complaints.publish': handleComplaintsPublish,
  'complaints.delete': handleComplaintsDelete,

  'notifications.list': handleUserNotificationsList,
  'notifications.markRead': handleUserNotificationRead,
  'notifications.delete': handleUserNotificationDelete,

  'files.upload.begin': transferHandlers.begin,
  'files.upload.chunk': transferHandlers.chunk,
  'files.upload.finish': transferHandlers.finish,
  'files.upload.abort': transferHandlers.abort,
  'files.upload.cleanup': transferHandlers.cleanup,
  'files.download.info': transferHandlers.info,
  'files.download.chunk': transferHandlers.download,
  'files.register': handleFilesRegister,
  'files.capabilities': handleFilesCapabilities,
  'files.upload': handleFilesUpload,
  'files.download': handleFilesDownload,
  'files.list': handleFilesList,
  'files.delete': handleFilesDelete,
};

export default async ({ req, res, error }) => {
  try {
    // Event execution is distinct from public SDK/HTTP requests.
    const trigger=Object.entries(req.headers||{}).filter(([k])=>k.toLowerCase()==='x-appwrite-trigger').map(([,v])=>v);
    if(trigger.includes('event')){
      const id=phonePushEventId(req);
      if(!id)return res.json({ok:false,error:'Unauthorized event execution.'},403);
      const ctx=createServerClients(req);
      return res.json({ok:true,data:await withNormalRequest(ctx,()=>runPhonePushJob(ctx,id))});
    }
    const body = parseBody(req);
    const action = String(body.action || req.query?.action || '').trim();

    if (action === 'health') {
      return res.json({ ok: true, service: 'edutrack-api', timestamp: new Date().toISOString() });
    }

    const ctx = createServerClients(req);

    if (action === 'auth.login') {
      // During maintenance only verified admin profile login can recover a lost
      // session and resume the job. This path cannot touch staff/student Auth.
      const adminRecovery=departmentSagaEnabled() && await readGuard(ctx.tablesDB,GATE_ID)
        && (await lookupProfileByLoginId(ctx.tablesDB,body.loginId))?.role==='admin';
      const data = adminRecovery ? await handleAuthLogin(ctx,body)
        : await withNormalRequest(ctx,()=>handleAuthLogin(ctx,body));
      return res.json({ ok: true, data });
    }

    const handler = AUTH_ROUTES[action];
    if (!handler) {
      return res.json({ ok: false, error: `Unknown action: ${action}` }, 400);
    }

    // Authentication is read-only and precedes admission to avoid giving
    // anonymous callers the ability to fill the private request guard table.
    const caller=await authenticateCaller(req,body,ctx);
    assertExpectedSession(body,caller);
    const dispatch=async()=>{
      await authorizeMutationPassword(action,ctx,caller,body);
      return handler(ctx,caller,body);
    };
    const sagaRoute=['admin.departments.deletePreview','admin.departments.deleteConfirmed','admin.departments.deleteContinue','admin.departments.deleteStatus','admin.departments.deleteTakeover'].includes(action);
    // Pure admin dashboard/profile/department reads let the administrator
    // recover the job after restarting their app. All other API routes default
    // to guarded admission, including notification reads with side effects.
    const recoveryRead=['auth.me','admin.dashboard','admin.departments.list'].includes(action);
    const data=sagaRoute||recoveryRead ? await dispatch() : await withNormalRequest(ctx,dispatch);
    return res.json({ok:true,data});
  } catch (err) {
    if (err instanceof HttpError) {
      return res.json({ ok: false, error: err.message, code: err.code }, err.status);
    }
    error('Unhandled API error.');
    return res.json({ ok: false, error: 'An internal server error occurred.' }, 500);
  }
};
