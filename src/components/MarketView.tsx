'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { favoriteListing, unfavoriteListing, type Listing } from '@/domain/marketplace';
import { FilterIcon, GridIcon, ListIcon, MarketIcon, PinIcon } from './icons';
import ListingCard from './ListingCard';
import styles from './Market.module.css';

type Page = { items: Listing[]; nextCursor: string | null };
type SellerType = 'all' | 'shop' | 'individual';
type Panel = 'location' | 'seller' | 'filters';

const CONDITIONS = ['mint', 'near-mint', 'good', 'played', 'damaged'];
const SELLER_TYPE_OPTIONS: { value: SellerType; label: string }[] = [
  { value: 'all', label: 'All sellers' },
  { value: 'shop', label: 'Shops only' },
  { value: 'individual', label: 'Collectors only' },
];
const LOCATION_OPTIONS = [
  { all: false, label: 'My country' },
  { all: true, label: 'All countries' },
];
// Type-filter chips, matching garage-log-147.html's market screen.
const CHIPS = ['All', 'For Sale', 'Exchange', 'New', 'Favorites', 'Trending'] as const;
type Chip = (typeof CHIPS)[number];

async function fetchPage(params: URLSearchParams, cursor: string | null): Promise<Page> {
  const sp = new URLSearchParams(params);
  if (cursor) sp.set('cursor', cursor);
  const res = await fetch(`/api/market?${sp.toString()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Could not load the marketplace.');
  return res.json();
}

export default function MarketView({
  initialListings,
  initialCursor = null,
  signedIn = false,
  harness = false,
  userId,
  initialFavoriteIds = [],
}: {
  initialListings: Listing[];
  initialCursor?: string | null;
  signedIn?: boolean;
  harness?: boolean;
  userId?: string;
  initialFavoriteIds?: string[];
}) {
  const supabase = createClient();
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [chip, setChip] = useState<Chip>('All');
  const [brand, setBrand] = useState('all');
  const [condition, setCondition] = useState('all');
  const [sellerType, setSellerType] = useState<SellerType>('all');
  const [allCountries, setAllCountries] = useState(false);
  // One dropdown at a time; the ref sits on whichever one is open.
  const [openPanel, setOpenPanel] = useState<Panel | null>(null);
  const openPanelRef = useRef<HTMLDivElement | null>(null);
  const togglePanel = (p: Panel) => setOpenPanel((cur) => (cur === p ? null : p));

  useEffect(() => {
    if (!openPanel) return;
    function onOutsideClick(e: MouseEvent) {
      const target = e.target as Node;
      // "Clear filters" unmounts itself on click; a detached target isn't an outside click
      if (target.isConnected && !openPanelRef.current?.contains(target)) setOpenPanel(null);
    }
    // MV-S9-04: Escape closes the open dropdown and hands focus back to its trigger button.
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      openPanelRef.current?.querySelector('button')?.focus();
      setOpenPanel(null);
    }
    document.addEventListener('click', onOutsideClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onOutsideClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [openPanel]);
  const [favoriteIds, setFavoriteIds] = useState(() => new Set(initialFavoriteIds));

  function handleToggleFavorite(listingId: string, next: boolean) {
    if (!userId) return;
    setFavoriteIds((prev) => {
      const copy = new Set(prev);
      if (next) copy.add(listingId);
      else copy.delete(listingId);
      return copy;
    });
    const op = next
      ? favoriteListing(supabase, userId, listingId)
      : unfavoriteListing(supabase, userId, listingId);
    op.catch(() => {
      // revert on failure
      setFavoriteIds((prev) => {
        const copy = new Set(prev);
        if (next) copy.delete(listingId);
        else copy.add(listingId);
        return copy;
      });
    });
  }

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const params = useMemo(() => {
    const sp = new URLSearchParams();
    if (debouncedQ) sp.set('q', debouncedQ);
    if (brand !== 'all') sp.set('brand', brand);
    if (condition !== 'all') sp.set('condition', condition);
    if (sellerType !== 'all') sp.set('sellerType', sellerType);
    if (allCountries) sp.set('country', 'all');
    // Chips map onto the API's type / sort / favourites filters.
    if (chip === 'For Sale') sp.set('type', 'sale');
    else if (chip === 'Exchange') sp.set('type', 'trade');
    else if (chip === 'Trending') sp.set('sort', 'offers');
    else if (chip === 'Favorites' && signedIn) sp.set('favourites', 'true');
    return sp;
  }, [debouncedQ, brand, condition, sellerType, allCountries, chip, signedIn]);

  const isDefault = params.toString() === '';

  const query = useInfiniteQuery({
    queryKey: ['market', params.toString()],
    queryFn: ({ pageParam }) => fetchPage(params, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    initialData: isDefault
      ? { pages: [{ items: initialListings, nextCursor: initialCursor }], pageParams: [null] }
      : undefined,
    enabled: !harness,
    refetchOnMount: false,
    staleTime: 30_000,
  });

  const queryItems = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);
  const items = harness ? initialListings : queryItems;

  const brands = useMemo(() => {
    const set = new Set(items.map((i) => i.brand).filter(Boolean));
    if (brand !== 'all') set.add(brand);
    return Array.from(set).sort();
  }, [items, brand]);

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

  const chips = CHIPS.filter((c) => c !== 'Favorites' || signedIn);
  const hasFilters = brand !== 'all' || condition !== 'all';
  const nextView = view === 'grid' ? 'list' : 'grid';
  // Signed out there is no home country, so browse already covers all of them.
  const showLocation = signedIn || harness;

  return (
    <div>
      {/* garage-log-147.html's market toolbar: search + location + view on one row, type chips +
          seller + filters on the next, stuck under the app header while the list scrolls. */}
      <div className={styles.stickySearch}>
        <div className={styles.searchBar}>
          <input
            type="search"
            aria-label="Search listings"
            placeholder="Search listings…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {showLocation && (
            <div className="filter-icon-wrap" ref={openPanel === 'location' ? openPanelRef : null}>
              <button
                type="button"
                className={`filter-icon-btn ${allCountries ? 'has-filter' : ''}`}
                onClick={() => togglePanel('location')}
                aria-label="Filter by location"
                aria-expanded={openPanel === 'location'}
              >
                <PinIcon size={16} />
                {allCountries && <span className="filter-dot" />}
              </button>
              {openPanel === 'location' && (
                <div className="filter-dropdown">
                  {LOCATION_OPTIONS.map((o) => (
                    <button
                      key={o.label}
                      type="button"
                      aria-pressed={allCountries === o.all}
                      className={`filter-dropdown-item ${allCountries === o.all ? 'active' : ''}`}
                      onClick={() => {
                        setAllCountries(o.all);
                        setOpenPanel(null);
                      }}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            className="filter-icon-btn"
            onClick={() => setView(nextView)}
            aria-label={`Switch to ${nextView} view`}
            title={`Switch to ${nextView} view`}
          >
            {nextView === 'grid' ? <GridIcon size={16} /> : <ListIcon size={16} />}
          </button>
        </div>

        <div className={styles.filterBarRow}>
          <div className={styles.filterRow}>
            {chips.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={chip === c}
                className={`${styles.filterChip} ${chip === c ? styles.active : ''}`}
                onClick={() => setChip(c)}
              >
                {c}
              </button>
            ))}
          </div>
          <div className="filter-icon-wrap" ref={openPanel === 'seller' ? openPanelRef : null}>
            <button
              type="button"
              className={`filter-icon-btn ${sellerType !== 'all' ? 'has-filter' : ''}`}
              onClick={() => togglePanel('seller')}
              aria-label="Filter by seller type"
              aria-expanded={openPanel === 'seller'}
            >
              <MarketIcon size={16} />
              {sellerType !== 'all' && <span className="filter-dot" />}
            </button>
            {openPanel === 'seller' && (
              <div className="filter-dropdown">
                {SELLER_TYPE_OPTIONS.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    aria-pressed={sellerType === o.value}
                    className={`filter-dropdown-item ${sellerType === o.value ? 'active' : ''}`}
                    onClick={() => {
                      setSellerType(o.value);
                      setOpenPanel(null);
                    }}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="filter-icon-wrap" ref={openPanel === 'filters' ? openPanelRef : null}>
            <button
              type="button"
              className={`filter-icon-btn ${hasFilters ? 'has-filter' : ''}`}
              onClick={() => togglePanel('filters')}
              aria-label="Filter by brand and condition"
              aria-expanded={openPanel === 'filters'}
            >
              <FilterIcon size={16} />
              {hasFilters && <span className="filter-dot" />}
            </button>
            {openPanel === 'filters' && (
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
                {hasFilters && (
                  <button
                    type="button"
                    className="filter-dropdown-clear"
                    onClick={() => {
                      setBrand('all');
                      setCondition('all');
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="empty-state">
          <p>{query.isFetching ? 'Loading…' : 'No listings match your search or filters.'}</p>
        </div>
      ) : (
        <div className={`${styles.grid} ${view === 'list' ? styles.listView : ''}`}>
          {items.map((listing) => (
            <ListingCard
              key={listing.id}
              listing={listing}
              view={view}
              favorited={favoriteIds.has(listing.id)}
              onToggleFavorite={userId ? handleToggleFavorite : undefined}
            />
          ))}
        </div>
      )}

      <div ref={sentinel} aria-hidden style={{ height: 0 }} />
      {query.isFetchingNextPage && (
        <p className="muted" style={{ textAlign: 'center', marginTop: 12 }}>
          Loading more…
        </p>
      )}
    </div>
  );
}
