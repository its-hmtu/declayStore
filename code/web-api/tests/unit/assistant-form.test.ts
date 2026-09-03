import { describe, it, expect } from 'vitest';
import { toFormFields, mergeToolInput, diffKeys, humanise } from '@/modules/assistant/assistant.form';
import { ADMIN_TOOLS } from '@/modules/assistant/assistant.tools';

const schema = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Product name' },
    description: { type: 'string' },
    price: { type: 'number' },
    stock: { type: 'integer' },
    isActive: { type: 'boolean' },
    status: { type: 'string', enum: ['paid', 'shipped'] },
  },
  required: ['name', 'price'],
};

describe('write gating', () => {
  it('marks every data-changing tool as a write', () => {
    // The point of M-49: `update_product` can rewrite a price and used to run
    // with no prompt because it was not classified "destructive".
    const writes = ['create_product', 'update_product', 'create_category', 'create_discount',
      'create_banner', 'update_order_status', 'publish_article', 'delete_product'];
    for (const name of writes) {
      expect(ADMIN_TOOLS[name]?.writes, name).toBe(true);
    }
  });

  it('leaves read-only tools ungated — they would just add friction', () => {
    for (const name of ['search_products', 'get_order', 'list_orders', 'list_articles']) {
      expect(ADMIN_TOOLS[name]?.writes, name).toBe(false);
    }
  });

  it('keeps destructive as a severity signal, not the gate', () => {
    // Both write; only one is hard to undo.
    expect(ADMIN_TOOLS.create_product.writes).toBe(true);
    expect(ADMIN_TOOLS.create_product.destructive).toBe(false);
    expect(ADMIN_TOOLS.delete_product.destructive).toBe(true);
  });

  it('every write tool can render a form — an empty one would be unreviewable', () => {
    for (const [name, tool] of Object.entries(ADMIN_TOOLS)) {
      if (!tool.writes) continue;
      expect(toFormFields(tool.definition.input_schema).length, name).toBeGreaterThan(0);
    }
  });
});

describe('humanise', () => {
  it('turns identifiers into labels', () => {
    expect(humanise('specialPrice')).toBe('Special price');
    expect(humanise('update_order_status')).toBe('Update order status');
    expect(humanise('name')).toBe('Name');
  });
});

describe('toFormFields', () => {
  const fields = toFormFields(schema);
  const byName = Object.fromEntries(fields.map((f) => [f.name, f]));

  it('maps JSON schema types to input types', () => {
    expect(byName.name.type).toBe('text');
    expect(byName.price.type).toBe('number');
    expect(byName.stock.type).toBe('number');
    expect(byName.isActive.type).toBe('boolean');
    expect(byName.status.type).toBe('select');
    expect(byName.status.options).toEqual([
      { value: 'paid', label: 'paid' },
      { value: 'shipped', label: 'shipped' },
    ]);
  });

  it('gives long free text a textarea', () => {
    expect(byName.description.type).toBe('textarea');
  });

  it('carries required flags and descriptions through', () => {
    expect(byName.name.required).toBe(true);
    expect(byName.name.description).toBe('Product name');
    expect(byName.stock.required).toBe(false);
  });

  it('survives a missing or malformed schema', () => {
    expect(toFormFields(undefined)).toEqual([]);
    expect(toFormFields({})).toEqual([]);
  });
});

describe('toFormFields with lookups (M-50)', () => {
  const idSchema = {
    type: 'object',
    properties: {
      categoryId: { type: 'number' },
      categoryName: { type: 'string' },
      name: { type: 'string' },
    },
    required: ['name'],
  };

  const extras = {
    options: { categoryId: [{ value: '7', label: 'Dragon Figures' }] },
    hidden: ['categoryName'],
    required: ['categoryId'],
    labels: { categoryId: 'Category' },
  };

  const byName = Object.fromEntries(toFormFields(idSchema, extras).map((f) => [f.name, f]));

  it('renders an ID field as a name picker, not a number input', () => {
    // The whole point: nobody knows that category 7 is "Dragon Figures".
    expect(byName.categoryId.type).toBe('select');
    expect(byName.categoryId.options).toEqual([{ value: '7', label: 'Dragon Figures' }]);
  });

  it('submits the ID while displaying the name', () => {
    expect(byName.categoryId.options?.[0].value).toBe('7');
    expect(byName.categoryId.options?.[0].label).toBe('Dragon Figures');
  });

  it('labels an ID field for a human, not for the schema', () => {
    expect(byName.categoryId.label).toBe('Category');
  });

  it('hides the free-text alias the picker replaces', () => {
    // Two fields for one value invites the admin to set them in conflict.
    expect(byName.categoryName).toBeUndefined();
  });

  it('adds requirements the JSON schema cannot express', () => {
    // create_product takes categoryId OR categoryName, so neither is `required`
    // in the schema — yet execute() rejects the call without one.
    expect(byName.categoryId.required).toBe(true);
  });

  it('leaves untouched fields alone', () => {
    expect(byName.name.type).toBe('text');
    expect(byName.name.options).toBeUndefined();
  });
});

describe('mergeToolInput', () => {
  const proposed = { name: 'Dragon', price: 100000, stock: 5 };

  it('keeps the AI values the admin did not touch', () => {
    expect(mergeToolInput(schema, proposed, {})).toEqual(proposed);
  });

  it('lets the admin override a value', () => {
    const result = mergeToolInput(schema, proposed, { price: '250000' });
    expect(result.price).toBe(250000);
    expect(result.name).toBe('Dragon');
  });

  it('coerces the strings an HTML form produces', () => {
    const result = mergeToolInput(schema, proposed, { stock: '12', isActive: 'true' });
    expect(result.stock).toBe(12);
    expect(result.isActive).toBe(true);
  });

  it('drops keys the schema does not declare', () => {
    // The edited payload comes from the browser — trusting it to name its own
    // fields would let anyone POST arbitrary input into a tool's execute().
    const result = mergeToolInput(schema, proposed, { isAdmin: true, __proto__: 'x' });
    expect(result).not.toHaveProperty('isAdmin');
    expect(Object.keys(result).sort()).toEqual(['name', 'price', 'stock']);
  });

  it('treats a blanked number as absent, not as zero', () => {
    const result = mergeToolInput(schema, proposed, { stock: '' });
    expect(result).not.toHaveProperty('stock');
  });

  it('ignores unparseable numbers rather than writing NaN', () => {
    const result = mergeToolInput(schema, proposed, { price: 'abc' });
    expect(result).not.toHaveProperty('price');
  });

  it('lets the admin clear a text field they edited', () => {
    const result = mergeToolInput(schema, { ...proposed, description: 'old' }, { description: '' });
    expect(result.description).toBe('');
  });

  it('handles a missing proposal', () => {
    expect(mergeToolInput(schema, undefined, { name: 'X' })).toEqual({ name: 'X' });
  });
});

describe('diffKeys', () => {
  it('reports only what actually changed', () => {
    expect(diffKeys({ a: 1, b: 2 }, { a: 1, b: 3 })).toEqual(['b']);
  });

  it('does not flag a string/number round trip from the form', () => {
    // The form returns "100000" where the AI sent 100000 — not an edit.
    expect(diffKeys({ price: 100000 }, { price: 100000 })).toEqual([]);
    expect(diffKeys({ price: 100000 }, { price: '100000' } as never)).toEqual([]);
  });

  it('notices an added or removed key', () => {
    expect(diffKeys({ a: 1 }, { a: 1, b: 2 })).toEqual(['b']);
    expect(diffKeys({ a: 1, b: 2 }, { a: 1 })).toEqual(['b']);
  });

  it('returns empty for an untouched approval', () => {
    expect(diffKeys({ a: 1 }, { a: 1 })).toEqual([]);
  });
});
