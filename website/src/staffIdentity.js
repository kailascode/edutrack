const canonical = value => String(value || "").trim().toLowerCase();

export function staffIdentityChanged(original, values) {
  return Boolean(original?.id) && (
    canonical(values.staffId) !== canonical(original.staffId) ||
    canonical(values.email) !== canonical(original.email)
  );
}

export async function saveStaffProfile(execute, { original, values, profile, confirmPassword }) {
  const edit = Boolean(original?.id);
  const change = staffIdentityChanged(original, values);
  let identityApplied = false;
  let requiresRecovery = false;
  let initialPasswordUpdated = false;
  let employeeId = edit ? canonical(original.staffId) : canonical(values.staffId);
  let email = edit ? canonical(original.email) : canonical(values.email);

  if (change) {
    if (typeof confirmPassword !== "string" || !confirmPassword.trim()) {
      throw new Error("Confirm the account update with your current Admin password.");
    }
    const result = await execute("admin.staff.identity.update", {
      id: original.id, employeeId: values.staffId, email: values.email, confirmPassword
    }, true);
    if (!result?.staff || result.staff.$id !== original.id ||
      canonical(result.staff.employee_id) !== canonical(values.staffId) ||
      canonical(result.staff.email) !== canonical(values.email)) {
      throw new Error("The staff account identity update could not be confirmed. Refresh staff records before retrying.");
    }
    employeeId = canonical(result.staff.employee_id);
    email = canonical(result.staff.email);
    identityApplied = true;
    requiresRecovery = result.requiresRecovery === true;
    initialPasswordUpdated = result.initialPasswordUpdated === true;
  }

  try {
    const result = await execute("admin.staff.save", {
      ...profile,
      ...(edit ? { id: original.id } : {}),
      employeeId, email,
      ...(change ? { confirmPassword } : {})
    }, true);
    return { ...result, identityApplied, requiresRecovery, initialPasswordUpdated };
  } catch (error) {
    if (identityApplied) {
      const partial = new Error("Staff login ID/email updated, but the other staff details did not save. " + error.message);
      partial.identityApplied = true;
      partial.requiresRecovery = requiresRecovery;
      partial.initialPasswordUpdated = initialPasswordUpdated;
      throw partial;
    }
    throw error;
  }
}
