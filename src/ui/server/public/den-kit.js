import DenUI from "/kit/kit.js";

const sh = () => window.denShell;
const LS_CHANGELOG_SEEN = "__DEN_CLI__-changelog-seen";

async function api(method, url, body, { headers = {} } = {}) {
  const r = await fetch(url, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = {};
  try {
    data = await r.json();
  } catch {
    /* empty */
  }
  return { status: r.status, data };
}

DenUI.configure({
  lang: () => sh()?.lang?.() || document.documentElement.lang || "en",
  product: { name: "__DEN_TITLE__" },
  adapter: {
    changelog: () => fetch("/api/changelog").then((r) => r.json()),
    info: () => api("GET", "/api/report").then((r) => r.data || {}),
    diagnostics: () =>
      api("GET", "/api/report/diagnostics").then((r) => r.data || {}),
    preview: (form, headers) =>
      api("POST", "/api/report/preview", form, { headers }),
    send: (form, headers) => api("POST", "/api/report/send", form, { headers }),
    githubSend: (form, headers) =>
      api("POST", "/api/report/github-send", form, { headers }),
    githubPoll: (id) => api("GET", `/api/report/github-send/${id}`),
    saveDraft: (form, headers) =>
      api("POST", "/api/report/drafts", form, { headers }),
    shotShare: (repo) =>
      api(
        "GET",
        `/api/report/shot-share?repo=${encodeURIComponent(repo || "")}`,
      ).then((r) => (r.status === 200 ? r.data : null)),
  },
  whatsNew: {
    reportButton: () => sh()?.reportButton?.() ?? "",
    onClose: (latest) => {
      if (!latest) return;
      try {
        localStorage.setItem(LS_CHANGELOG_SEEN, latest);
      } catch {
        /* empty */
      }
    },
  },
  report: {
    busy: (action, run, opts) => sh()?.busyAction?.(action, run, opts),
    mine: () => sh()?.myReports?.(),
    page: () =>
      document.getElementById("den-shell")?.getAttribute("data-page") || "",
    library: "/vendor/html-to-image.js",
  },
});

export default DenUI;
