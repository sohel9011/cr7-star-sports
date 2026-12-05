import React, { useEffect, useMemo, useState } from 'react';
import { Package } from 'lucide-react';

interface SafeImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src?: string;
  alt: string;
  fallbackLabel?: string;
}

export const SafeImage: React.FC<SafeImageProps> = ({
  src,
  alt,
  fallbackLabel,
  className = '',
  ...rest
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const resolvedSrc = useMemo(() => {
    if (!src) return src;
    if (src.startsWith('/src/assets/') || src.startsWith('/assets/')) {
      try {
        return new URL(src.slice(1), document.baseURI).href;
      } catch {
        return src.slice(1);
      }
    }
    return src;
  }, [src]);

  if (!resolvedSrc || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gray-100 text-gray-500 select-none ${className}`}
        role="img"
        aria-label={alt}
      >
        <Package className="w-7 h-7 mb-1.5 text-gray-400" strokeWidth={1.5} />
        <span className="text-xs font-medium px-3 text-center line-clamp-2 text-gray-600">
          {fallbackLabel || alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
      {...rest}
    />
  );
};
