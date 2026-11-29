import React, { useState } from 'react';
import { Film } from 'lucide-react';
import { getProxiedThumbnailUrl } from '../utils/platform';

interface ThumbnailImageProps {
  src: string | null;
  alt: string;
  className?: string;
}

export function ThumbnailImage({ src, alt, className = 'w-full h-full object-cover' }: ThumbnailImageProps) {
  const [failed, setFailed] = useState(false);
  const proxied = getProxiedThumbnailUrl(src);

  if (!proxied || failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 p-3">
        <Film className="w-7 h-7 mb-1 opacity-75" />
        <span className="text-xs font-medium text-center line-clamp-1">Video Preview</span>
      </div>
    );
  }

  return (
    <img
      src={proxied}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
