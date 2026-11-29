
export function noun(n: number, word: string, many = `${word}s`): string {
  return n === 1 ? word : many;
}

export function plural(n: number, word: string, many?: string): string {
  return `${n} ${noun(n, word, many)}`;
}
