import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Copy, Download, KeyRound, Plus, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { BD_DISTRICTS } from '../data/bdDistricts';
import { db, handleFirestoreError, OperationType, sanitizeId } from '../lib/firebase';
import {
  AdminUser,
  NewsletterCampaign,
  NewsletterSubscriber,
  Order,
  PaymentMethod,
  Product,
  SocialPost,
  StoreConfig,
} from '../types';

export const CLOUDFLARE_WORKER_TEMPLATE = `// Free Cloudflare Worker Relay for Steadfast Courier (GitHub Pages / Static Hosting)
export default {
  async fetch(request, env) {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });

    const url = new URL(request.url);
    const target = 'https://portal.packzy.com/api/v1' + url.pathname;
    const init = {
      method: request.method,
      headers: {
        'Api-Key': env.STEADFAST_API_KEY,
        'Secret-Key': env.STEADFAST_SECRET_KEY,
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: request.method === 'POST' ? await request.text() : undefined,
    };
    const resp = await fetch(target, init);
    const text = await resp.text();
    return new Response(text, { status: resp.status, headers: { ...cors, 'Content-Type': 'application/json' } });
  },
};`;

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

interface ConfigEditorProps {
  config: StoreConfig;
  onSaveConfig: (next: StoreConfig) => Promise<void>;
  saving: boolean;
}

export const BrandingTab: React.FC<ConfigEditorProps> = ({ config, onSaveConfig, saving }) => {
  const [draft, setDraft] = useState(config);
  useEffect(() => {
    setDraft(config);
  }, [config]);
  return (
    <div className="space-y-5 max-w-3xl">
      <h3 className="text-lg font-bold text-gray-900">11. Logo, Branding & Mega Announcement</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Brand Name</label>
          <input
            value={draft.brandName}
            onChange={(e) => setDraft({ ...draft, brandName: e.target.value })}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Logo URL</label>
          <input
            value={draft.logoUrl}
            onChange={(e) => setDraft({ ...draft, logoUrl: e.target.value })}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Favicon URL</label>
          <input
            value={draft.faviconUrl || ''}
            onChange={(e) => setDraft({ ...draft, faviconUrl: e.target.value })}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Primary Color</label>
            <input
              type="color"
              value={draft.primaryColor}
              onChange={(e) => setDraft({ ...draft, primaryColor: e.target.value })}
              className="w-full h-10 rounded-lg border border-gray-300 p-1"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Accent Color</label>
            <input
              type="color"
              value={draft.accentColor}
              onChange={(e) => setDraft({ ...draft, accentColor: e.target.value })}
              className="w-full h-10 rounded-lg border border-gray-300 p-1"
            />
          </div>
        </div>
      </div>

      <div className="p-4 rounded-xl border border-gray-200 bg-gray-50 space-y-3">
        <label className="flex items-center gap-2 text-sm font-semibold text-gray-900">
          <input
            type="checkbox"
            checked={draft.announcementActive}
            onChange={(e) => setDraft({ ...draft, announcementActive: e.target.checked })}
          />
          Show Top Mega Announcement Bar
        </label>
        <input
          placeholder="Announcement (Bangla)"
          value={draft.announcementBn}
          onChange={(e) => setDraft({ ...draft, announcementBn: e.target.value })}
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white"
        />
        <input
          placeholder="Announcement (English)"
          value={draft.announcementEn}
          onChange={(e) => setDraft({ ...draft, announcementEn: e.target.value })}
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white"
        />
      </div>

      <button
        type="button"
        disabled={saving}
        onClick={() => onSaveConfig(draft)}
        className="px-5 py-2.5 rounded-xl bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800 disabled:opacity-50"
      >
        {saving ? 'Saving...' : 'Save Branding'}
      </button>
    </div>
  );
};

interface WebsiteSettingsTabProps extends ConfigEditorProps {
  onDownloadCatalogJson: () => void;
  onExportFullBackup: () => void;
  onImportFullBackup: (file: File) => void;
}

export const WebsiteSettingsTab: React.FC<WebsiteSettingsTabProps> = ({
  config,
  onSaveConfig,
  saving,
  onDownloadCatalogJson,
  onExportFullBackup,
  onImportFullBackup,
}) => {
  const [draft, setDraft] = useState(config);
  useEffect(() => {
    setDraft(config);
  }, [config]);

  const sectionList: Array<{ key: keyof StoreConfig['sections']; label: string }> = [
    { key: 'heroBanner', label: 'Hero Banner Slider' },
    { key: 'categories', label: 'Categories Grid' },
    { key: 'mensFashion', label: "Men's Fashion" },
    { key: 'womensFashion', label: "Women's Fashion" },
    { key: 'newArrivals', label: 'New Arrivals' },
    { key: 'bestSellers', label: 'Best Sellers' },
    { key: 'specialCollection', label: 'Special Collection' },
    { key: 'featured', label: 'Featured' },
    { key: 'trending', label: 'Trending' },
    { key: 'discountDeals', label: 'Discount Deals' },
    { key: 'youMayLike', label: 'You May Like' },
    { key: 'reviews', label: 'Approved Reviews' },
    { key: 'socialPosts', label: 'Social Posts' },
    { key: 'newsletter', label: 'Newsletter Subscription' },
  ];

  return (
    <div className="space-y-6 max-w-4xl">
      <h3 className="text-lg font-bold text-gray-900">12. Website Settings, Section Toggles & Backup</h3>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Default Storefront Language</label>
          <select
            value={draft.defaultLanguage}
            onChange={(e) => setDraft({ ...draft, defaultLanguage: e.target.value as 'bn' | 'en' })}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white"
          >
            <option value="bn">বাংলা (Bangla Default)</option>
            <option value="en">English</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Minimum Order Amount (৳)</label>
          <input
            type="number"
            min={0}
            value={draft.minOrderAmount}
            onChange={(e) => setDraft({ ...draft, minOrderAmount: Number(e.target.value) || 0 })}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono-num"
          />
        </div>
      </div>

      <div className="p-4 rounded-xl border border-gray-200 bg-gray-50 space-y-3">
        <p className="text-xs font-bold text-gray-800 uppercase">Homepage Dynamic Sections</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
          {sectionList.map((s) => (
            <label
              key={s.key}
              className="flex items-center gap-2 p-2.5 bg-white rounded-lg border border-gray-200 text-xs font-medium cursor-pointer"
            >
              <input
                type="checkbox"
                checked={draft.sections[s.key]}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    sections: { ...draft.sections, [s.key]: e.target.checked },
                  })
                }
              />
              {s.label}
            </label>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={saving}
          onClick={() => onSaveConfig(draft)}
          className="px-5 py-2.5 rounded-xl bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800"
        >
          {saving ? 'Saving...' : 'Save Website Settings'}
        </button>
        <button
          type="button"
          onClick={onDownloadCatalogJson}
          className="px-4 py-2.5 rounded-xl border border-gray-300 text-xs font-semibold flex items-center gap-1.5 hover:bg-gray-50"
        >
          <Download className="w-4 h-4" />
          Export catalog.json
        </button>
        <button
          type="button"
          onClick={onExportFullBackup}
          className="px-4 py-2.5 rounded-xl border border-gray-300 text-xs font-semibold flex items-center gap-1.5 hover:bg-gray-50"
        >
          <Download className="w-4 h-4" />
          Full Backup JSON
        </button>
        <label className="px-4 py-2.5 rounded-xl border border-gray-300 text-xs font-semibold flex items-center gap-1.5 hover:bg-gray-50 cursor-pointer">
          <Upload className="w-4 h-4" />
          Import Backup JSON
          <input
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImportFullBackup(f);
            }}
          />
        </label>
      </div>
    </div>
  );
};

export const ShippingSettingsTab: React.FC<
  ConfigEditorProps & { hasServerSteadfastKeys: boolean }
> = ({ config, onSaveConfig, saving, hasServerSteadfastKeys }) => {
  const [draft, setDraft] = useState(config);
  useEffect(() => {
    setDraft(config);
  }, [config]);
  const [customDist, setCustomDist] = useState('Chattogram');
  const [customFee, setCustomFee] = useState('120');
  const [copiedWorker, setCopiedWorker] = useState(false);

  return (
    <div className="space-y-6 max-w-4xl">
      <h3 className="text-lg font-bold text-gray-900">13. Shipping Charges & Steadfast Courier Setup</h3>

      <div className="p-4 rounded-xl border border-gray-200 bg-gray-50 text-xs space-y-1">
        <p className="font-bold text-gray-900">
          Express Server Steadfast API Keys:{' '}
          <span className={hasServerSteadfastKeys ? 'text-emerald-700' : 'text-amber-700'}>
            {hasServerSteadfastKeys
              ? 'Configured via Server Environment Secrets'
              : 'Not set in Secrets (configure STEADFAST_API_KEY & STEADFAST_SECRET_KEY or set Cloudflare Worker URL below)'}
          </span>
        </p>
        <p className="text-gray-600">
          API Key & Secret Key are never exposed in browser code. For static GitHub Pages deployments, deploy the Cloudflare Worker script below and paste its HTTPS URL here.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Inside Dhaka Charge (৳)</label>
          <input
            type="number"
            value={draft.shipping.dhakaInsideCharge}
            onChange={(e) =>
              setDraft({
                ...draft,
                shipping: { ...draft.shipping, dhakaInsideCharge: Number(e.target.value) || 0 },
              })
            }
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono-num"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Outside Dhaka Charge (৳)</label>
          <input
            type="number"
            value={draft.shipping.dhakaOutsideCharge}
            onChange={(e) =>
              setDraft({
                ...draft,
                shipping: { ...draft.shipping, dhakaOutsideCharge: Number(e.target.value) || 0 },
              })
            }
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono-num"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Free Delivery Threshold (৳)</label>
          <input
            type="number"
            value={draft.shipping.freeDeliveryThreshold}
            onChange={(e) =>
              setDraft({
                ...draft,
                shipping: { ...draft.shipping, freeDeliveryThreshold: Number(e.target.value) || 0 },
              })
            }
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono-num"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">
            Cloudflare Worker Relay URL (Optional for GitHub Pages)
          </label>
          <input
            placeholder="https://steadfast-relay.your-subdomain.workers.dev"
            value={draft.shipping.workerUrl}
            onChange={(e) =>
              setDraft({ ...draft, shipping: { ...draft.shipping, workerUrl: e.target.value } })
            }
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </div>
        <div className="flex items-end pb-2">
          <label className="flex items-center gap-2 text-sm font-semibold text-gray-800 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.shipping.autoDispatch}
              onChange={(e) =>
                setDraft({ ...draft, shipping: { ...draft.shipping, autoDispatch: e.target.checked } })
              }
            />
            Auto-Dispatch New Orders to Steadfast Courier
          </label>
        </div>
      </div>

      {/* Custom District Overrides */}
      <div className="p-4 rounded-xl border border-gray-200 space-y-3">
        <h4 className="text-xs font-bold text-gray-900">District-Specific Custom Delivery Charges (64 Districts)</h4>
        <div className="flex flex-wrap gap-2">
          <select
            value={customDist}
            onChange={(e) => setCustomDist(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs bg-white"
          >
            {BD_DISTRICTS.map((d) => (
              <option key={d.en} value={d.en}>
                {d.en} ({d.bn})
              </option>
            ))}
          </select>
          <input
            type="number"
            value={customFee}
            onChange={(e) => setCustomFee(e.target.value)}
            className="w-24 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-mono-num"
          />
          <button
            type="button"
            onClick={() =>
              setDraft({
                ...draft,
                shipping: {
                  ...draft.shipping,
                  customDistrictCharges: {
                    ...draft.shipping.customDistrictCharges,
                    [customDist]: Math.max(0, Number(customFee) || 0),
                  },
                },
              })
            }
            className="px-3 py-1.5 rounded-lg bg-gray-900 text-white text-xs font-semibold"
          >
            Set District Fee
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {Object.entries(draft.shipping.customDistrictCharges || {}).map(([dist, fee]) => (
            <div key={dist} className="flex items-center gap-2 px-3 py-1 rounded-lg bg-gray-100 text-xs">
              <span>
                {dist}: <strong className="font-mono-num">৳{fee}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  const next = { ...draft.shipping.customDistrictCharges };
                  delete next[dist];
                  setDraft({ ...draft, shipping: { ...draft.shipping, customDistrictCharges: next } });
                }}
                className="text-red-600 font-bold"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Cloudflare Worker Code Reference */}
      <div className="p-4 rounded-xl border border-gray-200 bg-gray-50 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-gray-800">Cloudflare Worker Relay Script (Free Tier)</span>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(CLOUDFLARE_WORKER_TEMPLATE);
              setCopiedWorker(true);
              setTimeout(() => setCopiedWorker(false), 2000);
            }}
            className="text-xs font-semibold text-gray-700 hover:text-gray-900 flex items-center gap-1"
          >
            <Copy className="w-3.5 h-3.5" />
            {copiedWorker ? 'Copied!' : 'Copy Worker Code'}
          </button>
        </div>
        <pre className="text-[11px] font-mono-num bg-gray-900 text-gray-100 p-3 rounded-lg overflow-x-auto max-h-40">
          {CLOUDFLARE_WORKER_TEMPLATE}
        </pre>
      </div>

      <button
        type="button"
        disabled={saving}
        onClick={() => onSaveConfig(draft)}
        className="px-5 py-2.5 rounded-xl bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800"
      >
        {saving ? 'Saving...' : 'Save Shipping Settings'}
      </button>
    </div>
  );
};

export const PaymentSettingsTab: React.FC<ConfigEditorProps> = ({ config, onSaveConfig, saving }) => {
  const [draft, setDraft] = useState(config);
  useEffect(() => {
    setDraft(config);
  }, [config]);
  const methods: PaymentMethod[] = ['cod', 'bkash', 'nagad', 'rocket', 'bank'];

  return (
    <div className="space-y-5 max-w-4xl">
      <h3 className="text-lg font-bold text-gray-900">14. Payment Methods & Account Instructions</h3>
      <div className="space-y-4">
        {methods.map((m) => {
          const item = draft.payments[m];
          return (
            <div key={m} className="p-4 rounded-xl border border-gray-200 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold uppercase text-gray-900">{m}</span>
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        payments: {
                          ...draft.payments,
                          [m]: { ...item, enabled: e.target.checked },
                        },
                      })
                    }
                  />
                  Enabled
                </label>
              </div>
              {m !== 'cod' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    placeholder="Account Number"
                    value={item.accountNumber || ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        payments: { ...draft.payments, [m]: { ...item, accountNumber: e.target.value } },
                      })
                    }
                    className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs"
                  />
                  <input
                    placeholder="Account Type (Personal / Merchant)"
                    value={item.accountType || ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        payments: { ...draft.payments, [m]: { ...item, accountType: e.target.value } },
                      })
                    }
                    className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs"
                  />
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  placeholder="Instruction (Bangla)"
                  value={item.instructionBn}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      payments: { ...draft.payments, [m]: { ...item, instructionBn: e.target.value } },
                    })
                  }
                  className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs"
                />
                <input
                  placeholder="Instruction (English)"
                  value={item.instructionEn}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      payments: { ...draft.payments, [m]: { ...item, instructionEn: e.target.value } },
                    })
                  }
                  className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs"
                />
              </div>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        disabled={saving}
        onClick={() => onSaveConfig(draft)}
        className="px-5 py-2.5 rounded-xl bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800"
      >
        {saving ? 'Saving...' : 'Save Payment Settings'}
      </button>
    </div>
  );
};

interface SocialTabProps extends ConfigEditorProps {
  socialPosts: SocialPost[];
  onRefreshData: () => Promise<void>;
  isGoogleAdmin: boolean;
  onNotify: (msg: string) => void;
}

export const SocialMediaTab: React.FC<SocialTabProps> = ({
  config,
  onSaveConfig,
  saving,
  socialPosts,
  onRefreshData,
  isGoogleAdmin,
  onNotify,
}) => {
  const [draft, setDraft] = useState(config);
  useEffect(() => {
    setDraft(config);
  }, [config]);
  const [platform, setPlatform] = useState<SocialPost['platform']>('instagram');
  const [captionBn, setCaptionBn] = useState('');
  const [captionEn, setCaptionEn] = useState('');
  const [image, setImage] = useState('/src/assets/images/hero_flagship_sportswear_1796458588908.jpg');
  const [url, setUrl] = useState('https://instagram.com');

  const handleAddPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isGoogleAdmin) {
      onNotify('Google Admin sign-in required to add social posts.');
      return;
    }
    const id = `soc_${Date.now()}`;
    try {
      await setDoc(doc(db, 'social_posts', id), {
        id,
        platform,
        captionBn,
        captionEn,
        image,
        url,
        active: true,
        updatedAt: serverTimestamp(),
      });
      setCaptionBn('');
      setCaptionEn('');
      await onRefreshData();
      onNotify('Social post added!');
    } catch {
      onNotify('Failed to save social post.');
    }
  };

  const handleDeletePost = async (id: string) => {
    if (!isGoogleAdmin) {
      onNotify('Google Admin sign-in required to delete social posts.');
      return;
    }
    try {
      await deleteDoc(doc(db, 'social_posts', id));
      await onRefreshData();
      onNotify('Social post removed.');
    } catch {
      onNotify('Could not delete social post.');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <h3 className="text-lg font-bold text-gray-900">15. Social Media Links & Social Feed</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {(['whatsapp', 'facebook', 'tiktok', 'instagram', 'youtube', 'phone', 'email'] as const).map((field) => (
          <div key={field}>
            <label className="block text-xs font-semibold text-gray-700 capitalize mb-1">{field}</label>
            <input
              value={draft.social[field]}
              onChange={(e) =>
                setDraft({ ...draft, social: { ...draft.social, [field]: e.target.value } })
              }
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs"
            />
          </div>
        ))}
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Address (Bangla)</label>
          <input
            value={draft.social.addressBn}
            onChange={(e) =>
              setDraft({ ...draft, social: { ...draft.social, addressBn: e.target.value } })
            }
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Address (English)</label>
          <input
            value={draft.social.addressEn}
            onChange={(e) =>
              setDraft({ ...draft, social: { ...draft.social, addressEn: e.target.value } })
            }
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs"
          />
        </div>
      </div>
      <button
        type="button"
        disabled={saving}
        onClick={() => onSaveConfig(draft)}
        className="px-5 py-2 rounded-xl bg-gray-900 text-white text-xs font-semibold"
      >
        Save Social & Contact Info
      </button>

      <form onSubmit={handleAddPost} className="p-4 rounded-xl border border-gray-200 bg-gray-50 space-y-3">
        <h4 className="text-xs font-bold text-gray-900">Add Social Feed Card</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value as SocialPost['platform'])}
            className="rounded-lg border border-gray-300 px-3 py-2 text-xs bg-white"
          >
            <option value="instagram">Instagram</option>
            <option value="facebook">Facebook</option>
            <option value="tiktok">TikTok</option>
            <option value="youtube">YouTube</option>
          </select>
          <input
            required
            placeholder="Post URL"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2 text-xs bg-white"
          />
          <input
            required
            placeholder="Image URL"
            value={image}
            onChange={(e) => setImage(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2 text-xs bg-white"
          />
          <input
            placeholder="Caption (Bangla)"
            value={captionBn}
            onChange={(e) => setCaptionBn(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2 text-xs bg-white"
          />
        </div>
        <button type="submit" className="px-4 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold">
          + Add Social Post
        </button>
      </form>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {socialPosts.map((sp) => (
          <div key={sp.id} className="p-3 rounded-xl border border-gray-200 flex items-center justify-between gap-3">
            <div className="text-xs min-w-0">
              <p className="font-bold uppercase text-gray-900">{sp.platform}</p>
              <p className="text-gray-600 truncate">{sp.captionBn || sp.captionEn}</p>
            </div>
            <button
              type="button"
              onClick={() => handleDeletePost(sp.id)}
              className="text-red-600 p-1.5 hover:bg-red-50 rounded-lg"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

interface NewsletterTabProps {
  subscribers: NewsletterSubscriber[];
  campaigns: NewsletterCampaign[];
  onRefresh: () => Promise<void>;
  isGoogleAdmin: boolean;
  onNotify: (msg: string) => void;
}

export const NewsletterTab: React.FC<NewsletterTabProps> = ({
  subscribers,
  campaigns,
  onRefresh,
  isGoogleAdmin,
  onNotify,
}) => {
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  const handleSaveCampaign = async (status: 'draft' | 'sent') => {
    if (!isGoogleAdmin) {
      onNotify('Google Admin sign-in required to save campaigns.');
      return;
    }
    if (!subject.trim() || !body.trim()) {
      onNotify('Please enter both subject and campaign message.');
      return;
    }
    const id = `cmp_${Date.now()}`;
    try {
      await setDoc(doc(db, 'newsletter_campaigns', id), {
        id,
        subject: subject.trim(),
        body: body.trim(),
        recipientCount: subscribers.length,
        status,
        createdAt: serverTimestamp(),
      });
      setSubject('');
      setBody('');
      await onRefresh();
      onNotify(status === 'sent' ? 'Broadcast recorded!' : 'Draft saved!');
    } catch {
      onNotify('Failed to save campaign.');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold text-gray-900">16. Newsletter Subscribers & Broadcasts</h3>
        <button
          type="button"
          onClick={() =>
            downloadCsv(
              'cr7-newsletter-subscribers.csv',
              ['ID', 'Email', 'Language', 'SubscribedAt'],
              subscribers.map((s) => [s.id, s.email, s.language, s.createdAt])
            )
          }
          className="px-3.5 py-2 rounded-lg border border-gray-300 text-xs font-semibold flex items-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5" />
          Export Subscribers ({subscribers.length})
        </button>
      </div>

      <div className="p-4 rounded-xl border border-gray-200 bg-gray-50 space-y-3">
        <h4 className="text-xs font-bold text-gray-900">Create Broadcast Draft / Log Campaign</h4>
        <input
          placeholder="Email Subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white"
        />
        <textarea
          rows={3}
          placeholder="Campaign message..."
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white"
        />
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => handleSaveCampaign('draft')}
            className="px-4 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold"
          >
            Save Draft
          </button>
          <button
            type="button"
            onClick={() => handleSaveCampaign('sent')}
            className="px-4 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold"
          >
            Record Broadcast ({subscribers.length} subscribers)
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="border border-gray-200 rounded-xl p-4 space-y-2 max-h-64 overflow-y-auto">
          <h4 className="text-xs font-bold text-gray-800">Subscribers ({subscribers.length})</h4>
          {subscribers.map((s) => (
            <div key={s.id} className="flex justify-between text-xs py-1 border-b border-gray-100">
              <span>{s.email}</span>
              <span className="uppercase text-gray-500">{s.language}</span>
            </div>
          ))}
        </div>
        <div className="border border-gray-200 rounded-xl p-4 space-y-2 max-h-64 overflow-y-auto">
          <h4 className="text-xs font-bold text-gray-800">Campaign History ({campaigns.length})</h4>
          {campaigns.map((c) => (
            <div key={c.id} className="text-xs py-1.5 border-b border-gray-100">
              <p className="font-semibold text-gray-900">{c.subject}</p>
              <p className="text-gray-500 uppercase">
                {c.status} · {c.recipientCount || 0} recipients
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

interface ReportsTabProps {
  orders: Order[];
  products: Product[];
  customersCount: number;
  customersRows: Array<{ uid: string; email: string; displayName: string; orders: number; spend: number }>;
}

export const ReportsCsvTab: React.FC<ReportsTabProps> = ({ orders, products, customersRows }) => {
  return (
    <div className="space-y-5 max-w-3xl">
      <h3 className="text-lg font-bold text-gray-900">17. Reports & CSV Downloads</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() =>
            downloadCsv(
              'cr7-orders-report.csv',
              ['OrderID', 'Date', 'Customer', 'Phone', 'District', 'Payment', 'Status', 'Total', 'TrackingCode'],
              orders.map((o) => [
                o.orderId,
                o.createdAt,
                o.customerName,
                o.phone,
                o.district,
                o.paymentMethod,
                o.status,
                o.total,
                o.trackingCode || '',
              ])
            )
          }
          className="p-4 rounded-xl border border-gray-200 hover:border-gray-900 text-left space-y-1"
        >
          <p className="text-sm font-bold text-gray-900 flex items-center gap-2">
            <Download className="w-4 h-4" />
            Orders CSV ({orders.length})
          </p>
          <p className="text-xs text-gray-500">Download full order ledger with Steadfast tracking IDs.</p>
        </button>

        <button
          type="button"
          onClick={() =>
            downloadCsv(
              'cr7-products-report.csv',
              ['ID', 'SKU', 'NameEN', 'NameBN', 'RegularPrice', 'SalePrice', 'WholesalePrice', 'Stock', 'Active'],
              products.map((p) => [
                p.id,
                p.sku || '',
                p.nameEn,
                p.nameBn,
                p.regularPrice,
                p.salePrice,
                p.wholesalePrice || 0,
                p.stock,
                p.active ? 'Yes' : 'No',
              ])
            )
          }
          className="p-4 rounded-xl border border-gray-200 hover:border-gray-900 text-left space-y-1"
        >
          <p className="text-sm font-bold text-gray-900 flex items-center gap-2">
            <Download className="w-4 h-4" />
            Products CSV ({products.length})
          </p>
          <p className="text-xs text-gray-500">Export full catalog pricing & SKUs.</p>
        </button>

        <button
          type="button"
          onClick={() =>
            downloadCsv(
              'cr7-customers-report.csv',
              ['UID', 'Name', 'Email', 'OrdersCount', 'TotalSpendBDT'],
              customersRows.map((c) => [c.uid, c.displayName, c.email, c.orders, c.spend])
            )
          }
          className="p-4 rounded-xl border border-gray-200 hover:border-gray-900 text-left space-y-1"
        >
          <p className="text-sm font-bold text-gray-900 flex items-center gap-2">
            <Download className="w-4 h-4" />
            Customers CSV ({customersRows.length})
          </p>
          <p className="text-xs text-gray-500">Export registered customer list and order totals.</p>
        </button>

        <button
          type="button"
          onClick={() =>
            downloadCsv(
              'cr7-inventory-report.csv',
              ['ID', 'SKU', 'NameEN', 'Stock', 'LowThreshold', 'Status'],
              products.map((p) => [
                p.id,
                p.sku || '',
                p.nameEn,
                p.stock,
                p.lowStockThreshold || 5,
                p.stock <= (p.lowStockThreshold || 5) ? 'LOW STOCK' : 'OK',
              ])
            )
          }
          className="p-4 rounded-xl border border-gray-200 hover:border-gray-900 text-left space-y-1"
        >
          <p className="text-sm font-bold text-gray-900 flex items-center gap-2">
            <Download className="w-4 h-4" />
            Inventory CSV ({products.length})
          </p>
          <p className="text-xs text-gray-500">Export live stock levels and low-stock flags.</p>
        </button>
      </div>
    </div>
  );
};

interface AdminSecurityTabProps {
  user: User | null;
  isGoogleAdmin: boolean;
  serverToken: string | null;
  admins: AdminUser[];
  onRefreshAdmins: () => Promise<void>;
  onGoogleAdminSignIn: () => Promise<void>;
  onLogoutAdmin: () => void;
}

export const AdminSecurityTab: React.FC<AdminSecurityTabProps> = ({
  user,
  isGoogleAdmin,
  serverToken,
  admins,
  onRefreshAdmins,
  onGoogleAdminSignIn,
  onLogoutAdmin,
}) => {
  const [newPasscode, setNewPasscode] = useState('');
  const [passMsg, setPassMsg] = useState('');
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');

  const handleUpdatePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverToken) {
      setPassMsg('Server admin session token required.');
      return;
    }
    const res = await fetch('/api/admin/change-passcode', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serverToken}`,
      },
      body: JSON.stringify({ newPasscode }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (res.ok && data.ok) {
      setNewPasscode('');
      setPassMsg('Admin passcode updated successfully.');
    } else {
      setPassMsg(data.error || 'Could not update passcode.');
    }
  };

  const handleAddAdminUid = async (e: React.FormEvent) => {
    e.preventDefault();
    const uid = sanitizeId(newAdminUid.trim());
    if (!uid || !newAdminEmail.trim()) return;
    try {
      await setDoc(doc(db, 'admins', uid), {
        uid,
        email: newAdminEmail.trim(),
        displayName: newAdminEmail.trim().split('@')[0],
        addedBy: user?.email || 'admin',
        createdAt: serverTimestamp(),
      });
      setNewAdminUid('');
      setNewAdminEmail('');
      await onRefreshAdmins();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admins/${uid}`);
    }
  };

  const handleRemoveAdmin = async (uid: string) => {
    try {
      await deleteDoc(doc(db, 'admins', uid));
      await onRefreshAdmins();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `admins/${uid}`);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <h3 className="text-lg font-bold text-gray-900">18. Admin Password & Google Admin Session</h3>

      <div className="p-4 rounded-xl border border-gray-200 bg-gray-50 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 text-xs">
          <p className="font-bold text-gray-900 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
            Google Admin Session: {isGoogleAdmin ? `Verified (${user?.email})` : 'Not Linked'}
          </p>
          <p className="text-gray-600">
            Server API Session: {serverToken ? 'Active (In-Memory Bearer Token)' : 'Inactive'}
          </p>
        </div>
        <div className="flex gap-2">
          {!isGoogleAdmin && (
            <button
              type="button"
              onClick={onGoogleAdminSignIn}
              className="px-3.5 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold"
            >
              Sign in Google Admin
            </button>
          )}
          <button
            type="button"
            onClick={onLogoutAdmin}
            className="px-3.5 py-2 rounded-lg border border-red-200 text-red-700 text-xs font-semibold hover:bg-red-50"
          >
            Lock Admin Session
          </button>
        </div>
      </div>

      <form onSubmit={handleUpdatePasscode} className="p-4 rounded-xl border border-gray-200 space-y-3">
        <h4 className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
          <KeyRound className="w-4 h-4" />
          Update Server Admin Passcode
        </h4>
        <div className="flex gap-2">
          <input
            type="password"
            minLength={6}
            required
            value={newPasscode}
            onChange={(e) => setNewPasscode(e.target.value)}
            placeholder="New passcode (min 6 chars)"
            className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
          <button type="submit" className="px-4 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold">
            Update Passcode
          </button>
        </div>
        {passMsg && <p className="text-xs text-gray-700">{passMsg}</p>}
      </form>

      <div className="p-4 rounded-xl border border-gray-200 space-y-3">
        <h4 className="text-xs font-bold text-gray-900">Authorized Google Admin UIDs (Firestore RBAC)</h4>
        <form onSubmit={handleAddAdminUid} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input
            required
            placeholder="Firebase User UID"
            value={newAdminUid}
            onChange={(e) => setNewAdminUid(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2 text-xs"
          />
          <input
            required
            type="email"
            placeholder="Admin Email"
            value={newAdminEmail}
            onChange={(e) => setNewAdminEmail(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2 text-xs"
          />
          <button type="submit" className="px-3 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold flex items-center justify-center gap-1">
            <Plus className="w-3.5 h-3.5" />
            Add Admin
          </button>
        </form>
        <div className="space-y-2">
          <div className="p-2.5 rounded-lg bg-gray-50 border border-gray-200 text-xs flex justify-between">
            <span>sohel901170@gmail.com, sohel901190@gmail.com (Primary Owners)</span>
            <span className="text-emerald-700 font-semibold">Bootstrapped</span>
          </div>
          {admins.map((a) => (
            <div key={a.uid} className="p-2.5 rounded-lg bg-white border border-gray-200 text-xs flex justify-between items-center">
              <span>
                {a.email} <span className="font-mono-num text-gray-400">({a.uid})</span>
              </span>
              <button type="button" onClick={() => handleRemoveAdmin(a.uid)} className="text-red-600">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
