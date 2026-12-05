import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  BarChart3,
  Boxes,
  Check,
  Copy,
  Download,
  Edit3,
  FolderTree,
  Image as ImageIcon,
  Layers,
  LayoutDashboard,
  Lock,
  Mail,
  Menu,
  MessageSquare,
  Package,
  Palette,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Settings,
  Share2,
  Shield,
  ShoppingCart,
  Tag,
  Trash2,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  DEFAULT_BANNERS,
  DEFAULT_CATEGORIES,
  DEFAULT_PRODUCTS,
  DEFAULT_REVIEWS,
  DEFAULT_SOCIAL_POSTS,
  DEFAULT_STORE_CONFIG,
} from '../data/defaultCatalog';
import { CatalogSnapshot, fetchFullCatalogFromFirestore, writeLocalCatalogCache } from '../lib/catalogSync';
import { db, handleFirestoreError, OperationType, sanitizeId, tsToIso } from '../lib/firebase';
import { formatBDT } from '../lib/i18n';
import {
  AdminUser,
  Banner,
  Category,
  Coupon,
  InventoryLog,
  NewsletterCampaign,
  NewsletterSubscriber,
  Order,
  OrderStatus,
  Product,
  ProductImage,
  ProductPrivate,
  Review,
  SocialPost,
  StoreConfig,
  UserProfile,
} from '../types';
import {
  AdminSecurityTab,
  BrandingTab,
  NewsletterTab,
  PaymentSettingsTab,
  ReportsCsvTab,
  ShippingSettingsTab,
  SocialMediaTab,
  WebsiteSettingsTab,
} from './AdminSecondaryTabs';
import { SafeImage } from './SafeImage';

type AdminTabId =
  | 'overview'
  | 'products'
  | 'add_product'
  | 'categories'
  | 'orders'
  | 'customers'
  | 'inventory'
  | 'coupons'
  | 'reviews'
  | 'banners'
  | 'branding'
  | 'website'
  | 'shipping'
  | 'payment'
  | 'social'
  | 'newsletter'
  | 'reports'
  | 'security';

const ADMIN_TABS: Array<{ id: AdminTabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: '1. Overview', icon: LayoutDashboard },
  { id: 'products', label: '2. Products', icon: Package },
  { id: 'add_product', label: '3. Add / Edit Product', icon: Plus },
  { id: 'categories', label: '4. Categories', icon: FolderTree },
  { id: 'orders', label: '5. Orders', icon: ShoppingCart },
  { id: 'customers', label: '6. Customers', icon: Users },
  { id: 'inventory', label: '7. Inventory', icon: Boxes },
  { id: 'coupons', label: '8. Coupons', icon: Tag },
  { id: 'reviews', label: '9. Reviews', icon: MessageSquare },
  { id: 'banners', label: '10. Banners', icon: ImageIcon },
  { id: 'branding', label: '11. Logo & Branding', icon: Palette },
  { id: 'website', label: '12. Website Settings', icon: Settings },
  { id: 'shipping', label: '13. Shipping Settings', icon: Truck },
  { id: 'payment', label: '14. Payment Settings', icon: Wallet },
  { id: 'social', label: '15. Social Media', icon: Share2 },
  { id: 'newsletter', label: '16. Newsletter', icon: Mail },
  { id: 'reports', label: '17. Reports & CSV', icon: BarChart3 },
  { id: 'security', label: '18. Admin Auth', icon: Shield },
];

const SECTION_KEYS = [
  'mens',
  'womens',
  'new_arrivals',
  'best_sellers',
  'special',
  'featured',
  'trending',
  'deals',
  'you_may_like',
];

interface AdminDashboardProps {
  open: boolean;
  user: User | null;
  isGoogleAdmin: boolean;
  snapshot: CatalogSnapshot;
  onClose: () => void;
  onSnapshotUpdated: (next: CatalogSnapshot) => void;
  onGoogleAdminSignIn: () => Promise<void>;
}

const ADMIN_TOKEN_KEY = 'cr7_admin_token_v1';
const ADMIN_TAB_KEY = 'cr7_admin_active_tab_v1';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  open,
  user,
  isGoogleAdmin,
  snapshot,
  onClose,
  onSnapshotUpdated,
  onGoogleAdminSignIn,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTabId>(() => {
    try {
      const saved = localStorage.getItem(ADMIN_TAB_KEY) as AdminTabId | null;
      if (saved && ADMIN_TABS.some((t) => t.id === saved)) return saved;
    } catch {
      // ignore
    }
    return 'overview';
  });
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Persistent server admin session token restored across page refresh
  const [serverToken, setServerToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem(ADMIN_TOKEN_KEY);
    } catch {
      return null;
    }
  });
  const [checkingSession, setCheckingSession] = useState(false);
  const [authMode, setAuthMode] = useState<'loading' | 'env' | 'claimed' | 'unclaimed'>('loading');
  const [hasServerSteadfastKeys, setHasServerSteadfastKeys] = useState(false);
  const [passInput, setPassInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const persistServerToken = (token: string | null) => {
    setServerToken(token);
    try {
      if (token) {
        localStorage.setItem(ADMIN_TOKEN_KEY, token);
      } else {
        localStorage.removeItem(ADMIN_TOKEN_KEY);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(ADMIN_TAB_KEY, activeTab);
    } catch {
      // ignore
    }
  }, [activeTab]);

  // Admin live data
  const [orders, setOrders] = useState<Order[]>([]);
  const [customers, setCustomers] = useState<UserProfile[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [allReviews, setAllReviews] = useState<Review[]>(snapshot.reviews);
  const [inventoryLogs, setInventoryLogs] = useState<InventoryLog[]>([]);
  const [subscribers, setSubscribers] = useState<NewsletterSubscriber[]>([]);
  const [campaigns, setCampaigns] = useState<NewsletterCampaign[]>([]);
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [costMap, setCostMap] = useState<Record<string, ProductPrivate>>({});
  const [loadingAdminData, setLoadingAdminData] = useState(false);
  const [firestoreInitialized, setFirestoreInitialized] = useState<boolean | null>(null);
  const [toastMsg, setToastMsg] = useState('');
  const [saving, setSaving] = useState(false);

  // Products tab
  const [productSearch, setProductSearch] = useState('');
  const [newPhotoUrl, setNewPhotoUrl] = useState('');

  const guessColorHex = (name: string, idx = 0): string => {
    const s = String(name || '').toLowerCase();
    if (s.includes('black') || s.includes('কালো') || s.includes('obsidian') || s.includes('charcoal')) return '#111827';
    if (s.includes('white') || s.includes('সাদা') || s.includes('ivory') || s.includes('cream')) return '#F3F4F6';
    if (s.includes('maroon') || s.includes('মেরুন')) return '#7F1D1D';
    if (s.includes('red') || s.includes('লাল') || s.includes('crimson')) return '#DC2626';
    if (s.includes('navy') || s.includes('নেভি')) return '#1E3A8A';
    if (s.includes('blue') || s.includes('নীল')) return '#2563EB';
    if (s.includes('green') || s.includes('সবুজ')) return '#059669';
    if (s.includes('yellow') || s.includes('হলুদ') || s.includes('gold')) return '#EAB308';
    if (s.includes('orange') || s.includes('কমলা')) return '#EA580C';
    if (s.includes('pink') || s.includes('গোলাপী') || s.includes('গোলাপি')) return '#EC4899';
    if (s.includes('purple') || s.includes('বেগুনি')) return '#7C3AED';
    if (s.includes('gray') || s.includes('grey') || s.includes('ash') || s.includes('অ্যাশ') || s.includes('ধূসর')) return '#6B7280';
    if (s.includes('brown') || s.includes('বাদামী')) return '#78350F';
    const palette = ['#111827', '#C81E1E', '#1D4ED8', '#047857', '#7C3AED', '#D97706'];
    return palette[idx % palette.length];
  };

  // Add/Edit Product form
  const emptyProductForm = (): {
    id: string;
    isNew: boolean;
    nameEn: string;
    nameBn: string;
    descEn: string;
    descBn: string;
    categoryId: string;
    sku: string;
    regularPrice: number | '';
    salePrice: number | '';
    wholesalePrice: number | '';
    minWholesaleQty: number | '';
    costPrice: number | '';
    discountPercent: number | '';
    stock: number | '';
    lowStockThreshold: number | '';
    sizesText: string;
    colorsText: string;
    youtubeUrl: string;
    sections: string[];
    active: boolean;
    images: ProductImage[];
  } => ({
    id: '',
    isNew: true,
    nameEn: '',
    nameBn: '',
    descEn: '',
    descBn: '',
    categoryId: '',
    sku: '',
    regularPrice: '',
    salePrice: '',
    wholesalePrice: '',
    minWholesaleQty: '',
    costPrice: '',
    discountPercent: '',
    stock: '',
    lowStockThreshold: '',
    sizesText: '',
    colorsText: '',
    youtubeUrl: '',
    sections: [],
    active: true,
    images: [],
  });
  const [prodForm, setProdForm] = useState(emptyProductForm);

  // Categories form
  const [catNameEn, setCatNameEn] = useState('');
  const [catNameBn, setCatNameBn] = useState('');
  const [catImage, setCatImage] = useState('/src/assets/images/hero_flagship_sportswear_1796458588908.jpg');
  const [catOrder, setCatOrder] = useState(1);

  // Orders filter + Invoice modal
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null);
  const [steadfastBusyId, setSteadfastBusyId] = useState<string | null>(null);

  // Coupons form
  const [cpCode, setCpCode] = useState('');
  const [cpType, setCpType] = useState<Coupon['type']>('percentage');
  const [cpValue, setCpValue] = useState(10);
  const [cpMin, setCpMin] = useState(500);
  const [cpMax, setCpMax] = useState(300);

  // Banners form
  const [banTitleEn, setBanTitleEn] = useState('');
  const [banTitleBn, setBanTitleBn] = useState('');
  const [banSubBn, setBanSubBn] = useState('');
  const [banImage, setBanImage] = useState('/src/assets/images/hero_flagship_sportswear_1796458588908.jpg');
  const [banCat, setBanCat] = useState('all');

  const notify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3500);
  };

  // Check server auth status, restore persisted session, & exchange Google admin token if signed in
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const storedToken = (() => {
      try {
        return localStorage.getItem(ADMIN_TOKEN_KEY);
      } catch {
        return null;
      }
    })();

    if (!storedToken) {
      setCheckingSession(true);
    }

    void (async () => {
      try {
        const statusPromise = fetch('/api/admin/auth-status');
        const sessionHeaders: Record<string, string> = { 'x-requested-with': 'CR7Admin' };
        if (storedToken) {
          sessionHeaders.Authorization = `Bearer ${storedToken}`;
        }
        const sessionPromise = fetch('/api/admin/session', { headers: sessionHeaders });

        const [statusRes, sessionRes] = await Promise.all([statusPromise, sessionPromise]);
        if (cancelled) return;

        if (statusRes.ok) {
          const data = (await statusRes.json()) as { mode: 'env' | 'claimed' | 'unclaimed'; hasServerSteadfastKeys: boolean };
          setAuthMode(data.mode);
          setHasServerSteadfastKeys(Boolean(data.hasServerSteadfastKeys));
        }

        if (sessionRes.ok) {
          const ct = sessionRes.headers.get('content-type') || '';
          if (ct.includes('application/json')) {
            const sData = (await sessionRes.json()) as { authenticated?: boolean; token?: string };
            if (sData.authenticated && sData.token) {
              persistServerToken(sData.token);
              setAuthMode('claimed');
            } else if (!isGoogleAdmin) {
              persistServerToken(null);
            }
          }
        }
      } catch {
        if (!cancelled) {
          setAuthMode((prev) => (prev === 'loading' ? 'unclaimed' : prev));
        }
      } finally {
        if (!cancelled) {
          setCheckingSession(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open]);

  const exchangeGoogleServerToken = async (): Promise<string | null> => {
    if (!user || !isGoogleAdmin) return null;
    if (serverToken) return serverToken;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/admin/google-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      if (res.ok) {
        const data = (await res.json()) as { token?: string };
        if (data.token) {
          persistServerToken(data.token);
          return data.token;
        }
      }
    } catch {
      // user can unlock via passcode
    }
    return null;
  };

  useEffect(() => {
    if (!open || !user || !isGoogleAdmin || serverToken) return;
    void exchangeGoogleServerToken();
  }, [open, user, isGoogleAdmin, serverToken]);

  const loadAdminFirestoreCollections = async () => {
    if (!isGoogleAdmin) return;
    setLoadingAdminData(true);
    try {
      const cfgCheck = await getDoc(doc(db, 'store_config', 'public'));
      setFirestoreInitialized(cfgCheck.exists());
      const [ordSnap, custSnap, cpSnap, revSnap, logSnap, subSnap, cmpSnap, admSnap, privSnap] = await Promise.all([
        getDocs(query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(100))),
        getDocs(query(collection(db, 'users'), limit(100))),
        getDocs(query(collection(db, 'coupons'), limit(50))),
        getDocs(query(collection(db, 'reviews'), limit(100))),
        getDocs(query(collection(db, 'inventory_logs'), orderBy('createdAt', 'desc'), limit(60))),
        getDocs(query(collection(db, 'newsletter'), limit(200))),
        getDocs(query(collection(db, 'newsletter_campaigns'), orderBy('createdAt', 'desc'), limit(30))),
        getDocs(query(collection(db, 'admins'), limit(30))),
        getDocs(query(collection(db, 'product_private'), limit(200))),
      ]);

      setOrders(
        ordSnap.docs.map((d) => {
          const data = d.data();
          return {
            ...(data as Order),
            orderId: d.id,
            createdAt: tsToIso(data.createdAt),
            updatedAt: tsToIso(data.updatedAt),
          };
        })
      );
      setCustomers(
        custSnap.docs.map((d) => {
          const data = d.data();
          return { ...(data as UserProfile), uid: d.id, createdAt: tsToIso(data.createdAt), updatedAt: tsToIso(data.updatedAt) };
        })
      );
      setCoupons(
        cpSnap.docs.map((d) => {
          const data = d.data();
          return { ...(data as Coupon), code: d.id, updatedAt: tsToIso(data.updatedAt) };
        })
      );
      setAllReviews(
        revSnap.docs.map((d) => {
          const data = d.data();
          return { ...(data as Review), id: d.id, createdAt: tsToIso(data.createdAt), updatedAt: tsToIso(data.updatedAt) };
        })
      );
      setInventoryLogs(
        logSnap.docs.map((d) => {
          const data = d.data();
          return { ...(data as InventoryLog), id: d.id, createdAt: tsToIso(data.createdAt) };
        })
      );
      setSubscribers(
        subSnap.docs.map((d) => {
          const data = d.data();
          return { ...(data as NewsletterSubscriber), id: d.id, createdAt: tsToIso(data.createdAt) };
        })
      );
      setCampaigns(
        cmpSnap.docs.map((d) => {
          const data = d.data();
          return { ...(data as NewsletterCampaign), id: d.id, createdAt: tsToIso(data.createdAt) };
        })
      );
      setAdmins(
        admSnap.docs.map((d) => {
          const data = d.data();
          return { ...(data as AdminUser), uid: d.id, createdAt: tsToIso(data.createdAt) };
        })
      );
      const costs: Record<string, ProductPrivate> = {};
      privSnap.docs.forEach((d) => {
        const data = d.data();
        costs[d.id] = { ...(data as ProductPrivate), productId: d.id, updatedAt: tsToIso(data.updatedAt) };
      });
      setCostMap(costs);
    } catch (err) {
      console.error('Admin collections load error:', err);
    } finally {
      setLoadingAdminData(false);
    }
  };

  useEffect(() => {
    if (open && isGoogleAdmin) {
      void loadAdminFirestoreCollections();
    }
  }, [open, isGoogleAdmin]);

  const syncCatalogToServerAndCache = async (nextSnap?: CatalogSnapshot) => {
    const fresh = nextSnap || (await fetchFullCatalogFromFirestore()) || snapshot;
    writeLocalCatalogCache(fresh);
    onSnapshotUpdated(fresh);
    const activeToken = serverToken || (await exchangeGoogleServerToken());
    if (activeToken) {
      try {
        await fetch('/api/admin/catalog-sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeToken}`,
          },
          body: JSON.stringify(fresh),
        });
      } catch {
        // non-fatal
      }
    }
  };

  const bumpVersionAndRefresh = async () => {
    const nextVer = Date.now();
    if (isGoogleAdmin) {
      try {
        await setDoc(
          doc(db, 'store_config', 'public'),
          {
            ...snapshot.config,
            catalogVersion: nextVer,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        setFirestoreInitialized(true);
      } catch (err) {
        console.warn('Could not bump remote catalogVersion:', err);
      }
    }
    const refreshed = await fetchFullCatalogFromFirestore();
    if (refreshed) {
      await syncCatalogToServerAndCache(refreshed);
    } else {
      await syncCatalogToServerAndCache({ ...snapshot, version: nextVer });
    }
  };

  const handleSeedInitialDataToFirestore = async () => {
    if (!isGoogleAdmin) {
      notify('Please sign in with your Google Admin account to write to Firestore.');
      return;
    }
    setSaving(true);
    try {
      const batch = writeBatch(db);
      const nextVer = Date.now();
      batch.set(doc(db, 'store_config', 'public'), {
        ...DEFAULT_STORE_CONFIG,
        catalogVersion: nextVer,
        updatedAt: serverTimestamp(),
      });
      for (const c of DEFAULT_CATEGORIES) {
        batch.set(doc(db, 'categories', c.id), { ...c, updatedAt: serverTimestamp() });
      }
      for (const b of DEFAULT_BANNERS) {
        batch.set(doc(db, 'banners', b.id), { ...b, updatedAt: serverTimestamp() });
      }
      for (const p of DEFAULT_PRODUCTS) {
        batch.set(doc(db, 'products', p.id), {
          ...p,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'product_private', p.id), {
          productId: p.id,
          costPrice: Math.round(p.salePrice * 0.58),
          supplierNote: 'Initial seed margin',
          updatedAt: serverTimestamp(),
        });
      }
      for (const r of DEFAULT_REVIEWS) {
        batch.set(doc(db, 'reviews', r.id), {
          ...r,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const s of DEFAULT_SOCIAL_POSTS) {
        batch.set(doc(db, 'social_posts', s.id), { ...s, updatedAt: serverTimestamp() });
      }
      batch.set(doc(db, 'coupons', 'CR710'), {
        code: 'CR710',
        type: 'percentage',
        value: 10,
        minOrderAmount: 500,
        maxDiscount: 500,
        active: true,
        usageCount: 0,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'coupons', 'FREESHIP'), {
        code: 'FREESHIP',
        type: 'free_delivery',
        value: 0,
        minOrderAmount: 1000,
        maxDiscount: 200,
        active: true,
        usageCount: 0,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setFirestoreInitialized(true);
      await bumpVersionAndRefresh();
      await loadAdminFirestoreCollections();
      notify('Default CR7 STAR SPORTS catalog & coupons (CR710, FREESHIP) seeded!');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'seed_catalog');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadCatalogJson = () => {
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'catalog.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportFullBackup = () => {
    const backup = {
      exportedAt: new Date().toISOString(),
      snapshot,
      coupons,
      orders,
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cr7-full-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFullBackup = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { snapshot?: CatalogSnapshot };
      if (!parsed.snapshot || !Array.isArray(parsed.snapshot.products)) {
        notify('Invalid backup JSON file.');
        return;
      }
      await syncCatalogToServerAndCache(parsed.snapshot);
      notify('Backup snapshot imported to cache! Use DB sync to push to Firestore.');
    } catch {
      notify('Failed to parse backup JSON.');
    }
  };

  const handlePasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const endpoint = authMode === 'unclaimed' ? '/api/admin/claim-passcode' : '/api/admin/login-passcode';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passInput }),
      });
      const data = (await res.json()) as { ok?: boolean; token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Authentication failed.');
        return;
      }
      persistServerToken(data.token);
      setAuthMode('claimed');
      setPassInput('');
    } catch {
      setAuthError('Failed to connect to server.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogoutAdmin = () => {
    persistServerToken(null);
    try {
      localStorage.removeItem(ADMIN_TAB_KEY);
    } catch {
      // ignore
    }
    void fetch('/api/admin/logout', {
      method: 'POST',
      headers: { 'x-requested-with': 'CR7Admin' },
    }).catch(() => {});
    onClose();
  };

  const isUnlocked = Boolean(serverToken || isGoogleAdmin);

  const customersAggregated = useMemo(() => {
    const spendByUid: Record<string, { orders: number; spend: number }> = {};
    for (const o of orders) {
      const key = o.userId || o.phone;
      if (!spendByUid[key]) spendByUid[key] = { orders: 0, spend: 0 };
      spendByUid[key].orders += 1;
      if (o.status !== 'cancelled') spendByUid[key].spend += o.total;
    }
    return customers.map((c) => ({
      uid: c.uid,
      email: c.email,
      displayName: c.displayName || 'Customer',
      orders: spendByUid[c.uid]?.orders || 0,
      spend: spendByUid[c.uid]?.spend || 0,
    }));
  }, [customers, orders]);

  // KPI metrics for Overview
  const kpis = useMemo(() => {
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const monthStr = now.toISOString().slice(0, 7);
    let totalRevenue = 0;
    let todaySales = 0;
    let monthSales = 0;
    const statusCounts: Record<string, number> = {
      pending: 0,
      confirmed: 0,
      processing: 0,
      shipped: 0,
      delivered: 0,
      cancelled: 0,
    };
    for (const o of orders) {
      statusCounts[o.status] = (statusCounts[o.status] || 0) + 1;
      if (o.status !== 'cancelled') {
        totalRevenue += o.total;
        if (o.createdAt.startsWith(todayStr)) todaySales += o.total;
        if (o.createdAt.startsWith(monthStr)) monthSales += o.total;
      }
    }
    return { totalRevenue, todaySales, monthSales, statusCounts };
  }, [orders]);

  if (!open) return null;

  const handleSaveConfig = async (next: StoreConfig) => {
    if (!isGoogleAdmin) {
      notify('Please sign in with Google Admin to save to Firestore.');
      return;
    }
    setSaving(true);
    try {
      const nextVer = Date.now();
      await setDoc(doc(db, 'store_config', 'public'), {
        ...next,
        catalogVersion: nextVer,
        updatedAt: serverTimestamp(),
      });
      await syncCatalogToServerAndCache({ ...snapshot, config: { ...next, catalogVersion: nextVer }, version: nextVer });
      notify('Settings saved & synced!');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'store_config/public');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isGoogleAdmin) {
      notify('Please sign in with Google Admin to save products.');
      return;
    }
    if (!prodForm.categoryId) {
      notify('Please select a category.');
      return;
    }
    if (prodForm.images.length === 0) {
      notify('Please upload or add at least one product photo.');
      return;
    }
    setSaving(true);
    const id = prodForm.isNew
      ? sanitizeId(`prod_${prodForm.nameEn.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString(36)}`)
      : sanitizeId(prodForm.id);
    const cat = snapshot.categories.find((c) => c.id === prodForm.categoryId);
    const sizes = prodForm.sizesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const colors = prodForm.colorsText
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);
    const mappedImages: ProductImage[] = prodForm.images.map((im, idx) => {
      const col = colors[idx] || im.colorName || colors[0] || 'Standard';
      return {
        url: im.url,
        colorName: col,
        colorNameBn: col,
        colorHex: guessColorHex(col, idx),
      };
    });

    try {
      const existingSnap = prodForm.isNew ? null : await getDoc(doc(db, 'products', id));
      const shouldCreate = prodForm.isNew || !existingSnap?.exists();
      const batch = writeBatch(db);
      const regPrice = Number(prodForm.regularPrice) || 0;
      const salePrice = prodForm.salePrice !== '' ? Number(prodForm.salePrice) : regPrice;
      const productPayload = {
        id,
        slug: prodForm.nameEn.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 120) || id,
        nameEn: prodForm.nameEn.trim(),
        nameBn: prodForm.nameBn.trim(),
        descEn: prodForm.descEn.trim(),
        descBn: prodForm.descBn.trim(),
        categoryId: prodForm.categoryId,
        categoryNameEn: cat?.nameEn || '',
        categoryNameBn: cat?.nameBn || '',
        sku: prodForm.sku.trim(),
        regularPrice: regPrice,
        salePrice,
        wholesalePrice: Number(prodForm.wholesalePrice) || 0,
        minWholesaleQty: Number(prodForm.minWholesaleQty) || 5,
        discountPercent:
          prodForm.discountPercent !== ''
            ? Number(prodForm.discountPercent) || 0
            : regPrice > salePrice && regPrice > 0
              ? Math.round(((regPrice - salePrice) / regPrice) * 100)
              : 0,
        stock: Number(prodForm.stock) || 0,
        lowStockThreshold: Number(prodForm.lowStockThreshold) || 5,
        sizes,
        colors,
        images: mappedImages,
        youtubeUrl: prodForm.youtubeUrl.trim(),
        sections: prodForm.sections.length > 0 ? prodForm.sections : ['new_arrivals'],
        active: prodForm.active,
        rating: 4.9,
        reviewCount: 0,
        ...(shouldCreate ? { createdAt: serverTimestamp() } : {}),
        updatedAt: serverTimestamp(),
      };
      if (shouldCreate) {
        batch.set(doc(db, 'products', id), productPayload);
      } else {
        batch.set(doc(db, 'products', id), productPayload, { merge: true });
      }
      batch.set(doc(db, 'product_private', id), {
        productId: id,
        costPrice: Number(prodForm.costPrice) || 0,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      await bumpVersionAndRefresh();
      await loadAdminFirestoreCollections();
      setProdForm(emptyProductForm());
      setNewPhotoUrl('');
      setActiveTab('products');
      notify('Product saved & catalog synced!');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `products/${id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleMultiPhotoUpload = async (fileList: FileList | null) => {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/') || !f.type);
    if (files.length === 0) return;
    const compress = (file: File) =>
      new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          const img = new Image();
          img.onerror = () => resolve(dataUrl);
          img.onload = () => {
            const canvas = document.createElement('canvas');
            const maxW = 720;
            const scale = Math.min(1, maxW / (img.width || maxW));
            canvas.width = Math.round((img.width || maxW) * scale);
            canvas.height = Math.round((img.height || maxW) * scale);
            const ctx = canvas.getContext('2d');
            ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/jpeg', 0.8));
          };
          img.src = dataUrl;
        };
        reader.readAsDataURL(file);
      });
    const urls = (await Promise.all(files.map(compress))).filter(Boolean);
    if (urls.length === 0) return;
    setProdForm((prev) => ({
      ...prev,
      images: [
        ...prev.images,
        ...urls.map((url) => ({ url, colorName: 'Standard', colorNameBn: 'স্ট্যান্ডার্ড', colorHex: '#111827' })),
      ],
    }));
  };

  const handleUpdateOrderStatus = async (order: Order, nextStatus: OrderStatus, paymentVerified?: boolean) => {
    if (!isGoogleAdmin) {
      notify('Google Admin sign-in required.');
      return;
    }
    try {
      const batch = writeBatch(db);
      const pv = typeof paymentVerified === 'boolean' ? paymentVerified : Boolean(order.paymentVerified);
      batch.update(doc(db, 'orders', order.orderId), {
        status: nextStatus,
        paymentVerified: pv,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'order_tracking', order.orderId), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setOrders((prev) =>
        prev.map((o) => (o.orderId === order.orderId ? { ...o, status: nextStatus, paymentVerified: pv } : o))
      );
      notify(`Order ${order.orderId} updated to ${nextStatus}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${order.orderId}`);
    }
  };

  const handleSendToSteadfast = async (order: Order) => {
    const workerBase = (snapshot.config.shipping.workerUrl || '').trim().replace(/\/+$/, '');
    const activeToken = serverToken || (await exchangeGoogleServerToken());
    if (!activeToken && !(isGoogleAdmin && workerBase)) {
      notify('Please unlock server session or configure a Cloudflare Worker URL.');
      return;
    }
    setSteadfastBusyId(order.orderId);
    try {
      const payload = {
        invoice: order.orderId,
        recipient_name: order.customerName,
        recipient_phone: order.phone,
        recipient_address: `${order.address}, ${order.district}`,
        cod_amount: order.paymentMethod === 'cod' ? order.total : 0,
        note: order.note || 'CR7 STAR SPORTS',
      };

      let data: {
        consignment?: { consignment_id?: string | number; tracking_code?: string; status?: string };
        error?: string;
      } = {};
      let ok = false;

      if (activeToken) {
        const res = await fetch('/api/admin/steadfast/create-order', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeToken}`,
          },
          body: JSON.stringify({ ...payload, workerUrl: workerBase || undefined }),
        });
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          data = (await res.json()) as typeof data;
          ok = res.ok;
        }
      }

      if (!ok && workerBase) {
        const wRes = await fetch(`${workerBase}/create_order`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        data = (await wRes.json()) as typeof data;
        ok = wRes.ok;
      }

      if (!ok || !data.consignment) {
        notify(data.error || 'Steadfast booking failed.');
        return;
      }
      const cid = String(data.consignment.consignment_id || '');
      const tcode = String(data.consignment.tracking_code || '');
      const cstat = String(data.consignment.status || 'in_review');
      if (isGoogleAdmin) {
        const batch = writeBatch(db);
        batch.update(doc(db, 'orders', order.orderId), {
          consignmentId: cid,
          trackingCode: tcode,
          courierStatus: cstat,
          status: 'shipped',
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'order_tracking', order.orderId), {
          consignmentId: cid,
          trackingCode: tcode,
          courierStatus: cstat,
          status: 'shipped',
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      }
      setOrders((prev) =>
        prev.map((o) =>
          o.orderId === order.orderId
            ? { ...o, consignmentId: cid, trackingCode: tcode, courierStatus: cstat, status: 'shipped' }
            : o
        )
      );
      notify(`Dispatched to Steadfast! Tracking: ${tcode}`);
    } catch {
      notify('Steadfast request error.');
    } finally {
      setSteadfastBusyId(null);
    }
  };

  const handleCheckSteadfastStatus = async (order: Order) => {
    if (!order.trackingCode) return;
    setSteadfastBusyId(order.orderId);
    try {
      const workerBase = (snapshot.config.shipping.workerUrl || '').trim().replace(/\/+$/, '');
      const workerParam = workerBase ? `?workerUrl=${encodeURIComponent(workerBase)}` : '';
      let data: { delivery_status?: string; error?: string } = {};
      let ok = false;

      const res = await fetch(`/api/steadfast/status/${encodeURIComponent(order.trackingCode)}${workerParam}`);
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        data = (await res.json()) as typeof data;
        ok = res.ok;
      }

      if (!ok && workerBase) {
        const wRes = await fetch(`${workerBase}/status_by_trackingcode/${encodeURIComponent(order.trackingCode)}`);
        data = (await wRes.json()) as typeof data;
        ok = wRes.ok;
      }

      if (!ok || !data.delivery_status) {
        notify(data.error || 'Could not fetch Steadfast status.');
        return;
      }
      if (isGoogleAdmin) {
        const batch = writeBatch(db);
        batch.update(doc(db, 'orders', order.orderId), {
          courierStatus: data.delivery_status,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'order_tracking', order.orderId), {
          courierStatus: data.delivery_status,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      }
      setOrders((prev) =>
        prev.map((o) => (o.orderId === order.orderId ? { ...o, courierStatus: data.delivery_status } : o))
      );
      notify(`Steadfast Status: ${data.delivery_status}`);
    } finally {
      setSteadfastBusyId(null);
    }
  };

  const handleAdjustStock = async (p: Product, delta: number, reason: string) => {
    if (!isGoogleAdmin) {
      notify('Google Admin sign-in required.');
      return;
    }
    const prevStock = p.stock;
    const newStock = Math.max(0, prevStock + delta);
    const logId = `inv_${Date.now()}`;
    try {
      const existingProd = await getDoc(doc(db, 'products', p.id));
      const batch = writeBatch(db);
      if (existingProd.exists()) {
        batch.update(doc(db, 'products', p.id), { stock: newStock, updatedAt: serverTimestamp() });
      } else {
        batch.set(doc(db, 'products', p.id), {
          ...p,
          stock: newStock,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      batch.set(doc(db, 'inventory_logs', logId), {
        id: logId,
        productId: p.id,
        productName: p.nameEn,
        delta,
        previousStock: prevStock,
        newStock,
        reason,
        actorEmail: user?.email || 'admin',
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      await bumpVersionAndRefresh();
      await loadAdminFirestoreCollections();
      notify(`${p.nameEn} stock updated: ${newStock}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `products/${p.id}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-gray-100 flex flex-col overflow-hidden">
      {/* Top Admin Header */}
      <header className="bg-white border-b border-gray-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3 min-w-0">
          {isUnlocked && (
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="p-2 rounded-lg border border-gray-300 text-gray-800 hover:bg-gray-100 shrink-0"
              aria-label="Open Admin Menu"
            >
              <Menu className="w-5 h-5" />
            </button>
          )}
          <div className="min-w-0">
            <span className="text-base font-bold text-gray-900 block truncate">{snapshot.config.brandName}</span>
            <span className="text-xs text-gray-500 block truncate">
              {ADMIN_TABS.find((tItem) => tItem.id === activeTab)?.label || 'Admin Console'}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          {toastMsg && (
            <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-lg">
              {toastMsg}
            </span>
          )}
          {!isGoogleAdmin && (
            <button
              type="button"
              onClick={onGoogleAdminSignIn}
              className="px-3 py-1.5 rounded-lg bg-[#C81E1E] text-white text-xs font-semibold"
            >
              Link Google Admin
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 flex items-center gap-1"
          >
            <X className="w-4 h-4" />
            Exit Admin
          </button>
        </div>
      </header>

      {/* Lock Screen if not unlocked */}
      {!isUnlocked && checkingSession ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="bg-white border border-gray-200 rounded-2xl max-w-sm w-full p-6 text-center text-sm text-gray-600 shadow-sm">
            Verifying admin session...
          </div>
        </div>
      ) : !isUnlocked ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="bg-white border border-gray-200 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-gray-900 text-white">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-gray-900">CR7 STAR SPORTS Admin Access</h2>
                <p className="text-xs text-gray-500">
                  {authMode === 'unclaimed'
                    ? 'First-run setup: Set your admin passcode to secure server routes.'
                    : 'Sign in with Google Admin or enter your server passcode.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onGoogleAdminSignIn}
              className="w-full py-2.5 rounded-xl bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800"
            >
              Sign in with Google Admin
            </button>

            <div className="relative flex items-center justify-center text-xs text-gray-400">
              <span className="bg-white px-2">or passcode</span>
            </div>

            <form onSubmit={handlePasscodeSubmit} className="space-y-3">
              <input
                type="password"
                required
                minLength={6}
                value={passInput}
                onChange={(e) => setPassInput(e.target.value)}
                placeholder={
                  authMode === 'unclaimed' ? 'Create first-run admin passcode (6+ chars)' : 'Enter admin passcode'
                }
                className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm"
              />
              {authError && <p className="text-xs text-red-600">{authError}</p>}
              <button
                type="submit"
                disabled={authBusy}
                className="w-full py-2.5 rounded-xl border border-gray-900 text-gray-900 text-sm font-semibold hover:bg-gray-50"
              >
                {authBusy ? 'Verifying...' : authMode === 'unclaimed' ? 'Claim Admin Passcode' : 'Unlock with Passcode'}
              </button>
            </form>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex overflow-hidden no-print">
          {/* Slide-Out Side Navigation Drawer */}
          {drawerOpen && (
            <div
              className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-xs flex"
              onClick={(e) => {
                if (e.target === e.currentTarget) setDrawerOpen(false);
              }}
            >
              <aside className="w-64 max-w-[82vw] h-full bg-white border-r border-gray-200 overflow-y-auto p-3 space-y-1 shadow-2xl">
                <div className="flex items-center justify-between px-2 pb-2.5 mb-2 border-b border-gray-200">
                  <span className="text-xs font-bold uppercase tracking-wider text-gray-500">Admin Menu</span>
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-100"
                    aria-label="Close Admin Menu"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {ADMIN_TABS.map((tItem) => {
                  const Icon = tItem.icon;
                  const active = activeTab === tItem.id;
                  return (
                    <button
                      key={tItem.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(tItem.id);
                        setDrawerOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-left transition-colors ${
                        active ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-100'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{tItem.label}</span>
                    </button>
                  );
                })}
              </aside>
            </div>
          )}

          {/* Main Admin Workspace */}
          <main className="flex-1 overflow-y-auto p-4 sm:p-8 space-y-6">

            {!isGoogleAdmin && (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-medium text-amber-900">
                  Passcode session unlocked! To save products, orders, reviews, or store settings directly to Firestore, sign in with your Google Admin account.
                </p>
                <button
                  type="button"
                  onClick={() => void onGoogleAdminSignIn()}
                  className="px-3.5 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold shrink-0"
                >
                  Sign in with Google Admin
                </button>
              </div>
            )}

            {isGoogleAdmin && firestoreInitialized === false && (
              <div className="p-4 rounded-xl bg-gray-900 text-white flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs space-y-0.5">
                  <p className="font-bold">Firestore Database Not Seeded Yet</p>
                  <p className="text-gray-300">
                    Click once to initialize your default products, categories, banners, reviews, social feed, and coupons (CR710, FREESHIP) in Firestore.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSeedInitialDataToFirestore()}
                  className="px-4 py-2 rounded-lg bg-[#C81E1E] text-white text-xs font-bold shrink-0 hover:bg-red-700 disabled:opacity-50"
                >
                  {saving ? 'Seeding...' : 'Initialize Firestore Database'}
                </button>
              </div>
            )}

            {/* 1. OVERVIEW */}
            {activeTab === 'overview' && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-bold text-gray-900">1. Overview & Cache Control</h2>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadCatalogJson}
                      className="px-3.5 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download catalog.json
                    </button>
                    <button
                      type="button"
                      onClick={() => void bumpVersionAndRefresh()}
                      className="px-3.5 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      DB Refresh & Sync Cache
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSeedInitialDataToFirestore()}
                      className="px-3.5 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold"
                    >
                      Seed Default Data to Firestore
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-5 bg-white rounded-xl border border-gray-200">
                    <p className="text-xs text-gray-500">Total Revenue</p>
                    <p className="text-2xl font-bold font-mono-num text-gray-900 mt-1">{formatBDT(kpis.totalRevenue)}</p>
                  </div>
                  <div className="p-5 bg-white rounded-xl border border-gray-200">
                    <p className="text-xs text-gray-500">Today Sales</p>
                    <p className="text-2xl font-bold font-mono-num text-gray-900 mt-1">{formatBDT(kpis.todaySales)}</p>
                  </div>
                  <div className="p-5 bg-white rounded-xl border border-gray-200">
                    <p className="text-xs text-gray-500">Monthly Sales</p>
                    <p className="text-2xl font-bold font-mono-num text-gray-900 mt-1">{formatBDT(kpis.monthSales)}</p>
                  </div>
                  <div className="p-5 bg-white rounded-xl border border-gray-200">
                    <p className="text-xs text-gray-500">Total Orders / Products</p>
                    <p className="text-2xl font-bold font-mono-num text-gray-900 mt-1">
                      {orders.length} / {snapshot.products.length}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  {Object.entries(kpis.statusCounts).map(([st, cnt]) => (
                    <div key={st} className="p-3.5 bg-white rounded-xl border border-gray-200 text-center">
                      <p className="text-xs uppercase text-gray-500 font-semibold">{st}</p>
                      <p className="text-xl font-bold font-mono-num text-gray-900 mt-1">{cnt}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 2. PRODUCTS */}
            {activeTab === 'products' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-bold text-gray-900">2. Products ({snapshot.products.length})</h2>
                  <div className="flex gap-2">
                    <div className="relative">
                      <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                      <input
                        value={productSearch}
                        onChange={(e) => setProductSearch(e.target.value)}
                        placeholder="Search products..."
                        className="pl-9 pr-3 py-2 rounded-lg border border-gray-300 bg-white text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setProdForm(emptyProductForm());
                        setActiveTab('add_product');
                      }}
                      className="px-4 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold"
                    >
                      + New Product
                    </button>
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-gray-50 border-b border-gray-200 text-gray-600">
                      <tr>
                        <th className="p-3">Product</th>
                        <th className="p-3">Price (Reg / Sale / WS)</th>
                        <th className="p-3">Cost</th>
                        <th className="p-3">Stock</th>
                        <th className="p-3">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {snapshot.products
                        .filter(
                          (p) =>
                            !productSearch.trim() ||
                            p.nameEn.toLowerCase().includes(productSearch.toLowerCase()) ||
                            p.nameBn.includes(productSearch)
                        )
                        .map((p) => (
                          <tr key={p.id} className="hover:bg-gray-50">
                            <td className="p-3 flex items-center gap-3">
                              <SafeImage src={p.images?.[0]?.url} alt={p.nameEn} className="w-10 h-10 rounded-lg object-cover" />
                              <div>
                                <p className="font-bold text-gray-900">{p.nameBn}</p>
                                <p className="text-gray-500">{p.nameEn}</p>
                              </div>
                            </td>
                            <td className="p-3 font-mono-num">
                              {formatBDT(p.regularPrice)} / <strong>{formatBDT(p.salePrice)}</strong> / {formatBDT(p.wholesalePrice || 0)}
                            </td>
                            <td className="p-3 font-mono-num">{formatBDT(costMap[p.id]?.costPrice || 0)}</td>
                            <td className="p-3 font-mono-num font-bold">{p.stock}</td>
                            <td className="p-3">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setProdForm({
                                      id: p.id,
                                      isNew: false,
                                      nameEn: p.nameEn,
                                      nameBn: p.nameBn,
                                      descEn: p.descEn,
                                      descBn: p.descBn,
                                      categoryId: p.categoryId,
                                      sku: p.sku || '',
                                      regularPrice: p.regularPrice,
                                      salePrice: p.salePrice,
                                      wholesalePrice: p.wholesalePrice || 0,
                                      minWholesaleQty: p.minWholesaleQty || 5,
                                      costPrice: costMap[p.id]?.costPrice || 0,
                                      discountPercent: p.discountPercent || 0,
                                      stock: p.stock,
                                      lowStockThreshold: p.lowStockThreshold || 5,
                                      sizesText: (p.sizes || []).join(', '),
                                      colorsText: (p.colors?.length ? p.colors : (p.images || []).map((i) => i.colorName).filter(Boolean)).join(', '),
                                      youtubeUrl: p.youtubeUrl || '',
                                      sections: p.sections || [],
                                      active: p.active,
                                      images: p.images || [],
                                    });
                                    setActiveTab('add_product');
                                  }}
                                  className="p-1.5 rounded-lg border border-gray-200 hover:bg-gray-100"
                                  title="Edit"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setProdForm({
                                      id: '',
                                      isNew: true,
                                      nameEn: `${p.nameEn} (Copy)`,
                                      nameBn: `${p.nameBn} (কপি)`,
                                      descEn: p.descEn,
                                      descBn: p.descBn,
                                      categoryId: p.categoryId,
                                      sku: `${p.sku || 'CR7'}-COPY`,
                                      regularPrice: p.regularPrice,
                                      salePrice: p.salePrice,
                                      wholesalePrice: p.wholesalePrice || 0,
                                      minWholesaleQty: p.minWholesaleQty || 5,
                                      costPrice: costMap[p.id]?.costPrice || 0,
                                      discountPercent: p.discountPercent || 0,
                                      stock: p.stock,
                                      lowStockThreshold: p.lowStockThreshold || 5,
                                      sizesText: (p.sizes || []).join(', '),
                                      colorsText: (p.colors?.length ? p.colors : (p.images || []).map((i) => i.colorName).filter(Boolean)).join(', '),
                                      youtubeUrl: p.youtubeUrl || '',
                                      sections: p.sections || [],
                                      active: true,
                                      images: p.images || [],
                                    });
                                    setActiveTab('add_product');
                                  }}
                                  className="p-1.5 rounded-lg border border-gray-200 hover:bg-gray-100"
                                  title="Duplicate"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!isGoogleAdmin) {
                                      notify('Google Admin sign-in required.');
                                      return;
                                    }
                                    await deleteDoc(doc(db, 'products', p.id));
                                    await bumpVersionAndRefresh();
                                    notify('Product deleted');
                                  }}
                                  className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                                  title="Delete"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 3. ADD / EDIT PRODUCT */}
            {activeTab === 'add_product' && (
              <form onSubmit={handleSaveProduct} className="space-y-5 max-w-4xl bg-white p-6 rounded-2xl border border-gray-200">
                <h2 className="text-lg font-bold text-gray-900">
                  3. {prodForm.isNew ? 'Add New Product' : `Edit Product: ${prodForm.nameEn}`}
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Product Name (Bangla) *</label>
                    <input
                      required
                      value={prodForm.nameBn}
                      onChange={(e) => setProdForm({ ...prodForm, nameBn: e.target.value })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Product Name (English) *</label>
                    <input
                      required
                      value={prodForm.nameEn}
                      onChange={(e) => setProdForm({ ...prodForm, nameEn: e.target.value })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Description (Bangla)</label>
                    <textarea
                      rows={3}
                      value={prodForm.descBn}
                      onChange={(e) => setProdForm({ ...prodForm, descBn: e.target.value })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Description (English)</label>
                    <textarea
                      rows={3}
                      value={prodForm.descEn}
                      onChange={(e) => setProdForm({ ...prodForm, descEn: e.target.value })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Category *</label>
                    <select
                      required
                      value={prodForm.categoryId}
                      onChange={(e) => setProdForm({ ...prodForm, categoryId: e.target.value })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs bg-white"
                    >
                      <option value="">-- Select Category --</option>
                      {snapshot.categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nameBn} ({c.nameEn})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">SKU</label>
                    <input
                      placeholder="e.g. CR7-101"
                      value={prodForm.sku}
                      onChange={(e) => setProdForm({ ...prodForm, sku: e.target.value })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Sizes (comma separated)</label>
                    <input
                      placeholder="e.g. M, L, XL, XXL"
                      value={prodForm.sizesText}
                      onChange={(e) => setProdForm({ ...prodForm, sizesText: e.target.value })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Colors (comma separated)</label>
                    <input
                      placeholder="e.g. Black, White, Red"
                      value={prodForm.colorsText}
                      onChange={(e) => setProdForm({ ...prodForm, colorsText: e.target.value })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Stock Qty</label>
                    <input
                      type="number"
                      placeholder="e.g. 50"
                      value={prodForm.stock}
                      onChange={(e) => setProdForm({ ...prodForm, stock: e.target.value === '' ? '' : Number(e.target.value) })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs font-mono-num"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Regular Price (৳) *</label>
                    <input
                      required
                      type="number"
                      placeholder="e.g. 1500"
                      value={prodForm.regularPrice}
                      onChange={(e) => setProdForm({ ...prodForm, regularPrice: e.target.value === '' ? '' : Number(e.target.value) })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Sale Price (৳) *</label>
                    <input
                      required
                      type="number"
                      placeholder="e.g. 1190"
                      value={prodForm.salePrice}
                      onChange={(e) => setProdForm({ ...prodForm, salePrice: e.target.value === '' ? '' : Number(e.target.value) })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Wholesale (৳)</label>
                    <input
                      type="number"
                      placeholder="Optional"
                      value={prodForm.wholesalePrice}
                      onChange={(e) => setProdForm({ ...prodForm, wholesalePrice: e.target.value === '' ? '' : Number(e.target.value) })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Min WS Qty</label>
                    <input
                      type="number"
                      placeholder="e.g. 5"
                      value={prodForm.minWholesaleQty}
                      onChange={(e) => setProdForm({ ...prodForm, minWholesaleQty: e.target.value === '' ? '' : Number(e.target.value) })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Cost Price (Private ৳)</label>
                    <input
                      type="number"
                      placeholder="Optional"
                      value={prodForm.costPrice}
                      onChange={(e) => setProdForm({ ...prodForm, costPrice: e.target.value === '' ? '' : Number(e.target.value) })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs font-mono-num"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">YouTube Video Review URL</label>
                  <input
                    placeholder="https://www.youtube.com/watch?v=..."
                    value={prodForm.youtubeUrl}
                    onChange={(e) => setProdForm({ ...prodForm, youtubeUrl: e.target.value })}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>

                {/* Product Photos Upload (Gallery Multi-Select or URL) */}
                <div className="p-4 rounded-xl border border-gray-200 bg-gray-50 space-y-3">
                  <label className="block text-xs font-bold text-gray-900">Product Photos * (Upload from Gallery or Paste URL)</label>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => {
                      handleMultiPhotoUpload(e.target.files);
                      e.target.value = '';
                    }}
                    className="block w-full text-xs text-gray-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-gray-900 file:text-white hover:file:bg-gray-800"
                  />
                  <div className="flex gap-2">
                    <input
                      placeholder="Or paste image URL (https://...)"
                      value={newPhotoUrl}
                      onChange={(e) => setNewPhotoUrl(e.target.value)}
                      className="flex-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const url = newPhotoUrl.trim();
                        if (!url) return;
                        setProdForm((p) => ({
                          ...p,
                          images: [...p.images, { url, colorName: 'Standard', colorNameBn: 'স্ট্যান্ডার্ড', colorHex: '#111827' }],
                        }));
                        setNewPhotoUrl('');
                      }}
                      className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold hover:bg-gray-100"
                    >
                      + Add URL
                    </button>
                  </div>
                  {prodForm.images.length > 0 ? (
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                      {prodForm.images.map((img, idx) => (
                        <div key={idx} className="relative bg-white p-1.5 rounded-lg border border-gray-200">
                          <SafeImage src={img.url} alt={`Photo ${idx + 1}`} className="w-full aspect-square object-cover rounded" />
                          <button
                            type="button"
                            onClick={() =>
                              setProdForm((p) => ({ ...p, images: p.images.filter((_, i) => i !== idx) }))
                            }
                            className="absolute top-2 right-2 w-5 h-5 rounded-full bg-gray-900/80 text-white text-xs font-bold flex items-center justify-center hover:bg-red-600"
                            title="Remove photo"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-gray-500">No photos selected yet. Choose images above to upload.</p>
                  )}
                </div>

                {/* Homepage Section Placements */}
                <div className="space-y-2">
                  <p className="text-xs font-bold text-gray-800">Display in Storefront Sections:</p>
                  <div className="flex flex-wrap gap-2">
                    {SECTION_KEYS.map((sec) => {
                      const checked = prodForm.sections.includes(sec);
                      return (
                        <label
                          key={sec}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 text-xs cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setProdForm((p) => ({
                                ...p,
                                sections: e.target.checked
                                  ? [...p.sections, sec]
                                  : p.sections.filter((s) => s !== sec),
                              }))
                            }
                          />
                          {sec}
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="flex gap-3">
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-6 py-2.5 rounded-xl bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800"
                  >
                    {saving ? 'Saving...' : 'Save Product'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setProdForm(emptyProductForm())}
                    className="px-4 py-2.5 rounded-xl border border-gray-300 text-xs font-semibold"
                  >
                    Reset Form
                  </button>
                </div>
              </form>
            )}

            {/* 4. CATEGORIES */}
            {activeTab === 'categories' && (
              <div className="space-y-5 max-w-4xl">
                <div className="flex items-center justify-between">
                  <h2 className="text-xl font-bold text-gray-900">4. Categories</h2>
                  <button
                    type="button"
                    onClick={handleSeedInitialDataToFirestore}
                    className="px-3.5 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold"
                  >
                    Seed Default Categories
                  </button>
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!isGoogleAdmin) {
                      notify('Google Admin sign-in required.');
                      return;
                    }
                    const id = sanitizeId(`cat_${catNameEn.toLowerCase()}_${Date.now().toString(36)}`);
                    await setDoc(doc(db, 'categories', id), {
                      id,
                      nameEn: catNameEn.trim(),
                      nameBn: catNameBn.trim(),
                      slug: catNameEn.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
                      image: catImage.trim(),
                      order: Number(catOrder) || 1,
                      active: true,
                      updatedAt: serverTimestamp(),
                    });
                    setCatNameEn('');
                    setCatNameBn('');
                    await bumpVersionAndRefresh();
                    notify('Category saved!');
                  }}
                  className="p-4 rounded-xl bg-white border border-gray-200 grid grid-cols-1 sm:grid-cols-4 gap-3"
                >
                  <input
                    required
                    placeholder="Name (Bangla)"
                    value={catNameBn}
                    onChange={(e) => setCatNameBn(e.target.value)}
                    className="rounded-lg border border-gray-300 px-3 py-2 text-xs"
                  />
                  <input
                    required
                    placeholder="Name (English)"
                    value={catNameEn}
                    onChange={(e) => setCatNameEn(e.target.value)}
                    className="rounded-lg border border-gray-300 px-3 py-2 text-xs"
                  />
                  <input
                    placeholder="Image URL"
                    value={catImage}
                    onChange={(e) => setCatImage(e.target.value)}
                    className="rounded-lg border border-gray-300 px-3 py-2 text-xs"
                  />
                  <div className="flex gap-2">
                    <input
                      type="number"
                      value={catOrder}
                      onChange={(e) => setCatOrder(Number(e.target.value))}
                      className="w-16 rounded-lg border border-gray-300 px-2 py-2 text-xs font-mono-num"
                    />
                    <button type="submit" className="flex-1 rounded-lg bg-gray-900 text-white text-xs font-semibold">
                      Add
                    </button>
                  </div>
                </form>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {snapshot.categories.map((c) => (
                    <div key={c.id} className="p-3 bg-white rounded-xl border border-gray-200 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <SafeImage src={c.image} alt={c.nameEn} className="w-12 h-12 rounded-lg object-cover" />
                        <div className="text-xs">
                          <p className="font-bold text-gray-900">{c.nameBn}</p>
                          <p className="text-gray-500">{c.nameEn} · Order #{c.order}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            if (!isGoogleAdmin) {
                              notify('Google Admin sign-in required.');
                              return;
                            }
                            const ref = doc(db, 'categories', c.id);
                            const existingCat = await getDoc(ref);
                            if (existingCat.exists()) {
                              await updateDoc(ref, { active: !c.active, updatedAt: serverTimestamp() });
                            } else {
                              await setDoc(ref, { ...c, active: !c.active, updatedAt: serverTimestamp() });
                            }
                            await bumpVersionAndRefresh();
                            notify(`Category ${!c.active ? 'activated' : 'hidden'}`);
                          }}
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                            c.active ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'
                          }`}
                        >
                          {c.active ? 'Active' : 'Hidden'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!isGoogleAdmin) {
                              notify('Google Admin sign-in required.');
                              return;
                            }
                            await deleteDoc(doc(db, 'categories', c.id));
                            await bumpVersionAndRefresh();
                            notify('Category deleted.');
                          }}
                          className="text-red-600 p-1"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 5. ORDERS */}
            {activeTab === 'orders' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-bold text-gray-900">5. Orders & Steadfast Dispatch ({orders.length})</h2>
                  <div className="flex flex-wrap gap-2">
                    <input
                      value={orderSearch}
                      onChange={(e) => setOrderSearch(e.target.value)}
                      placeholder="Order ID or Phone..."
                      className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs"
                    />
                    <select
                      value={orderStatusFilter}
                      onChange={(e) => setOrderStatusFilter(e.target.value)}
                      className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs"
                    >
                      <option value="all">All Status</option>
                      <option value="pending">Pending</option>
                      <option value="confirmed">Confirmed</option>
                      <option value="processing">Processing</option>
                      <option value="shipped">Shipped</option>
                      <option value="delivered">Delivered</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>
                </div>

                {loadingAdminData ? (
                  <p className="text-sm text-gray-500">Loading orders...</p>
                ) : (
                  <div className="space-y-3">
                    {orders
                      .filter((o) => {
                        const matchStatus = orderStatusFilter === 'all' || o.status === orderStatusFilter;
                        const q = orderSearch.trim().toLowerCase();
                        const matchQ =
                          !q ||
                          o.orderId.toLowerCase().includes(q) ||
                          o.phone.includes(q) ||
                          o.customerName.toLowerCase().includes(q);
                        return matchStatus && matchQ;
                      })
                      .map((o) => (
                        <div key={o.orderId} className="p-4 bg-white rounded-xl border border-gray-200 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-xs">
                              <span className="font-mono-num text-sm font-bold text-gray-900">{o.orderId}</span>
                              <span className="mx-2 text-gray-400">·</span>
                              <span className="font-semibold text-gray-800">{o.customerName}</span> ({o.phone})
                              <span className="mx-2 text-gray-400">·</span>
                              <span className="text-gray-600">{o.district}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono-num font-bold text-sm text-gray-900">{formatBDT(o.total)}</span>
                              <span className="text-xs uppercase font-semibold text-gray-600">
                                {o.paymentMethod} {o.trxId ? `(${o.trxId})` : ''}
                              </span>
                            </div>
                          </div>

                          <div className="text-xs text-gray-600">
                            {o.items.map((it, i) => (
                              <span key={i} className="mr-3">
                                • {it.nameBn} [{it.colorName} / {it.size}] × {it.qty}
                              </span>
                            ))}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gray-100">
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                value={o.status}
                                onChange={(e) => void handleUpdateOrderStatus(o, e.target.value as OrderStatus)}
                                className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs font-semibold bg-white"
                              >
                                <option value="pending">pending</option>
                                <option value="confirmed">confirmed</option>
                                <option value="processing">processing</option>
                                <option value="shipped">shipped</option>
                                <option value="delivered">delivered</option>
                                <option value="cancelled">cancelled</option>
                              </select>
                              <button
                                type="button"
                                onClick={() => void handleUpdateOrderStatus(o, o.status, !o.paymentVerified)}
                                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
                                  o.paymentVerified
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                    : 'bg-gray-50 border-gray-200 text-gray-700'
                                }`}
                              >
                                {o.paymentVerified ? '✓ Payment Verified' : 'Verify Payment'}
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setInvoiceOrder(o)}
                                className="px-3 py-1.5 rounded-lg border border-gray-300 text-xs font-semibold flex items-center gap-1 hover:bg-gray-50"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                Invoice
                              </button>
                              {!o.trackingCode ? (
                                <button
                                  type="button"
                                  disabled={steadfastBusyId === o.orderId}
                                  onClick={() => void handleSendToSteadfast(o)}
                                  className="px-3 py-1.5 rounded-lg bg-[#C81E1E] text-white text-xs font-semibold hover:bg-red-800 disabled:opacity-50"
                                >
                                  {steadfastBusyId === o.orderId ? 'Dispatching...' : 'Send to Steadfast'}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={steadfastBusyId === o.orderId}
                                  onClick={() => void handleCheckSteadfastStatus(o)}
                                  className="px-3 py-1.5 rounded-lg bg-gray-900 text-white text-xs font-semibold flex items-center gap-1"
                                >
                                  <RefreshCw className="w-3 h-3" />
                                  {o.trackingCode} ({o.courierStatus || 'Check'})
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}

            {/* 6. CUSTOMERS */}
            {activeTab === 'customers' && (
              <div className="space-y-4 max-w-4xl">
                <h2 className="text-xl font-bold text-gray-900">6. Customers ({customersAggregated.length})</h2>
                <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-gray-50 border-b border-gray-200">
                      <tr>
                        <th className="p-3">Customer</th>
                        <th className="p-3">Email</th>
                        <th className="p-3">Orders</th>
                        <th className="p-3">Total Spend</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {customersAggregated.map((c) => (
                        <tr key={c.uid}>
                          <td className="p-3 font-semibold text-gray-900">{c.displayName}</td>
                          <td className="p-3 text-gray-600">{c.email}</td>
                          <td className="p-3 font-mono-num">{c.orders}</td>
                          <td className="p-3 font-mono-num font-bold">{formatBDT(c.spend)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 7. INVENTORY */}
            {activeTab === 'inventory' && (
              <div className="space-y-6 max-w-5xl">
                <h2 className="text-xl font-bold text-gray-900">7. Inventory & Stock Audit Log</h2>
                <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-gray-50 border-b border-gray-200">
                      <tr>
                        <th className="p-3">Product</th>
                        <th className="p-3">Current Stock</th>
                        <th className="p-3">Alert Threshold</th>
                        <th className="p-3">Quick Adjust</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {snapshot.products.map((p) => {
                        const low = p.stock <= (p.lowStockThreshold || 5);
                        return (
                          <tr key={p.id}>
                            <td className="p-3 font-semibold text-gray-900">{p.nameEn}</td>
                            <td className={`p-3 font-mono-num font-bold ${low ? 'text-red-600' : 'text-gray-900'}`}>
                              {p.stock} {low ? '(LOW STOCK)' : ''}
                            </td>
                            <td className="p-3 font-mono-num">{p.lowStockThreshold || 5}</td>
                            <td className="p-3 flex gap-2">
                              <button
                                type="button"
                                onClick={() => void handleAdjustStock(p, -1, 'Manual deduction')}
                                className="px-2.5 py-1 rounded border border-gray-300 font-mono-num"
                              >
                                -1
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleAdjustStock(p, 1, 'Manual add')}
                                className="px-2.5 py-1 rounded border border-gray-300 font-mono-num"
                              >
                                +1
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleAdjustStock(p, 10, 'Quick Restock +10')}
                                className="px-3 py-1 rounded bg-gray-900 text-white font-semibold"
                              >
                                Quick Restock +10
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-2 max-h-60 overflow-y-auto">
                  <h4 className="text-xs font-bold text-gray-900">Inventory Audit Log ({inventoryLogs.length})</h4>
                  {inventoryLogs.map((l) => (
                    <div key={l.id} className="text-xs flex justify-between border-b border-gray-100 py-1.5">
                      <span>
                        <strong>{l.productName}</strong> ({l.previousStock} → {l.newStock}) · {l.reason}
                      </span>
                      <span className="font-mono-num text-gray-500">{l.createdAt.slice(0, 10)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 8. COUPONS */}
            {activeTab === 'coupons' && (
              <div className="space-y-5 max-w-3xl">
                <h2 className="text-xl font-bold text-gray-900">8. Coupons</h2>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!isGoogleAdmin) {
                      notify('Google Admin sign-in required.');
                      return;
                    }
                    const code = cpCode.trim().toUpperCase().replace(/[^A-Z0-9_\-]/g, '');
                    if (!code) return;
                    await setDoc(doc(db, 'coupons', code), {
                      code,
                      type: cpType,
                      value: Number(cpValue) || 0,
                      minOrderAmount: Number(cpMin) || 0,
                      maxDiscount: Number(cpMax) || 0,
                      active: true,
                      usageCount: 0,
                      updatedAt: serverTimestamp(),
                    });
                    setCpCode('');
                    await loadAdminFirestoreCollections();
                    notify(`Coupon ${code} created!`);
                  }}
                  className="p-4 rounded-xl bg-white border border-gray-200 grid grid-cols-2 sm:grid-cols-5 gap-2.5"
                >
                  <input
                    required
                    placeholder="CODE (e.g. CR710)"
                    value={cpCode}
                    onChange={(e) => setCpCode(e.target.value)}
                    className="rounded-lg border border-gray-300 px-3 py-2 text-xs uppercase"
                  />
                  <select
                    value={cpType}
                    onChange={(e) => setCpType(e.target.value as Coupon['type'])}
                    className="rounded-lg border border-gray-300 px-2 py-2 text-xs bg-white"
                  >
                    <option value="percentage">Percentage (%)</option>
                    <option value="fixed">Fixed (৳)</option>
                    <option value="free_delivery">Free Delivery</option>
                  </select>
                  <input
                    type="number"
                    placeholder="Value"
                    value={cpValue}
                    onChange={(e) => setCpValue(Number(e.target.value))}
                    className="rounded-lg border border-gray-300 px-3 py-2 text-xs font-mono-num"
                  />
                  <input
                    type="number"
                    placeholder="Min Order"
                    value={cpMin}
                    onChange={(e) => setCpMin(Number(e.target.value))}
                    className="rounded-lg border border-gray-300 px-3 py-2 text-xs font-mono-num"
                  />
                  <button type="submit" className="rounded-lg bg-gray-900 text-white text-xs font-semibold">
                    Create Coupon
                  </button>
                </form>
                <div className="space-y-2">
                  {coupons.map((c) => (
                    <div key={c.code} className="p-3 bg-white rounded-xl border border-gray-200 flex items-center justify-between text-xs">
                      <span>
                        <strong className="font-mono-num">{c.code}</strong> · {c.type} ({c.value}) · Min ৳{c.minOrderAmount || 0}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!isGoogleAdmin) {
                            notify('Google Admin sign-in required.');
                            return;
                          }
                          await deleteDoc(doc(db, 'coupons', c.code));
                          await loadAdminFirestoreCollections();
                          notify('Coupon deleted.');
                        }}
                        className="text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 9. REVIEWS */}
            {activeTab === 'reviews' && (
              <div className="space-y-4 max-w-4xl">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xl font-bold text-gray-900">9. Customer Reviews Moderation ({allReviews.length})</h2>
                  <button
                    type="button"
                    onClick={() => void loadAdminFirestoreCollections()}
                    className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold flex items-center gap-1"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Refresh Reviews
                  </button>
                </div>
                <div className="space-y-3">
                  {[...allReviews]
                    .sort((a, b) => Number(a.approved) - Number(b.approved))
                    .map((rev) => (
                      <div key={rev.id} className="p-4 bg-white rounded-xl border border-gray-200 flex flex-wrap items-center justify-between gap-4">
                        <div className="text-xs space-y-1 max-w-xl">
                          <p className="font-bold text-gray-900">
                            {rev.authorName} · {rev.rating}★ ({rev.productName || rev.productId})
                            <span
                              className={`ml-2 font-semibold ${
                                rev.approved ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              [{rev.approved ? 'Approved' : 'Pending'}]
                            </span>
                          </p>
                          <p className="text-gray-600">{rev.comment}</p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              if (!isGoogleAdmin) {
                                notify('Google Admin sign-in required.');
                                return;
                              }
                              const revRef = doc(db, 'reviews', rev.id);
                              const existingRev = await getDoc(revRef);
                              if (existingRev.exists()) {
                                await updateDoc(revRef, {
                                  approved: !rev.approved,
                                  updatedAt: serverTimestamp(),
                                });
                              } else {
                                await setDoc(revRef, {
                                  ...rev,
                                  approved: !rev.approved,
                                  createdAt: serverTimestamp(),
                                  updatedAt: serverTimestamp(),
                                });
                              }
                              await bumpVersionAndRefresh();
                              await loadAdminFirestoreCollections();
                              notify(!rev.approved ? 'Review approved & published!' : 'Review hidden.');
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                              rev.approved ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-900 text-white'
                            }`}
                          >
                            {rev.approved ? 'Approved (Click to Hide)' : 'Approve Review'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!isGoogleAdmin) {
                                notify('Google Admin sign-in required.');
                                return;
                              }
                              await deleteDoc(doc(db, 'reviews', rev.id));
                              await bumpVersionAndRefresh();
                              await loadAdminFirestoreCollections();
                              notify('Review deleted.');
                            }}
                            className="p-1.5 rounded-lg border border-red-200 text-red-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* 10. BANNERS */}
            {activeTab === 'banners' && (
              <div className="space-y-5 max-w-4xl">
                <h2 className="text-xl font-bold text-gray-900">10. Hero Banners</h2>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!isGoogleAdmin) {
                      notify('Google Admin sign-in required.');
                      return;
                    }
                    const id = `ban_${Date.now()}`;
                    await setDoc(doc(db, 'banners', id), {
                      id,
                      titleEn: banTitleEn.trim(),
                      titleBn: banTitleBn.trim(),
                      subtitleBn: banSubBn.trim(),
                      subtitleEn: banSubBn.trim(),
                      ctaEn: 'Shop Now',
                      ctaBn: 'এখনই কিনুন',
                      targetCategory: banCat,
                      image: banImage.trim(),
                      order: snapshot.banners.length + 1,
                      active: true,
                      updatedAt: serverTimestamp(),
                    });
                    setBanTitleEn('');
                    setBanTitleBn('');
                    await bumpVersionAndRefresh();
                    notify('Banner added!');
                  }}
                  className="p-4 rounded-xl bg-white border border-gray-200 grid grid-cols-1 sm:grid-cols-2 gap-3"
                >
                  <input
                    required
                    placeholder="Title (Bangla)"
                    value={banTitleBn}
                    onChange={(e) => setBanTitleBn(e.target.value)}
                    className="rounded-lg border border-gray-300 px-3 py-2 text-xs"
                  />
                  <input
                    required
                    placeholder="Title (English)"
                    value={banTitleEn}
                    onChange={(e) => setBanTitleEn(e.target.value)}
                    className="rounded-lg border border-gray-300 px-3 py-2 text-xs"
                  />
                  <input
                    placeholder="Subtitle"
                    value={banSubBn}
                    onChange={(e) => setBanSubBn(e.target.value)}
                    className="rounded-lg border border-gray-300 px-3 py-2 text-xs"
                  />
                  <input
                    required
                    placeholder="Banner Image URL"
                    value={banImage}
                    onChange={(e) => setBanImage(e.target.value)}
                    className="rounded-lg border border-gray-300 px-3 py-2 text-xs"
                  />
                  <select
                    value={banCat}
                    onChange={(e) => setBanCat(e.target.value)}
                    className="rounded-lg border border-gray-300 px-3 py-2 text-xs bg-white"
                  >
                    <option value="all">All Categories</option>
                    {snapshot.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nameEn}
                      </option>
                    ))}
                  </select>
                  <button type="submit" className="rounded-lg bg-gray-900 text-white text-xs font-semibold py-2">
                    + Add Banner Slide
                  </button>
                </form>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {snapshot.banners.map((b) => (
                    <div key={b.id} className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                      <SafeImage src={b.image} alt={b.titleEn} className="w-full h-32 object-cover" />
                      <div className="p-3 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-bold text-gray-900">{b.titleBn}</p>
                          <p className="text-gray-500">{b.titleEn}</p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!isGoogleAdmin) {
                              notify('Google Admin sign-in required.');
                              return;
                            }
                            await deleteDoc(doc(db, 'banners', b.id));
                            await bumpVersionAndRefresh();
                            notify('Banner deleted.');
                          }}
                          className="text-red-600 p-1"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 11 - 18 */}
            {activeTab === 'branding' && (
              <BrandingTab config={snapshot.config} onSaveConfig={handleSaveConfig} saving={saving} />
            )}
            {activeTab === 'website' && (
              <WebsiteSettingsTab
                config={snapshot.config}
                onSaveConfig={handleSaveConfig}
                saving={saving}
                onDownloadCatalogJson={handleDownloadCatalogJson}
                onExportFullBackup={handleExportFullBackup}
                onImportFullBackup={handleImportFullBackup}
              />
            )}
            {activeTab === 'shipping' && (
              <ShippingSettingsTab
                config={snapshot.config}
                onSaveConfig={handleSaveConfig}
                saving={saving}
                hasServerSteadfastKeys={hasServerSteadfastKeys}
              />
            )}
            {activeTab === 'payment' && (
              <PaymentSettingsTab config={snapshot.config} onSaveConfig={handleSaveConfig} saving={saving} />
            )}
            {activeTab === 'social' && (
              <SocialMediaTab
                config={snapshot.config}
                onSaveConfig={handleSaveConfig}
                saving={saving}
                socialPosts={snapshot.socialPosts}
                onRefreshData={bumpVersionAndRefresh}
                isGoogleAdmin={isGoogleAdmin}
                onNotify={notify}
              />
            )}
            {activeTab === 'newsletter' && (
              <NewsletterTab
                subscribers={subscribers}
                campaigns={campaigns}
                onRefresh={loadAdminFirestoreCollections}
                isGoogleAdmin={isGoogleAdmin}
                onNotify={notify}
              />
            )}
            {activeTab === 'reports' && (
              <ReportsCsvTab
                orders={orders}
                products={snapshot.products}
                customersCount={customers.length}
                customersRows={customersAggregated}
              />
            )}
            {activeTab === 'security' && (
              <AdminSecurityTab
                user={user}
                isGoogleAdmin={isGoogleAdmin}
                serverToken={serverToken}
                admins={admins}
                onRefreshAdmins={loadAdminFirestoreCollections}
                onGoogleAdminSignIn={onGoogleAdminSignIn}
                onLogoutAdmin={handleLogoutAdmin}
              />
            )}
          </main>
        </div>
      )}

      {/* Printable Branded Invoice Modal */}
      {invoiceOrder && (
        <div className="fixed inset-0 z-[70] bg-black/70 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-8 space-y-5 border border-gray-200">
            <div className="flex items-start justify-between border-b border-gray-200 pb-4">
              <div className="flex items-center gap-3">
                <SafeImage
                  src={snapshot.config.logoUrl}
                  alt={snapshot.config.brandName}
                  className="h-10 w-auto object-contain"
                />
                <div>
                  <h3 className="text-lg font-bold text-gray-900">{snapshot.config.brandName}</h3>
                  <p className="text-xs text-gray-500">{snapshot.config.social.addressEn}</p>
                </div>
              </div>
              <div className="text-right text-xs">
                <p className="font-bold text-gray-900">INVOICE</p>
                <p className="font-mono-num">{invoiceOrder.orderId}</p>
                <p className="text-gray-500">{invoiceOrder.createdAt.slice(0, 10)}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <p className="font-bold text-gray-900 mb-1">Bill / Ship To:</p>
                <p>{invoiceOrder.customerName}</p>
                <p>{invoiceOrder.phone}</p>
                <p>
                  {invoiceOrder.address}, {invoiceOrder.district}
                </p>
              </div>
              <div className="text-right">
                <p className="font-bold text-gray-900 mb-1">Payment & Courier:</p>
                <p className="uppercase">{invoiceOrder.paymentMethod}</p>
                {invoiceOrder.trxId && <p>TrxID: {invoiceOrder.trxId}</p>}
                {invoiceOrder.trackingCode && <p>Steadfast: {invoiceOrder.trackingCode}</p>}
              </div>
            </div>

            <table className="w-full text-xs border-t border-b border-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="py-2 text-left">Item</th>
                  <th className="py-2 text-left">Variant</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {invoiceOrder.items.map((it, i) => (
                  <tr key={i}>
                    <td className="py-2 font-medium">{it.nameEn}</td>
                    <td className="py-2">
                      {it.colorName} / {it.size}
                    </td>
                    <td className="py-2 text-right font-mono-num">{it.qty}</td>
                    <td className="py-2 text-right font-mono-num">{formatBDT(it.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="text-xs space-y-1 text-right">
              <p>Subtotal: {formatBDT(invoiceOrder.subtotal)}</p>
              <p>Delivery: {formatBDT(invoiceOrder.deliveryCharge)}</p>
              {invoiceOrder.discount > 0 && <p>Discount: -{formatBDT(invoiceOrder.discount)}</p>}
              <p className="text-base font-bold text-gray-900">Grand Total: {formatBDT(invoiceOrder.total)}</p>
            </div>

            <div className="flex justify-end gap-3 pt-4 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Invoice
              </button>
              <button
                type="button"
                onClick={() => setInvoiceOrder(null)}
                className="px-4 py-2 rounded-lg border border-gray-300 text-xs font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
