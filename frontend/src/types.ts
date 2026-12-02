export type Category =
  | 'Mountain'
  | 'Road'
  | 'Electric'
  | 'Urban'
  | 'Components'
  | 'Clothing'
  | 'Accessories'
  | string;

export type UserRole = 'customer' | 'admin';
export type AccountStatus = 'pending' | 'active' | 'inactive';
export type OrderStatus = 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
export type PaymentMethodCode = 'TARJETA' | 'PSE' | 'TRANSFERENCIA';
export type PaymentStatus = 'Pendiente' | 'Aprobado' | 'Rechazado';
export type PromoType = 'percentage' | 'special_price';

export interface Product {
  id: string;
  name: string;
  brand: string;
  category: Category;
  price: number;
  normalPrice?: number;
  originalPrice?: number;
  promoType?: PromoType | null;
  discountPercent?: number;
  specialPrice?: number;
  promoStartDate?: string;
  promoEndDate?: string;
  description: string;
  material: string;
  specs: Record<string, string>;
  imageUrl: string;
  additionalImageUrls?: string[];
  stock: number;
  stockMinimo: number;
  active: boolean;
  sold: number;
  rating: number;
  reviews: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface ReviewMedia {
  type: 'image' | 'video';
  dataUrl: string;
  name: string;
}

export interface ProductReview {
  id: string;
  productId: string;
  userId: string;
  userName: string;
  rating: number;
  comment: string;
  media: ReviewMedia[];
  createdAt: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
  savedUnitPrice?: number;
}

export interface User {
  id: string;
  name: string;
  document: string;
  email: string;
  role: UserRole;
  active: boolean;
  accountStatus: AccountStatus;
  createdAt: string;
  lastAccessAt?: string;
  orders: number;
  totalSpent: number;
}

export interface OrderShipping {
  name?: string;
  email?: string;
  phone?: string;
  city?: string;
  neighborhood?: string;
  address?: string;
  notes?: string;
}

export interface Order {
  id: string;
  userId: string;
  userName?: string;
  items: { productId?: string; name: string; quantity: number; price: number }[];
  subtotal?: number;
  shippingCost?: number;
  total: number;
  status: OrderStatus;
  date: string;
  createdAt?: string;
  paymentMethod: string;
  paymentStatus?: PaymentStatus;
  transactionCode?: string;
  paidAt?: string;
  shipping?: OrderShipping;
}

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  message: string;
  createdAt: string;
}

export type View =
  | 'catalog'
  | 'product-detail'
  | 'cart'
  | 'checkout'
  | 'order-confirm'
  | 'login'
  | 'register'
  | 'forgot-password'
  | 'reset-password'
  | 'account'
  | 'admin-dashboard'
  | 'admin-products'
  | 'admin-users';
