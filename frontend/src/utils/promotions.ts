import type { Product } from '../types';

function getLocalDateISO(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isPromotionActive(
  product: Product,
  today = getLocalDateISO(),
): boolean {
  if (!product || !product.active || !product.promoType) return false;

  const startDate =
    typeof product.promoStartDate === 'string' ? product.promoStartDate.trim() : '';
  const endDate =
    typeof product.promoEndDate === 'string' ? product.promoEndDate.trim() : '';

  if (startDate && today < startDate) return false;
  if (endDate && today > endDate) return false;

  if (product.promoType === 'percentage') {
    const pct = Number(product.discountPercent);
    return Number.isFinite(pct) && pct > 0 && pct < 100;
  }

  if (product.promoType === 'special_price') {
    const base = Math.round(
      Number(product.normalPrice ?? product.originalPrice ?? product.price ?? 0),
    );
    const special = Number(product.specialPrice);
    return Number.isFinite(special) && special > 0 && special < base;
  }

  return false;
}

export function resolveProductPricing(
  product: Product,
  today = getLocalDateISO(),
): Product {
  if (!product) return product;

  const basePrice = Math.round(
    Number(product.normalPrice ?? product.originalPrice ?? product.price ?? 0),
  );

  if (isPromotionActive(product, today)) {
    let promoPrice = basePrice;
    const pct = Number(product.discountPercent);
    const special = Number(product.specialPrice);

    if (product.promoType === 'percentage' && Number.isFinite(pct) && pct > 0) {
      promoPrice = Math.max(1, Math.round(basePrice * (1 - pct / 100)));
    } else if (
      product.promoType === 'special_price' &&
      Number.isFinite(special) &&
      special > 0
    ) {
      promoPrice = Math.max(1, Math.round(special));
    }

    return {
      ...product,
      normalPrice: basePrice,
      originalPrice: promoPrice < basePrice ? basePrice : undefined,
      price: promoPrice,
    };
  }

  return {
    ...product,
    normalPrice: basePrice,
    originalPrice: undefined,
    price: basePrice,
  };
}
