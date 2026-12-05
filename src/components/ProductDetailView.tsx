import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Expand,
  Heart,
  MessageCircle,
  Minus,
  Plus,
  ShoppingBag,
  Star,
  Trash2,
  X,
  Youtube,
  ZoomIn,
} from 'lucide-react';
import { extractYouTubeId, formatBDT, t } from '../lib/i18n';
import { CartItem, Language, Product, ProductImage, Review, StoreConfig } from '../types';
import { SafeImage } from './SafeImage';

interface VariantSelectionRow {
  rowId: string;
  colorName: string;
  colorNameBn: string;
  colorHex: string;
  image: string;
  size: string;
  qty: number;
}

interface ProductDetailViewProps {
  product: Product;
  lang: Language;
  config: StoreConfig;
  reviews: Review[];
  isWishlisted: boolean;
  onToggleWishlist: (productId: string) => void;
  onClose: () => void;
  onAddMultipleToCart: (items: CartItem[], goCheckout?: boolean) => void;
  onSubmitReview?: (productId: string, rating: number, comment: string, authorName: string) => Promise<void>;
  onSignIn?: () => Promise<void>;
  authorDefaultName?: string;
  isSignedIn: boolean;
}

export const ProductDetailView: React.FC<ProductDetailViewProps> = ({
  product,
  lang,
  config,
  reviews,
  isWishlisted,
  onToggleWishlist,
  onClose,
  onAddMultipleToCart,
  onSubmitReview,
  onSignIn,
  authorDefaultName = '',
  isSignedIn,
}) => {
  const images: ProductImage[] = useMemo(() => {
    if (product.images && product.images.length > 0) return product.images;
    return [
      {
        url: '/src/assets/images/product_jersey_pro_1796458590147.jpg',
        colorName: product.colors?.[0] || 'Default',
        colorNameBn: product.colors?.[0] || 'ডিফল্ট',
        colorHex: '#111827',
      },
    ];
  }, [product]);

  const colorOptions: ProductImage[] = useMemo(() => {
    if (product.colors && product.colors.length > 0) {
      return product.colors.map((c, idx) => ({
        url: (images[idx] || images[0]).url,
        colorName: c,
        colorNameBn: c,
        colorHex: (images[idx] || images[0]).colorHex || '#111827',
      }));
    }
    return images;
  }, [product.colors, images]);

  const availableSizes = product.sizes && product.sizes.length > 0 ? product.sizes : ['Free Size'];
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [zoomActive, setZoomActive] = useState(false);
  const [zoomPos, setZoomPos] = useState({ x: 50, y: 50 });
  const [fullscreenOpen, setFullscreenOpen] = useState(false);

  // Multi-Color & Multi-Size Selection Rows
  const [variantRows, setVariantRows] = useState<VariantSelectionRow[]>(() => [
    {
      rowId: `row_${Date.now()}_0`,
      colorName: colorOptions[0].colorName,
      colorNameBn: colorOptions[0].colorNameBn || colorOptions[0].colorName,
      colorHex: colorOptions[0].colorHex || '#111827',
      image: images[0].url,
      size: availableSizes[0],
      qty: 1,
    },
  ]);

  // Review state
  const [reviewAuthor, setReviewAuthor] = useState(authorDefaultName);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewStatus, setReviewStatus] = useState<string>('');
  const [reviewError, setReviewError] = useState<string>('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [localSubmittedReviews, setLocalSubmittedReviews] = useState<Review[]>([]);

  useEffect(() => {
    if (authorDefaultName && !reviewAuthor) {
      setReviewAuthor(authorDefaultName);
    }
  }, [authorDefaultName, reviewAuthor]);

  useEffect(() => {
    setActiveImageIdx(0);
    setReviewStatus('');
    setReviewError('');
    setVariantRows([
      {
        rowId: `row_${Date.now()}_0`,
        colorName: colorOptions[0].colorName,
        colorNameBn: colorOptions[0].colorNameBn || colorOptions[0].colorName,
        colorHex: colorOptions[0].colorHex || '#111827',
        image: images[0].url,
        size: availableSizes[0],
        qty: 1,
      },
    ]);
  }, [product.id]);

  const selectedPhotoUrls = useMemo(() => new Set(variantRows.map((r) => r.image)), [variantRows]);
  const selectedColorNames = useMemo(() => new Set(variantRows.map((r) => r.colorName)), [variantRows]);
  const totalQty = useMemo(() => variantRows.reduce((sum, r) => sum + r.qty, 0), [variantRows]);

  const isWholesaleActive = Boolean(
    product.wholesalePrice &&
      product.wholesalePrice > 0 &&
      product.minWholesaleQty &&
      totalQty >= product.minWholesaleQty
  );

  const effectiveUnitPrice = isWholesaleActive ? product.wholesalePrice! : product.salePrice;
  const totalPrice = totalQty * effectiveUnitPrice;

  const togglePhotoSelection = (img: ProductImage, idx: number) => {
    setActiveImageIdx(idx);
    const matchedColor = colorOptions[Math.min(idx, colorOptions.length - 1)] || img;
    const exists = variantRows.some((r) => r.image === img.url);
    if (exists) {
      if (variantRows.length > 1) {
        setVariantRows((prev) => prev.filter((r) => r.image !== img.url));
      }
    } else {
      setVariantRows((prev) => [
        ...prev,
        {
          rowId: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          colorName: matchedColor.colorName,
          colorNameBn: matchedColor.colorNameBn || matchedColor.colorName,
          colorHex: matchedColor.colorHex || '#111827',
          image: img.url,
          size: availableSizes[0],
          qty: 1,
        },
      ]);
    }
  };

  const toggleColorSelection = (opt: ProductImage, cIdx: number) => {
    if (images[cIdx]) setActiveImageIdx(cIdx);
    const exists = variantRows.some((r) => r.colorName === opt.colorName);
    if (exists) {
      if (variantRows.length > 1) {
        setVariantRows((prev) => prev.filter((r) => r.colorName !== opt.colorName));
      }
    } else {
      setVariantRows((prev) => [
        ...prev,
        {
          rowId: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          colorName: opt.colorName,
          colorNameBn: opt.colorNameBn || opt.colorName,
          colorHex: opt.colorHex || '#111827',
          image: (images[cIdx] || images[activeImageIdx] || images[0]).url,
          size: availableSizes[0],
          qty: 1,
        },
      ]);
    }
  };

  const addAnotherRow = () => {
    const nextIdx = variantRows.length % colorOptions.length;
    const nextOpt = colorOptions[nextIdx] || colorOptions[0];
    const nextPhoto = images[nextIdx] || images[activeImageIdx] || images[0];
    setVariantRows((prev) => [
      ...prev,
      {
        rowId: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        colorName: nextOpt.colorName,
        colorNameBn: nextOpt.colorNameBn || nextOpt.colorName,
        colorHex: nextOpt.colorHex || '#111827',
        image: nextPhoto.url,
        size: availableSizes[0],
        qty: 1,
      },
    ]);
  };

  const addAnotherSizeForRow = (baseRow: VariantSelectionRow) => {
    const usedSizes = variantRows
      .filter((r) => r.colorName === baseRow.colorName && r.image === baseRow.image)
      .map((r) => r.size);
    const nextSize = availableSizes.find((s) => !usedSizes.includes(s)) || availableSizes[0];
    setVariantRows((prev) => [
      ...prev,
      {
        rowId: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        colorName: baseRow.colorName,
        colorNameBn: baseRow.colorNameBn || baseRow.colorName,
        colorHex: baseRow.colorHex || '#111827',
        image: baseRow.image,
        size: nextSize,
        qty: 1,
      },
    ]);
  };

  const updateRowColor = (rowId: string, opt: ProductImage) => {
    setVariantRows((prev) =>
      prev.map((r) =>
        r.rowId === rowId
          ? {
              ...r,
              colorName: opt.colorName,
              colorNameBn: opt.colorNameBn || opt.colorName,
              colorHex: opt.colorHex || '#111827',
            }
          : r
      )
    );
  };

  const updateRowSize = (rowId: string, size: string) => {
    setVariantRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, size } : r)));
  };

  const updateRowQty = (rowId: string, delta: number) => {
    setVariantRows((prev) =>
      prev.map((r) => (r.rowId === rowId ? { ...r, qty: Math.max(1, Math.min(99, r.qty + delta)) } : r))
    );
  };

  const removeRow = (rowId: string) => {
    if (variantRows.length <= 1) return;
    setVariantRows((prev) => prev.filter((r) => r.rowId !== rowId));
  };

  const buildCartItems = (): CartItem[] => {
    // Merge rows with identical color + size
    const map = new Map<string, CartItem>();
    for (const row of variantRows) {
      const key = `${product.id}::${row.colorName}::${row.size}`;
      const existing = map.get(key);
      if (existing) {
        existing.qty += row.qty;
      } else {
        map.set(key, {
          key,
          productId: product.id,
          nameEn: product.nameEn,
          nameBn: product.nameBn,
          image: row.image,
          colorName: row.colorName,
          colorNameBn: row.colorNameBn,
          size: row.size,
          qty: row.qty,
          unitPrice: effectiveUnitPrice,
          regularPrice: product.regularPrice,
          wholesalePrice: product.wholesalePrice,
          minWholesaleQty: product.minWholesaleQty,
        });
      }
    }
    return Array.from(map.values());
  };

  const handleWhatsappOrder = () => {
    const waNumber = (config.social.whatsapp || '8801700000000').replace(/[^0-9]/g, '');
    const productTitle = lang === 'bn' ? product.nameBn : product.nameEn;
    const lines = variantRows
      .map(
        (r, i) =>
          `${i + 1}. ${lang === 'bn' ? r.colorNameBn : r.colorName} | Size: ${r.size} | Qty: ${r.qty} (${formatBDT(r.qty * effectiveUnitPrice)})`
      )
      .join('\n');
    const msg = encodeURIComponent(
      `আসসালামু আলাইকুম, আমি ${config.brandName} থেকে নিচের পণ্যটি অর্ডার করতে চাই:\n\nপণ্য: ${productTitle}\n${lines}\n\nমোট আইটেম: ${totalQty}টি\nসর্বমোট দাম: ${formatBDT(totalPrice)}`
    );
    window.open(`https://wa.me/${waNumber}?text=${msg}`, '_blank', 'noopener,noreferrer');
  };

  const youtubeId = extractYouTubeId(product.youtubeUrl);
  const approvedProductReviews = reviews.filter((r) => r.productId === product.id && r.approved !== false);
  const pendingLocalForProduct = localSubmittedReviews.filter((r) => r.productId === product.id);
  const productReviews = [...pendingLocalForProduct, ...approvedProductReviews];
  const discountPct =
    product.discountPercent ||
    (product.regularPrice > product.salePrice
      ? Math.round(((product.regularPrice - product.salePrice) / product.regularPrice) * 100)
      : 0);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSubmitReview) return;
    const cleanAuthor = reviewAuthor.trim();
    const cleanComment = reviewComment.trim();
    setReviewError('');
    setReviewStatus('');

    if (cleanAuthor.length < 2) {
      setReviewError(lang === 'bn' ? 'অনুগ্রহ করে আপনার নাম লিখুন (কমপক্ষে ২ অক্ষর)।' : 'Please enter your name (at least 2 characters).');
      return;
    }
    if (cleanComment.length < 2) {
      setReviewError(lang === 'bn' ? 'অনুগ্রহ করে বিস্তারিত মতামত লিখুন।' : 'Please enter a review comment (at least 2 characters).');
      return;
    }

    setSubmittingReview(true);
    try {
      await onSubmitReview(product.id, reviewRating, cleanComment, cleanAuthor);
      setLocalSubmittedReviews((prev) => [
        {
          id: `local_${Date.now()}`,
          productId: product.id,
          productName: lang === 'bn' ? product.nameBn : product.nameEn,
          userId: isSignedIn ? 'me' : 'guest',
          authorName: cleanAuthor,
          rating: reviewRating,
          comment: cleanComment,
          approved: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      setReviewComment('');
      setReviewStatus(
        lang === 'bn'
          ? 'আপনার রিভিউ সফলভাবে জমা হয়েছে! অ্যাডমিন অনুমোদনের পর সবার জন্য প্রকাশিত হবে।'
          : 'Review submitted! It will appear publicly after admin approval.'
      );
    } catch {
      setReviewError(
        lang === 'bn'
          ? 'রিভিউ জমা দিতে সমস্যা হয়েছে। আবার চেষ্টা করুন।'
          : 'Failed to submit review. Please try again.'
      );
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-white">
      <div className="min-h-screen flex items-start justify-center">
        <div className="bg-white w-full max-w-6xl">
          {/* Top sticky bar */}
          <div className="sticky top-0 z-20 flex items-center justify-between px-4 sm:px-6 py-3.5 bg-white/95 backdrop-blur-sm border-b border-gray-200">
            <div className="flex items-center gap-2 text-xs text-gray-500 truncate">
              <span className="font-medium text-gray-900">
                {lang === 'bn' ? product.categoryNameBn || 'কালেকশন' : product.categoryNameEn || 'Collection'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">{product.sku || product.id}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleWishlist(product.id)}
                className={`p-2 rounded-lg border transition-colors ${
                  isWishlisted ? 'border-red-200 bg-red-50 text-red-600' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                }`}
                aria-label="Wishlist"
              >
                <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-current' : ''}`} />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-100 transition-colors"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Main 2-column PDP */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 p-4 sm:p-8">
            {/* Left Gallery + Multi-color photo selector */}
            <div className="lg:col-span-6 space-y-4">
              <div
                className="relative aspect-[4/3] bg-gray-100 rounded-xl overflow-hidden border border-gray-200 cursor-crosshair group"
                onMouseMove={(e) => {
                  if (!zoomActive) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const x = ((e.clientX - rect.left) / rect.width) * 100;
                  const y = ((e.clientY - rect.top) / rect.height) * 100;
                  setZoomPos({ x, y });
                }}
                onClick={() => setZoomActive((z) => !z)}
              >
                <SafeImage
                  src={images[activeImageIdx]?.url}
                  alt={lang === 'bn' ? product.nameBn : product.nameEn}
                  className="w-full h-full object-cover transition-transform duration-200"
                  style={
                    zoomActive
                      ? { transform: 'scale(1.85)', transformOrigin: `${zoomPos.x}% ${zoomPos.y}%` }
                      : undefined
                  }
                />
                <div className="absolute bottom-3 right-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setZoomActive((z) => !z);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 shadow-sm transition-colors ${
                      zoomActive ? 'bg-gray-900 text-white' : 'bg-white/95 text-gray-800 hover:bg-white'
                    }`}
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                    {zoomActive ? (lang === 'bn' ? 'জুম বন্ধ' : 'Exit Zoom') : lang === 'bn' ? 'জুম' : 'Zoom'}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setFullscreenOpen(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white/95 text-gray-800 hover:bg-white text-xs font-medium flex items-center gap-1.5 shadow-sm"
                  >
                    <Expand className="w-3.5 h-3.5" />
                    {lang === 'bn' ? 'ফুলস্ক্রিন' : 'Gallery'}
                  </button>
                </div>
              </div>

              {/* Multi-Photo Selector Grid ("+ নিন" / Photo Button) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-gray-700">
                    {lang === 'bn'
                      ? 'ছবির নিচে "+ নিন" বাটনে ক্লিক করে একসাথে একাধিক ছবি, কালার ও সাইজ নির্বাচন করুন:'
                      : 'Click "+ Select" below photos to pick multiple photos, colors & sizes at once:'}
                  </p>
                  <span className="text-xs text-gray-500 font-mono-num">
                    {selectedPhotoUrls.size}/{images.length}
                  </span>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                  {images.map((img, idx) => {
                    const isSelected = selectedPhotoUrls.has(img.url);
                    const isFocused = idx === activeImageIdx;
                    const thumbColor = colorOptions[idx] || img;
                    return (
                      <div
                        key={`${img.colorName}_${idx}`}
                        className={`rounded-xl border p-1.5 transition-all ${
                          isSelected
                            ? 'border-gray-900 bg-gray-50'
                            : isFocused
                              ? 'border-gray-400 bg-white'
                              : 'border-gray-200 bg-white'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveImageIdx(idx)}
                          className="w-full aspect-[4/3] rounded-lg overflow-hidden bg-gray-100 block"
                        >
                          <SafeImage
                            src={img.url}
                            alt={thumbColor.colorName}
                            className="w-full h-full object-cover"
                          />
                        </button>
                        <div className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
                          <span className="text-[11px] font-medium text-gray-800 truncate flex items-center gap-1">
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-gray-300 shrink-0"
                              style={{ backgroundColor: thumbColor.colorHex || '#111827' }}
                            />
                            <span className="truncate">{lang === 'bn' ? thumbColor.colorNameBn || thumbColor.colorName : thumbColor.colorName}</span>
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => togglePhotoSelection(img, idx)}
                          className={`mt-1.5 w-full py-1.5 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
                            isSelected
                              ? 'bg-gray-900 text-white'
                              : 'bg-gray-100 text-gray-800 hover:bg-gray-200'
                          }`}
                        >
                          {isSelected ? (
                            <>
                              <Check className="w-3 h-3" />
                              {t(lang, 'selectedColor')}
                            </>
                          ) : (
                            t(lang, 'takeColor')
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right Purchase Module */}
            <div className="lg:col-span-6 space-y-5">
              <div>
                <div className="flex items-center gap-3 text-xs text-gray-500 mb-1.5">
                  <span className={product.stock > 0 ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'}>
                    {product.stock > 0 ? `${t(lang, 'inStock')} (${product.stock})` : t(lang, 'outOfStock')}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-gray-700 font-medium">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    {product.rating || 4.9} ({product.reviewCount || productReviews.length})
                  </span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 leading-tight text-balance">
                  {lang === 'bn' ? product.nameBn : product.nameEn}
                </h1>
                <p className="mt-2 text-sm text-gray-600 leading-relaxed">
                  {lang === 'bn' ? product.descBn : product.descEn}
                </p>
              </div>

              {/* Price block */}
              <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 flex flex-wrap items-baseline justify-between gap-4">
                <div>
                  <div className="flex items-baseline gap-2.5">
                    <span className="text-3xl font-bold text-gray-900 font-mono-num">
                      {formatBDT(effectiveUnitPrice)}
                    </span>
                    {product.regularPrice > effectiveUnitPrice && (
                      <span className="text-base text-gray-400 line-through font-mono-num">
                        {formatBDT(product.regularPrice)}
                      </span>
                    )}
                    {discountPct > 0 && (
                      <span className="text-xs font-bold text-[#C81E1E]">-{discountPct}%</span>
                    )}
                  </div>
                  {product.wholesalePrice && product.wholesalePrice > 0 && (
                    <p className="text-xs text-gray-600 mt-1">
                      {t(lang, 'wholesale')}:{' '}
                      <span className="font-semibold font-mono-num text-gray-900">
                        {formatBDT(product.wholesalePrice)}
                      </span>{' '}
                      ({product.minWholesaleQty || 5}+ {lang === 'bn' ? 'পিস নিলে প্রযোজ্য' : 'pcs'})
                      {isWholesaleActive && (
                        <span className="ml-2 text-emerald-700 font-semibold">
                          ✓ {lang === 'bn' ? 'পাইকারি রেট চালু' : 'Wholesale Applied'}
                        </span>
                      )}
                    </p>
                  )}
                </div>
              </div>

              {/* Multi-Color Selector Chips */}
              {colorOptions.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-gray-700">
                    {lang === 'bn' ? 'কালার নির্বাচন করুন (একাধিক নেওয়া যাবে):' : 'Select Colors (Multiple Allowed):'}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {colorOptions.map((opt, cIdx) => {
                      const isSel = selectedColorNames.has(opt.colorName);
                      return (
                        <button
                          key={`${opt.colorName}_${cIdx}`}
                          type="button"
                          onClick={() => toggleColorSelection(opt, cIdx)}
                          className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                            isSel
                              ? 'bg-gray-900 text-white border-gray-900'
                              : 'bg-white text-gray-800 border-gray-200 hover:border-gray-400'
                          }`}
                        >
                          <span
                            className="w-3 h-3 rounded-full border border-gray-300 shrink-0"
                            style={{ backgroundColor: opt.colorHex || '#111827' }}
                          />
                          <span>{lang === 'bn' ? opt.colorNameBn || opt.colorName : opt.colorName}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Multi-Color & Multi-Size Selection Rows */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-gray-900">{t(lang, 'selectColorsSizes')}</h2>
                  <button
                    type="button"
                    onClick={addAnotherRow}
                    className="px-2.5 py-1 rounded-lg border border-gray-300 text-xs font-semibold text-gray-800 hover:bg-gray-50 whitespace-nowrap"
                  >
                    + {lang === 'bn' ? 'আরও একটি আইটেম/কালার যোগ' : 'Add Another Item'}
                  </button>
                </div>

                <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                  {variantRows.map((row) => (
                    <div
                      key={row.rowId}
                      className="p-3 rounded-xl border border-gray-200 bg-white space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <SafeImage
                            src={row.image}
                            alt={row.colorName}
                            className="w-11 h-11 rounded-lg object-cover border border-gray-200 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-gray-900 truncate flex items-center gap-1.5">
                              <span
                                className="w-3 h-3 rounded-full border border-gray-300 shrink-0"
                                style={{ backgroundColor: row.colorHex || '#111827' }}
                              />
                              <span className="truncate">{lang === 'bn' ? row.colorNameBn : row.colorName}</span>
                            </p>
                            <button
                              type="button"
                              onClick={() => addAnotherSizeForRow(row)}
                              className="text-[11px] text-gray-500 hover:text-gray-900 underline mt-0.5"
                            >
                              {t(lang, 'addAnotherSize')}
                            </button>
                          </div>
                        </div>

                        {variantRows.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeRow(row.rowId)}
                            className="p-1.5 text-gray-400 hover:text-red-600 transition-colors shrink-0"
                            aria-label={t(lang, 'remove')}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      {colorOptions.length > 1 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-medium text-gray-500">
                            {lang === 'bn' ? 'কালার:' : 'Color:'}
                          </span>
                          {colorOptions.map((opt, oIdx) => (
                            <button
                              key={`${opt.colorName}_${oIdx}`}
                              type="button"
                              onClick={() => updateRowColor(row.rowId, opt)}
                              className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                                row.colorName === opt.colorName
                                  ? 'bg-gray-900 text-white border-gray-900'
                                  : 'bg-white text-gray-700 border-gray-200 hover:border-gray-400'
                              }`}
                            >
                              <span
                                className="w-2 h-2 rounded-full border border-gray-300 shrink-0"
                                style={{ backgroundColor: opt.colorHex || '#111827' }}
                              />
                              <span>{lang === 'bn' ? opt.colorNameBn || opt.colorName : opt.colorName}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        {/* Separate Size per row */}
                        <div className="flex flex-wrap items-center gap-1">
                          {availableSizes.map((sz) => (
                            <button
                              key={sz}
                              type="button"
                              onClick={() => updateRowSize(row.rowId, sz)}
                              className={`min-w-[34px] h-8 px-2 text-xs font-semibold rounded-md border transition-colors ${
                                row.size === sz
                                  ? 'bg-gray-900 text-white border-gray-900'
                                  : 'bg-white text-gray-700 border-gray-200 hover:border-gray-400'
                              }`}
                            >
                              {sz}
                            </button>
                          ))}
                        </div>

                        {/* Separate Qty stepper per row */}
                        <div className="flex items-center border border-gray-200 rounded-lg bg-gray-50">
                          <button
                            type="button"
                            onClick={() => updateRowQty(row.rowId, -1)}
                            className="p-1.5 text-gray-700 hover:bg-gray-200 rounded-l-lg"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-2.5 text-xs font-bold font-mono-num">{row.qty}</span>
                          <button
                            type="button"
                            onClick={() => updateRowQty(row.rowId, 1)}
                            className="p-1.5 text-gray-700 hover:bg-gray-200 rounded-r-lg"
                            aria-label="Increase quantity"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Live Summary Bar */}
                <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-gray-900 text-white text-sm">
                  <span>
                    {t(lang, 'totalSelected')}: <strong className="font-mono-num">{totalQty}</strong> {t(lang, 'items')}
                  </span>
                  <span className="font-bold font-mono-num text-base">{formatBDT(totalPrice)}</span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={product.stock <= 0}
                  onClick={() => {
                    onAddMultipleToCart(buildCartItems(), false);
                    onClose();
                  }}
                  className="py-3 px-4 rounded-xl border border-gray-900 text-gray-900 font-semibold text-sm flex items-center justify-center gap-2 hover:bg-gray-50 disabled:opacity-40 transition-colors"
                >
                  <ShoppingBag className="w-4 h-4" />
                  {t(lang, 'addToCart')}
                </button>
                <button
                  type="button"
                  disabled={product.stock <= 0}
                  onClick={() => {
                    onAddMultipleToCart(buildCartItems(), true);
                    onClose();
                  }}
                  className="py-3 px-4 rounded-xl bg-[#C81E1E] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-red-800 disabled:opacity-40 transition-colors"
                >
                  {t(lang, 'buyNow')}
                </button>
              </div>
              <button
                type="button"
                onClick={handleWhatsappOrder}
                className="w-full py-2.5 px-4 rounded-xl border border-emerald-600 text-emerald-700 font-semibold text-sm flex items-center justify-center gap-2 hover:bg-emerald-50 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                {t(lang, 'orderWhatsapp')}
              </button>
            </div>
          </div>

          {/* YouTube Video Review & Customer Reviews Section */}
          <div className="border-t border-gray-200 px-4 sm:px-8 py-8 bg-gray-50/70 space-y-8">
            {youtubeId && (
              <div className="space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                    <Youtube className="w-5 h-5 text-[#C81E1E]" />
                    {t(lang, 'videoReview')}
                  </h3>
                  <a
                    href={product.youtubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-[#C81E1E] hover:underline"
                  >
                    {t(lang, 'watchYoutube')} →
                  </a>
                </div>
                <div className="aspect-video max-w-3xl rounded-xl overflow-hidden border border-gray-200 bg-black">
                  <iframe
                    src={`https://www.youtube-nocookie.com/embed/${youtubeId}`}
                    title={lang === 'bn' ? product.nameBn : product.nameEn}
                    className="w-full h-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              </div>
            )}

            {/* Product Reviews + Submission */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-7 space-y-3">
                <h3 className="text-lg font-bold text-gray-900">
                  {t(lang, 'customerReviews')} ({productReviews.length})
                </h3>
                {productReviews.length === 0 ? (
                  <p className="text-sm text-gray-500">
                    {lang === 'bn' ? 'এই পণ্যে এখনো কোনো অনুমোদিত রিভিউ নেই।' : 'No approved reviews yet for this product.'}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {productReviews.map((rev) => (
                      <div key={rev.id} className="p-4 bg-white rounded-xl border border-gray-200 space-y-1">
                        <div className="flex items-center justify-between text-xs text-gray-500">
                          <span className="font-semibold text-gray-900">
                            {rev.authorName}
                            {rev.approved === false && (
                              <span className="ml-2 text-[11px] font-medium text-amber-700">
                                ({lang === 'bn' ? 'অনুমোদনের অপেক্ষায়' : 'Pending Approval'})
                              </span>
                            )}
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-amber-500 font-semibold">
                            <Star className="w-3.5 h-3.5 fill-current" />
                            {rev.rating}
                          </span>
                        </div>
                        <p className="text-sm text-gray-700">{rev.comment}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5">
                <form onSubmit={handleReviewSubmit} className="p-5 bg-white rounded-xl border border-gray-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-gray-900">
                      {lang === 'bn' ? 'আপনার রিভিউ লিখুন' : 'Write a Review'}
                    </h4>
                    {!isSignedIn && onSignIn && (
                      <button
                        type="button"
                        onClick={() => void onSignIn()}
                        className="text-[11px] font-semibold text-[#C81E1E] hover:underline"
                      >
                        {lang === 'bn' ? 'Google দিয়ে সাইন-ইন' : 'Sign in with Google'}
                      </button>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      {lang === 'bn' ? 'আপনার নাম *' : 'Your Name *'}
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={100}
                      value={reviewAuthor}
                      onChange={(e) => setReviewAuthor(e.target.value)}
                      placeholder={lang === 'bn' ? 'যেমন: রাকিব হাসান' : 'e.g. Rakib Hasan'}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-gray-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      {lang === 'bn' ? 'রেটিং দিন' : 'Rating'}
                    </label>
                    <div className="flex items-center gap-1.5">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setReviewRating(star)}
                          className="p-1"
                          aria-label={`Rate ${star}`}
                        >
                          <Star
                            className={`w-5 h-5 ${
                              star <= reviewRating ? 'fill-amber-400 text-amber-400' : 'text-gray-300'
                            }`}
                          />
                        </button>
                      ))}
                      <span className="text-xs font-mono-num text-gray-500 ml-1">{reviewRating}/5</span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      {lang === 'bn' ? 'আপনার মতামত *' : 'Your Review *'}
                    </label>
                    <textarea
                      rows={3}
                      required
                      minLength={2}
                      maxLength={1000}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder={lang === 'bn' ? 'পণ্যের মান, কাপড় ও ফিট সম্পর্কে লিখুন...' : 'Share your experience with fabric, fit & delivery...'}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-gray-900"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submittingReview}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 disabled:opacity-50"
                  >
                    {submittingReview
                      ? lang === 'bn'
                        ? 'জমা হচ্ছে...'
                        : 'Submitting...'
                      : lang === 'bn'
                        ? 'রিভিউ জমা দিন'
                        : 'Submit Review'}
                  </button>
                  {reviewStatus && <p className="text-xs text-emerald-700 font-medium">{reviewStatus}</p>}
                  {reviewError && <p className="text-xs text-red-600 font-medium">{reviewError}</p>}
                </form>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Fullscreen Image Gallery Modal */}
      {fullscreenOpen && (
        <div className="fixed inset-0 z-[60] bg-black/95 flex flex-col items-center justify-center p-4">
          <button
            type="button"
            onClick={() => setFullscreenOpen(false)}
            className="absolute top-4 right-4 p-2.5 rounded-full bg-white/10 text-white hover:bg-white/20"
            aria-label="Close gallery"
          >
            <X className="w-6 h-6" />
          </button>
          <div className="relative max-w-4xl w-full flex items-center justify-center">
            <button
              type="button"
              onClick={() => setActiveImageIdx((i) => (i - 1 + images.length) % images.length)}
              className="p-3 rounded-full bg-white/10 text-white hover:bg-white/20 mr-2"
              aria-label="Previous image"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <SafeImage
              src={images[activeImageIdx]?.url}
              alt={images[activeImageIdx]?.colorName || product.nameEn}
              className="max-h-[78vh] w-auto object-contain rounded-xl"
            />
            <button
              type="button"
              onClick={() => setActiveImageIdx((i) => (i + 1) % images.length)}
              className="p-3 rounded-full bg-white/10 text-white hover:bg-white/20 ml-2"
              aria-label="Next image"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          </div>
          <p className="mt-4 text-sm text-white/80">
            {lang === 'bn'
              ? images[activeImageIdx]?.colorNameBn || images[activeImageIdx]?.colorName
              : images[activeImageIdx]?.colorName}{' '}
            ({activeImageIdx + 1}/{images.length})
          </p>
        </div>
      )}
    </div>
  );
};
