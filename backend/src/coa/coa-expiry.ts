export function isCoaExpired(expiryDate: Date | null, now = new Date()) {
  if (!expiryDate) return false;

  // COA remains valid through the end of its expiry calendar day.
  return expiryDate.toISOString().slice(0, 10) < now.toISOString().slice(0, 10);
}
