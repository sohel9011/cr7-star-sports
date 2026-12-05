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
const FIREBASE_CONFIG_FILE = path.resolve(ROOT_DIR, 'firebase-applet-config.json');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(PUBLIC_DIR, { recursive: true });

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const BOOTSTRAPPED_ADMIN_EMAIL = 'sohel901190@gmail.com';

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

function readFirebaseApiKey(): string {
  try {
    if (fs.existsSync(FIREBASE_CONFIG_FILE)) {
      const cfg = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_FILE, 'utf-8')) as { apiKey?: string };
      return cfg.apiKey || '';
    }
  } catch {
    // ignore
  }
  return '';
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

function signAdminToken(subject: string, method: 'passcode' | 'google'): string {
  const payload = {
    sub: subject,
    role: 'admin',
    method,
    exp: Date.now() + 1000 * 60 * 60 * 12, // 12h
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

function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Admin authorization token required' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const verified = verifyAdminToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Invalid or expired admin session' });
    return;
  }
  (req as Request & { adminUser?: { sub: string; method: string } }).adminUser = verified;
  next();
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

async function startServer() {
  const app = express();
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

  // First-run atomic passcode claim (only when env ADMIN_PASSCODE is empty and no hash stored yet)
  app.post('/api/admin/claim-passcode', (req, res) => {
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
    res.json({ ok: true, token });
  });

  // Passcode login
  app.post('/api/admin/login-passcode', (req, res) => {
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
      res.json({ ok: true, token: signAdminToken('env-admin', 'passcode') });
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
    res.json({ ok: true, token: signAdminToken('claimed-admin', 'passcode') });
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
    const apiKey = readFirebaseApiKey();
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
      // Allow bootstrapped admin or UID listed in extraAdminEmails cache if synced
      const allowedEmails = new Set<string>([BOOTSTRAPPED_ADMIN_EMAIL]);
      const extraAdmins = (ramCatalogCache?.config as { adminEmails?: unknown } | null)?.adminEmails;
      if (Array.isArray(extraAdmins)) {
        for (const em of extraAdmins) {
          if (typeof em === 'string' && em.trim()) allowedEmails.add(em.trim().toLowerCase());
        }
      }
      if (!allowedEmails.has(user.email.toLowerCase())) {
        res.status(403).json({ error: 'User is not authorized as an admin.' });
        return;
      }
      res.json({ ok: true, token: signAdminToken(user.email, 'google'), email: user.email });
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
  app.get('/api/steadfast/status/:trackingCode', async (req, res) => {
    const trackingCode = String(req.params.trackingCode || '').replace(/[^a-zA-Z0-9_\-]/g, '');
    if (!trackingCode) {
      res.status(400).json({ error: 'Invalid tracking code.' });
      return;
    }
    const workerUrl = typeof req.query.workerUrl === 'string' ? req.query.workerUrl : undefined;
    try {
      const result = await callSteadfastOrWorker(`/status_by_trackingcode/${trackingCode}`, 'GET', undefined, workerUrl);
      res.status(result.status).json(result.data);
    } catch (err) {
      console.error('Steadfast status error:', err);
      res.status(502).json({ error: 'Failed to query Steadfast status.' });
    }
  });

  // Auto-dispatch endpoint triggered on checkout when autoDispatch is enabled
  app.post('/api/orders/auto-dispatch', async (req, res) => {
    try {
      const { invoice, recipient_name, recipient_phone, recipient_address, cod_amount, note, workerUrl } = req.body || {};
      const configAuto = Boolean(
        (ramCatalogCache?.config as { shipping?: { autoDispatch?: boolean } } | null)?.shipping?.autoDispatch
      );
      if (!configAuto) {
        res.json({ skipped: true, reason: 'Auto-dispatch is disabled in store settings.' });
        return;
      }
      if (!invoice || !recipient_name || !recipient_phone || !recipient_address) {
        res.status(400).json({ error: 'Invalid order payload for auto-dispatch.' });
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
          note: note ? String(note).slice(0, 250) : 'CR7 STAR SPORTS Auto-Dispatch',
        },
        typeof workerUrl === 'string' ? workerUrl : undefined
      );
      res.status(result.status).json(result.data);
    } catch (err) {
      console.error('Auto-dispatch error:', err);
      res.status(502).json({ error: 'Auto-dispatch failed.' });
    }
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
