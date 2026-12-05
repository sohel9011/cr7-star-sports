import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const PUBLIC_DIR = path.resolve(ROOT_DIR, 'public');
const CATALOG_FILE = path.resolve(PUBLIC_DIR, 'catalog.json');
const ADMIN_AUTH_FILE = path.resolve(DATA_DIR, 'admin-auth.json');
const FB_CONFIG_FILE = path.resolve(DATA_DIR, 'facebook-config.json');
const QUESTIONS_FILE = path.resolve(DATA_DIR, 'customer-questions.json');
const ORDERS_FILE = path.resolve(DATA_DIR, 'orders.json');
const CUSTOMERS_FILE = path.resolve(DATA_DIR, 'customers.json');
const SESSION_SECRET_FILE = path.resolve(DATA_DIR, 'session-secret.txt');
const FIREBASE_CONFIG_FILE = path.resolve(ROOT_DIR, 'firebase-applet-config.json');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(PUBLIC_DIR, { recursive: true });

function loadOrCreateSessionSecret(): string {
  const fromEnv = (process.env.SESSION_SECRET || '').trim();
  if (fromEnv) return fromEnv;
  try {
    if (fs.existsSync(SESSION_SECRET_FILE)) {
      const existing = fs.readFileSync(SESSION_SECRET_FILE, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
  } catch {
    // ignore
  }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(SESSION_SECRET_FILE, generated, 'utf-8');
  } catch {
    // ignore
  }
  return generated;
}

const SESSION_SECRET = loadOrCreateSessionSecret();
const BOOTSTRAPPED_ADMIN_EMAILS = new Set(['sohel901170@gmail.com', 'sohel901190@gmail.com']);

interface AdminAuthRecord {
  salt: string;
  hash: string;
  updatedAt: string;
}

interface CatalogCachePayload {
  version: number;
  updatedAt: string;
  products: unknown[];
  categories: unknown[];
  banners: unknown[];
  socialPosts: unknown[];
  reviews: unknown[];
  config: Record<string, unknown> | null;
}

let ramCatalogCache: CatalogCachePayload | null = null;
let ramCatalogVersion = Date.now();

function loadInitialCatalogFromDisk(): CatalogCachePayload | null {
  try {
    if (fs.existsSync(CATALOG_FILE)) {
      const raw = fs.readFileSync(CATALOG_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as CatalogCachePayload;
      if (parsed && typeof parsed === 'object') {
        ramCatalogVersion = Number(parsed.version || Date.now());
        return parsed;
      }
    }
  } catch (err) {
    console.error('Failed to load catalog.json from disk:', err);
  }
  return null;
}

ramCatalogCache = loadInitialCatalogFromDisk();

function readFirebaseClientConfig(): { apiKey: string; projectId: string; firestoreDatabaseId: string } {
  try {
    if (fs.existsSync(FIREBASE_CONFIG_FILE)) {
      const cfg = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_FILE, 'utf-8')) as {
        apiKey?: string;
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      return {
        apiKey: cfg.apiKey || '',
        projectId: cfg.projectId || '',
        firestoreDatabaseId: cfg.firestoreDatabaseId || '(default)',
      };
    }
  } catch {
    // ignore
  }
  return { apiKey: '', projectId: '', firestoreDatabaseId: '(default)' };
}

function hashPasscode(passcode: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPasscodeHash(passcode: string, record: AdminAuthRecord): boolean {
  try {
    const derived = crypto.scryptSync(passcode, record.salt, 64);
    const stored = Buffer.from(record.hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function readAdminAuthRecord(): AdminAuthRecord | null {
  try {
    if (fs.existsSync(ADMIN_AUTH_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ADMIN_AUTH_FILE, 'utf-8')) as AdminAuthRecord;
      if (parsed && parsed.salt && parsed.hash) return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

function writeAdminAuthRecord(record: AdminAuthRecord): void {
  fs.writeFileSync(ADMIN_AUTH_FILE, JSON.stringify(record, null, 2), 'utf-8');
}

interface FacebookConfigRecord {
  autoPostOnPurchase: boolean;
  pageId: string;
  pageAccessToken: string;
  webhookUrl: string;
  postTemplate: string;
  updatedAt: string;
}

function readFacebookConfig(): FacebookConfigRecord {
  const defaults: FacebookConfigRecord = {
    autoPostOnPurchase: false,
    pageId: process.env.FB_PAGE_ID || '',
    pageAccessToken: process.env.FB_PAGE_ACCESS_TOKEN || '',
    webhookUrl: '',
    postTemplate: '🔥 নতুন অর্ডার সম্পন্ন হয়েছে CR7 STAR SPORTS-এ!\nপণ্য: {product}\nমূল্য: {total}\nজেলা: {district}\nঅর্ডার করতে ভিজিট করুন 👇',
    updatedAt: new Date().toISOString(),
  };
  try {
    if (fs.existsSync(FB_CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(FB_CONFIG_FILE, 'utf-8')) as Partial<FacebookConfigRecord>;
      return {
        ...defaults,
        ...parsed,
        pageId: parsed.pageId || defaults.pageId,
        pageAccessToken: parsed.pageAccessToken || defaults.pageAccessToken,
      };
    }
  } catch {
    // ignore corrupt fb config
  }
  return defaults;
}

function writeFacebookConfig(record: FacebookConfigRecord): void {
  fs.writeFileSync(FB_CONFIG_FILE, JSON.stringify(record, null, 2), 'utf-8');
}

interface CustomerQuestionRecord {
  id: string;
  productId: string;
  productName: string;
  userId: string;
  authorName: string;
  customerPhone?: string;
  question: string;
  answer: string;
  status: 'pending' | 'answered';
  createdAt: string;
  updatedAt: string;
}

function readCustomerQuestions(): CustomerQuestionRecord[] {
  try {
    if (fs.existsSync(QUESTIONS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(QUESTIONS_FILE, 'utf-8'));
      if (Array.isArray(parsed)) return parsed as CustomerQuestionRecord[];
    }
  } catch {
    // ignore corrupt file
  }
  return [];
}

function writeCustomerQuestions(list: CustomerQuestionRecord[]): void {
  fs.writeFileSync(QUESTIONS_FILE, JSON.stringify(list, null, 2), 'utf-8');
}

function toPublicQuestion(q: CustomerQuestionRecord): Omit<CustomerQuestionRecord, 'customerPhone'> {
  return {
    id: q.id,
    productId: q.productId,
    productName: q.productName,
    userId: q.userId,
    authorName: q.authorName,
    question: q.question,
    answer: q.answer,
    status: q.status,
    createdAt: q.createdAt,
    updatedAt: q.updatedAt,
  };
}

interface OrderLineItemRecord {
  productId: string;
  sku: string;
  nameEn: string;
  nameBn: string;
  colorName: string;
  size: string;
  qty: number;
  unitPrice: number;
  image: string;
}

interface StoredOrderRecord {
  id: string;
  orderId: string;
  userId: string;
  isGuest: boolean;
  customerEmail: string;
  customerName: string;
  customerPhone: string;
  district: string;
  thana: string;
  address: string;
  note: string;
  paymentMethod: string;
  paymentAccountNumber: string;
  paymentAccountType: string;
  trxId: string;
  paymentVerified: boolean;
  couponCode: string;
  discountAmount: number;
  subtotal: number;
  deliveryCharge: number;
  totalAmount: number;
  status: string;
  courierStatus: string;
  consignmentId: string;
  trackingCode: string;
  items: OrderLineItemRecord[];
  createdAt: string;
  updatedAt: string;
}

const ALLOWED_ORDER_STATUSES = new Set([
  'pending',
  'confirmed',
  'packed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
]);

const ALLOWED_PAYMENT_METHODS = new Set(['cod', 'bkash', 'nagad', 'rocket', 'bank']);

function readStoredOrders(): StoredOrderRecord[] {
  try {
    if (fs.existsSync(ORDERS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ORDERS_FILE, 'utf-8'));
      if (Array.isArray(parsed)) return parsed as StoredOrderRecord[];
    }
  } catch {
    // ignore corrupt orders file
  }
  return [];
}

function writeStoredOrders(list: StoredOrderRecord[]): void {
  fs.writeFileSync(ORDERS_FILE, JSON.stringify(list, null, 2), 'utf-8');
}

interface CustomerAddressRecord {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  district: string;
  address: string;
  isDefault?: boolean;
  updatedAt: string;
}

interface StoredCustomerRecord {
  id: string;
  name: string;
  phone: string;
  email: string;
  salt: string;
  hash: string;
  addresses: CustomerAddressRecord[];
  createdAt: string;
  updatedAt: string;
}

function normalizePhone(raw: string): string {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (digits.startsWith('880') && digits.length >= 13) return digits.slice(2);
  return digits;
}

function readStoredCustomers(): StoredCustomerRecord[] {
  try {
    if (fs.existsSync(CUSTOMERS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CUSTOMERS_FILE, 'utf-8'));
      if (Array.isArray(parsed)) return parsed as StoredCustomerRecord[];
    }
  } catch {
    // ignore corrupt customers file
  }
  return [];
}

function writeStoredCustomers(list: StoredCustomerRecord[]): void {
  fs.writeFileSync(CUSTOMERS_FILE, JSON.stringify(list, null, 2), 'utf-8');
}

function toPublicCustomer(c: StoredCustomerRecord) {
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    email: c.email,
    addresses: Array.isArray(c.addresses) ? c.addresses : [],
    createdAt: c.createdAt,
  };
}

const CUSTOMER_COOKIE_NAME = 'cr7_customer_session';
const CUSTOMER_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;
const CUSTOMER_SESSION_TTL_SEC = 60 * 60 * 24 * 30;

function signCustomerToken(customerId: string): string {
  const payload = {
    sub: customerId,
    role: 'customer',
    exp: Date.now() + CUSTOMER_SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyCustomerToken(token: string): { sub: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as {
      sub?: string;
      role?: string;
      exp?: number;
    };
    if (!payload || payload.role !== 'customer' || !payload.sub || !payload.exp || payload.exp < Date.now()) {
      return null;
    }
    return { sub: payload.sub };
  } catch {
    return null;
  }
}

function setCustomerSessionCookie(req: Request, res: Response, token: string): void {
  const parts = [
    `${CUSTOMER_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${CUSTOMER_SESSION_TTL_SEC}`,
    'HttpOnly',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearCustomerSessionCookie(req: Request, res: Response): void {
  const parts = [`${CUSTOMER_COOKIE_NAME}=`, 'Path=/', 'Max-Age=0', 'HttpOnly'];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function getAuthenticatedCustomer(req: Request): StoredCustomerRecord | null {
  const authHeader = req.headers.authorization || '';
  let token = '';
  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    token = cookies[CUSTOMER_COOKIE_NAME] || '';
  }
  if (!token) return null;
  const verified = verifyCustomerToken(token);
  if (!verified) return null;
  const customers = readStoredCustomers();
  return customers.find((c) => c.id === verified.sub) || null;
}

function toPublicOrderTracking(o: StoredOrderRecord) {
  return {
    orderId: o.orderId,
    status: o.status,
    trackingCode: o.trackingCode || '',
    consignmentId: o.consignmentId || '',
    courierStatus: o.courierStatus || '',
    district: o.district || '',
    thana: o.thana || '',
    totalAmount: o.totalAmount,
    itemCount: Array.isArray(o.items) ? o.items.reduce((s, it) => s + (Number(it.qty) || 1), 0) : 0,
    paymentMethod: o.paymentMethod,
    paymentVerified: Boolean(o.paymentVerified),
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

const ADMIN_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const ADMIN_SESSION_TTL_SEC = 60 * 60 * 24 * 7;
const ADMIN_COOKIE_NAME = 'cr7_admin_session';

function signAdminToken(subject: string, method: 'passcode' | 'google'): string {
  const payload = {
    sub: subject,
    role: 'admin',
    method,
    exp: Date.now() + ADMIN_SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyAdminToken(token: string): { sub: string; method: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as {
      sub?: string;
      role?: string;
      method?: string;
      exp?: number;
    };
    if (!payload || payload.role !== 'admin' || !payload.exp || payload.exp < Date.now()) {
      return null;
    }
    return { sub: payload.sub || 'admin', method: payload.method || 'passcode' };
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const xfProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || xfProto.includes('https');
}

function setAdminSessionCookie(req: Request, res: Response, token: string): void {
  const parts = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${ADMIN_SESSION_TTL_SEC}`,
    'HttpOnly',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearAdminSessionCookie(req: Request, res: Response): void {
  const parts = [
    `${ADMIN_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function isSameOriginOrCustomHeader(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'CR7Admin') return true;
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  if (!hostHeader) return false;
  const origin = String(req.headers.origin || '').trim();
  if (origin) {
    try {
      return new URL(origin).host.toLowerCase() === hostHeader;
    } catch {
      return false;
    }
  }
  const referer = String(req.headers.referer || '').trim();
  if (referer) {
    try {
      return new URL(referer).host.toLowerCase() === hostHeader;
    } catch {
      return false;
    }
  }
  return false;
}

function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const verified = verifyAdminToken(token);
    if (verified) {
      (req as Request & { adminUser?: { sub: string; method: string } }).adminUser = verified;
      next();
      return;
    }
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[ADMIN_COOKIE_NAME];
  if (cookieToken && isSameOriginOrCustomHeader(req)) {
    const verified = verifyAdminToken(cookieToken);
    if (verified) {
      (req as Request & { adminUser?: { sub: string; method: string } }).adminUser = verified;
      next();
      return;
    }
  }
  res.status(401).json({ error: 'Admin authorization token required' });
}

function isSafeExternalHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function callSteadfastOrWorker(
  endpointPath: string,
  method: 'GET' | 'POST',
  body?: Record<string, unknown>,
  workerUrl?: string
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const apiKey = process.env.STEADFAST_API_KEY || '';
  const secretKey = process.env.STEADFAST_SECRET_KEY || '';

  if (apiKey && secretKey) {
    const targetUrl = `https://portal.packzy.com/api/v1${endpointPath}`;
    const response = await fetch(targetUrl, {
      method,
      headers: {
        'Api-Key': apiKey,
        'Secret-Key': secretKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { raw: text };
    }
    return { ok: response.ok, status: response.status, data };
  }

  if (workerUrl && isSafeExternalHttpsUrl(workerUrl)) {
    const cleanBase = workerUrl.replace(/\/+$/, '');
    const targetUrl = `${cleanBase}${endpointPath}`;
    const response = await fetch(targetUrl, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { raw: text };
    }
    return { ok: response.ok, status: response.status, data };
  }

  return {
    ok: false,
    status: 400,
    data: {
      error:
        'Steadfast API credentials (STEADFAST_API_KEY, STEADFAST_SECRET_KEY) are not configured on the server and no valid Cloudflare Worker URL is set.',
      missingCredentials: true,
    },
  };
}

function createRateLimiter(options: { windowMs: number; max: number; message: string }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    if (hits.size > 5000) {
      for (const [k, v] of hits.entries()) {
        if (v.resetAt <= now) hits.delete(k);
      }
    }
    const key = `${req.ip || req.socket.remoteAddress || 'unknown'}:${req.path}`;
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }
    entry.count += 1;
    if (entry.count > options.max) {
      res.status(429).json({ error: options.message });
      return;
    }
    next();
  };
}

const adminAuthLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many login attempts. Please wait 15 minutes and try again.',
});
const publicWriteLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 25,
  message: 'Too many requests from this network. Please try again shortly.',
});
const publicTrackLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 45,
  message: 'Too many tracking requests. Please wait a few minutes.',
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(express.json({ limit: '5mb' }));

  // Health & Steadfast capability status (never exposes secrets)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      catalogVersion: ramCatalogVersion,
      hasServerSteadfastKeys: Boolean(process.env.STEADFAST_API_KEY && process.env.STEADFAST_SECRET_KEY),
    });
  });

  // Zero-Read Static/RAM Catalog Endpoint
  app.get(['/api/catalog', '/catalog.json'], (_req, res) => {
    if (!ramCatalogCache) {
      ramCatalogCache = loadInitialCatalogFromDisk();
    }
    if (!ramCatalogCache) {
      res.status(404).json({ error: 'Catalog not synced yet', version: ramCatalogVersion });
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
    res.json(ramCatalogCache);
  });

  app.get('/api/catalog/version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ version: ramCatalogVersion });
  });

  // Admin Passcode Auth Status
  app.get('/api/admin/auth-status', (_req, res) => {
    const hasEnvPasscode = Boolean((process.env.ADMIN_PASSCODE || '').trim());
    const hasClaimedHash = Boolean(readAdminAuthRecord());
    res.json({
      mode: hasEnvPasscode ? 'env' : hasClaimedHash ? 'claimed' : 'unclaimed',
      needsFirstRunSetup: !hasEnvPasscode && !hasClaimedHash,
      hasServerSteadfastKeys: Boolean(process.env.STEADFAST_API_KEY && process.env.STEADFAST_SECRET_KEY),
    });
  });

  // Restore persistent admin session via Bearer token or HttpOnly cookie
  app.get('/api/admin/session', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    let verified = bearerToken ? verifyAdminToken(bearerToken) : null;

    if (!verified) {
      const cookies = parseCookies(req.headers.cookie);
      const cookieToken = cookies[ADMIN_COOKIE_NAME];
      if (cookieToken && isSameOriginOrCustomHeader(req)) {
        verified = verifyAdminToken(cookieToken);
      }
    }

    if (!verified) {
      clearAdminSessionCookie(req, res);
      res.json({ authenticated: false });
      return;
    }
    const method = verified.method === 'google' ? 'google' : 'passcode';
    const freshToken = signAdminToken(verified.sub, method);
    setAdminSessionCookie(req, res, freshToken);
    res.json({ authenticated: true, token: freshToken, sub: verified.sub, method });
  });

  // Explicit admin logout
  app.post('/api/admin/logout', (req, res) => {
    if (!isSameOriginOrCustomHeader(req)) {
      res.status(403).json({ error: 'Cross-origin logout blocked.' });
      return;
    }
    clearAdminSessionCookie(req, res);
    res.json({ ok: true });
  });

  // First-run atomic passcode claim (only when env ADMIN_PASSCODE is empty and no hash stored yet)
  app.post('/api/admin/claim-passcode', adminAuthLimiter, (req, res) => {
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPasscode) {
      res.status(403).json({ error: 'Admin passcode is managed via server environment secrets.' });
      return;
    }
    if (readAdminAuthRecord()) {
      res.status(409).json({ error: 'Admin passcode has already been claimed.' });
      return;
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 6 || passcode.length > 100) {
      res.status(400).json({ error: 'Passcode must be between 6 and 100 characters.' });
      return;
    }
    const { salt, hash } = hashPasscode(passcode);
    writeAdminAuthRecord({ salt, hash, updatedAt: new Date().toISOString() });
    const token = signAdminToken('passcode-admin', 'passcode');
    setAdminSessionCookie(req, res, token);
    res.json({ ok: true, token });
  });

  // Passcode login
  app.post('/api/admin/login-passcode', adminAuthLimiter, (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!passcode) {
      res.status(400).json({ error: 'Passcode is required.' });
      return;
    }
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPasscode) {
      const a = Buffer.from(passcode);
      const b = Buffer.from(envPasscode);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(401).json({ error: 'Invalid admin passcode.' });
        return;
      }
      const token = signAdminToken('env-admin', 'passcode');
      setAdminSessionCookie(req, res, token);
      res.json({ ok: true, token });
      return;
    }

    const record = readAdminAuthRecord();
    if (!record) {
      res.status(400).json({ error: 'No admin passcode configured yet. Please complete first-run setup.' });
      return;
    }
    if (!verifyPasscodeHash(passcode, record)) {
      res.status(401).json({ error: 'Invalid admin passcode.' });
      return;
    }
    const token = signAdminToken('claimed-admin', 'passcode');
    setAdminSessionCookie(req, res, token);
    res.json({ ok: true, token });
  });

  // Change claimed passcode (requires current authenticated admin token)
  app.post('/api/admin/change-passcode', requireAdminAuth, (req, res) => {
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPasscode) {
      res.status(400).json({ error: 'ADMIN_PASSCODE is controlled by environment secrets.' });
      return;
    }
    const newPasscode = typeof req.body?.newPasscode === 'string' ? req.body.newPasscode.trim() : '';
    if (newPasscode.length < 6 || newPasscode.length > 100) {
      res.status(400).json({ error: 'New passcode must be 6-100 characters.' });
      return;
    }
    const { salt, hash } = hashPasscode(newPasscode);
    writeAdminAuthRecord({ salt, hash, updatedAt: new Date().toISOString() });
    res.json({ ok: true });
  });

  // Exchange verified Google Firebase Admin ID token for a server Bearer token
  app.post('/api/admin/google-session', async (req, res) => {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    if (!idToken) {
      res.status(400).json({ error: 'Firebase ID token is required.' });
      return;
    }
    const fbCfg = readFirebaseClientConfig();
    const apiKey = fbCfg.apiKey;
    if (!apiKey) {
      res.status(500).json({ error: 'Firebase configuration missing on server.' });
      return;
    }
    try {
      const lookupRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );
      if (!lookupRes.ok) {
        res.status(401).json({ error: 'Invalid Firebase ID token.' });
        return;
      }
      const lookupJson = (await lookupRes.json()) as {
        users?: Array<{ email?: string; emailVerified?: boolean; localId?: string }>;
      };
      const user = lookupJson.users?.[0];
      if (!user || !user.emailVerified || !user.email) {
        res.status(403).json({ error: 'Verified email required for admin session.' });
        return;
      }
      const emailLower = user.email.toLowerCase();
      // Allow bootstrapped admins, cached adminEmails, or Firestore admin_emails/{emailLower} / admins/{uid}
      const allowedEmails = new Set<string>(BOOTSTRAPPED_ADMIN_EMAILS);
      const extraAdmins = (ramCatalogCache?.config as { adminEmails?: unknown } | null)?.adminEmails;
      if (Array.isArray(extraAdmins)) {
        for (const em of extraAdmins) {
          if (typeof em === 'string' && em.trim()) allowedEmails.add(em.trim().toLowerCase());
        }
      }
      let authorized = allowedEmails.has(emailLower);
      if (!authorized && fbCfg.projectId) {
        try {
          const fsBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(fbCfg.projectId)}/databases/${encodeURIComponent(fbCfg.firestoreDatabaseId)}/documents`;
          const [emailDocRes, uidDocRes] = await Promise.all([
            fetch(`${fsBase}/admin_emails/${encodeURIComponent(emailLower)}`, {
              headers: { Authorization: `Bearer ${idToken}` },
            }),
            user.localId
              ? fetch(`${fsBase}/admins/${encodeURIComponent(user.localId)}`, {
                  headers: { Authorization: `Bearer ${idToken}` },
                })
              : Promise.resolve(null),
          ]);
          if (emailDocRes.ok || (uidDocRes && uidDocRes.ok)) {
            authorized = true;
          }
        } catch {
          // ignore Firestore REST fallback errors
        }
      }
      if (!authorized) {
        res.status(403).json({ error: 'User is not authorized as an admin.' });
        return;
      }
      const token = signAdminToken(user.email, 'google');
      setAdminSessionCookie(req, res, token);
      res.json({ ok: true, token, email: user.email });
    } catch (err) {
      console.error('Google admin session verification failed:', err);
      res.status(500).json({ error: 'Failed to verify Google admin session.' });
    }
  });

  // Sync catalog to Node RAM + Disk catalog.json (Zero-Read Layer)
  app.post('/api/admin/catalog-sync', requireAdminAuth, (req, res) => {
    const body = req.body as Partial<CatalogCachePayload>;
    if (!body || !Array.isArray(body.products) || !Array.isArray(body.categories)) {
      res.status(400).json({ error: 'Invalid catalog payload.' });
      return;
    }
    const nextVersion = Date.now();
    const payload: CatalogCachePayload = {
      version: nextVersion,
      updatedAt: new Date().toISOString(),
      products: body.products,
      categories: body.categories,
      banners: Array.isArray(body.banners) ? body.banners : [],
      socialPosts: Array.isArray(body.socialPosts) ? body.socialPosts : [],
      reviews: Array.isArray(body.reviews) ? body.reviews : [],
      config: body.config && typeof body.config === 'object' ? body.config : null,
    };
    ramCatalogCache = payload;
    ramCatalogVersion = nextVersion;
    try {
      fs.writeFileSync(CATALOG_FILE, JSON.stringify(payload, null, 2), 'utf-8');
    } catch (err) {
      console.error('Failed to persist catalog.json:', err);
    }
    res.json({ ok: true, version: nextVersion });
  });

  // Steadfast Courier (Packzy API) - Admin Dispatch
  app.post('/api/admin/steadfast/create-order', requireAdminAuth, async (req, res) => {
    try {
      const { invoice, recipient_name, recipient_phone, recipient_address, cod_amount, note, workerUrl } = req.body || {};
      if (!invoice || !recipient_name || !recipient_phone || !recipient_address) {
        res.status(400).json({ error: 'Missing required recipient fields for Steadfast consignment.' });
        return;
      }
      const result = await callSteadfastOrWorker(
        '/create_order',
        'POST',
        {
          invoice: String(invoice).slice(0, 64),
          recipient_name: String(recipient_name).slice(0, 120),
          recipient_phone: String(recipient_phone).slice(0, 20),
          recipient_address: String(recipient_address).slice(0, 300),
          cod_amount: Math.max(0, Number(cod_amount) || 0),
          note: note ? String(note).slice(0, 250) : 'CR7 STAR SPORTS Order',
        },
        typeof workerUrl === 'string' ? workerUrl : undefined
      );
      res.status(result.status).json(result.data);
    } catch (err) {
      console.error('Steadfast create-order error:', err);
      res.status(502).json({ error: 'Failed to communicate with Steadfast Courier API.' });
    }
  });

  // Steadfast Courier - Live Status Check (Admin or Public Order Track)
  app.get('/api/steadfast/status/:trackingCode', publicTrackLimiter, async (req, res) => {
    const trackingCode = String(req.params.trackingCode || '').replace(/[^a-zA-Z0-9_\-]/g, '');
    if (!trackingCode || trackingCode.length < 4) {
      res.status(400).json({ error: 'Invalid tracking code.' });
      return;
    }
    const savedWorkerUrl = (ramCatalogCache?.config as { shipping?: { workerUrl?: string } } | null)?.shipping?.workerUrl;
    const workerUrl = typeof savedWorkerUrl === 'string' ? savedWorkerUrl.trim() : undefined;
    try {
      const result = await callSteadfastOrWorker(`/status_by_trackingcode/${trackingCode}`, 'GET', undefined, workerUrl);
      res.status(result.status).json(result.data);
    } catch (err) {
      console.error('Steadfast status error:', err);
      res.status(502).json({ error: 'Failed to query Steadfast status.' });
    }
  });

  // Auto-dispatch endpoint triggered on checkout when autoDispatch is enabled
  app.post('/api/orders/auto-dispatch', publicWriteLimiter, async (req, res) => {
    try {
      const { invoice, recipient_name, recipient_phone, recipient_address, cod_amount, note } = req.body || {};
      const shipCfg = (ramCatalogCache?.config as { shipping?: { autoDispatch?: boolean; workerUrl?: string } } | null)?.shipping;
      const configAuto = Boolean(shipCfg?.autoDispatch);
      if (!configAuto) {
        res.json({ skipped: true, reason: 'Auto-dispatch is disabled in store settings.' });
        return;
      }
      if (!invoice || !recipient_name || !recipient_phone || !recipient_address) {
        res.status(400).json({ error: 'Invalid order payload for auto-dispatch.' });
        return;
      }
      const savedWorkerUrl = typeof shipCfg?.workerUrl === 'string' ? shipCfg.workerUrl.trim() : undefined;
      const result = await callSteadfastOrWorker(
        '/create_order',
        'POST',
        {
          invoice: String(invoice).slice(0, 64),
          recipient_name: String(recipient_name).slice(0, 120),
          recipient_phone: String(recipient_phone).slice(0, 20),
          recipient_address: String(recipient_address).slice(0, 300),
          cod_amount: Math.max(0, Number(cod_amount) || 0),
          note: note ? String(note).slice(0, 250) : 'CR7 STAR SPORTS Auto-Dispatch',
        },
        savedWorkerUrl
      );
      res.status(result.status).json(result.data);
    } catch (err) {
      console.error('Auto-dispatch error:', err);
      res.status(502).json({ error: 'Auto-dispatch failed.' });
    }
  });

  // Admin: Get & Save Facebook Auto-Post Config (token never returned to client)
  app.get('/api/admin/facebook-config', requireAdminAuth, (_req, res) => {
    const cfg = readFacebookConfig();
    res.json({
      autoPostOnPurchase: cfg.autoPostOnPurchase,
      pageId: cfg.pageId,
      hasToken: Boolean(cfg.pageAccessToken),
      webhookUrl: cfg.webhookUrl,
      postTemplate: cfg.postTemplate,
    });
  });

  app.post('/api/admin/facebook-config', requireAdminAuth, (req, res) => {
    const existing = readFacebookConfig();
    const body = req.body || {};
    const next: FacebookConfigRecord = {
      autoPostOnPurchase: Boolean(body.autoPostOnPurchase),
      pageId: typeof body.pageId === 'string' ? body.pageId.trim().slice(0, 120) : existing.pageId,
      pageAccessToken:
        typeof body.pageAccessToken === 'string' && body.pageAccessToken.trim()
          ? body.pageAccessToken.trim()
          : existing.pageAccessToken,
      webhookUrl: typeof body.webhookUrl === 'string' ? body.webhookUrl.trim().slice(0, 400) : existing.webhookUrl,
      postTemplate:
        typeof body.postTemplate === 'string' && body.postTemplate.trim()
          ? body.postTemplate.trim().slice(0, 800)
          : existing.postTemplate,
      updatedAt: new Date().toISOString(),
    };
    writeFacebookConfig(next);
    res.json({ ok: true, hasToken: Boolean(next.pageAccessToken) });
  });

  // Triggered on checkout (or Admin test) to auto-post purchase to Facebook Page via Meta Graph API or Webhook
  app.post('/api/integrations/facebook-post', publicWriteLimiter, async (req, res) => {
    try {
      const fbCfg = readFacebookConfig();
      const body = req.body || {};
      const isTest = Boolean(body.test);
      const authHeader = req.headers.authorization || '';
      const adminSession = authHeader.startsWith('Bearer ') ? verifyAdminToken(authHeader.slice(7).trim()) : null;

      if (isTest && !adminSession) {
        res.status(401).json({ error: 'Admin authorization is required for test posts.' });
        return;
      }

      const enabled =
        isTest ||
        fbCfg.autoPostOnPurchase ||
        Boolean((ramCatalogCache?.config as { facebookAutoPost?: { enabled?: boolean } } | null)?.facebookAutoPost?.enabled);

      if (!enabled) {
        res.json({ ok: true, skipped: true, reason: 'Facebook auto-post is disabled.' });
        return;
      }

      const orderId = String(body.orderId || 'CR7-ORDER').slice(0, 40);
      if (!isTest) {
        const recentOrders = readStoredOrders();
        const matched = recentOrders.find((o) => o.orderId === orderId);
        const createdMs = matched ? Date.parse(matched.createdAt || '') : 0;
        if (!matched || !Number.isFinite(createdMs) || Date.now() - createdMs > 15 * 60 * 1000) {
          res.status(400).json({ ok: false, skipped: true, reason: 'Order verification required before auto-post.' });
          return;
        }
      }

      const productName = String(body.productName || 'CR7 STAR SPORTS Product').slice(0, 180);
      const total = String(body.total || '৳990').slice(0, 40);
      const district = String(body.district || 'Dhaka').slice(0, 60);
      const storeUrl = String(process.env.APP_URL || (adminSession && typeof body.storeUrl === 'string' ? body.storeUrl : '') || 'https://sohel9011.github.io/cr7-star-sports/').slice(0, 300);
      const template = String(adminSession && typeof body.template === 'string' && body.template.trim() ? body.template : fbCfg.postTemplate);
      const message = template
        .replace(/\{product\}/g, productName)
        .replace(/\{total\}/g, total)
        .replace(/\{district\}/g, district)
        .replace(/\{orderId\}/g, orderId);

      // Priority 1: Direct Meta Graph API (/PAGE_ID/feed)
      if (fbCfg.pageId && fbCfg.pageAccessToken) {
        const graphRes = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(fbCfg.pageId)}/feed`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message,
            link: storeUrl,
            access_token: fbCfg.pageAccessToken,
          }),
        });
        const graphData = (await graphRes.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
        if (!graphRes.ok) {
          res.status(502).json({ ok: false, mode: 'graph_api', error: graphData.error?.message || 'Facebook Graph API rejected post.' });
          return;
        }
        res.json({ ok: true, mode: 'graph_api', postId: graphData.id || '' });
        return;
      }

      // Priority 2: Webhook / Cloudflare Worker / Make.com bridge (SSRF-safe HTTPS only)
      const webhookUrl = String(
        (adminSession && typeof body.webhookUrl === 'string' && body.webhookUrl.trim()) || fbCfg.webhookUrl || ''
      ).trim();
      if (webhookUrl && isSafeExternalHttpsUrl(webhookUrl)) {
        const whRes = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            event: 'order_purchased',
            orderId,
            productName,
            total,
            district,
            storeUrl,
            message,
            timestamp: new Date().toISOString(),
          }),
        });
        res.status(whRes.ok ? 200 : 502).json({ ok: whRes.ok, mode: 'webhook' });
        return;
      }

      res.json({
        ok: false,
        skipped: true,
        reason: 'Missing Facebook Page ID / Access Token or valid Webhook URL.',
      });
    } catch (err) {
      console.error('Facebook auto-post error:', err);
      res.status(502).json({ error: 'Facebook auto-post failed.' });
    }
  });

  // Customer Questions & Answers (Public Submit + Public Product View + Admin Inbox)
  app.get('/api/questions', (req, res) => {
    const productId = typeof req.query.productId === 'string' ? req.query.productId.trim() : '';
    const all = readCustomerQuestions();
    const filtered = productId ? all.filter((q) => q.productId === productId) : all;
    const sorted = [...filtered].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    res.json({ questions: sorted.map(toPublicQuestion) });
  });

  app.post('/api/questions', publicWriteLimiter, (req, res) => {
    const body = req.body || {};
    const authorName = typeof body.authorName === 'string' ? body.authorName.trim().slice(0, 100) : '';
    const questionText = typeof body.question === 'string' ? body.question.trim().slice(0, 1000) : '';
    const rawProductId = typeof body.productId === 'string' ? body.productId.trim() : 'general';
    const productId = (rawProductId.replace(/[^a-zA-Z0-9_\-]/g, '_') || 'general').slice(0, 128);
    const productName = typeof body.productName === 'string' ? body.productName.trim().slice(0, 200) : 'সাধারণ জিজ্ঞাসা';
    const customerPhone = typeof body.customerPhone === 'string' ? body.customerPhone.trim().slice(0, 32) : '';
    const rawUserId = typeof body.userId === 'string' ? body.userId.trim() : 'guest';
    const userId = (rawUserId.replace(/[^a-zA-Z0-9_\-]/g, '_') || 'guest').slice(0, 128);
    const rawId = typeof body.id === 'string' ? body.id.trim() : `qa_${Date.now()}`;
    const id = (rawId.replace(/[^a-zA-Z0-9_\-]/g, '_') || `qa_${Date.now()}`).slice(0, 128);

    if (authorName.length < 1 || questionText.length < 2) {
      res.status(400).json({ error: 'Name and question are required.' });
      return;
    }

    const currentList = readCustomerQuestions();
    if (currentList.some((x) => x.id === id)) {
      res.status(409).json({ error: 'Question ID already exists.' });
      return;
    }

    const now = new Date().toISOString();
    const record: CustomerQuestionRecord = {
      id,
      productId,
      productName,
      userId,
      authorName,
      customerPhone: customerPhone || undefined,
      question: questionText,
      answer: '',
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    const existingList = [record, ...currentList];
    writeCustomerQuestions(existingList.slice(0, 500));
    res.json({ ok: true, question: toPublicQuestion(record) });
  });

  app.get('/api/admin/questions', requireAdminAuth, (_req, res) => {
    const sorted = [...readCustomerQuestions()].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    res.json({ questions: sorted });
  });

  app.patch('/api/admin/questions/:id', requireAdminAuth, (req, res) => {
    const qid = String(req.params.id || '').trim();
    const answer = typeof req.body?.answer === 'string' ? req.body.answer.trim().slice(0, 2000) : '';
    const list = readCustomerQuestions();
    const idx = list.findIndex((q) => q.id === qid);
    if (idx < 0) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    list[idx] = {
      ...list[idx],
      answer,
      status: answer ? 'answered' : 'pending',
      updatedAt: new Date().toISOString(),
    };
    writeCustomerQuestions(list);
    res.json({ ok: true, question: list[idx] });
  });

  app.delete('/api/admin/questions/:id', requireAdminAuth, (req, res) => {
    const qid = String(req.params.id || '').trim();
    const list = readCustomerQuestions();
    const next = list.filter((q) => q.id !== qid);
    writeCustomerQuestions(next);
    res.json({ ok: true });
  });

  // Orders Persistence & Admin Order Management
  app.post('/api/orders', publicWriteLimiter, (req, res) => {
    const body = req.body || {};
    const customerName = typeof body.customerName === 'string' ? body.customerName.trim().slice(0, 120) : '';
    const customerPhone = typeof body.customerPhone === 'string' ? body.customerPhone.trim().slice(0, 32) : '';
    const district = typeof body.district === 'string' ? body.district.trim().slice(0, 80) : '';
    const thana = typeof body.thana === 'string' ? body.thana.trim().slice(0, 80) : '';
    const address = typeof body.address === 'string' ? body.address.trim().slice(0, 500) : '';
    const rawItems = Array.isArray(body.items) ? body.items : [];

    if (customerName.length < 2 || customerPhone.length < 6 || !district || address.length < 3 || rawItems.length === 0) {
      res.status(400).json({ error: 'Valid customer details and at least one item are required.' });
      return;
    }

    const rawId = typeof body.orderId === 'string' ? body.orderId.trim() : `CR7-${Date.now().toString().slice(-6)}`;
    const safeOrderId = (rawId.replace(/[^a-zA-Z0-9_\-]/g, '') || `CR7-${Date.now()}`).slice(0, 64);
    const currentOrders = readStoredOrders();
    if (currentOrders.some((o) => o.orderId === safeOrderId || o.id === safeOrderId)) {
      res.status(409).json({ error: 'Order ID already exists.' });
      return;
    }

    const paymentMethodRaw = typeof body.paymentMethod === 'string' ? body.paymentMethod.trim().toLowerCase() : 'cod';
    const paymentMethod = ALLOWED_PAYMENT_METHODS.has(paymentMethodRaw) ? paymentMethodRaw : 'cod';
    const rawUserId = typeof body.userId === 'string' ? body.userId.trim() : 'guest';
    const userId = (rawUserId.replace(/[^a-zA-Z0-9_\-]/g, '_') || 'guest').slice(0, 128);

    const items: OrderLineItemRecord[] = rawItems.slice(0, 50).map((it: Record<string, unknown>) => ({
      productId: String(it?.productId || '').slice(0, 128),
      sku: String(it?.sku || '').slice(0, 64),
      nameEn: String(it?.nameEn || '').slice(0, 160),
      nameBn: String(it?.nameBn || '').slice(0, 200),
      colorName: String(it?.colorName || '').slice(0, 80),
      size: String(it?.size || '').slice(0, 40),
      qty: Math.max(1, Math.min(999, Math.round(Number(it?.qty) || 1))),
      unitPrice: Math.max(0, Number(it?.unitPrice) || 0),
      image: typeof it?.image === 'string' && !/^javascript:/i.test(it.image.trim()) ? it.image.trim().slice(0, 250000) : '',
    }));

    const now = new Date().toISOString();
    const record: StoredOrderRecord = {
      id: safeOrderId,
      orderId: safeOrderId,
      userId,
      isGuest: userId === 'guest',
      customerEmail: typeof body.customerEmail === 'string' ? body.customerEmail.trim().slice(0, 160) : '',
      customerName,
      customerPhone,
      district,
      thana,
      address,
      note: typeof body.note === 'string' ? body.note.trim().slice(0, 400) : '',
      paymentMethod,
      paymentAccountNumber: typeof body.paymentAccountNumber === 'string' ? body.paymentAccountNumber.trim().slice(0, 120) : '',
      paymentAccountType: typeof body.paymentAccountType === 'string' ? body.paymentAccountType.trim().slice(0, 80) : '',
      trxId: typeof body.trxId === 'string' ? body.trxId.trim().slice(0, 100) : '',
      paymentVerified: false,
      couponCode: typeof body.couponCode === 'string' ? body.couponCode.trim().slice(0, 40) : '',
      discountAmount: Math.max(0, Number(body.discountAmount) || 0),
      subtotal: Math.max(0, Number(body.subtotal) || 0),
      deliveryCharge: Math.max(0, Number(body.deliveryCharge) || 0),
      totalAmount: Math.max(0, Number(body.totalAmount) || 0),
      status: 'pending',
      courierStatus: typeof body.courierStatus === 'string' ? body.courierStatus.trim().slice(0, 80) : 'not_dispatched',
      consignmentId: typeof body.consignmentId === 'string' ? body.consignmentId.trim().slice(0, 80) : '',
      trackingCode: typeof body.trackingCode === 'string' ? body.trackingCode.trim().slice(0, 80) : '',
      items,
      createdAt: typeof body.createdAt === 'string' ? body.createdAt.slice(0, 40) : now,
      updatedAt: now,
    };

    const existing = [record, ...currentOrders];
    writeStoredOrders(existing.slice(0, 1000));
    res.json({ ok: true, order: toPublicOrderTracking(record) });
  });

  app.get('/api/orders/track/:code', publicTrackLimiter, (req, res) => {
    const code = String(req.params.code || '').trim();
    if (!code || code.length < 4 || code.length > 64) {
      res.status(400).json({ error: 'Valid Order ID or tracking code (at least 4 characters) is required.' });
      return;
    }
    const all = readStoredOrders();
    const found = all.find(
      (o) =>
        o.orderId.toLowerCase() === code.toLowerCase() ||
        o.id.toLowerCase() === code.toLowerCase() ||
        (o.trackingCode && o.trackingCode.toLowerCase() === code.toLowerCase())
    );
    if (!found) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    res.json({ ok: true, tracking: toPublicOrderTracking(found) });
  });

  app.get('/api/admin/orders', requireAdminAuth, (_req, res) => {
    const sorted = [...readStoredOrders()].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    res.json({ orders: sorted });
  });

  app.patch('/api/admin/orders/:id', requireAdminAuth, (req, res) => {
    const oid = String(req.params.id || '').trim();
    const list = readStoredOrders();
    const idx = list.findIndex((o) => o.id === oid || o.orderId === oid);
    if (idx < 0) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const body = req.body || {};
    const curr = list[idx];
    const nextStatus = typeof body.status === 'string' && ALLOWED_ORDER_STATUSES.has(body.status.trim()) ? body.status.trim() : curr.status;
    list[idx] = {
      ...curr,
      status: nextStatus,
      paymentVerified: typeof body.paymentVerified === 'boolean' ? body.paymentVerified : curr.paymentVerified,
      trackingCode: typeof body.trackingCode === 'string' ? body.trackingCode.trim().slice(0, 80) : curr.trackingCode,
      consignmentId: typeof body.consignmentId === 'string' ? body.consignmentId.trim().slice(0, 80) : curr.consignmentId,
      courierStatus: typeof body.courierStatus === 'string' ? body.courierStatus.trim().slice(0, 80) : curr.courierStatus,
      updatedAt: new Date().toISOString(),
    };
    writeStoredOrders(list);
    res.json({ ok: true, order: list[idx] });
  });

  app.delete('/api/admin/orders/:id', requireAdminAuth, (req, res) => {
    const oid = String(req.params.id || '').trim();
    const next = readStoredOrders().filter((o) => o.id !== oid && o.orderId !== oid);
    writeStoredOrders(next);
    res.json({ ok: true });
  });

  // Direct Customer Account Routes (Phone/Email + Password, no Google OAuth required)
  app.post('/api/customer/register', publicWriteLimiter, (req, res) => {
    const body = req.body || {};
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
    const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 32) : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 160) : '';
    const password = typeof body.password === 'string' ? body.password : '';

    const normPhone = normalizePhone(phone);
    if (name.length < 2) {
      res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
      return;
    }
    if (normPhone.length < 6) {
      res.status(400).json({ error: 'Please enter a valid mobile number.' });
      return;
    }
    if (password.length < 4 || password.length > 100) {
      res.status(400).json({ error: 'Password must be at least 4 characters.' });
      return;
    }

    const customers = readStoredCustomers();
    const duplicate = customers.find(
      (c) => normalizePhone(c.phone) === normPhone || (email && c.email && c.email.toLowerCase() === email)
    );
    if (duplicate) {
      res.status(409).json({ error: 'An account with this phone number or email already exists. Please sign in.' });
      return;
    }

    const { salt, hash } = hashPasscode(password);
    const now = new Date().toISOString();
    const record: StoredCustomerRecord = {
      id: `cust_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      name,
      phone,
      email,
      salt,
      hash,
      addresses: [],
      createdAt: now,
      updatedAt: now,
    };
    writeStoredCustomers([record, ...customers].slice(0, 5000));
    const token = signCustomerToken(record.id);
    setCustomerSessionCookie(req, res, token);
    res.json({ ok: true, token, customer: toPublicCustomer(record) });
  });

  app.post('/api/customer/login', adminAuthLimiter, (req, res) => {
    const body = req.body || {};
    const identifier = typeof body.identifier === 'string' ? body.identifier.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!identifier || !password) {
      res.status(400).json({ error: 'Phone/email and password are required.' });
      return;
    }
    const normPhone = normalizePhone(identifier);
    const lowerEmail = identifier.toLowerCase();
    const customers = readStoredCustomers();
    const found = customers.find(
      (c) => (normPhone.length >= 6 && normalizePhone(c.phone) === normPhone) || (c.email && c.email.toLowerCase() === lowerEmail)
    );
    if (!found || !verifyPasscodeHash(password, { salt: found.salt, hash: found.hash, updatedAt: found.updatedAt })) {
      res.status(401).json({ error: 'Invalid phone/email or password.' });
      return;
    }
    const token = signCustomerToken(found.id);
    setCustomerSessionCookie(req, res, token);
    res.json({ ok: true, token, customer: toPublicCustomer(found) });
  });

  app.get('/api/customer/session', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const customer = getAuthenticatedCustomer(req);
    if (!customer) {
      res.json({ authenticated: false });
      return;
    }
    const token = signCustomerToken(customer.id);
    setCustomerSessionCookie(req, res, token);
    res.json({ authenticated: true, token, customer: toPublicCustomer(customer) });
  });

  app.post('/api/customer/logout', (req, res) => {
    clearCustomerSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post('/api/customer/addresses', (req, res) => {
    const customer = getAuthenticatedCustomer(req);
    if (!customer) {
      res.status(401).json({ error: 'Customer authentication required.' });
      return;
    }
    const body = req.body || {};
    const label = typeof body.label === 'string' ? body.label.trim().slice(0, 60) : 'Home';
    const recipientName = typeof body.recipientName === 'string' ? body.recipientName.trim().slice(0, 120) : '';
    const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 32) : '';
    const district = typeof body.district === 'string' ? body.district.trim().slice(0, 80) : 'Dhaka';
    const address = typeof body.address === 'string' ? body.address.trim().slice(0, 500) : '';
    if (recipientName.length < 2 || phone.length < 6 || address.length < 4) {
      res.status(400).json({ error: 'Valid recipient name, phone, and address are required.' });
      return;
    }
    const newAddr: CustomerAddressRecord = {
      id: typeof body.id === 'string' && body.id.trim() ? body.id.trim().slice(0, 64) : `addr_${Date.now()}`,
      label: label || 'Home',
      recipientName,
      phone,
      district,
      address,
      isDefault: customer.addresses.length === 0,
      updatedAt: new Date().toISOString(),
    };
    const customers = readStoredCustomers();
    const idx = customers.findIndex((c) => c.id === customer.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }
    const updatedAddresses = [newAddr, ...customers[idx].addresses.filter((a) => a.id !== newAddr.id)].slice(0, 20);
    customers[idx] = { ...customers[idx], addresses: updatedAddresses, updatedAt: new Date().toISOString() };
    writeStoredCustomers(customers);
    res.json({ ok: true, addresses: updatedAddresses });
  });

  app.delete('/api/customer/addresses/:id', (req, res) => {
    const customer = getAuthenticatedCustomer(req);
    if (!customer) {
      res.status(401).json({ error: 'Customer authentication required.' });
      return;
    }
    const addrId = String(req.params.id || '').trim();
    const customers = readStoredCustomers();
    const idx = customers.findIndex((c) => c.id === customer.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }
    const updatedAddresses = customers[idx].addresses.filter((a) => a.id !== addrId);
    customers[idx] = { ...customers[idx], addresses: updatedAddresses, updatedAt: new Date().toISOString() };
    writeStoredCustomers(customers);
    res.json({ ok: true, addresses: updatedAddresses });
  });

  app.get('/api/customer/orders', (req, res) => {
    const customer = getAuthenticatedCustomer(req);
    if (!customer) {
      res.status(401).json({ error: 'Customer authentication required.' });
      return;
    }
    const normCustPhone = normalizePhone(customer.phone);
    const allOrders = readStoredOrders();
    const matching = allOrders.filter(
      (o) =>
        o.userId === customer.id ||
        (normCustPhone.length >= 6 && normalizePhone(o.customerPhone) === normCustPhone) ||
        (customer.email && o.customerEmail && o.customerEmail.toLowerCase() === customer.email.toLowerCase())
    );
    res.json({ orders: matching });
  });

  app.post('/api/customer/orders/:id/cancel', (req, res) => {
    const customer = getAuthenticatedCustomer(req);
    if (!customer) {
      res.status(401).json({ error: 'Customer authentication required.' });
      return;
    }
    const oid = String(req.params.id || '').trim();
    const normCustPhone = normalizePhone(customer.phone);
    const list = readStoredOrders();
    const idx = list.findIndex(
      (o) =>
        (o.id === oid || o.orderId === oid) &&
        (o.userId === customer.id || (normCustPhone.length >= 6 && normalizePhone(o.customerPhone) === normCustPhone))
    );
    if (idx < 0) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (list[idx].status !== 'pending') {
      res.status(400).json({ error: 'Only pending orders can be cancelled.' });
      return;
    }
    list[idx] = { ...list[idx], status: 'cancelled', updatedAt: new Date().toISOString() };
    writeStoredOrders(list);
    res.json({ ok: true, order: list[idx] });
  });

  // Vite middleware in dev, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CR7 STAR SPORTS server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
