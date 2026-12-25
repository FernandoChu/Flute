import { useQueryClient } from "@tanstack/react-query";
import type { ChatSettings as Settings, ChatStatus } from "shared";
import { CHAT_STATUS_KEY, useChatStatus } from "../../hooks/useChatStatus";
import { apiFetch } from "../../lib/api";
import ChatOptions from "../chat/ChatOptions";
import PlanUsage from "../chat/PlanUsage";
import { useToast } from "../Toast";

/** How new chats start. Saved on the server, for all devices. */
export function ChatDefaults() {
  const { settings, language } = useChatStatus();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const change = async (changes: Partial<Settings>) => {
    const show = (settings: Partial<Settings>) =>
      queryClient.setQueryData<ChatStatus>(
        CHAT_STATUS_KEY,
        (status) => status && { ...status, settings: { ...status.settings, ...settings } },
      );
    show(changes);
    try {
      await apiFetch("/chats/settings", { method: "PUT", body: JSON.stringify(changes) });
    } catch (err) {
      toast((err as Error).message, "error");
      queryClient.invalidateQueries({ queryKey: CHAT_STATUS_KEY });
    }
  };

  return (
    <ChatOptions
      settings={settings}
      language={language?.name}
      onChange={change}
      className="max-w-[420px]"
    />
  );
}

export function ClaudePlan() {
  const { usage } = useChatStatus();
  return usage?.fiveHour || usage?.sevenDay ? (
    <div className="max-w-[420px]">
      <PlanUsage usage={usage} />
    </div>
  ) : (
    <p className="m-0 text-ink-soft">
      Flute knows how much of it is used after your first message.
    </p>
  );
}
