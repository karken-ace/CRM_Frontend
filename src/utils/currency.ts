/**
 * Format a numeric amount using the ad account's billing currency.
 *
 * Meta returns `spend` and `action_values` in the ad account's currency
 * (`/act_<id>?fields=currency`). We surface that currency on the hierarchical
 * campaigns response and use it here so the UI never lies about units.
 */
export function formatCurrency(
  value: number,
  currency: string | null | undefined,
  opts: { fractionDigits?: number; locale?: string } = {},
): string {
  const safe = Number.isFinite(value) ? value : 0;
  const code = (currency || 'USD').toUpperCase();
  const { fractionDigits, locale = 'en-US' } = opts;

  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      ...(fractionDigits !== undefined
        ? { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits }
        : {}),
    }).format(safe);
  } catch {
    // Unknown currency code — fall back to plain number with the code suffix.
    const formatted = fractionDigits !== undefined
      ? safe.toFixed(fractionDigits)
      : safe.toLocaleString(locale);
    return `${formatted} ${code}`;
  }
}
