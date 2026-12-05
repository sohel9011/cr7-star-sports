import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { CheckCircle2, MessageCircle, Minus, Plus, ShoppingBag, Tag, Trash2, Truck, X } from 'lucide-react';
import { BD_DISTRICTS } from '../data/bdDistricts';
import { DirectCustomer, recordLocalPlacedOrder } from '../lib/customerAuth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatBDT, t } from '../lib/i18n';
import { CartItem, Coupon, CustomerAddress, Language, Order, PaymentMethod, StoreConfig } from '../types';
import { SafeImage } from './SafeImage';

interface CartDrawerProps {
  open: boolean;
  lang: Language;
  items: CartItem[];
  onClose: () => void;
  onUpdateQty: (key: string, delta: number) => void;
  onRemoveItem: (key: string) => void;
  onProceedCheckout: () => void;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  open,
  lang,
  items,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onProceedCheckout,
}) => {
  if (!open) return null;

  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.qty, 0);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white h-full flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200">
          <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
            <ShoppingBag className="w-4 h-4" />
            {t(lang, 'cart')} ({items.reduce((s, i) => s + i.qty, 0)})
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-gray-100 text-gray-600"
            aria-label="Close bag"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {items.length === 0 ? (
            <div className="text-center py-16 text-gray-500 text-sm">
              {lang === 'bn' ? 'আপনার শপিং ব্যাগটি এখনো খালি।' : 'Your shopping bag is currently empty.'}
            </div>
          ) : (
            items.map((item) => (
              <div key={item.key} className="flex gap-3 p-3 rounded-xl border border-gray-200 bg-white">
                <SafeImage
                  src={item.image}
                  alt={lang === 'bn' ? item.nameBn : item.nameEn}
                  className="w-16 h-16 rounded-lg object-cover border border-gray-100 shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm font-semibold text-gray-900 truncate">
                    {lang === 'bn' ? item.nameBn : item.nameEn}
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {lang === 'bn' ? item.colorNameBn : item.colorName} · {t(lang, 'size')}: {item.size}
                  </p>
                  <div className="mt-2 flex items-center justify-between">
                    <div className="flex items-center border border-gray-200 rounded-lg">
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.key, -1)}
                        className="p-1 text-gray-600 hover:bg-gray-100"
                        aria-label="Decrease"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="px-2 text-xs font-bold font-mono-num">{item.qty}</span>
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.key, 1)}
                        className="p-1 text-gray-600 hover:bg-gray-100"
                        aria-label="Increase"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold font-mono-num text-gray-900">
                        {formatBDT(item.unitPrice * item.qty)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.key)}
                        className="text-gray-400 hover:text-red-600"
                        aria-label="Remove"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {items.length > 0 && (
          <div className="p-5 border-t border-gray-200 bg-gray-50 space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-600">{t(lang, 'subtotal')}</span>
              <span className="text-lg font-bold font-mono-num text-gray-900">{formatBDT(subtotal)}</span>
            </div>
            <button
              type="button"
              onClick={onProceedCheckout}
              className="w-full py-3 rounded-xl bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800 transition-colors"
            >
              {t(lang, 'checkout')} →
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

interface CheckoutModalProps {
  open: boolean;
  lang: Language;
  items: CartItem[];
  config: StoreConfig;
  user: User | null;
  directCustomer?: DirectCustomer | null;
  savedAddresses: CustomerAddress[];
  onClose: () => void;
  onOrderSuccess: (order: Order) => void;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  open,
  lang,
  items,
  config,
  user,
  directCustomer,
  savedAddresses,
  onClose,
  onOrderSuccess,
}) => {
  const defaultAddr = savedAddresses.find((a) => a.isDefault) || savedAddresses[0];
  const [customerName, setCustomerName] = useState(
    defaultAddr?.recipientName || user?.displayName || directCustomer?.name || ''
  );
  const [phone, setPhone] = useState(defaultAddr?.phone || directCustomer?.phone || '');
  const [email, setEmail] = useState(user?.email || directCustomer?.email || '');
  const [district, setDistrict] = useState(defaultAddr?.district || 'Dhaka');
  const [address, setAddress] = useState(defaultAddr?.address || '');
  const [note, setNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [trxId, setTrxId] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const [couponMessage, setCouponMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    const addr = savedAddresses.find((a) => a.isDefault) || savedAddresses[0];
    if (!customerName && (addr?.recipientName || user?.displayName || directCustomer?.name)) {
      setCustomerName(addr?.recipientName || user?.displayName || directCustomer?.name || '');
    }
    if (!phone && (addr?.phone || directCustomer?.phone)) {
      setPhone(addr?.phone || directCustomer?.phone || '');
    }
    if (!email && (user?.email || directCustomer?.email)) {
      setEmail(user?.email || directCustomer?.email || '');
    }
    if (addr?.district && district === 'Dhaka') {
      setDistrict(addr.district);
    }
    if (!address && addr?.address) {
      setAddress(addr.address);
    }
  }, [open, user, directCustomer, savedAddresses]);

  const subtotal = useMemo(() => items.reduce((s, i) => s + i.unitPrice * i.qty, 0), [items]);

  const rawDeliveryCharge = useMemo(() => {
    const custom = config.shipping.customDistrictCharges?.[district];
    if (typeof custom === 'number' && custom >= 0) return custom;
    const distObj = BD_DISTRICTS.find((d) => d.en === district);
    return distObj?.isDhaka ? config.shipping.dhakaInsideCharge : config.shipping.dhakaOutsideCharge;
  }, [config.shipping, district]);

  const deliveryCharge = useMemo(() => {
    if (appliedCoupon?.type === 'free_delivery') return 0;
    if (config.shipping.freeDeliveryThreshold > 0 && subtotal >= config.shipping.freeDeliveryThreshold) {
      return 0;
    }
    return rawDeliveryCharge;
  }, [appliedCoupon, config.shipping.freeDeliveryThreshold, rawDeliveryCharge, subtotal]);

  const discount = useMemo(() => {
    if (!appliedCoupon) return 0;
    if (appliedCoupon.type === 'free_delivery') return 0;
    if (appliedCoupon.type === 'percentage') {
      const pct = Math.round((subtotal * appliedCoupon.value) / 100);
      return appliedCoupon.maxDiscount ? Math.min(pct, appliedCoupon.maxDiscount) : pct;
    }
    return Math.min(subtotal, appliedCoupon.value);
  }, [appliedCoupon, subtotal]);

  const total = Math.max(0, subtotal - discount + deliveryCharge);

  if (!open) return null;

  const handleApplyCoupon = async () => {
    const code = couponInput.trim().toUpperCase().replace(/[^A-Z0-9_\-]/g, '');
    if (!code) return;
    setCouponMessage('');
    try {
      const snap = await getDoc(doc(db, 'coupons', code));
      if (!snap.exists()) {
        setAppliedCoupon(null);
        setCouponMessage(lang === 'bn' ? 'কুপন কোডটি সঠিক নয়।' : 'Invalid coupon code.');
        return;
      }
      const c = snap.data() as Coupon;
      if (!c.active) {
        setAppliedCoupon(null);
        setCouponMessage(lang === 'bn' ? 'এই কুপনটি বর্তমানে নিষ্ক্রিয়।' : 'Coupon is inactive.');
        return;
      }
      if (c.expiresAt && new Date(c.expiresAt).getTime() < Date.now()) {
        setAppliedCoupon(null);
        setCouponMessage(lang === 'bn' ? 'কুপনের মেয়াদ শেষ হয়েছে।' : 'Coupon has expired.');
        return;
      }
      if (c.minOrderAmount && subtotal < c.minOrderAmount) {
        setAppliedCoupon(null);
        setCouponMessage(
          lang === 'bn'
            ? `ন্যূনতম ${formatBDT(c.minOrderAmount)} অর্ডারে প্রযোজ্য।`
            : `Minimum order ${formatBDT(c.minOrderAmount)} required.`
        );
        return;
      }
      setAppliedCoupon(c);
      setCouponMessage(lang === 'bn' ? 'কুপন সফলভাবে প্রয়োগ হয়েছে!' : 'Coupon applied!');
    } catch (err) {
      console.error(err);
      setCouponMessage(lang === 'bn' ? 'কুপন যাচাই করা যায়নি।' : 'Could not verify coupon.');
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (customerName.trim().length < 2) {
      setErrorMsg(lang === 'bn' ? 'অনুগ্রহ করে আপনার পূর্ণ নাম লিখুন (কমপক্ষে ২ অক্ষর)।' : 'Please enter your full name (min 2 chars).');
      return;
    }
    if (phone.trim().length < 6) {
      setErrorMsg(lang === 'bn' ? 'অনুগ্রহ করে সঠিক মোবাইল নম্বর দিন।' : 'Please enter a valid mobile number (min 6 chars).');
      return;
    }
    if (address.trim().length < 4) {
      setErrorMsg(lang === 'bn' ? 'অনুগ্রহ করে বিস্তারিত ঠিকানা লিখুন।' : 'Please enter your full delivery address (min 4 chars).');
      return;
    }

    if (subtotal < (config.minOrderAmount || 0)) {
      setErrorMsg(
        lang === 'bn'
          ? `ন্যূনতম অর্ডার পরিমাণ ${formatBDT(config.minOrderAmount)}।`
          : `Minimum order amount is ${formatBDT(config.minOrderAmount)}.`
      );
      return;
    }

    if (paymentMethod !== 'cod' && !trxId.trim()) {
      setErrorMsg(lang === 'bn' ? 'অনুগ্রহ করে Transaction ID / রেফারেন্স দিন।' : 'Please enter Transaction ID / Reference.');
      return;
    }

    setSubmitting(true);
    const orderId = `CR7-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
    const orderItems = items.map((i) => ({
      productId: i.productId,
      nameEn: i.nameEn,
      nameBn: i.nameBn,
      image: i.image,
      colorName: i.colorName,
      colorNameBn: i.colorNameBn,
      size: i.size,
      qty: i.qty,
      unitPrice: i.unitPrice,
      lineTotal: i.unitPrice * i.qty,
    }));

    const isGuest = !user;
    const userId = user ? user.uid : 'guest';

    const orderDocPayload = {
      orderId,
      userId,
      isGuest,
      customerName: customerName.trim(),
      phone: phone.trim(),
      email: email.trim(),
      district,
      address: address.trim(),
      note: note.trim(),
      items: orderItems,
      subtotal,
      deliveryCharge,
      discount,
      couponCode: appliedCoupon?.code || '',
      total,
      paymentMethod,
      trxId: trxId.trim(),
      paymentVerified: false,
      status: 'pending',
      consignmentId: '',
      trackingCode: '',
      courierStatus: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const trackingDocPayload = {
      orderId,
      status: 'pending',
      courierName: config.shipping.courierName || 'Steadfast Courier',
      trackingCode: '',
      consignmentId: '',
      courierStatus: '',
      district,
      total,
      itemCount: items.reduce((s, i) => s + i.qty, 0),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'orders', orderId), orderDocPayload);
      batch.set(doc(db, 'order_tracking', orderId), trackingDocPayload);
      await batch.commit();

      let trackingCode = '';
      let consignmentId = '';
      let courierStatus = '';

      if (config.shipping.autoDispatch) {
        try {
          const res = await fetch('/api/orders/auto-dispatch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              invoice: orderId,
              recipient_name: customerName.trim(),
              recipient_phone: phone.trim(),
              recipient_address: `${address.trim()}, ${district}`,
              cod_amount: paymentMethod === 'cod' ? total : 0,
              note: note.trim() || 'CR7 STAR SPORTS',
              workerUrl: config.shipping.workerUrl || undefined,
            }),
          });
          if (res.ok) {
            const data = (await res.json()) as { consignment?: { consignment_id?: number | string; tracking_code?: string; status?: string } };
            if (data.consignment) {
              consignmentId = String(data.consignment.consignment_id || '');
              trackingCode = String(data.consignment.tracking_code || '');
              courierStatus = String(data.consignment.status || 'in_review');
            }
          }
        } catch {
          // auto-dispatch optional fallback
        }
      }

      const placedOrder: Order = {
        ...orderDocPayload,
        status: 'pending',
        consignmentId,
        trackingCode,
        courierStatus,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      recordLocalPlacedOrder({
        ...placedOrder,
        userId: user ? user.uid : directCustomer?.id || 'guest',
      });

      void fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId,
          userId: user ? user.uid : directCustomer?.id || 'guest',
          customerName: customerName.trim(),
          customerPhone: phone.trim(),
          customerEmail: email.trim(),
          district,
          address: address.trim(),
          note: note.trim(),
          paymentMethod,
          trxId: trxId.trim(),
          couponCode: appliedCoupon?.code || '',
          discountAmount: discount,
          subtotal,
          deliveryCharge,
          totalAmount: total,
          consignmentId,
          trackingCode,
          courierStatus,
          items: orderItems,
        }),
      }).catch(() => {
        // non-blocking server order sync
      });

      onOrderSuccess(placedOrder);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `orders/${orderId}`);
      } catch {
        setErrorMsg(lang === 'bn' ? 'অর্ডার জমা দিতে সমস্যা হয়েছে। আবার চেষ্টা করুন।' : 'Failed to place order. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleWhatsappDirect = () => {
    const waNumber = (config.social.whatsapp || '8801700000000').replace(/[^0-9]/g, '');
    const list = items
      .map((i, idx) => `${idx + 1}. ${lang === 'bn' ? i.nameBn : i.nameEn} (${i.colorName} / ${i.size}) x${i.qty}`)
      .join('\n');
    const msg = encodeURIComponent(
      `CR7 STAR SPORTS অর্ডার:\nনাম: ${customerName || '-'}\nফোন: ${phone || '-'}\nজেলা: ${district}\nঠিকানা: ${address || '-'}\n\nপণ্য:\n${list}\n\nসর্বমোট: ${formatBDT(total)}`
    );
    window.open(`https://wa.me/${waNumber}?text=${msg}`, '_blank', 'noopener,noreferrer');
  };

  const enabledMethods = (['cod', 'bkash', 'nagad', 'rocket', 'bank'] as PaymentMethod[]).filter(
    (m) => config.payments[m]?.enabled
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs overflow-y-auto p-0 sm:p-6">
      <div className="max-w-4xl mx-auto bg-white sm:rounded-2xl shadow-2xl border border-gray-200 overflow-hidden my-0 sm:my-4">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <div>
            <h2 className="text-lg font-bold text-gray-900">{t(lang, 'checkout')}</h2>
            <p className="text-xs text-gray-500">
              {user
                ? `${user.email}`
                : directCustomer
                  ? `${directCustomer.name} (${directCustomer.phone})`
                  : t(lang, 'guestCheckout')}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100 text-gray-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handlePlaceOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-6 p-6">
          {/* Customer Details */}
          <div className="lg:col-span-7 space-y-4">
            {savedAddresses.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700">
                  {lang === 'bn' ? 'সেভ করা ঠিকানা থেকে বেছে নিন' : 'Use Saved Address'}
                </label>
                <div className="flex flex-wrap gap-2">
                  {savedAddresses.map((addr) => (
                    <button
                      key={addr.id}
                      type="button"
                      onClick={() => {
                        setCustomerName(addr.recipientName);
                        setPhone(addr.phone);
                        setDistrict(addr.district);
                        setAddress(addr.address);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-medium hover:border-gray-900"
                    >
                      {addr.label} · {addr.district}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">{t(lang, 'customerName')} *</label>
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-gray-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">{t(lang, 'phone')} *</label>
                <input
                  required
                  minLength={6}
                  maxLength={32}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="017XXXXXXXX"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-gray-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">{t(lang, 'district')} *</label>
                <select
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white focus:outline-none focus:border-gray-900"
                >
                  {BD_DISTRICTS.map((d) => (
                    <option key={d.en} value={d.en}>
                      {lang === 'bn' ? `${d.bn} (${d.en})` : d.en}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">{t(lang, 'emailOptional')}</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-gray-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">{t(lang, 'address')} *</label>
              <textarea
                required
                minLength={4}
                maxLength={500}
                rows={2}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-gray-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">{t(lang, 'orderNote')}</label>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-gray-900"
              />
            </div>

            {/* Payment Methods */}
            <div className="space-y-2.5 pt-2">
              <label className="block text-xs font-bold text-gray-900">{t(lang, 'paymentMethod')}</label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {enabledMethods.map((method) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setPaymentMethod(method)}
                    className={`py-2.5 px-3 rounded-lg border text-xs font-semibold uppercase transition-colors ${
                      paymentMethod === method
                        ? 'border-gray-900 bg-gray-900 text-white'
                        : 'border-gray-200 bg-white text-gray-700 hover:border-gray-400'
                    }`}
                  >
                    {method === 'cod' ? 'Cash on Delivery' : method}
                  </button>
                ))}
              </div>
              <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-700 space-y-2">
                <p>{lang === 'bn' ? config.payments[paymentMethod].instructionBn : config.payments[paymentMethod].instructionEn}</p>
                {config.payments[paymentMethod].accountNumber && (
                  <p className="font-mono-num font-bold text-gray-900">
                    {config.payments[paymentMethod].accountNumber} ({config.payments[paymentMethod].accountType})
                  </p>
                )}
                {paymentMethod !== 'cod' && (
                  <div>
                    <label className="block font-semibold text-gray-800 mb-1">{t(lang, 'trxIdLabel')} *</label>
                    <input
                      required
                      value={trxId}
                      onChange={(e) => setTrxId(e.target.value)}
                      placeholder="e.g. 9HG712KLP"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white focus:outline-none focus:border-gray-900"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Summary & Coupon */}
          <div className="lg:col-span-5 space-y-4">
            <div className="p-4 rounded-xl border border-gray-200 bg-gray-50 space-y-3">
              <h3 className="text-sm font-bold text-gray-900">
                {lang === 'bn' ? 'অর্ডার সারাংশ' : 'Order Summary'} ({items.reduce((s, i) => s + i.qty, 0)})
              </h3>
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {items.map((item) => (
                  <div key={item.key} className="flex items-center justify-between text-xs">
                    <div className="min-w-0 pr-2">
                      <p className="font-semibold text-gray-900 truncate">
                        {lang === 'bn' ? item.nameBn : item.nameEn}
                      </p>
                      <p className="text-gray-500">
                        {lang === 'bn' ? item.colorNameBn : item.colorName} · {item.size} × {item.qty}
                      </p>
                    </div>
                    <span className="font-mono-num font-semibold text-gray-900 shrink-0">
                      {formatBDT(item.unitPrice * item.qty)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Coupon */}
              <div className="pt-2 border-t border-gray-200">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Tag className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
                    <input
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value)}
                      placeholder={t(lang, 'couponCode')}
                      className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-gray-300 bg-white uppercase"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleApplyCoupon}
                    className="px-3 py-1.5 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800"
                  >
                    {t(lang, 'applyCoupon')}
                  </button>
                </div>
                {couponMessage && <p className="text-[11px] mt-1 text-gray-700 font-medium">{couponMessage}</p>}
              </div>

              {/* Totals */}
              <div className="pt-3 border-t border-gray-200 space-y-1.5 text-sm">
                <div className="flex justify-between text-gray-600">
                  <span>{t(lang, 'subtotal')}</span>
                  <span className="font-mono-num">{formatBDT(subtotal)}</span>
                </div>
                <div className="flex justify-between text-gray-600">
                  <span className="flex items-center gap-1">
                    <Truck className="w-3.5 h-3.5" />
                    {t(lang, 'deliveryCharge')} ({district})
                  </span>
                  <span className="font-mono-num">
                    {deliveryCharge === 0 ? t(lang, 'free') : formatBDT(deliveryCharge)}
                  </span>
                </div>
                {discount > 0 && (
                  <div className="flex justify-between text-emerald-700 font-medium">
                    <span>{t(lang, 'discount')}</span>
                    <span className="font-mono-num">-{formatBDT(discount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-base font-bold text-gray-900 pt-2 border-t border-gray-200">
                  <span>{t(lang, 'grandTotal')}</span>
                  <span className="font-mono-num">{formatBDT(total)}</span>
                </div>
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || items.length === 0}
              className="w-full py-3.5 rounded-xl bg-[#C81E1E] text-white text-sm font-bold hover:bg-red-800 disabled:opacity-50 transition-colors"
            >
              {submitting
                ? lang === 'bn'
                  ? 'অর্ডার প্রসেস হচ্ছে...'
                  : 'Confirming Order...'
                : `${t(lang, 'placeOrder')} · ${formatBDT(total)}`}
            </button>

            <button
              type="button"
              onClick={handleWhatsappDirect}
              className="w-full py-2.5 rounded-xl border border-emerald-600 text-emerald-700 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-emerald-50"
            >
              <MessageCircle className="w-4 h-4" />
              {t(lang, 'orderWhatsapp')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface OrderConfirmationModalProps {
  order: Order | null;
  lang: Language;
  onClose: () => void;
  onTrackOrder: (orderId: string) => void;
}

export const OrderConfirmationModal: React.FC<OrderConfirmationModalProps> = ({
  order,
  lang,
  onClose,
  onTrackOrder,
}) => {
  if (!order) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full p-6 border border-gray-200 shadow-2xl space-y-4 text-center">
        <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-7 h-7" />
        </div>
        <h2 className="text-xl font-bold text-gray-900">{t(lang, 'orderConfirmed')}</h2>
        <p className="text-sm text-gray-600">
          {lang === 'bn' ? 'আপনার অর্ডার নম্বরটি সংরক্ষণ করুন:' : 'Save your Order ID for live tracking:'}
        </p>
        <div className="p-3 rounded-xl bg-gray-100 font-mono-num text-base font-bold text-gray-900 select-all">
          {order.orderId}
        </div>
        <div className="text-xs text-gray-600 space-y-1 text-left bg-gray-50 p-3.5 rounded-xl border border-gray-200">
          <p>
            <strong>{lang === 'bn' ? 'ক্রেতা:' : 'Customer:'}</strong> {order.customerName} ({order.phone})
          </p>
          <p>
            <strong>{lang === 'bn' ? 'ঠিকানা:' : 'Delivery:'}</strong> {order.address}, {order.district}
          </p>
          <p>
            <strong>{lang === 'bn' ? 'সর্বমোট:' : 'Total:'}</strong>{' '}
            <span className="font-mono-num font-bold">{formatBDT(order.total)}</span>
          </p>
          {order.trackingCode && (
            <p>
              <strong>Steadfast Tracking:</strong> <span className="font-mono-num">{order.trackingCode}</span>
            </p>
          )}
        </div>
        <div className="flex gap-3 pt-2">
          <button
            type="button"
            onClick={() => {
              onTrackOrder(order.orderId);
              onClose();
            }}
            className="flex-1 py-2.5 rounded-xl bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800"
          >
            {t(lang, 'trackOrder')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-700 text-xs font-semibold hover:bg-gray-50"
          >
            {lang === 'bn' ? 'বন্ধ করুন' : 'Continue Shopping'}
          </button>
        </div>
      </div>
    </div>
  );
};
