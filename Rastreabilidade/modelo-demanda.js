const ALIASES_MODELO = {
  PO: "PQS",
  KGS: "KG",
  KILO: "KG",
  KILOS: "KG",
  LTS: "L",
  LT: "L",
  LITRO: "L",
  LITROS: "L",
};

export function normalizarModeloDemanda(...partes) {
  const texto = partes
    .filter(Boolean)
    .join(" ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  const tokens = texto.match(/[A-Z]+|\d+/g) || [];

  return [...new Set(tokens.map((token) => ALIASES_MODELO[token] || token))]
    .sort()
    .join("|");
}
