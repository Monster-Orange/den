export class StepTimeout extends Error {
  constructor(
    readonly step: string,
    readonly ms: number,
    readonly seen: string,
  ) {
    super(`step "${step}" did not finish in ${ms} ms${seen ? `; the page showed: ${seen}` : ""}`);
    this.name = "StepTimeout";
  }
}

export async function namedStep<T>(
  step: string,
  run: () => Promise<T>,
  o: { ms?: number; look?: () => Promise<string> } = {},
): Promise<T> {
  const ms = o.ms ?? 15_000;
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const seen = o.look
        ? o.look().catch(() => "")
        : Promise.resolve("");
      void seen.then((s) => reject(new StepTimeout(step, ms, s)));
    }, ms);
  });
  try {
    return await Promise.race([run(), late]);
  } finally {
    clearTimeout(timer);
  }
}

export function stepsWithin(
  totalMs: number,
  o: { ms?: number; look?: () => Promise<string> } = {},
) {
  const end = Date.now() + totalMs;
  return <T>(step: string, run: () => Promise<T>) =>
    namedStep(step, run, {
      look: o.look,
      ms: Math.max(0, Math.min(o.ms ?? 15_000, end - Date.now())),
    });
}
