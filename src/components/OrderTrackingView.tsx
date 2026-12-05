import React, { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { CheckCircle2, PackageCheck, RefreshCw, Search, Truck, X } from 'lucide-react';
import { db, tsToIso } from '../lib/firebase';
import { formatBDT, t } from '../lib/i18n';
import { Language, OrderStatus, OrderTracking, StoreConfig } from '../types';

interface OrderTrackingViewProps {
  open: boolean;
  initialOrderId?: string;
  lang: Language;
  config: StoreConfig;
  onClose: () => void;
}

const STEPS: OrderStatus[] = ['pending', 'confirmed', 'processing', 'shipped', 'delivered'];

export const OrderTrackingView: React.FC<OrderTrackingViewProps> = ({
  open,
  initialOrderId = '',
  lang,
  config,
  onClose,
}) => {
  const [queryId, setQueryId] = useState(initialOrderId);
  const [loading, setLoading] = useState(false);
  const [record, setRecord] = useState<OrderTracking | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [liveSteadfast, setLiveSteadfast] = useState<string>('');
  const [checkingCourier, setCheckingCourier] = useState(false);

  const performLookup = async (idToLookup: string) => {
    const clean = idToLookup.trim().replace(/[^a-zA-Z0-9_\-]/g, '');
    if (!clean) return;
    setLoading(true);
    setErrorMsg('');
    setLiveSteadfast('');
    try {
      const snap = await getDoc(doc(db, 'order_tracking', clean));
      if (!snap.exists()) {
        setRecord(null);
        setErrorMsg(
          lang === 'bn'
            ? 'এই Order ID দিয়ে কোনো অর্ডার পাওয়া যায়নি। নম্বরটি আবার যাচাই করুন।'
            : 'No order found with this Order ID.'
        );
      } else {
        const d = snap.data();
        setRecord({
          ...(d as OrderTracking),
          orderId: snap.id,
          createdAt: tsToIso(d.createdAt),
          updatedAt: tsToIso(d.updatedAt),
        });
      }
    } catch (err) {
      console.error('Track lookup error:', err);
      setErrorMsg(lang === 'bn' ? 'ট্র্যাকিং তথ্য লোড করা যায়নি।' : 'Failed to load tracking info.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && initialOrderId) {
      setQueryId(initialOrderId);
      void performLookup(initialOrderId);
    }
  }, [open, initialOrderId]);

  if (!open) return null;

  const handleLiveSteadfastCheck = async () => {
    if (!record?.trackingCode) return;
    setCheckingCourier(true);
    try {
      const workerBase = (config.shipping.workerUrl || '').trim().replace(/\/+$/, '');
      const workerParam = workerBase ? `?workerUrl=${encodeURIComponent(workerBase)}` : '';
      let json: { delivery_status?: string; error?: string } = {};
      let ok = false;

      const res = await fetch(`/api/steadfast/status/${encodeURIComponent(record.trackingCode)}${workerParam}`);
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        json = (await res.json()) as typeof json;
        ok = res.ok;
      }

      if (!ok && workerBase) {
        const wRes = await fetch(`${workerBase}/status_by_trackingcode/${encodeURIComponent(record.trackingCode)}`);
        json = (await wRes.json()) as typeof json;
        ok = wRes.ok;
      }

      if (ok && json.delivery_status) {
        setLiveSteadfast(json.delivery_status);
      } else {
        setLiveSteadfast(json.error || 'Unavailable');
      }
    } catch {
      setLiveSteadfast('Connection failed');
    } finally {
      setCheckingCourier(false);
    }
  };

  const activeIdx = record ? STEPS.indexOf(record.status) : -1;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-2xl w-full p-6 border border-gray-200 shadow-2xl space-y-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
            <Truck className="w-5 h-5 text-[#C81E1E]" />
            {t(lang, 'trackTitle')}
          </h2>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void performLookup(queryId);
          }}
          className="flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
            <input
              value={queryId}
              onChange={(e) => setQueryId(e.target.value)}
              placeholder={t(lang, 'trackPrompt')}
              className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-gray-300 text-sm font-mono-num focus:outline-none focus:border-gray-900"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 rounded-xl bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800 disabled:opacity-50"
          >
            {loading ? '...' : t(lang, 'trackBtn')}
          </button>
        </form>

        {errorMsg && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{errorMsg}</div>
        )}

        {record && (
          <div className="space-y-5 p-5 rounded-xl bg-gray-50 border border-gray-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs text-gray-500">Order ID</p>
                <p className="font-mono-num text-base font-bold text-gray-900">{record.orderId}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-gray-500">
                  {record.district} · {record.itemCount} {t(lang, 'items')}
                </p>
                <p className="font-mono-num text-base font-bold text-gray-900">{formatBDT(record.total)}</p>
              </div>
            </div>

            {record.status === 'cancelled' ? (
              <div className="p-3 rounded-lg bg-red-100 text-red-800 text-xs font-bold uppercase text-center">
                {lang === 'bn' ? 'এই অর্ডারটি বাতিল করা হয়েছে (Cancelled)' : 'Order Cancelled'}
              </div>
            ) : (
              <div className="grid grid-cols-5 gap-2 pt-2">
                {STEPS.map((st, idx) => {
                  const done = idx <= activeIdx;
                  return (
                    <div key={st} className="text-center space-y-1.5">
                      <div
                        className={`mx-auto w-8 h-8 rounded-full flex items-center justify-center border ${
                          done
                            ? 'bg-gray-900 text-white border-gray-900'
                            : 'bg-white text-gray-400 border-gray-300'
                        }`}
                      >
                        {done ? <CheckCircle2 className="w-4 h-4" /> : <PackageCheck className="w-4 h-4" />}
                      </div>
                      <p className={`text-[11px] font-semibold capitalize ${done ? 'text-gray-900' : 'text-gray-400'}`}>
                        {st}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="pt-3 border-t border-gray-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5 text-gray-600">
                <p>
                  <strong>{lang === 'bn' ? 'কুরিয়ার:' : 'Courier:'}</strong>{' '}
                  {record.courierName || 'Steadfast Courier'}
                </p>
                {record.trackingCode ? (
                  <p>
                    <strong>Tracking Code:</strong>{' '}
                    <span className="font-mono-num font-bold text-gray-900">{record.trackingCode}</span>
                    {record.consignmentId ? ` (CID: ${record.consignmentId})` : ''}
                  </p>
                ) : (
                  <p>{lang === 'bn' ? 'পার্সেল বুকিং প্রক্রিয়াধীন' : 'Consignment booking pending'}</p>
                )}
                {(liveSteadfast || record.courierStatus) && (
                  <p className="text-emerald-700 font-semibold">
                    Live Courier Status: {liveSteadfast || record.courierStatus}
                  </p>
                )}
              </div>

              {record.trackingCode && (
                <button
                  type="button"
                  onClick={handleLiveSteadfastCheck}
                  disabled={checkingCourier}
                  className="px-3.5 py-2 rounded-lg bg-white border border-gray-300 text-xs font-semibold hover:bg-gray-100 flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingCourier ? 'animate-spin' : ''}`} />
                  {lang === 'bn' ? 'লাইভ স্ট্যাটাস চেক' : 'Check Live Status'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
