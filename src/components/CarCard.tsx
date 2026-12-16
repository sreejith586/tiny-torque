'use client';

import { useState } from 'react';
import type { MouseEvent } from 'react';
import Link from 'next/link';
import { galleryMedia, heroMedia, updateCollectionItem } from '@/domain/garage';
import type { GarageItem } from '@/domain/garage';
import { createClient } from '@/lib/supabase/client';
import MediaImage from './MediaImage';
import { HeartIcon } from './icons';

function rarityTier(rarity?: string | null): 'rarity-common' | 'rarity-rare' | 'rarity-elite' {
  if (rarity === 'treasure-hunt' || rarity === 'chase') return 'rarity-elite';
  if (rarity === 'rare' || rarity === 'super-rare') return 'rarity-rare';
  return 'rarity-common';
}

const RARITY_LABEL: Record<string, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  'super-rare': 'Super Rare',
  'treasure-hunt': 'Treasure Hunt',
  chase: 'Chase',
};

export default function CarCard({
  item,
  view,
  interactive = false,
}: {
  item: GarageItem;
  view: 'grid' | 'list';
  /** Shows a toggleable favourite heart — only meaningful for the owner's own garage, not
   *  someone else's public collection (favourite is the owner's data, not a social feature). */
  interactive?: boolean;
}) {
  const [isFavorite, setIsFavorite] = useState(item.is_favorite);
  const listSubtitle = [item.model, item.variant].filter(Boolean).join(' · ');
  const gridSubtitle = [item.variant, item.series].filter(Boolean).join(' · ');
  // F-03b: the AI gallery shot leads when the car has one; the collector's photos follow it.
  const primary = heroMedia(item);
  const pictures = galleryMedia(item);

  async function handleToggleFavorite(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const next = !isFavorite;
    setIsFavorite(next);
    try {
      await updateCollectionItem(createClient(), item.id, { is_favorite: next });
    } catch {
      setIsFavorite(!next);
    }
  }

  if (view === 'list') {
    return (
      <Link href={`/garage/${item.id}`} className="car-card" style={{ flexDirection: 'row' }}>
        <div className="car-photo" style={{ width: 72, height: 72, flex: '0 0 auto' }}>
          <MediaImage src={primary?.url} mediaId={primary?.id} alt={item.brand} width={240} />
        </div>
        <div className="car-body" style={{ flex: 1 }}>
          <div className="car-brand">{item.brand}</div>
          {listSubtitle && <div className="car-meta">{listSubtitle}</div>}
          <div className="car-meta">
            Qty {item.qty}
            {item.is_public ? ' · Public' : ''}
          </div>
        </div>
      </Link>
    );
  }

  return (
    <Link href={`/garage/${item.id}`} className="car-card">
      <div className="qty-badge">×{item.qty}</div>
      {interactive && (
        <button
          type="button"
          className={`fav-heart ${isFavorite ? 'active' : ''}`}
          onClick={handleToggleFavorite}
          aria-label={isFavorite ? 'Remove from favourites' : 'Add to favourites'}
        >
          <HeartIcon size={15} filled={isFavorite} />
        </button>
      )}
      <div className="thumb">
        {pictures.length > 1 ? (
          // CSS-only swipe carousel (scroll-snap) — no JS needed, works inside the card link.
          <div
            // Keyboard-scrollable (MV-S9-04 axe: scrollable-region-focusable).
            tabIndex={0}
            role="group"
            aria-label={`${pictures.length} pictures`}
            style={{
              display: 'flex',
              width: '100%',
              height: '100%',
              overflowX: 'auto',
              scrollSnapType: 'x mandatory',
            }}
          >
            {pictures.map((m) => (
              <div
                key={m.id}
                style={{ flex: '0 0 100%', height: '100%', scrollSnapAlign: 'center' }}
              >
                <MediaImage src={m.url} mediaId={m.id} alt={item.brand} width={480} />
              </div>
            ))}
          </div>
        ) : (
          <MediaImage src={primary?.url} mediaId={primary?.id} alt={item.brand} width={480} />
        )}
        {pictures.length > 1 && (
          <span className="thumb-carousel-count">{pictures.length} pictures</span>
        )}
        {item.render && (
          <span
            aria-label="AI enhanced picture"
            style={{
              position: 'absolute',
              left: 6,
              bottom: 6,
              fontSize: 9,
              fontWeight: 700,
              letterSpacing: 0.4,
              padding: '2px 6px',
              borderRadius: 999,
              background: 'var(--orange)',
              color: 'var(--btn-text)',
              boxShadow: '0 1px 4px rgba(0, 0, 0, 0.35)',
            }}
          >
            AI
          </span>
        )}
      </div>
      <div className="brand-tag">{item.brand}</div>
      <h3>{item.model}</h3>
      {gridSubtitle && <div className="car-meta">{gridSubtitle}</div>}
      {item.rarity && (
        <span className={`rarity-badge ${rarityTier(item.rarity)}`}>
          {RARITY_LABEL[item.rarity] ?? item.rarity}
        </span>
      )}
    </Link>
  );
}
