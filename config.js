// =====================================================================
//  Configuração do site – preencha com os dados do SEU projeto Supabase
//  (Supabase > Project Settings > API Keys / Data API).
//
//  A chave abaixo é a chave PÚBLICA (publishable ou "anon"). Ela pode ficar
//  no GitHub: quem protege os dados são as regras de segurança do banco.
//  NUNCA coloque aqui a chave secreta (secret / service_role).
// =====================================================================
window.CLINICA_CONFIG = {
  supabaseUrl: 'https://SEU-PROJETO.supabase.co',
  supabaseKey: 'COLE-AQUI-A-CHAVE-PUBLICA',
  nomeClinica: 'Clínica de Psicologia',
  minutosInatividade: 60, // sai sozinho após esse tempo sem uso
};
