// The admin API re-authenticates the current password and checks all linked records.
export async function deleteAcademicAccounts(execute, target, confirmPassword) {
  const { role, ids } = target ?? {};
  if (!['student', 'staff'].includes(role) || !Array.isArray(ids) || !ids.length ||
      ids.length > 100 || new Set(ids).size !== ids.length ||
      ids.some(id => typeof id !== 'string' || !id.trim())) {
    throw new Error('Select up to 100 distinct registered staff or student accounts.');
  }
  if (typeof confirmPassword !== 'string' || !confirmPassword.trim()) {
    throw new Error('Enter your current Admin password.');
  }
  if (role === 'student' && target.confirmCascade !== true) {
    throw new Error('Confirm that the selected students and their linked academic records will be permanently deleted.');
  }
  if (role === 'staff' && target.confirmStaffRemoval !== true) {
    throw new Error('Confirm permanent staff account and profile removal. Student academic records will be retained.');
  }
  const result = await execute('admin.accounts.delete', {
    role, ids, confirmPassword,
    ...(role === 'student' ? { confirmCascade: true } : { confirmStaffRemoval: true }),
  }, true);
  if (!Number.isInteger(result?.deletedCount) || result.deletedCount !== ids.length) {
    throw new Error('Deletion could not be fully confirmed. Refresh the records before retrying.');
  }
  return result;
}
