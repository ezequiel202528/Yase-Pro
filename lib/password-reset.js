const { createHash } = require("node:crypto");
const { getServiceKeyHeaders } = require("./admin-activity");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sendError(res, status, message) {
    return res.status(status).json({ error: message });
}

async function readJson(response) {
    const text = await response.text();
    if (!text) return null;
    try {
        return JSON.parse(text);
    } catch {
        return { message: text };
    }
}

function parseJsonBody(body) {
    if (body == null) return {};
    if (typeof body !== "string") return body;
    try {
        return JSON.parse(body);
    } catch {
        return null;
    }
}

function isValidOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return true;
    try {
        return new URL(origin).host === req.headers.host;
    } catch {
        return false;
    }
}

function normalizeEmail(value) {
    return String(value || "").trim().toLowerCase();
}

function isValidEmail(email) {
    return Boolean(email && email.length <= 254 && EMAIL_PATTERN.test(email));
}

function sha256Hex(value) {
    return createHash("sha256").update(String(value || "")).digest("hex");
}

function getClientIp(req) {
    return String(req.headers["x-forwarded-for"] || "unknown")
        .split(",")[0]
        .trim();
}

async function checkRateLimit(supabaseUrl, serviceRoleKey, rawKey) {
    const keyHash = sha256Hex(rawKey);
    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/check_auth_login_rate_limit`, {
        method: "POST",
        headers: getServiceKeyHeaders(serviceRoleKey, {
            "Content-Type": "application/json",
        }),
        body: JSON.stringify({ p_key_hash: keyHash }),
    });
    const payload = await readJson(response);
    if (!response.ok) {
        throw new Error(payload?.message || "Falha ao verificar limite de tentativas.");
    }
    return payload === true;
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
    }[char]));
}

module.exports = {
    sendError,
    readJson,
    parseJsonBody,
    isValidOrigin,
    normalizeEmail,
    isValidEmail,
    sha256Hex,
    getClientIp,
    checkRateLimit,
    escapeHtml,
};
