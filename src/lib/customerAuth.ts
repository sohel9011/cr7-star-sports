import { CustomerAddress, Order } from '../types';

export interface DirectCustomer {
  id: string;
  name: string;
  phone: string;
  email: string;
  addresses: CustomerAddress[];
  createdAt: string;
}

interface LocalCustomerRecord extends DirectCustomer {
  passwordHash: string;
}

const CUSTOMER_SESSION_KEY = 'cr7_customer_session_v1';
const LOCAL_CUSTOMERS_KEY = 'cr7_local_customers_v1';
const LOCAL_ORDERS_KEY = 'cr7_local_customer_orders_v1';

export function normalizePhoneDigits(raw: string): string {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (digits.startsWith('880') && digits.length >= 13) return digits.slice(2);
  return digits;
}

async function hashLocalPassword(password: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = new TextEncoder().encode(`cr7_cust_${password}`);
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return btoa(unescape(encodeURIComponent(password)));
}

function readLocalCustomers(): LocalCustomerRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_CUSTOMERS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as LocalCustomerRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalCustomers(list: LocalCustomerRecord[]): void {
  try {
    localStorage.setItem(LOCAL_CUSTOMERS_KEY, JSON.stringify(list));
  } catch {
    // ignore quota error
  }
}

export function getStoredCustomerSession(): { customer: DirectCustomer; token: string } | null {
  try {
    const raw = localStorage.getItem(CUSTOMER_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { customer?: DirectCustomer; token?: string };
    if (parsed && parsed.customer && parsed.customer.id) {
      return { customer: parsed.customer, token: parsed.token || '' };
    }
  } catch {
    // ignore
  }
  return null;
}

function saveStoredCustomerSession(customer: DirectCustomer, token: string): void {
  try {
    localStorage.setItem(CUSTOMER_SESSION_KEY, JSON.stringify({ customer, token }));
  } catch {
    // ignore
  }
}

function clearStoredCustomerSession(): void {
  try {
    localStorage.removeItem(CUSTOMER_SESSION_KEY);
  } catch {
    // ignore
  }
}

async function tryApiJson<T>(
  url: string,
  options?: RequestInit
): Promise<{ available: boolean; ok: boolean; status: number; data: T | null }> {
  try {
    const res = await fetch(url, options);
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      return { available: false, ok: false, status: res.status, data: null };
    }
    const data = (await res.json()) as T;
    return { available: true, ok: res.ok, status: res.status, data };
  } catch {
    return { available: false, ok: false, status: 0, data: null };
  }
}

export async function restoreCustomerSession(): Promise<DirectCustomer | null> {
  const stored = getStoredCustomerSession();
  const headers: Record<string, string> = {};
  if (stored?.token && !stored.token.startsWith('local:')) {
    headers.Authorization = `Bearer ${stored.token}`;
  }
  const res = await tryApiJson<{ authenticated?: boolean; token?: string; customer?: DirectCustomer }>(
    '/api/customer/session',
    { headers }
  );
  if (res.available) {
    if (res.ok && res.data?.authenticated && res.data.customer) {
      saveStoredCustomerSession(res.data.customer, res.data.token || stored?.token || '');
      return res.data.customer;
    }
    if (stored?.token?.startsWith('local:')) {
      return stored.customer;
    }
    clearStoredCustomerSession();
    return null;
  }
  return stored?.customer || null;
}

export async function registerDirectCustomer(params: {
  name: string;
  phone: string;
  email?: string;
  password: string;
}): Promise<{ ok: boolean; customer?: DirectCustomer; error?: string }> {
  const name = params.name.trim();
  const phone = params.phone.trim();
  const email = (params.email || '').trim().toLowerCase();
  const password = params.password;

  const apiRes = await tryApiJson<{ ok?: boolean; token?: string; customer?: DirectCustomer; error?: string }>(
    '/api/customer/register',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, phone, email, password }),
    }
  );

  if (apiRes.available) {
    if (apiRes.ok && apiRes.data?.customer && apiRes.data.token) {
      saveStoredCustomerSession(apiRes.data.customer, apiRes.data.token);
      return { ok: true, customer: apiRes.data.customer };
    }
    return { ok: false, error: apiRes.data?.error || 'Could not create account.' };
  }

  // Static fallback
  const normPhone = normalizePhoneDigits(phone);
  if (name.length < 2 || normPhone.length < 6 || password.length < 4) {
    return { ok: false, error: 'Please provide valid name, mobile number, and password (4+ chars).' };
  }
  const existing = readLocalCustomers();
  if (existing.some((c) => normalizePhoneDigits(c.phone) === normPhone || (email && c.email === email))) {
    return { ok: false, error: 'An account with this phone number or email already exists.' };
  }
  const passwordHash = await hashLocalPassword(password);
  const record: LocalCustomerRecord = {
    id: `cust_${Date.now().toString(36)}`,
    name,
    phone,
    email,
    addresses: [],
    createdAt: new Date().toISOString(),
    passwordHash,
  };
  writeLocalCustomers([record, ...existing]);
  const { passwordHash: _ph, ...publicCust } = record;
  saveStoredCustomerSession(publicCust, `local:${publicCust.id}`);
  return { ok: true, customer: publicCust };
}

export async function loginDirectCustomer(params: {
  identifier: string;
  password: string;
}): Promise<{ ok: boolean; customer?: DirectCustomer; error?: string }> {
  const identifier = params.identifier.trim();
  const password = params.password;

  const apiRes = await tryApiJson<{ ok?: boolean; token?: string; customer?: DirectCustomer; error?: string }>(
    '/api/customer/login',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    }
  );

  if (apiRes.available) {
    if (apiRes.ok && apiRes.data?.customer && apiRes.data.token) {
      saveStoredCustomerSession(apiRes.data.customer, apiRes.data.token);
      return { ok: true, customer: apiRes.data.customer };
    }
    return { ok: false, error: apiRes.data?.error || 'Invalid phone/email or password.' };
  }

  const normPhone = normalizePhoneDigits(identifier);
  const lowerEmail = identifier.toLowerCase();
  const existing = readLocalCustomers();
  const found = existing.find(
    (c) => (normPhone.length >= 6 && normalizePhoneDigits(c.phone) === normPhone) || (c.email && c.email === lowerEmail)
  );
  const passwordHash = await hashLocalPassword(password);
  if (!found || found.passwordHash !== passwordHash) {
    return { ok: false, error: 'Invalid phone/email or password.' };
  }
  const { passwordHash: _ph, ...publicCust } = found;
  saveStoredCustomerSession(publicCust, `local:${publicCust.id}`);
  return { ok: true, customer: publicCust };
}

export async function logoutDirectCustomer(): Promise<void> {
  clearStoredCustomerSession();
  await tryApiJson('/api/customer/logout', { method: 'POST' });
}

export async function saveDirectCustomerAddress(
  customer: DirectCustomer,
  addr: Omit<CustomerAddress, 'updatedAt'>
): Promise<DirectCustomer> {
  const stored = getStoredCustomerSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (stored?.token && !stored.token.startsWith('local:')) {
    headers.Authorization = `Bearer ${stored.token}`;
  }
  const apiRes = await tryApiJson<{ ok?: boolean; addresses?: CustomerAddress[] }>('/api/customer/addresses', {
    method: 'POST',
    headers,
    body: JSON.stringify(addr),
  });
  let nextAddresses: CustomerAddress[];
  if (apiRes.available && apiRes.ok && Array.isArray(apiRes.data?.addresses)) {
    nextAddresses = apiRes.data.addresses;
  } else {
    const newAddr: CustomerAddress = {
      ...addr,
      isDefault: customer.addresses.length === 0,
      updatedAt: new Date().toISOString(),
    };
    nextAddresses = [newAddr, ...customer.addresses.filter((a) => a.id !== newAddr.id)].slice(0, 20);
    const list = readLocalCustomers();
    const idx = list.findIndex((c) => c.id === customer.id);
    if (idx >= 0) {
      list[idx] = { ...list[idx], addresses: nextAddresses };
      writeLocalCustomers(list);
    }
  }
  const updated: DirectCustomer = { ...customer, addresses: nextAddresses };
  saveStoredCustomerSession(updated, stored?.token || `local:${customer.id}`);
  return updated;
}

export async function deleteDirectCustomerAddress(
  customer: DirectCustomer,
  addrId: string
): Promise<DirectCustomer> {
  const stored = getStoredCustomerSession();
  const headers: Record<string, string> = {};
  if (stored?.token && !stored.token.startsWith('local:')) {
    headers.Authorization = `Bearer ${stored.token}`;
  }
  const apiRes = await tryApiJson<{ ok?: boolean; addresses?: CustomerAddress[] }>(
    `/api/customer/addresses/${encodeURIComponent(addrId)}`,
    { method: 'DELETE', headers }
  );
  let nextAddresses: CustomerAddress[];
  if (apiRes.available && apiRes.ok && Array.isArray(apiRes.data?.addresses)) {
    nextAddresses = apiRes.data.addresses;
  } else {
    nextAddresses = customer.addresses.filter((a) => a.id !== addrId);
    const list = readLocalCustomers();
    const idx = list.findIndex((c) => c.id === customer.id);
    if (idx >= 0) {
      list[idx] = { ...list[idx], addresses: nextAddresses };
      writeLocalCustomers(list);
    }
  }
  const updated: DirectCustomer = { ...customer, addresses: nextAddresses };
  saveStoredCustomerSession(updated, stored?.token || `local:${customer.id}`);
  return updated;
}

export function recordLocalPlacedOrder(order: Order): void {
  try {
    const raw = localStorage.getItem(LOCAL_ORDERS_KEY);
    const list: Order[] = raw ? (JSON.parse(raw) as Order[]) : [];
    const next = [order, ...list.filter((o) => o.orderId !== order.orderId)].slice(0, 100);
    localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

export async function loadDirectCustomerOrders(customer: DirectCustomer): Promise<Order[]> {
  const stored = getStoredCustomerSession();
  const headers: Record<string, string> = {};
  if (stored?.token && !stored.token.startsWith('local:')) {
    headers.Authorization = `Bearer ${stored.token}`;
  }
  const normPhone = normalizePhoneDigits(customer.phone);
  const byId = new Map<string, Order>();

  const apiRes = await tryApiJson<{ orders?: Array<Record<string, unknown>> }>('/api/customer/orders', { headers });
  if (apiRes.available && apiRes.ok && Array.isArray(apiRes.data?.orders)) {
    for (const raw of apiRes.data.orders) {
      const orderId = String(raw.orderId || raw.id || '');
      if (!orderId) continue;
      const items = Array.isArray(raw.items)
        ? raw.items.map((it: Record<string, unknown>) => ({
            productId: String(it.productId || ''),
            nameEn: String(it.nameEn || ''),
            nameBn: String(it.nameBn || ''),
            image: String(it.image || ''),
            colorName: String(it.colorName || ''),
            colorNameBn: String(it.colorNameBn || it.colorName || ''),
            size: String(it.size || ''),
            qty: Number(it.qty) || 1,
            unitPrice: Number(it.unitPrice) || 0,
            lineTotal: (Number(it.unitPrice) || 0) * (Number(it.qty) || 1),
          }))
        : [];
      byId.set(orderId, {
        orderId,
        userId: String(raw.userId || customer.id),
        isGuest: Boolean(raw.isGuest),
        customerName: String(raw.customerName || customer.name),
        phone: String(raw.customerPhone || raw.phone || customer.phone),
        email: String(raw.customerEmail || raw.email || ''),
        district: String(raw.district || ''),
        address: String(raw.address || ''),
        note: String(raw.note || ''),
        items,
        subtotal: Number(raw.subtotal) || 0,
        deliveryCharge: Number(raw.deliveryCharge) || 0,
        discount: Number(raw.discountAmount ?? raw.discount ?? 0),
        couponCode: String(raw.couponCode || ''),
        total: Number(raw.totalAmount ?? raw.total ?? 0),
        paymentMethod: (String(raw.paymentMethod || 'cod') as Order['paymentMethod']),
        trxId: String(raw.trxId || ''),
        paymentVerified: Boolean(raw.paymentVerified),
        status: (String(raw.status || 'pending') as Order['status']),
        consignmentId: String(raw.consignmentId || ''),
        trackingCode: String(raw.trackingCode || ''),
        courierStatus: String(raw.courierStatus || ''),
        createdAt: String(raw.createdAt || new Date().toISOString()),
        updatedAt: String(raw.updatedAt || new Date().toISOString()),
      });
    }
  }

  try {
    const rawLocal = localStorage.getItem(LOCAL_ORDERS_KEY);
    const localOrders: Order[] = rawLocal ? (JSON.parse(rawLocal) as Order[]) : [];
    for (const o of localOrders) {
      const matchPhone = normPhone.length >= 6 && normalizePhoneDigits(o.phone) === normPhone;
      const matchEmail = Boolean(customer.email && o.email && o.email.toLowerCase() === customer.email.toLowerCase());
      const matchUser = o.userId === customer.id;
      if ((matchPhone || matchEmail || matchUser) && !byId.has(o.orderId)) {
        byId.set(o.orderId, o);
      }
    }
  } catch {
    // ignore
  }

  return Array.from(byId.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function cancelDirectCustomerOrder(orderId: string): Promise<boolean> {
  const stored = getStoredCustomerSession();
  const headers: Record<string, string> = {};
  if (stored?.token && !stored.token.startsWith('local:')) {
    headers.Authorization = `Bearer ${stored.token}`;
  }
  const apiRes = await tryApiJson<{ ok?: boolean }>(
    `/api/customer/orders/${encodeURIComponent(orderId)}/cancel`,
    { method: 'POST', headers }
  );
  try {
    const raw = localStorage.getItem(LOCAL_ORDERS_KEY);
    if (raw) {
      const list = JSON.parse(raw) as Order[];
      localStorage.setItem(
        LOCAL_ORDERS_KEY,
        JSON.stringify(list.map((o) => (o.orderId === orderId ? { ...o, status: 'cancelled' } : o)))
      );
    }
  } catch {
    // ignore
  }
  return !apiRes.available || apiRes.ok;
}
