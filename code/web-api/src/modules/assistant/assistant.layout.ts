/**
 * M-51: which review-form fields sit in which tab.
 *
 * Only the product tools need this. They carry roughly eighteen fields — as one
 * flat list that is the same unreadable scroll the manual product screen dropped
 * in M-48, and worse here because it lives inside a modal. The tab names and
 * order deliberately match `ProductFormPage`: an admin who has used the manual
 * screen should not have to relearn the AI one.
 *
 * Grouping is declared rather than inferred. "Price belongs with parcel size, not
 * with the description" is an editorial judgement, and a heuristic that guessed it
 * from field names would be wrong the first time a tool named something oddly.
 *
 * A field missing from every group is not lost — `toFormLayout` puts it in the
 * first tab. That fallback matters: a tool that gains a property must never write
 * a value the admin was not shown.
 */

import type { FormGroup } from './assistant.form';

const PRODUCT_TABS: FormGroup[] = [
  {
    id: 'basic',
    label: 'Basic information',
    fields: ['images', 'name', 'slug', 'categoryId', 'description', 'isActive'],
  },
  {
    id: 'details',
    label: 'Details',
    fields: [
      'price', 'specialPrice', 'stock', 'costPrice',
      'weightGram', 'lengthCm', 'widthCm', 'heightCm',
    ],
  },
  {
    id: 'variants',
    label: 'Variants',
    fields: ['variants'],
  },
];

export const TOOL_GROUPS: Record<string, FormGroup[]> = {
  // `id` is prepended for update so the product picker is the first thing seen —
  // reviewing values without knowing which product they land on is meaningless.
  create_product: PRODUCT_TABS,
  update_product: [
    { ...PRODUCT_TABS[0], fields: ['id', ...PRODUCT_TABS[0].fields] },
    PRODUCT_TABS[1],
    PRODUCT_TABS[2],
  ],
};
