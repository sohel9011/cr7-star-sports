import { collection, doc, getDoc, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import {
  DEFAULT_BANNERS,
  DEFAULT_CATEGORIES,
  DEFAULT_PRODUCTS,
  DEFAULT_REVIEWS,
  DEFAULT_SOCIAL_POSTS,
  DEFAULT_STORE_CONFIG,
} from '../data/defaultCatalog';
import { Banner, Category, Product, Review, SocialPost, StoreConfig } from '../types';
import { db, tsToIso } from './firebase';

const CACHE_KEY = 'cr7_star_sports_catalog_v1';

export interface CatalogSnapshot {
  version: number;
  updatedAt: string;
  config: StoreConfig;
  categories: Category[];
  banners: Banner[];
  products: Product[];
  reviews: Review[];
  socialPosts: SocialPost[];
}

export function getDefaultSnapshot(): CatalogSnapshot {
  return {
    version: 1,
    updatedAt: DEFAULT_STORE_CONFIG.updatedAt,
    config: DEFAULT_STORE_CONFIG,
    categories: DEFAULT_CATEGORIES,
    banners: DEFAULT_BANNERS,
    products: DEFAULT_PRODUCTS,
    reviews: DEFAULT_REVIEWS,
    socialPosts: DEFAULT_SOCIAL_POSTS,
  };
}

export function readLocalCatalogCache(): CatalogSnapshot | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CatalogSnapshot;
    if (parsed && Array.isArray(parsed.products) && parsed.config) {
      return parsed;
    }
  } catch {
    // ignore corrupt cache
  }
  return null;
}

export function writeLocalCatalogCache(snapshot: CatalogSnapshot): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore quota exceeded on localStorage
  }
}

/**
 * Multi-layer Zero-Read Loader:
 * 1. Immediate localStorage cache or embedded default
 * 2. Static/Express RAM `/catalog.json` (0 Firestore reads)
 * 3. Background Firestore version check: ONLY fetches Firestore collections if `store_config/public.catalogVersion`
 *    is newer than cached version (ensuring GitHub Pages or fresh admin edits propagate automatically!).
 */
export async function loadZeroReadCatalog(onBackgroundUpdate?: (snap: CatalogSnapshot) => void): Promise<CatalogSnapshot> {
  const local = readLocalCatalogCache();
  let current: CatalogSnapshot = local || getDefaultSnapshot();

  // Layer 2: Fetch static ./catalog.json (or ./public/catalog.json on raw repo root)
  try {
    let res = await fetch('./catalog.json', { cache: 'no-cache' });
    if (!res.ok) {
      res = await fetch('./public/catalog.json', { cache: 'no-cache' });
    }
    if (res.ok) {
      const staticJson = (await res.json()) as Partial<CatalogSnapshot>;
      if (staticJson && Array.isArray(staticJson.products) && staticJson.products.length > 0 && staticJson.config) {
        const staticSnap: CatalogSnapshot = {
          version: Number(staticJson.version || staticJson.config.catalogVersion || 1),
          updatedAt: staticJson.updatedAt || new Date().toISOString(),
          config: staticJson.config,
          categories: Array.isArray(staticJson.categories) ? staticJson.categories : DEFAULT_CATEGORIES,
          banners: Array.isArray(staticJson.banners) ? staticJson.banners : DEFAULT_BANNERS,
          products: staticJson.products,
          reviews: Array.isArray(staticJson.reviews) ? staticJson.reviews : DEFAULT_REVIEWS,
          socialPosts: Array.isArray(staticJson.socialPosts) ? staticJson.socialPosts : DEFAULT_SOCIAL_POSTS,
        };
        if (!local || staticSnap.version >= local.version) {
          current = staticSnap;
          writeLocalCatalogCache(current);
        }
      }
    }
  } catch {
    // static fallback already loaded
  }

  // Layer 3: Background 1-doc Firestore version check so admin edits sync to all browsers
  void (async () => {
    try {
      const cfgDoc = await getDoc(doc(db, 'store_config', 'public'));
      if (!cfgDoc.exists()) return;
      const remoteConfigData = cfgDoc.data() as Record<string, unknown>;
      const remoteVer = Number(remoteConfigData.catalogVersion || 1);
      if (remoteVer <= current.version) return;

      const fresh = await fetchFullCatalogFromFirestore({
        ...(DEFAULT_STORE_CONFIG as unknown as Record<string, unknown>),
        ...remoteConfigData,
        updatedAt: tsToIso(remoteConfigData.updatedAt),
      } as StoreConfig);
      if (fresh) {
        writeLocalCatalogCache(fresh);
        onBackgroundUpdate?.(fresh);
      }
    } catch {
      // keep zero-read cache on offline/background check
    }
  })();

  return current;
}

export async function fetchFullCatalogFromFirestore(preloadedConfig?: StoreConfig): Promise<CatalogSnapshot | null> {
  try {
    let config = preloadedConfig;
    if (!config) {
      const cfgSnap = await getDoc(doc(db, 'store_config', 'public'));
      if (cfgSnap.exists()) {
        const raw = cfgSnap.data();
        config = {
          ...DEFAULT_STORE_CONFIG,
          ...raw,
          updatedAt: tsToIso(raw.updatedAt),
        } as StoreConfig;
      } else {
        config = DEFAULT_STORE_CONFIG;
      }
    }

    const [prodSnap, catSnap, banSnap, revSnap, socSnap] = await Promise.all([
      getDocs(query(collection(db, 'products'), limit(200))),
      getDocs(query(collection(db, 'categories'), orderBy('order', 'asc'), limit(50))),
      getDocs(query(collection(db, 'banners'), orderBy('order', 'asc'), limit(20))),
      getDocs(query(collection(db, 'reviews'), where('approved', '==', true), limit(50))),
      getDocs(query(collection(db, 'social_posts'), limit(24))),
    ]);

    const products = prodSnap.docs.map((d) => {
      const data = d.data();
      return { ...data, id: d.id, createdAt: tsToIso(data.createdAt), updatedAt: tsToIso(data.updatedAt) } as Product;
    });
    const categories = catSnap.docs.map((d) => {
      const data = d.data();
      return { ...data, id: d.id, updatedAt: tsToIso(data.updatedAt) } as Category;
    });
    const banners = banSnap.docs.map((d) => {
      const data = d.data();
      return { ...data, id: d.id, updatedAt: tsToIso(data.updatedAt) } as Banner;
    });
    const reviews = revSnap.docs.map((d) => {
      const data = d.data();
      return { ...data, id: d.id, createdAt: tsToIso(data.createdAt), updatedAt: tsToIso(data.updatedAt) } as Review;
    });
    const socialPosts = socSnap.docs.map((d) => {
      const data = d.data();
      return { ...data, id: d.id, updatedAt: tsToIso(data.updatedAt) } as SocialPost;
    });

    const mergedReviews =
      products.length === 0 && reviews.length > 0
        ? [...reviews, ...DEFAULT_REVIEWS.filter((dr) => !reviews.some((r) => r.id === dr.id))]
        : reviews.length > 0
          ? reviews
          : DEFAULT_REVIEWS;

    const snap: CatalogSnapshot = {
      version: Number(config.catalogVersion || Date.now()),
      updatedAt: new Date().toISOString(),
      config,
      categories: categories.length > 0 ? categories : DEFAULT_CATEGORIES,
      banners: banners.length > 0 ? banners : DEFAULT_BANNERS,
      products: products.length > 0 ? products : DEFAULT_PRODUCTS,
      reviews: mergedReviews,
      socialPosts: socialPosts.length > 0 ? socialPosts : DEFAULT_SOCIAL_POSTS,
    };
    writeLocalCatalogCache(snap);
    return snap;
  } catch (err) {
    console.warn('Firestore full catalog refresh skipped:', err);
    return null;
  }
}
