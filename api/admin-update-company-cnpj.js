async function alterarCnpjUnidade(companyId, novoCnpjInput, token) {
    const cleanCnpj = String(novoCnpjInput || "").replace(/\D/g, "");
    if (cleanCnpj.length !== 14) {
        throw new Error("Digite um CNPJ válido com 14 dígitos.");
    }

    const response = await fetch("/api/admin-update-company-cnpj", {
        method: "PATCH",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
            companyId,
            newCnpj: cleanCnpj,
        }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(data?.error || "Não foi possível alterar o CNPJ.");
    }

    return data.empresa;
}