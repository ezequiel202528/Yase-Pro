(function initYaseFavicon() {
  var FALLBACK_PNG = "/favicon-32x32.png";
  var FALLBACK_ICO = "/favicon.ico";

  function obterUrlPersonalizada() {
    try {
      if (typeof window.YASE_LOGO_URL === "string" && window.YASE_LOGO_URL.trim()) {
        return window.YASE_LOGO_URL.trim();
      }
      var meta = document.querySelector('meta[name="yase-logo-url"]');
      if (meta && typeof meta.content === "string" && meta.content.trim()) {
        return meta.content.trim();
      }
      if (window.localStorage) {
        var stored = window.localStorage.getItem("yase_logo_url");
        if (stored && stored.trim()) return stored.trim();
      }
    } catch (_err) {
      // Ignora indisponibilidade de storage em contextos restritos
    }
    return "";
  }

  function ehUrlSegura(url) {
    return /^(https?:\/\/|\/|data:image\/)/i.test(url);
  }

  function aplicarCacheBusting(url) {
    if (/^data:/i.test(url)) return url;
    var sep = url.indexOf("?") === -1 ? "?" : "&";
    return url + sep + "v=" + Date.now();
  }

  function garantirLink(rel, href, type, sizes) {
    var selector = 'link[rel="' + rel + '"]' + (sizes ? '[sizes="' + sizes + '"]' : "");
    var link = document.head.querySelector(selector);
    if (!link) {
      link = document.createElement("link");
      link.rel = rel;
      if (sizes) link.sizes = sizes;
      document.head.appendChild(link);
    }
    if (type) link.type = type;
    link.href = href;
  }

  function atualizarFaviconComUrl(url) {
    var finalUrl = aplicarCacheBusting(url);
    var probe = new Image();
    probe.onload = function () {
      if (!document.head) return;
      garantirLink("icon", finalUrl, null, "32x32");
      garantirLink("icon", finalUrl, null, null);
      garantirLink("shortcut icon", finalUrl, null, null);
      garantirLink("apple-touch-icon", finalUrl, null, "180x180");
    };
    probe.onerror = function () {
      // Mantém silenciosamente os ícones estáticos já carregados no <head>
      if (!document.head) return;
      if (!document.head.querySelector('link[rel="icon"]')) {
        garantirLink("icon", FALLBACK_PNG, "image/png", "32x32");
        garantirLink("shortcut icon", FALLBACK_ICO, "image/x-icon", null);
      }
    };
    probe.src = finalUrl;
  }

  var urlCustom = obterUrlPersonalizada();
  if (urlCustom && ehUrlSegura(urlCustom)) {
    atualizarFaviconComUrl(urlCustom);
  }
})();
