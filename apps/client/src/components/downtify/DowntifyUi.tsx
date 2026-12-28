import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Music2, X } from 'lucide-react';

// ---------------------------------------------------------------------------
// UiEqBars (matches Downtify components/ui/EqBars.vue)
// ---------------------------------------------------------------------------
export function UiEqBars({
  size = 12,
  playing = true,
  className = '',
}: {
  size?: number;
  playing?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-end gap-[2px] ${className}`}
      style={{ height: `${size}px` }}
      aria-hidden="true"
    >
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={`w-[2px] rounded-full bg-[var(--yimzo-accent,#F472B6)] ${
            playing ? 'yk-eq-bar animate-pulse' : 'h-[35%]'
          }`}
          style={{
            height: playing ? `${i === 1 ? 100 : i === 0 ? 60 : 75}%` : '35%',
            animationDelay: `${i * 150}ms`,
          }}
        />
      ))}
    </span>
  );
}

// ---------------------------------------------------------------------------
// PageHeader (matches Downtify components/library/PageHeader.vue)
// ---------------------------------------------------------------------------
export function PageHeader({
  title,
  subtitle,
  cover,
  children,
}: {
  title: string;
  subtitle?: string;
  cover?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex min-w-0 items-center gap-4">
        {cover}
        <div className="min-w-0">
          <h1 className="text-3xl font-bold tracking-tight text-[var(--c-text,#ecedef)] sm:text-4xl">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-1.5 text-sm text-[var(--c-muted,#8b8f98)]">{subtitle}</p>
          )}
        </div>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

// ---------------------------------------------------------------------------
// UiButton (matches Downtify components/ui/UiButton.vue)
// ---------------------------------------------------------------------------
export type UiButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'invert' | 'plain';
export type UiButtonSize = 'sm' | 'md' | 'lg';

export interface UiButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: UiButtonVariant;
  size?: UiButtonSize;
  loading?: boolean;
  icon?: ReactNode;
  iconRight?: ReactNode;
}

const BTN_SIZES: Record<UiButtonSize, string> = {
  sm: 'h-8 px-3 text-[13px]',
  md: 'h-10 px-4 text-sm',
  lg: 'h-12 px-5 text-[15px]',
};

const BTN_VARIANTS: Record<UiButtonVariant, string> = {
  primary:
    'border-solid border-[var(--yimzo-accent,#F472B6)] bg-[var(--yimzo-accent,#F472B6)] text-[#180d14] hover:brightness-110',
  secondary:
    'border-solid border-[var(--c-line-3,#26272c)] bg-[var(--c-surface-2,#1a1b1f)] text-[var(--c-text,#ecedef)] hover:bg-[var(--c-raised,#25262b)]',
  ghost:
    'border-solid border-[var(--c-line-2,#1f2025)] bg-transparent text-[var(--c-text-3,#b5b8bf)] hover:border-[var(--c-line-3,#26272c)] hover:bg-[var(--c-surface-2,#1a1b1f)] hover:text-[var(--c-text,#ecedef)]',
  danger:
    'border-solid border-transparent bg-rose-500/12 text-rose-400 hover:bg-rose-500/20',
  invert:
    'border-solid border-[var(--c-invert,#ecedef)] bg-[var(--c-invert,#ecedef)] text-[var(--c-on-invert,#0b0c0e)] hover:opacity-90',
  plain:
    'border-solid border-transparent bg-transparent text-[var(--c-muted,#8b8f98)] hover:bg-[var(--c-surface-2,#1a1b1f)] hover:text-[var(--c-text,#ecedef)]',
};

export function UiButton({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  iconRight,
  disabled,
  type = 'button',
  className = '',
  children,
  ...rest
}: UiButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] border font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${BTN_SIZES[size]} ${BTN_VARIANTS[variant]} ${className}`}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
      {iconRight}
    </button>
  );
}

// ---------------------------------------------------------------------------
// UiBadge (matches Downtify components/ui/UiBadge.vue)
// ---------------------------------------------------------------------------
export type UiBadgeTone = 'accent' | 'warn' | 'danger' | 'neutral' | 'spotify' | 'ytm';

const BADGE_TONES: Record<UiBadgeTone, string> = {
  accent: 'border-transparent bg-[var(--yimzo-accent,#F472B6)]/12 text-[var(--yimzo-accent,#F472B6)]',
  warn: 'border-transparent bg-amber-400/12 text-amber-400',
  danger: 'border-transparent bg-rose-400/12 text-rose-400',
  neutral: 'border-[var(--c-line-3,#26272c)] bg-[var(--c-surface-2,#1a1b1f)] text-[var(--c-muted,#8b8f98)]',
  spotify: 'border-[#1ed760]/25 bg-[#1ed760]/12 text-[#1ed760]',
  ytm: 'border-[#ff4e45]/25 bg-[#ff4e45]/15 text-[#ff4e45]',
};

export function UiBadge({
  tone = 'neutral',
  icon,
  title,
  className = '',
  children,
}: {
  tone?: UiBadgeTone;
  icon?: ReactNode;
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      title={title}
      className={`inline-flex h-[22px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-solid px-2.5 text-[11px] font-semibold ${BADGE_TONES[tone]} ${className}`}
    >
      {icon}
      {children}
    </span>
  );
}

// ---------------------------------------------------------------------------
// UiChips (matches Downtify components/ui/UiChips.vue)
// ---------------------------------------------------------------------------
export interface UiChipItem<T extends string = string> {
  id: T;
  label: string;
  count?: number | string | null;
}

export function UiChips<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className = '',
}: {
  items: ReadonlyArray<UiChipItem<T>>;
  value: T;
  onChange: (next: NoInfer<T>) => void;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`flex gap-2 overflow-x-auto [scrollbar-width:none] ${className}`}
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            aria-label={item.label}
            aria-pressed={active}
            onClick={() => onChange(item.id)}
            className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-medium transition-colors ${
              active
                ? 'bg-[var(--c-text,#ecedef)] text-[var(--c-bg,#0b0c0e)]'
                : 'bg-[var(--c-surface-2,#1a1b1f)] text-[var(--c-text-3,#b5b8bf)] hover:bg-[var(--c-raised,#25262b)]'
            }`}
          >
            <span>{item.label}</span>
            {item.count !== undefined && item.count !== null && (
              <span className="tabular-nums opacity-60">{item.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// UiConfirmDialog (accessible replacement for browser confirm dialogs)
// ---------------------------------------------------------------------------
export function UiConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="ui-confirm-dialog-title"
        className="w-full max-w-md rounded-[18px] border border-solid border-[var(--c-line-3,#26272c)] bg-[var(--c-surface,#141518)] p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="ui-confirm-dialog-title" className="text-base font-bold text-[var(--c-text,#ecedef)]">
            {title}
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Close dialog"
            className="grid size-8 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-white/[0.06] disabled:opacity-40"
          >
            <X size={16} />
          </button>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-[var(--c-muted,#8b8f98)]">{message}</p>
        <div className="mt-6 flex justify-end gap-2">
          <UiButton variant="secondary" size="sm" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </UiButton>
          <UiButton
            variant={danger ? 'danger' : 'primary'}
            size="sm"
            loading={busy}
            onClick={() => void onConfirm()}
          >
            {confirmLabel}
          </UiButton>
        </div>
      </section>
    </div>
  );
}


// ---------------------------------------------------------------------------
// UiSwitch (matches Downtify components/ui/UiSwitch.vue)
// ---------------------------------------------------------------------------
export function UiSwitch({
  checked,
  onChange,
  label,
  description,
  ariaLabel,
  disabled = false,
  className = '',
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  description?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-3.5 ${
        disabled ? 'cursor-not-allowed opacity-50' : ''
      } ${className}`}
    >
      {(label || description) && (
        <span className="min-w-0 flex-1">
          {label && <span className="block text-sm font-semibold text-[var(--c-text,#ecedef)]">{label}</span>}
          {description && (
            <span className="mt-0.5 block text-[13px] text-[var(--c-muted,#8b8f98)]">{description}</span>
          )}
        </span>
      )}
      <input
        type="checkbox"
        role="switch"
        aria-label={ariaLabel || label}
        aria-checked={checked}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors duration-200 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--yimzo-accent,#F472B6)] ${
          checked ? 'bg-[var(--yimzo-accent,#F472B6)]' : 'bg-[var(--c-raised,#25262b)]'
        }`}
      >
        <span
          className={`absolute left-0.5 top-0.5 size-4 rounded-full bg-white shadow transition-transform duration-200 ${
            checked ? 'translate-x-4' : 'translate-x-0'
          }`}
        />
      </span>
    </label>
  );
}

// ---------------------------------------------------------------------------
// UiSegmented (matches Downtify components/ui/UiSegmented.vue clip-path pill)
// ---------------------------------------------------------------------------
export interface UiSegmentedOption<T extends string | number = string | number> {
  value: T;
  label: string;
  icon?: ReactNode;
}

export function UiSegmented<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
}: {
  options: ReadonlyArray<UiSegmentedOption<T>>;
  value: T;
  onChange: (next: NoInfer<T>) => void;
  ariaLabel?: string;
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [clip, setClip] = useState('');
  const [animate, setAnimate] = useState(false);

  useEffect(() => {
    const measure = () => {
      const box = rootRef.current;
      const active = box?.querySelector<HTMLButtonElement>('[aria-checked="true"]');
      if (!box || !active) {
        setClip('');
        return;
      }
      const right = box.clientWidth - active.offsetLeft - active.offsetWidth;
      const bottom = box.clientHeight - active.offsetTop - active.offsetHeight;
      setClip(`inset(${active.offsetTop}px ${right}px ${bottom}px ${active.offsetLeft}px round 7px)`);
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (ro && rootRef.current) ro.observe(rootRef.current);
    const raf = requestAnimationFrame(() => setAnimate(true));
    return () => {
      ro?.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [value, options.length]);

  return (
    <div
      ref={rootRef}
      role="radiogroup"
      aria-label={ariaLabel}
      className={`relative inline-flex h-10 shrink-0 gap-0.5 rounded-[10px] border border-solid border-[var(--c-line-2,#1f2025)] bg-[var(--c-surface,#141518)] p-[3px] ${className}`}
    >
      {clip && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 bg-[var(--c-raised,#25262b)] ${
            animate ? 'transition-[clip-path] duration-200 ease-out' : ''
          }`}
          style={{ clipPath: clip }}
        />
      )}
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            role="radio"
            aria-checked={active}
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`relative flex min-w-9 items-center justify-center gap-1.5 rounded-[7px] px-2.5 text-[13px] font-medium transition-colors duration-150 ${
              active ? 'text-[var(--c-text,#ecedef)]' : 'text-[var(--c-faint,#5d616a)] hover:text-[var(--c-text-3,#b5b8bf)]'
            }`}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// UiTabs (matches Downtify components/ui/UiTabs.vue sliding accent bar)
// ---------------------------------------------------------------------------
export interface UiTabItem<T extends string = string> {
  id: T;
  label: string;
  count?: number | string | null;
  to?: string;
}

export function UiTabs<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  className = '',
}: {
  items: Array<UiTabItem<T>>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
  className?: string;
}) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const [bar, setBar] = useState({ left: 0, width: 0 });
  const [animate, setAnimate] = useState(false);

  useEffect(() => {
    const measure = () => {
      const active = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
      setBar(active ? { left: active.offsetLeft, width: active.offsetWidth } : { left: 0, width: 0 });
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (ro && listRef.current) ro.observe(listRef.current);
    const raf = requestAnimationFrame(() => setAnimate(true));
    return () => {
      ro?.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [value, items.length]);

  return (
    <div className={`border-b border-solid border-[var(--c-line,#1c1d21)] ${className}`}>
      <div
        ref={listRef}
        role="tablist"
        aria-label={ariaLabel}
        className="relative -mb-px flex gap-4 overflow-x-auto overflow-y-hidden pb-px [scrollbar-width:none] sm:gap-7"
      >
        {items.map((item) => {
          const active = item.id === value;
          const content = (
            <>
              <span
                className={`text-[11px] font-semibold uppercase tracking-[0.06em] transition-colors duration-150 sm:tracking-[0.08em] ${
                  active
                    ? 'text-[var(--c-text,#ecedef)]'
                    : 'text-[var(--c-muted,#8b8f98)] group-hover:text-[var(--c-text-3,#b5b8bf)]'
                }`}
              >
                {item.label}
              </span>
              {item.count !== undefined && item.count !== null && (
                <UiBadge tone={active ? 'accent' : 'neutral'} className="px-2 sm:px-2.5">
                  {item.count}
                </UiBadge>
              )}
            </>
          );
          const sharedClass =
            'group relative flex shrink-0 items-center gap-1.5 whitespace-nowrap pb-3 transition-colors duration-150 sm:gap-2';

          return item.to ? (
            <Link
              key={item.id}
              to={item.to}
              role="tab"
              aria-selected={active}
              onClick={() => onChange(item.id)}
              className={sharedClass}
            >
              {content}
            </Link>
          ) : (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(item.id)}
              className={sharedClass}
            >
              {content}
            </button>
          );
        })}

        {bar.width > 0 && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute bottom-0 left-0 h-0.5 w-px origin-left rounded-full bg-[var(--yimzo-accent,#F472B6)] ${
              animate ? 'transition-transform duration-300 ease-out' : ''
            }`}
            style={{ transform: `translateX(${bar.left}px) scaleX(${bar.width})` }}
          />
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// UiEmpty (matches Downtify components/ui/UiEmpty.vue)
// ---------------------------------------------------------------------------
export function UiEmpty({
  icon,
  title,
  body,
  children,
  className = '',
}: {
  icon?: ReactNode;
  title: string;
  body?: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-3 rounded-[18px] border border-dashed border-[var(--c-line-3,#26272c)] px-6 py-14 text-center ${className}`}
    >
      <span className="flex size-14 items-center justify-center rounded-full bg-[var(--c-surface-2,#1a1b1f)] text-[var(--c-muted,#8b8f98)]">
        {icon || <Music2 size={24} />}
      </span>
      <div className="flex max-w-sm flex-col gap-1">
        <h2 className="text-lg font-semibold text-[var(--c-text,#ecedef)]">{title}</h2>
        {body && <p className="text-sm text-[var(--c-muted,#8b8f98)]">{body}</p>}
      </div>
      {children && <div className="mt-2 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// UiSkeleton & UiSkeletonRows (matches Downtify UiSkeletonRows.vue)
// ---------------------------------------------------------------------------
const SKELETON_WIDTHS = [56, 42, 64, 48, 36, 60, 52];

export function UiSkeleton({ className = '', style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <div
      className={`animate-pulse rounded-[8px] bg-white/[0.06] ${className}`}
      style={style}
    />
  );
}

export function UiSkeletonRows({
  count = 6,
  round = false,
  action = true,
  label = 'Loading…',
  className = '',
}: {
  count?: number;
  round?: boolean;
  action?: boolean;
  label?: string;
  className?: string;
}) {
  return (
    <div className={`flex flex-col gap-1 ${className}`} aria-busy="true">
      <span className="sr-only" role="status">
        {label}
      </span>
      {Array.from({ length: count }, (_, i) => {
        const w = SKELETON_WIDTHS[i % SKELETON_WIDTHS.length];
        return (
          <div key={i} className="flex h-16 items-center gap-3 px-3">
            <UiSkeleton className={`size-11 shrink-0 ${round ? 'rounded-full' : 'rounded-[8px]'}`} />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <UiSkeleton className="h-3.5" style={{ width: `${w}%` }} />
              <UiSkeleton className="h-3" style={{ width: `${Math.round(w * 0.6)}%` }} />
            </div>
            {action && <UiSkeleton className="h-7 w-20 shrink-0 rounded-full" />}
          </div>
        );
      })}
    </div>
  );
}
