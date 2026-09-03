/**
 * M-49: turn a tool's JSON schema into a form the admin can review and edit
 * before the write runs.
 *
 * Derived from `definition.input_schema` rather than hand-written per tool. A
 * second, hand-maintained list of fields would drift from the schema the model
 * actually fills in, and the drift would show up as a field the admin cannot see
 * but the tool still writes — the worst possible failure for a review screen.
 *
 * Pure: no I/O, no Anthropic types at runtime, so the rules are testable.
 */

export type FormFieldType =
  | 'text' | 'textarea' | 'number' | 'boolean' | 'select'
  /** M-51: a list of image URLs, rendered as a gallery the admin can upload into. */
  | 'images'
  /** M-51: a list of objects, rendered as an editable table. */
  | 'rows';

/**
 * M-50: `value` is what the tool receives, `label` is what the admin reads. For a
 * plain enum the two are the same string; for an ID field they differ — that
 * split is the whole reason the shape is a pair rather than a bare string.
 */
export interface FormChoice {
  value: string;
  label: string;
}

export interface FormField {
  name: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  description?: string;
  /** Present for `select`. */
  options?: FormChoice[];
  /** Present for `rows` — the columns of one entry in the list. */
  columns?: FormField[];
}

/**
 * M-51: a tab.
 *
 * The product tools now carry ~18 fields, which as one flat list is the same
 * unreadable scroll the manual form abandoned. Tabs are declared per tool rather
 * than inferred, because "which fields belong together" is an editorial judgement
 * the JSON schema does not hold.
 */
export interface FormGroup {
  id: string;
  label: string;
  fields: string[];
}

/** What the modal renders: tabs when a tool declares them, one flat list otherwise. */
export interface FormLayout {
  fields: FormField[];
  groups: FormGroup[];
}

/**
 * M-50: everything the schema alone cannot know — which fields are really ID
 * references, what to call them, and what to offer as choices.
 */
export interface FormExtras {
  /** Field name → selectable choices. Turns the field into a `select`. */
  options?: Record<string, FormChoice[]>;
  /** Fields to leave out entirely (an ID field's free-text alias). */
  hidden?: string[];
  /** Fields required by the tool beyond the schema's own `required` list. */
  required?: string[];
  /** Label overrides — the schema's `id` is a "Product" to the admin. */
  labels?: Record<string, string>;
  /** M-51: tabs. Omit for the single-list layout every other tool uses. */
  groups?: FormGroup[];
}

interface JsonSchemaProperty {
  type?: string;
  description?: string;
  enum?: unknown[];
  items?: JsonSchemaProperty;
  properties?: Record<string, JsonSchemaProperty>;
  required?: string[];
}

interface JsonSchema {
  properties?: Record<string, JsonSchemaProperty>;
  required?: string[];
}

/** "specialPrice" → "Special price"; "categoryId" → "Category id". */
export function humanise(name: string): string {
  const spaced = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Long free text gets a textarea — a description in a one-line input is unusable. */
const TEXTAREA_FIELDS = new Set(['description', 'content', 'body', 'subtitle', 'note', 'reason']);

function fieldType(name: string, property: JsonSchemaProperty): FormFieldType {
  if (Array.isArray(property.enum) && property.enum.length > 0) return 'select';
  // M-51: arrays split by what they hold — URLs get a gallery, objects a table.
  if (property.type === 'array') {
    return property.items?.type === 'object' ? 'rows' : 'images';
  }
  if (property.type === 'number' || property.type === 'integer') return 'number';
  if (property.type === 'boolean') return 'boolean';
  if (TEXTAREA_FIELDS.has(name)) return 'textarea';
  return 'text';
}

/** The columns of one entry in a `rows` field, derived from `items`. */
function toColumns(property: JsonSchemaProperty): FormField[] | undefined {
  const item = property.items;
  if (property.type !== 'array' || item?.type !== 'object') return undefined;
  const required = new Set(item.required ?? []);

  return Object.entries(item.properties ?? {}).map(([name, sub]) => ({
    name,
    label: humanise(name),
    type: fieldType(name, sub),
    required: required.has(name),
    description: sub.description,
  }));
}

export function toFormFields(schema: unknown, extras: FormExtras = {}): FormField[] {
  const parsed = (schema ?? {}) as JsonSchema;
  const properties = parsed.properties ?? {};
  const required = new Set([...(parsed.required ?? []), ...(extras.required ?? [])]);
  const hidden = new Set(extras.hidden ?? []);
  const lookups = extras.options ?? {};
  const labels = extras.labels ?? {};

  return Object.entries(properties)
    .filter(([name]) => !hidden.has(name))
    .map(([name, property]) => {
      // A lookup wins over the schema's own type: `categoryId` is declared
      // `number`, but the admin must never be asked to type one.
      const choices = lookups[name]
        ?? (Array.isArray(property.enum)
          ? property.enum.map((v) => ({ value: String(v), label: String(v) }))
          : undefined);

      return {
        name,
        label: labels[name] ?? humanise(name),
        type: choices ? ('select' as const) : fieldType(name, property),
        required: required.has(name),
        description: property.description,
        options: choices,
        columns: toColumns(property),
      };
    });
}

/**
 * Fields plus the tabs they sit in.
 *
 * A field the groups forgot lands in the first tab rather than vanishing: a tool
 * that gains a property must not silently drop it from the review screen, which
 * would let a value be written that the admin never saw.
 */
export function toFormLayout(schema: unknown, extras: FormExtras = {}): FormLayout {
  const fields = toFormFields(schema, extras);
  const declared = extras.groups ?? [];
  if (declared.length === 0) return { fields, groups: [] };

  const present = new Set(fields.map((f) => f.name));
  const groups = declared.map((group) => ({
    ...group,
    fields: group.fields.filter((name) => present.has(name)),
  }));

  const grouped = new Set(groups.flatMap((g) => g.fields));
  const orphans = fields.map((f) => f.name).filter((name) => !grouped.has(name));
  if (orphans.length > 0) groups[0] = { ...groups[0], fields: [...groups[0].fields, ...orphans] };

  // A tab with nothing in it is a dead end for the admin.
  return { fields, groups: groups.filter((g) => g.fields.length > 0) };
}

/**
 * Combine the AI's proposed input with the admin's edits.
 *
 * Rules, in order of why they matter:
 *  - Only keys the schema declares survive. The edited payload arrives from the
 *    browser, so treating it as authoritative would let anyone POST arbitrary
 *    fields into a tool's execute().
 *  - Numbers and booleans are coerced from the strings an HTML form produces.
 *  - An empty string means "clear this", not "0" — a blank optional number must
 *    not silently become zero.
 *  - Anything the admin did not touch keeps the AI's value.
 */
export function mergeToolInput(
  schema: unknown,
  proposed: unknown,
  edits: unknown,
): Record<string, unknown> {
  const parsed = (schema ?? {}) as JsonSchema;
  const properties = parsed.properties ?? {};
  const base = (proposed ?? {}) as Record<string, unknown>;
  const patch = (edits ?? {}) as Record<string, unknown>;

  const result: Record<string, unknown> = {};

  for (const [name, property] of Object.entries(properties)) {
    const edited = Object.prototype.hasOwnProperty.call(patch, name);
    const raw = edited ? patch[name] : base[name];

    if (raw === undefined || raw === null) continue;

    if (property.type === 'number' || property.type === 'integer') {
      if (raw === '') continue; // blank optional number stays absent, not 0
      const value = Number(raw);
      if (Number.isFinite(value)) result[name] = value;
      continue;
    }

    if (property.type === 'boolean') {
      result[name] = raw === true || raw === 'true' || raw === 'on';
      continue;
    }

    if (typeof raw === 'string') {
      // An emptied text field is a deliberate clear only when the admin did it;
      // an empty string the AI never set is just noise.
      if (raw === '' && !edited) continue;
      result[name] = raw;
      continue;
    }

    result[name] = raw;
  }

  return result;
}

/**
 * Did the admin actually change anything? Recorded in the audit log so a review
 * that rubber-stamped the AI is distinguishable from one that corrected it.
 */
export function diffKeys(
  proposed: Record<string, unknown>,
  finalInput: Record<string, unknown>,
): string[] {
  const keys = new Set([...Object.keys(proposed ?? {}), ...Object.keys(finalInput ?? {})]);
  return [...keys].filter((key) => {
    const before = proposed?.[key];
    const after = finalInput?.[key];
    if (before === after) return false;
    // Loose compare: the form returns "450000" where the AI sent 450000.
    return String(before ?? '') !== String(after ?? '');
  });
}
