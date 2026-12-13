/**
 * The most recent delivered messages of each conversation, as CalmLens asset IDs, oldest first.
 * Bounded both per conversation and in the number of conversations: the conversation used least
 * recently is forgotten first.
 */
export class ConversationMemory {
  readonly #conversations = new Map<string, string[]>();

  constructor(
    readonly perConversation: number,
    readonly maxConversations: number,
  ) {}

  context(conversationId: string): readonly string[] {
    return this.#conversations.get(conversationId) ?? [];
  }

  remember(conversationId: string, assetId: string): void {
    if (this.perConversation === 0) return;
    const items = this.#conversations.get(conversationId) ?? [];
    // A message checked twice, such as by a hook and then a webhook, counts once.
    if (items.includes(assetId)) return;
    // Re-inserting moves the conversation to the most recently used end.
    this.#conversations.delete(conversationId);
    this.#conversations.set(conversationId, [...items, assetId].slice(-this.perConversation));
    if (this.#conversations.size > this.maxConversations) {
      const oldest = this.#conversations.keys().next().value;
      if (oldest !== undefined) this.#conversations.delete(oldest);
    }
  }

  forget(conversationId: string): void {
    this.#conversations.delete(conversationId);
  }
}
