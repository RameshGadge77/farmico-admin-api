/**
 * Hide machine SKU ids (e.g. SKU-abc123-…) from user-facing labels/messages.
 */

const MONGO_ID_RE = /^[a-f\d]{24}$/i;

export function isRawSkuId(value?: string | null): boolean {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  if (!text) return false;
  return /^sku/i.test(text);
}

export function isHiddenIdLabel(value?: string | null): boolean {
  if (typeof value !== 'string') return true;
  const text = value.trim();
  if (!text) return true;
  if (MONGO_ID_RE.test(text)) return true;
  return isRawSkuId(text);
}

export function pickDisplayLabel(
  ...candidates: Array<string | null | undefined>
): string | null {
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const text = candidate.trim();
    if (!text || isHiddenIdLabel(text)) continue;
    return text;
  }
  return null;
}
