'use client';

/**
 * M-49: review-and-edit before the AI writes anything.
 *
 * Previously this was a bare "Approve / Reject" pair: the admin could see the
 * tool's name but not what it was about to write, and could not correct a wrong
 * value without cancelling and re-explaining in chat. Worse, only the tools
 * flagged `destructive` paused at all — `update_product` could rewrite a price
 * with no prompt whatsoever.
 *
 * Now every write pauses, the proposed values arrive as an editable form built
 * from the tool's own JSON schema, and what runs is what the admin approved.
 *
 * M-51: tools that declare groups render as tabs, matching the manual product
 * screen. Everything else still renders as one list — tabs over four fields would
 * be ceremony.
 */

import { useState } from 'react';
import { AlertTriangle, Pencil } from 'lucide-react';
import Modal from './Modal';
import Button from '@/components/ui/Button';
import AssistantImagesField from './AssistantImagesField';
import AssistantRowsField, { type Row } from './AssistantRowsField';

export type AssistantFieldType =
  | 'text' | 'textarea' | 'number' | 'boolean' | 'select' | 'images' | 'rows';

/**
 * M-50: `value` is submitted, `label` is displayed. An ID field arrives as a list
 * of names so the admin never has to recognise a category by its primary key.
 */
export interface AssistantChoice {
  value: string;
  label: string;
}

export interface AssistantField {
  name: string;
  label: string;
  type: AssistantFieldType;
  required: boolean;
  description?: string;
  options?: AssistantChoice[];
  /** Present for `rows` — the fields of one entry. */
  columns?: AssistantField[];
}

/** M-51: a tab. Absent for tools small enough to show as one list. */
export interface AssistantGroup {
  id: string;
  label: string;
  fields: string[];
}

export interface AssistantAction {
  id: string;
  name: string;
  title: string;
  summary?: string;
  input: Record<string, unknown>;
  writes: boolean;
  destructive: boolean;
  fields: AssistantField[];
  groups?: AssistantGroup[];
}

type Values = Record<string, Record<string, unknown>>;

const inputCls =
  'w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text focus:border-brand focus:outline-none';

export default function AssistantActionModal({
  open,
  actions,
  busy = false,
  onCancel,
  onApprove,
}: {
  open: boolean;
  actions: AssistantAction[];
  busy?: boolean;
  onCancel: () => void;
  /** Edits keyed by tool_use id — the server merges them against the schema. */
  onApprove: (edits: Values) => void;
}) {
  const [values, setValues] = useState<Values>({});
  /** Active tab per action — several actions can be under review at once. */
  const [tabs, setTabs] = useState<Record<string, string>>({});

  /**
   * Seed from the AI's proposal each time the modal opens, so a previous run's
   * edits never leak into a new one.
   *
   * Done during render rather than in an effect: an effect would paint one frame
   * of the previous action's values before correcting itself, which on a review
   * screen means briefly showing the admin figures that belong to a different
   * write. React re-renders immediately on a set-during-render and commits only
   * the corrected result.
   */
  const signature = actions.map((a) => a.id).join('|');
  const [seededFor, setSeededFor] = useState<string | null>(null);

  if (open && seededFor !== signature) {
    const seeded: Values = {};
    const firstTabs: Record<string, string> = {};
    for (const action of actions) {
      seeded[action.id] = { ...action.input };
      if (action.groups?.length) firstTabs[action.id] = action.groups[0].id;
    }
    setSeededFor(signature);
    setValues(seeded);
    setTabs(firstTabs);
  }
  // Re-seed next time it opens, even if the same action comes back.
  if (!open && seededFor !== null) setSeededFor(null);

  function set(actionId: string, field: string, value: unknown) {
    setValues((current) => ({
      ...current,
      [actionId]: { ...(current[actionId] ?? {}), [field]: value },
    }));
  }

  const anyDestructive = actions.some((a) => a.destructive);

  /**
   * The assistant may open this form with placeholders when the admin stated an
   * intent without details ("create a new product") — the form is the intake
   * screen in that case, so a blank required field is expected until they type.
   * Catch it here rather than letting execute() fail server-side.
   */
  function isMissing(action: AssistantAction, field: AssistantField): boolean {
    if (!field.required || field.type === 'boolean') return false;
    const raw = values[action.id]?.[field.name];
    // A list is empty, not blank; and `variants` empty is a valid choice — the
    // detail fields become the single default variant.
    if (field.type === 'images' || field.type === 'rows') return false;
    return raw == null || String(raw).trim() === '';
  }

  const incomplete = actions.some((a) => a.fields.some((f) => isMissing(a, f)));

  /** Which tab holds a blank required field, so the admin can be sent to it. */
  function tabWithProblem(action: AssistantAction): string | undefined {
    const bad = action.fields.find((f) => isMissing(action, f))?.name;
    if (!bad) return undefined;
    return action.groups?.find((g) => g.fields.includes(bad))?.id;
  }

  function renderField(action: AssistantAction, field: AssistantField) {
    const raw = values[action.id]?.[field.name];
    const value = raw == null ? '' : String(raw);
    const missing = isMissing(action, field);
    const proposed = action.input?.[field.name];
    // Flagged so the admin can see at a glance what they changed from the
    // proposal. Lists compare structurally — `String([{…}])` is "[object Object]"
    // for every possible variant, so it would never register an edit.
    const edited =
      field.type === 'images' || field.type === 'rows'
        ? JSON.stringify(proposed ?? []) !== JSON.stringify(raw ?? [])
        : String(proposed ?? '') !== value;

    return (
      <div key={field.name}>
        <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-text">
          {field.label}
          {field.required && <span className="text-error">*</span>}
          {edited && (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-normal text-brand">
              <Pencil size={9} /> edited
            </span>
          )}
        </label>

        {field.type === 'images' ? (
          <AssistantImagesField
            value={Array.isArray(raw) ? (raw as string[]) : []}
            onChange={(next) => set(action.id, field.name, next)}
          />
        ) : field.type === 'rows' ? (
          <AssistantRowsField
            columns={field.columns ?? []}
            value={Array.isArray(raw) ? (raw as Row[]) : []}
            onChange={(next) => set(action.id, field.name, next)}
            emptyHint={field.description}
          />
        ) : field.type === 'textarea' ? (
          <textarea
            rows={3}
            value={value}
            onChange={(e) => set(action.id, field.name, e.target.value)}
            className={`${inputCls} resize-y`}
          />
        ) : field.type === 'select' ? (
          <select
            value={value}
            onChange={(e) => set(action.id, field.name, e.target.value)}
            className={missing ? `${inputCls} border-error` : inputCls}
          >
            <option value="">{(field.options ?? []).length ? '— Select —' : '— None available —'}</option>
            {(field.options ?? []).map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
            {/*
              A value the list does not contain (an ID from a read tool that fell
              outside the fetch limit) would otherwise be silently blanked by the
              select — showing it keeps the admin's approval honest.
            */}
            {value !== '' && !(field.options ?? []).some((o) => o.value === value) && (
              <option value={value}>{value} (not in list)</option>
            )}
          </select>
        ) : field.type === 'boolean' ? (
          <label className="flex items-center gap-2 py-1.5 text-sm text-text">
            <input
              type="checkbox"
              checked={raw === true || raw === 'true'}
              onChange={(e) => set(action.id, field.name, e.target.checked)}
              className="h-4 w-4 accent-brand"
            />
            {field.description ?? 'Yes'}
          </label>
        ) : (
          <input
            type={field.type === 'number' ? 'number' : 'text'}
            value={value}
            onChange={(e) => set(action.id, field.name, e.target.value)}
            className={missing ? `${inputCls} border-error` : inputCls}
          />
        )}

        {missing ? (
          <p className="mt-1 text-[11px] text-error">Required — fill this in before running.</p>
        ) : field.description && field.type !== 'boolean' && field.type !== 'rows' ? (
          <p className="mt-1 text-[11px] text-text-faint">{field.description}</p>
        ) : null}
      </div>
    );
  }

  /** Wide fields get the full row — a variants table in half a grid is unusable. */
  const WIDE = new Set<AssistantFieldType>(['textarea', 'images', 'rows']);

  function renderFields(action: AssistantAction, names?: string[]) {
    const shown = names
      ? (names.map((n) => action.fields.find((f) => f.name === n)).filter(Boolean) as AssistantField[])
      : action.fields;

    return (
      <div className="grid gap-3 sm:grid-cols-2">
        {shown.map((field) => (
          <div key={field.name} className={WIDE.has(field.type) ? 'sm:col-span-2' : undefined}>
            {renderField(action, field)}
          </div>
        ))}
      </div>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={actions.length > 1 ? `Review ${actions.length} actions` : 'Review this action'}
      description="The assistant filled in what it could. Complete or adjust anything, then run."
      size="lg"
      // Closing mid-run would leave the admin unsure whether the write happened.
      dismissable={!busy}
      footer={
        <>
          <Button type="button" size="sm" variant="outline" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            variant={anyDestructive ? 'danger' : 'primary'}
            loading={busy}
            disabled={incomplete}
            onClick={() => onApprove(values)}
          >
            {anyDestructive ? 'Run anyway' : 'Run'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {actions.map((action) => (
          <div key={action.id} className="rounded-xl border border-border p-4">
            <div className="mb-3 flex items-start gap-2">
              {action.destructive && (
                <span className="mt-0.5 shrink-0 text-error"><AlertTriangle size={16} /></span>
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-text">{action.title}</p>
                {action.summary && (
                  <p className="mt-0.5 text-xs text-text-muted">{action.summary}</p>
                )}
              </div>
            </div>

            {action.fields.length === 0 ? (
              <p className="text-xs text-text-muted">This action takes no input.</p>
            ) : action.groups?.length ? (
              <>
                {/*
                  Same tabs, same order as the manual product screen. An admin who
                  knows that form should not have to relearn this one.
                */}
                <div className="mb-4 border-b border-border">
                  <nav className="-mb-px flex gap-1">
                    {action.groups.map((group) => {
                      const active = (tabs[action.id] ?? action.groups?.[0]?.id) === group.id;
                      const problem = tabWithProblem(action) === group.id;
                      const count = group.fields.includes('variants')
                        ? (values[action.id]?.variants as unknown[] | undefined)?.length ?? 0
                        : 0;

                      return (
                        <button
                          key={group.id}
                          type="button"
                          onClick={() => setTabs((t) => ({ ...t, [action.id]: group.id }))}
                          className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
                            active ? 'border-brand text-text' : 'border-transparent text-text-muted hover:text-text'
                          }`}
                        >
                          {group.label}
                          {count > 0 && (
                            <span className="ml-1.5 rounded-full bg-surface-alt px-1.5 py-0.5 text-[10px] text-text-muted">
                              {count}
                            </span>
                          )}
                          {/* A blank required field on a hidden tab is otherwise
                              invisible: Run is disabled with nothing to explain it. */}
                          {problem && !active && <span className="ml-1 text-error">•</span>}
                        </button>
                      );
                    })}
                  </nav>
                </div>

                {renderFields(
                  action,
                  action.groups.find((g) => g.id === (tabs[action.id] ?? action.groups?.[0]?.id))?.fields,
                )}
              </>
            ) : (
              renderFields(action)
            )}
          </div>
        ))}
      </div>
    </Modal>
  );
}
