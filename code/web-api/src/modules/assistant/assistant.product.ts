/**
 * M-51: the product write the assistant performs, in one shape.
 *
 * The manual admin screen (`ProductFormPage`) has three tabs — Basic, Details,
 * Variants — and the Details tab doubles as a default variant: declare no
 * variants and price/stock/parcel are saved as one named "Standard". The
 * assistant's `create_product` had none of that. It wrote a parent row and
 * stopped, so every product the AI created was un-buyable until an admin opened
 * it again and added a variant by hand.
 *
 * This mirrors `web-fe/lib/product-variant-draft.ts` deliberately. Two copies of
 * a rule is a real cost, but the alternative — the API importing from the Next
 * app — is worse, and the rule is small enough to pin down with tests on both
 * sides. What must not drift is the fallback: a product with no purchasable
 * variant is a product the storefront cannot sell.
 */

import { httpError } from '@/utils/http-error';

export const DEFAULT_VARIANT_NAME = 'Standard';

/** The Details-tab fields, which are also a variant's fields. */
export interface VariantInput {
  name?: unknown;
  price?: unknown;
  specialPrice?: unknown;
  stock?: unknown;
  costPrice?: unknown;
  weightGram?: unknown;
  lengthCm?: unknown;
  widthCm?: unknown;
  heightCm?: unknown;
  images?: unknown;
  /** Present when updating an existing variant. */
  id?: unknown;
}

export interface VariantPayload {
  id?: number;
  name: string;
  price: number;
  specialPrice: number | null;
  stock: number;
  costPrice: number | null;
  weightGram: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  images: string[];
}

/** '' and null mean "not set" — never 0, which is a real price. */
function num(value: unknown): number | undefined {
  if (value == null || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function urls(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string' && v.trim() !== '');
}

export function toVariantPayload(raw: VariantInput): VariantPayload {
  const id = num(raw.id);
  return {
    ...(id != null ? { id } : {}),
    name: String(raw.name ?? '').trim() || DEFAULT_VARIANT_NAME,
    price: num(raw.price) ?? 0,
    // null clears the field on update; undefined would silently keep the old value.
    specialPrice: num(raw.specialPrice) ?? null,
    stock: num(raw.stock) ?? 0,
    costPrice: num(raw.costPrice) ?? null,
    weightGram: num(raw.weightGram) ?? null,
    lengthCm: num(raw.lengthCm) ?? null,
    widthCm: num(raw.widthCm) ?? null,
    heightCm: num(raw.heightCm) ?? null,
    images: urls(raw.images),
  };
}

/**
 * Which variants to write. A declared list wins outright — otherwise a leftover
 * "Standard" would sit alongside the real variants and be purchasable.
 */
export function resolveVariants(base: VariantInput, declared: unknown): VariantPayload[] {
  const list = Array.isArray(declared) ? (declared as VariantInput[]) : [];
  if (list.length > 0) return list.map(toVariantPayload);
  return [toVariantPayload(base)];
}

/**
 * Rejects what the storefront cannot sell, with the same rules the manual form
 * enforces. Thrown rather than returned: by the time this runs the admin has
 * already approved the values, so there is no form left to annotate.
 */
export function assertVariantsSellable(payloads: VariantPayload[]): void {
  for (const [index, variant] of payloads.entries()) {
    const label = variant.name || `Variant ${index + 1}`;
    if (!(variant.price > 0)) {
      throw httpError(400, `"${label}" needs a price greater than 0 — a product with no price cannot be sold.`);
    }
    if (variant.specialPrice != null && variant.specialPrice >= variant.price) {
      throw httpError(400, `"${label}": special price must be lower than the price.`);
    }
  }

  const names = payloads.map((v) => v.name.trim().toLowerCase());
  if (new Set(names).size !== names.length) {
    // Duplicates make the storefront's variant picker ambiguous.
    throw httpError(400, 'Variant names must be unique.');
  }
}

/** `name` → `name-here`, matching the manual form's auto-slug. */
export function slugify(value: string): string {
  return value.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
}

/** The Details-tab subset of a tool input, as a variant. */
export function baseVariantFrom(input: Record<string, unknown>): VariantInput {
  return {
    price: input.price,
    specialPrice: input.specialPrice,
    stock: input.stock,
    costPrice: input.costPrice,
    weightGram: input.weightGram,
    lengthCm: input.lengthCm,
    widthCm: input.widthCm,
    heightCm: input.heightCm,
    images: input.images,
  };
}

/** True when the admin left every Details field untouched. */
export function isBaseEmpty(base: VariantInput): boolean {
  return (
    num(base.price) == null &&
    num(base.specialPrice) == null &&
    num(base.costPrice) == null &&
    num(base.weightGram) == null &&
    num(base.lengthCm) == null &&
    num(base.widthCm) == null &&
    num(base.heightCm) == null &&
    urls(base.images).length === 0 &&
    num(base.stock) == null
  );
}
