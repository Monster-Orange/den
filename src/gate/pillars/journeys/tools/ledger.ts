
export type LedgerSource = "http-tool" | "browser";

export type HttpMethod =
  | "GET"
  | "HEAD"
  | "OPTIONS"
  | "POST"
  | "PUT"
  | "PATCH"
  | "DELETE";

const MUTATING_METHODS: ReadonlySet<HttpMethod> = new Set([
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
]);

export interface CleanupRequest {
  method: HttpMethod;
  path: string;
}

export interface ObservedCall {
  method: HttpMethod;
  pathOrUrl: string;
  status: number;
  body?: unknown;
}

export interface ResourceDescriptor {
  resourceType: string;
  creation: {
    method: HttpMethod;
    pathPattern: RegExp;
  };
  extractId: (call: ObservedCall) => string | undefined;
  cleanup: (id: string) => CleanupRequest;
}

export interface LedgerRegistry {
  descriptors: ResourceDescriptor[];
  actionPatterns: RegExp[];
}

export type ResourceMatch =
  | {
      kind: "resource";
      resourceType: string;
      id: string;
      cleanup: CleanupRequest;
    }
  | { kind: "unmanaged-mutation" }
  | { kind: "ignored" };

export interface LedgerEntry {
  resourceType: string;
  id: string;
  method: HttpMethod;
  path: string;
  status: number;
  source: LedgerSource;
  cleanup: CleanupRequest;
}

export interface UnmanagedMutationWarning {
  method: HttpMethod;
  path: string;
  status: number;
  source: LedgerSource;
}

export function sanitizePath(pathOrUrl: string): string {
  const url = new URL(pathOrUrl, "http://placeholder.invalid");
  return url.pathname;
}

export function emptyLedgerRegistry(): LedgerRegistry {
  return { descriptors: [], actionPatterns: [] };
}

export function matchResourceCreation(
  registry: LedgerRegistry,
  call: ObservedCall,
): ResourceMatch {
  if (!MUTATING_METHODS.has(call.method)) {
    return { kind: "ignored" };
  }
  if (call.status < 200 || call.status >= 300) {
    return { kind: "ignored" };
  }

  const path = sanitizePath(call.pathOrUrl);

  if (registry.actionPatterns.some((pattern) => pattern.test(path))) {
    return { kind: "ignored" };
  }

  for (const descriptor of registry.descriptors) {
    if (
      descriptor.creation.method === call.method &&
      descriptor.creation.pathPattern.test(path)
    ) {
      const id = descriptor.extractId(call);
      if (id === undefined) {
        return { kind: "unmanaged-mutation" };
      }
      return {
        kind: "resource",
        resourceType: descriptor.resourceType,
        id,
        cleanup: descriptor.cleanup(id),
      };
    }
  }

  return { kind: "unmanaged-mutation" };
}

export interface LedgerObserver {
  onResource?(entry: LedgerEntry): void;
  onUnmanagedMutation?(warning: UnmanagedMutationWarning): void;
  onInterceptionError?(message: string): void;
}

export class RunLedger {
  private readonly registry: LedgerRegistry;
  private readonly recordedEntries: LedgerEntry[] = [];
  private readonly recordedWarnings: UnmanagedMutationWarning[] = [];
  private readonly recordedInterceptionErrors: string[] = [];
  private readonly observer?: LedgerObserver;

  constructor(registry: LedgerRegistry, observer?: LedgerObserver) {
    this.registry = registry;
    this.observer = observer;
  }

  get entries(): readonly LedgerEntry[] {
    return this.recordedEntries;
  }

  get warnings(): readonly UnmanagedMutationWarning[] {
    return this.recordedWarnings;
  }

  get interceptionErrors(): readonly string[] {
    return this.recordedInterceptionErrors;
  }

  recordInterceptionError(message: string): void {
    this.recordedInterceptionErrors.push(message);
    this.observer?.onInterceptionError?.(message);
  }

  record(call: ObservedCall, source: LedgerSource): ResourceMatch {
    const match = matchResourceCreation(this.registry, call);
    const path = sanitizePath(call.pathOrUrl);

    if (match.kind === "resource") {
      const entry: LedgerEntry = {
        resourceType: match.resourceType,
        id: match.id,
        method: call.method,
        path,
        status: call.status,
        source,
        cleanup: match.cleanup,
      };
      this.recordedEntries.push(entry);
      this.observer?.onResource?.(entry);
    } else if (match.kind === "unmanaged-mutation") {
      const warning: UnmanagedMutationWarning = {
        method: call.method,
        path,
        status: call.status,
        source,
      };
      this.recordedWarnings.push(warning);
      this.observer?.onUnmanagedMutation?.(warning);
    }

    return match;
  }
}
