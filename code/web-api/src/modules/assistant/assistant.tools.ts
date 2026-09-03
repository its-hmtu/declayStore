import type Anthropic from '@anthropic-ai/sdk';
import ProductService from '@/modules/product/product.service';
import CategoryService from '@/modules/category/category.service';
import { httpError } from '@/utils/http-error';
import DiscountService from '@/modules/discount/discount.service';
import BannerService from '@/modules/banner/banner.service';
import ArticleService from '@/modules/article/article.service';
import OrderService from '@/modules/order/order.service';
import ProductVariantService from '@/modules/product-variant/product-variant.service';
import ReportService from '@/modules/report/report.service';
import type { OrderStatus } from '@/modules/order/order.entity';
import {
  DEFAULT_VARIANT_NAME, assertVariantsSellable, baseVariantFrom, isBaseEmpty,
  resolveVariants, slugify, toVariantPayload,
} from './assistant.product';

export interface ToolContext {
  adminId: number;
}

export interface AdminTool {
  definition: Anthropic.Tool;
  /**
   * M-49: does this tool CHANGE data? Every write now pauses for admin review,
   * not just the destructive ones. `update_product` can rewrite a price and used
   * to run unannounced — the blast radius of a wrong write is not limited to the
   * tools that happen to be labelled dangerous.
   */
  writes: boolean;
  /**
   * Severity within writes: hard to undo, or externally visible the moment it
   * lands (publishing, deleting, discount codes). Drives the warning styling on
   * the review modal, no longer whether the review happens at all.
   */
  destructive: boolean;
  execute: (input: any, ctx: ToolContext) => Promise<unknown>;
}

const products = new ProductService();
const categories = new CategoryService();
const discounts = new DiscountService();
const banners = new BannerService();
const articles = new ArticleService();
const orders = new OrderService();
const variants = new ProductVariantService();
const reports = new ReportService();
const DISCOUNT_MAX_USES_CAP = 10000;

/** Matches the presets on the Reports page, so chat and screen can never disagree. */
const REPORT_PERIODS = ['7d', '30d', '90d', 'all'];

/**
 * M-51: the Details-tab fields, shared by create and update. They describe the
 * default variant, which is why they are variant fields and not product columns.
 */
const DETAIL_PROPERTIES = {
  price: { type: 'number', description: 'VND. Required unless variants are declared.' },
  specialPrice: { type: 'number', description: 'Sale price. Must be lower than price.' },
  stock: { type: 'number' },
  costPrice: { type: 'number', description: 'Admin-only. Drives margin warnings.' },
  weightGram: { type: 'number', description: 'Parcel weight — GHN quotes shipping from this.' },
  lengthCm: { type: 'number' },
  widthCm: { type: 'number' },
  heightCm: { type: 'number' },
} as const;

const VARIANTS_PROPERTY = {
  type: 'array',
  description:
    `Sizes/colours. Leave empty and the detail fields above are saved as one "${DEFAULT_VARIANT_NAME}" variant.`,
  items: {
    type: 'object',
    properties: {
      id: { type: 'number', description: 'Only when updating an existing variant.' },
      name: { type: 'string' },
      price: { type: 'number' },
      specialPrice: { type: 'number' },
      stock: { type: 'number' },
      costPrice: { type: 'number' },
      weightGram: { type: 'number' },
      lengthCm: { type: 'number' },
      widthCm: { type: 'number' },
      heightCm: { type: 'number' },
      images: { type: 'array', items: { type: 'string' } },
    },
    required: ['name', 'price'],
  },
} as const;

const IMAGES_PROPERTY = {
  type: 'array',
  items: { type: 'string' },
  description: 'Image URLs. The admin can upload more during review.',
} as const;

const ORDER_STATUSES: OrderStatus[] = [
  'pending_payment', 'paid', 'processing', 'shipped', 'delivered', 'cancelled',
];

export const ADMIN_TOOLS: Record<string, AdminTool> = {
  // ── Reads ─────────────────────────────────────────────
  search_products: {
    writes: false,
    destructive: false,
    definition: {
      name: 'search_products',
      description: 'Search the product catalogue by keyword.',
      input_schema: {
        type: 'object',
        properties: { query: { type: 'string' } },
        required: ['query'],
      },
    },
    execute: async (input) => {
      const result = await products.list({ search: String(input.query ?? ''), limit: 10, page: 1 });
      return result.rows;
    },
  },
  get_order: {
    writes: false,
    destructive: false,
    definition: {
      name: 'get_order',
      description: 'Get a single order by numeric ID, including its items.',
      input_schema: {
        type: 'object',
        properties: { orderId: { type: 'number' } },
        required: ['orderId'],
      },
    },
    execute: async (input) => orders.findById(Number(input.orderId)),
  },
  list_orders: {
    writes: false,
    destructive: false,
    definition: {
      name: 'list_orders',
      description: 'List recent orders, optionally filtered by status.',
      input_schema: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ORDER_STATUSES },
          limit: { type: 'number', description: 'Max 50' },
        },
      },
    },
    execute: async (input) => {
      const limit = input.limit ? Math.min(Number(input.limit), 50) : 20;
      const result = await orders.listAll(1, limit, input.status as OrderStatus | undefined);
      return result.rows;
    },
  },
  list_articles: {
    writes: false,
    destructive: false,
    definition: {
      name: 'list_articles',
      description: 'List all articles (published and drafts).',
      input_schema: { type: 'object', properties: {} },
    },
    execute: async () => articles.listAll(20, 0),
  },
  /**
   * M-52: the assistant can read the reports the admin would otherwise open the
   * Reports page for. Read-only, so no review step — nothing is written and the
   * figures are the same ones that page renders.
   */
  daily_revenue_report: {
    writes: false,
    destructive: false,
    definition: {
      name: 'daily_revenue_report',
      description:
        'Revenue, order count and units sold per calendar day (shop-local time), plus totals, daily average, average order value and the best day. Counts paid, processing, shipped and delivered orders. Use for "how did we do this week", trends, and any question about a specific day.',
      input_schema: {
        type: 'object',
        properties: { period: { type: 'string', enum: REPORT_PERIODS } },
      },
    },
    execute: async (input) => reports.dailyRevenue(String(input.period ?? '30d')),
  },
  top_selling_products: {
    writes: false,
    destructive: false,
    definition: {
      name: 'top_selling_products',
      description: 'Best-selling variants for a period, with units, revenue and share of volume.',
      input_schema: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: REPORT_PERIODS },
          limit: { type: 'number', description: 'Max 50.' },
        },
      },
    },
    execute: async (input) => reports.topSkus(
      String(input.period ?? '30d'),
      input.limit ? Math.min(Number(input.limit), 50) : 10,
    ),
  },

  // ── Non-destructive writes (execute immediately) ──────
  create_product: {
    writes: true,
    destructive: false,
    definition: {
      name: 'create_product',
      description:
        'Create a product, ready to sell. Covers the same three tabs as the manual form: basic details, pricing/parcel, and variants. Leave `variants` empty for a single-price product — the price and parcel fields become its one variant.',
      input_schema: {
        type: 'object',
        properties: {
          // ── Basic ──
          name: { type: 'string' },
          // `slug` is optional; if omitted it will be auto-generated from `name`.
          slug: { type: 'string', description: 'lowercase, hyphenated (optional)' },
          // Accept either `categoryId` (numeric) or `categoryName` (string).
          // The tool will resolve the name to an ID. Prefer name for convenience.
          categoryId: { type: 'number' },
          categoryName: { type: 'string' },
          description: { type: 'string' },
          images: IMAGES_PROPERTY,
          isActive: { type: 'boolean', description: 'Published — visible in the storefront.' },
          // ── Details (the default variant) ──
          ...DETAIL_PROPERTIES,
          // ── Variants ──
          variants: VARIANTS_PROPERTY,
        },
        required: ['name'],
      },
    },
    execute: async (input) => {
      // Resolve categoryId from categoryName if provided
      let categoryId: number | undefined = input.categoryId != null ? Number(input.categoryId) : undefined;
      if (!categoryId && input.categoryName) {
        const found = await categories.findByName(String(input.categoryName));
        if (found) categoryId = found.id;
        else throw httpError(404, `Category "${String(input.categoryName)}" was not found. Ask the admin whether they want to create it.`);
      }
      if (categoryId == null) {
        throw httpError(400, 'categoryId or categoryName is required for create_product');
      }

      // Generate slug from name if missing
      const slug = input.slug ? String(input.slug) : slugify(String(input.name ?? ''));
      if (!slug) throw httpError(400, 'Unable to generate slug from name; provide a valid name or slug');

      /**
       * Validated BEFORE the product row is written. A product that exists but
       * has no sellable variant is the worst outcome here — it shows up in the
       * catalogue and cannot be bought.
       */
      const payloads = resolveVariants(baseVariantFrom(input), input.variants);
      assertVariantsSellable(payloads);

      const product = await products.create({
        categoryId: Number(categoryId),
        name: String(input.name),
        slug,
        description: input.description ?? null,
        ...(input.isActive != null ? { isActive: Boolean(input.isActive) } : {}),
      });

      // Sequential: a burst of parallel writes makes a partial failure much
      // harder to explain, and variant creation validates against the product.
      const created = [];
      for (const payload of payloads) {
        const { id: _ignored, ...data } = payload;
        created.push(await variants.create({ ...data, productId: product.id }));
      }

      return { ...product, variants: created };
    },
  },
  update_product: {
    writes: true,
    destructive: false,
    definition: {
      name: 'update_product',
      description:
        'Update a product. Omitted fields are left alone. Variants listed with an `id` are updated, those without are added; variants left out of the list are NOT deleted.',
      input_schema: {
        type: 'object',
        properties: {
          // ── Basic ──
          id: { type: 'number' },
          name: { type: 'string' },
          slug: { type: 'string' },
          categoryId: { type: 'number' },
          description: { type: 'string' },
          images: IMAGES_PROPERTY,
          isActive: { type: 'boolean' },
          // ── Details (the default variant) ──
          ...DETAIL_PROPERTIES,
          // ── Variants ──
          variants: VARIANTS_PROPERTY,
        },
        required: ['id'],
      },
    },
    execute: async (input) => {
      const productId = Number(input.id);
      const {
        id: _id, variants: declared, price: _p, specialPrice: _sp, stock: _st, costPrice: _cp,
        weightGram: _wg, lengthCm: _lc, widthCm: _wc, heightCm: _hc, images: _img, ...attrs
      } = input;

      const product = await products.update(productId, attrs);

      const list = Array.isArray(declared) ? declared : [];
      if (list.length > 0) {
        const payloads = list.map(toVariantPayload);
        assertVariantsSellable(payloads);
        for (const { id, ...data } of payloads) {
          if (id != null) await variants.update(id, data);
          else await variants.create({ ...data, productId });
        }
        return product;
      }

      /**
       * No variant list: the Details fields target the product's existing default
       * variant, the way the manual form's Details tab does. Skipped entirely when
       * the admin touched none of them — otherwise a rename would blank a price.
       */
      const base = baseVariantFrom(input);
      if (isBaseEmpty(base)) return product;

      const payload = toVariantPayload(base);
      assertVariantsSellable([payload]);
      const existing = await variants.listByProduct(productId);
      const { id: _drop, ...data } = payload;
      if (existing.length === 1) await variants.update(existing[0].id, data);
      else if (existing.length === 0) await variants.create({ ...data, productId });
      else {
        throw httpError(
          400,
          'This product has multiple variants — edit them in the variants list rather than the detail fields.',
        );
      }

      return product;
    },
  },
  create_category: {
    writes: true,
    destructive: false,
    definition: {
      name: 'create_category',
      description: 'Create a product category.',
      input_schema: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          slug: { type: 'string' },
          description: { type: 'string' },
        },
        required: ['name', 'slug'],
      },
    },
    execute: async (input) => categories.create({
      name: String(input.name),
      slug: String(input.slug),
      description: input.description ?? null,
    }),
  },
  create_discount: {
    writes: true,
    destructive: true,
    definition: {
      name: 'create_discount',
      description:
        'Create a discount code. A usage cap (maxUses, 1-10000) and a future expiry (expiresAt, ISO 8601) are BOTH required so the code cannot be unbounded. Percent discounts must be 1-100.',
      input_schema: {
        type: 'object',
        properties: {
          code: { type: 'string' },
          type: { type: 'string', enum: ['percent', 'fixed'] },
          value: { type: 'number' },
          minOrderAmount: { type: 'number' },
          maxUses: { type: 'number', description: 'Required. Max redemptions, 1-10000.' },
          expiresAt: { type: 'string', description: 'Required. Future ISO 8601 date-time.' },
        },
        required: ['code', 'type', 'value', 'maxUses', 'expiresAt'],
      },
    },
    execute: async (input) => {
      const value = Number(input.value);
      if (!Number.isFinite(value) || value <= 0) {
        throw httpError(400, 'Discount value must be greater than 0');
      }
      if (input.type === 'percent' && value > 100) {
        throw httpError(400, 'Percent discount cannot exceed 100');
      }
      const maxUses = Number(input.maxUses);
      if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > DISCOUNT_MAX_USES_CAP) {
        throw httpError(400, `maxUses is required and must be an integer between 1 and ${DISCOUNT_MAX_USES_CAP}`);
      }
      const expiresAt = new Date(String(input.expiresAt));
      if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
        throw httpError(400, 'expiresAt is required and must be a valid future date');
      }
      return discounts.create({
        code: String(input.code),
        type: input.type,
        value,
        minOrderAmount: input.minOrderAmount != null ? Number(input.minOrderAmount) : undefined,
        maxUses,
        expiresAt,
      });
    },
  },
  create_banner: {
    writes: true,
    destructive: true,
    definition: {
      name: 'create_banner',
      description: 'Create a storefront banner.',
      input_schema: {
        type: 'object',
        properties: {
          imageUrl: { type: 'string' },
          title: { type: 'string' },
          subtitle: { type: 'string' },
          linkUrl: { type: 'string' },
          position: { type: 'number' },
        },
        required: ['imageUrl'],
      },
    },
    execute: async (input, ctx) => banners.create({
      imageUrl: String(input.imageUrl),
      title: input.title ?? null,
      subtitle: input.subtitle ?? null,
      linkUrl: input.linkUrl ?? null,
      position: input.position != null ? Number(input.position) : undefined,
    }, ctx.adminId),
  },

  // ── Destructive writes (require confirmation) ─────────
  update_order_status: {
    writes: true,
    destructive: true,
    definition: {
      name: 'update_order_status',
      description: 'Change an order\'s status. Destructive — requires confirmation.',
      input_schema: {
        type: 'object',
        properties: {
          orderId: { type: 'number' },
          status: { type: 'string', enum: ORDER_STATUSES },
        },
        required: ['orderId', 'status'],
      },
    },
    execute: async (input) => orders.updateStatus(Number(input.orderId), input.status as OrderStatus),
  },
  publish_article: {
    writes: true,
    destructive: true,
    definition: {
      name: 'publish_article',
      description: 'Publish an article, making it publicly visible. Destructive — requires confirmation.',
      input_schema: {
        type: 'object',
        properties: { id: { type: 'number' } },
        required: ['id'],
      },
    },
    execute: async (input) => articles.update(Number(input.id), { isPublished: true }),
  },
  delete_product: {
    writes: true,
    destructive: true,
    definition: {
      name: 'delete_product',
      description: 'Permanently delete a product. Destructive — requires confirmation.',
      input_schema: {
        type: 'object',
        properties: { id: { type: 'number' } },
        required: ['id'],
      },
    },
    execute: async (input) => {
      await products.delete(Number(input.id));
      return { deleted: true, id: Number(input.id) };
    },
  },
};

export const ADMIN_TOOL_DEFINITIONS: Anthropic.Tool[] = Object.values(ADMIN_TOOLS).map((t) => t.definition);
