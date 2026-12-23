import type { McpServer } from '@modelcontextprotocol/server';
import type { Access, Read, Action, Result, Logger, ThreadStorage } from '@agent-inside/core';

export type Catalog<C extends object> = Record<string, Read<C> | Action<C>>;

export type ServerContext<C, S> = (unknown extends C ? object : C) & S;

// Infer the tool requirements from the catalog once, independently of host callbacks.
export type ServerOptions<C extends object, S extends object = object> = {
  name: string;
  version: string;
  logger?: Logger;
} & (
  | { tools: Record<string, Read<NoInfer<C & S>>>; storage?: never; approve?: never; preview?: boolean }
  | {
      tools: Catalog<NoInfer<C & S>>;
      storage: (context: C & S) => ThreadStorage;
      approve?: never;
      preview: false;
    }
  | {
      tools: Catalog<NoInfer<C & S>>;
      storage: (context: C & S) => ThreadStorage;
      preview?: true;
      approve: (
        offer: Extract<Result, { status: 'pending' }> & { threadId: string; context: ServerContext<C, S> },
      ) => Promise<boolean>;
    }
);

/** @inline */
export type Server<C extends object> = {
  /** Bind a caller-scoped server before it connects to its transport. */
  register(server: McpServer, ...access: Access<C, object>): McpServer;
  handle(request: Request, ...access: Access<C, object>): Promise<Response>;
};
