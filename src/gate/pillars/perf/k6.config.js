
export const options = {
  vus: 10,
  duration: "30s",

  thresholds: {
    http_req_duration: ["p(95)<500"],

    http_req_failed: ["rate<0.01"],

    "http_req_duration{name:health}": ["p(90)<300"],
  },

  stages: [
    { duration: "30s", target: 20 },
    { duration: "1m", target: 20 },
    { duration: "30s", target: 0 },
  ],

  tags: {
    test_type: "load",
  },

  summaryTrendStats: ["avg", "min", "med", "max", "p(90)", "p(95)", "p(99)"],

  http: {
    timeout: "30s",
  },


  scenarios: {
    constant_load: {
      executor: "constant-vus",
      vus: 10,
      duration: "1m",
      tags: { scenario: "constant" },
    },

    ramping_load: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "30s", target: 50 },
        { duration: "1m", target: 50 },
        { duration: "30s", target: 0 },
      ],
      tags: { scenario: "ramping" },
    },


  },
};

export function getEnvironment() {
  const env = __ENV.E2E_ENVIRONMENT || "local";
  const configPath = `./config/environments/${env}.json`;

  return {
    name: env,
    baseUrl: __ENV.API_BASE_URL || "http://localhost:3000",
    apiTimeout: parseInt(__ENV.API_TIMEOUT || "30000", 10),
  };
}

export function getAuthToken() {
  return __ENV.AUTH_TOKEN || "";
}
