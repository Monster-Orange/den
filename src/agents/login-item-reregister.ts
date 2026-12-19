export async function reregisterLoginItems(): Promise<void> {
  const os = await import("os");
  const { spawnSync } = await import("child_process");
  const { readWebServiceConfig } = await import("../shared/den-config.js");
  const { getDistRoot } = await import("../shared/paths.js");
  const { serviceJobState } = await import("../doctor/doctor-where.js");
  const { hostLabel } = await import("../projects/service-command.js");
  const { rewriteLoginItemNode, reloadLoginItem } =
    await import("../shared/login-item-node.js");
  const home = os.homedir();
  const uid = process.getuid?.() ?? 0;
  const { label } = readWebServiceConfig(undefined, getDistRoot(), home);
  const web = serviceJobState(label, home, uid);
  if (web) rewriteLoginItemNode(web.plist);
  const host = serviceJobState(hostLabel(label), home, uid);
  if (!host || !rewriteLoginItemNode(host.plist)) return;
  await reloadLoginItem({
    label: hostLabel(label),
    plist: host.plist,
    domain: host.domain,
    run: async (argv) =>
      spawnSync(argv[0]!, argv.slice(1), { stdio: "ignore" }).status ?? 1,
  });
}
