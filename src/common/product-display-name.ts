/**
 * Product display name is the commodity name.
 * Stored product.name is legacy and must not drive UI/API labels.
 */

import { isRawSkuId } from './display-label';

export type ProductLike = {
  name?: string | null;
  commodity?: { name?: string | null } | string | null;
} | null;

export function resolveProductDisplayName(
  product?: ProductLike,
  fallback = '',
): string {
  const commodity =
    product?.commodity && typeof product.commodity === 'object'
      ? product.commodity
      : null;
  const fromCommodity =
    typeof commodity?.name === 'string' ? commodity.name.trim() : '';
  if (fromCommodity) return fromCommodity;

  const fromProduct =
    typeof product?.name === 'string' ? product.name.trim() : '';
  if (fromProduct && !isRawSkuId(fromProduct)) return fromProduct;

  const safeFallback =
    typeof fallback === 'string' ? fallback.trim() : '';
  if (safeFallback && !isRawSkuId(safeFallback)) return safeFallback;

  return '';
}

/** Rewrite product.name from populated commodity (mutates plain objects). */
export function applyCommodityAsProductName<T extends Record<string, any>>(
  product: T | null | undefined,
): T | null | undefined {
  if (!product || typeof product !== 'object') return product;
  const displayName = resolveProductDisplayName(
    product as ProductLike,
    typeof product.name === 'string' ? product.name : '',
  );
  if (displayName) {
    (product as Record<string, unknown>).name = displayName;
  }
  return product;
}

export const PRODUCT_ID_DISPLAY_POPULATE = {
  path: 'productId' as const,
  select:
    'name category commodity qualityType packagingUnit images lowestTradeableUnit',
  populate: { path: 'commodity' as const, select: 'name' },
};
