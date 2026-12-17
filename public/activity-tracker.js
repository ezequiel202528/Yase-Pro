(() => {
    const originalFetch = window.fetch.bind(window);
    const recentReads = new Map();

    function accessTokenFromStorage() {
        try {
            if (window.YaseSession?.getActiveAccessToken) {
                return window.YaseSession.getActiveAccessToken();
            }
            const portalKeys = [
                "yase-unit-auth-v1",
                "yase-seller-auth-v1",
                "yase-owner-auth-v1",
            ];
            for (const baseKey of portalKeys) {
                for (let index = 0; index < sessionStorage.length; index += 1) {
                    const key = sessionStorage.key(index);
                    if (!key || (key !== baseKey && !key.startsWith(`${baseKey}:`))) continue;
                    const session = JSON.parse(sessionStorage.getItem(key) || "{}");
                    if (session?.access_token) return session.access_token;
                }
            }
        } catch (error) {
            console.error("Não foi possível ler a sessão para registrar a atividade.", error);
        }
        return null;
    }

    function recordActivity(activity, token) {
        if (!token) return;
        originalFetch("/api/admin-activity", {
            method: "POST",
            headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(activity),
            keepalive: true,
        }).then((response) => {
            if (!response.ok) {
                console.error(`Falha ao registrar atividade (HTTP ${response.status}).`);
            }
        }).catch((error) => {
            console.error("Falha ao enviar atividade administrativa.", error);
        });
    }

    function isDuplicateRead(key) {
        const now = Date.now();
        for (const [recentKey, timestamp] of recentReads) {
            if (now - timestamp > 5000) recentReads.delete(recentKey);
        }
        if (now - (recentReads.get(key) || 0) < 3000) return true;
        recentReads.set(key, now);
        return false;
    }

    window.fetch = function trackedFetch(input, init) {
        const requestUrl = input instanceof Request ? input.url : String(input);
        const requestMethod = String(
            init?.method || (input instanceof Request ? input.method : "GET"),
        ).toUpperCase();
        const requestHeaders = new Headers(
            init?.headers || (input instanceof Request ? input.headers : undefined),
        );
        const match = requestMethod === "GET"
            ? requestUrl.match(/^https:\/\/gzojpxgpgjapsegerscb\.supabase\.co\/rest\/v1\/([^/?]+)/i)
            : null;

        return originalFetch(input, init).then((response) => {
            if (match && response.ok) {
                const entityTable = decodeURIComponent(match[1]);
                const url = new URL(requestUrl);
                const key = `${url.pathname}${url.search}`;
                if (!isDuplicateRead(key)) {
                    const token = requestHeaders.get("authorization")?.replace(/^Bearer\s+/i, "")
                        || accessTokenFromStorage();
                    response.clone().json().then((payload) => {
                        const rows = Array.isArray(payload) ? payload : [payload];
                        const recordIds = rows
                            .filter((row) => row && typeof row === "object" && row.id != null)
                            .map((row) => String(row.id).slice(0, 128))
                            .slice(0, 100);
                        recordActivity({
                            source: "view",
                            action: "DATA_READ",
                            entityTable,
                            recordIds,
                            recordCount: rows.length,
                            page: window.location.pathname,
                        }, token);
                    }).catch((error) => {
                        console.error("Não foi possível identificar os registros consultados.", error);
                        recordActivity({
                            source: "view",
                            action: "DATA_READ",
                            entityTable,
                            recordIds: [],
                            recordCount: 0,
                            page: window.location.pathname,
                        }, token);
                    });
                }
            }
            return response;
        });
    };

    window.addEventListener("load", () => {
        recordActivity({
            source: "view",
            action: "PAGE_VIEW",
            page: window.location.pathname,
        }, accessTokenFromStorage());
    }, { once: true });
})();
