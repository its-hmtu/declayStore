import { z } from 'zod';

export const assistantMessageSchema = z.object({
  message: z.string().min(1, 'Message is required').max(8000),
  sessionId: z.number().int().positive().optional(),
});

export const confirmActionSchema = z.object({
  pendingId: z.string().min(1, 'pendingId is required'),
  approved: z.boolean(),
  /**
   * M-49: per-tool-use overrides, keyed by the tool_use id.
   * Deliberately loose here — the shape differs per tool, and the real filtering
   * happens in `mergeToolInput`, which keeps only keys the tool's own schema
   * declares. Validating against a union of every tool schema would duplicate
   * that, and the duplicate is what drifts.
   */
  edits: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
});

export type AssistantMessageRequest = z.infer<typeof assistantMessageSchema>;
export type ConfirmActionRequest = z.infer<typeof confirmActionSchema>;
