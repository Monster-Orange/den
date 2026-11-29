
export interface AssertStorageAdminProbeOptions {
  baseUrl: string;
  adminProbePath: string;
  label: string;
  hintOn403?: (body: string) => string;
}

function joinBaseUrlAndProbePath(baseUrl: string, probePath: string): string {
  const trimmedBase = baseUrl.replace(/\/$/, "");
  const path = probePath.startsWith("/") ? probePath : `/${probePath}`;
  return `${trimmedBase}${path}`;
}

export async function assertStorageAdminProbe(
  options: AssertStorageAdminProbeOptions,
): Promise<void> {
  const url = joinBaseUrlAndProbePath(options.baseUrl, options.adminProbePath);
  console.log(`🔒 Admin API probe (${options.label}): ${url}`);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Admin probe failed for ${options.label}: cannot reach ${url} (${message})`,
    );
  }
  const body = await response.text();
  if (response.ok) {
    console.log(`  ✓ Admin endpoints reachable (${response.status})`);
    return;
  }
  if (response.status === 403) {
    const hint = options.hintOn403?.(body) ?? "";
    const detail =
      `Admin probe failed for ${options.label}: ${url} returned 403.` +
      (hint
        ? `\n${hint}`
        : `\n  Response body (truncated): ${body.slice(0, 500)}`);
    throw new Error(detail);
  }
  throw new Error(
    `Admin probe failed for ${options.label}: ${url} returned ${response.status}: ${body.slice(0, 500)}`,
  );
}
