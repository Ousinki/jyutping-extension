var JyutPopoverDismiss = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/shared/popover-dismiss.js
  var popover_dismiss_exports = {};
  __export(popover_dismiss_exports, {
    createPopoverDismiss: () => createPopoverDismiss,
    getPopoverDismiss: () => getPopoverDismiss
  });
  function createPopoverDismiss({ win = typeof window !== "undefined" ? window : void 0 } = {}) {
    if (!win) throw new TypeError("window is required");
    const entries = /* @__PURE__ */ new Set();
    function openEntries() {
      return [...entries].filter((e) => {
        try {
          return e.isOpen();
        } catch {
          return false;
        }
      });
    }
    function closeAll(reason = "programmatic", keep = null) {
      let n = 0;
      for (const e of openEntries()) {
        if (e === keep) continue;
        try {
          e.close(reason);
          n += 1;
        } catch (err) {
        }
      }
      return n;
    }
    function isInside(entry, event) {
      const path = typeof event.composedPath === "function" ? event.composedPath() : [];
      if (path.length) return path.some((node) => node && node.nodeType === 1 && entry.contains(node));
      return entry.contains(event.target);
    }
    function onPointerDown(event) {
      for (const e of openEntries()) {
        if (!isInside(e, event)) {
          try {
            e.close("outside");
          } catch (err) {
          }
        }
      }
    }
    function onKeyDown(event) {
      if (event.key !== "Escape" && event.key !== "Esc") return;
      if (closeAll("escape") > 0) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }
    function onFocusIn(event) {
      for (const e of openEntries()) {
        if (!isInside(e, event)) {
          try {
            e.close("focus");
          } catch (err) {
          }
        }
      }
    }
    function onBlur(event) {
      if (event.target === win || event.target === win.document) closeAll("blur");
    }
    win.addEventListener("pointerdown", onPointerDown, true);
    win.addEventListener("mousedown", onPointerDown, true);
    win.addEventListener("touchstart", onPointerDown, { capture: true, passive: true });
    win.addEventListener("keydown", onKeyDown, true);
    win.addEventListener("focusin", onFocusIn, true);
    win.addEventListener("blur", onBlur);
    function register({ root, isOpen, close }) {
      const roots = typeof root === "function" ? null : (Array.isArray(root) ? root : [root]).filter(Boolean);
      const contains = typeof root === "function" ? root : (node) => roots.some((r) => r === node || typeof r.contains === "function" && r.contains(node));
      const entry = { contains, isOpen, close };
      entries.add(entry);
      return {
        opened: () => closeAll("another", entry),
        unregister: () => entries.delete(entry)
      };
    }
    function destroy() {
      win.removeEventListener("pointerdown", onPointerDown, true);
      win.removeEventListener("mousedown", onPointerDown, true);
      win.removeEventListener("touchstart", onPointerDown, { capture: true });
      win.removeEventListener("keydown", onKeyDown, true);
      win.removeEventListener("focusin", onFocusIn, true);
      win.removeEventListener("blur", onBlur);
      entries.clear();
    }
    return { register, closeAll, destroy, size: () => entries.size };
  }
  var shared = null;
  function getPopoverDismiss() {
    if (!shared) shared = createPopoverDismiss();
    return shared;
  }
  return __toCommonJS(popover_dismiss_exports);
})();
