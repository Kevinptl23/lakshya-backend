/** Total, maximum and percentage over the subjects that have marks (absent counts as 0). */
export function computeTotals(subjects) {
  const scored = subjects.filter((s) => s.maxMarks !== undefined && s.maxMarks !== null);
  if (!scored.length) return { total: undefined, max: undefined, percentage: undefined };
  const total = scored.reduce((sum, s) => sum + (s.marks ?? 0), 0);
  const max = scored.reduce((sum, s) => sum + s.maxMarks, 0);
  return { total, max, percentage: max ? Math.round((total / max) * 10000) / 100 : undefined };
}
