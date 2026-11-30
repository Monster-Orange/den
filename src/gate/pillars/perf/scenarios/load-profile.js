
export const baselineLoad = {
  executor: "constant-vus",
  vus: 10,
  duration: "2m",
  tags: { test_type: "baseline" },
};

export const stressTest = {
  executor: "ramping-vus",
  startVUs: 0,
  stages: [
    { duration: "2m", target: 50 },
    { duration: "5m", target: 100 },
    { duration: "2m", target: 200 },
    { duration: "5m", target: 200 },
    { duration: "2m", target: 0 },
  ],
  tags: { test_type: "stress" },
};

export const spikeTest = {
  executor: "ramping-vus",
  startVUs: 0,
  stages: [
    { duration: "30s", target: 10 },
    { duration: "10s", target: 200 },
    { duration: "1m", target: 200 },
    { duration: "10s", target: 10 },
    { duration: "30s", target: 10 },
    { duration: "10s", target: 0 },
  ],
  tags: { test_type: "spike" },
};

export const soakTest = {
  executor: "constant-vus",
  vus: 50,
  duration: "30m",
  tags: { test_type: "soak" },
};

export const breakpointTest = {
  executor: "ramping-arrival-rate",
  startRate: 10,
  timeUnit: "1s",
  preAllocatedVUs: 50,
  maxVUs: 500,
  stages: [
    { duration: "1m", target: 10 },
    { duration: "1m", target: 20 },
    { duration: "1m", target: 40 },
    { duration: "1m", target: 80 },
    { duration: "1m", target: 160 },
    { duration: "1m", target: 320 },
  ],
  tags: { test_type: "breakpoint" },
};

export const peakTrafficTest = {
  executor: "ramping-vus",
  startVUs: 0,
  stages: [
    { duration: "5m", target: 100 },
    { duration: "15m", target: 100 },
    { duration: "5m", target: 0 },
  ],
  tags: { test_type: "peak" },
};
