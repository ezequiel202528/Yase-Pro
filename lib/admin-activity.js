async function insertAdminActivity(supabaseUrl, serviceRoleKey, activity) {
    const response = await fetch(`${supabaseUrl}/rest/v1/admin_activity`, {
        method: "POST",
        headers: {
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
            "Content-Type": "application/json",
            Prefer: "return=minimal",
        },
        body: JSON.stringify(activity),
    });

    if (!response.ok) {
        throw new Error(`Falha ao registrar atividade administrativa (HTTP ${response.status}).`);
    }
}

module.exports = { insertAdminActivity };
