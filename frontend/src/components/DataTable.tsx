"use client";

import type { ReactNode } from "react";
import { Icon } from "./Icon";
import { Button, EmptyState, ErrorState, type BadgeTone } from "./ui";
import type { IconName } from "./Icon";

export interface Column<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  className?: string;
  width?: number | string;
}

export interface Pagination { total: number; limit: number; offset: number; onChange: (offset: number) => void; noun?: string }

export function DataTable<T>({ columns, rows, rowKey, loading, error, onRetry, empty, pagination, toolbar, onRowClick, minWidth, rowClassName }: {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  empty?: { icon?: IconName; title: string; message?: ReactNode; action?: ReactNode };
  pagination?: Pagination;
  toolbar?: ReactNode;
  onRowClick?: (row: T) => void;
  minWidth?: number;
  rowClassName?: (row: T) => string;
}) {
  return (
    <>
      {toolbar && <div className="table-toolbar">{toolbar}</div>}
      {error ? <ErrorState error={error} onRetry={onRetry} /> : (
        <div className="table-scroll">
          <table style={minWidth ? { minWidth } : undefined}>
            <thead><tr>{columns.map((c) => <th key={c.key} style={c.width ? { width: c.width } : undefined} className={c.className}>{c.header}</th>)}</tr></thead>
            <tbody>
              {loading && !rows?.length
                ? Array.from({ length: 4 }).map((_, i) => (
                  <tr key={`sk${i}`} className="skeleton-row">{columns.map((c) => <td key={c.key}><i /></td>)}</tr>
                ))
                : rows?.map((r) => (
                  <tr key={rowKey(r)} onClick={onRowClick ? () => onRowClick(r) : undefined} className={`${onRowClick ? "clickable" : ""} ${rowClassName?.(r) || ""}`}>
                    {columns.map((c) => <td key={c.key} className={c.className}>{c.render(r)}</td>)}
                  </tr>
                ))}
            </tbody>
          </table>
          {!loading && rows && rows.length === 0 && (
            <EmptyState icon={empty?.icon || "search"} title={empty?.title || "No records found"} message={empty?.message} action={empty?.action} />
          )}
        </div>
      )}
      {pagination && !error && <PaginationBar {...pagination} />}
    </>
  );
}

export function PaginationBar({ total, limit, offset, onChange, noun = "records" }: Pagination) {
  const pages = Math.max(1, Math.ceil(total / limit));
  const current = Math.floor(offset / limit) + 1;
  if (total === 0) return null;
  const nums = Array.from({ length: pages }, (_, i) => i + 1).filter((p) => p === 1 || p === pages || Math.abs(p - current) <= 1);
  return (
    <div className="pagination">
      <span>Showing {offset + 1}–{Math.min(offset + limit, total)} of {total} {noun}</span>
      <div>
        <Button variant="ghost" disabled={current <= 1} onClick={() => onChange(offset - limit)}>Previous</Button>
        {nums.map((p, i) => (
          <span key={p} className="contents">
            {i > 0 && nums[i - 1] !== p - 1 && <span className="page-gap">…</span>}
            <Button variant={p === current ? "secondary" : "ghost"} aria-current={p === current ? "page" : undefined} onClick={() => onChange((p - 1) * limit)}>{p}</Button>
          </span>
        ))}
        <Button variant="ghost" disabled={current >= pages} onClick={() => onChange(offset + limit)}>Next</Button>
      </div>
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder = "Search…" }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="search-box">
      <Icon name="search" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {value && <button className="more-btn" onClick={() => onChange("")} aria-label="Clear search"><Icon name="close" size={14} /></button>}
    </div>
  );
}

export type { BadgeTone };
