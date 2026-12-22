import { AsyncLocalStorage } from 'node:async_hooks';

/** What the server and the API client share about one tool call. */
export interface CallContext {
  /** Aborted when the MCP client cancels the call or the server is stopping. */
  signal: AbortSignal;
  /** Remarks from Openprovider on a request that did succeed. */
  notes: string[];
}

export const callContext = new AsyncLocalStorage<CallContext>();
