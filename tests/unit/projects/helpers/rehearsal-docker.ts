import * as fs from "node:fs";
import type { Docker } from "../../../../src/projects/rehearsal/docker";

interface Obj {
  labels: Record<string, string>;
}

export interface FakeOptions {
  failSql?: string;
  hangAt?: string;
  schemaDrifts?: boolean;
  noHealth?: boolean;
  failRmi?: boolean;
  timeOutAt?: string;
  engine?: string;
  appEnv?: string[];
  labels?: Record<string, string>;
}

const WRITE = new Set(["run", "build", "tag", "rm", "rmi"]);

export function fakeDocker(o: FakeOptions = {}) {
  const calls: string[][] = [];
  const containers = new Map<string, Obj>([
    ["shop-main-api-1", { labels: {} }],
    ["shop-main-db-1", { labels: {} }],
  ]);
  const networks = new Map<string, Obj>();
  const images = new Map<string, Obj>();
  let apiImage = "sha256:apiimage";
  let dumps = 0;
  const tags = new Map<string, string>();
  const stopped: string[] = [];
  const envs: { args: string[]; env: Record<string, string> }[] = [];
  const envFiles: string[] = [];
  const stdins: string[] = [];
  let onHung: () => void = () => {};
  const hung = new Promise<void>((r) => (onHung = r));

  const labelsIn = (args: string[]) =>
    Object.fromEntries(
      args.flatMap((a, i) =>
        args[i - 1] === "--label" ? [a.split(/=(.*)/s).slice(0, 2)] : [],
      ),
    ) as Record<string, string>;
  const matching = (map: Map<string, Obj>, args: string[]) => {
    const want = args.flatMap((a, i) =>
      args[i - 1] === "--filter" && a.startsWith("label=")
        ? [a.slice(6).split(/=(.*)/s)]
        : [],
    );
    return [...map]
      .filter(([, v]) => want.every(([k, x]) => v.labels[k!] === x))
      .map(([name]) => name)
      .join("\n");
  };
  const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1]!;

  const inspect = (id: string) => {
    const db = id === "c-db";
    return JSON.stringify([
      {
        Image: db ? "sha256:dbimage" : apiImage,
        Config: {
          Env: db
            ? ["POSTGRES_USER=app", "POSTGRES_PASSWORD=s3cret"]
            : (o.appEnv ?? ["DATABASE_URL=postgres://app:s3cret@db/app"]),
          Image: db ? "postgres:16" : "shop-main-api",
          Cmd: ["serve"],
          Labels: o.labels ?? {
            "den.stack.owner": "ours",
            "com.docker.compose.project.config_files": "/r/compose.yml",
          },
          Entrypoint: null,
          User: "",
          WorkingDir: "",
          Volumes: db ? { "/var/lib/postgresql/data": {} } : null,
          Healthcheck:
            db || o.noHealth ? null : { Test: ["CMD-SHELL", "curl /health"] },
        },
        NetworkSettings: {
          Networks: { n: { Aliases: db ? ["db"] : ["api"] } },
        },
      },
    ]);
  };

  const run: Docker = async (args, opts = {}) => {
    calls.push(args);
    envs.push({ args, env: opts.env ?? {} });
    const ok = (out = "") => ({ code: 0, out, err: "" });
    const [cmd, sub] = args;
    if (cmd === "version") return ok(o.engine ?? "29.5.2");
    if (o.timeOutAt && cmd === o.timeOutAt)
      return { code: 124, out: "", err: "" };
    if (cmd === "ps" && args.join(" ") === "ps -a -q")
      return ok(["c-api", "c-db", ...stopped].join("\n"));
    if (cmd === "ps") {
      if (args.some((a) => a.includes("com.docker.compose.service=api")))
        return ok("c-api");
      if (args.some((a) => a.includes("com.docker.compose.service=db")))
        return ok("c-db");
      return ok(matching(containers, args));
    }
    if (cmd === "inspect") {
      if (args.includes("{{.Image}}"))
        return ok(
          args
            .slice(3)
            .map((id) =>
              id === "c-api" ? apiImage : id === "c-db" ? "sha256:dbimage" : id,
            )
            .join("\n"),
        );
      if (args.includes("--format")) return ok("healthy");
      return ok(inspect(args[args.length - 1]!));
    }
    if (cmd === "network" && sub === "create") {
      networks.set(args[args.length - 1]!, { labels: labelsIn(args) });
      return ok();
    }
    if (cmd === "network" && sub === "ls") return ok(matching(networks, args));
    if (cmd === "network" && sub === "rm") {
      networks.delete(args[2]!);
      return ok();
    }
    if (cmd === "build") {
      images.set(after(args, "-t"), { labels: labelsIn(args) });
      return ok();
    }
    if (cmd === "image" && sub === "inspect") {
      const id = tags.get(args[args.length - 1]!);
      return id ? ok(id) : { code: 1, out: "", err: "" };
    }
    if (cmd === "tag") {
      tags.set(args[2]!, args[1]!);
      return ok();
    }
    if (cmd === "image" && sub === "ls") return ok(matching(images, args));
    if (cmd === "rmi") {
      if (o.failRmi) return { code: 1, out: "", err: "in use" };
      tags.delete(args[args.length - 1]!);
      images.delete(args[args.length - 1]!);
      return ok();
    }
    if (cmd === "run") {
      envFiles.push(fs.readFileSync(after(args, "--env-file"), "utf8"));
      containers.set(after(args, "--name"), { labels: labelsIn(args) });
      return ok();
    }
    if (cmd === "rm") {
      containers.delete(args[args.length - 1]!);
      return ok();
    }
    if (cmd === "exec" && args.includes("pg_dump"))
      return ok(
        `\\restrict r${++dumps}\ncreate table items;\n${o.schemaDrifts && dumps > 1 ? "alter table items;\n" : ""}`,
      );
    if (cmd === "exec" && opts.stdinFile) {
      const sql = fs.readFileSync(opts.stdinFile, "utf8");
      stdins.push(sql);
      if (o.hangAt && opts.stdinFile.endsWith(o.hangAt)) {
        onHung();
        return new Promise(() => {});
      }
      if (o.failSql && sql.includes(o.failSql))
        return { code: 3, out: "", err: "ERROR:  42601\nrow: s3cret\n" };
    }
    return ok();
  };

  return {
    run,
    hung,
    argv: () => calls,
    writes: () =>
      calls.filter(
        (a) =>
          WRITE.has(a[0]!) ||
          (a[0] === "network" && (a[1] === "create" || a[1] === "rm")),
      ),
    containers: () => [...containers.keys()],
    addContainer: (name: string, labels: Record<string, string>) =>
      containers.set(name, { labels }),
    redeploy: (image: string) => (apiImage = image),
    tags: () => [...tags.keys()],
    retag: (tag: string, image: string) => tags.set(tag, image),
    stoppedContainer: (image: string) => stopped.push(image),
    envs: () => envs,
    envFiles: () => envFiles,
    stdins: () => stdins,
    snapshot: () => [inspect("c-api"), inspect("c-db")],
    rehearsalLeftovers: () =>
      [...containers, ...networks, ...images]
        .filter(([, v]) => v.labels["den.rehearsal"])
        .map(([name]) => name),
  };
}
