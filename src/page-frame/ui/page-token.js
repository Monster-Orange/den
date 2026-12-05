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
    var P = Object.create(Native.prototype);
    var states = new WeakMap();
    function own(self, name, value) {
      Object.defineProperty(self, name, {
        value: value,
        writable: true,
        configurable: true,
        enumerable: true,
      });
    }
    function connect(self, st, token) {
      st.used = token;
      var es = new Native(
        token ? withCsrfParam(self.url, token) : self.url,
        st.opts,
      );
      st.real = es;
      es.addEventListener("error", function (e) {
        if (st.closed || st.reopened || es.readyState !== 2 || e.denHeld)
          return;
        e.stopImmediatePropagation();
        st.reopened = true;
        self.readyState = 0;
        csrfToken(true).then(function (fresh) {
          if (st.closed) return;
          if (fresh && fresh !== st.used) return connect(self, st, fresh);
          self.readyState = 2;
          var held = new Event("error");
          held.denHeld = true;
          es.dispatchEvent(held);
        });
      });
      st.heard.forEach(function (h) {
        es.addEventListener(h[0], h[1], h[2]);
      });
      ["open", "message", "error"].forEach(function (type) {
        es.addEventListener(type, function (e) {
          if (type === "open") st.reopened = false;
          self.readyState = es.readyState;
          var fn = self["on" + type];
          if (typeof fn === "function") fn.call(self, e);
        });
      });
    }
    P.addEventListener = function (type, fn, o) {
      var st = states.get(this);
      st.heard.push([type, fn, o]);
      if (st.real) st.real.addEventListener(type, fn, o);
      else st.target.addEventListener(type, fn, o);
    };
    P.removeEventListener = function (type, fn, o) {
      var st = states.get(this);
      if (st.real) st.real.removeEventListener(type, fn, o);
      st.target.removeEventListener(type, fn, o);
      st.heard = st.heard.filter(function (h) {
        return h[0] !== type || h[1] !== fn;
      });
    };
    P.dispatchEvent = function (e) {
      var st = states.get(this);
      return (st.real || st.target).dispatchEvent(e);
    };
    P.close = function () {
      var st = states.get(this);
      st.closed = true;
      this.readyState = 2;
      if (st.real) st.real.close();
    };
    function DenEventSource(url, opts) {
      if (!sameOrigin(String(url))) return new Native(url, opts);
      var self = this;
      var st = {
        opts: opts,
        target: document.createDocumentFragment(),
        real: null,
        closed: false,
        heard: [],
        used: null,
        reopened: false,
      };
      states.set(self, st);
      own(self, "url", String(url));
      own(self, "withCredentials", !!(opts && opts.withCredentials));
      own(self, "readyState", 0);
      own(self, "onopen", null);
      own(self, "onmessage", null);
      own(self, "onerror", null);
      csrfToken(false).then(function (token) {
        if (!st.closed) connect(self, st, token);
      });
    }
    DenEventSource.CONNECTING = 0;
    DenEventSource.OPEN = 1;
    DenEventSource.CLOSED = 2;
    DenEventSource.prototype = P;
    P.constructor = DenEventSource;
    window.EventSource = DenEventSource;
  };
})();
