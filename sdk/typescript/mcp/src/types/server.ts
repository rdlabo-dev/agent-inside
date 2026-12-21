import type { RequestAccess, AuthenticatedAccess } from '../access.generated.js';
import type { Tools, ToolServices } from '@agent-inside/core';

type Icon = { src: string; mimeType?: string; sizes?: string[]; theme?: 'light' | 'dark' };

interface ServerInfo {
  name: string;
  version: string;
  /** Public MCP server information shown to clients. */
  title?: string;
  description?: string;
  icons?: Icon[];
  websiteUrl?: string;
}

// Keep the SDK's Node stream declarations out of browser-only type consumers.
interface SdkServer {
  readonly server: {
    /** Read the capabilities advertised by the connected server. */
    getCapabilities(): object;
  };
  /** Release the SDK server after the request completes. */
  close(): Promise<void>;
}
export interface ServerOptions<T extends Tools> extends ServerInfo {
  /** Build a fresh official McpServer for each authorized HTTP request. */
  sdk?(
    info: ServerInfo,
    access: {
      context: ToolServices<NoInfer<T>>;
    },
  ): SdkServer;
  /** Maximum visible tools per tools/list page. Host callbacks own all other cursors. */
  pageSize?: number;
  /** UTF-8 bytes of a single serialized CallToolResult. Minimum 256. */
  maxResultBytes?: number;
  /** Rolling one-second limit across tools on this server instance. Opt in for local capacity control. */
  maxCallsPerSecond?: number;
  tools: T;
  /** MCP-only metadata keyed by the original tool. Core owns its title and read-only hint. */
  toolMetadata?: ReadonlyMap<
    NoInfer<T>[keyof T],
    {
      destructiveHint?: boolean;
      idempotentHint?: boolean;
      openWorldHint?: boolean;
      icons?: Icon[];
      _meta?: Record<string, unknown>;
    }
  >;
  /** Exact browser origins. Requests without an Origin header are also accepted. */
  allowedOrigins?: readonly string[];
}

/** Configures portable tools for a host that supplies trusted access on each request or SDK registration. */
export type McpServerOptions<T extends Tools> = ServerOptions<T> & { auth?: never };
/**
 * Resolves bearer credentials to a tool context or an HTTP response.
 * Change `accessVersion` whenever effective access changes.
 */
export interface McpAuth<C extends object> {
  /** Resolve MCP request credentials or return an authentication response. */
  authenticate(request: Request): Promise<(AuthenticatedAccess<C> & { scopes?: never }) | Response>;
}
/** Configures an HTTP MCP server with an authenticator that resolves access from each request. */
export type AuthenticatedMcpServerOptions<T extends Tools> = ServerOptions<T> & {
  auth: McpAuth<ToolServices<NoInfer<T>>>;
};

/** Supplies trusted tool context and approval handling. Omit consumeApproval to hide actions. */
export type McpRequestOptions<T extends Tools> = RequestAccess<ToolServices<T>>;

type AccessOptions<T extends Tools, A> = A &
  Record<Exclude<A extends unknown ? keyof A : never, keyof McpRequestOptions<T>>, never>;

/** Handles requests or registers tools on a fresh SDK server using access supplied by the host. */
export interface McpServer<T extends Tools> {
  /** Attach to a fresh official McpServer before connecting an SDK transport. */
  register<S extends SdkServer, A extends McpRequestOptions<T> = McpRequestOptions<T>>(
    sdk: S,
    access: AccessOptions<T, A> & { challenge?: never },
  ): S;
  /** Handle an MCP request with caller-provided access. */
  handle<A extends McpRequestOptions<T>>(request: Request, options: AccessOptions<T, A>): Promise<Response>;
}
/** Handles HTTP requests using the configured bearer authenticator to determine tool access. */
export interface AuthenticatedMcpServer {
  /** Authenticate and handle an MCP request. */
  handle(request: Request): Promise<Response>;
}
