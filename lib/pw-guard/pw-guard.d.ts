export declare function isLoopbackHost(host: string): boolean;
export declare function checkBaseUrl(raw: string): string | null;
export declare function allowOf(raw: string): string;
export declare function allowOfHub(raw: string | null | undefined): string | null;
export declare function allowFromEnv(env: NodeJS.ProcessEnv): string[];
export declare function allowedUrl(raw: string, allow: string[], ownPorts?: {
    has(port: number): boolean;
}): boolean;
interface RouteLike {
    request(): {
        url(): string;
    };
    continue(): Promise<unknown>;
    abort(code?: string): Promise<unknown>;
}
interface WsRouteLike {
    url(): string;
    connectToServer(): unknown;
    close(): unknown;
}
export interface ContextLike {
    route(pattern: string, h: (r: RouteLike) => Promise<void>): Promise<unknown>;
    routeWebSocket?(pattern: RegExp, h: (ws: WsRouteLike) => Promise<void> | void): Promise<unknown>;
}
export declare const ROUTE_HANDLED = "Route is already handled";
export declare function guardContext<C extends ContextLike>(ctx: C, allow: string[], onBlock?: (url: string) => void, ownPorts?: {
    has(port: number): boolean;
}): Promise<C>;
type GuardableBrowser = {
    newContext(o?: Record<string, unknown>): Promise<ContextLike>;
    newPage?(o?: Record<string, unknown>): Promise<unknown>;
};
export declare function guardBrowser<B extends GuardableBrowser>(browser: B, allow: string[], onBlock?: (url: string) => void, ownPorts?: {
    has(port: number): boolean;
}): B;
export declare function pinLoopbackNames(): () => void;
export declare const PW_EXPOSE_ENV = "DEN_PW_EXPOSE";
export declare function connectOptions<O extends {
    exposeNetwork?: string;
}>(env: NodeJS.ProcessEnv, o?: O): O & {
    exposeNetwork?: string;
};
export declare function warnBoxExpose(env: NodeJS.ProcessEnv, o: {
    exposeNetwork?: string;
} | undefined, say?: (line: string) => void): boolean;
export interface ConnectGuard {
    allow?: string[];
    onBlock?: (url: string) => void;
    ownPorts?: {
        has(port: number): boolean;
    };
}
export declare function connectGuarded<O extends {
    exposeNetwork?: string;
}, B extends GuardableBrowser>(type: {
    connect(ws: string, o: O): Promise<B>;
}, ws: string, o?: O, env?: NodeJS.ProcessEnv, say?: (line: string) => void, guard?: ConnectGuard): Promise<B>;
export {};
