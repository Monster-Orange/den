import dns from "node:dns";

const { resolve4 } = dns.Resolver.prototype;
dns.Resolver.prototype.resolve4 = function (host, ...rest) {
  if (host.endsWith(".den-test.example"))
    return rest.at(-1)(null, ["127.0.0.1"]);
  return resolve4.call(this, host, ...rest);
};
