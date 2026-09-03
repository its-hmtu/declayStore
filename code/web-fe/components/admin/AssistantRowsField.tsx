'use client';

/**
 * M-51: the variants table inside the assistant's review form.
 *
 * The manual product screen opens a child modal to edit a variant. That is fine
 * on a page; inside the review modal it would be a modal within a modal, and
 * nested dialogs reliably break focus trapping and swallow Escape — the admin
 * would press it to dismiss the variant editor and lose the whole pending action
 * instead. So a row expands in place: the summary stays visible, and there is
 * only ever one dialog on screen.
 *
 * Columns are schema-derived like every other field, so a variant property added
 * to the tool shows up here without a change to this file.
 */

import { useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import type { AssistantField } from './AssistantActionModal';
import AssistantImagesField from './AssistantImagesField';

export type Row = Record<string, unknown>;

const inputCls =
  'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text focus:border-brand focus:outline-none';

/** Shown collapsed, so it must read as an answer to "which variant is this?". */
const SUMMARY = ['name', 'price', 'stock'];

export default function AssistantRowsField({
  columns,
  value,
  onChange,
  emptyHint,
}: {
  columns: AssistantField[];
  value: Row[];
  onChange: (next: Row[]) => void;
  emptyHint?: string;
}) {
  const [open, setOpen] = useState<number | null>(null);

  /**
   * `id` stays in the row — it is what tells the server to update rather than
   * insert — but it is never shown. A primary key in an editable box invites the
   * admin to retype it and repoint the write at another variant.
   */
  const editable = columns.filter((c) => c.name !== 'id');

  function patch(index: number, key: string, next: unknown) {
    onChange(value.map((row, i) => (i === index ? { ...row, [key]: next } : row)));
  }

  function add() {
    onChange([...value, {}]);
    setOpen(value.length);
  }

  function remove(index: number) {
    onChange(value.filter((_, i) => i !== index));
    setOpen(null);
  }

  function renderCell(index: number, row: Row, column: AssistantField) {
    const raw = row[column.name];

    if (column.type === 'images') {
      return (
        <AssistantImagesField
          size="sm"
          value={Array.isArray(raw) ? (raw as string[]) : []}
          onChange={(next) => patch(index, column.name, next)}
        />
      );
    }

    if (column.type === 'boolean') {
      return (
        <input
          type="checkbox"
          checked={raw === true || raw === 'true'}
          onChange={(e) => patch(index, column.name, e.target.checked)}
          className="h-4 w-4 accent-brand"
        />
      );
    }

    return (
      <input
        type={column.type === 'number' ? 'number' : 'text'}
        value={raw == null ? '' : String(raw)}
        onChange={(e) => patch(index, column.name, e.target.value)}
        className={inputCls}
      />
    );
  }

  return (
    <div className="rounded-xl border border-border">
      {value.length === 0 ? (
        <p className="px-4 py-8 text-center text-xs text-text-muted">{emptyHint ?? 'Nothing here yet.'}</p>
      ) : (
        <ul className="divide-y divide-border">
          {value.map((row, index) => {
            const expanded = open === index;
            const title = String(row.name ?? '').trim() || `Variant ${index + 1}`;

            return (
              <li key={index}>
                <div className="flex items-center gap-2 px-3 py-2">
                  <button
                    type="button"
                    onClick={() => setOpen(expanded ? null : index)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    aria-expanded={expanded}
                  >
                    {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    <span className="truncate text-sm font-medium text-text">{title}</span>
                    <span className="ml-auto shrink-0 text-xs text-text-muted">
                      {SUMMARY.slice(1)
                        .map((key) => (row[key] == null || row[key] === '' ? '—' : String(row[key])))
                        .join(' · ')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(index)}
                    className="p-1 text-text-muted hover:text-error"
                    aria-label={`Remove ${title}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                {expanded && (
                  <div className="grid gap-3 border-t border-border bg-surface-alt px-3 py-3 sm:grid-cols-3">
                    {editable.map((column) => (
                      <div key={column.name} className={column.type === 'images' ? 'sm:col-span-3' : undefined}>
                        <label className="mb-1 block text-xs font-medium text-text">
                          {column.label}
                          {column.required && <span className="text-error"> *</span>}
                        </label>
                        {renderCell(index, row, column)}
                      </div>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <button
        type="button"
        onClick={add}
        className="flex w-full items-center justify-center gap-1.5 border-t border-border py-2 text-xs font-medium text-brand hover:bg-surface-alt"
      >
        <Plus size={13} /> Add variant
      </button>
    </div>
  );
}
