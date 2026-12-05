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
import { Heart, LogOut, MapPin, Package, Plus, Trash2, X } from 'lucide-react';
import { BD_DISTRICTS } from '../data/bdDistricts';
import { db, handleFirestoreError, OperationType, tsToIso } from '../lib/firebase';
import { formatBDT, t } from '../lib/i18n';
import { CustomerAddress, Language, Order, Product } from '../types';
import { SafeImage } from './SafeImage';

interface CustomerAccountModalProps {
  open: boolean;
  lang: Language;
  user: User | null;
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

  const [label, setLabel] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [phone, setPhone] = useState('');
  const [district, setDistrict] = useState('Dhaka');
  const [addressText, setAddressText] = useState('');
  const [savingAddress, setSavingAddress] = useState(false);
  const [accountError, setAccountError] = useState('');

  const loadMyOrders = async () => {
    if (!user) return;
    setLoadingOrders(true);
    try {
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
    } catch (err) {
      // Fallback query without composite index if needed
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
    } finally {
      setLoadingOrders(false);
    }
  };

  useEffect(() => {
    if (open && user) {
      void loadMyOrders();
    }
  }, [open, user]);

  if (!open) return null;

  const handleCancelOrder = async (orderId: string) => {
    setAccountError('');
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', orderId), { status: 'cancelled', updatedAt: serverTimestamp() });
      batch.update(doc(db, 'order_tracking', orderId), { status: 'cancelled', updatedAt: serverTimestamp() });
      await batch.commit();
      setOrders((prev) => prev.map((o) => (o.orderId === orderId ? { ...o, status: 'cancelled' } : o)));
    } catch {
      setAccountError(lang === 'bn' ? 'অর্ডার বাতিল করা যায়নি।' : 'Could not cancel order.');
    }
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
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
      setLabel('');
      setRecipientName('');
      setPhone('');
      setAddressText('');
      await onRefreshAddresses();
    } catch {
      setAccountError(lang === 'bn' ? 'ঠিকানা সংরক্ষণ করা যায়নি।' : 'Could not save address.');
    } finally {
      setSavingAddress(false);
    }
  };

  const handleDeleteAddress = async (id: string) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'addresses', id));
      await onRefreshAddresses();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/addresses/${id}`);
    }
  };

  const wishlistProducts = products.filter((p) => wishlistIds.includes(p.id));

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
          {!user ? (
            <div className="text-center py-8 space-y-4">
              <p className="text-sm text-gray-600">
                {lang === 'bn'
                  ? 'আপনার অর্ডার হিস্ট্রি, ঠিকানা ও উইশলিস্ট সংরক্ষণ করতে Google দিয়ে সাইন-ইন করুন।'
                  : 'Sign in with Google to access your order history, saved addresses, and wishlist.'}
              </p>
              <button
                type="button"
                onClick={onSignIn}
                className="px-6 py-3 rounded-xl bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800"
              >
                {t(lang, 'signInGoogle')}
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-gray-50 border border-gray-200">
                <div className="flex items-center gap-3">
                  {user.photoURL && (
                    <SafeImage
                      src={user.photoURL}
                      alt={user.displayName || 'User'}
                      className="w-11 h-11 rounded-full object-cover border border-gray-200"
                    />
                  )}
                  <div>
                    <p className="text-sm font-bold text-gray-900">{user.displayName || 'Customer'}</p>
                    <p className="text-xs text-gray-500">{user.email}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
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
