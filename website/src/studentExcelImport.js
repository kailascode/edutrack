import { batchLabel } from "./adminBatchHierarchy.js";
import * as XLSX from "xlsx";

function normalizeHeader(value) {
  return String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]/g, "");
}

function getCell(row, aliases) {
  const normalized = {};

  Object.entries(row).forEach(([key, value]) => {
    normalized[normalizeHeader(key)] = value;
  });

  for (const alias of aliases) {
    const key = normalizeHeader(alias);

    if (
      normalized[key] !== undefined &&
      normalized[key] !== null &&
      String(normalized[key]).trim() !== ""
    ) {
      return String(normalized[key]).trim();
    }
  }

  return "";
}

function matchDepartment(value, departments) {
  const search = String(value || "").trim().toLowerCase();

  if (!search) return null;

  return departments.find(department =>
    String(department.code || "").trim().toLowerCase() === search ||
    String(department.name || "").trim().toLowerCase() === search
  ) || null;
}

export function readStudentWorkbook(buffer, classScope, departments, students) {
      const workbook = XLSX.read(buffer, { type: "array" });
      const firstSheet = workbook.SheetNames[0];

      if (!firstSheet) {
        throw new Error("The selected Excel file does not contain a worksheet.");
      }


      const worksheet = workbook.Sheets[firstSheet];

      const data = XLSX.utils.sheet_to_json(worksheet, {
        defval: "",
        raw: false
      });

      if (!data.length) {
        throw new Error("No student records were found in the first worksheet.");
      }

      const existingIds = new Set(
        students.map(student =>
          String(student.roll || "").trim().toLowerCase()
        )
      );

      const uploadedIds = new Map();

      data.forEach(record => {
        const roll = getCell(record, [
          "Student ID",
          "Student Id",
          "Roll Number",
          "Roll No",
          "Roll",
          "University ID",
          "Admission Number"
        ]).toLowerCase();

        if (roll) {
          uploadedIds.set(roll, (uploadedIds.get(roll) || 0) + 1);
        }
      });

      const processed = data.map((record, index) => {
        const name = getCell(record, [
          "Student Name",
          "Name",
          "Full Name"
        ]);

        const roll = getCell(record, [
          "Student ID",
          "Student Id",
          "Roll Number",
          "Roll No",
          "Roll",
          "University ID",
          "Admission Number"
        ]);

        const email = getCell(record, [
          "Email",
          "Email Address",
          "Student Email"
        ]);

        const phone = getCell(record, [
          "Phone",
          "Phone Number",
          "Mobile",
          "Mobile Number",
          "Contact Number"
        ]);

        const parentPhone = getCell(record, [
          "Parent Phone",
          "Parent Mobile",
          "Guardian Phone",
          "Parent Contact"
        ]);

        const departmentValue = getCell(record, [
          "Department Code",
          "Department",
          "Department Name",
          "Dept",
          "Dept Code"
        ]);

        const batchValue = getCell(record, [
          "Batch",
          "Admission Batch",
          "Admission Year",
          "Joining Year",
          "Academic Batch"
        ]);

        const suppliedDepartment = matchDepartment(departmentValue, departments);
        const department = classScope.department;
        const batch = classScope.batchLabel;
        const errors = [];
        const classValue = getCell(record, ["Class", "Class Name", "Class Code", "Section"]);

        if (!name) errors.push("Missing student name");
        if (!roll) errors.push("Missing Student ID");
        if (!email) errors.push("Missing email");
        if (!phone) errors.push("Missing phone number");

        if (departmentValue && suppliedDepartment?.id !== department.id) {
          errors.push("Department does not match selected class");
        }
        const suppliedYear = Number(String(batchValue).match(/^\d{4}/)?.[0]);
        if (batchValue && suppliedYear !== classScope.startYear) {
          errors.push("Admission year does not match selected class");
        }
        if (classValue && ![classScope.className, classScope.classCode].some(value =>
          String(value || "").trim().toLowerCase() === classValue.trim().toLowerCase()
        )) errors.push("Class does not match selected class");
        const normalizedRoll = roll.toLowerCase();

        const duplicate = Boolean(
          normalizedRoll &&
          (
            existingIds.has(normalizedRoll) ||
            uploadedIds.get(normalizedRoll) > 1
          )
        );

        return {
          rowNumber: index + 2,
          name,
          roll,
          email,
          phone,
          parentPhone,
          department: department?.code || "",
          departmentName: department?.name || departmentValue,
          batch,
          errors,
          duplicate
        };
      });

      return { sheetName: firstSheet, rows: processed };
}

export function resolveExcelImportScope(departments, batches, classes, departmentId, batchId, classId) {
  const department = departments.find(row => row.id === departmentId && row.is_active === true);
  const batch = batches.find(row => row.id === batchId && row.departmentId === departmentId && row.isActive === true && !row.legacy);
  const selected = classes.find(row => row.id === classId && row.batchId === batchId && row.departmentId === departmentId && row.isActive === true && !row.legacy);
  if (!department || !batch || !selected) return null;
  const startYear = Number(batch.startYear || batch.admissionBatch);
  if (!Number.isInteger(startYear)) return null;
  return {
    classId: selected.id, className: selected.className, classCode: selected.classCode,
    batchId: batch.id, batchLabel: batchLabel(batch), startYear, department,
    isActive: true, legacy: false,
  };
}
