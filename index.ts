// Edge Function "enviar-resumo" (Supabase) – envia o resumo diário da clínica por e-mail.
//
// Quem chama:
//   - o agendamento do banco (pg_cron), uma vez por hora, com o cabeçalho x-cron-secret;
//     a função só envia se a hora atual estiver entre os horários configurados na tela.
//   - o botão "Enviar teste agora" da tela de configuração (somente administrador logado).
//
// Segredos necessários (Edge Functions > Secrets):
//   RESEND_API_KEY   chave da conta https://resend.com
//   EMAIL_REMETENTE  ex.: "Clínica <onboarding@resend.dev>" (ou um endereço do seu domínio verificado)
//   CRON_SECRET      a mesma frase guardada no Vault pelo arquivo 02-email-diario.sql
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já existem automaticamente.

import { createClient } from "npm:@supabase/supabase-js@2";

const TZ = "America/Sao_Paulo";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

/** Partes da data/hora atuais no fuso de Brasília. */
function agoraBR(deslocDias = 0) {
  const d = new Date(Date.now() + deslocDias * 86400000);
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(d).map((x) => [x.type, x.value]),
  );
  return { data: `${p.year}-${p.month}-${p.day}`, hora: Number(p.hour) };
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const moeda = (n: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n || 0);
const hora = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const dataBR = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;

type Ag = { inicio: string; status: string; modalidade: string; valor: number; pago: boolean; pacientes: { nome: string } | null; membros: { nome: string } | null };

async function agendaDoDia(ymd: string): Promise<Ag[]> {
  // limites do dia em Brasília (UTC-3, sem horário de verão desde 2019)
  const { data, error } = await admin.from("agendamentos")
    .select("inicio,status,modalidade,valor,pago,pacientes(nome),membros(nome)")
    .gte("inicio", `${ymd}T00:00:00-03:00`).lt("inicio", `${ymd}T23:59:59.999-03:00`)
    .neq("status", "Cancelado").order("inicio");
  if (error) throw error;
  return (data ?? []) as unknown as Ag[];
}

function tabelaAgenda(titulo: string, itens: Ag[]) {
  if (!itens.length) return `<h3>${esc(titulo)}</h3><p style="color:#667">Nenhum atendimento agendado.</p>`;
  const linhas = itens.map((a) => `<tr><td>${hora(a.inicio)}</td><td>${esc(a.pacientes?.nome)}</td><td>${esc(a.membros?.nome ?? "—")}</td><td>${esc(a.modalidade)}</td><td>${esc(a.status)}</td></tr>`).join("");
  return `<h3>${esc(titulo)} (${itens.length})</h3><table cellpadding="6" style="border-collapse:collapse;width:100%;font-size:14px" border="1" bordercolor="#ddd">
    <tr style="background:#eef4f0"><th align="left">Hora</th><th align="left">Paciente</th><th align="left">Profissional</th><th align="left">Modalidade</th><th align="left">Situação</th></tr>${linhas}</table>`;
}

async function montarEmail(cfg: Record<string, unknown>) {
  const hoje = agoraBR(0).data, amanha = agoraBR(1).data;
  let html = `<div style="font-family:Arial,sans-serif;color:#223;max-width:720px"><h2 style="color:#4f7a66">${esc(cfg.assunto)}</h2><p>Gerado em ${dataBR(hoje)}.</p>`;
  if (cfg.incluir_agenda_hoje) html += tabelaAgenda(`Agenda de hoje – ${dataBR(hoje)}`, await agendaDoDia(hoje));
  if (cfg.incluir_agenda_amanha) html += tabelaAgenda(`Agenda de amanhã – ${dataBR(amanha)}`, await agendaDoDia(amanha));
  if (cfg.incluir_pendencias) {
    const { data, error } = await admin.from("agendamentos")
      .select("inicio,valor,pacientes(nome)").eq("status", "Atendido").eq("pago", false).order("inicio");
    if (error) throw error;
    const itens = (data ?? []) as unknown as Ag[];
    const total = itens.reduce((s, a) => s + Number(a.valor), 0);
    html += `<h3>Pagamentos pendentes (${itens.length}) – total ${moeda(total)}</h3>`;
    html += itens.length
      ? `<ul>${itens.map((a) => `<li>${new Intl.DateTimeFormat("pt-BR", { timeZone: TZ }).format(new Date(a.inicio))} – ${esc(a.pacientes?.nome)} – ${moeda(Number(a.valor))}</li>`).join("")}</ul>`
      : `<p style="color:#667">Nenhum pagamento pendente. 🎉</p>`;
  }
  html += `<p style="font-size:12px;color:#889;margin-top:24px">E-mail automático do sistema da clínica. Contém dados pessoais de pacientes: não encaminhe.</p></div>`;
  return html;
}

async function enviar(destinatarios: string[], assunto: string, html: string) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: Deno.env.get("EMAIL_REMETENTE") || "Clínica <onboarding@resend.dev>", to: destinatarios, subject: assunto, html }),
  });
  if (!r.ok) throw new Error(`Resend respondeu ${r.status}: ${await r.text()}`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  // 1) Quem está chamando?
  const cronSecret = Deno.env.get("CRON_SECRET");
  const ehCron = !!cronSecret && req.headers.get("x-cron-secret") === cronSecret;
  if (!ehCron) {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: u } = await admin.auth.getUser(token);
    if (!u?.user) return json({ erro: "Faça login." }, 401);
    const { data: m } = await admin.from("membros").select("papel,ativo").eq("user_id", u.user.id).maybeSingle();
    if (!m || !m.ativo || m.papel !== "admin") return json({ erro: "Somente o administrador pode enviar o teste." }, 403);
  }

  // 2) Configuração
  const { data: cfg, error } = await admin.from("email_config").select("*").eq("id", 1).single();
  if (error) return json({ erro: error.message }, 500);
  const destinatarios = (cfg.destinatarios as string[]).filter(Boolean);
  if (!destinatarios.length) return json({ erro: "Nenhum destinatário configurado." }, 400);

  let referencia: string | null = null;
  if (ehCron) {
    const { data: hoje, hora: h } = agoraBR();
    if (!cfg.ativo || !(cfg.horarios as number[]).includes(h)) return json({ enviado: false, motivo: "fora do horário" });
    referencia = `${hoje} ${String(h).padStart(2, "0")}h`;
    const { count } = await admin.from("email_envios").select("id", { count: "exact", head: true })
      .eq("referencia", referencia).eq("sucesso", true);
    if (count) return json({ enviado: false, motivo: "já enviado neste horário" });
  }

  // 3) Envio
  try {
    await enviar(destinatarios, String(cfg.assunto), await montarEmail(cfg));
    await admin.from("email_envios").insert({ origem: ehCron ? "agendado" : "teste", referencia, destinatarios, sucesso: true });
    return json({ enviado: true, destinatarios });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await admin.from("email_envios").insert({ origem: ehCron ? "agendado" : "teste", referencia, destinatarios, sucesso: false, erro: msg.slice(0, 1000) });
    return json({ erro: msg }, 502);
  }
});
