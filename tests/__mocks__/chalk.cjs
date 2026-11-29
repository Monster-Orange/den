const noop = (s) => String(s ?? "");
const chalk = new Proxy(noop, { get: () => chalk });
module.exports = chalk;
