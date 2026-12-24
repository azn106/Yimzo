import { useCallback, useEffect, useMemo, useRef, useState, type Key, type ReactNode } from 'react';

type VirtualGridProps<T> = {
  items: T[];
  itemKey: (item: T) => Key;
  renderItem: (item: T) => ReactNode;
  layout?: 'grid' | 'list';
  rowHeight?: number;
};

type Viewport = { scrollY: number; height: number; width: number; top: number };

function columnsFor(width: number) {
  if (width >= 1900) return 7;
  if (width >= 1536) return 6;
  if (width >= 1024) return 5;
  if (width >= 768) return 4;
  if (width >= 640) return 3;
  return 2;
}

/**
 * Window-based row virtualization for large album, artist and playlist
 * collections. Only visible rows plus a small overscan are mounted.
 */
export default function VirtualGrid<T>({
  items,
  itemKey,
  renderItem,
  layout = 'grid',
  rowHeight = 72,
}: VirtualGridProps<T>) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<Viewport>({
    scrollY: 0,
    height: 0,
    width: 0,
    top: 0,
  });

  const measure = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    setViewport({
      scrollY: window.scrollY,
      height: window.innerHeight,
      width: rect.width,
      top: rect.top + window.scrollY,
    });
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    const root = rootRef.current;
    const observer = typeof ResizeObserver === 'undefined' || !root
      ? null
      : new ResizeObserver(measure);
    if (root && observer) observer.observe(root);
    return () => {
      window.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [measure]);

  const columns = layout === 'grid' ? columnsFor(viewport.width) : 1;
  const rowCount = Math.ceil(items.length / columns);
  const gap = viewport.width >= 400 ? 20 : 16;
  const tileWidth = columns > 0
    ? Math.max(0, (viewport.width - gap * (columns - 1)) / columns)
    : 0;
  // Square artwork + title/subtitle + the same 28px row gap used by Downtify.
  const estimatedRowHeight = layout === 'grid'
    ? Math.max(120, Math.round(tileWidth + 52 + 28))
    : rowHeight;
  const totalHeight = rowCount * estimatedRowHeight;
  const localScroll = Math.max(0, viewport.scrollY - viewport.top);
  const firstVisible = Math.max(0, Math.floor(localScroll / estimatedRowHeight) - 3);
  const lastVisible = Math.min(
    rowCount,
    Math.ceil((localScroll + viewport.height) / estimatedRowHeight) + 3,
  );
  const visibleRows = useMemo(
    () => Array.from({ length: Math.max(0, lastVisible - firstVisible) }, (_, index) => firstVisible + index),
    [firstVisible, lastVisible],
  );

  return (
    <div ref={rootRef} className="relative w-full" style={{ height: totalHeight }} data-virtualized={layout}>
      {visibleRows.map(rowIndex => {
        const rowItems = items.slice(rowIndex * columns, (rowIndex + 1) * columns);
        return (
          <div
            key={rowIndex}
            className={layout === 'grid'
              ? 'absolute inset-x-0 top-0 grid grid-cols-2 gap-x-4 gap-y-7 pb-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6 min-[1900px]:grid-cols-7'
              : 'absolute inset-x-0 top-0'}
            style={{
              transform: `translateY(${rowIndex * estimatedRowHeight}px)`,
              minHeight: estimatedRowHeight,
              ...(layout === 'list' ? { height: rowHeight } : {}),
            }}
          >
            {rowItems.map(item => (
              <div key={itemKey(item)} className={layout === 'list' ? 'h-full' : 'min-w-0'}>
                {renderItem(item)}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
