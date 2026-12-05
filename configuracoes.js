'use strict';
/* Configurações (somente administrador): e-mail diário e equipe */
(() => {
  async function cartaoEmail() {
    const [cfg, envios] = await Promise.all([
      q(sb.from('email_config').select('*').eq('id', 1).single()),
      q(sb.from('email_envios').select('*').order('enviado_em', { ascending: false }).limit(15)),
    ]);
    const horas = [...Array(24).keys()];
    return `<div class="cartao"><h2>📧 E-mail diário</h2>
      <p class="muted">Envia automaticamente um resumo com a agenda e os pagamentos pendentes, uma ou mais vezes por dia (horário de Brasília).</p>
      <form id="f-email" class="grade">
        <label class="check c12"><input type="checkbox" name="ativo"${cfg.ativo ? ' checked' : ''}> <b>Envio automático ligado</b></label>
        ${UI.campo('destinatarios', 'Enviar para (separe vários e-mails com vírgula)', { col: 'c12', valor: cfg.destinatarios.join(', '), obrigatorio: true, attrs: 'placeholder="recepcao@clinica.com.br, dra.maria@clinica.com.br"' })}
        <div class="campo c12"><span>Horários de envio (marque pelo menos um)</span>
          <div class="chips" id="chips-horas">${horas.map(h => `<label class="chip${cfg.horarios.includes(h) ? ' on' : ''}"><input type="checkbox" data-hora="${h}"${cfg.horarios.includes(h) ? ' checked' : ''}> ${p2(h)}h</label>`).join('')}</div></div>
        ${UI.campo('assunto', 'Assunto do e-mail', { col: 'c12', valor: cfg.assunto, obrigatorio: true })}
        <div class="campo c12"><span>O que incluir</span>
          <label class="check"><input type="checkbox" name="incluir_agenda_hoje"${cfg.incluir_agenda_hoje ? ' checked' : ''}> Agenda do dia</label>
          <label class="check"><input type="checkbox" name="incluir_agenda_amanha"${cfg.incluir_agenda_amanha ? ' checked' : ''}> Agenda de amanhã</label>
          <label class="check"><input type="checkbox" name="incluir_pendencias"${cfg.incluir_pendencias ? ' checked' : ''}> Pacientes atendidos com pagamento pendente</label></div>
        <div class="c12 acoes"><button class="btn primario" type="submit">Salvar configuração</button>
          <button class="btn" type="button" id="btn-teste">Enviar teste agora</button>
          <span class="muted pequeno-txt">Última alteração: ${esc(Fmt.dataHora(cfg.atualizado_em))}</span></div>
      </form>
      <p class="alerta info" style="margin-top:14px">O e-mail contém nomes de pacientes. Envie apenas para endereços da própria clínica (LGPD).</p>
      <h3 style="margin-top:18px">Últimos envios</h3>
      ${UI.tabela([
        { t: 'Quando', f: e => esc(Fmt.dataHora(e.enviado_em)) },
        { t: 'Tipo', f: e => esc(e.origem === 'teste' ? 'Teste' : 'Automático') },
        { t: 'Para', f: e => `<span class="pequeno-txt">${esc(e.destinatarios.join(', '))}</span>` },
        { t: 'Resultado', f: e => e.sucesso ? UI.selo('Enviado', 'pago') : `${UI.selo('Falhou', 'pendente')} <span class="pequeno-txt muted">${esc(e.erro || '')}</span>` },
      ], envios, 'Nenhum envio ainda.')}</div>`;
  }

  async function cartaoEquipe() {
    const membros = await q(sb.from('membros').select('*').order('nome'));
    return `<div class="cartao"><h2>👥 Equipe</h2>
      <p class="muted">Para incluir uma pessoa: no Supabase, abra <b>Authentication → Users → Add user → Create new user</b>, informe o e-mail e uma senha provisória e marque <b>Auto Confirm User</b>. Ela aparece aqui como <b>Bloqueado</b>: clique em <b>Editar</b> e marque “Acesso liberado”. Depois ela pode trocar a senha em “Alterar senha”.</p>
      ${UI.tabela([
        { t: 'Nome', f: m => `<strong>${esc(m.nome)}</strong>` },
        { t: 'E-mail', f: m => esc(m.email) },
        { t: 'Perfil', f: m => esc(m.papel === 'admin' ? 'Administrador(a)' : 'Equipe') },
        { t: 'Acesso', f: m => m.ativo ? UI.selo('Liberado', 'pago') : UI.selo('Bloqueado', 'pendente') },
        { t: '', f: m => `<button class="btn pequeno" data-membro="${m.user_id}">Editar</button>` },
      ], membros)}</div>`;
  }

  function editarMembro(m) {
    const md = UI.modal({
      titulo: `Editar – ${m.email}`, tamanho: 'pequeno',
      corpo: `<form id="f-mem" class="grade">${UI.campo('nome', 'Nome exibido', { col: 'c12', valor: m.nome, obrigatorio: true })}
        ${UI.selecao('papel', 'Perfil', [{ v: 'equipe', t: 'Equipe (agenda, pacientes e financeiro)' }, { v: 'admin', t: 'Administrador(a) (tudo + configurações e exclusões)' }], { col: 'c12', valor: m.papel, vazio: false })}
        <label class="check c12"><input type="checkbox" name="ativo"${m.ativo ? ' checked' : ''}> Acesso liberado</label></form>`,
      rodape: `<button class="btn" data-fechar>Cancelar</button><button class="btn primario" type="submit" form="f-mem">Salvar</button>`,
    });
    const f = $('#f-mem', md.el);
    UI.aoEnviar(f, async d => {
      if (d.nome.length < 2) return UI.erros(f, { nome: 'Informe o nome.' });
      await q(sb.from('membros').update({ nome: d.nome, papel: d.papel, ativo: d.ativo }).eq('user_id', m.user_id));
      md.fechar(); UI.aviso('Equipe atualizada.'); App.rota();
    }, $('[form=f-mem]', md.el));
  }

  App.tela('configuracoes', {
    titulo: 'Configurações', soAdmin: true,
    async abrir(box) {
      const [email, equipe] = await Promise.all([cartaoEmail(), cartaoEquipe()]);
      box.innerHTML = `<div class="cabecalho"><div><h1>Configurações</h1><p>Envio de e-mail e acesso da equipe.</p></div></div>${email}<div id="cfg-equipe">${equipe}</div>`;

      $('#chips-horas').addEventListener('change', e => e.target.closest('.chip')?.classList.toggle('on', e.target.checked));
      const f = $('#f-email');
      UI.aoEnviar(f, async d => {
        const lista = d.destinatarios.split(/[,;\s]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
        const horarios = $$('[data-hora]', f).filter(c => c.checked).map(c => Number(c.dataset.hora));
        const e = {};
        if (!lista.length) e.destinatarios = 'Informe pelo menos um e-mail.';
        else if (lista.some(x => !Valida.email(x))) e.destinatarios = `E-mail inválido: ${lista.find(x => !Valida.email(x))}`;
        if (!d.assunto) e.assunto = 'Informe o assunto.';
        if (UI.erros(f, e)) return;
        if (!horarios.length) throw new Error('Marque pelo menos um horário de envio.');
        await q(sb.from('email_config').update({
          ativo: d.ativo, destinatarios: lista, horarios, assunto: d.assunto,
          incluir_agenda_hoje: d.incluir_agenda_hoje, incluir_agenda_amanha: d.incluir_agenda_amanha, incluir_pendencias: d.incluir_pendencias,
        }).eq('id', 1));
        UI.aviso('Configuração de e-mail salva.'); App.rota();
      });
      $('#btn-teste').onclick = async e => {
        const b = e.target; b.disabled = true; b.textContent = 'Enviando…';
        try {
          const { data, error } = await sb.functions.invoke('enviar-resumo', { body: { origem: 'teste' } });
          if (error) {
            let msg = error.message;
            try { msg = (await error.context.json()).erro || msg; } catch (_) { /* sem corpo */ }
            throw new Error(/Failed to send a request|Failed to fetch/i.test(msg) ? 'A função "enviar-resumo" ainda não foi publicada no Supabase (veja o LEIA-ME, passo 5).' : msg);
          }
          UI.aviso(`E-mail de teste enviado para ${data.destinatarios.join(', ')}.`);
        } catch (err) { UI.aviso(err.message, 'erro'); }
        finally { b.disabled = false; b.textContent = 'Enviar teste agora'; App.rota(); }
      };
      const membros = await q(sb.from('membros').select('*'));
      $('#cfg-equipe').addEventListener('click', e => {
        const b = e.target.closest('[data-membro]');
        if (b) editarMembro(membros.find(m => m.user_id === b.dataset.membro));
      });
    },
  });
})();
