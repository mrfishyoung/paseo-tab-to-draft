import { z } from "zod";

export const FOLLOW_UP_KIND = "follow-up-draft";
export const FOLLOW_UP_METADATA = "follow-up-suggestions.current";

const readyFollowUpSchema = z.object({
  state: z.literal("ready"),
  turnId: z.string(),
  provider: z.string(),
  model: z.string().nullable(),
  text: z.string().min(1).max(300),
});

export const composerSuggestionSchema = readyFollowUpSchema.extend({
  agentId: z.string(),
  rowId: z.string(),
});

export const composerStateSchema = z.discriminatedUnion("state", [
  composerSuggestionSchema,
  readyFollowUpSchema.pick({ turnId: true, provider: true, model: true }).extend({
    state: z.literal("generating"),
    expiresAt: z.number(),
  }),
]);

export const followUpSchema = z.discriminatedUnion("state", [
  readyFollowUpSchema,
  z.object({ state: z.literal("dismissed") }),
]);

export type FollowUp = z.infer<typeof followUpSchema>;
