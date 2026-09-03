import { describe, it, expect } from 'vitest';
import {
  DEFAULT_VARIANT_NAME, assertVariantsSellable, baseVariantFrom, isBaseEmpty,
  resolveVariants, slugify, toVariantPayload,
} from '@/modules/assistant/assistant.product';
import { toFormLayout } from '@/modules/assistant/assistant.form';
import { TOOL_GROUPS } from '@/modules/assistant/assistant.layout';
import { ADMIN_TOOLS } from '@/modules/assistant/assistant.tools';

describe('toVariantPayload', () => {
  it('coerces the strings the review form produces', () => {
    const payload = toVariantPayload({ name: 'Large', price: '450000', stock: '3' });
    expect(payload.price).toBe(450000);
    expect(payload.stock).toBe(3);
  });

  it('names an unnamed variant Standard', () => {
    expect(toVariantPayload({ price: 1 }).name).toBe(DEFAULT_VARIANT_NAME);
    expect(toVariantPayload({ name: '   ', price: 1 }).name).toBe(DEFAULT_VARIANT_NAME);
  });

  it('nulls blank optionals rather than writing zero', () => {
    // 0₫ is a real special price; a blank field is not one.
    const payload = toVariantPayload({ price: 100, specialPrice: '', weightGram: '' });
    expect(payload.specialPrice).toBeNull();
    expect(payload.weightGram).toBeNull();
  });

  it('drops non-string entries from images', () => {
    const payload = toVariantPayload({ price: 1, images: ['/a.png', '', null, 7] });
    expect(payload.images).toEqual(['/a.png']);
  });

  it('carries an id through so an update targets the right variant', () => {
    expect(toVariantPayload({ id: 4, price: 1 }).id).toBe(4);
    expect(toVariantPayload({ price: 1 }).id).toBeUndefined();
  });
});

describe('resolveVariants', () => {
  it('turns the detail fields into one Standard variant', () => {
    // The rule that lets an admin create a product without thinking about variants.
    const payloads = resolveVariants({ price: 450000, stock: 2 }, []);
    expect(payloads).toHaveLength(1);
    expect(payloads[0].name).toBe(DEFAULT_VARIANT_NAME);
    expect(payloads[0].price).toBe(450000);
  });

  it('lets a declared list win outright', () => {
    // A leftover Standard sitting beside real variants would be purchasable.
    const payloads = resolveVariants({ price: 1 }, [
      { name: 'Small', price: 300000 },
      { name: 'Large', price: 500000 },
    ]);
    expect(payloads.map((p) => p.name)).toEqual(['Small', 'Large']);
  });

  it('treats a non-array as no variants at all', () => {
    expect(resolveVariants({ price: 5 }, undefined)).toHaveLength(1);
    expect(resolveVariants({ price: 5 }, 'nope')).toHaveLength(1);
  });
});

describe('assertVariantsSellable', () => {
  it('rejects a product nobody could buy', () => {
    // The failure this exists to prevent: a row in the catalogue with no price.
    expect(() => assertVariantsSellable(resolveVariants({}, []))).toThrow(/price greater than 0/);
  });

  it('rejects a special price at or above the price', () => {
    expect(() => assertVariantsSellable(resolveVariants({ price: 100, specialPrice: 100 }, [])))
      .toThrow(/lower than the price/);
  });

  it('rejects duplicate variant names', () => {
    const payloads = resolveVariants({}, [
      { name: 'Large', price: 1 },
      { name: 'large', price: 2 },
    ]);
    expect(() => assertVariantsSellable(payloads)).toThrow(/unique/);
  });

  it('passes a normal product', () => {
    expect(() => assertVariantsSellable(resolveVariants({ price: 450000, specialPrice: 400000 }, [])))
      .not.toThrow();
  });
});

describe('isBaseEmpty', () => {
  it('is true when the admin touched no detail field', () => {
    // Guards the rename case: updating only a name must not blank a price.
    expect(isBaseEmpty(baseVariantFrom({ name: 'New name' }))).toBe(true);
  });

  it('is false as soon as one is set', () => {
    expect(isBaseEmpty(baseVariantFrom({ price: 1 }))).toBe(false);
    expect(isBaseEmpty(baseVariantFrom({ stock: 0 }))).toBe(false);
    expect(isBaseEmpty(baseVariantFrom({ images: ['/a.png'] }))).toBe(false);
  });
});

describe('slugify', () => {
  it('matches what the manual form generates', () => {
    expect(slugify('Jade Tiger')).toBe('jade-tiger');
    expect(slugify('  Tiny Dragon!  ')).toBe('tiny-dragon');
  });
});

describe('product form layout', () => {
  const layout = toFormLayout(ADMIN_TOOLS.create_product.definition.input_schema, {
    groups: TOOL_GROUPS.create_product,
  });
  const byName = Object.fromEntries(layout.fields.map((f) => [f.name, f]));

  it('renders the same three tabs as the manual screen', () => {
    expect(layout.groups.map((g) => g.label)).toEqual(['Basic information', 'Details', 'Variants']);
  });

  it('places every field in exactly one tab', () => {
    // A field in no tab is a value written without ever being shown.
    const placed = layout.groups.flatMap((g) => g.fields);
    expect([...placed].sort()).toEqual(layout.fields.map((f) => f.name).sort());
    expect(new Set(placed).size).toBe(placed.length);
  });

  it('covers price and variants, not just the parent product', () => {
    expect(byName.price).toBeDefined();
    expect(byName.variants).toBeDefined();
  });

  it('renders images as a gallery and variants as a table', () => {
    expect(byName.images.type).toBe('images');
    expect(byName.variants.type).toBe('rows');
  });

  it('derives the variant columns from the schema', () => {
    const columns = byName.variants.columns?.map((c) => c.name) ?? [];
    expect(columns).toContain('price');
    expect(columns).toContain('stock');
    // Nested arrays keep working one level down.
    expect(byName.variants.columns?.find((c) => c.name === 'images')?.type).toBe('images');
  });

  it('keeps the update form on the same tabs, product picker first', () => {
    const update = toFormLayout(ADMIN_TOOLS.update_product.definition.input_schema, {
      groups: TOOL_GROUPS.update_product,
    });
    expect(update.groups[0].fields[0]).toBe('id');
    expect(update.groups.map((g) => g.id)).toEqual(['basic', 'details', 'variants']);
  });

  it('leaves tools without groups as one flat list', () => {
    const flat = toFormLayout(ADMIN_TOOLS.create_discount.definition.input_schema);
    expect(flat.groups).toEqual([]);
    expect(flat.fields.length).toBeGreaterThan(0);
  });

  it('rescues a field the groups forgot instead of hiding it', () => {
    const rescued = toFormLayout(ADMIN_TOOLS.create_product.definition.input_schema, {
      groups: [{ id: 'basic', label: 'Basic', fields: ['name'] }],
    });
    expect(rescued.groups[0].fields).toContain('price');
    expect(rescued.groups[0].fields).toContain('variants');
  });

  it('drops a tab left empty after filtering', () => {
    const trimmed = toFormLayout({ type: 'object', properties: { name: { type: 'string' } } }, {
      groups: [
        { id: 'a', label: 'A', fields: ['name'] },
        { id: 'b', label: 'B', fields: ['nothing'] },
      ],
    });
    expect(trimmed.groups.map((g) => g.id)).toEqual(['a']);
  });
});
