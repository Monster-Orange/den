/**
 * The kit's list row for records with long names: the title clamped to
 * two lines (whole on hover, in title=), a meta line (kind, ref, badges,
 * past three as +N) that wraps, then one muted reason line. Holds at 390 px.
 */
export interface ListRowOptions {
  /** Escaped by the kit; the whole title is the row's title= too. */
  title: string;
  /** The row's link; none: a plain row. */
  href?: string;
  /** HTML the caller escaped: the kind tag, first on the meta line. */
  kind?: string;
  /** A short ref (repo#12), escaped, in the mono face; cut with … when long. */
  ref?: string;
  /** HTML the caller escaped, one per badge; past badgesShown they fold into +N. */
  badges?: string[];
  /** How many badges show before +N (default 3). */
  badgesShown?: number;
  badgesInline?: boolean;
  /** HTML the caller escaped: one muted line, cut with … when long. */
  reason?: string;
  /** HTML the caller escaped: more lines inside the link (warnings). */
  extra?: string;
  /** HTML the caller escaped: a control beside the link, outside it (Remove). */
  end?: string;
  /** "li" (default) or "div". */
  as?: "li" | "div";
  /** data- and aria- attributes only on the row. */
  attrs?: Record<string, string | number | boolean | null | undefined>;
  /** The page's language, for the +N's name ("2 more"). */
  lang?: string;
}

export declare const BADGES_SHOWN: number;
/** One row. Pure. Needs list-row.css. */
export declare function listRowHtml(o: ListRowOptions): string;
/** A <ul class="den-lrows"> of rows. */
export declare function listRowsHtml(
  rows: ListRowOptions[],
  o?: { label?: string; labelledBy?: string; lang?: string },
): string;
