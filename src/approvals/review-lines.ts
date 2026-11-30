export interface DetailKey {
  key: string;
  vars?: Record<string, string>;
}
export type ReviewLine = [string, DetailKey];

export const line = (
  text: string,
  key: string,
  vars?: Record<string, string>,
): ReviewLine => [text, vars ? { key, vars } : { key }];

export const reviewLines = (lines: ReviewLine[]) => ({
  details: lines.map((l) => l[0]),
  detailKeys: lines.map((l) => l[1]),
});
