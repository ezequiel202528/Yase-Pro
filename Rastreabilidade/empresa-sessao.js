export async function obterEmpresaIdAutenticada(supabase) {
  if (!supabase?.auth?.getSession) {
    throw new Error("Cliente de autenticação não inicializado.");
  }

  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;

  const empresaId = data.session?.user?.app_metadata?.empresa_id;
  if (!empresaId) {
    throw new Error("Não foi possível identificar a unidade autenticada. Faça login novamente.");
  }

  return String(empresaId);
}
