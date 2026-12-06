import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';

interface DropdownOption<T extends string> {
  value: T;
  label: string;
}

interface Props<T extends string> {
  value: T;
  options: DropdownOption<T>[];
  onChange: (value: T) => void;
  // When provided, a leading "show all" entry is added (mapped to the empty string).
  allLabel?: string;
  // Called after a selection and on outside click (used to close the parent popover).
  onClose?: () => void;
  variant?: 'button' | 'inline';
  initialOpen?: boolean;
}

function Caret({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="11"
      height="11"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
      className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

// Custom dark dropdown. Native <select> popups ignore CSS background on most
// browsers (they render white), so we keep this custom control to hold the theme.
// Generic over the option value type so callers avoid string→domain casts.
export default function Dropdown<T extends string = string>({
  value,
  options,
  onChange,
  allLabel,
  onClose,
  variant = 'button',
  initialOpen = false,
}: Props<T>) {
  const [open, setOpen] = useState(initialOpen);
  const [activeIndex, setActiveIndex] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);

  const items: DropdownOption<T>[] =
    allLabel !== undefined
      ? [{ value: '' as T, label: allLabel }, ...options]
      : options;

  const selectedIndex = items.findIndex((option) => option.value === value);
  const current =
    selectedIndex >= 0 ? items[selectedIndex] : items[0];
  // A value signature keeps the focus effect stable even when a caller passes a
  // freshly mapped options array on every parent render.
  const optionSignature = options.map((option) => option.value).join('\u0000');

  // Opening the menu moves focus to the selected (or first) item. This mirrors
  // the native <select> experience and makes the menu usable without a mouse.
  useEffect(() => {
    if (!open) return;
    const index = selectedIndex >= 0 ? selectedIndex : 0;
    setActiveIndex(index);
    itemRefs.current[index]?.focus();
  }, [open, selectedIndex, optionSignature, allLabel]);

  useEffect(() => {
    if (!open) return;
    const onDocumentClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
        onClose?.();
      }
    };
    document.addEventListener('mousedown', onDocumentClick);
    return () => document.removeEventListener('mousedown', onDocumentClick);
  }, [open, onClose]);

  const close = (restoreFocus: boolean): void => {
    setOpen(false);
    onClose?.();
    if (restoreFocus) triggerRef.current?.focus();
  };

  const focusItem = (index: number): void => {
    if (items.length === 0) return;
    const next = ((index % items.length) + items.length) % items.length;
    setActiveIndex(next);
    itemRefs.current[next]?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      close(true);
      return;
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      focusItem(activeIndex + (event.key === 'ArrowDown' ? 1 : -1));
      return;
    }

    if (!open) return;

    if (event.key === 'Home') {
      event.preventDefault();
      focusItem(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusItem(items.length - 1);
    }
  };

  const triggerClass =
    variant === 'button'
      ? 'flex w-full items-center justify-between rounded border border-neon-blue/50 bg-panel-bg px-2 py-1 text-[12px] font-medium text-neon-blue outline-none transition drop-shadow-[0_0_3px_var(--color-neon-blue-soft)] focus:border-neon-blue focus:bg-neon-blue/10'
      : 'flex h-full w-full items-center justify-between gap-1 text-left text-neon-blue';

  const menuClass =
    variant === 'button'
      ? 'absolute z-20 mt-1 w-full overflow-hidden rounded border border-neon-blue/50 bg-panel-bg py-1 shadow-2xl shadow-black/60'
      : 'absolute left-0 top-full z-30 mt-1 max-h-48 w-44 overflow-auto rounded border border-neon-blue/50 bg-panel-bg py-1 shadow-2xl shadow-black/60';

  return (
    <div
      ref={containerRef}
      onKeyDown={handleKeyDown}
      onBlur={(event) => {
        if (!open) return;
        const next = event.relatedTarget;
        if (next instanceof Node && containerRef.current?.contains(next)) {
          return;
        }
        setOpen(false);
        onClose?.();
      }}
      className={variant === 'button' ? 'relative w-full flex-1' : 'relative'}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((isOpen) => !isOpen)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        className={triggerClass}
      >
        <span className="truncate">{current?.label ?? ''}</span>
        <Caret open={open} />
      </button>
      {open && (
        <ul id={listboxId} role="listbox" className={menuClass}>
          {items.map((option, index) => (
            // The option role lives on the focusable button itself; the `li` is
            // only a presentational wrapper, so the listbox owns the options.
            <li key={option.value} role="presentation">
              <button
                ref={(element) => {
                  itemRefs.current[index] = element;
                }}
                type="button"
                role="option"
                aria-selected={option.value === value}
                onFocus={() => setActiveIndex(index)}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                  onClose?.();
                  triggerRef.current?.focus();
                }}
                className={`block w-full px-2 py-1 text-left text-[11px] transition ${
                  option.value === value || index === activeIndex
                    ? 'bg-neon-blue/20 text-neon-blue'
                    : 'text-white/80 hover:bg-neon-blue/10 hover:text-neon-blue'
                }`}
              >
                {option.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
