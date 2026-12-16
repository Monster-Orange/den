import * as path from "path";

export const REFERENCE_DIR = path.join(
  __dirname,
  "../../../packages/den-ui/inventory/reference",
);

export function referenceFile(browser: string, width: number): string {
  return path.join(REFERENCE_DIR, `den-${browser}-${width}.json`);
}

export const DEN_HOST_SLOTS = [
  "#den-status",
  "#den-runs",
  "#den-lock",
  "#den-new-agent",
  ".den-bell-n",
];

export async function closedIfItThrows<T>(
  ctx: {
    unrouteAll(o?: { behavior?: "ignoreErrors" }): Promise<void>;
    close(): Promise<void>;
  },
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (err) {
    await ctx.unrouteAll({ behavior: "ignoreErrors" }).catch(() => undefined);
    await ctx.close().catch(() => undefined);
    throw err;
  }
}
