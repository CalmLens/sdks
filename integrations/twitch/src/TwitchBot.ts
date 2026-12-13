import type { Moderator } from "@calmlens/chat-kit";
import {
  type EnforcementSettings,
  type LiveMessage,
  LiveModerator,
  type LivePlatform,
  type Log,
  type Outcome,
} from "@calmlens/live-chat";
import type { AutoModMode } from "./config.ts";
import { EventSub, type Socket } from "./EventSub.ts";
import type { Helix } from "./Helix.ts";

/** Twitch's longest time-out: two weeks. */
export const MAX_TIMEOUT_SECONDS = 1_209_600;

/** A `channel.chat.message` event's fields the bot reads. */
interface ChatEvent {
  broadcaster_user_id: string;
  chatter_user_id: string;
  chatter_user_login: string;
  message_id: string;
  message: { text: string };
  badges?: { set_id: string }[];
  source_broadcaster_user_id?: string | null;
}

/** An `automod.message.hold` (v2) event's fields the bot reads. */
interface HeldEvent {
  broadcaster_user_id: string;
  user_id: string;
  user_login: string;
  message_id: string;
  message: { text: string };
}

const PRIVILEGED_BADGES = new Set(["broadcaster", "moderator", "lead_moderator"]);

/** `/me` messages arrive wrapped as a CTCP ACTION. */
const actionText = (text: string) =>
  text.replace(/^\u0001ACTION (.*)\u0001?$/s, "$1").replace(/\u0001$/, "");

interface TwitchMessage extends LiveMessage {
  /** Whether AutoMod is holding the message: it is denied rather than deleted. */
  held: boolean;
}

export interface TwitchBotOptions {
  helix: Pick<Helix, "validate" | "userId" | "subscribe" | "deleteMessage" | "ban" | "resolveHeld">;
  moderator: Pick<Moderator, "moderate">;
  settings: EnforcementSettings;
  channels: readonly string[];
  autoMod: AutoModMode;
  eventSubUrl: string;
  log: Log;
  onOutcome?: (outcome: Outcome) => void;
  createSocket?: (url: string) => Socket;
  keepaliveMarginMs?: number;
  reconnectDelayMs?: number;
}

/** Moderates the chat of one or more Twitch channels as a moderator account. */
export class TwitchBot {
  readonly #options: TwitchBotOptions;
  readonly #live: LiveModerator;
  #botUserId = "";
  #broadcasterIds: string[] = [];
  #eventSub: EventSub | null = null;
  /** Messages being checked, so `stop` can wait for them. */
  readonly #pending = new Set<Promise<unknown>>();

  constructor(options: TwitchBotOptions) {
    this.#options = options;
    const platform: LivePlatform = {
      prefix: "twitch:",
      maxTimeoutSeconds: MAX_TIMEOUT_SECONDS,
      deleteMessage: async (message) => {
        const { held } = message as TwitchMessage;
        if (held) {
          await options.helix.resolveHeld(this.#botUserId, message.id, "DENY");
        } else {
          await options.helix.deleteMessage(message.channelId, this.#botUserId, message.id);
        }
      },
      timeout: async (message, seconds, reason) => {
        await options.helix.ban(
          message.channelId,
          this.#botUserId,
          message.authorId,
          reason,
          seconds,
        );
      },
      ban: async (message, reason) => {
        await options.helix.ban(message.channelId, this.#botUserId, message.authorId, reason);
      },
    };
    this.#live = new LiveModerator({
      moderator: options.moderator,
      platform,
      settings: options.settings,
      log: options.log,
      ...(options.onOutcome && { onOutcome: options.onOutcome }),
    });
  }

  /** Checks the token, looks the channels up and starts reading their chat. */
  async start(): Promise<void> {
    const { helix, log } = this.#options;
    const owner = await helix.validate();
    this.#botUserId = owner.userId;
    const ids: string[] = [];
    for (const login of this.#options.channels) {
      const id = await helix.userId(login);
      if (!id) throw new Error(`There's no Twitch channel named ${login}`);
      ids.push(id);
    }
    this.#broadcasterIds = ids;
    log.info("Moderating Twitch chat", {
      bot: owner.login,
      channels: this.#options.channels,
      autoMod: this.#options.autoMod,
    });

    this.#eventSub = new EventSub({
      url: this.#options.eventSubUrl,
      log,
      subscribe: (sessionId) => this.#subscribe(sessionId),
      onEvent: (type, event) => this.#track(this.#onEvent(type, event)),
      ...(this.#options.createSocket && { createSocket: this.#options.createSocket }),
      ...(this.#options.keepaliveMarginMs !== undefined && {
        keepaliveMarginMs: this.#options.keepaliveMarginMs,
      }),
      ...(this.#options.reconnectDelayMs !== undefined && {
        reconnectDelayMs: this.#options.reconnectDelayMs,
      }),
    });
    this.#eventSub.start();
  }

  /** Stops reading chat and waits for the messages being checked. */
  async stop(): Promise<void> {
    this.#eventSub?.stop();
    await Promise.allSettled([...this.#pending]);
  }

  /** Resolves once every message received so far has been handled. */
  async idle(): Promise<void> {
    while (this.#pending.size > 0) await Promise.allSettled([...this.#pending]);
  }

  async #subscribe(sessionId: string): Promise<void> {
    const { helix } = this.#options;
    // All at once: Twitch closes a session that has no subscription 10 seconds after its welcome.
    await Promise.all(
      this.#broadcasterIds.flatMap((broadcasterId) => [
        helix.subscribe(
          "channel.chat.message",
          "1",
          { broadcaster_user_id: broadcasterId, user_id: this.#botUserId },
          sessionId,
        ),
        ...(this.#options.autoMod === "off"
          ? []
          : [
              helix.subscribe(
                "automod.message.hold",
                "2",
                { broadcaster_user_id: broadcasterId, moderator_user_id: this.#botUserId },
                sessionId,
              ),
            ]),
      ]),
    );
  }

  #track(promise: Promise<unknown>): void {
    this.#pending.add(promise);
    void promise.finally(() => this.#pending.delete(promise));
  }

  async #onEvent(type: string, event: unknown): Promise<void> {
    try {
      if (type === "channel.chat.message") await this.#onChat(event as ChatEvent);
      else if (type === "automod.message.hold") await this.#onHeld(event as HeldEvent);
    } catch (error) {
      this.#options.log.error("Couldn't handle a Twitch event", { type, error: String(error) });
    }
  }

  async #onChat(event: ChatEvent): Promise<void> {
    // A shared chat's message from another channel belongs to that channel's moderators.
    if (
      event.source_broadcaster_user_id &&
      event.source_broadcaster_user_id !== event.broadcaster_user_id
    ) {
      return;
    }
    if (event.chatter_user_id === this.#botUserId) return;
    const message: TwitchMessage = {
      id: event.message_id,
      channelId: event.broadcaster_user_id,
      authorId: event.chatter_user_id,
      authorName: event.chatter_user_login,
      text: actionText(event.message.text),
      privileged:
        event.chatter_user_id === event.broadcaster_user_id ||
        (event.badges ?? []).some((badge) => PRIVILEGED_BADGES.has(badge.set_id)),
      held: false,
    };
    await this.#live.handle(message);
  }

  async #onHeld(event: HeldEvent): Promise<void> {
    const message: TwitchMessage = {
      id: event.message_id,
      channelId: event.broadcaster_user_id,
      authorId: event.user_id,
      authorName: event.user_login,
      text: event.message.text,
      privileged: false,
      held: true,
    };
    const outcome = await this.#live.handle(message);
    if (
      this.#options.autoMod === "decide" &&
      outcome?.verdict?.action === "deliver" &&
      outcome.verdict.reason === "decision" &&
      !this.#options.settings.dryRun
    ) {
      await this.#options.helix.resolveHeld(this.#botUserId, message.id, "ALLOW");
    }
  }
}
