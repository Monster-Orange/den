(function () {
  "use strict";
  function topModal() {
    var open = [];
    try {
      open = [].slice.call(document.querySelectorAll("dialog:modal"));
    } catch (e) {
      return null;
    }
    if (open.length < 2) return open[0] || null;
    var hit = document.elementFromPoint(1, 1);
    var top = hit && hit.closest("dialog");
    return open.indexOf(top) >= 0 ? top : open[open.length - 1];
  }
  window.denToastPlace = function place(el) {
    var modal = topModal();
    el.removeAttribute("popover");
    if (!modal) {
      document.body.appendChild(el);
      return;
    }
    modal.appendChild(el);
    if (typeof el.showPopover === "function") {
      el.setAttribute("popover", "manual");
      el.showPopover();
    }
    modal.addEventListener(
      "close",
      function () {
        if (el.parentNode === modal) place(el);
      },
      { once: true },
    );
  };
})();
