import type { Product } from '../types';

export function isPromotionActive(
  product: Product,
  today = new Date().toISOString().slice(0, 10),
): boolean {
  if (!product || !product.active || !product.promoType) return false;

  const startDate = typeof product.promoStartDate === 'string' ? product.promoStartDate.trim() : '';
  const endDate = typeof product.promoEndDate === 'string' ? product.promoEndDate.trim() : '';

  if (startDate && today < startDate) return false;
  if (endDate && today > endDate) return false;

  if (product.promoType === 'percentage') {
    return (
      typeof product.discountPercent === 'number' &&
      product.discountPercent > 0 &&
      product.discountPercent < 100
    );
  }

  if (product.promoType === 'special_price') {
    const base = Math.round(
      product.normalPrice ?? product.originalPrice ?? product.price ?? 0,
    );
    return (
      typeof product.specialPrice === 'number' &&
      product.specialPrice > 0 &&
      product.specialPrice < base
    );
  }

  return false;
}

export function resolveProductPricing(
  product: Product,
  today = new Date().toISOString().slice(0, 10),
): Product {
  if (!product) return product;

  const basePrice = Math.round(
    product.normalPrice ?? product.originalPrice ?? product.price ?? 0,
  );

  if (isPromotionActive(product, today)) {
    let promoPrice = basePrice;
    if (product.promoType === 'percentage' && product.discountPercent) {
      promoPrice = Math.max(
        1,
        Math.round(basePrice * (1 - product.discountPercent / 100)),
      );
    } else if (product.promoType === 'special_price' && product.specialPrice) {
      promoPrice = Math.max(1, Math.round(product.specialPrice));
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
