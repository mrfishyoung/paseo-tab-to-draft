import {
  type PluginClientContext, type PluginComposerItemProps, type PluginTimelineItemProps,
  defineTranslations, useComposer, useComposers, useTranslation,
} from "@getpaseo/plugin/client";
import { Action } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text } from "react-native";
import { connectTabHint } from "./client/web";
import {
  composerStateSchema, composerSuggestionSchema, FOLLOW_UP_KIND, FOLLOW_UP_METADATA, followUpSchema, type FollowUp,
} from "./shared/follow-up";

const messages = defineTranslations({ resources: {
  en: { tab: "Tab to insert", insert: "Insert suggestion", generating: "Generating suggestion…" },
  "zh-CN": { tab: "Tab 填入", insert: "填入建议", generating: "正在生成建议…" },
} });

function ComposerSuggestion({ layout, theme }: PluginComposerItemProps) {
  const composer = useComposer();
  const { t } = useTranslation(messages);
  const tabLabel = t("tab");
  const parsed = composerStateSchema.safeParse(composer.agent.metadata[FOLLOW_UP_METADATA]);
  const state = parsed.success && composer.agent.provider === parsed.data.provider &&
    composer.agent.model === parsed.data.model ? parsed.data : undefined;
  const draft = state?.state === "ready" ? state : undefined;
  const generating = state?.state === "generating" ? state : undefined;
  const expiresAt = generating?.expiresAt;
  const agentId = draft?.agentId;
  const text = draft?.text;
  const [expiredAt, setExpiredAt] = useState<number>();
  const [inline, setInline] = useState(false);
  const current = useRef({ composer, agentId, text });
  current.current = { composer, agentId, text };
  useEffect(() => {
    if (expiresAt === undefined) return;
    const timer = setTimeout(() => setExpiredAt(expiresAt), Math.max(0, expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [expiresAt]);
  useEffect(() => {
    if (!agentId || !text || layout.platform !== "web") return;
    return connectTabHint({
      agentId, text, tabLabel, setInline,
      insert: () => {
        const latest = current.current;
        if (latest.agentId !== agentId || latest.text !== text) return false;
        latest.composer.insertText(text);
        return true;
      },
    });
  }, [agentId, layout.platform, tabLabel, text]);

  if (layout.platform !== "web") return null;
  if (expiresAt !== undefined && expiredAt !== expiresAt && Date.now() < expiresAt) {
    return <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
      {t("generating")}
    </Text>;
  }
  if (!text) return null;
  return <Action
    title={inline ? tabLabel : t("insert")}
    icon="Keyboard"
    onPress={() => {
      composer.insertText(text);
      return composer.focus();
    }}
  />;
}

function FollowUpRow({ agentId, item, theme, layout }: PluginTimelineItemProps<FollowUp>) {
  const [composer] = useComposers({ agentId });
  const { t } = useTranslation(messages);
  const draft = item.data;
  if (layout.platform === "web" || draft.state !== "ready" || !composer || composer.prompt !== "" ||
    composer.agent.provider !== draft.provider || composer.agent.model !== draft.model) return null;
  const parsed = composerSuggestionSchema.safeParse(composer.agent.metadata[FOLLOW_UP_METADATA]);
  if (!parsed.success || parsed.data.turnId !== draft.turnId) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("insert") + " · " + draft.text}
      onPress={() => {
        composer.insertText(draft.text);
        void composer.focus().catch(() => undefined);
      }}
      style={{ paddingVertical: 8, paddingHorizontal: 12 }}
    >
      <Text style={{ color: theme.colors.foregroundMuted }}>{t("insert")} · {draft.text}</Text>
    </Pressable>
  );
}

export default function contribute(client: PluginClientContext) {
  const removeComposer = client.addComposerItem({ id: "follow-up-suggestion", Component: ComposerSuggestion });
  const removeTimeline = client.addTimelineRenderer({
    kind: FOLLOW_UP_KIND, version: 1, schema: followUpSchema, Component: FollowUpRow,
  });
  return () => {
    removeComposer();
    removeTimeline();
  };
}
