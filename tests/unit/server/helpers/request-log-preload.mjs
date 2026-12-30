import { appendFileSync } from "node:fs";
import http from "node:http";

const file = process.env.DEN_TEST_REQUEST_LOG;
if (file) {
  const emit = http.Server.prototype.emit;
  http.Server.prototype.emit = function (event, ...args) {
    if (event === "request") {
      const [req, res] = args;
      const url = req.url ?? "";
      res.once("close", () =>
        appendFileSync(
          file,
          `${res.writableFinished ? res.statusCode : "cut"} ${url}\n`,
        ),
      );
    }
    return emit.call(this, event, ...args);
  };
}
