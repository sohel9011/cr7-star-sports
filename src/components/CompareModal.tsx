import React from 'react';
import { Trash2, X } from 'lucide-react';
import { formatBDT, t } from '../lib/i18n';
import { Language, Product } from '../types';
import { SafeImage } from './SafeImage';

interface CompareModalProps {
  open: boolean;
  lang: Language;
  products: Product[];
  onClose: () => void;
  onRemove: (id: string) => void;
  onOpenProduct: (p: Product) => void;
}

export const CompareModal: React.FC<CompareModalProps> = ({
  open,
  lang,
  products,
  onClose,
  onRemove,
  onOpenProduct,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-5xl w-full max-h-[88vh] overflow-hidden flex flex-col border border-gray-200 shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <h2 className="text-lg font-bold text-gray-900">{t(lang, 'compareProducts')}</h2>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 overflow-auto p-6">
          {products.length === 0 ? (
            <p className="text-sm text-gray-500 text-center py-12">
              {lang === 'bn'
                ? 'তুলনা করার জন্য প্রোডাক্ট কার্ড থেকে "Compare" বাটনে ক্লিক করুন (সর্বোচ্চ ৩টি)।'
                : 'Click Compare on any product card to compare up to 3 items side by side.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {products.map((p) => (
                <div key={p.id} className="border border-gray-200 rounded-xl p-4 flex flex-col space-y-3">
                  <div className="relative aspect-[4/3] rounded-lg overflow-hidden bg-gray-100">
                    <SafeImage
                      src={p.images?.[0]?.url}
                      alt={lang === 'bn' ? p.nameBn : p.nameEn}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => onRemove(p.id)}
                      className="absolute top-2 right-2 p-1.5 rounded-lg bg-white/90 text-gray-700 hover:text-red-600"
                      aria-label="Remove from compare"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <h3 className="text-sm font-bold text-gray-900">{lang === 'bn' ? p.nameBn : p.nameEn}</h3>
                  <div className="text-xs space-y-1.5 text-gray-600 flex-1">
                    <p className="flex justify-between">
                      <span>{lang === 'bn' ? 'দাম:' : 'Price:'}</span>
                      <span className="font-mono-num font-bold text-gray-900">{formatBDT(p.salePrice)}</span>
                    </p>
                    <p className="flex justify-between">
                      <span>{t(lang, 'regular')}:</span>
                      <span className="font-mono-num line-through">{formatBDT(p.regularPrice)}</span>
                    </p>
                    <p className="flex justify-between">
                      <span>{t(lang, 'wholesale')}:</span>
                      <span className="font-mono-num">
                        {p.wholesalePrice ? `${formatBDT(p.wholesalePrice)} (${p.minWholesaleQty || 5}+)` : '-'}
                      </span>
                    </p>
                    <p className="flex justify-between">
                      <span>{t(lang, 'size')}:</span>
                      <span>{(p.sizes || []).join(', ')}</span>
                    </p>
                    <p className="flex justify-between">
                      <span>{lang === 'bn' ? 'কালার:' : 'Colors:'}</span>
                      <span>{(p.colors || []).length}</span>
                    </p>
                    <p className="flex justify-between">
                      <span>{lang === 'bn' ? 'স্টক:' : 'Stock:'}</span>
                      <span className="font-mono-num">{p.stock}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenProduct(p);
                    }}
                    className="w-full py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800"
                  >
                    {lang === 'bn' ? 'বিস্তারিত দেখুন' : 'View Product'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
