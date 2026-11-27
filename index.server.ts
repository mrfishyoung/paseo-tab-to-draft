import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { PluginHookContext, PluginServerContext } from "@getpaseo/plugin/server";
import { z } from "zod";
import { suggest } from "./server/suggest";
import { composerSuggestionSchema, FOLLOW_UP_KIND, FOLLOW_UP_METADATA, type FollowUp } from "./shared/follow-up";

const providerSchema = z.object({
  extends: z.string().optional(),
  command: z.array(z.string()).min(1).optional(),
  env: z.record(z.string(), z.string()).optional(),
});
const configSchema = z.object({
  agents: z.object({ providers: z.record(z.string(), providerSchema).optional() }).optional(),
});

export default function contribute(server: PluginServerContext) {
  const pending = new Map<string, AbortController>();
  const visible = new Map<string, string>();

  function publish(agentId: string, context: PluginHookContext, rowId: string, data: FollowUp) {
    return context.paseo.agents.ref(agentId).timeline.append({
      type: "plugin", id: rowId, kind: FOLLOW_UP_KIND, version: 1, data,
    });
  }

  function cancel(agentId: string) {
    pending.get(agentId)?.abort();
    pending.delete(agentId);
  }

  async function clear(agentId: string, savedSuggestion: unknown, context: PluginHookContext) {
    cancel(agentId);
    const saved = composerSuggestionSchema.safeParse(savedSuggestion);
    const rowId = visible.get(agentId) ?? (saved.success ? saved.data.rowId : undefined);
    if (!rowId) return;
    visible.delete(agentId);
    await Promise.all([
      context.paseo.agents.ref(agentId).setMetadata({ [FOLLOW_UP_METADATA]: null }),
      publish(agentId, context, rowId, { state: "dismissed" }),
    ]);
  }

  const remove = [
    server.addHook("agent.turn.before", async ({ agent }, context) =>
      clear(agent.id, agent.metadata[FOLLOW_UP_METADATA], context)),
    server.addHook("agent.close.after", async ({ agent }) => {
      cancel(agent.id);
      visible.delete(agent.id);
    }),
    server.addHook("agent.archive.after", async ({ agent }, context) =>
      clear(agent.id, agent.metadata[FOLLOW_UP_METADATA], context)),
    server.addHook("agent.turn.after", async ({ agent, turnId, outcome }, context) => {
      if (
        !turnId || outcome.kind !== "completed" || agent.background || agent.parentAgentId ||
        pending.has(agent.id) || pending.size >= 2
      ) return;

      const controller = new AbortController();
      pending.set(agent.id, controller);
      const stop = () => controller.abort();
      context.signal.addEventListener("abort", stop, { once: true });
      if (context.signal.aborted) stop();
      const { signal } = controller;
      let model: string | null | undefined;
      try {
        const handle = context.paseo.agents.ref(agent.id);
        const [page] = await Promise.all([
          handle.timeline.refetch({ direction: "tail", limit: 32, wholeTurns: true }),
          handle.refresh(),
        ]);
        const snapshot = handle.current();
        model = snapshot?.model ?? snapshot?.runtimeInfo?.model;
        if (!model || snapshot?.provider !== agent.provider || signal.aborted) return;
        const messages = page.entries.flatMap(({ item, turnId: entryTurn }) => {
          if (item.type !== "user_message" && item.type !== "assistant_message") return [];
          return [{ role: item.type === "user_message" ? "user" : "assistant", text: item.text, entryTurn }];
        });
        const last = messages.at(-1);
        if (last?.role !== "assistant" || last.entryTurn !== turnId) return;
        const transcript = messages.slice(-8).map(({ role, text }) => ({
          role, text: text.trim().slice(-700),
        }));
        const configPath = join(process.env.PASEO_HOME ?? join(homedir(), ".paseo"), "config.json");
        const config = configSchema.parse(JSON.parse(await readFile(configPath, "utf8")));
        const text = await suggest({
          provider: agent.provider, model, providers: config.agents?.providers ?? {}, transcript, signal,
          modelProvider: snapshot?.options?.model_provider,
        });
        if (!text || signal.aborted || pending.get(agent.id) !== controller) return;
        const rowId = randomUUID();
        const draft = { state: "ready" as const, turnId, provider: agent.provider, model, text };
        visible.set(agent.id, rowId);
        await Promise.all([
          handle.setMetadata({ [FOLLOW_UP_METADATA]: { ...draft, agentId: agent.id, rowId } }),
          publish(agent.id, context, rowId, draft),
        ]);
      } catch (error) {
        if (!signal.aborted) {
          const category = error instanceof Error ? error.name : "Error";
          console.warn(`[follow-up-suggestions] ${agent.provider}/${model ?? "unknown"}: ${category}`);
        }
      } finally {
        context.signal.removeEventListener("abort", stop);
        if (pending.get(agent.id) === controller) pending.delete(agent.id);
      }
    }),
  ];

  return () => {
    for (const dispose of remove) dispose();
    for (const controller of pending.values()) controller.abort();
    pending.clear();
    visible.clear();
  };
}
