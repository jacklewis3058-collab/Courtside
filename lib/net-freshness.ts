export function netReleaseIsCurrent(updated: string | undefined, referenceDate: string | Date) {
  if (!updated) return false;
  const match = updated.match(/([A-Z][a-z]{2}\.?\s+\d{1,2}\s+\d{4})/);
  if (!match) return false;
  const releasedAt = new Date(match[1].replace('.', ''));
  const reference = typeof referenceDate === 'string' ? new Date(`${referenceDate}T12:00:00Z`) : referenceDate;
  if (Number.isNaN(releasedAt.getTime()) || Number.isNaN(reference.getTime())) return false;
  const seasonStartYear = reference.getUTCMonth() >= 6 ? reference.getUTCFullYear() : reference.getUTCFullYear() - 1;
  return releasedAt >= new Date(Date.UTC(seasonStartYear, 6, 1));
}
