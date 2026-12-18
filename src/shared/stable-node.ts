import * as fs from "fs";

const CELLAR = /^(.*)\/Cellar\/(node(?:@\d+)?)\/[^/]+\/bin\/node$/;

const VERSION_MANAGERS: RegExp[] = [
  /\/Cellar\/node(?:@\d+)?\/[^/]+\/bin\/node$/,
  /\/\.nvm\/versions\/node\/[^/]+\/bin\/node$/,
  /\/\.fnm\/node-versions\/[^/]+\//,
  /\/fnm\/node-versions\/[^/]+\//,
  /\/\.volta\/tools\/image\/node\/[^/]+\//,
  /\/\.asdf\/installs\/nodejs\/[^/]+\//,
  /\/\.nodenv\/versions\/[^/]+\//,
];

export function versionedNode(p: string): boolean {
  return VERSION_MANAGERS.some((re) => re.test(p));
}

export function stableNode(
  execPath: string = process.execPath,
  exists: (p: string) => boolean = fs.existsSync,
): string {
  const m = CELLAR.exec(execPath);
  if (!m) return execPath;
  const link = `${m[1]}/opt/${m[2]}/bin/node`;
  return exists(link) ? link : execPath;
}
