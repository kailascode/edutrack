// Login ID and email are canonicalized exactly like the backend.
const canonical = value => String(value || "").trim().toLowerCase();

export function studentIdentityChanged(original, values) {
  return Boolean(original?.id) && (
    canonical(values.roll) !== canonical(original.roll) ||
    canonical(values.email) !== canonical(original.email)
  );
}

// The identity route alone may change login credentials. Do not send password
// or stale login identifiers to the ordinary profile-save route.
export async function saveStudentProfile(execute, { original, values, profile, confirmPassword }) {
  const edit = Boolean(original?.id);
  const change = studentIdentityChanged(original, values);
  let identityApplied = false;
  let initialPasswordUpdated = false;
  let requiresRecovery = false;

  if (change) {
    if (typeof confirmPassword !== "string" || !confirmPassword.trim()) {
      throw new Error("Confirm the account update with your current Admin password.");
    }
    const result = await execute("admin.students.identity.update", {
      id: original.id,
      rollNumber: values.roll,
      email: values.email,
      confirmPassword
    }, true);
    if (!result?.student || result.student.$id !== original.id ||
      canonical(result.student.roll_number) !== canonical(values.roll) ||
      canonical(result.student.email) !== canonical(values.email)) {
      throw new Error("The account identity update could not be confirmed. Refresh student records before retrying.");
    }
    identityApplied = true;
    initialPasswordUpdated = result.initialPasswordUpdated === true;
    requiresRecovery = result.requiresRecovery === true;
  }

  try {
    const saved = await execute("admin.students.save", {
      ...profile,
      ...(edit ? { id: original.id } : { rollNumber: values.roll, email: values.email })
    }, true);
    return { ...saved, identityApplied, initialPasswordUpdated, requiresRecovery };
  } catch (error) {
    if (identityApplied) {
      const partial = new Error("Login ID/email updated, but the other student details did not save. " + error.message);
      partial.identityApplied = true;
      partial.initialPasswordUpdated = initialPasswordUpdated;
      partial.requiresRecovery = requiresRecovery;
      throw partial;
    }
    throw error;
  }
}

export function identityCredentialNotice(result) {
  if (result?.requiresRecovery === true) {
    return " This account requires recovery before signing in. Generate a temporary password for the user.";
  }
  if (result?.initialPasswordUpdated === true) {
    return " The untouched initial password now matches the new Login ID. Sign in using the new Login ID as both ID and password, then create a personal password.";
  }
  return "";
}