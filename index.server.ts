import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { PluginHookContext, PluginHookEvents, PluginServerContext } from "@getpaseo/plugin/server";
import { z } from "zod";
import { suggest, suggestionTimeoutMs } from "./server/suggest";
import { composerStateSchema, FOLLOW_UP_KIND, FOLLOW_UP_METADATA, type FollowUp } from "./shared/follow-up";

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
    const hadPending = pending.has(agentId);
    cancel(agentId);
    const saved = composerStateSchema.safeParse(savedSuggestion);
    const rowId = visible.get(agentId) ?? (saved.success && saved.data.state === "ready" ? saved.data.rowId : undefined);
    if (!rowId && !hadPending && !saved.success) return;
    visible.delete(agentId);
    await Promise.all([
      context.paseo.agents.ref(agentId).setMetadata({ [FOLLOW_UP_METADATA]: null }),
      rowId ? publish(agentId, context, rowId, { state: "dismissed" }) : undefined,
    ]);
  }

  async function generate({ agent, turnId, outcome }: PluginHookEvents["agent.turn.after"], context: PluginHookContext) {
    if (
      !turnId || outcome.kind !== "completed" || agent.background || agent.parentAgentId ||
      pending.has(agent.id) || pending.size >= 2
    ) return;

    const controller = new AbortController();
    pending.set(agent.id, controller);
    const timer = setTimeout(() => controller.abort(), suggestionTimeoutMs);
    const { signal } = controller;
    const handle = context.paseo.agents.ref(agent.id);
    let model: string | null | undefined;
    let showingProgress = false;
    try {
      const [page, refreshed] = await Promise.all([
        handle.timeline.refetch({ direction: "tail", limit: 32, wholeTurns: true }),
        handle.refresh(),
      ]);
      const snapshot = refreshed?.agent;
      if (snapshot?.provider !== agent.provider || signal.aborted) return;
      model = snapshot.model ?? null;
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
      if (signal.aborted) return;
      showingProgress = true;
      await handle.setMetadata({ [FOLLOW_UP_METADATA]: {
        state: "generating", turnId, provider: agent.provider, model, expiresAt: Date.now() + suggestionTimeoutMs,
      } });
      if (signal.aborted) return;
      const text = await suggest({
        paseo: context.paseo, provider: agent.provider, model: model ?? snapshot.runtimeInfo?.model ?? null,
        projectId: refreshed?.project?.projectKey,
        providers: config.agents?.providers ?? {}, transcript, signal, modelProvider: snapshot.options?.model_provider,
      });
      if (!text || signal.aborted || pending.get(agent.id) !== controller) return;
      const rowId = randomUUID();
      const draft = { state: "ready" as const, turnId, provider: agent.provider, model, text };
      visible.set(agent.id, rowId);
      await handle.setMetadata({ [FOLLOW_UP_METADATA]: { ...draft, agentId: agent.id, rowId } });
      showingProgress = false;
      if (!signal.aborted) await publish(agent.id, context, rowId, draft);
    } catch (error) {
      if (!signal.aborted) {
        const category = error instanceof Error ? error.name : "Error";
        console.warn(`[follow-up-suggestions] ${agent.provider}/${model ?? "unknown"}: ${category}`);
      }
    } finally {
      clearTimeout(timer);
      if (pending.get(agent.id) === controller) {
        pending.delete(agent.id);
        if (showingProgress) await handle.setMetadata({ [FOLLOW_UP_METADATA]: null }).catch(() => undefined);
      }
    }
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
    server.addHook("agent.turn.after", async (event, context) => {
      // Model calls can outlast the hook RPC. This job owns its own deadline and cancellation.
      void generate(event, context);
    }),
  ];

  return () => {
    for (const dispose of remove) dispose();
    for (const controller of pending.values()) controller.abort();
    pending.clear();
    visible.clear();
  };
}
