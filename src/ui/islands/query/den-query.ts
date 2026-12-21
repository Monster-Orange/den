import {
  MutationObserver,
  QueryClient,
  type QueryKey,
  partialMatchKey,
} from "@tanstack/query-core";

export interface SaveOptions {
  also?: readonly QueryKey[];
}

export interface DenQuery {
  client: QueryClient;
  get<T>(key: QueryKey, fetcher: () => Promise<T>): Promise<T>;
  save<T, V>(
    key: QueryKey,
    mutation: (vars: V) => Promise<T>,
    options?: SaveOptions,
  ): (vars: V) => Promise<T>;
  onChange<T>(key: QueryKey, fn: (data: T | undefined) => void): () => void;
  invalidate(key: QueryKey): Promise<void>;
  settled(): Promise<void>;
}

export function createDenQuery(): DenQuery {
  const client = new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, retry: false, refetchOnWindowFocus: false },
    },
  });

  const get = <T>(key: QueryKey, fetcher: () => Promise<T>): Promise<T> =>
    client.fetchQuery({ queryKey: key, queryFn: fetcher });

  const save =
    <T, V>(
      key: QueryKey,
      mutation: (vars: V) => Promise<T>,
      options: SaveOptions = {},
    ) =>
    async (vars: V): Promise<T> => {
      const saved = await new MutationObserver<T, Error, V>(client, {
        mutationFn: mutation,
      }).mutate(vars);
      client.setQueryData(key, saved);
      for (const other of options.also ?? [])
        void client.invalidateQueries({ queryKey: other, refetchType: "all" });
      return saved;
    };

  const onChange = <T>(
    key: QueryKey,
    fn: (data: T | undefined) => void,
  ): (() => void) =>
    client.getQueryCache().subscribe((event) => {
      if (event.type !== "updated") return;
      if (!partialMatchKey(event.query.queryKey, key)) return;
      fn(event.query.state.data as T | undefined);
    });

  return {
    client,
    get,
    save,
    onChange,
    invalidate: (key) => client.invalidateQueries({ queryKey: key }),
    settled: async () => {
      await client.isFetching();
      while (client.isFetching() > 0)
        await new Promise((r) => setTimeout(r, 0));
    },
  };
}
