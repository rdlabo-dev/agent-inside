// Public JSON shapes shared by the browser and server. Keep independent of runtime and schema libraries.
/** Display this preview to the user and return its interruptId with their decision before it expires. */
export interface Interrupt {
  readonly title?: string;
  readonly interruptId: string;
  readonly changes?: import('../tools/preview.js').ToolPreview['changes'];
  readonly warnings?: readonly string[];
  readonly summary: string;
  readonly expiresAt: number;
}
/** Public thread and usage information returned alongside a reply. */
export interface ResponseMetadata {
  /** Business outcome of an explicit decision or receipt lookup, for localized UI. */
  actionStatus?: 'completed' | 'declined' | 'not_executed';
  threadId: string | null;
  usage: { totalTokens: number | null };
}

/** Successful JSON body or terminal SSE reply, before client validation. */
export type AgentResponse<T = { text: string; finishReason: 'completed' }> =
  | { data: T; meta: ResponseMetadata & { interrupt?: never } }
  | {
      data: { text: string };
      meta: ResponseMetadata & { threadId: string; interrupt: Interrupt };
    };

/** Validated business data or a control message, never both. */
export type ClientResult<T = { text: string }> =
  | { finishReason: 'completed'; data: T; interrupt?: never; meta: ResponseMetadata }
  | { finishReason: 'interrupted'; interrupt: Interrupt; meta: ResponseMetadata & { threadId: string } };
