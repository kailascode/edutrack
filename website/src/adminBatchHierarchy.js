export function batchLabel(batch) {
  if (!batch) return "";
  const start = Number(batch.startYear || batch.admissionBatch);
  const end = Number(batch.endYear || String(batch.label || "").match(/-(\d{4})$/)?.[1] || start + 4);
  return Number.isInteger(start) && Number.isInteger(end) ? `${start}-${end}` : String(batch.label || "");
}

export function batchSavePayload(departmentId, values) {
  const startYear = Number(values.startYear), endYear = Number(values.endYear);
  if (!departmentId || !Number.isInteger(startYear) || !Number.isInteger(endYear) || startYear < 1900 || endYear <= startYear || endYear > 2200) {
    throw new Error("Enter valid academic start and end years.");
  }
  return { ...(values.id ? { id: values.id } : {}), departmentId, startYear, endYear };
}

export function classSavePayload(batchId, values) {
  const className = String(values.className || "").trim();
  if (!batchId || !className) throw new Error("Select a batch and enter a class name.");
  return { batchId, ...(values.id ? { id: values.id } : {}), className };
}

export function importRowsForClass(classScope, isActive, rows) {
  if (!classScope?.classId || !isActive) throw new Error("Select an active class before importing students.");
  return rows.map(row => {
    if (row.department !== classScope.department.code || Number(String(row.batch).match(/^\d{4}/)?.[0]) !== classScope.startYear) {
      throw new Error("Imported records must match the selected class.");
    }
    return {
      fullName: row.name, rollNumber: row.roll, email: row.email,
      phone: row.phone, parentPhone: row.parentPhone,
      departmentId: classScope.department.id, admissionBatch: classScope.startYear, classId: classScope.classId,
    };
  });
}

// Legacy cohorts have no persistent batch ID. Use their admission year only as
// a local navigation key, never as a backend ID. A refresh can resolve that key
// to the canonical batch created by another administrator.
export function batchSelectionKey(batch) {
  return batch.id || "legacy:" + Number(batch.startYear || batch.admissionBatch);
}

export function resolveSelectedBatch(batches, key) {
  if (typeof key !== "string" || !key) return undefined;
  if (key.startsWith("legacy:")) {
    const year = Number(key.slice("legacy:".length));
    return batches.find(batch => Number(batch.startYear || batch.admissionBatch) === year);
  }
  return batches.find(batch => batch.id === key);
}

export async function saveClassInBatch(execute, { departmentId, batch, values }, onRegistered = () => {}) {
  if (!batch) throw new Error("Choose a valid batch.");
  let batchId = batch.id;
  let registered = false;
  let created = false;
  if (batch.legacy && !batchId) {
    if (!String(values.className || "").trim()) throw new Error("Enter a class name.");
    const startYear = Number(batch.startYear || batch.admissionBatch);
    const payload = batchSavePayload(departmentId, { startYear, endYear: values.endYear });

    function verify(saved) {
      return saved?.id && !saved.legacy && saved.departmentId === departmentId &&
        Number(saved.startYear || saved.admissionBatch) === startYear;
    }
    async function lookup() {
      const result = await execute("admin.batches.list", { departmentId }, true);
      if (!Array.isArray(result?.batches)) throw new Error("Could not verify the current batch catalogue.");
      return result.batches.find(row => verify(row));
    }

    // Another admin may have registered the inferred cohort since this page
    // loaded. Never create until the current persisted catalogue is checked.
    let saved = await lookup();
    if (!saved) {
      try {
        const result = await execute("admin.batches.save", payload, true);
        saved = result?.batch;
        if (!verify(saved)) throw new Error("Batch registration could not be confirmed. Refresh before trying again.");
        created = true;
      } catch (error) {
        // A concurrent insert can win after our lookup. Recheck the unique
        // cohort, rather than retrying the parent creation.
        saved = await lookup();
        if (!saved) throw error;
      }
    }
    if (saved.isActive !== true) throw new Error("This batch is inactive. Refresh the Classes page.");
    batchId = saved.id;
    registered = true;
    onRegistered(saved);
    if (!created && batchLabel(saved) !== String(payload.startYear) + "-" + String(payload.endYear)) {
      const conflict = new Error("This batch has already been registered with academic years " + batchLabel(saved) + ". Review the saved batch before adding the class.");
      conflict.batchRegistered = true;
      throw conflict;
    }
  }
  if (!batchId) throw new Error("Select a registered batch.");
  try {
    return await execute("admin.batchClasses.save", classSavePayload(batchId, values), true);
  } catch (error) {
    if (registered) {
      const partial = new Error((created ? "Batch registered successfully" : "Batch is already registered") + ", but the class was not saved. " + error.message);
      partial.batchRegistered = true;
      throw partial;
    }
    throw error;
  }
}
