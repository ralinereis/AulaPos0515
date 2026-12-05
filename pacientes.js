'use strict';
/* Tela de cadastro de pacientes */
(() => {
  const F = { busca: '', situacao: 'ativos' };
  let lista = [];

  async function carregar() {
    let consulta = sb.from('pacientes').select('*').order('nome');
    if (F.situacao === 'ativos') consulta = consulta.eq('ativo', true);
    if (F.situacao === 'inativos') consulta = consulta.eq('ativo', false);
    lista = await q(consulta);
  }

  function filtrados() {
    const b = F.busca.toLowerCase(), d = Fmt.dig(F.busca);
    return lista.filter(p => !b || p.nome.toLowerCase().includes(b) || (d && (p.cpf || '').includes(d)) || (d && Fmt.dig(p.telefone).includes(d)));
  }

  function desenharLista() {
    $('#pac-lista').innerHTML = UI.tabela([
      { t: 'Nome', f: p => `<strong>${esc(p.nome)}</strong>${p.ativo ? '' : ' ' + UI.selo('Inativo', 'Cancelado')}` },
      { t: 'Idade', f: p => esc(Fmt.idade(p.data_nascimento)) },
      { t: 'Telefone', f: p => esc(Fmt.tel(p.telefone)) },
      { t: 'E-mail', f: p => esc(p.email || '') },
      { t: 'Valor sessão', num: true, f: p => p.valor_sessao != null ? Fmt.moeda(p.valor_sessao) : '—' },
      { t: '', f: p => `<div class="acoes"><button class="btn pequeno" data-ver="${p.id}">Abrir</button>
          <a class="btn pequeno" href="#/agenda?paciente=${p.id}">Agendar</a></div>` },
    ], filtrados(), F.busca ? 'Nenhum paciente encontrado para a busca.' : 'Nenhum paciente cadastrado ainda.');
  }

  function formulario(p) {
    const novo = !p; p = p || { ativo: true };
    const m = UI.modal({
      titulo: novo ? 'Novo paciente' : `Editar – ${p.nome}`,
      corpo: `<form id="f-pac" class="grade">
        ${UI.campo('nome', 'Nome completo', { col: 'c12', obrigatorio: true, valor: p.nome })}
        ${UI.campo('cpf', 'CPF', { col: 'c4', valor: Fmt.cpf(p.cpf), attrs: 'data-mascara="cpf" inputmode="numeric"' })}
        ${UI.campo('data_nascimento', 'Data de nascimento', { col: 'c4', tipo: 'date', valor: p.data_nascimento })}
        ${UI.campo('valor_sessao', 'Valor da sessão (R$)', { col: 'c4', tipo: 'number', valor: p.valor_sessao, attrs: 'step="0.01" min="0"' })}
        ${UI.campo('telefone', 'Telefone / WhatsApp', { col: 'c6', obrigatorio: true, valor: Fmt.tel(p.telefone), attrs: 'data-mascara="tel" inputmode="tel"' })}
        ${UI.campo('email', 'E-mail', { col: 'c6', tipo: 'email', valor: p.email })}
        ${UI.campo('endereco', 'Endereço', { col: 'c12', valor: p.endereco })}
        ${UI.campo('responsavel', 'Responsável (se menor de idade)', { col: 'c12', valor: p.responsavel })}
        ${UI.texto('observacoes', 'Observações administrativas', { valor: p.observacoes })}
        <label class="check c12"><input type="checkbox" name="ativo"${p.ativo ? ' checked' : ''}> Paciente ativo</label>
        <p class="c12 muted pequeno-txt">Não registre aqui conteúdo clínico (evolução, diagnóstico): este cadastro é visto por toda a equipe.</p>
      </form>`,
      rodape: `${!novo && App.ehAdmin() ? '<button class="btn perigo esq" data-excluir>Excluir</button>' : ''}
        <button class="btn" data-fechar>Cancelar</button><button class="btn primario" type="submit" form="f-pac">Salvar</button>`,
    });
    const f = $('#f-pac', m.el);
    UI.aoEnviar(f, async d => {
      const e = {};
      if (d.nome.length < 3) e.nome = 'Informe o nome completo.';
      if (d.cpf && !Valida.cpf(d.cpf)) e.cpf = 'CPF inválido.';
      if (Fmt.dig(d.telefone).length < 10) e.telefone = 'Informe DDD + número.';
      if (d.email && !Valida.email(d.email)) e.email = 'E-mail inválido.';
      if (d.data_nascimento && d.data_nascimento > Fmt.hoje()) e.data_nascimento = 'Data no futuro.';
      if (d.data_nascimento && Fmt.idade(d.data_nascimento) < 18 && !d.responsavel) e.responsavel = 'Paciente menor de idade: informe o responsável.';
      if (UI.erros(f, e)) return;
      const reg = {
        nome: d.nome, cpf: Fmt.dig(d.cpf) || null, data_nascimento: d.data_nascimento || null,
        telefone: Fmt.dig(d.telefone), email: d.email.toLowerCase() || null, endereco: d.endereco || null,
        responsavel: d.responsavel || null, observacoes: d.observacoes || null, ativo: d.ativo,
        valor_sessao: d.valor_sessao === '' ? null : Number(d.valor_sessao),
      };
      if (novo) await q(sb.from('pacientes').insert(reg));
      else await q(sb.from('pacientes').update(reg).eq('id', p.id));
      m.fechar(); UI.aviso('Paciente salvo.'); await atualizar();
    }, $('[form=f-pac]', m.el));
    $('[data-excluir]', m.el)?.addEventListener('click', async () => {
      if (!await UI.confirmar(`Excluir o cadastro de ${p.nome}? Só é possível se não houver atendimentos.`, 'Excluir')) return;
      try { await q(sb.from('pacientes').delete().eq('id', p.id)); m.fechar(); UI.aviso('Paciente excluído.'); await atualizar(); }
      catch (err) { UI.aviso(err.message, 'erro'); }
    });
  }

  async function ficha(id) {
    const p = lista.find(x => x.id === id);
    const ags = await q(sb.from('agendamentos').select('inicio,status,valor,pago,modalidade').eq('paciente_id', id).order('inicio', { ascending: false }));
    const pend = ags.filter(a => a.status === 'Atendido' && !a.pago);
    const m = UI.modal({
      titulo: p.nome,
      corpo: `<p class="muted">${[p.cpf ? 'CPF ' + Fmt.cpf(p.cpf) : '', p.data_nascimento ? `${Fmt.idade(p.data_nascimento)} anos` : '', Fmt.tel(p.telefone), p.email].filter(Boolean).map(esc).join(' • ')}</p>
        ${p.responsavel ? `<p><b>Responsável:</b> ${esc(p.responsavel)}</p>` : ''}
        ${p.observacoes ? `<p class="pequeno-txt">${esc(p.observacoes)}</p>` : ''}
        <div class="numeros">
          <div class="numero"><b>${ags.filter(a => a.status === 'Atendido').length}</b><span>sessões atendidas</span></div>
          <div class="numero ${pend.length ? 'perigo' : 'ok'}"><b>${Fmt.moeda(pend.reduce((s, a) => s + Number(a.valor), 0))}</b><span>${pend.length} pagamento(s) pendente(s)</span></div>
        </div>
        <h3>Histórico</h3>
        ${UI.tabela([
          { t: 'Data', f: a => esc(Fmt.dataHora(a.inicio)) },
          { t: 'Situação', f: a => UI.selo(a.status) },
          { t: 'Valor', num: true, f: a => Fmt.moeda(a.valor) },
          { t: 'Pagamento', f: a => a.status === 'Cancelado' ? '—' : a.pago ? UI.selo('Pago', 'pago') : UI.selo('Pendente', 'pendente') },
        ], ags, 'Nenhum atendimento ainda.')}`,
      rodape: `<a class="btn esq" href="#/agenda?paciente=${p.id}">Agendar sessão</a><button class="btn primario" data-editar>Editar cadastro</button>`,
    });
    $('[data-editar]', m.el).onclick = () => { m.fechar(); formulario(p); };
    $$('a', m.el).forEach(a => a.addEventListener('click', () => m.fechar()));
  }

  async function atualizar() { await carregar(); desenharLista(); }

  App.tela('pacientes', {
    titulo: 'Pacientes',
    async abrir(box, params) {
      box.innerHTML = `<div class="cabecalho"><div><h1>Pacientes</h1><p>Cadastro dos pacientes da clínica.</p></div>
        <div class="acoes"><button class="btn primario" id="pac-novo">+ Novo paciente</button></div></div>
        <div class="filtros">
          <label class="campo" style="flex:1"><span>Buscar</span><input id="pac-busca" placeholder="Nome, CPF ou telefone" value="${esc(F.busca)}"></label>
          <label class="campo"><span>Situação</span><select id="pac-sit">
            <option value="ativos">Ativos</option><option value="inativos">Inativos</option><option value="todos">Todos</option></select></label>
        </div><div id="pac-lista"></div>`;
      $('#pac-sit').value = F.situacao;
      $('#pac-novo').onclick = () => formulario();
      $('#pac-busca').oninput = e => { F.busca = e.target.value; desenharLista(); };
      $('#pac-sit').onchange = async e => { F.situacao = e.target.value; await atualizar(); };
      $('#pac-lista').addEventListener('click', e => { const b = e.target.closest('[data-ver]'); if (b) ficha(b.dataset.ver).catch(err => UI.aviso(err.message, 'erro')); });
      await atualizar();
      if (params.novo) formulario();
    },
  });
})();
