import type { Product } from '../types';

export function isPromotionActive(product: Product, today = new Date().toISOString().slice(0, 10)): boolean {
  if (!product.active || !product.promoType) return false;
  if (product.promoStartDate && today < product.promoStartDate) return false;
  if (product.promoEndDate && today > product.promoEndDate) return false;
  if (product.promoType === 'percentage') {
    return typeof product.discountPercent === 'number' && product.discountPercent > 0 && product.discountPercent < 100;
  }
  if (product.promoType === 'special_price') {
    const base = product.normalPrice ?? product.originalPrice ?? product.price;
    return typeof product.specialPrice === 'number' && product.specialPrice > 0 && product.specialPrice < base;
  }
  return false;
}

export function resolveProductPricing(product: Product, today = new Date().toISOString().slice(0, 10)): Product {
  const basePrice = Math.round(product.normalPrice ?? product.originalPrice ?? product.price);
  if (isPromotionActive(product, today)) {
    let promoPrice = basePrice;
    if (product.promoType === 'percentage' && product.discountPercent) {
      promoPrice = Math.max(1, Math.round(basePrice * (1 - product.discountPercent / 100)));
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

  // Fallback for seeded discounts without date window if originalPrice > price and no explicit expired dates
  if (
    !product.promoType &&
    typeof product.originalPrice === 'number' &&
    product.originalPrice > product.price
  ) {
    return {
      ...product,
      normalPrice: product.originalPrice,
    };
  }

  return {
    ...product,
    normalPrice: basePrice,
    originalPrice: undefined,
    price: basePrice,
  };
}
