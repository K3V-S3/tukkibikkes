import type { CartItem, Product } from '../types';

export const GUEST_CART_STORAGE_KEY = 'tuki-guest-cart-v1';

interface StoredCartLine {
  productId: string;
  quantity: number;
  unitPrice?: number;
}

function normalizeLines(value: unknown): StoredCartLine[] {
  let parsed = value;
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value); } catch { return []; }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((item): StoredCartLine[] => {
    if (!item || typeof item !== 'object') return [];
    const row = item as { productId?: unknown; quantity?: unknown; unitPrice?: unknown };
    if (typeof row.productId !== 'string' || !row.productId || !Number.isInteger(row.quantity) || Number(row.quantity) < 1) return [];
    return [{
      productId: row.productId.slice(0, 50),
      quantity: Math.min(20, Number(row.quantity)),
      unitPrice: typeof row.unitPrice === 'number' && row.unitPrice > 0 ? row.unitPrice : undefined,
    }];
  });
}

function currentProducts(products: Product[]) {
  const safeProducts = Array.isArray(products) ? products : [];
  return new Map(safeProducts.filter(product => product && product.active && product.stock > 0).map(product => [product.id, product]));
}

export function restoreGuestCart(products: Product[], stored: unknown): CartItem[] {
  const available = currentProducts(products);
  const quantities = new Map<string, number>();
  for (const line of normalizeLines(stored)) {
    const product = available.get(line.productId);
    if (!product) continue;
    quantities.set(product.id, Math.min(product.stock, 20, (quantities.get(product.id) ?? 0) + line.quantity));
  }
  return [...quantities].flatMap(([productId, quantity]) => {
    const product = available.get(productId);
    return product ? [{ product, quantity, savedUnitPrice: product.price }] : [];
  });
}

export interface CartReconciliationResult {
  cart: CartItem[];
  alerts: string[];
}

export function mergeGuestAndServerCart(
  products: Product[],
  serverCart: CartItem[],
  guestCart: CartItem[],
): CartItem[] {
  return reconcileCartWithAlerts(products, serverCart, guestCart).cart;
}

export function reconcileCartWithAlerts(
  products: Product[],
  serverCart: CartItem[],
  guestCart: CartItem[],
): CartReconciliationResult {
  const allProducts = new Map((Array.isArray(products) ? products : []).filter(Boolean).map(p => [p.id, p]));
  const available = currentProducts(products);
  const quantities = new Map<string, number>();
  const savedPrices = new Map<string, number>();
  const alerts: string[] = [];

  const safeServerCart = Array.isArray(serverCart) ? serverCart : [];
  const safeGuestCart = Array.isArray(guestCart) ? guestCart : [];

  for (const item of safeServerCart) {
    const productId = item?.product?.id;
    if (!productId) continue;
    const rawProd = allProducts.get(productId);
    const product = available.get(productId);
    if (!product) {
      alerts.push(`${item.product.name || rawProd?.name || 'Un producto'} ya no está disponible o se agotó y fue retirado del carrito.`);
      continue;
    }
    const prevPrice = item.savedUnitPrice ?? item.product.price;
    if (typeof prevPrice === 'number' && prevPrice !== product.price) {
      savedPrices.set(product.id, prevPrice);
      alerts.push(`El precio de "${product.name}" se actualizó en tu carrito.`);
    }
    const requested = Math.max(1, Math.trunc(Number(item.quantity) || 1));
    const capped = Math.min(product.stock, 20, requested);
    if (capped < requested) {
      alerts.push(`La cantidad de "${product.name}" se ajustó a ${capped} por disponibilidad de inventario.`);
    }
    quantities.set(product.id, capped);
  }

  for (const item of safeGuestCart) {
    const productId = item?.product?.id;
    if (!productId) continue;
    const product = available.get(productId);
    if (!product) continue;
    quantities.set(product.id, Math.min(product.stock, 20, (quantities.get(product.id) ?? 0) + (Number(item.quantity) || 0)));
  }

  const cart = [...quantities].flatMap(([productId, quantity]) => {
    const product = available.get(productId);
    return product && quantity > 0
      ? [{ product, quantity, savedUnitPrice: savedPrices.get(product.id) ?? product.price }]
      : [];
  });

  return { cart, alerts };
}

export function serializeGuestCart(cart: CartItem[]) {
  const safeCart = Array.isArray(cart) ? cart : [];
  return JSON.stringify(
    safeCart
      .filter(item => item?.product?.id)
      .map(({ product, quantity }) => ({ productId: product.id, quantity, unitPrice: product.price })),
  );
}
