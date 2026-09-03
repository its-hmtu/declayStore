/**
 * M-50: ID fields become name pickers.
 *
 * The review form was schema-derived, so a field typed `number` and named
 * `categoryId` rendered as a numeric input. Nobody knows that category 7 is
 * "Dragon Figures" — the admin was being asked to review an ID they could not
 * read, which defeats the point of a review screen.
 *
 * Here each ID field on a write tool is mapped to a source of {id, label} pairs.
 * The form shows the label and submits the ID, so nothing downstream changes:
 * `execute()` still receives the numeric ID it always did.
 *
 * Kept separate from `assistant.form.ts` because this half does I/O — the form
 * derivation stays pure and testable, and this half is what needs mocking.
 */

import ProductService from '@/modules/product/product.service';
import CategoryService from '@/modules/category/category.service';
import ArticleService from '@/modules/article/article.service';
import OrderService from '@/modules/order/order.service';

export type LookupKind = 'category' | 'product' | 'order' | 'article';

export interface LookupChoice {
  value: string;
  label: string;
}

export interface LookupSpec {
  /** The schema field that holds the ID and is submitted to `execute()`. */
  field: string;
  kind: LookupKind;
  /**
   * A sibling free-text field the model uses because it cannot know IDs
   * (e.g. `categoryName`). Resolved into `field` and hidden from the form —
   * showing both would let the admin set two conflicting values.
   */
  from?: string;
  /** Overrides `humanise(field)`, which would render `id` as "Id". */
  label?: string;
  /**
   * Required for the write to succeed even when the JSON schema does not say so
   * (create_product accepts categoryId OR categoryName, so neither is `required`,
   * yet execute() rejects the call when both are missing).
   */
  required?: boolean;
}

/** Only write tools matter — reads never reach the review form. */
export const TOOL_LOOKUPS: Record<string, LookupSpec[]> = {
  create_product: [
    { field: 'categoryId', kind: 'category', from: 'categoryName', label: 'Category', required: true },
  ],
  update_product: [
    { field: 'id', kind: 'product', label: 'Product', required: true },
    { field: 'categoryId', kind: 'category', label: 'Category' },
  ],
  update_order_status: [
    { field: 'orderId', kind: 'order', label: 'Order', required: true },
  ],
  publish_article: [
    { field: 'id', kind: 'article', label: 'Article', required: true },
  ],
  delete_product: [
    { field: 'id', kind: 'product', label: 'Product', required: true },
  ],
};

const products = new ProductService();
const categories = new CategoryService();
const articles = new ArticleService();
const orders = new OrderService();

const money = new Intl.NumberFormat('vi-VN');

/**
 * Caps exist because these lists are rendered as a <select>. A store with 5000
 * products would ship a megabyte of options into a modal; at that size the right
 * answer is a search field, not a longer dropdown.
 */
const LIMIT = { product: 200, order: 50, article: 100 } as const;

async function fetchChoices(kind: LookupKind): Promise<LookupChoice[]> {
  switch (kind) {
    case 'category': {
      const rows = await categories.listAll();
      return rows.map((c) => ({ value: String(c.id), label: c.name }));
    }
    case 'product': {
      const { rows } = await products.list({ limit: LIMIT.product, page: 1, includeInactive: true });
      return rows.map((p) => ({ value: String(p.id), label: `${p.name} (#${p.id})` }));
    }
    case 'order': {
      const { rows } = await orders.listAll(1, LIMIT.order);
      return rows.map((o) => ({
        value: String(o.id),
        label: `#${o.id} · ${o.status} · ${money.format(Number(o.totalAmount ?? 0))}₫`,
      }));
    }
    case 'article': {
      const rows = await articles.listAll(LIMIT.article, 0);
      return rows.map((a) => ({
        value: String(a.id),
        label: `${a.title}${a.isPublished ? '' : ' (draft)'}`,
      }));
    }
  }
}

/**
 * Per-turn cache. Two tool uses in one turn (delete two products) would
 * otherwise each hit the database for the same list.
 */
export function createLookupLoader(): (kind: LookupKind) => Promise<LookupChoice[]> {
  const cache = new Map<LookupKind, Promise<LookupChoice[]>>();
  return (kind) => {
    let hit = cache.get(kind);
    if (!hit) {
      // Failing to load a list must not fail the whole turn — an empty dropdown
      // with the raw value still visible beats no review screen at all.
      hit = fetchChoices(kind).catch(() => []);
      cache.set(kind, hit);
    }
    return hit;
  };
}

export interface ResolvedLookups {
  /** Input with `from` fields folded into their ID field. */
  input: Record<string, unknown>;
  /** Choices keyed by field name, for `toFormFields`. */
  options: Record<string, LookupChoice[]>;
  /** `from` fields, hidden now that their value lives in the ID field. */
  hidden: string[];
  /** Fields the tool needs even though the JSON schema does not mark them. */
  required: string[];
  /** Human labels for ID fields, e.g. `id` → "Product". */
  labels: Record<string, string>;
}

/** Case-insensitive so "dragon figures" matches "Dragon Figures". */
function matchByLabel(choices: LookupChoice[], name: string): LookupChoice | undefined {
  const needle = name.trim().toLowerCase();
  if (!needle) return undefined;
  return (
    choices.find((c) => c.label.toLowerCase() === needle) ??
    choices.find((c) => c.label.toLowerCase().startsWith(needle))
  );
}

/**
 * Builds everything the review form needs to show names where the tool wants IDs.
 *
 * Also normalises the AI's proposal: when the model supplied `categoryName`, the
 * matching ID is filled in so the dropdown opens on the right option instead of
 * blank. An unresolvable name is left for the admin to pick rather than guessed.
 */
export async function resolveLookups(
  toolName: string,
  input: unknown,
  load: (kind: LookupKind) => Promise<LookupChoice[]>,
): Promise<ResolvedLookups> {
  const base = { ...((input ?? {}) as Record<string, unknown>) };
  const specs = TOOL_LOOKUPS[toolName] ?? [];

  const resolved: ResolvedLookups = {
    input: base,
    options: {},
    hidden: [],
    required: [],
    labels: {},
  };

  for (const spec of specs) {
    const choices = await load(spec.kind);
    resolved.options[spec.field] = choices;
    if (spec.label) resolved.labels[spec.field] = spec.label;
    if (spec.required) resolved.required.push(spec.field);

    if (spec.from) {
      resolved.hidden.push(spec.from);
      const alias = base[spec.from];
      if (base[spec.field] == null && typeof alias === 'string') {
        const hit = matchByLabel(choices, alias);
        if (hit) base[spec.field] = Number(hit.value);
      }
      // The alias never reaches execute(): the ID field is authoritative once
      // the admin has seen and approved it.
      delete base[spec.from];
    }
  }

  return resolved;
}
