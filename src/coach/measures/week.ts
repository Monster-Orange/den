const two = (n: number) => String(n).padStart(2, "0");

export function weekStart(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - d.getDay());
  return d.getTime();
}

export function addWeeks(start: number, n: number): number {
  const d = new Date(start);
  d.setDate(d.getDate() + 7 * n);
  return d.getTime();
}

export function weekKey(start: number): string {
  const d = new Date(start);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export const weekOf = (ms: number): string => weekKey(weekStart(ms));
