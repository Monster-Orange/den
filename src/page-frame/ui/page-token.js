(function () {
  "use strict";
  function withCsrfParam(url, token) {
    var u = new URL(String(url), location.href);
    u.searchParams.set("csrf", token);
    return u.pathname + u.search + u.hash;
  }
  window.denTokenGet = function (csrfToken, rawFetch, url, init) {
    return csrfToken(false).then(function (token) {
      var headers = token ? { "X-Den-CSRF": token } : {};
      return rawFetch(url, Object.assign({ headers: headers }, init));
    });
  };
  window.denWrapEventSource = function (csrfToken, sameOrigin) {
    if (typeof window.EventSource !== "function") return;
    var Native = window.EventSource;
    function Deferred(url, opts) {
      var target = document.createDocumentFragment();
      var self = this;
      var real = null;
      var closed = false;
      var heard = [];
      self.url = String(url);
      self.withCredentials = !!(opts && opts.withCredentials);
      self.readyState = 0;
      self.onopen = self.onmessage = self.onerror = null;
      self.addEventListener = function (type, fn, o) {
        heard.push([type, fn, o]);
        if (real) real.addEventListener(type, fn, o);
        else target.addEventListener(type, fn, o);
      };
      self.removeEventListener = function (type, fn, o) {
        if (real) real.removeEventListener(type, fn, o);
        target.removeEventListener(type, fn, o);
        heard = heard.filter(function (h) {
          return h[0] !== type || h[1] !== fn;
        });
      };
      self.dispatchEvent = function (e) {
        return (real || target).dispatchEvent(e);
      };
      self.close = function () {
        closed = true;
        self.readyState = 2;
        if (real) real.close();
      };
      var used = null;
      var reopened = false;
      function reopenOrFail(es, e) {
        if (closed || reopened || es.readyState !== 2 || e.denHeld) return;
        e.stopImmediatePropagation();
        reopened = true;
        self.readyState = 0;
        csrfToken(true).then(function (fresh) {
          if (closed) return;
          if (fresh && fresh !== used) return connect(fresh);
          self.readyState = 2;
          var held = new Event("error");
          held.denHeld = true;
          es.dispatchEvent(held);
        });
      }
      function connect(token) {
        used = token;
        var es = new Native(token ? withCsrfParam(url, token) : url, opts);
        real = es;
        es.addEventListener("error", function (e) {
          reopenOrFail(es, e);
        });
        heard.forEach(function (h) {
          es.addEventListener(h[0], h[1], h[2]);
        });
        ["open", "message", "error"].forEach(function (type) {
          es.addEventListener(type, function (e) {
            if (type === "open") reopened = false;
            self.readyState = es.readyState;
            var fn = self["on" + type];
            if (typeof fn === "function") fn.call(self, e);
          });
        });
      }
      csrfToken(false).then(function (token) {
        if (!closed) connect(token);
      });
    }
    function DenEventSource(url, opts) {
      if (!sameOrigin(String(url))) return new Native(url, opts);
      return new Deferred(url, opts);
    }
    DenEventSource.CONNECTING = 0;
    DenEventSource.OPEN = 1;
    DenEventSource.CLOSED = 2;
    DenEventSource.prototype = Native.prototype;
    window.EventSource = DenEventSource;
  };
})();
