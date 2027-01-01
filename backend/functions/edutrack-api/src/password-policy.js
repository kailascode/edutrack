// Appwrite requires at least eight characters in its underlying Auth password.
// Keep the existing stored initial credential format for already-created accounts.
export function initialAcademicPassword(loginId) {
  return loginId.length >= 8 ? loginId : (loginId + '#Init').padEnd(8, '0');
}

// Only a pending first-password-change student or staff account may present its
// login ID as the initial credential. Appwrite must still verify the stored
// credential. Recovery tokens and all permanent passwords remain unchanged.
export function academicAuthenticationPassword(profile, loginId, submittedPassword) {
  if (['student', 'staff'].includes(profile.role) &&
      profile.mustChangePassword === true &&
      submittedPassword.toLowerCase() === loginId.toLowerCase()) {
    return initialAcademicPassword(loginId);
  }
  return submittedPassword;
}

export function getPasswordPolicyError(role, newPassword, loginId) {
  const password = String(newPassword || '');

  if (role === 'admin') {
    const adminPasswordIsStrong = password.length >= 8
      && /[A-Z]/.test(password)
      && /[a-z]/.test(password)
      && /\d/.test(password)
      && /[^A-Za-z0-9]/.test(password);
    if (!adminPasswordIsStrong) {
      return 'Admin passwords must be at least 8 characters and include uppercase, lowercase, a number, and a symbol.';
    }
  } else if (password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }

  if (password.toLowerCase() === String(loginId || '').toLowerCase()) {
    return 'New password cannot match your Login ID.';
  }

  if (['student', 'staff'].includes(role) &&
      password.toLowerCase() === initialAcademicPassword(String(loginId || '').toLowerCase()).toLowerCase()) {
    return 'New password cannot match the initial password.';
  }
  return null;
}

// Staff and students rely on Appwrite's native auth protection. Keep EduTrack's
// timed failed-attempt lock for administrators and unknown/unregistered IDs.
export function shouldEnforceTemporaryLock(profile) {
  return !profile || !['student', 'staff'].includes(profile.role);
}
