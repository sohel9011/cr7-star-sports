import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { Heart, LogOut, MapPin, Package, Plus, Trash2, UserPlus, X } from 'lucide-react';
import { BD_DISTRICTS } from '../data/bdDistricts';
import {
  cancelDirectCustomerOrder,
  deleteDirectCustomerAddress,
  DirectCustomer,
  loadDirectCustomerOrders,
  loginDirectCustomer,
  logoutDirectCustomer,
  registerDirectCustomer,
  saveDirectCustomerAddress,
} from '../lib/customerAuth';
import { db, handleFirestoreError, OperationType, tsToIso } from '../lib/firebase';
import { formatBDT, t } from '../lib/i18n';
import { CustomerAddress, Language, Order, Product } from '../types';
import { SafeImage } from './SafeImage';

interface CustomerAccountModalProps {
  open: boolean;
  lang: Language;
  user: User | null;
  directCustomer: DirectCustomer | null;
  onDirectCustomerChange: (customer: DirectCustomer | null) => void;
  wishlistIds: string[];
  products: Product[];
  savedAddresses: CustomerAddress[];
  onRefreshAddresses: () => Promise<void>;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onClose: () => void;
  onOpenProduct: (p: Product) => void;
  onToggleWishlist: (id: string) => void;
}

export const CustomerAccountModal: React.FC<CustomerAccountModalProps> = ({
  open,
  lang,
  user,
  directCustomer,
  onDirectCustomerChange,
  wishlistIds,
  products,
  savedAddresses,
  onRefreshAddresses,
  onSignIn,
  onSignOut,
  onClose,
  onOpenProduct,
  onToggleWishlist,
}) => {
  const [tab, setTab] = useState<'orders' | 'addresses' | 'wishlist'>('orders');
  const [orders, setOrders] = useState<Order[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);

  // Direct Customer Auth Form
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register');
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  const [label, setLabel] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [phone, setPhone] = useState('');
  const [district, setDistrict] = useState('Dhaka');
  const [addressText, setAddressText] = useState('');
  const [savingAddress, setSavingAddress] = useState(false);
  const [accountError, setAccountError] = useState('');

  const isLoggedIn = Boolean(user || directCustomer);

  const loadMyOrders = async () => {
    if (!user && !directCustomer) return;
    setLoadingOrders(true);
    try {
      if (user) {
        const q = query(
          collection(db, 'orders'),
          where('userId', '==', user.uid),
          orderBy('createdAt', 'desc'),
          limit(30)
        );
        const snap = await getDocs(q);
        setOrders(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              ...(data as Order),
              orderId: d.id,
              createdAt: tsToIso(data.createdAt),
              updatedAt: tsToIso(data.updatedAt),
            };
          })
        );
      } else if (directCustomer) {
        const directOrders = await loadDirectCustomerOrders(directCustomer);
        setOrders(directOrders);
      }
    } catch (err) {
      if (user) {
        try {
          const q2 = query(collection(db, 'orders'), where('userId', '==', user.uid), limit(30));
          const snap2 = await getDocs(q2);
          setOrders(
            snap2.docs
              .map((d) => {
                const data = d.data();
                return {
                  ...(data as Order),
                  orderId: d.id,
                  createdAt: tsToIso(data.createdAt),
                  updatedAt: tsToIso(data.updatedAt),
                };
              })
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          );
        } catch (innerErr) {
          console.error(err, innerErr);
        }
      } else {
        console.error(err);
      }
    } finally {
      setLoadingOrders(false);
    }
  };

  useEffect(() => {
    if (open && (user || directCustomer)) {
      void loadMyOrders();
    }
  }, [open, user, directCustomer]);

  if (!open) return null;

  const handleDirectRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const res = await registerDirectCustomer({
        name: regName,
        phone: regPhone,
        email: regEmail,
        password: regPassword,
      });
      if (!res.ok || !res.customer) {
        setAuthError(
          res.error || (lang === 'bn' ? 'অ্যাকাউন্ট তৈরি করা যায়নি।' : 'Could not create account.')
        );
        return;
      }
      onDirectCustomerChange(res.customer);
      setRegName('');
      setRegPhone('');
      setRegEmail('');
      setRegPassword('');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDirectLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const res = await loginDirectCustomer({
        identifier: loginIdentifier,
        password: loginPassword,
      });
      if (!res.ok || !res.customer) {
        setAuthError(
          res.error || (lang === 'bn' ? 'মোবাইল নম্বর/ইমেইল বা পাসওয়ার্ড সঠিক নয়।' : 'Invalid credentials.')
        );
        return;
      }
      onDirectCustomerChange(res.customer);
      setLoginIdentifier('');
      setLoginPassword('');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCombinedSignOut = async () => {
    if (user) {
      await onSignOut();
    }
    if (directCustomer) {
      await logoutDirectCustomer();
      onDirectCustomerChange(null);
    }
    setOrders([]);
  };

  const handleCancelOrder = async (orderId: string) => {
    setAccountError('');
    try {
      if (user) {
        const batch = writeBatch(db);
        batch.update(doc(db, 'orders', orderId), { status: 'cancelled', updatedAt: serverTimestamp() });
        batch.update(doc(db, 'order_tracking', orderId), { status: 'cancelled', updatedAt: serverTimestamp() });
        await batch.commit();
      } else if (directCustomer) {
        const ok = await cancelDirectCustomerOrder(orderId);
        if (!ok) {
          setAccountError(lang === 'bn' ? 'অর্ডার বাতিল করা যায়নি।' : 'Could not cancel order.');
          return;
        }
      }
      setOrders((prev) => prev.map((o) => (o.orderId === orderId ? { ...o, status: 'cancelled' } : o)));
    } catch {
      setAccountError(lang === 'bn' ? 'অর্ডার বাতিল করা যায়নি।' : 'Could not cancel order.');
    }
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user && !directCustomer) return;
    setAccountError('');
    if (recipientName.trim().length < 2 || phone.trim().length < 6 || addressText.trim().length < 4) {
      setAccountError(
        lang === 'bn'
          ? 'সঠিক নাম (২+ অক্ষর), ফোন নম্বর (৬+ সংখ্যা) ও পূর্ণ ঠিকানা (৪+ অক্ষর) দিন।'
          : 'Please enter valid name, phone (6+ digits), and address (4+ chars).'
      );
      return;
    }
    setSavingAddress(true);
    const id = `addr_${Date.now()}`;
    try {
      if (user) {
        await setDoc(doc(db, 'users', user.uid, 'addresses', id), {
          id,
          label: label.trim() || 'Home',
          recipientName: recipientName.trim(),
          phone: phone.trim(),
          district,
          address: addressText.trim(),
          isDefault: savedAddresses.length === 0,
          updatedAt: serverTimestamp(),
        });
        await onRefreshAddresses();
      } else if (directCustomer) {
        const updated = await saveDirectCustomerAddress(directCustomer, {
          id,
          label: label.trim() || 'Home',
          recipientName: recipientName.trim(),
          phone: phone.trim(),
          district,
          address: addressText.trim(),
          isDefault: savedAddresses.length === 0,
        });
        onDirectCustomerChange(updated);
      }
      setLabel('');
      setRecipientName('');
      setPhone('');
      setAddressText('');
    } catch {
      setAccountError(lang === 'bn' ? 'ঠিকানা সংরক্ষণ করা যায়নি।' : 'Could not save address.');
    } finally {
      setSavingAddress(false);
    }
  };

  const handleDeleteAddress = async (id: string) => {
    if (user) {
      try {
        await deleteDoc(doc(db, 'users', user.uid, 'addresses', id));
        await onRefreshAddresses();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/addresses/${id}`);
      }
    } else if (directCustomer) {
      const updated = await deleteDirectCustomerAddress(directCustomer, id);
      onDirectCustomerChange(updated);
    }
  };

  const wishlistProducts = products.filter((p) => wishlistIds.includes(p.id));
  const displayName = user?.displayName || directCustomer?.name || 'Customer';
  const displaySub = user?.email || directCustomer?.phone || directCustomer?.email || '';

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden border border-gray-200 shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <h2 className="text-lg font-bold text-gray-900">{t(lang, 'account')}</h2>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {!isLoggedIn ? (
            <div className="max-w-md mx-auto py-2 space-y-5">
              <div className="text-center space-y-1">
                <h3 className="text-base font-bold text-gray-900">
                  {authMode === 'register'
                    ? lang === 'bn'
                      ? 'নতুন কাস্টমার অ্যাকাউন্ট তৈরি করুন'
                      : 'Create Customer Account'
                    : lang === 'bn'
                      ? 'আপনার অ্যাকাউন্টে লগইন করুন'
                      : 'Sign In to Your Account'}
                </h3>
                <p className="text-xs text-gray-500">
                  {lang === 'bn'
                    ? 'আপনার অর্ডার হিস্ট্রি, ঠিকানা ও উইশলিস্ট সংরক্ষণ করতে সরাসরি অ্যাকাউন্ট তৈরি বা লগইন করুন।'
                    : 'Create an account or sign in directly to manage your orders, saved addresses, and wishlist.'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-gray-100">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setAuthError('');
                  }}
                  className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                    authMode === 'register' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600'
                  }`}
                >
                  {lang === 'bn' ? 'নতুন অ্যাকাউন্ট' : 'Create Account'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setAuthError('');
                  }}
                  className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                    authMode === 'login' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600'
                  }`}
                >
                  {lang === 'bn' ? 'লগইন করুন' : 'Sign In'}
                </button>
              </div>

              {authMode === 'register' ? (
                <form onSubmit={handleDirectRegister} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      {lang === 'bn' ? 'আপনার পূর্ণ নাম *' : 'Full Name *'}
                    </label>
                    <input
                      required
                      minLength={2}
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder={lang === 'bn' ? 'যেমন: রাকিব হাসান' : 'e.g. Rakib Hasan'}
                      className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-gray-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      {lang === 'bn' ? 'মোবাইল নম্বর *' : 'Mobile Number *'}
                    </label>
                    <input
                      required
                      minLength={6}
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-gray-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      {lang === 'bn' ? 'ইমেইল (ঐচ্ছিক)' : 'Email (Optional)'}
                    </label>
                    <input
                      type="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-gray-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      {lang === 'bn' ? 'পাসওয়ার্ড (কমপক্ষে ৪ অক্ষর) *' : 'Password (min 4 chars) *'}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={4}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="••••••"
                      className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-gray-900"
                    />
                  </div>
                  {authError && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                      {authError}
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full py-3 rounded-xl bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800 flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    <UserPlus className="w-4 h-4" />
                    {authBusy
                      ? lang === 'bn'
                        ? 'অ্যাকাউন্ট তৈরি হচ্ছে...'
                        : 'Creating Account...'
                      : lang === 'bn'
                        ? 'সরাসরি অ্যাকাউন্ট তৈরি করুন'
                        : 'Create Account'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleDirectLogin} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      {lang === 'bn' ? 'মোবাইল নম্বর বা ইমেইল *' : 'Mobile Number or Email *'}
                    </label>
                    <input
                      required
                      value={loginIdentifier}
                      onChange={(e) => setLoginIdentifier(e.target.value)}
                      placeholder={lang === 'bn' ? '01XXXXXXXXX অথবা ইমেইল' : '01XXXXXXXXX or email'}
                      className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-gray-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      {lang === 'bn' ? 'পাসওয়ার্ড *' : 'Password *'}
                    </label>
                    <input
                      type="password"
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="••••••"
                      className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-gray-900"
                    />
                  </div>
                  {authError && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                      {authError}
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full py-3 rounded-xl bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800 disabled:opacity-60"
                  >
                    {authBusy
                      ? lang === 'bn'
                        ? 'লগইন হচ্ছে...'
                        : 'Signing In...'
                      : lang === 'bn'
                        ? 'লগইন করুন'
                        : 'Sign In'}
                  </button>
                </form>
              )}

              <div className="relative flex items-center justify-center text-xs text-gray-400 pt-1">
                <span className="border-t border-gray-200 w-full" />
                <span className="bg-white px-3 shrink-0">{lang === 'bn' ? 'অথবা' : 'or'}</span>
                <span className="border-t border-gray-200 w-full" />
              </div>

              <button
                type="button"
                onClick={onSignIn}
                className="w-full py-2.5 rounded-xl border border-gray-300 bg-white text-gray-800 text-xs font-semibold hover:bg-gray-50"
              >
                {t(lang, 'signInGoogle')}
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-gray-50 border border-gray-200">
                <div className="flex items-center gap-3">
                  {user?.photoURL && (
                    <SafeImage
                      src={user.photoURL}
                      alt={displayName}
                      className="w-11 h-11 rounded-full object-cover border border-gray-200"
                    />
                  )}
                  <div>
                    <p className="text-sm font-bold text-gray-900">{displayName}</p>
                    <p className="text-xs text-gray-500">{displaySub}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCombinedSignOut()}
                  className="px-3.5 py-2 rounded-lg border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-100 flex items-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {t(lang, 'signOut')}
                </button>
              </div>

              {accountError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {accountError}
                </div>
              )}

              <div className="flex gap-2 border-b border-gray-200 pb-2">
                <button
                  type="button"
                  onClick={() => setTab('orders')}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                    tab === 'orders' ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  <Package className="w-3.5 h-3.5" />
                  {lang === 'bn' ? 'আমার অর্ডার' : 'My Orders'} ({orders.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('addresses')}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                    tab === 'addresses' ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5" />
                  {lang === 'bn' ? 'সেভ করা ঠিকানা' : 'Saved Addresses'} ({savedAddresses.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('wishlist')}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                    tab === 'wishlist' ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  <Heart className="w-3.5 h-3.5" />
                  {t(lang, 'wishlist')} ({wishlistProducts.length})
                </button>
              </div>

              {tab === 'orders' && (
                <div className="space-y-3">
                  {loadingOrders ? (
                    <p className="text-sm text-gray-500">{lang === 'bn' ? 'লোড হচ্ছে...' : 'Loading...'}</p>
                  ) : orders.length === 0 ? (
                    <p className="text-sm text-gray-500">{lang === 'bn' ? 'কোনো অর্ডার পাওয়া যায়নি।' : 'No orders yet.'}</p>
                  ) : (
                    orders.map((ord) => (
                      <div key={ord.orderId} className="p-4 rounded-xl border border-gray-200 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono-num text-sm font-bold text-gray-900">{ord.orderId}</span>
                          <span className="text-xs font-semibold uppercase text-gray-700">
                            {ord.status} · <span className="font-mono-num">{formatBDT(ord.total)}</span>
                          </span>
                        </div>
                        <p className="text-xs text-gray-500">
                          {ord.items.map((i) => `${lang === 'bn' ? i.nameBn : i.nameEn} (${i.size} × ${i.qty})`).join(', ')}
                        </p>
                        {ord.trackingCode && (
                          <p className="text-xs text-gray-700 font-mono-num">
                            Steadfast Tracking: {ord.trackingCode}
                          </p>
                        )}
                        {ord.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => handleCancelOrder(ord.orderId)}
                            className="text-xs font-semibold text-red-600 hover:underline"
                          >
                            {t(lang, 'cancelOrder')}
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === 'addresses' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {savedAddresses.map((a) => (
                      <div key={a.id} className="p-3.5 rounded-xl border border-gray-200 flex justify-between gap-2">
                        <div className="text-xs space-y-1">
                          <p className="font-bold text-gray-900">{a.label}</p>
                          <p>{a.recipientName} · {a.phone}</p>
                          <p className="text-gray-500">{a.address}, {a.district}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteAddress(a.id)}
                          className="text-gray-400 hover:text-red-600 self-start"
                          aria-label="Delete address"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <form onSubmit={handleSaveAddress} className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-3">
                    <h4 className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                      <Plus className="w-3.5 h-3.5" />
                      {lang === 'bn' ? 'নতুন ঠিকানা যোগ করুন' : 'Add New Address'}
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        required
                        placeholder={lang === 'bn' ? 'লেবেল (যেমন বাসা / অফিস)' : 'Label (Home / Office)'}
                        value={label}
                        onChange={(e) => setLabel(e.target.value)}
                        className="rounded-lg border border-gray-300 px-3 py-2 text-xs bg-white"
                      />
                      <input
                        required
                        minLength={2}
                        placeholder={t(lang, 'customerName')}
                        value={recipientName}
                        onChange={(e) => setRecipientName(e.target.value)}
                        className="rounded-lg border border-gray-300 px-3 py-2 text-xs bg-white"
                      />
                      <input
                        required
                        minLength={6}
                        placeholder={t(lang, 'phone')}
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="rounded-lg border border-gray-300 px-3 py-2 text-xs bg-white"
                      />
                      <select
                        value={district}
                        onChange={(e) => setDistrict(e.target.value)}
                        className="rounded-lg border border-gray-300 px-3 py-2 text-xs bg-white"
                      >
                        {BD_DISTRICTS.map((d) => (
                          <option key={d.en} value={d.en}>
                            {lang === 'bn' ? `${d.bn} (${d.en})` : d.en}
                          </option>
                        ))}
                      </select>
                    </div>
                    <input
                      required
                      minLength={4}
                      placeholder={t(lang, 'address')}
                      value={addressText}
                      onChange={(e) => setAddressText(e.target.value)}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs bg-white"
                    />
                    <button
                      type="submit"
                      disabled={savingAddress}
                      className="px-4 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800"
                    >
                      {savingAddress ? '...' : lang === 'bn' ? 'ঠিকানা সংরক্ষণ করুন' : 'Save Address'}
                    </button>
                  </form>
                </div>
              )}

              {tab === 'wishlist' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {wishlistProducts.length === 0 ? (
                    <p className="text-sm text-gray-500">{lang === 'bn' ? 'উইশলিস্ট খালি।' : 'Your wishlist is empty.'}</p>
                  ) : (
                    wishlistProducts.map((p) => (
                      <div key={p.id} className="p-3 rounded-xl border border-gray-200 flex items-center gap-3">
                        <SafeImage
                          src={p.images?.[0]?.url}
                          alt={p.nameEn}
                          className="w-14 h-14 rounded-lg object-cover border border-gray-100"
                        />
                        <div className="flex-1 min-w-0">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenProduct(p);
                            }}
                            className="text-xs font-bold text-gray-900 hover:underline truncate block w-full text-left"
                          >
                            {lang === 'bn' ? p.nameBn : p.nameEn}
                          </button>
                          <p className="text-xs font-mono-num text-gray-600">{formatBDT(p.salePrice)}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onToggleWishlist(p.id)}
                          className="text-red-500 p-1"
                          aria-label="Remove wishlist"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
