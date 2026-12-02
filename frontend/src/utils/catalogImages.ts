const catalogImagesByProductId: Readonly<Record<string, string>> = {
  p1: '/catalog/p1.webp',
  p2: '/catalog/p2.webp',
  p3: '/catalog/p3.webp',
  p4: '/catalog/p4.webp',
  p5: '/catalog/p5.webp',
  p6: '/catalog/p6.webp',
  p7: '/catalog/p7.webp',
  p8: '/catalog/p8.jpg',
  p9: '/catalog/p9.jpg',
  p10: '/catalog/p10.webp',
  p11: '/catalog/p11.webp',
  p12: '/catalog/p12.jpg',
  p13: '/catalog/p13.jpg',
};

export const DEFAULT_PRODUCT_IMAGE = '/catalog/p1.webp';

const COVER_IMAGE_IDS = new Set(['p8', 'p9', 'p11', 'p12', 'p13']);

export function getCatalogImageUrl(productId: string): string | undefined {
  return catalogImagesByProductId[productId];
}

export function getProductImages(imageUrl?: string, additionalImageUrls?: string[]): string[] {
  const list = [imageUrl, ...(Array.isArray(additionalImageUrls) ? additionalImageUrls : [])]
    .map((u) => (typeof u === 'string' ? u.trim() : ''))
    .filter(Boolean);
  return Array.from(new Set(list));
}

export function getProductImageClass(productId: string, url: string): string {
  if (
    COVER_IMAGE_IDS.has(productId) ||
    url === '/catalog/p10-3.jpg' ||
    url.startsWith('data:') ||
    url.startsWith('http')
  ) {
    return 'catalog-image-cover';
  }
  if (/\/p\d+-[23]\.jpg$/i.test(url)) {
    return 'catalog-image-detail';
  }
  return 'catalog-image-static';
}
