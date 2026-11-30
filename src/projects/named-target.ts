export function isNamedTarget(
  address: string,
  named: readonly string[],
): boolean {
  const repo = address.split("/")[0];
  return named.some((n) => n === address || n === repo);
}
