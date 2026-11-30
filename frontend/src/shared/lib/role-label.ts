export function accountRoleLabelFromRaw(roleNameRaw?: string | null): string | null {
  const normalized = roleNameRaw?.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized.includes("cashier") || normalized.includes("thu ngân")) return "Thu ngân";
  if (normalized.includes("barista") || normalized.includes("pha chế")) return "Pha chế";
  return null;
}
