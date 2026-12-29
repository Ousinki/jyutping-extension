var JyutHtmlSanitizer = (() => {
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

  // src/shared/html-sanitizer.js
  var html_sanitizer_exports = {};
  __export(html_sanitizer_exports, {
    ALLOWED_TAGS: () => ALLOWED_TAGS,
    DROPPED_TAGS: () => DROPPED_TAGS,
    safeHttpsUrl: () => safeHttpsUrl,
    sanitizeHtml: () => sanitizeHtml,
    sanitizeHtmlToFragment: () => sanitizeHtmlToFragment
  });
  var ALLOWED_TAGS = Object.freeze([
    "p",
    "br",
    "strong",
    "b",
    "em",
    "i",
    "del",
    "s",
    "code",
    "pre",
    "ul",
    "ol",
    "li",
    "blockquote",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "hr",
    "span",
    "a",
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td"
  ]);
  var DROPPED_TAGS = Object.freeze([
    "script",
    "style",
    "iframe",
    "frame",
    "frameset",
    "object",
    "embed",
    "applet",
    "template",
    "noscript",
    "noembed",
    "noframes",
    "xmp",
    "plaintext",
    "svg",
    "math",
    "link",
    "meta",
    "base",
    "title",
    "head",
    "form",
    "input",
    "button",
    "select",
    "option",
    "textarea",
    "audio",
    "video",
    "source",
    "track",
    "picture",
    "img",
    "canvas",
    "map",
    "area",
    "dialog",
    "slot",
    "portal"
  ]);
  var ALLOWED = new Set(ALLOWED_TAGS);
  var DROPPED = new Set(DROPPED_TAGS);
  var HTML_NS = "http://www.w3.org/1999/xhtml";
  var MAX_DEPTH = 64;
  var ELEMENT_NODE = 1;
  var TEXT_NODE = 3;
  function safeHttpsUrl(href) {
    if (typeof href !== "string") return null;
    const raw = href.trim();
    if (!/^https:\/\//i.test(raw)) return null;
    try {
      const url = new URL(raw);
      if (url.protocol !== "https:" || !url.hostname) return null;
      if (url.username || url.password) return null;
      return url.href;
    } catch {
      return null;
    }
  }
  function copySafeAttributes(src, out, tag) {
    if (tag === "a") {
      const href = safeHttpsUrl(src.getAttribute("href"));
      if (href) {
        out.setAttribute("href", href);
        out.setAttribute("target", "_blank");
        out.setAttribute("rel", "noopener noreferrer nofollow");
      }
    } else if (tag === "th" || tag === "td") {
      const align = (src.getAttribute("align") || "").toLowerCase();
      if (align === "left" || align === "right" || align === "center") out.setAttribute("align", align);
    } else if (tag === "ol") {
      const start = src.getAttribute("start") || "";
      if (/^-?\d{1,9}$/.test(start)) out.setAttribute("start", start);
    }
  }
  function rebuild(srcParent, outParent, doc, depth) {
    for (const node of Array.from(srcParent.childNodes)) {
      if (node.nodeType === TEXT_NODE) {
        outParent.appendChild(doc.createTextNode(node.nodeValue || ""));
        continue;
      }
      if (node.nodeType !== ELEMENT_NODE) continue;
      const tag = String(node.localName || "").toLowerCase();
      if (node.namespaceURI !== HTML_NS || DROPPED.has(tag)) continue;
      if (depth >= MAX_DEPTH) continue;
      if (ALLOWED.has(tag)) {
        const out = doc.createElement(tag);
        copySafeAttributes(node, out, tag);
        rebuild(node, out, doc, depth + 1);
        outParent.appendChild(out);
      } else {
        rebuild(node, outParent, doc, depth + 1);
      }
    }
  }
  function resolveDoc(doc) {
    const d = doc || (typeof document !== "undefined" ? document : null);
    if (!d || !d.defaultView || typeof d.defaultView.DOMParser !== "function") {
      throw new TypeError("sanitizeHtml needs a document with a DOMParser");
    }
    return d;
  }
  function sanitizeHtmlToFragment(html, doc) {
    const d = resolveDoc(doc);
    const fragment = d.createDocumentFragment();
    const parsed = new d.defaultView.DOMParser().parseFromString(String(html ?? ""), "text/html");
    if (parsed && parsed.body) rebuild(parsed.body, fragment, d, 0);
    return fragment;
  }
  function sanitizeHtml(html, doc) {
    const d = resolveDoc(doc);
    const holder = d.createElement("div");
    holder.appendChild(sanitizeHtmlToFragment(html, d));
    return holder.innerHTML;
  }
  return __toCommonJS(html_sanitizer_exports);
})();
