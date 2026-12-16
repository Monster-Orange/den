import type { ReactNode } from "react";

export function SectionHeader({
  children,
  level = 3,
}: {
  children: ReactNode;
  level?: 2 | 3 | 4;
}) {
  const Tag = `h${level}` as const;
  return <Tag className="dn-k-h">{children}</Tag>;
}
