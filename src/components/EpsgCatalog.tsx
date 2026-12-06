import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EPSG_PRESETS } from '../constants/epsgPresets';
import type { EpsgEntry } from '../constants/epsgPresets';
import type { ProjectionParams } from '../domain/projection';
import Dropdown from './Dropdown';
import { DISTORTION_LABEL } from './ui/labels';

type FilterKey = 'code' | 'method' | 'distortion' | 'name' | 'units';
type ColumnKind = 'text' | 'select';

interface Column {
  key: FilterKey;
  label: string;
  kind: ColumnKind;
  className: string;
}

const COLUMNS: Column[] = [
  { key: 'code', label: 'EPSG-код', kind: 'text', className: 'w-[136px]' },
  { key: 'method', label: 'Метод', kind: 'select', className: 'w-[156px]' },
  {
    key: 'distortion',
    label: 'Матмодель',
    kind: 'select',
    className: 'w-[150px]',
  },
  { key: 'name', label: 'Название', kind: 'text', className: '' },
  { key: 'units', label: 'Единицы', kind: 'select', className: 'w-[86px]' },
];

type Filters = Record<FilterKey, string>;

const EMPTY_FILTERS: Filters = {
  code: '',
  method: '',
  distortion: '',
  name: '',
  units: '',
};

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function unique(values: string[]): string[] {
  return Array.from(new Set(values));
}

const FILTER_OPTIONS: Record<'method' | 'distortion' | 'units', string[]> = {
  method: unique(EPSG_PRESETS.map((entry) => entry.method)),
  distortion: unique(
    EPSG_PRESETS.map((entry) => DISTORTION_LABEL[entry.params.distortion]),
  ),
  units: unique(EPSG_PRESETS.map((entry) => entry.units)),
};

function optionsFor(key: FilterKey): string[] {
  if (key === 'method' || key === 'distortion' || key === 'units') {
    return FILTER_OPTIONS[key];
  }
  return [];
}

function matchesFilters(entry: EpsgEntry, filters: Filters): boolean {
  const code = filters.code.trim().toLowerCase();
  const name = filters.name.trim().toLowerCase();

  if (code && !entry.code.toLowerCase().includes(code)) return false;
  if (name && !entry.name.toLowerCase().includes(name)) return false;
  if (filters.method && entry.method !== filters.method) return false;
  if (
    filters.distortion &&
    DISTORTION_LABEL[entry.params.distortion] !== filters.distortion
  ) {
    return false;
  }
  if (filters.units && entry.units !== filters.units) return false;
  return true;
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
      className="shrink-0 opacity-70"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
      className="shrink-0 opacity-70"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

interface Props {
  onClose: () => void;
  applyPreset: (preset: Partial<ProjectionParams>) => void;
}

export default function EpsgCatalog({ onClose, applyPreset }: Props) {
  const [active, setActive] = useState<FilterKey | null>(null);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const dialog = dialogRef.current;
    const focusables = (): HTMLElement[] =>
      dialog
        ? Array.from(
            dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
          )
        : [];

    focusables()[0]?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;

      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const activeElement = document.activeElement;
      const inside = activeElement instanceof Node && dialog.contains(activeElement);

      if (event.shiftKey && (!inside || activeElement === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (!inside || activeElement === last)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus();
    };
  }, [onClose]);

  const rows = useMemo(
    () => EPSG_PRESETS.filter((entry) => matchesFilters(entry, filters)),
    [filters],
  );

  const setFilter = (key: FilterKey, value: string) => {
    setFilters((previous) => ({ ...previous, [key]: value }));
  };

  const apply = (entry: EpsgEntry) => {
    applyPreset(entry.params);
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="epsg-catalog-title"
        tabIndex={-1}
        className="flex h-[80vh] w-[920px] max-w-[calc(100vw_-_2rem)] flex-col overflow-hidden rounded-lg border border-white/10 bg-panel-bg p-4 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-2 flex items-center justify-between">
          <h3 id="epsg-catalog-title" className="neon-text text-sm font-semibold">
            Выбор EPSG-проекции
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="text-lg leading-none text-white/60 hover:text-white"
          >
            ✕
          </button>
        </div>

        <p className="mb-3 text-[11px] leading-snug text-white/40">
          Показаны системы координат, которые аппроксимируются поддерживаемыми
          моделями. «≈» — исходная проекция имеет детали (например, две
          стандартные параллели или стандартную параллель полярной
          стереографической), которые здесь заменены ближайшей моделью.
        </p>

        <div className="min-h-0 flex-1 overflow-auto">
          <table
            role="grid"
            className="w-full table-fixed border-collapse text-sm"
          >
            <colgroup>
              {COLUMNS.map((column) => (
                <col key={column.key} className={column.className} />
              ))}
            </colgroup>
            <thead className="sticky top-0 z-10 bg-panel-bg text-left text-xs uppercase tracking-wider text-neon-blue/80">
              <tr>
                {COLUMNS.map((column) => (
                  <th
                    key={column.key}
                    className="whitespace-nowrap px-2 py-2 align-middle"
                  >
                    <div className="flex h-7 items-center">
                      {active === column.key ? (
                        column.kind === 'text' ? (
                          <input
                            autoFocus
                            value={filters[column.key]}
                            onChange={(event) =>
                              setFilter(column.key, event.target.value)
                            }
                            onBlur={() => setActive(null)}
                            placeholder={column.label}
                            className="h-full w-full rounded border border-neon-blue/50 bg-panel-bg px-1.5 text-[11px] normal-case text-neon-blue outline-none drop-shadow-[0_0_3px_var(--color-neon-blue-soft)]"
                          />
                        ) : (
                          <Dropdown
                            variant="inline"
                            initialOpen
                            value={filters[column.key]}
                            options={optionsFor(column.key).map((option) => ({
                              value: option,
                              label: option,
                            }))}
                            allLabel="Все"
                            onChange={(value) => setFilter(column.key, value)}
                            onClose={() => setActive(null)}
                          />
                        )
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setActive((previous) =>
                              previous === column.key ? null : column.key,
                            )
                          }
                          className={`flex h-full w-full items-center gap-1 normal-case transition hover:text-neon-blue ${
                            filters[column.key] ? 'text-neon-blue' : ''
                          }`}
                        >
                          {column.label}
                          {column.kind === 'text' ? (
                            <SearchIcon />
                          ) : (
                            <ChevronIcon />
                          )}
                        </button>
                      )}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((entry) => (
                // A focusable row of a grid, not a button: the table semantics
                // (row / gridcell) survive, and Enter/Space activate the row.
                <tr
                  key={entry.code}
                  tabIndex={0}
                  aria-label={`Выбрать ${entry.code}`}
                  onClick={() => apply(entry)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      apply(entry);
                    }
                  }}
                  className="cursor-pointer border-t border-white/5 text-white/80 transition hover:bg-neon-blue/10 hover:text-neon-blue focus:bg-neon-blue/10 focus:text-neon-blue focus:outline-none"
                >
                  <td className="whitespace-nowrap px-2 py-2 font-mono text-neon-blue/90">
                    {entry.code}
                  </td>
                  <td className="px-2 py-2 leading-snug">
                    {entry.method}
                    {entry.approx && (
                      <span
                        title="Аппроксимация: параметры исходной проекции заменены ближайшей поддерживаемой моделью"
                        className="ml-1 text-neon-orange/80"
                      >
                        ≈
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-2 leading-snug">
                    {DISTORTION_LABEL[entry.params.distortion]}
                  </td>
                  <td className="px-2 py-2 leading-snug">{entry.name}</td>
                  <td className="whitespace-nowrap px-2 py-2">{entry.units}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-2 py-4 text-center text-white/40">
                    Ничего не найдено
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>,
    document.body,
  );
}
