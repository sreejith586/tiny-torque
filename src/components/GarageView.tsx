'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { GarageItem, GarageSort } from '@/domain/garage';
import {
  AddIcon,
  CameraIcon,
  FileIcon,
  FilterIcon,
  GridIcon,
  ImageIcon,
  ListIcon,
  SortIcon,
} from './icons';
import CarCard from './CarCard';
import GarageGallery from './GarageGallery';

const SORT_OPTIONS: { value: GarageSort; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'brand', label: 'Brand A–Z' },
  { value: 'qty', label: 'Quantity (high to low)' },
  { value: 'price', label: 'Price paid (high to low)' },
];

type Page = { items: GarageItem[]; nextCursor: string | null };
type ListingStatus = 'all' | 'for-sale' | 'not-listed';

const VIEW_KEY = 'mini-vault-garage-view';
// F-03b (D-124): the gallery is the default view; grid and list stay one tap away.
type GarageViewMode = 'gallery' | 'grid' | 'list';
const VIEW_ORDER: GarageViewMode[] = ['gallery', 'grid', 'list'];
const VIEW_LABEL: Record<GarageViewMode, string> = {
  gallery: 'Gallery',
  grid: 'Grid',
  list: 'List',
};
const VIEW_ICON = { gallery: ImageIcon, grid: GridIcon, list: ListIcon };
const RARITIES = ['common', 'uncommon', 'rare', 'super-rare', 'treasure-hunt', 'chase'];
const CONDITIONS = ['mint', 'near-mint', 'good', 'played', 'damaged'];

async function fetchPage(params: URLSearchParams, cursor: string | null): Promise<Page> {
  const sp = new URLSearchParams(params);
  if (cursor) sp.set('cursor', cursor);
  const res = await fetch(`/api/garage?${sp.toString()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Could not load your garage.');
  return res.json();
}

export default function GarageView({
  initialItems,
  initialCursor = null,
}: {
  initialItems: GarageItem[];
  initialCursor?: string | null;
}) {
  const [view, setView] = useState<GarageViewMode>('gallery');
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [brand, setBrand] = useState('all');
  const [rarity, setRarity] = useState('all');
  const [condition, setCondition] = useState('all');
  const [publicOnly, setPublicOnly] = useState(false);
  const [favouriteOnly, setFavouriteOnly] = useState(false);
  const [listingStatus, setListingStatus] = useState<ListingStatus>('all');
  const [sort, setSort] = useState<GarageSort>('newest');
  const [sortPanelOpen, setSortPanelOpen] = useState(false);
  const [filtersPanelOpen, setFiltersPanelOpen] = useState(false);
  const sortPanelRef = useRef<HTMLDivElement | null>(null);
  const filtersPanelRef = useRef<HTMLDivElement | null>(null);

  const hasActiveFilters =
    brand !== 'all' ||
    rarity !== 'all' ||
    condition !== 'all' ||
    listingStatus !== 'all' ||
    publicOnly ||
    favouriteOnly;

  function clearFilters() {
    setBrand('all');
    setRarity('all');
    setCondition('all');
    setListingStatus('all');
    setPublicOnly(false);
    setFavouriteOnly(false);
  }

  useEffect(() => {
    if (!sortPanelOpen && !filtersPanelOpen) return;
    function onOutsideClick(e: MouseEvent) {
      if (sortPanelOpen && !sortPanelRef.current?.contains(e.target as Node)) {
        setSortPanelOpen(false);
      }
      if (filtersPanelOpen && !filtersPanelRef.current?.contains(e.target as Node)) {
        setFiltersPanelOpen(false);
      }
    }
    // MV-S9-04: Escape closes the open dropdown and hands focus back to its trigger button.
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (sortPanelOpen) {
        setSortPanelOpen(false);
        sortPanelRef.current?.querySelector('button')?.focus();
      }
      if (filtersPanelOpen) {
        setFiltersPanelOpen(false);
        filtersPanelRef.current?.querySelector('button')?.focus();
      }
    }
    document.addEventListener('click', onOutsideClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onOutsideClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [sortPanelOpen, filtersPanelOpen]);

  // Restore the view choice (per-device). Read in an effect, not a lazy initializer, so SSR
  // and the client's first paint agree ('gallery') and only then swap to the stored value — the
  // hydration-safe pattern; the one-time setState is intentional.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(VIEW_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved === 'gallery' || saved === 'grid' || saved === 'list') setView(saved);
    } catch {
      /* private mode / blocked storage — keep the default */
    }
  }, []);
  const nextView = VIEW_ORDER[(VIEW_ORDER.indexOf(view) + 1) % VIEW_ORDER.length]!;
  const NextViewIcon = VIEW_ICON[nextView];
  function toggleView() {
    setView((v) => {
      const next = VIEW_ORDER[(VIEW_ORDER.indexOf(v) + 1) % VIEW_ORDER.length]!;
      try {
        localStorage.setItem(VIEW_KEY, next);
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  // Debounce the search box so each keystroke doesn't hit the server.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const params = useMemo(() => {
    const sp = new URLSearchParams();
    if (debouncedQ) sp.set('q', debouncedQ);
    if (brand !== 'all') sp.set('brand', brand);
    if (rarity !== 'all') sp.set('rarity', rarity);
    if (condition !== 'all') sp.set('condition', condition);
    if (publicOnly) sp.set('isPublic', 'true');
    if (favouriteOnly) sp.set('isFavorite', 'true');
    if (listingStatus === 'for-sale') sp.set('forSale', 'true');
    if (listingStatus === 'not-listed') sp.set('forSale', 'false');
    if (sort !== 'newest') sp.set('sort', sort);
    return sp;
  }, [debouncedQ, brand, rarity, condition, publicOnly, favouriteOnly, listingStatus, sort]);

  const isDefault = params.toString() === '';

  const query = useInfiniteQuery({
    queryKey: ['garage', params.toString()],
    queryFn: ({ pageParam }) => fetchPage(params, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // Seed the default view from SSR so the first paint (and the visual harness) needs no fetch.
    initialData: isDefault
      ? { pages: [{ items: initialItems, nextCursor: initialCursor }], pageParams: [null] }
      : undefined,
  });

  const items = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);

  const brands = useMemo(() => {
    const set = new Set(items.map((i) => i.brand).filter(Boolean));
    if (brand !== 'all') set.add(brand);
    return Array.from(set).sort();
  }, [items, brand]);

  // Infinite scroll: fetch the next page when the sentinel scrolls into view.
  const sentinel = useRef<HTMLDivElement | null>(null);
  const onIntersect = useCallback(
    (entries: IntersectionObserverEntry[]) => {
      if (entries[0]?.isIntersecting && query.hasNextPage && !query.isFetchingNextPage) {
        query.fetchNextPage();
      }
    },
    [query]
  );
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const obs = new IntersectionObserver(onIntersect, { rootMargin: '400px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [onIntersect]);

  const nothingYet = isDefault && items.length === 0 && !query.isFetching;

  if (nothingYet) {
    return (
      <div className="empty-state">
        <p style={{ fontWeight: 700, color: 'var(--cream)', fontSize: 16 }}>
          Your garage is empty.
        </p>
        <p style={{ fontSize: 13, marginTop: 4 }}>
          Add your first car — scan a photo, type it in, or import a spreadsheet.
        </p>
        {/* MV-S8-06: contextual first-run actions pointing at scan / manual / import. */}
        <div className="empty-actions">
          <Link href="/garage/scan" className="empty-action">
            <span
              className="add-choice-icon-badge"
              style={{
                background: 'color-mix(in srgb, var(--orange) 16%, var(--panel))',
                color: 'var(--orange)',
              }}
            >
              <CameraIcon size={20} />
            </span>
            <span>
              <span style={{ display: 'block', fontWeight: 700, color: 'var(--cream)' }}>
                Scan a photo
              </span>
              <span className="muted" style={{ fontSize: 12 }}>
                AI reads the card and fills the details
              </span>
            </span>
          </Link>
          <Link href="/garage/add" className="empty-action">
            <span
              className="add-choice-icon-badge"
              style={{
                background: 'color-mix(in srgb, var(--teal) 16%, var(--panel))',
                color: 'var(--teal)',
              }}
            >
              <AddIcon size={20} />
            </span>
            <span>
              <span style={{ display: 'block', fontWeight: 700, color: 'var(--cream)' }}>
                Add manually
              </span>
              <span className="muted" style={{ fontSize: 12 }}>
                Brand, model, photos — one at a time
              </span>
            </span>
          </Link>
          <Link href="/garage/import" className="empty-action">
            <span
              className="add-choice-icon-badge"
              style={{
                background: 'color-mix(in srgb, var(--violet) 16%, var(--panel))',
                color: 'var(--violet)',
              }}
            >
              <FileIcon size={20} />
            </span>
            <span>
              <span style={{ display: 'block', fontWeight: 700, color: 'var(--cream)' }}>
                Import a spreadsheet
              </span>
              <span className="muted" style={{ fontSize: 12 }}>
                CSV or Excel, many cars at once
              </span>
            </span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="garage-toolbar">
        <input
          type="search"
          aria-label="Search your garage"
          placeholder="Search your garage…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <div className="filter-icon-wrap" ref={filtersPanelRef}>
          <button
            type="button"
            className={`filter-icon-btn ${hasActiveFilters ? 'has-filter' : ''}`}
            onClick={() => setFiltersPanelOpen((v) => !v)}
            aria-label="Filter your garage"
            aria-expanded={filtersPanelOpen}
          >
            <FilterIcon size={16} />
            {hasActiveFilters && <span className="filter-dot" />}
          </button>
          {filtersPanelOpen && (
            <div className="filter-dropdown filter-dropdown-form">
              <select aria-label="Brand" value={brand} onChange={(e) => setBrand(e.target.value)}>
                <option value="all">All brands</option>
                {brands.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
              <select
                aria-label="Rarity"
                value={rarity}
                onChange={(e) => setRarity(e.target.value)}
              >
                <option value="all">Any rarity</option>
                {RARITIES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <select
                aria-label="Condition"
                value={condition}
                onChange={(e) => setCondition(e.target.value)}
              >
                <option value="all">Any condition</option>
                {CONDITIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                aria-label="Listing status"
                value={listingStatus}
                onChange={(e) => setListingStatus(e.target.value as ListingStatus)}
              >
                <option value="all">All cars</option>
                <option value="for-sale">Listed for sale</option>
                <option value="not-listed">Not listed</option>
              </select>

              <div className="filter-dropdown-divider" />

              <label className="toggle-row">
                <span>Public items only</span>
                <input
                  type="checkbox"
                  style={{ width: 'auto' }}
                  checked={publicOnly}
                  onChange={(e) => setPublicOnly(e.target.checked)}
                />
              </label>
              <label className="toggle-row">
                <span>Favourites only</span>
                <input
                  type="checkbox"
                  style={{ width: 'auto' }}
                  checked={favouriteOnly}
                  onChange={(e) => setFavouriteOnly(e.target.checked)}
                />
              </label>

              {hasActiveFilters && (
                <button type="button" className="filter-dropdown-clear" onClick={clearFilters}>
                  Clear filters
                </button>
              )}
            </div>
          )}
        </div>
        <div className="filter-icon-wrap" ref={sortPanelRef}>
          <button
            type="button"
            className={`filter-icon-btn ${sort !== 'newest' ? 'has-filter' : ''}`}
            onClick={() => setSortPanelOpen((v) => !v)}
            aria-label="Sort your garage"
            aria-expanded={sortPanelOpen}
          >
            <SortIcon size={16} />
            {sort !== 'newest' && <span className="filter-dot" />}
          </button>
          {sortPanelOpen && (
            <div className="filter-dropdown">
              {SORT_OPTIONS.map((o) => (
                <button
                  type="button"
                  aria-pressed={sort === o.value}
                  key={o.value}
                  className={`filter-dropdown-item ${sort === o.value ? 'active' : ''}`}
                  onClick={() => {
                    setSort(o.value);
                    setSortPanelOpen(false);
                  }}
                >
                  {o.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          className="filter-icon-btn"
          onClick={toggleView}
          aria-label={`Switch to ${VIEW_LABEL[nextView].toLowerCase()} view`}
          title={`Switch to ${VIEW_LABEL[nextView].toLowerCase()} view`}
        >
          <NextViewIcon size={16} />
        </button>
      </div>

      {items.length === 0 ? (
        <div className="empty-state">
          <p>{query.isFetching ? 'Loading…' : 'No cars match your search or filters.'}</p>
        </div>
      ) : view === 'gallery' ? (
        <GarageGallery
          items={items}
          onNearEnd={() => {
            if (query.hasNextPage && !query.isFetchingNextPage) query.fetchNextPage();
          }}
          loadingMore={query.isFetchingNextPage}
        />
      ) : (
        <div className={view === 'grid' ? 'garage-grid' : 'garage-list'}>
          {items.map((item) => (
            <CarCard key={item.id} item={item} view={view} interactive />
          ))}
        </div>
      )}

      {/* 0-height so it adds no layout; IntersectionObserver still fires via the 400px rootMargin.
          Not in the gallery: its page is short, so a sentinel there would stay in view and pull
          every page — the gallery asks for more itself as the collector nears the end. */}
      {view !== 'gallery' && <div ref={sentinel} aria-hidden style={{ height: 0 }} />}
      {query.isFetchingNextPage && (
        <p className="muted" style={{ textAlign: 'center', marginTop: 12 }}>
          Loading more…
        </p>
      )}
    </div>
  );
}
