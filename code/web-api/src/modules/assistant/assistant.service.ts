import { randomUUID } from 'node:crypto';
import type Anthropic from '@anthropic-ai/sdk';
import type { Response } from 'express';
import config from '@/config/env';
import { getClaude, sendSSE } from '@/lib/claude';
import { redisOperations } from '@/lib/redis';
import { ChatSession, ChatMessage } from '@/modules/chat/chat.entity';
import { httpError } from '@/utils/http-error';
import { ADMIN_TOOLS, ADMIN_TOOL_DEFINITIONS } from './assistant.tools';
import { toFormLayout, mergeToolInput, diffKeys, humanise } from './assistant.form';
import { createLookupLoader, resolveLookups } from './assistant.lookups';
import { TOOL_GROUPS } from './assistant.layout';
import { recordAudit } from '@/lib/audit';
import type { IAssistantService, IAssistantMessageInput } from './assistant.interface';

const MAX_TOOL_ROUNDS = 6;
const MAX_HISTORY = 20;
const PENDING_TTL = 600; // 10 minutes
const PENDING_PREFIX = 'assistant:pending:';

const SYSTEM_PROMPT = `You are the AI Assistant for the Declay Store admin dashboard. Declay Store sells handmade figures.

You help admins manage the store via tools:
- Catalogue: search/create/update products, create categories
- Orders: look up orders, list by status, change order status
- Content: list and publish articles
- Marketing: create discount codes and storefront banners
- Reports: daily revenue/orders/units, and best-selling products

Rules:
- Always use tools for live data and for taking actions — never fabricate IDs, prices, or statuses.
- When creating a product by category name and that category does not exist, ask the admin if they want to create the category instead of asking whether it already exists.
- EVERY action that changes data (creating or updating a product or category, creating a discount or banner, changing an order status, publishing an article, deleting a product) is reviewed by the admin before it runs. The system enforces this: the call pauses, the admin sees your proposed values in an editable form, and may adjust them before approving. Call the tool as normal with your best values — do not ask for confirmation yourself in text, and do not ask the admin to retype what you can propose.
- Because the admin can edit your values, propose complete ones rather than leaving optional fields out for them to fill in.
- The review form IS the intake form. When the admin states an intent to change data but has not given the details (e.g. "create a new product", "add a discount code", "update an order"), call the tool immediately with your best guesses — placeholders or empty strings for anything you genuinely cannot infer — so the form opens and they can type into it. Do NOT reply with a list of questions asking them to supply the fields in chat; that is exactly what the form exists to avoid.
- Only ask in text when the ambiguity is about WHICH tool or WHICH record to act on (e.g. "update the order" with no order in sight), not about what to put in a field.
- A product needs a price to be sellable. create_product takes the price, stock and parcel fields directly — leave \`variants\` empty and they become the product's single "Standard" variant. Only fill \`variants\` when the piece genuinely comes in several sizes or colours, and then give every one of them its own price.
- Never invent a numeric ID. ID fields (categoryId, orderId, product/article id) are shown to the admin as a dropdown of names — leave one blank rather than guessing, and they will pick. Supply an ID only when a read tool returned it, or a name (categoryName) that the form resolves for you.
- For any question about sales, revenue, trends or "how are we doing", call the report tools rather than adding up orders yourself. Quote the figures as they come back, name the period they cover, and say plainly when a period has no sales instead of implying a trend from a handful of days.
- Be precise and concise. Confirm what you did, referencing the affected IDs.`;

interface PendingState {
  adminId: number;
  sessionId: number;
  messages: Anthropic.MessageParam[];
  toolUses: Array<{ id: string; name: string; input: unknown }>;
  accText: string;
  accToolCalls: unknown[];
}

export default class AssistantService implements IAssistantService {
  private async safeExecute(
    name: string,
    input: unknown,
    adminId: number,
    /**
     * M-49: present when the admin reviewed this call. Recorded alongside the
     * executed input so an audit reader can tell what the AI wanted from what the
     * human allowed — the two are no longer the same thing.
     */
    review?: { proposed: unknown; editedFields: string[] },
  ): Promise<string> {
    const tool = ADMIN_TOOLS[name];
    if (!tool) return `Error: unknown tool ${name}`;

    const audit = {
      input,
      ...(review
        ? {
            aiProposed: review.proposed,
            editedFields: review.editedFields,
            reviewed: true,
          }
        : {}),
    };

    try {
      const result = await tool.execute(input, { adminId });
      void recordAudit({
        actorType: 'ai_assistant',
        actorId: adminId,
        action: name,
        source: 'ai_assistant',
        status: 'success',
        metadata: audit,
      });
      return JSON.stringify(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Tool execution failed';
      void recordAudit({
        actorType: 'ai_assistant',
        actorId: adminId,
        action: name,
        source: 'ai_assistant',
        status: 'error',
        metadata: { ...audit, error: message },
      });
      return `Error: ${message}`;
    }
  }

  private async loadHistory(sessionId: number): Promise<Anthropic.MessageParam[]> {
    const rows = await ChatMessage.findAll({
      where: { sessionId },
      order: [['createdAt', 'ASC']],
      limit: MAX_HISTORY,
    });
    // M-42: `role` now also allows 'staff'/'system' (live chat). Admin sessions
    // never carry those, but the type does — normalise so this cannot 400 the API.
    return rows
      .filter((m) => m.role !== 'system' && m.content.trim().length > 0)
      .map((m) => ({
        role: m.role === 'user' ? ('user' as const) : ('assistant' as const),
        content: m.content,
      }));
  }

  private async persistAssistant(sessionId: number, text: string, toolCalls: unknown[]): Promise<void> {
    await ChatMessage.create({
      sessionId,
      role: 'assistant',
      content: text,
      toolCalls: toolCalls.length ? toolCalls : null,
    });
  }

  /**
   * Runs the stream → tool loop until the model finishes (end_turn) or a WRITE
   * tool is requested, at which point it pauses for admin review (M-49).
   */
  private async runLoop(
    res: Response,
    state: PendingState,
    adminId: number,
  ): Promise<void> {
    const claude = getClaude();
    let aborted = false;
    res.on('close', () => { aborted = true; });

    for (let round = 0; round < MAX_TOOL_ROUNDS && !aborted; round++) {
      const stream = claude.messages.stream({
        model: config.anthropic.adminModel,
        max_tokens: 2048,
        system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
        tools: ADMIN_TOOL_DEFINITIONS,
        messages: state.messages,
      });

      stream.on('text', (delta) => {
        state.accText += delta;
        sendSSE(res, 'delta', { text: delta });
      });

      const final = await stream.finalMessage();
      state.messages.push({ role: 'assistant', content: final.content });

      if (final.stop_reason !== 'tool_use') {
        await this.persistAssistant(state.sessionId, state.accText, state.accToolCalls);
        return;
      }

      const toolUses = final.content.filter(
        (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use',
      );
      // M-49: ANY write pauses the turn, not only the destructive ones.
      const hasWrite = toolUses.some((b) => ADMIN_TOOLS[b.name]?.writes);

      // We cannot continue until every tool_use in the turn has a result, so the
      // whole turn waits even if only one of its tools writes.
      if (hasWrite) {
        const pendingId = randomUUID();

        /**
         * M-50: ID fields are turned into name pickers before the form is sent.
         * The loader is shared across the turn so two tool uses that both need
         * the product list hit the database once.
         */
        const load = createLookupLoader();
        const actions = [];
        for (const b of toolUses) {
          const tool = ADMIN_TOOLS[b.name];
          const lookups = await resolveLookups(b.name, b.input, load);
          const layout = tool
            ? toFormLayout(tool.definition.input_schema, {
                options: lookups.options,
                hidden: lookups.hidden,
                required: lookups.required,
                labels: lookups.labels,
                groups: TOOL_GROUPS[b.name],
              })
            : { fields: [], groups: [] };

          actions.push({
            id: b.id,
            name: b.name,
            title: humanise(b.name),
            summary: tool?.definition.description ?? '',
            // The normalised input, so a dropdown opens on the option the model
            // meant rather than blank.
            input: lookups.input,
            writes: !!tool?.writes,
            destructive: !!tool?.destructive,
            // M-49: the form the admin edits, derived from the tool's own
            // schema so it can never describe fewer fields than execute() uses.
            fields: layout.fields,
            // M-51: tabs, for the tools with enough fields to need them. Empty
            // means one flat list, which is what every other tool renders.
            groups: layout.groups,
          });
        }

        const pending: PendingState = {
          ...state,
          // Store what the form showed, not the raw proposal — otherwise an
          // untouched approval would re-run with the alias the admin never saw.
          toolUses: actions.map((a) => ({ id: a.id, name: a.name, input: a.input })),
        };
        await redisOperations.set(`${PENDING_PREFIX}${pendingId}`, pending, PENDING_TTL);
        sendSSE(res, 'confirm', { pendingId, actions });
        return;
      }

      // Reads only — nothing changes, so run them and continue.
      const toolResults: Anthropic.ToolResultBlockParam[] = [];
      for (const b of toolUses) {
        state.accToolCalls.push({ name: b.name, input: b.input });
        sendSSE(res, 'tool', { name: b.name });
        const out = await this.safeExecute(b.name, b.input, adminId);
        toolResults.push({ type: 'tool_result', tool_use_id: b.id, content: out });
      }
      state.messages.push({ role: 'user', content: toolResults });
    }
  }

  async streamReply(res: Response, input: IAssistantMessageInput, adminId: number): Promise<void> {
    if (!config.anthropic.apiKey) throw httpError(503, 'Assistant is not configured');

    let session: ChatSession;
    if (input.sessionId) {
      const found = await ChatSession.findByPk(input.sessionId);
      if (!found || found.sessionType !== 'admin') throw httpError(404, 'Assistant session not found');
      session = found;
    } else {
      session = await ChatSession.create({ sessionType: 'admin', adminId });
    }

    sendSSE(res, 'session', { sessionId: session.id });

    const history = await this.loadHistory(session.id);
    await ChatMessage.create({ sessionId: session.id, role: 'user', content: input.message });

    const state: PendingState = {
      adminId,
      sessionId: session.id,
      messages: [...history, { role: 'user', content: input.message }],
      toolUses: [],
      accText: '',
      accToolCalls: [],
    };

    await this.runLoop(res, state, adminId);
  }

  async confirm(
    res: Response,
    pendingId: string,
    approved: boolean,
    adminId: number,
    /** M-49: per-tool-use overrides typed by the admin in the review modal. */
    edits?: Record<string, unknown>,
  ): Promise<void> {
    const key = `${PENDING_PREFIX}${pendingId}`;
    const pending = (await redisOperations.get(key)) as PendingState | null;
    if (!pending) throw httpError(404, 'No pending action found, or it has expired');
    if (pending.adminId !== adminId) throw httpError(403, 'This pending action belongs to another admin');
    await redisOperations.delete(key);

    sendSSE(res, 'session', { sessionId: pending.sessionId });

    const toolResults: Anthropic.ToolResultBlockParam[] = [];
    for (const tu of pending.toolUses) {
      if (approved) {
        /**
         * M-49: run what the admin approved, not what the AI proposed. The merge
         * keeps only keys the tool's schema declares — the edited payload comes
         * from the browser, so it cannot be trusted to name its own fields.
         */
        const tool = ADMIN_TOOLS[tu.name];
        const proposed = (tu.input ?? {}) as Record<string, unknown>;
        const finalInput = tool
          ? mergeToolInput(tool.definition.input_schema, proposed, edits?.[tu.id])
          : proposed;
        const changed = diffKeys(proposed, finalInput);

        sendSSE(res, 'tool', { name: tu.name });
        const out = await this.safeExecute(tu.name, finalInput, adminId, {
          proposed,
          editedFields: changed,
        });
        // Record what actually ran; `editedFields` marks a corrected review as
        // distinct from a rubber-stamped one.
        pending.accToolCalls.push({ name: tu.name, input: finalInput, editedFields: changed });
        toolResults.push({ type: 'tool_result', tool_use_id: tu.id, content: out });
      } else {
        toolResults.push({
          type: 'tool_result',
          tool_use_id: tu.id,
          content: 'The admin cancelled this action.',
          is_error: true,
        });
      }
    }

    pending.messages.push({ role: 'user', content: toolResults });
    pending.toolUses = [];
    await this.runLoop(res, pending, adminId);
  }
}
