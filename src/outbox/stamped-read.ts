import * as fs from "node:fs";

export const readWhenChanged = <T>(
  read: (file: string) => T,
  missing: T,
): ((file: string) => T) => {
  const loaded = new Map<string, { stamp: string; value: T }>();
  return (file) => {
    const at = fs.statSync(file, { throwIfNoEntry: false });
    if (!at) return missing;
    const stamp = `${at.ino}:${at.mtimeMs}:${at.size}`;
    const had = loaded.get(file);
    if (had?.stamp === stamp) return had.value;
    const value = read(file);
    loaded.set(file, { stamp, value });
    return value;
  };
};
