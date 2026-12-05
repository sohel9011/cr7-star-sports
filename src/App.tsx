import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Heart,
  Menu,
  MessageCircle,
  Search,
  ShoppingBag,
  Star,
  Truck,
  User as UserIcon,
  X,
} from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { CartDrawer, CheckoutModal, OrderConfirmationModal } from './components/CartAndCheckout';
import { CompareModal } from './components/CompareModal';
import { CustomerAccountModal } from './components/CustomerAccountModal';
import { OrderTrackingView } from './components/OrderTrackingView';
import { ProductDetailView } from './components/ProductDetailView';
import { SafeImage } from './components/SafeImage';
import { CatalogSnapshot, getDefaultSnapshot, loadZeroReadCatalog } from './lib/catalogSync';
import {
  DirectCustomer,
  getStoredCustomerSession,
  restoreCustomerSession,
} from './lib/customerAuth';
import {
  auth,
  db,
  googleProvider,
  isBootstrappedAdminEmail,
  handleFirestoreError,
  OperationType,
  sanitizeId,
  testConnection,
  tsToIso,
} from './lib/firebase';
import { formatBDT, t } from './lib/i18n';
import { CartItem, CustomerAddress, Language, Order, Product } from './types';

const CART_KEY = 'cr7_cart_v1';
const RECENT_KEY = 'cr7_recent_v1';
const WISHLIST_KEY = 'cr7_wishlist_v1';
const ADMIN_OPEN_KEY = 'cr7_admin_panel_open_v1';

export default function App() {
  const [snapshot, setSnapshot] = useState<CatalogSnapshot>(() => getDefaultSnapshot());
  const [lang, setLang] = useState<Language>('bn');

  // Auth & User Profile
  const [user, setUser] = useState<User | null>(null);
  const [directCustomer, setDirectCustomer] = useState<DirectCustomer | null>(
    () => getStoredCustomerSession()?.customer || null
  );
  const [authReady, setAuthReady] = useState(false);
  const [isGoogleAdmin, setIsGoogleAdmin] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState<CustomerAddress[]>([]);

  // Cart, Wishlist, Recently Viewed, Compare
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const raw = localStorage.getItem(CART_KEY);
      return raw ? (JSON.parse(raw) as CartItem[]) : [];
    } catch {
      return [];
    }
  });
  const [wishlistIds, setWishlistIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(WISHLIST_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [recentIds, setRecentIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [compareIds, setCompareIds] = useState<string[]>([]);

  // Navigation / Filters / Modals
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedSection, setSelectedSection] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'featured' | 'price_asc' | 'price_desc' | 'discount'>('featured');
  const [bannerIdx, setBannerIdx] = useState(0);

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [trackOpen, setTrackOpen] = useState(false);
  const [trackInitialId, setTrackInitialId] = useState('');
  const [adminOpen, setAdminOpen] = useState<boolean>(() => {
    try {
      return window.location.hash === '#admin' || localStorage.getItem(ADMIN_OPEN_KEY) === '1';
    } catch {
      return false;
    }
  });

  // Newsletter & Feedback
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterDone, setNewsletterDone] = useState(false);
  const [newsletterError, setNewsletterError] = useState('');
  const [authToast, setAuthToast] = useState('');

  // Homepage Review Form state
  const [homeRevProductId, setHomeRevProductId] = useState('');
  const [homeRevAuthor, setHomeRevAuthor] = useState('');
  const [homeRevRating, setHomeRevRating] = useState(5);
  const [homeRevComment, setHomeRevComment] = useState('');
  const [homeRevBusy, setHomeRevBusy] = useState(false);
  const [homeRevStatus, setHomeRevStatus] = useState('');
  const [homeRevError, setHomeRevError] = useState('');

  useEffect(() => {
    const fallbackName = user?.displayName || directCustomer?.name || '';
    if (fallbackName && !homeRevAuthor) {
      setHomeRevAuthor(fallbackName);
    }
  }, [user?.displayName, directCustomer?.name]);

  // Secret 5-click Logo Trigger
  const secretTapCount = useRef(0);
  const secretTapTimer = useRef<number | null>(null);

  const openAdminPanel = useCallback(() => {
    setAdminOpen(true);
    try {
      localStorage.setItem(ADMIN_OPEN_KEY, '1');
      if (window.location.hash !== '#admin') {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#admin`);
      }
    } catch {
      // ignore
    }
  }, []);

  const handleSecretLogoClick = () => {
    secretTapCount.current += 1;
    if (secretTapTimer.current) window.clearTimeout(secretTapTimer.current);
    secretTapTimer.current = window.setTimeout(() => {
      secretTapCount.current = 0;
    }, 2000);
    if (secretTapCount.current >= 5) {
      secretTapCount.current = 0;
      openAdminPanel();
    }
  };

  // Startup connection check, direct customer session restore, & Zero-Read catalog load
  useEffect(() => {
    void testConnection();
    void restoreCustomerSession().then((cust) => {
      setDirectCustomer(cust);
    });
    void loadZeroReadCatalog((fresh) => {
      setSnapshot(fresh);
    }).then((initial) => {
      setSnapshot(initial);
      if (initial.config.defaultLanguage) {
        setLang(initial.config.defaultLanguage);
      }
    });
  }, []);

  // Sync dynamic favicon & title
  useEffect(() => {
    document.title = `${snapshot.config.brandName} — ${lang === 'bn' ? 'আধুনিক ফ্যাশন ও স্পোর্টসওয়্যার' : 'Modern Fashion & Sportswear'}`;
    if (snapshot.config.faviconUrl) {
      const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (link) link.href = snapshot.config.faviconUrl;
    }
  }, [snapshot.config.brandName, snapshot.config.faviconUrl, lang]);

  // Hash & query routes (#track, #track/ID, #admin, ?product=ID)
  useEffect(() => {
    const syncFromUrl = () => {
      const h = window.location.hash;
      if (h === '#admin') {
        openAdminPanel();
      } else if (h.startsWith('#track')) {
        const parts = h.split('/');
        if (parts[1]) setTrackInitialId(parts[1]);
        setTrackOpen(true);
      }
      const sp = new URLSearchParams(window.location.search);
      const pid = sp.get('product');
      if (pid) {
        const found = snapshot.products.find((x) => x.id === pid || x.slug === pid);
        if (found) setSelectedProduct(found);
      } else {
        setSelectedProduct(null);
      }
    };
    syncFromUrl();
    window.addEventListener('hashchange', syncFromUrl);
    window.addEventListener('popstate', syncFromUrl);
    return () => {
      window.removeEventListener('hashchange', syncFromUrl);
      window.removeEventListener('popstate', syncFromUrl);
    };
  }, [snapshot.products]);

  // Auth listener & user profile / admin check
  const loadAddresses = useCallback(async (uid: string) => {
    try {
      const snap = await getDocs(query(collection(db, 'users', uid, 'addresses'), limit(20)));
      setSavedAddresses(
        snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return { ...(data as unknown as CustomerAddress), id: d.id, updatedAt: tsToIso(data.updatedAt) };
        })
      );
    } catch {
      // ignore if none
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      setAuthReady(true);
      if (!fbUser) {
        setIsGoogleAdmin(false);
        setSavedAddresses(directCustomer?.addresses || []);
        return;
      }

      // Check Admin RBAC
      let admin = fbUser.emailVerified && isBootstrappedAdminEmail(fbUser.email);
      if (!admin && fbUser.emailVerified) {
        try {
          const emailLower = (fbUser.email || '').trim().toLowerCase();
          const [admDoc, emailDoc] = await Promise.allSettled([
            getDoc(doc(db, 'admins', fbUser.uid)),
            emailLower ? getDoc(doc(db, 'admin_emails', emailLower)) : Promise.resolve(null),
          ]);
          admin =
            (admDoc.status === 'fulfilled' && admDoc.value.exists()) ||
            (emailDoc.status === 'fulfilled' && Boolean(emailDoc.value?.exists()));
        } catch {
          admin = false;
        }
      }
      setIsGoogleAdmin(Boolean(admin));

      // Upsert user profile safely
      try {
        const uRef = doc(db, 'users', fbUser.uid);
        const existing = await getDoc(uRef);
        if (!existing.exists()) {
          await setDoc(uRef, {
            uid: fbUser.uid,
            displayName: fbUser.displayName || 'Customer',
            email: fbUser.email || '',
            photoURL: fbUser.photoURL || '',
            wishlist: wishlistIds.slice(0, 50),
            orderCount: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const data = existing.data();
          if (Array.isArray(data.wishlist)) {
            setWishlistIds(data.wishlist);
          }
        }
        await loadAddresses(fbUser.uid);
      } catch {
        // non-blocking
      }
    });
    return unsub;
  }, [loadAddresses]);

  useEffect(() => {
    if (!user) {
      setSavedAddresses(directCustomer?.addresses || []);
    }
  }, [user, directCustomer]);

  // Persist local cart / wishlist / recent
  useEffect(() => {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(cart));
    } catch {
      // ignore
    }
  }, [cart]);

  useEffect(() => {
    try {
      localStorage.setItem(WISHLIST_KEY, JSON.stringify(wishlistIds));
    } catch {
      // ignore
    }
  }, [wishlistIds]);

  useEffect(() => {
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(recentIds));
    } catch {
      // ignore
    }
  }, [recentIds]);

  // Banner auto-rotation
  const activeBanners = useMemo(
    () => snapshot.banners.filter((b) => b.active !== false),
    [snapshot.banners]
  );

  useEffect(() => {
    if (activeBanners.length <= 1) return;
    const timer = window.setInterval(() => {
      setBannerIdx((i) => (i + 1) % activeBanners.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [activeBanners.length]);

  const handleGoogleSignIn = async () => {
    setAuthToast('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('popup-closed-by-user')) {
        setAuthToast(
          msg.includes('unauthorized-domain')
            ? lang === 'bn'
              ? 'Google সাইন-ইন এই ডোমেইনে অনুমোদিত নয় — মোবাইল নম্বর ও পাসওয়ার্ড দিয়ে সরাসরি অ্যাকাউন্ট তৈরি বা লগইন করুন।'
              : 'Google Sign-In is not authorized on this domain — please use the direct phone & password account option.'
            : lang === 'bn'
              ? 'Google সাইন-ইন সম্পন্ন করা যায়নি। মোবাইল নম্বর ও পাসওয়ার্ড দিয়ে সরাসরি লগইন করতে পারেন।'
              : 'Google Sign-In could not complete. You can sign in directly using your mobile number and password.'
        );
        window.setTimeout(() => setAuthToast(''), 5000);
      }
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const openProduct = (p: Product) => {
    setSelectedProduct(p);
    setRecentIds((prev) => [p.id, ...prev.filter((id) => id !== p.id)].slice(0, 8));
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('product', p.id);
      window.history.pushState({ productId: p.id }, '', u.pathname + u.search + u.hash);
    } catch {}
    window.scrollTo(0, 0);
  };

  const closeProduct = () => {
    setSelectedProduct(null);
    try {
      const u = new URL(window.location.href);
      u.searchParams.delete('product');
      window.history.pushState({ productId: null }, '', u.pathname + u.search + u.hash);
    } catch {}
  };

  const toggleWishlist = async (productId: string) => {
    const next = wishlistIds.includes(productId)
      ? wishlistIds.filter((id) => id !== productId)
      : [productId, ...wishlistIds].slice(0, 50);
    setWishlistIds(next);
    if (user && authReady) {
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          wishlist: next,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // local state already updated
      }
    }
  };

  const toggleCompare = (productId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(productId)) return prev.filter((id) => id !== productId);
      if (prev.length >= 3) return [...prev.slice(1), productId];
      return [...prev, productId];
    });
  };

  const addMultipleToCart = (newItems: CartItem[], goCheckout = false) => {
    setCart((prev) => {
      const next = [...prev];
      for (const item of newItems) {
        const idx = next.findIndex((i) => i.key === item.key);
        if (idx >= 0) {
          next[idx] = { ...next[idx], qty: next[idx].qty + item.qty, unitPrice: item.unitPrice };
        } else {
          next.push(item);
        }
      }
      return next;
    });
    if (goCheckout) {
      setCheckoutOpen(true);
    } else {
      setCartOpen(true);
    }
  };

  const handleSubmitReview = async (
    productId: string,
    rating: number,
    comment: string,
    authorName?: string
  ) => {
    const prod = snapshot.products.find((p) => p.id === productId);
    const cleanAuthor = (authorName || user?.displayName || 'Customer').trim().slice(0, 100);
    const cleanComment = comment.trim().slice(0, 1000);
    const uid = user ? user.uid : 'guest';
    const id = sanitizeId(`rev_${uid === 'guest' ? 'guest' : uid.slice(0, 8)}_${Date.now()}`);
    try {
      await setDoc(doc(db, 'reviews', id), {
        id,
        productId,
        productName: prod?.nameBn || prod?.nameEn || productId,
        userId: uid,
        authorName: cleanAuthor || 'Customer',
        rating: Math.max(1, Math.min(5, Math.round(rating))),
        comment: cleanComment,
        approved: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `reviews/${id}`);
    }
  };

  const handleHomepageReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setHomeRevError('');
    setHomeRevStatus('');
    const targetPid = homeRevProductId || activeProducts[0]?.id;
    const cleanAuthor = (homeRevAuthor || user?.displayName || '').trim();
    const cleanComment = homeRevComment.trim();
    if (!targetPid) {
      setHomeRevError(lang === 'bn' ? 'একটি পণ্য নির্বাচন করুন।' : 'Please select a product.');
      return;
    }
    if (cleanAuthor.length < 2) {
      setHomeRevError(lang === 'bn' ? 'অনুগ্রহ করে আপনার নাম লিখুন।' : 'Please enter your name.');
      return;
    }
    if (cleanComment.length < 2) {
      setHomeRevError(lang === 'bn' ? 'অনুগ্রহ করে আপনার মতামত লিখুন।' : 'Please enter your review comment.');
      return;
    }
    setHomeRevBusy(true);
    try {
      await handleSubmitReview(targetPid, homeRevRating, cleanComment, cleanAuthor);
      setHomeRevComment('');
      setHomeRevStatus(
        lang === 'bn'
          ? 'ধন্যবাদ! আপনার রিভিউ জমা হয়েছে এবং অ্যাডমিন অনুমোদনের পর প্রকাশিত হবে।'
          : 'Thank you! Your review has been submitted for admin approval.'
      );
    } catch {
      setHomeRevError(
        lang === 'bn'
          ? 'রিভিউ জমা দিতে সমস্যা হয়েছে। আবার চেষ্টা করুন।'
          : 'Could not submit review. Please try again.'
      );
    } finally {
      setHomeRevBusy(false);
    }
  };

  const handleQuickAddToCart = (p: Product) => {
    if (p.stock <= 0) return;
    const img = p.images?.[0];
    const size = p.sizes?.[0] || 'Free Size';
    const colorName = img?.colorName || p.colors?.[0] || 'Default';
    const colorNameBn = img?.colorNameBn || colorName;
    addMultipleToCart(
      [
        {
          key: `${p.id}::${colorName}::${size}`,
          productId: p.id,
          nameEn: p.nameEn,
          nameBn: p.nameBn,
          image: img?.url || '/src/assets/images/product_jersey_pro_1796458590147.jpg',
          colorName,
          colorNameBn,
          size,
          qty: 1,
          unitPrice: p.salePrice,
          regularPrice: p.regularPrice,
          wholesalePrice: p.wholesalePrice,
          minWholesaleQty: p.minWholesaleQty,
        },
      ],
      false
    );
  };

  const handleNewsletterSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewsletterError('');
    setNewsletterDone(false);
    const em = newsletterEmail.trim().toLowerCase();
    if (!em.includes('@') || em.length < 4) {
      setNewsletterError(lang === 'bn' ? 'সঠিক ইমেইল ঠিকানা লিখুন।' : 'Please enter a valid email.');
      return;
    }
    const id = sanitizeId(`sub_${Date.now()}_${em.split('@')[0]}`);
    try {
      await setDoc(doc(db, 'newsletter', id), {
        id,
        email: em,
        language: lang,
        createdAt: serverTimestamp(),
      });
      setNewsletterEmail('');
      setNewsletterDone(true);
    } catch {
      setNewsletterError(lang === 'bn' ? 'সাবস্ক্রাইব করা যায়নি। আবার চেষ্টা করুন।' : 'Subscription failed. Please try again.');
    }
  };

  const activeProducts = useMemo(
    () => snapshot.products.filter((p) => p.active !== false),
    [snapshot.products]
  );

  const isFilteredView =
    searchQuery.trim() !== '' || selectedCategory !== 'all' || selectedSection !== 'all' || sortBy !== 'featured';

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = activeProducts.filter((p) => {
      const matchCat = selectedCategory === 'all' || p.categoryId === selectedCategory;
      const matchSec = selectedSection === 'all' || (p.sections || []).includes(selectedSection);
      const matchQ =
        !q ||
        p.nameEn.toLowerCase().includes(q) ||
        p.nameBn.toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q);
      return matchCat && matchSec && matchQ;
    });

    if (sortBy === 'price_asc') return [...list].sort((a, b) => a.salePrice - b.salePrice);
    if (sortBy === 'price_desc') return [...list].sort((a, b) => b.salePrice - a.salePrice);
    if (sortBy === 'discount') {
      return [...list].sort((a, b) => (b.discountPercent || 0) - (a.discountPercent || 0));
    }
    return list;
  }, [activeProducts, searchQuery, selectedCategory, selectedSection, sortBy]);

  const totalCartItems = cart.reduce((sum, i) => sum + i.qty, 0);
  const { config } = snapshot;

  const renderProductCard = (p: Product) => {
    const wishlisted = wishlistIds.includes(p.id);
    const compared = compareIds.includes(p.id);
    const discountPct =
      p.discountPercent ||
      (p.regularPrice > p.salePrice
        ? Math.round(((p.regularPrice - p.salePrice) / p.regularPrice) * 100)
        : 0);

    return (
      <article
        key={p.id}
        className="group bg-white border border-gray-200 rounded-xl overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
      >
        <div className="relative aspect-[4/3] bg-gray-100 overflow-hidden">
          <button
            type="button"
            onClick={() => openProduct(p)}
            className="w-full h-full block text-left"
          >
            <SafeImage
              src={p.images?.[0]?.url}
              alt={lang === 'bn' ? p.nameBn : p.nameEn}
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
          </button>
          {discountPct > 0 && (
            <span className="absolute top-2.5 left-2.5 px-2 py-0.5 bg-[#C81E1E] text-white text-[11px] font-bold font-mono-num rounded">
              -{discountPct}%
            </span>
          )}
          <div className="absolute top-2.5 right-2.5 flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => void toggleWishlist(p.id)}
              className={`p-1.5 rounded-lg bg-white/95 border border-gray-200 transition-colors ${
                wishlisted ? 'text-red-600' : 'text-gray-600 hover:text-gray-900'
              }`}
              aria-label="Wishlist"
            >
              <Heart className={`w-3.5 h-3.5 ${wishlisted ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => toggleCompare(p.id)}
              className={`p-1.5 rounded-lg border transition-colors ${
                compared
                  ? 'bg-gray-900 text-white border-gray-900'
                  : 'bg-white/95 text-gray-600 border-gray-200 hover:text-gray-900'
              }`}
              aria-label="Compare"
              title={t(lang, 'compare')}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="p-4 flex-1 flex flex-col justify-between space-y-2.5">
          <div>
            <div className="text-[11px] text-gray-500 flex items-center gap-1.5">
              <span className="truncate">{lang === 'bn' ? p.categoryNameBn : p.categoryNameEn}</span>
              <span aria-hidden="true">·</span>
              <span className={p.stock > 0 ? 'text-emerald-700 font-medium' : 'text-red-600'}>
                {p.stock > 0 ? t(lang, 'inStock') : t(lang, 'outOfStock')}
              </span>
            </div>
            <button
              type="button"
              onClick={() => openProduct(p)}
              className="mt-1 text-sm font-bold text-gray-900 text-left line-clamp-2 hover:underline"
            >
              {lang === 'bn' ? p.nameBn : p.nameEn}
            </button>
          </div>

          <div className="space-y-1">
            <div className="flex items-baseline gap-2">
              <span className="text-base font-bold font-mono-num text-gray-900">{formatBDT(p.salePrice)}</span>
              {p.regularPrice > p.salePrice && (
                <span className="text-xs text-gray-400 line-through font-mono-num">
                  {formatBDT(p.regularPrice)}
                </span>
              )}
            </div>
            {p.wholesalePrice && p.wholesalePrice > 0 && (
              <p className="text-[11px] text-gray-500">
                {t(lang, 'wholesale')}: <span className="font-mono-num font-semibold text-gray-700">{formatBDT(p.wholesalePrice)}</span> ({p.minWholesaleQty || 5}+)
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openProduct(p)}
              className="flex-1 py-2 px-2.5 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 transition-colors"
            >
              {lang === 'bn' ? 'শপ নাও' : 'Order Now'}
            </button>
            <button
              type="button"
              disabled={p.stock <= 0}
              onClick={() => handleQuickAddToCart(p)}
              className="py-2 px-3 rounded-lg border border-gray-300 text-gray-900 text-xs font-semibold hover:bg-gray-50 disabled:opacity-40 shrink-0"
              title={t(lang, 'addToCart')}
            >
              + {t(lang, 'cart')}
            </button>
          </div>
        </div>
      </article>
    );
  };

  const sectionConfigs: Array<{ key: keyof typeof config.sections; tag: string; title: string }> = [
    { key: 'mensFashion', tag: 'mens', title: t(lang, 'mensFashion') },
    { key: 'womensFashion', tag: 'womens', title: t(lang, 'womensFashion') },
    { key: 'newArrivals', tag: 'new_arrivals', title: t(lang, 'newArrivals') },
    { key: 'bestSellers', tag: 'best_sellers', title: t(lang, 'bestSellers') },
    { key: 'specialCollection', tag: 'special', title: t(lang, 'specialCollection') },
    { key: 'featured', tag: 'featured', title: t(lang, 'featured') },
    { key: 'trending', tag: 'trending', title: t(lang, 'trending') },
    { key: 'discountDeals', tag: 'deals', title: t(lang, 'discountDeals') },
    { key: 'youMayLike', tag: 'you_may_like', title: t(lang, 'youMayLike') },
  ];

  const recentProducts = recentIds
    .map((id) => activeProducts.find((p) => p.id === id))
    .filter((p): p is Product => Boolean(p));

  const compareProducts = compareIds
    .map((id) => activeProducts.find((p) => p.id === id))
    .filter((p): p is Product => Boolean(p));

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAFA] text-[#111827]">
      {!selectedProduct && (
        <>
      {/* Mega Announcement Bar (Non-sticky to respect 15% mobile sticky cap) */}
      {config.announcementActive && (
        <div
          className="text-white text-xs py-2 px-4 text-center font-medium"
          style={{ backgroundColor: config.primaryColor || '#111827' }}
        >
          {lang === 'bn' ? config.announcementBn : config.announcementEn}
        </div>
      )}

      {/* Sticky 3-Zone Header */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Brand Logo + Wordmark (5 clicks triggers Admin) */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-1.5 -ml-1.5 text-gray-700"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                handleSecretLogoClick();
                setSelectedCategory('all');
                setSelectedSection('all');
                setSearchQuery('');
              }}
              className="flex items-center gap-2 text-left whitespace-nowrap shrink-0"
            >
              <SafeImage
                src={config.logoUrl}
                alt={config.brandName}
                fallbackLabel="CR7"
                className="h-8 w-8 rounded-md object-contain"
              />
              <span className="font-display text-base sm:text-lg font-bold tracking-tight text-gray-900">
                {config.brandName}
              </span>
            </button>
          </div>

          {/* Zone 2: Concise Single-Line Nav Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-gray-600">
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('all');
                setSelectedSection('all');
                document.getElementById('shop-section')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="hover:text-gray-900 whitespace-nowrap shrink-0"
            >
              {t(lang, 'shop')}
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedSection('mens');
                setSelectedCategory('all');
                document.getElementById('shop-section')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="hover:text-gray-900 whitespace-nowrap shrink-0"
            >
              {t(lang, 'mensFashion')}
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedSection('womens');
                setSelectedCategory('all');
                document.getElementById('shop-section')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="hover:text-gray-900 whitespace-nowrap shrink-0"
            >
              {t(lang, 'womensFashion')}
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.hash = '#track';
                setTrackOpen(true);
              }}
              className="hover:text-gray-900 whitespace-nowrap shrink-0"
            >
              {t(lang, 'trackOrder')}
            </button>
          </nav>

          {/* Zone 3: Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen((s) => !s)}
              className="p-2 rounded-lg text-gray-700 hover:bg-gray-100"
              aria-label="Search"
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setLang((l) => (l === 'bn' ? 'en' : 'bn'))}
              className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-bold text-gray-800 hover:bg-gray-50 whitespace-nowrap shrink-0"
            >
              {lang === 'bn' ? 'EN' : 'বাংলা'}
            </button>

            {compareIds.length > 0 && (
              <button
                type="button"
                onClick={() => setCompareOpen(true)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 whitespace-nowrap shrink-0"
                aria-label={t(lang, 'compare')}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span className="font-mono-num">{compareIds.length}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              className="p-2 rounded-lg text-gray-700 hover:bg-gray-100"
              aria-label={t(lang, 'account')}
            >
              <UserIcon className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span className="font-mono-num">{totalCartItems}</span>
            </button>
          </div>
        </div>

        {/* Expandable Search Bar */}
        {searchOpen && (
          <div className="border-t border-gray-200 bg-white px-4 py-3">
            <div className="max-w-3xl mx-auto flex gap-2">
              <input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(lang, 'searchPlaceholder')}
                className="flex-1 rounded-xl border border-gray-300 px-4 py-2 text-sm focus:outline-none focus:border-gray-900"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="px-3 py-2 text-xs font-semibold text-gray-600"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}
        {authToast && (
          <div className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-medium text-amber-900">
            {authToast}
          </div>
        )}
      </header>

      <main className="flex-1 space-y-12 pb-16">
        {/* Hero Banner Slider */}
        {config.sections.heroBanner && activeBanners.length > 0 && !isFilteredView && (
          <section className="relative bg-gray-900 text-white overflow-hidden">
            <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 items-stretch min-h-[380px] sm:min-h-[460px]">
              <div className="lg:col-span-6 p-6 sm:p-12 flex flex-col justify-center space-y-5 z-10">
                <span className="text-xs font-semibold tracking-wider uppercase text-gray-300">
                  {config.brandName} · Bangladesh
                </span>
                <h1 className="font-display text-3xl sm:text-5xl font-bold leading-[1.12] text-balance">
                  {lang === 'bn'
                    ? activeBanners[bannerIdx % activeBanners.length].titleBn
                    : activeBanners[bannerIdx % activeBanners.length].titleEn}
                </h1>
                <p className="text-sm sm:text-base text-gray-300 max-w-xl leading-relaxed">
                  {lang === 'bn'
                    ? activeBanners[bannerIdx % activeBanners.length].subtitleBn
                    : activeBanners[bannerIdx % activeBanners.length].subtitleEn}
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const target = activeBanners[bannerIdx % activeBanners.length].targetCategory || 'all';
                      setSelectedCategory(target);
                      document.getElementById('shop-section')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="px-6 py-3 rounded-xl text-sm font-bold text-white transition-colors"
                    style={{ backgroundColor: config.accentColor || '#C81E1E' }}
                  >
                    {lang === 'bn'
                      ? activeBanners[bannerIdx % activeBanners.length].ctaBn || 'এখনই কিনুন'
                      : activeBanners[bannerIdx % activeBanners.length].ctaEn || 'Shop Now'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrackOpen(true)}
                    className="px-5 py-3 rounded-xl border border-white/25 text-sm font-semibold hover:bg-white/10 transition-colors flex items-center gap-2"
                  >
                    <Truck className="w-4 h-4" />
                    {t(lang, 'trackOrder')}
                  </button>
                </div>
              </div>
              <div className="lg:col-span-6 relative min-h-[260px] lg:h-full">
                <SafeImage
                  src={activeBanners[bannerIdx % activeBanners.length].image}
                  alt={activeBanners[bannerIdx % activeBanners.length].titleEn}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-gray-900/60 via-transparent to-transparent lg:bg-gradient-to-r lg:from-gray-900 lg:via-transparent" />
              </div>
            </div>

            {activeBanners.length > 1 && (
              <div className="absolute bottom-4 right-4 flex items-center gap-2 z-20">
                <button
                  type="button"
                  onClick={() => setBannerIdx((i) => (i - 1 + activeBanners.length) % activeBanners.length)}
                  className="p-2 rounded-lg bg-black/50 text-white hover:bg-black/75"
                  aria-label="Previous slide"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setBannerIdx((i) => (i + 1) % activeBanners.length)}
                  className="p-2 rounded-lg bg-black/50 text-white hover:bg-black/75"
                  aria-label="Next slide"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </section>
        )}

        {/* Categories Grid */}
        {config.sections.categories && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-gray-900">{t(lang, 'categories')}</h2>
              {selectedCategory !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className="text-xs font-semibold text-[#C81E1E] hover:underline"
                >
                  {t(lang, 'allProducts')}
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {snapshot.categories
                .filter((c) => c.active !== false)
                .map((cat) => {
                  const active = selectedCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategory(active ? 'all' : cat.id)}
                      className={`group rounded-xl border overflow-hidden text-left transition-all ${
                        active ? 'border-gray-900 ring-1 ring-gray-900' : 'border-gray-200 bg-white hover:border-gray-400'
                      }`}
                    >
                      <div className="aspect-[4/3] bg-gray-100 overflow-hidden">
                        <SafeImage
                          src={cat.image}
                          alt={cat.nameEn}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      </div>
                      <div className="p-2.5">
                        <p className="text-xs font-bold text-gray-900 truncate">
                          {lang === 'bn' ? cat.nameBn : cat.nameEn}
                        </p>
                      </div>
                    </button>
                  );
                })}
            </div>
          </section>
        )}

        {/* Shop Filter Toolbar */}
        <section id="shop-section" className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
          <div className="p-4 rounded-xl bg-white border border-gray-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('all');
                  setSelectedSection('all');
                  setSearchQuery('');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  selectedSection === 'all' && selectedCategory === 'all'
                    ? 'bg-gray-900 text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                {t(lang, 'allProducts')}
              </button>
              {[
                { id: 'new_arrivals', label: t(lang, 'newArrivals') },
                { id: 'best_sellers', label: t(lang, 'bestSellers') },
                { id: 'deals', label: t(lang, 'discountDeals') },
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setSelectedSection((s) => (s === pill.id ? 'all' : pill.id))}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    selectedSection === pill.id
                      ? 'bg-gray-900 text-white'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(lang, 'searchPlaceholder')}
                className="flex-1 sm:w-56 rounded-lg border border-gray-300 px-3 py-1.5 text-xs focus:outline-none focus:border-gray-900"
              />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs bg-white font-medium"
              >
                <option value="featured">{lang === 'bn' ? 'সাজানো: ফিচার্ড' : 'Sort: Featured'}</option>
                <option value="price_asc">{lang === 'bn' ? 'দাম: কম থেকে বেশি' : 'Price: Low to High'}</option>
                <option value="price_desc">{lang === 'bn' ? 'দাম: বেশি থেকে কম' : 'Price: High to Low'}</option>
                <option value="discount">{lang === 'bn' ? 'সর্বোচ্চ ডিসকাউন্ট' : 'Highest Discount'}</option>
              </select>
            </div>
          </div>

          {/* Filtered Shop Grid OR Dynamic Homepage Sections */}
          {isFilteredView ? (
            filteredProducts.length === 0 ? (
              <div className="p-12 text-center bg-white rounded-xl border border-gray-200 text-sm text-gray-500">
                {lang === 'bn' ? 'কোনো পণ্য পাওয়া যায়নি।' : 'No matching products found.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredProducts.map(renderProductCard)}
              </div>
            )
          ) : (
            <div className="space-y-12">
              {sectionConfigs.map((sec) => {
                if (!config.sections[sec.key]) return null;
                const items = activeProducts.filter((p) => (p.sections || []).includes(sec.tag));
                if (items.length === 0) return null;
                return (
                  <div key={sec.key} className="space-y-4">
                    <div className="flex items-center justify-between border-b border-gray-200 pb-2.5">
                      <h2 className="text-xl font-bold text-gray-900">{sec.title}</h2>
                      <button
                        type="button"
                        onClick={() => setSelectedSection(sec.tag)}
                        className="text-xs font-semibold text-gray-600 hover:text-gray-900"
                      >
                        {lang === 'bn' ? 'সব দেখুন →' : 'View All →'}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                      {items.slice(0, 6).map(renderProductCard)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Recently Viewed */}
        {recentProducts.length > 0 && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-4">
            <h2 className="text-lg font-bold text-gray-900">{t(lang, 'recentlyViewed')}</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {recentProducts.slice(0, 4).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => openProduct(p)}
                  className="p-3 rounded-xl bg-white border border-gray-200 flex items-center gap-3 text-left hover:border-gray-400"
                >
                  <SafeImage
                    src={p.images?.[0]?.url}
                    alt={p.nameEn}
                    className="w-12 h-12 rounded-lg object-cover shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-gray-900 truncate">{lang === 'bn' ? p.nameBn : p.nameEn}</p>
                    <p className="text-xs font-mono-num text-gray-600">{formatBDT(p.salePrice)}</p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Approved Customer Reviews + Direct Homepage Review Form */}
        {config.sections.reviews && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-bold text-gray-900">{t(lang, 'customerReviews')}</h2>
              <span className="text-xs text-gray-500">
                {lang === 'bn' ? 'যেকোনো পণ্যের উপর আপনার অভিজ্ঞতা শেয়ার করুন' : 'Share your experience on any product'}
              </span>
            </div>

            {snapshot.reviews.filter((r) => r.approved !== false).length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {snapshot.reviews
                  .filter((r) => r.approved !== false)
                  .slice(0, 6)
                  .map((rev) => (
                    <div key={rev.id} className="p-5 bg-white rounded-xl border border-gray-200 space-y-2.5">
                      <div className="flex items-center justify-between text-xs text-gray-500">
                        <span className="font-bold text-gray-900">{rev.authorName}</span>
                        <span className="inline-flex items-center gap-0.5 text-amber-500 font-bold">
                          <Star className="w-3.5 h-3.5 fill-current" />
                          {rev.rating}
                        </span>
                      </div>
                      <p className="text-sm text-gray-700 leading-relaxed">{rev.comment}</p>
                      {rev.productName && <p className="text-[11px] text-gray-400">{rev.productName}</p>}
                    </div>
                  ))}
              </div>
            )}

            {/* Direct Homepage Review Submission Form */}
            {activeProducts.length > 0 && (
              <form
                onSubmit={handleHomepageReviewSubmit}
                className="p-5 sm:p-6 bg-white rounded-2xl border border-gray-200 grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
              >
                <div className="md:col-span-3 space-y-1">
                  <label className="block text-xs font-semibold text-gray-700">
                    {lang === 'bn' ? 'পণ্য নির্বাচন করুন' : 'Select Product'}
                  </label>
                  <select
                    value={homeRevProductId || activeProducts[0]?.id || ''}
                    onChange={(e) => setHomeRevProductId(e.target.value)}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs bg-white focus:outline-none focus:border-gray-900"
                  >
                    {activeProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {lang === 'bn' ? p.nameBn : p.nameEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-2 space-y-1">
                  <label className="block text-xs font-semibold text-gray-700">
                    {lang === 'bn' ? 'আপনার নাম *' : 'Your Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    value={homeRevAuthor}
                    onChange={(e) => setHomeRevAuthor(e.target.value)}
                    placeholder={lang === 'bn' ? 'আপনার নাম' : 'Your name'}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs focus:outline-none focus:border-gray-900"
                  />
                </div>

                <div className="md:col-span-2 space-y-1">
                  <label className="block text-xs font-semibold text-gray-700">
                    {lang === 'bn' ? 'রেটিং' : 'Rating'}
                  </label>
                  <div className="flex items-center gap-1 py-1.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setHomeRevRating(star)}
                        aria-label={`Rate ${star}`}
                      >
                        <Star
                          className={`w-4 h-4 ${
                            star <= homeRevRating ? 'fill-amber-400 text-amber-400' : 'text-gray-300'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="md:col-span-3 space-y-1">
                  <label className="block text-xs font-semibold text-gray-700">
                    {lang === 'bn' ? 'আপনার রিভিউ *' : 'Review Comment *'}
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={500}
                    value={homeRevComment}
                    onChange={(e) => setHomeRevComment(e.target.value)}
                    placeholder={lang === 'bn' ? 'পণ্যের মান সম্পর্কে লিখুন...' : 'Write your review...'}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs focus:outline-none focus:border-gray-900"
                  />
                </div>

                <div className="md:col-span-2">
                  <button
                    type="submit"
                    disabled={homeRevBusy}
                    className="w-full py-2.5 px-4 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 disabled:opacity-50"
                  >
                    {homeRevBusy
                      ? lang === 'bn'
                        ? 'জমা হচ্ছে...'
                        : 'Submitting...'
                      : lang === 'bn'
                        ? 'রিভিউ জমা দিন'
                        : 'Submit Review'}
                  </button>
                </div>

                {(homeRevStatus || homeRevError) && (
                  <div className="md:col-span-12">
                    {homeRevStatus && <p className="text-xs font-medium text-emerald-700">{homeRevStatus}</p>}
                    {homeRevError && <p className="text-xs font-medium text-red-600">{homeRevError}</p>}
                  </div>
                )}
              </form>
            )}
          </section>
        )}

        {/* Social Feed */}
        {config.sections.socialPosts && snapshot.socialPosts.length > 0 && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-4">
            <h2 className="text-xl font-bold text-gray-900">{t(lang, 'socialFeed')}</h2>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {snapshot.socialPosts
                .filter((s) => s.active !== false)
                .map((sp) => (
                  <a
                    key={sp.id}
                    href={sp.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group relative aspect-[4/3] rounded-xl overflow-hidden border border-gray-200 bg-gray-900"
                  >
                    <SafeImage
                      src={sp.image}
                      alt={sp.captionEn || sp.platform}
                      className="w-full h-full object-cover opacity-90 group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent p-3.5 flex flex-col justify-end text-white">
                      <span className="text-[10px] uppercase font-bold tracking-wider text-white/80">
                        {sp.platform}
                      </span>
                      <p className="text-xs font-semibold line-clamp-2">
                        {lang === 'bn' ? sp.captionBn || sp.captionEn : sp.captionEn || sp.captionBn}
                      </p>
                    </div>
                  </a>
                ))}
            </div>
          </section>
        )}

        {/* Newsletter */}
        {config.sections.newsletter && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="p-6 sm:p-10 rounded-2xl bg-gray-900 text-white flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-1.5 max-w-xl">
                <h2 className="text-xl sm:text-2xl font-bold text-balance">{t(lang, 'newsletterTitle')}</h2>
                <p className="text-xs sm:text-sm text-gray-300">{t(lang, 'newsletterSub')}</p>
              </div>
              <form onSubmit={handleNewsletterSubscribe} className="flex gap-2 w-full md:w-auto">
                <input
                  type="email"
                  required
                  value={newsletterEmail}
                  onChange={(e) => setNewsletterEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="flex-1 md:w-64 rounded-xl bg-white text-gray-900 px-4 py-2.5 text-sm focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl font-semibold text-sm text-white shrink-0"
                  style={{ backgroundColor: config.accentColor || '#C81E1E' }}
                >
                  {t(lang, 'subscribe')}
                </button>
              </form>
            </div>
            {newsletterDone && (
              <p className="text-xs text-emerald-700 font-semibold mt-2">{t(lang, 'subscribedOk')}</p>
            )}
            {newsletterError && (
              <p className="text-xs text-red-600 font-semibold mt-2">{newsletterError}</p>
            )}
          </section>
        )}
      </main>

      {/* Clean Footer with Secret 5-Click Logo Trigger */}
      <footer className="bg-white border-t border-gray-200 py-10 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-4 gap-8 text-xs text-gray-600">
          <div className="space-y-3">
            <button
              type="button"
              onClick={handleSecretLogoClick}
              className="flex items-center gap-2 text-left"
              aria-label={config.brandName}
            >
              <SafeImage
                src={config.logoUrl}
                alt={config.brandName}
                fallbackLabel="CR7"
                className="h-9 w-9 rounded-md object-contain"
              />
              <span className="font-display text-base font-bold text-gray-900">{config.brandName}</span>
            </button>
            <p>{lang === 'bn' ? config.social.addressBn : config.social.addressEn}</p>
          </div>

          <div className="space-y-2">
            <p className="font-bold text-gray-900 uppercase">{t(lang, 'shop')}</p>
            <button
              type="button"
              onClick={() => setSelectedSection('mens')}
              className="block hover:text-gray-900"
            >
              {t(lang, 'mensFashion')}
            </button>
            <button
              type="button"
              onClick={() => setSelectedSection('womens')}
              className="block hover:text-gray-900"
            >
              {t(lang, 'womensFashion')}
            </button>
            <button
              type="button"
              onClick={() => setTrackOpen(true)}
              className="block hover:text-gray-900"
            >
              {t(lang, 'trackOrder')}
            </button>
          </div>

          <div className="space-y-2">
            <p className="font-bold text-gray-900 uppercase">Contact</p>
            <p className="font-mono-num">{config.social.phone}</p>
            <p>{config.social.email}</p>
            <a
              href={`https://wa.me/${(config.social.whatsapp || '').replace(/[^0-9]/g, '')}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-emerald-700 font-semibold hover:underline"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              WhatsApp Support
            </a>
          </div>

          <div className="space-y-2">
            <p className="font-bold text-gray-900 uppercase">Social</p>
            <div className="flex flex-wrap gap-3">
              <a href={config.social.facebook} target="_blank" rel="noopener noreferrer" className="hover:text-gray-900">
                Facebook
              </a>
              <a href={config.social.instagram} target="_blank" rel="noopener noreferrer" className="hover:text-gray-900">
                Instagram
              </a>
              <a href={config.social.tiktok} target="_blank" rel="noopener noreferrer" className="hover:text-gray-900">
                TikTok
              </a>
              <a href={config.social.youtube} target="_blank" rel="noopener noreferrer" className="hover:text-gray-900">
                YouTube
              </a>
            </div>
          </div>
        </div>
        <div className="max-w-7xl mx-auto mt-8 pt-6 border-t border-gray-100 text-xs text-gray-400 flex flex-wrap justify-between gap-2">
          <span>© {new Date().getFullYear()} {config.brandName}. All rights reserved.</span>
          <span>Steadfast Express · Nationwide Bangladesh Delivery</span>
        </div>
      </footer>

      {/* Mobile Drawer Menu */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex">
          <div className="w-72 bg-white h-full p-5 flex flex-col justify-between">
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-gray-200 pb-3">
                <span className="font-display font-bold text-base">{config.brandName}</span>
                <button type="button" onClick={() => setMobileMenuOpen(false)}>
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-2 text-sm font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('all');
                    setSelectedSection('all');
                    setMobileMenuOpen(false);
                  }}
                  className="block w-full text-left py-2"
                >
                  {t(lang, 'allProducts')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSection('mens');
                    setMobileMenuOpen(false);
                  }}
                  className="block w-full text-left py-2"
                >
                  {t(lang, 'mensFashion')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSection('womens');
                    setMobileMenuOpen(false);
                  }}
                  className="block w-full text-left py-2"
                >
                  {t(lang, 'womensFashion')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTrackOpen(true);
                    setMobileMenuOpen(false);
                  }}
                  className="block w-full text-left py-2"
                >
                  {t(lang, 'trackOrder')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCompareOpen(true);
                    setMobileMenuOpen(false);
                  }}
                  className="block w-full text-left py-2"
                >
                  {t(lang, 'compare')} ({compareIds.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAccountOpen(true);
                    setMobileMenuOpen(false);
                  }}
                  className="block w-full text-left py-2"
                >
                  {t(lang, 'account')}
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLang((l) => (l === 'bn' ? 'en' : 'bn'))}
              className="py-2.5 rounded-xl border border-gray-300 text-xs font-bold"
            >
              {lang === 'bn' ? 'Switch to English' : 'বাংলায় দেখুন'}
            </button>
          </div>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

        </>
      )}

      {/* Modals & Drawers */}
      {selectedProduct && (
        <ProductDetailView
          product={selectedProduct}
          lang={lang}
          config={config}
          reviews={snapshot.reviews}
          isWishlisted={wishlistIds.includes(selectedProduct.id)}
          onToggleWishlist={(id) => void toggleWishlist(id)}
          onClose={closeProduct}
          onAddMultipleToCart={addMultipleToCart}
          onSubmitReview={handleSubmitReview}
          onSignIn={handleGoogleSignIn}
          authorDefaultName={user?.displayName || directCustomer?.name || ''}
          isSignedIn={Boolean(user || directCustomer)}
        />
      )}

      <CartDrawer
        open={cartOpen}
        lang={lang}
        items={cart}
        onClose={() => setCartOpen(false)}
        onUpdateQty={(key, delta) =>
          setCart((prev) =>
            prev
              .map((it) => (it.key === key ? { ...it, qty: Math.max(0, it.qty + delta) } : it))
              .filter((it) => it.qty > 0)
          )
        }
        onRemoveItem={(key) => setCart((prev) => prev.filter((it) => it.key !== key))}
        onProceedCheckout={() => {
          setCartOpen(false);
          setCheckoutOpen(true);
        }}
      />

      <CheckoutModal
        open={checkoutOpen}
        lang={lang}
        items={cart}
        config={config}
        user={user}
        directCustomer={directCustomer}
        savedAddresses={savedAddresses}
        onClose={() => setCheckoutOpen(false)}
        onOrderSuccess={(ord) => {
          setCheckoutOpen(false);
          setCart([]);
          setConfirmedOrder(ord);
        }}
      />

      <OrderConfirmationModal
        order={confirmedOrder}
        lang={lang}
        onClose={() => setConfirmedOrder(null)}
        onTrackOrder={(orderId) => {
          setTrackInitialId(orderId);
          setTrackOpen(true);
        }}
      />

      <OrderTrackingView
        open={trackOpen}
        initialOrderId={trackInitialId}
        lang={lang}
        config={config}
        onClose={() => {
          setTrackOpen(false);
          if (window.location.hash.startsWith('#track')) {
            window.history.replaceState(null, '', window.location.pathname);
          }
        }}
      />

      <CustomerAccountModal
        open={accountOpen}
        lang={lang}
        user={user}
        directCustomer={directCustomer}
        onDirectCustomerChange={(cust) => setDirectCustomer(cust)}
        wishlistIds={wishlistIds}
        products={activeProducts}
        savedAddresses={savedAddresses}
        onRefreshAddresses={async () => {
          if (user) await loadAddresses(user.uid);
        }}
        onSignIn={handleGoogleSignIn}
        onSignOut={handleSignOut}
        onClose={() => setAccountOpen(false)}
        onOpenProduct={openProduct}
        onToggleWishlist={(id) => void toggleWishlist(id)}
      />

      <CompareModal
        open={compareOpen}
        lang={lang}
        products={compareProducts}
        onClose={() => setCompareOpen(false)}
        onRemove={(id) => setCompareIds((prev) => prev.filter((x) => x !== id))}
        onOpenProduct={openProduct}
      />

      <AdminDashboard
        open={adminOpen}
        user={user}
        isGoogleAdmin={isGoogleAdmin}
        snapshot={snapshot}
        onClose={() => {
          setAdminOpen(false);
          try {
            localStorage.removeItem(ADMIN_OPEN_KEY);
          } catch {
            // ignore
          }
          if (window.location.hash === '#admin') {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
          }
        }}
        onSnapshotUpdated={(next) => setSnapshot(next)}
        onGoogleAdminSignIn={handleGoogleSignIn}
      />
    </div>
  );
}
