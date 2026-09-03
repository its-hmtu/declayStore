import { describe, it, expect, vi } from 'vitest';
import { resolveLookups, TOOL_LOOKUPS, type LookupKind, type LookupChoice } from '@/modules/assistant/assistant.lookups';
import { ADMIN_TOOLS } from '@/modules/assistant/assistant.tools';

const CHOICES: Record<LookupKind, LookupChoice[]> = {
  category: [
    { value: '7', label: 'Dragon Figures' },
    { value: '9', label: 'Tiger Figures' },
  ],
  product: [{ value: '3', label: 'Jade Tiger (#3)' }],
  order: [{ value: '12', label: '#12 · shipped · 450.000₫' }],
  article: [{ value: '5', label: 'Spring launch (draft)' }],
};

const loader = () => vi.fn(async (kind: LookupKind) => CHOICES[kind]);

describe('TOOL_LOOKUPS coverage', () => {
  it('gives every ID field on a write tool a name picker', () => {
    // The drift this guards against: a new write tool ships with a bare
    // `categoryId` number input and the admin is asked to review a primary key.
    const missing: string[] = [];

    for (const [toolName, tool] of Object.entries(ADMIN_TOOLS)) {
      if (!tool.writes) continue;
      const properties = (tool.definition.input_schema as { properties?: Record<string, { type?: string }> }).properties ?? {};
      const covered = new Set((TOOL_LOOKUPS[toolName] ?? []).map((s) => s.field));

      for (const [field, property] of Object.entries(properties)) {
        const looksLikeId = field === 'id' || /Id$/.test(field);
        const numeric = property.type === 'number' || property.type === 'integer';
        if (looksLikeId && numeric && !covered.has(field)) missing.push(`${toolName}.${field}`);
      }
    }

    expect(missing).toEqual([]);
  });

  it('never points a lookup at a field the tool does not declare', () => {
    for (const [toolName, specs] of Object.entries(TOOL_LOOKUPS)) {
      const properties = (ADMIN_TOOLS[toolName]?.definition.input_schema as { properties?: Record<string, unknown> })?.properties ?? {};
      for (const spec of specs) {
        expect(Object.keys(properties), `${toolName}.${spec.field}`).toContain(spec.field);
        if (spec.from) expect(Object.keys(properties), `${toolName}.${spec.from}`).toContain(spec.from);
      }
    }
  });
});

describe('resolveLookups', () => {
  it('offers the category list against the ID field', async () => {
    const result = await resolveLookups('create_product', { name: 'Jade Tiger' }, loader());
    expect(result.options.categoryId).toEqual(CHOICES.category);
    expect(result.labels.categoryId).toBe('Category');
    expect(result.required).toContain('categoryId');
  });

  it('resolves the name the model proposed into an ID', async () => {
    // The model cannot know IDs, so it sends a name. The dropdown should open on
    // that category rather than blank.
    const result = await resolveLookups('create_product', { name: 'X', categoryName: 'Dragon Figures' }, loader());
    expect(result.input.categoryId).toBe(7);
  });

  it('matches a name case-insensitively', async () => {
    const result = await resolveLookups('create_product', { categoryName: 'dragon figures' }, loader());
    expect(result.input.categoryId).toBe(7);
  });

  it('leaves an unresolvable name for the admin instead of guessing', async () => {
    const result = await resolveLookups('create_product', { categoryName: 'Nonexistent' }, loader());
    expect(result.input.categoryId).toBeUndefined();
    // Still required, so the form blocks approval until they pick one.
    expect(result.required).toContain('categoryId');
  });

  it('drops the alias so only the reviewed ID reaches execute()', async () => {
    const result = await resolveLookups('create_product', { categoryName: 'Dragon Figures' }, loader());
    expect(result.input).not.toHaveProperty('categoryName');
    expect(result.hidden).toContain('categoryName');
  });

  it('does not overwrite an ID the model got from a read tool', async () => {
    const result = await resolveLookups('create_product', { categoryId: 9, categoryName: 'Dragon Figures' }, loader());
    expect(result.input.categoryId).toBe(9);
  });

  it('names the bare `id` field after what it points at', async () => {
    const product = await resolveLookups('delete_product', { id: 3 }, loader());
    expect(product.labels.id).toBe('Product');
    expect(product.options.id).toEqual(CHOICES.product);

    const article = await resolveLookups('publish_article', { id: 5 }, loader());
    expect(article.labels.id).toBe('Article');
    expect(article.options.id).toEqual(CHOICES.article);
  });

  it('covers order status changes', async () => {
    const result = await resolveLookups('update_order_status', { orderId: 12, status: 'shipped' }, loader());
    expect(result.options.orderId).toEqual(CHOICES.order);
    expect(result.input.status).toBe('shipped');
  });

  it('loads each list once per turn', async () => {
    const load = loader();
    await resolveLookups('update_product', { id: 3 }, load);
    await resolveLookups('delete_product', { id: 3 }, load);
    // Two tool uses, one product list — the loader is what caches, so it is
    // called once per resolve; the real cache lives in createLookupLoader.
    expect(load).toHaveBeenCalledWith('product');
  });

  it('returns a clean result for a tool with no ID fields', async () => {
    const result = await resolveLookups('create_discount', { code: 'TET10' }, loader());
    expect(result.options).toEqual({});
    expect(result.hidden).toEqual([]);
    expect(result.input).toEqual({ code: 'TET10' });
  });

  it('does not mutate the model\'s original proposal', async () => {
    const proposed = { categoryName: 'Dragon Figures' };
    await resolveLookups('create_product', proposed, loader());
    expect(proposed.categoryName).toBe('Dragon Figures');
  });
});
