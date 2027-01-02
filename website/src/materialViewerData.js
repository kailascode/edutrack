// The server supplies the current eligible class roster, not historic access logs.
// Reject incomplete/malformed/duplicate rows rather than reporting false counts.
export function materialViewerGroups(result) {
  if (!Array.isArray(result?.viewers) || !Array.isArray(result?.notViewed)) {
    throw new Error("The material-open roster was not confirmed. Try again.");
  }
  const seen = new Set();
  const base = row => {
    if (typeof row?.studentId !== "string" || !row.studentId ||
        typeof row.fullName !== "string" || !row.fullName.trim() ||
        typeof row.rollNumber !== "string" || !row.rollNumber.trim() ||
        seen.has(row.studentId)) {
      throw new Error("The material-open roster was not confirmed. Try again.");
    }
    seen.add(row.studentId);
    return { studentId:row.studentId, fullName:row.fullName, rollNumber:row.rollNumber };
  };
  const viewers = result.viewers.map(row => {
    const item = base(row);
    const first = Date.parse(row.firstOpenedAt);
    const last = Date.parse(row.lastOpenedAt);
    if (typeof row.firstOpenedAt !== "string" || typeof row.lastOpenedAt !== "string" ||
        !Number.isFinite(first) || !Number.isFinite(last) || last < first) {
      throw new Error("The material-open roster was not confirmed. Try again.");
    }
    return { ...item, firstOpenedAt:row.firstOpenedAt, lastOpenedAt:row.lastOpenedAt };
  });
  const notViewed = result.notViewed.map(base);
  return {viewers,notViewed};
}
