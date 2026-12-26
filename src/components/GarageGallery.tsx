'use client';

// Gallery view of My Garage (F-03b, MV-S11-06, D-124): the mockup's "AI enhanced gallery" — one
// car at a time on a lit stage, the AI shot by default with the collector's own upload one tap
// away, and a thumbnail strip to move along the shelf. Composed from the app's pieces only
// (MediaImage, btn-secondary, brand-tag / car-meta, stroke icons); styles in Garage.module.css.

import { useEffect, useRef, useState } from 'react';
import type { TouchEvent } from 'react';
import Link from 'next/link';
import type { GarageItem } from '@/domain/garage';
import { heroMedia } from '@/domain/garage';
import MediaImage from './MediaImage';
import { ChevronLeftIcon, ChevronRightIcon, SparkleIcon } from './icons';
import styles from './Garage.module.css';

export default function GarageGallery({
  items,
  onNearEnd,
  loadingMore = false,
}: {
  items: GarageItem[];
  /** Called when the collector is a few cars from the end of what is loaded (fetch more). */
  onNearEnd?: () => void;
  loadingMore?: boolean;
}) {
  const [selected, setSelected] = useState(0);
  const [showOriginal, setShowOriginal] = useState(false);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const touchStartX = useRef<number | null>(null);

  const index = Math.min(selected, Math.max(0, items.length - 1));
  const item = items[index];

  function select(i: number) {
    if (i < 0 || i >= items.length) return;
    setSelected(i);
    setShowOriginal(false);
  }

  // Keep the active thumbnail in view and ask for the next page a few cars before the end.
  useEffect(() => {
    // Scrolls the strip only: scrollIntoView also moved the page, hiding the search bar on open.
    const strip = stripRef.current;
    const el = strip?.children[index] as HTMLElement | undefined;
    if (strip && el) {
      const delta = el.getBoundingClientRect().left - strip.getBoundingClientRect().left;
      strip.scrollBy({
        left: delta - (strip.clientWidth - el.clientWidth) / 2,
        behavior: 'smooth',
      });
    }
    if (onNearEnd && items.length > 0 && index >= items.length - 4) onNearEnd();
  }, [index, items.length, onNearEnd]);

  if (!item) return null;

  const hasRender = !!item.render;
  const showing = hasRender && !showOriginal ? item.render! : (item.media[0] ?? heroMedia(item));
  const subtitle = [item.variant, item.series].filter(Boolean).join(' · ');

  function onTouchStart(e: TouchEvent) {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  }
  function onTouchEnd(e: TouchEvent) {
    const start = touchStartX.current;
    touchStartX.current = null;
    const end = e.changedTouches[0]?.clientX;
    if (start === null || end === undefined) return;
    const dx = end - start;
    if (Math.abs(dx) < 40) return;
    select(dx < 0 ? index + 1 : index - 1);
  }

  return (
    <div data-testid="garage-gallery">
      <div className={styles.stage} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <Link
          href={`/garage/${item.id}`}
          className={styles.hero}
          // named by its content (the photo's alt + the pill): an aria-label that omits the visible
          // "AI enhanced" text fails axe's label-content-name-mismatch (staging smoke, 2026-12-16)
        >
          <MediaImage
            src={showing?.url}
            mediaId={showing?.id}
            alt={`${item.brand} ${item.model ?? ''}`.trim()}
            width={960}
            priority
          />
          <span className={styles.pedestal} aria-hidden />
          {hasRender && (
            <span className={`${styles.pill} ${showOriginal ? styles.pillPlain : ''}`}>
              {showOriginal ? (
                'Original upload'
              ) : (
                <>
                  <SparkleIcon size={14} />
                  AI enhanced
                </>
              )}
            </span>
          )}
        </Link>
        <div className={styles.caption}>
          <div>
            <div
              className="brand-tag"
              style={{
                fontSize: 11,
                color: 'var(--teal)',
                fontWeight: 600,
                textTransform: 'uppercase',
              }}
            >
              {item.brand}
            </div>
            <h3>{item.model ?? item.brand}</h3>
            {subtitle && (
              <div className="car-meta" style={{ fontSize: 12, color: 'var(--muted)' }}>
                {subtitle}
              </div>
            )}
          </div>
          <span className={styles.count}>
            {index + 1} / {items.length}
            {loadingMore ? '…' : ''}
          </span>
        </div>
        <div className={styles.controls}>
          {hasRender ? (
            <button
              type="button"
              className={`btn-secondary ${styles.toggle}`}
              onClick={() => setShowOriginal((v) => !v)}
            >
              {showOriginal ? 'Show AI enhanced' : 'Show original'}
            </button>
          ) : (
            <span className="muted" style={{ fontSize: 12 }}>
              {item.media.length > 0 ? 'Your photo' : 'No photo yet'}
            </span>
          )}
          <Link
            href={`/garage/${item.id}`}
            className={`btn-secondary ${styles.toggle}`}
            style={{ marginLeft: 'auto', textDecoration: 'none', textAlign: 'center' }}
          >
            Details
          </Link>
        </div>
      </div>

      <div className={styles.stripWrap}>
        <button
          type="button"
          className={styles.navBtn}
          onClick={() => select(index - 1)}
          disabled={index === 0}
          aria-label="Previous car"
        >
          <ChevronLeftIcon size={18} />
        </button>
        <div
          ref={stripRef}
          className={styles.strip}
          role="listbox"
          aria-label="Cars in your garage"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              select(index + 1);
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              select(index - 1);
            }
          }}
        >
          {items.map((it, i) => {
            const thumb = heroMedia(it);
            return (
              <button
                key={it.id}
                type="button"
                role="option"
                aria-selected={i === index}
                className={`${styles.thumb} ${i === index ? styles.thumbActive : ''}`}
                onClick={() => select(i)}
              >
                {/* named by content: a visually-hidden car name + whatever is visible (the
                    No-Photo placeholder text, the "AI" badge) — an aria-label that omits visible
                    text fails axe's label-content-name-mismatch */}
                <span className="sr-only">{`${it.brand} ${it.model ?? ''}`.trim()}</span>
                <MediaImage src={thumb?.url} mediaId={thumb?.id} alt="" width={240} />
                {it.render && <span className={styles.thumbAi}>AI</span>}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className={styles.navBtn}
          onClick={() => select(index + 1)}
          disabled={index >= items.length - 1}
          aria-label="Next car"
        >
          <ChevronRightIcon size={18} />
        </button>
      </div>
    </div>
  );
}
