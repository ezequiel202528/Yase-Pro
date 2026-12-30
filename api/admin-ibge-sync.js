const fs = require("fs");
const path = require("path");

const DEFAULT_IBGE_YEAR = 2022;
const DEFAULT_BAIRRO_LAYER = "CGMAT:qg_2022_650_bairro_agreg";
const DEFAULT_PERIMETER_LAYER = "CGMAT:qg_2022_705_areaurbanapormunicipiopfc_agreg";

const KNOWN_IBGE_CODES = {
    "cascavel|PR": "4104808",
};

const CASCAVEL_BASELINE_CD_BAIRROS = [
    "4104808001", "4104808002", "4104808004", "4104808005",
    "4104808007", "4104808008", "4104808009", "4104808010",
    "4104808012", "4104808014", "4104808016", "4104808017",
    "4104808018", "4104808019", "4104808021", "4104808022",
    "4104808023", "4104808024", "4104808025", "4104808026",
    "4104808027", "4104808028", "4104808030", "4104808031",
    "4104808033", "4104808034", "4104808035", "4104808036",
    "4104808037", "4104808038", "4104808039", "4104808040",
];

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

function parseBody(body) {
    if (typeof body !== "string") return body || {};
    try {
        return JSON.parse(body);
    } catch {
        return null;
    }
}

function normalizeSlug(val) {
    return String(val || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
}

function cleanCityName(raw) {
    return String(raw || "")
        .replace(/(?:\s*[/\-,]\s*|\s+)(?:AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\s*$/i, "")
        .trim();
}

function getCascavelBaseline() {
    try {
        const filePath = path.join(process.cwd(), "public", "geojson", "cascavel-bairros-oficiais.geojson");
        if (fs.existsSync(filePath)) {
            const gj = JSON.parse(fs.readFileSync(filePath, "utf8"));
            const codes = (gj?.features || [])
                .map((f) => String(f?.properties?.cd_bairro || "").trim())
                .filter(Boolean)
                .sort();
            if (codes.length > 0) {
                return {
                    ibgeAno: DEFAULT_IBGE_YEAR,
                    ibgeLayerRef: DEFAULT_BAIRRO_LAYER,
                    bairrosCount: codes.length,
                    cdBairros: codes,
                };
            }
        }
    } catch {
        // usa baseline embarcado abaixo
    }
    return {
        ibgeAno: DEFAULT_IBGE_YEAR,
        ibgeLayerRef: DEFAULT_BAIRRO_LAYER,
        bairrosCount: CASCAVEL_BASELINE_CD_BAIRROS.length,
        cdBairros: CASCAVEL_BASELINE_CD_BAIRROS,
    };
}

async function authorizeOwner(req, res) {
    const {
        SUPABASE_URL,
        SUPABASE_ANON_KEY,
        SUPABASE_SERVICE_ROLE_KEY,
        OWNER_AUTH_USER_ID,
    } = process.env;

    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY || !OWNER_AUTH_USER_ID) {
        sendError(res, 500, "Configuração administrativa incompleta no servidor.");
        return null;
    }

    const origin = req.headers.origin;
    if (origin) {
        try {
            if (new URL(origin).host !== req.headers.host) {
                sendError(res, 403, "Origem não autorizada.");
                return null;
            }
        } catch {
            sendError(res, 403, "Origem inválida.");
            return null;
        }
    }

    const accessToken = String(req.headers.authorization || "").match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) {
        sendError(res, 401, "Faça login como proprietário.");
        return null;
    }

    try {
        const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
            headers: {
                apikey: SUPABASE_ANON_KEY,
                Authorization: `Bearer ${accessToken}`,
            },
        });
        const user = await readJson(response);
        if (!response.ok || user?.id !== OWNER_AUTH_USER_ID) {
            sendError(res, 403, "Esta conta não pode gerenciar malhas IBGE.");
            return null;
        }
    } catch {
        sendError(res, 502, "Não foi possível validar a sessão proprietária.");
        return null;
    }

    return { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY };
}

async function fetchJsonWithTimeout(url, timeoutMs = 9000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            signal: controller.signal,
            headers: { Accept: "application/json" },
        });
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function fetchTextWithTimeout(url, timeoutMs = 9000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) return null;
        return await res.text();
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function discoverLatestIbgeLayers() {
    const capUrl = "https://geoservicos.ibge.gov.br/geoserver/ows?service=WFS&version=1.1.0&request=GetCapabilities";
    const xml = await fetchTextWithTimeout(capUrl, 9000);
    if (!xml) {
        return {
            ibgeReachable: false,
            latestYear: DEFAULT_IBGE_YEAR,
            latestBairroLayer: DEFAULT_BAIRRO_LAYER,
            latestPerimeterLayer: DEFAULT_PERIMETER_LAYER,
        };
    }

    let latestYear = DEFAULT_IBGE_YEAR;
    let latestBairroLayer = DEFAULT_BAIRRO_LAYER;
    let latestPerimeterLayer = DEFAULT_PERIMETER_LAYER;

    const bairroMatches = xml.match(/CGMAT:qg_(\d{4})_650_bairro(?:_agreg)?/g) || [];
    for (const fullName of bairroMatches) {
        const m = fullName.match(/qg_(\d{4})_/);
        const yr = m ? Number(m[1]) : 0;
        if (yr > latestYear || (yr === latestYear && fullName.endsWith("_agreg"))) {
            latestYear = yr;
            latestBairroLayer = fullName;
        }
    }

    let perimBestYear = DEFAULT_IBGE_YEAR;
    const perimMatches = xml.match(/CGMAT:qg_(\d{4})_705_areaurbanapormunicipiopfc(?:_agreg)?/g) || [];
    for (const fullName of perimMatches) {
        const m = fullName.match(/qg_(\d{4})_/);
        const yr = m ? Number(m[1]) : 0;
        if (yr > perimBestYear || (yr === perimBestYear && fullName.endsWith("_agreg"))) {
            perimBestYear = yr;
            latestPerimeterLayer = fullName;
        }
    }

    return {
        ibgeReachable: true,
        latestYear,
        latestBairroLayer,
        latestPerimeterLayer,
    };
}

async function fetchStoredMalhasMeta(supabaseUrl, serviceKey) {
    const query = new URLSearchParams({
        select: "mun_key,codigo_ibge,municipio,uf,ibge_layer_ref,ibge_ano,bairros_count,cd_bairros,ultima_verificacao_em,atualizado_em",
        order: "mun_key.asc",
    });
    const res = await fetch(`${supabaseUrl}/rest/v1/cobertura_malhas_ibge?${query}`, {
        headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
        },
    });
    const data = await readJson(res);
    if (!res.ok) {
        if (["42P01", "PGRST205"].includes(data?.code) || String(data?.message || "").includes("cobertura_malhas_ibge")) {
            return { migrationPending: true, rows: [] };
        }
        return { migrationPending: false, rows: [] };
    }
    return { migrationPending: false, rows: Array.isArray(data) ? data : [] };
}

async function fetchServedCities(supabaseUrl, serviceKey) {
    const cityMap = new Map();
    const addCity = (rawMun, rawUf, ibgeCode = null) => {
        const municipio = cleanCityName(rawMun);
        const uf = String(rawUf || "").trim().toUpperCase();
        const munSlug = normalizeSlug(municipio);
        if (!munSlug || uf.length !== 2) return;
        const munKey = `${munSlug}|${uf}`;
        const prev = cityMap.get(munKey);
        if (!prev) {
            cityMap.set(munKey, {
                munKey,
                munSlug,
                municipio,
                uf,
                codigoIbge: ibgeCode || KNOWN_IBGE_CODES[munKey] || null,
                volume: 1,
            });
        } else {
            prev.volume += 1;
            if (!prev.codigoIbge && ibgeCode) prev.codigoIbge = ibgeCode;
        }
    };

    // Garante Cascavel/PR como referência base
    addCity("Cascavel", "PR", "4104808");

    const fetchSafe = async (table, select, extra = {}) => {
        try {
            const q = new URLSearchParams({ select, limit: "1000", ...extra });
            const r = await fetch(`${supabaseUrl}/rest/v1/${table}?${q}`, {
                headers: {
                    apikey: serviceKey,
                    Authorization: `Bearer ${serviceKey}`,
                },
            });
            if (!r.ok) return [];
            const rows = await r.json();
            return Array.isArray(rows) ? rows : [];
        } catch {
            return [];
        }
    };

    const [empresasRows, areasRows, cargasRows] = await Promise.all([
        fetchSafe("empresas", "cidade,uf"),
        fetchSafe("areas_atendimento", "municipio,uf,codigo_ibge,ativo"),
        fetchSafe("cargas_demandas", "cidade,uf,status", {
            status: "in.(concluido,concluído,Concluido,Concluído,CONCLUIDO,CONCLUÍDO,finalizado,finalizada,FINALIZADO,FINALIZADA)",
        }),
    ]);

    for (const e of empresasRows) addCity(e.cidade, e.uf);
    for (const a of areasRows) {
        if (a.ativo !== false) addCity(a.municipio, a.uf, a.codigo_ibge);
    }
    for (const c of cargasRows) addCity(c.cidade, c.uf);

    return Array.from(cityMap.values())
        .sort((a, b) => b.volume - a.volume)
        .slice(0, 12);
}

async function resolveIbgeCodes(cities) {
    const ufs = Array.from(new Set(cities.filter((c) => !c.codigoIbge && c.uf).map((c) => c.uf)));
    const byUf = new Map();

    await Promise.all(
        ufs.map(async (uf) => {
            const rows = await fetchJsonWithTimeout(
                `https://servicodados.ibge.gov.br/api/v1/localidades/estados/${encodeURIComponent(uf)}/municipios`,
                7000,
            );
            if (!Array.isArray(rows)) return;
            const map = new Map();
            for (const m of rows) {
                const slug = normalizeSlug(m?.nome);
                if (slug && m?.id) map.set(slug, String(m.id));
            }
            byUf.set(uf, map);
        }),
    );

    for (const c of cities) {
        if (!c.codigoIbge && c.uf && byUf.has(c.uf)) {
            c.codigoIbge = byUf.get(c.uf).get(c.munSlug) || null;
        }
    }
    return cities;
}

async function inspectRemoteCityCodes(codigoIbge, bairroLayer) {
    if (!codigoIbge) return null;
    const url = `https://geoservicos.ibge.gov.br/geoserver/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=${encodeURIComponent(bairroLayer)}&CQL_FILTER=${encodeURIComponent(`cd_mun='${codigoIbge}'`)}&propertyName=cd_bairro,nm_bairro&outputFormat=application/json`;
    const gj = await fetchJsonWithTimeout(url, 8000);
    if (!gj || !Array.isArray(gj.features)) return null;
    const codes = gj.features
        .map((f) => String(f?.properties?.cd_bairro || f?.properties?.CD_BAIRRO || "").trim())
        .filter(Boolean)
        .sort();
    return {
        remoteCount: gj.features.length,
        remoteCodes: Array.from(new Set(codes)).sort(),
    };
}

function codesDiffer(a, b) {
    const sa = new Set(Array.isArray(a) ? a : []);
    const sb = new Set(Array.isArray(b) ? b : []);
    if (sa.size !== sb.size) return true;
    for (const item of sa) {
        if (!sb.has(item)) return true;
    }
    return false;
}

async function fetchFullCityGeoJsonFromIbge(city, layers) {
    if (!city?.codigoIbge) return null;
    const cql = encodeURIComponent(`cd_mun='${city.codigoIbge}'`);
    const bairroUrl = `https://geoservicos.ibge.gov.br/geoserver/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=${encodeURIComponent(layers.latestBairroLayer)}&CQL_FILTER=${cql}&outputFormat=application/json`;
    const perimUrl = `https://geoservicos.ibge.gov.br/geoserver/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=${encodeURIComponent(layers.latestPerimeterLayer)}&CQL_FILTER=${cql}&outputFormat=application/json`;

    const [bairrosGj, perimGj] = await Promise.all([
        fetchJsonWithTimeout(bairroUrl, 15000),
        fetchJsonWithTimeout(perimUrl, 12000),
    ]);

    if (!bairrosGj || !Array.isArray(bairrosGj.features) || bairrosGj.features.length === 0) {
        return null;
    }

    const cdBairros = Array.from(
        new Set(
            bairrosGj.features
                .map((f) => String(f?.properties?.cd_bairro || f?.properties?.CD_BAIRRO || "").trim())
                .filter(Boolean),
        ),
    ).sort();

    return {
        mun_key: city.munKey,
        codigo_ibge: city.codigoIbge,
        municipio: city.municipio,
        uf: city.uf,
        ibge_layer_ref: layers.latestBairroLayer,
        ibge_ano: layers.latestYear,
        bairros_count: bairrosGj.features.length,
        cd_bairros: cdBairros,
        bairros_geojson: bairrosGj,
        perimetro_geojson: perimGj && Array.isArray(perimGj.features) && perimGj.features.length ? perimGj : null,
        ultima_verificacao_em: new Date().toISOString(),
        atualizado_em: new Date().toISOString(),
    };
}

async function buildStatusReport(supabaseUrl, serviceKey) {
    const [stored, layers, servedRaw] = await Promise.all([
        fetchStoredMalhasMeta(supabaseUrl, serviceKey),
        discoverLatestIbgeLayers(),
        fetchServedCities(supabaseUrl, serviceKey),
    ]);

    const served = await resolveIbgeCodes(servedRaw);
    const storedByKey = new Map((stored.rows || []).map((r) => [r.mun_key, r]));
    const cascavelBase = getCascavelBaseline();

    const cities = await Promise.all(
        served.map(async (city) => {
            const saved = storedByKey.get(city.munKey) || null;
            const isCascavelLocal = !saved && city.munKey === "cascavel|PR";

            const localAno = saved ? Number(saved.ibge_ano || DEFAULT_IBGE_YEAR) : isCascavelLocal ? cascavelBase.ibgeAno : null;
            const localLayer = saved ? saved.ibge_layer_ref : isCascavelLocal ? cascavelBase.ibgeLayerRef : null;
            const localCodes = saved ? (Array.isArray(saved.cd_bairros) ? saved.cd_bairros : []) : isCascavelLocal ? cascavelBase.cdBairros : [];
            const localCount = saved ? Number(saved.bairros_count || localCodes.length) : isCascavelLocal ? cascavelBase.bairrosCount : 0;

            let remoteInfo = null;
            if (layers.ibgeReachable && city.codigoIbge) {
                remoteInfo = await inspectRemoteCityCodes(city.codigoIbge, layers.latestBairroLayer);
            }

            let needsUpdate = false;
            let reason = "Sincronizada com o IBGE vigente.";

            if (layers.ibgeReachable && layers.latestYear > (localAno || 0) && localAno !== null) {
                needsUpdate = true;
                reason = `Nova edição oficial do IBGE (${layers.latestYear}) disponível (base atual: ${localAno}).`;
            } else if (
                saved &&
                remoteInfo &&
                remoteInfo.remoteCount > 0 &&
                codesDiffer(remoteInfo.remoteCodes, localCodes)
            ) {
                needsUpdate = true;
                reason = `IBGE publicou alterações de bairros (${remoteInfo.remoteCount} no IBGE vs ${localCount} salvos no Supabase).`;
            } else if (!saved && !isCascavelLocal && remoteInfo && remoteInfo.remoteCount > 0) {
                reason = `Disponível no IBGE (${remoteInfo.remoteCount} bairros) para cache central no Supabase.`;
            } else if (isCascavelLocal) {
                reason = `Base local Cascavel/PR (${localCount} bairros • Censo ${localAno}) em dia com ${layers.latestBairroLayer}.`;
            } else if (!layers.ibgeReachable) {
                reason = "Não foi possível consultar o GeoServer do IBGE no momento.";
            }

            return {
                munKey: city.munKey,
                municipio: city.municipio,
                uf: city.uf,
                codigoIbge: city.codigoIbge,
                storedInSupabase: Boolean(saved),
                ibgeAnoAtual: localAno,
                ibgeLayerAtual: localLayer,
                localBairrosCount: localCount,
                remoteBairrosCount: remoteInfo?.remoteCount ?? null,
                atualizadoEm: saved?.atualizado_em || null,
                needsUpdate,
                reason,
            };
        }),
    );

    const outdatedCount = cities.filter((c) => c.needsUpdate).length;

    return {
        checkedAt: new Date().toISOString(),
        migrationPending: stored.migrationPending,
        ibgeReachable: layers.ibgeReachable,
        latestYear: layers.latestYear,
        latestBairroLayer: layers.latestBairroLayer,
        latestPerimeterLayer: layers.latestPerimeterLayer,
        outdatedCount,
        cities,
    };
}

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    if (!["GET", "POST"].includes(req.method)) {
        res.setHeader("Allow", "GET, POST");
        return sendError(res, 405, "Método não permitido.");
    }

    const config = await authorizeOwner(req, res);
    if (!config) return;

    try {
        if (req.method === "GET") {
            const report = await buildStatusReport(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY);
            return res.status(200).json(report);
        }

        const input = parseBody(req.body);
        if (!input) return sendError(res, 400, "Corpo da requisição inválido.");

        const requestedKeys = Array.isArray(input.munKeys)
            ? input.munKeys.map((k) => String(k || "").trim()).filter(Boolean)
            : null;

        const [layers, servedRaw] = await Promise.all([
            discoverLatestIbgeLayers(),
            fetchServedCities(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY),
        ]);
        const served = await resolveIbgeCodes(servedRaw);

        const targets = requestedKeys?.length
            ? served.filter((c) => requestedKeys.includes(c.munKey))
            : served;

        if (!targets.length) {
            return sendError(res, 404, "Nenhum município alvo encontrado para sincronização.");
        }

        const updated = [];
        const failed = [];

        for (const city of targets) {
            if (!city.codigoIbge) {
                failed.push({ munKey: city.munKey, reason: "Código IBGE não identificado." });
                continue;
            }
            const payload = await fetchFullCityGeoJsonFromIbge(city, layers);
            if (!payload) {
                failed.push({ munKey: city.munKey, reason: "O IBGE não retornou polígonos de bairros para este município." });
                continue;
            }

            const upsertRes = await fetch(
                `${config.SUPABASE_URL}/rest/v1/cobertura_malhas_ibge?on_conflict=mun_key`,
                {
                    method: "POST",
                    headers: {
                        apikey: config.SUPABASE_SERVICE_ROLE_KEY,
                        Authorization: `Bearer ${config.SUPABASE_SERVICE_ROLE_KEY}`,
                        "Content-Type": "application/json",
                        Prefer: "resolution=merge-duplicates,return=minimal",
                    },
                    body: JSON.stringify(payload),
                },
            );

            if (!upsertRes.ok) {
                const errBody = await readJson(upsertRes);
                return sendError(
                    res,
                    500,
                    errBody?.message || "Falha ao gravar a malha IBGE na tabela cobertura_malhas_ibge. Verifique se a migration SQL já foi executada.",
                );
            }

            updated.push({
                munKey: city.munKey,
                municipio: city.municipio,
                uf: city.uf,
                ibgeAno: payload.ibge_ano,
                bairrosCount: payload.bairros_count,
            });
        }

        const report = await buildStatusReport(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY);
        return res.status(200).json({
            message: updated.length
                ? `Malha IBGE sincronizada no Supabase para ${updated.length} município(s).`
                : "Nenhuma malha foi retornada pelo IBGE para os municípios selecionados.",
            updated,
            failed,
            report,
        });
    } catch (error) {
        console.error("Erro em /api/admin-ibge-sync:", error);
        return sendError(res, 500, error?.message || "Erro interno ao verificar/atualizar malha IBGE.");
    }
};
