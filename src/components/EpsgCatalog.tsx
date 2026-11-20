import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { EPSG_PRESETS } from '../constants/epsgPresets';
import type { ProjectionParams } from '../store/useAppStore';
import Dropdown from './Dropdown';
import { DISTORTION_LABEL } from './ui/labels';

type Col = 'code' | 'method' | 'distortion' | 'name' | 'units';
type ColKind = 'text' | 'select';

interface ColDef {
  key: Col;
  label: string;
  kind: ColKind;
}

const COLS: ColDef[] = [
  { key: 'code', label: 'EPSG-код', kind: 'text' },
  { key: 'method', label: 'Метод', kind: 'select' },
  { key: 'distortion', label: 'Матмодель', kind: 'select' },
  { key: 'name', label: 'Название', kind: 'text' },
  { key: 'units', label: 'Единицы', kind: 'select' },
];

interface Props {
  onClose: () => void;
  applyPreset: (preset: Partial<ProjectionParams>) => void;
}

export default function EpsgCatalog({ onClose, applyPreset }: Props) {
  const [active, setActive] = useState<Col | null>(null);
  const [codeQuery, setCodeQuery] = useState('');
  const [nameQuery, setNameQuery] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [distortionFilter, setDistortionFilter] = useState('');
  const [unitFilter, setUnitFilter] = useState('');

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const methodOptions = useMemo(
    () => Array.from(new Set(EPSG_PRESETS.map((entry) => entry.method))),
    [],
  );
  const distortionOptions = useMemo(
    () =>
      Array.from(
        new Set(EPSG_PRESETS.map((entry) => DISTORTION_LABEL[entry.params.distortion])),
      ),
    [],
  );
  const unitOptions = useMemo(
    () => Array.from(new Set(EPSG_PRESETS.map((entry) => entry.units))),
    [],
  );

  const rows = useMemo(
    () =>
      EPSG_PRESETS.filter((entry) => {
        if (codeQuery && !entry.code.toLowerCase().includes(codeQuery.toLowerCase())) {
          return false;
        }
        if (nameQuery && !entry.name.toLowerCase().includes(nameQuery.toLowerCase())) {
          return false;
        }
        if (methodFilter && entry.method !== methodFilter) return false;
        if (
          distortionFilter &&
          DISTORTION_LABEL[entry.params.distortion] !== distortionFilter
        ) {
          return false;
        }
        if (unitFilter && entry.units !== unitFilter) return false;
        return true;
      }),
    [codeQuery, nameQuery, methodFilter, distortionFilter, unitFilter],
  );

  const filterValue = (column: Col): string => {
    if (column === 'code') return codeQuery;
    if (column === 'name') return nameQuery;
    if (column === 'method') return methodFilter;
    if (column === 'distortion') return distortionFilter;
    return unitFilter;
  };

  const setFilterValue = (column: Col, value: string): void => {
    if (column === 'code') setCodeQuery(value);
    else if (column === 'name') setNameQuery(value);
    else if (column === 'method') setMethodFilter(value);
    else if (column === 'distortion') setDistortionFilter(value);
    else setUnitFilter(value);
  };

  const optionsFor = (column: Col): string[] => {
    if (column === 'method') return methodOptions;
    if (column === 'distortion') return distortionOptions;
    return unitOptions;
  };

  const apply = (entry: (typeof EPSG_PRESETS)[number]) => {
    applyPreset(entry.params);
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="epsg-catalog-title"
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
          стандартные параллели), которые здесь аппроксимируются одной
          ближайшей.
        </p>

        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full table-fixed border-collapse text-sm">
            <colgroup>
              <col className="w-[136px]" />
              <col className="w-[156px]" />
              <col className="w-[150px]" />
              <col />
              <col className="w-[86px]" />
            </colgroup>
            <thead className="sticky top-0 z-10 bg-panel-bg text-left text-xs uppercase tracking-wider text-neon-blue/80">
              <tr>
                {COLS.map((column) => (
                  <th key={column.key} className="whitespace-nowrap px-2 py-2 align-middle">
                    <div className="flex h-7 items-center">
                      {active === column.key ? (
                        column.kind === 'text' ? (
                          <input
                            autoFocus
                            value={filterValue(column.key)}
                            onChange={(event) =>
                              setFilterValue(column.key, event.target.value)
                            }
                            onBlur={() => setActive(null)}
                            placeholder={column.label}
                            className="h-full w-full rounded border border-neon-blue/50 bg-panel-bg px-1.5 text-[11px] normal-case text-neon-blue outline-none drop-shadow-[0_0_3px_var(--color-neon-blue-soft)]"
                          />
                        ) : (
                          <Dropdown
                            variant="inline"
                            initialOpen
                            value={filterValue(column.key)}
                            options={optionsFor(column.key).map((option) => ({
                              value: option,
                              label: option,
                            }))}
                            allLabel="Все"
                            onChange={(value) => setFilterValue(column.key, value)}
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
                            filterValue(column.key) ? 'text-neon-blue' : ''
                          }`}
                        >
                          {column.label}
                          {column.kind === 'text' ? (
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
                          ) : (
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
                <tr
                  key={entry.code}
                  tabIndex={0}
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
                        title="Аппроксимация: в исходной проекции две стандартные параллели"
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
