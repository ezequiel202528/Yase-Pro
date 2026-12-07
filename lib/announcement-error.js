function getAnnouncementStorageError(error) {
    const code = String(error?.code || "");
    if (["PGRST205", "42P01"].includes(code)) {
        return {
            status: 503,
            message: "A tabela de avisos não existe no Supabase. Execute supabase/migrations/20261207210000_global_announcements.sql no SQL Editor.",
        };
    }
    if (["PGRST204", "42703"].includes(code)) {
        return {
            status: 503,
            message: "A tabela de avisos está desatualizada. Execute supabase/migrations/20261207210000_global_announcements.sql no SQL Editor.",
        };
    }
    if (code === "42501") {
        return {
            status: 503,
            message: "O servidor não tem permissão para acessar a tabela de avisos. Verifique a migração e as permissões no Supabase.",
        };
    }
    return {
        status: 502,
        message: "Não foi possível acessar a tabela de avisos no Supabase. Confira os logs da função na Vercel.",
    };
}

module.exports = { getAnnouncementStorageError };
