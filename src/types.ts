export type Language = 'bn' | 'en';

export interface ProductImage {
  url: string;
  colorName: string;
  colorNameBn: string;
  colorHex: string;
}

export interface Product {
  id: string;
  slug: string;
  nameEn: string;
  nameBn: string;
  descEn: string;
  descBn: string;
  categoryId: string;
  categoryNameEn?: string;
  categoryNameBn?: string;
  sku?: string;
  regularPrice: number;
  salePrice: number;
  wholesalePrice?: number;
  minWholesaleQty?: number;
  discountPercent?: number;
  stock: number;
  lowStockThreshold?: number;
  sizes: string[];
  colors: string[];
  images: ProductImage[];
  youtubeUrl?: string;
  sections: string[];
  active: boolean;
  rating?: number;
  reviewCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductPrivate {
  productId: string;
  costPrice: number;
  supplierNote?: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  nameEn: string;
  nameBn: string;
  slug: string;
  image?: string;
  order: number;
  active: boolean;
  updatedAt: string;
}

export interface Banner {
  id: string;
  titleEn: string;
  titleBn: string;
  subtitleEn?: string;
  subtitleBn?: string;
  ctaEn?: string;
  ctaBn?: string;
  targetCategory?: string;
  image: string;
  order: number;
  active: boolean;
  updatedAt: string;
}

export interface SectionToggles {
  heroBanner: boolean;
  categories: boolean;
  mensFashion: boolean;
  womensFashion: boolean;
  newArrivals: boolean;
  bestSellers: boolean;
  specialCollection: boolean;
  featured: boolean;
  trending: boolean;
  discountDeals: boolean;
  youMayLike: boolean;
  reviews: boolean;
  socialPosts: boolean;
  newsletter: boolean;
}

export interface ShippingConfig {
  dhakaInsideCharge: number;
  dhakaOutsideCharge: number;
  freeDeliveryThreshold: number;
  customDistrictCharges: Record<string, number>;
  workerUrl: string;
  autoDispatch: boolean;
  courierName: string;
}

export interface PaymentMethodConfig {
  enabled: boolean;
  accountNumber?: string;
  accountType?: string;
  instructionEn: string;
  instructionBn: string;
}

export interface PaymentsConfig {
  cod: PaymentMethodConfig;
  bkash: PaymentMethodConfig;
  nagad: PaymentMethodConfig;
  rocket: PaymentMethodConfig;
  bank: PaymentMethodConfig;
}

export interface SocialConfig {
  whatsapp: string;
  facebook: string;
  tiktok: string;
  instagram: string;
  youtube: string;
  phone: string;
  email: string;
  addressEn: string;
  addressBn: string;
}

export interface StoreConfig {
  brandName: string;
  logoUrl: string;
  faviconUrl?: string;
  primaryColor: string;
  accentColor: string;
  announcementEn: string;
  announcementBn: string;
  announcementActive: boolean;
  defaultLanguage: Language;
  minOrderAmount: number;
  catalogVersion: number;
  sections: SectionToggles;
  shipping: ShippingConfig;
  payments: PaymentsConfig;
  social: SocialConfig;
  updatedAt: string;
}

export interface Coupon {
  code: string;
  type: 'percentage' | 'fixed' | 'free_delivery';
  value: number;
  minOrderAmount?: number;
  maxDiscount?: number;
  active: boolean;
  expiresAt?: string;
  usageCount?: number;
  updatedAt: string;
}

export interface OrderItem {
  productId: string;
  nameEn: string;
  nameBn: string;
  image: string;
  colorName: string;
  colorNameBn?: string;
  size: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
  isWholesale?: boolean;
}

export type OrderStatus = 'pending' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled';
export type PaymentMethod = 'cod' | 'bkash' | 'nagad' | 'rocket' | 'bank';

export interface Order {
  orderId: string;
  userId: string;
  isGuest: boolean;
  customerName: string;
  phone: string;
  email?: string;
  district: string;
  address: string;
  note?: string;
  items: OrderItem[];
  subtotal: number;
  deliveryCharge: number;
  discount: number;
  couponCode?: string;
  total: number;
  paymentMethod: PaymentMethod;
  trxId?: string;
  paymentVerified?: boolean;
  status: OrderStatus;
  consignmentId?: string;
  trackingCode?: string;
  courierStatus?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderTracking {
  orderId: string;
  status: OrderStatus;
  courierName?: string;
  trackingCode?: string;
  consignmentId?: string;
  courierStatus?: string;
  district: string;
  total: number;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface UserProfile {
  uid: string;
  displayName?: string;
  email: string;
  phone?: string;
  photoURL?: string;
  wishlist?: string[];
  orderCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerAddress {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  district: string;
  address: string;
  isDefault?: boolean;
  updatedAt: string;
}

export interface Review {
  id: string;
  productId: string;
  productName?: string;
  userId: string;
  authorName: string;
  rating: number;
  comment: string;
  approved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryLog {
  id: string;
  productId: string;
  productName?: string;
  delta: number;
  previousStock: number;
  newStock: number;
  reason: string;
  actorEmail?: string;
  createdAt: string;
}

export interface NewsletterSubscriber {
  id: string;
  email: string;
  language: Language;
  createdAt: string;
}

export interface SocialPost {
  id: string;
  platform: 'instagram' | 'facebook' | 'tiktok' | 'youtube';
  captionEn?: string;
  captionBn?: string;
  image: string;
  url: string;
  active: boolean;
  updatedAt: string;
}

export interface NewsletterCampaign {
  id: string;
  subject: string;
  body: string;
  recipientCount?: number;
  status: 'draft' | 'sent';
  createdAt: string;
}

export interface AdminUser {
  uid: string;
  email: string;
  displayName?: string;
  addedBy?: string;
  createdAt: string;
}

export interface CartItem {
  key: string; // productId::colorName::size
  productId: string;
  nameEn: string;
  nameBn: string;
  image: string;
  colorName: string;
  colorNameBn: string;
  size: string;
  qty: number;
  unitPrice: number;
  regularPrice: number;
  wholesalePrice?: number;
  minWholesaleQty?: number;
}
