(() => {
  const SUPABASE_URL = "https://gzojpxgpgjapsegerscb.supabase.co";
  const SUPABASE_ANON_KEY =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd6b2pweGdwZ2phcHNlZ2Vyc2NiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk4Nzc2MzUsImV4cCI6MjA4NTQ1MzYzNX0.vSaIuKyEuzNEGxFsawugLwtUpwWqYpCMP_a3JfWrY5s";

  const PORTAL_STORAGE_KEYS = {
    unit: "yase-unit-auth-v1",
    seller: "yase-seller-auth-v1",
    owner: "yase-owner-auth-v1",
  };

  const PORTAL_OPERATIONAL_KEYS = {
    unit: [
      "empresa_id",
      "user_cnpj",
      "nome_empresa",
      "nome_operador",
      "yase_user",
      "yase_colab",
      "yase_usuario_logado",
      "yase_usuario_nome",
      "usuario_nome",
      "yase_usuario_cargo",
      "yase_usuario_id",
      "active_carga_id",
      "active_nf",
      "modo_balcao_ativo",
      "currentOS",
    ],
    seller: [
      "yase_vendedor_logado",
      "yase_empresa_id",
    ],
    owner: [],
  };

  const watchedClients = new WeakSet();

  function safeParse(raw) {
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function detectPortalByPath(pathname = window.location.pathname) {
    const lower = String(pathname || "").toLowerCase();
    if (
      lower.includes("loginvendedor") ||
      lower.includes("painelvendedor") ||
      lower.includes("historicodemandas")
    ) {
      return "seller";
    }
    if (lower.includes("adminempresas")) {
      return "owner";
    }
    return "unit";
  }

  function getTabId() {
    let tabId = window.sessionStorage.getItem("yase_tab_id");
    if (!tabId) {
      tabId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      window.sessionStorage.setItem("yase_tab_id", tabId);
    }
    return tabId;
  }

  function rotateTabId() {
    const tabId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem("yase_tab_id", tabId);
    return tabId;
  }

  function getStorageKey(portal = "unit") {
    const baseKey = PORTAL_STORAGE_KEYS[portal] || PORTAL_STORAGE_KEYS.unit;
    return `${baseKey}:${getTabId()}`;
  }

  function removePortalAuthKeys(portal = "unit") {
    const baseKey = PORTAL_STORAGE_KEYS[portal] || PORTAL_STORAGE_KEYS.unit;
    const toRemove = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const k = window.sessionStorage.key(i);
      if (k && (k === baseKey || k.startsWith(`${baseKey}:`))) {
        toRemove.push(k);
      }
    }
    toRemove.forEach((k) => window.sessionStorage.removeItem(k));
  }

  function createSupabaseClient(portal = "unit", overrides = {}) {
    if (!window.supabase || typeof window.supabase.createClient !== "function") {
      throw new Error("SDK do Supabase não carregado.");
    }
    if (overrides.freshTab) {
      resetTabSession(portal);
    }
    const url = String(overrides.url || SUPABASE_URL).trim();
    const key = String(overrides.anonKey || SUPABASE_ANON_KEY).trim();
    const storageKey = overrides.storageKey || getStorageKey(portal);

    return window.supabase.createClient(url, key, {
      auth: {
        storage: window.sessionStorage,
        storageKey,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
  }

  function clearPortalContext(portal = "unit") {
    const keys = PORTAL_OPERATIONAL_KEYS[portal] || [];
    keys.forEach((key) => window.sessionStorage.removeItem(key));
  }

  function clearAuthStorage(portal = "unit") {
    removePortalAuthKeys(portal);
    clearPortalContext(portal);
  }

  function resetTabSession(portal = "unit") {
    clearAuthStorage(portal);
    rotateTabId();
  }

  function isManagerRole(nivelPermissao) {
    const normalized = String(nivelPermissao || "").trim().toLowerCase();
    return (
      normalized === "gestor" ||
      normalized === "gerente" ||
      normalized === "admin"
    );
  }

  function saveUnitSession({ user, company, cnpjDigitado = "" }) {
    clearPortalContext("unit");

    const empresaId = String(company?.id || user?.empresa_id || "").trim();
    const safeUser = { ...user, empresa_id: empresaId };

    window.sessionStorage.setItem("nome_operador", safeUser.nome_completo || "");
    window.sessionStorage.setItem("empresa_id", empresaId);
    window.sessionStorage.setItem(
      "user_cnpj",
      cnpjDigitado || company?.cnpj || "",
    );
    window.sessionStorage.setItem("nome_empresa", company?.nome_fantasia || "");

    if (isManagerRole(safeUser.nivel_permissao)) {
      window.sessionStorage.setItem("yase_user", JSON.stringify(safeUser));
    } else {
      window.sessionStorage.setItem("yase_colab", JSON.stringify(safeUser));
    }
  }

  function updateUnitOperator(user, expectedEmpresaId) {
    const empresaId = String(user?.empresa_id || "").trim();
    if (!empresaId || (expectedEmpresaId && empresaId !== String(expectedEmpresaId))) {
      throw new Error("O operador não pertence à unidade autenticada.");
    }

    window.sessionStorage.setItem("empresa_id", empresaId);
    window.sessionStorage.setItem("nome_operador", user.nome_completo || "");
    if (isManagerRole(user.nivel_permissao)) {
      window.sessionStorage.setItem("yase_user", JSON.stringify(user));
      window.sessionStorage.removeItem("yase_colab");
    } else {
      window.sessionStorage.setItem("yase_colab", JSON.stringify(user));
      window.sessionStorage.removeItem("yase_user");
    }
  }

  function saveSellerSession({ user, company }) {
    clearPortalContext("seller");
    const empresaId = String(company?.id || user?.empresa_id || "").trim();
    const vendedor = { ...user, empresa_id: empresaId };
    window.sessionStorage.setItem(
      "yase_vendedor_logado",
      JSON.stringify(vendedor),
    );
    window.sessionStorage.setItem("yase_empresa_id", empresaId);
  }

  function getUnitUser() {
    return (
      safeParse(window.sessionStorage.getItem("yase_user")) ||
      safeParse(window.sessionStorage.getItem("yase_colab")) ||
      null
    );
  }

  function getSellerUser() {
    return safeParse(window.sessionStorage.getItem("yase_vendedor_logado"));
  }

  function getUnitEmpresaId() {
    const user = getUnitUser();
    const id =
      user?.empresa_id || window.sessionStorage.getItem("empresa_id") || "";
    const trimmed = String(id).trim();
    return trimmed && trimmed !== "null" && trimmed !== "undefined"
      ? trimmed
      : null;
  }

  function getSellerEmpresaId() {
    const seller = getSellerUser();
    const id =
      seller?.empresa_id ||
      window.sessionStorage.getItem("yase_empresa_id") ||
      "";
    const trimmed = String(id).trim();
    return trimmed && trimmed !== "null" && trimmed !== "undefined"
      ? trimmed
      : null;
  }

  async function logout(
    sb,
    { portal = detectPortalByPath(), redirectTo } = {},
  ) {
    const fallbackRedirect =
      portal === "seller" ? "LoginVendedor.html" : "login.html";
    clearAuthStorage(portal);
    rotateTabId();
    if (redirectTo !== false) {
      window.location.replace(redirectTo || fallbackRedirect);
    }
  }

  async function requireTenantSession(
    sb,
    { portal = detectPortalByPath(), loginUrl, redirectOnInvalid = true } = {},
  ) {
    const fallbackLogin =
      loginUrl || (portal === "seller" ? "LoginVendedor.html" : "login.html");

    if (!sb?.auth?.getSession) {
      if (redirectOnInvalid) window.location.replace(fallbackLogin);
      return null;
    }

    const { data, error } = await sb.auth.getSession();
    const session = data?.session || null;
    const jwtEmpresaId = session?.user?.app_metadata?.empresa_id
      ? String(session.user.app_metadata.empresa_id).trim()
      : null;

    if (error || !session || !jwtEmpresaId) {
      if (redirectOnInvalid) {
        await logout(sb, { portal, redirectTo: fallbackLogin });
      }
      return null;
    }

    const profile = portal === "seller" ? getSellerUser() : getUnitUser();
    if (!profile || String(profile.empresa_id || "").trim() !== jwtEmpresaId) {
      if (redirectOnInvalid) {
        await logout(sb, { portal, redirectTo: fallbackLogin });
      }
      return null;
    }

    if (portal === "seller") {
      const sellerEmpresaId = window.sessionStorage.getItem("yase_empresa_id");
      if (sellerEmpresaId && String(sellerEmpresaId).trim() !== jwtEmpresaId) {
        if (redirectOnInvalid) {
          await logout(sb, { portal, redirectTo: fallbackLogin });
        }
        return null;
      }
      window.sessionStorage.setItem("yase_empresa_id", jwtEmpresaId);
    } else {
      window.sessionStorage.setItem("empresa_id", jwtEmpresaId);
    }

    try {
      const { data: companyStatusRow, error: companyStatusError } = await sb
        .from("empresas")
        .select("status")
        .eq("id", jwtEmpresaId)
        .maybeSingle();

      if (
        !companyStatusError &&
        String(companyStatusRow?.status || "ativo").trim().toLowerCase() === "bloqueado"
      ) {
        if (redirectOnInvalid) {
          await logout(sb, {
            portal,
            redirectTo: `${fallbackLogin}?empresa_bloqueada=1`,
          });
        }
        return null;
      }
    } catch (_statusErr) {
      // Coluna status ainda não migrada ou erro transitório: não interrompe sessão ativa
    }

    if (!watchedClients.has(sb)) {
      watchedClients.add(sb);
      sb.auth.onAuthStateChange((event, nextSession) => {
        const nextEmpresaId = nextSession?.user?.app_metadata?.empresa_id
          ? String(nextSession.user.app_metadata.empresa_id).trim()
          : null;

        if (
          event === "SIGNED_OUT" ||
          (nextSession && nextEmpresaId !== jwtEmpresaId)
        ) {
          clearAuthStorage(portal);
          window.location.replace(fallbackLogin);
        }
      });
    }

    return {
      session,
      empresaId: jwtEmpresaId,
      user: profile,
    };
  }

  function getActiveAccessToken(portal = detectPortalByPath()) {
    const orderedPortals = [portal, "unit", "seller", "owner"];
    for (const currentPortal of orderedPortals) {
      const exactKey = getStorageKey(currentPortal);
      const exactSession = safeParse(window.sessionStorage.getItem(exactKey));
      if (exactSession?.access_token) return exactSession.access_token;

      const baseKey = PORTAL_STORAGE_KEYS[currentPortal];
      if (!baseKey) continue;
      for (let i = 0; i < window.sessionStorage.length; i += 1) {
        const k = window.sessionStorage.key(i);
        if (k && (k === baseKey || k.startsWith(`${baseKey}:`))) {
          const session = safeParse(window.sessionStorage.getItem(k));
          if (session?.access_token) return session.access_token;
        }
      }
    }
    return null;
  }

  window.YaseSession = {
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    PORTAL_STORAGE_KEYS,
    detectPortalByPath,
    getTabId,
    getStorageKey,
    createSupabaseClient,
    clearPortalContext,
    clearAuthStorage,
    resetTabSession,
    saveUnitSession,
    updateUnitOperator,
    saveSellerSession,
    getUnitUser,
    getSellerUser,
    getUnitEmpresaId,
    getSellerEmpresaId,
    requireTenantSession,
    logout,
    getActiveAccessToken,
  };
})();
