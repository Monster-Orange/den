export type HealthCheckType = "shell" | "http" | "container" | "none";

export function healthCheckFields(
  checkType: HealthCheckType,
  target: string,
): { url: string | null; check?: string } {
  if (checkType === "shell" || checkType === "container")
    return { url: null, check: target };
  if (checkType === "http") return { url: target };
  return { url: null };
}
