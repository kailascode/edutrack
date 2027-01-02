export const MANAGED_LIST_BATCH_LIMIT = 100;

export function canManageListItem(item, readOnly = false) {
  return !readOnly && item?.canManage !== false && item?.publisherRole !== "admin" &&
    typeof item?.id === "string" && item.id.length > 0;
}

// Visible selection only: never send stale, hidden, duplicate or read-only IDs.
export function visibleManagedSelection(selected, rows, readOnly = false, max = Infinity) {
  const allowed = new Set(rows.filter(row => canManageListItem(row, readOnly)).map(row => row.id));
  return [...new Set(selected)].filter(id => allowed.has(id)).slice(0, max);
}

export function staffNoticeInfo(row) {
  const publisherRole = row.publisherRole === "admin" ? "admin" : "staff";
  const audienceLabel = ({ all: "Everyone", staff: "Staff", students: "Students", department: "Department", class: "Class" })[row.audience] || "";
  return {
    publisherRole,
    canManage: publisherRole !== "admin" && row.canManage !== false,
    classId: row.class_id,
    audienceLabel,
  };
}
