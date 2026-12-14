export interface ListRowOptions {
  stack?: boolean;
  title: string;
  href?: string;
  kind?: string;
  ref?: string;
  badges?: string[];
  badgesShown?: number;
  badgesInline?: boolean;
  reason?: string;
  extra?: string;
  end?: string;
  as?: "li" | "div";
  attrs?: Record<string, string | number | boolean | null | undefined>;
  lang?: string;
}

export declare const BADGES_SHOWN: number;
export declare function listRowHtml(o: ListRowOptions): string;
export declare function listRowsHtml(
  rows: ListRowOptions[],
  o?: { label?: string; labelledBy?: string; lang?: string },
): string;
