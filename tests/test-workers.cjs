function testWorkers(env = process.env) {
  return (
    (env.DEN_TEST_WORKERS ?? "").trim() || (env.DEN_GATE_WORKERS ?? "").trim()
  );
}
module.exports = { testWorkers };
