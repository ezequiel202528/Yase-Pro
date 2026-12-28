/**
 * Script de Automação Mobile Idempotente (Appium / UiAutomator2 / XCUITest + Edge Function)
 * Protocolo W3C WebDriver nativo (sem dependências pesadas extras no projeto web).
 *
 * Variáveis de ambiente esperadas para execução mobile:
 *   APPIUM_SERVER_URL=http://127.0.0.1:4723
 *   AUTOMATION_PLATFORM=android | ios
 *   SUPABASE_URL=https://gzojpxgpgjapsegerscb.supabase.co
 *   MOBILE_ACCESS_TOKEN=<jwt_do_vendedor>
 *   TARGET_CNPJ=00.000.000/0001-00
 *   TARGET_LAT=-24.9557
 *   TARGET_LNG=-53.4552
 */

import { randomUUID } from "node:crypto";

const APPIUM_URL = (process.env.APPIUM_SERVER_URL || "http://127.0.0.1:4723").replace(/\/$/, "");
const PLATFORM = (process.env.AUTOMATION_PLATFORM || "android").toLowerCase();
const SUPABASE_URL = (process.env.SUPABASE_URL || "https://gzojpxgpgjapsegerscb.supabase.co").replace(/\/$/, "");

function buildAppiumCapabilities(platform) {
  if (platform === "ios") {
    return {
      capabilities: {
        alwaysMatch: {
          platformName: "iOS",
          "appium:automationName": "XCUITest",
          "appium:deviceName": process.env.IOS_DEVICE_NAME || "iPhone 15",
          "appium:platformVersion": process.env.IOS_PLATFORM_VERSION || "17.0",
          "appium:browserName": process.env.MOBILE_APP_URL ? "Safari" : undefined,
          "appium:bundleId": process.env.IOS_BUNDLE_ID || undefined,
          "appium:newCommandTimeout": 120,
        },
      },
    };
  }

  return {
    capabilities: {
      alwaysMatch: {
        platformName: "Android",
        "appium:automationName": "UiAutomator2",
        "appium:deviceName": process.env.ANDROID_DEVICE_NAME || "Android Emulator",
        "appium:browserName": process.env.MOBILE_APP_URL ? "Chrome" : undefined,
        "appium:appPackage": process.env.ANDROID_APP_PACKAGE || undefined,
        "appium:appActivity": process.env.ANDROID_APP_ACTIVITY || undefined,
        "appium:newCommandTimeout": 120,
      },
    },
  };
}

async function wdFetch(path, method = "GET", body = undefined) {
  const res = await fetch(`${APPIUM_URL}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Appium ${method} ${path} -> ${res.status}: ${JSON.stringify(data)}`);
  return data.value ?? data;
}

/**
 * Executa a chamada à Edge Function com a MESMA chave de idempotência UUID v4
 * em todas as tentativas, garantindo zero duplicidade em quedas de rede.
 */
export async function dispatchCnpjWithIdempotency({
  cnpj,
  latitude = -24.9557,
  longitude = -53.4552,
  accessToken = process.env.MOBILE_ACCESS_TOKEN,
  idempotencyKey = randomUUID(),
  maxRetries = 3,
}) {
  if (!accessToken) {
    throw new Error("MOBILE_ACCESS_TOKEN é obrigatório para autenticar na Edge Function.");
  }

  const payload = {
    idempotencyKey,
    cnpj,
    latitude,
    longitude,
  };

  let lastError = null;
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/processar-cnpj-mobile`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
          "x-idempotency-key": idempotencyKey,
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok || res.status === 400 || res.status === 409) {
        return { status: res.status, idempotencyKey, data: json };
      }
      lastError = new Error(`HTTP ${res.status}: ${json?.error || "Erro transitório"}`);
    } catch (err) {
      lastError = err;
    }

    if (attempt < maxRetries) {
      await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }

  throw lastError || new Error("Falha após retentativas idempotentes.");
}

/**
 * Fluxo UI Appium (Android UiAutomator2 / iOS XCUITest) para PainelVendedor.html / App Híbrido
 */
export async function runAppiumCnpjFlow({
  appUrl = process.env.MOBILE_APP_URL || "",
  cnpj = process.env.TARGET_CNPJ || "",
  latitude = Number(process.env.TARGET_LAT || -24.9557),
  longitude = Number(process.env.TARGET_LNG || -53.4552),
}) {
  const session = await wdFetch("/session", "POST", buildAppiumCapabilities(PLATFORM));
  const sessionId = session.sessionId;
  const idempotencyKey = randomUUID();

  try {
    // Define geolocalização simulada no dispositivo Android/iOS via WebDriver
    await wdFetch(`/session/${sessionId}/location`, "POST", {
      location: { latitude, longitude, altitude: 781 },
    }).catch(() => {});

    if (appUrl) {
      await wdFetch(`/session/${sessionId}/url`, "POST", { url: appUrl });
    }

    const findEl = async (accessibilityId) => {
      try {
        return await wdFetch(`/session/${sessionId}/element`, "POST", {
          using: "accessibility id",
          value: accessibilityId,
        });
      } catch {
        return await wdFetch(`/session/${sessionId}/element`, "POST", {
          using: "css selector",
          value: `[data-testid="${accessibilityId}"]`,
        });
      }
    };

    const inputEl = await findEl("cnpj-mobile-input");
    const inputId = inputEl.ELEMENT || inputEl["element-6066-11e4-a52e-4f735466cecf"];
    await wdFetch(`/session/${sessionId}/element/${inputId}/value`, "POST", { text: cnpj });

    const submitEl = await findEl("cnpj-mobile-submit");
    const submitId = submitEl.ELEMENT || submitEl["element-6066-11e4-a52e-4f735466cecf"];
    await wdFetch(`/session/${sessionId}/element/${submitId}/click`, "POST", {});

    return { ok: true, platform: PLATFORM, idempotencyKey, cnpj, latitude, longitude };
  } finally {
    await wdFetch(`/session/${sessionId}`, "DELETE").catch(() => {});
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("appium-cnpj-sync.mjs")) {
  if (process.env.RUN_APPIUM_UI === "1") {
    runAppiumCnpjFlow({})
      .then((out) => console.log("Appium OK:", out))
      .catch((err) => {
        console.error("Erro Appium:", err);
        process.exit(1);
      });
  } else if (process.env.MOBILE_ACCESS_TOKEN && process.env.TARGET_CNPJ) {
    dispatchCnpjWithIdempotency({
      cnpj: process.env.TARGET_CNPJ,
      latitude: Number(process.env.TARGET_LAT || -24.9557),
      longitude: Number(process.env.TARGET_LNG || -53.4552),
    })
      .then((out) => console.log("Idempotency Dispatch OK:", JSON.stringify(out, null, 2)))
      .catch((err) => {
        console.error("Erro Dispatch:", err);
        process.exit(1);
      });
  }
}
