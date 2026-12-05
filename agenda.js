'use strict';
/* Tela de agenda: semana com horários, clique no horário vazio para agendar */
(() => {
  const ALTURA = 64;                 // px por hora (igual ao CSS)
  const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const STATUS = ['Agendado', 'Atendido', 'Faltou', 'Cancelado'];
  const FORMAS = ['PIX', 'Dinheiro', 'Cartão de crédito', 'Cartão de débito', 'Transferência'];
  const A = { segunda: inicioSemana(new Date()), profissional: '', eventos: [], pacientes: [], profs: [] };

  function inicioSemana(d) {
    const x = new Date(d); x.setHours(0, 0, 0, 0);
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // segunda-feira
    return x;
  }
  const maisDias = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

  async function carregar() {
    const fim = maisDias(A.segunda, 7);
    let c = sb.from('agendamentos').select('*, pacientes(nome), membros(nome)')
      .gte('inicio', A.segunda.toISOString()).lt('inicio', fim.toISOString()).order('inicio');
    if (A.profissional) c = c.eq('profissional_id', A.profissional);
    A.eventos = await q(c);
  }

  function htmlEvento(ev, posicionar, hIni) {
    const ini = new Date(ev.inicio);
    const estilo = posicionar
      ? ` style="top:${((ini.getHours() + ini.getMinutes() / 60) - hIni) * ALTURA}px;height:${Math.max(ev.duracao_min / 60 * ALTURA - 2, 20)}px"` : '';
    const pg = ev.status === 'Cancelado' ? '' : ev.pago ? '<span class="pg" title="Pago">💲</span>' : (ev.status === 'Atendido' ? '<span class="pg" title="Pagamento pendente">⏳</span>' : '');
    return `<div class="evento ${esc(ev.status)}" data-ev="${ev.id}"${estilo}>${pg}<b>${esc(ev.pacientes?.nome || '—')}</b>
      ${Fmt.hm(ini)} • ${esc(ev.status)}${ev.membros ? `<br><span class="pequeno-txt">${esc(ev.membros.nome)}</span>` : ''}</div>`;
  }

  function desenhar() {
    const hojeStr = Fmt.hoje();
    let hIni = 7, hFim = 21;
    for (const ev of A.eventos) {
      const d = new Date(ev.inicio);
      hIni = Math.min(hIni, d.getHours());
      hFim = Math.max(hFim, Math.ceil(d.getHours() + (d.getMinutes() + ev.duracao_min) / 60));
    }
    hFim = Math.min(hFim, 24);
    const dias = [...Array(7)].map((_, i) => maisDias(A.segunda, i));
    const fim = dias[6];
    $('#ag-titulo').textContent = `${A.segunda.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })} – ${fim.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' })}`;

    let h = `<div class="cab"></div>` + dias.map(d => `<div class="cab${Fmt.ymd(d) === hojeStr ? ' hoje' : ''}">${DIAS[d.getDay()]}<br><b>${d.getDate()}/${d.getMonth() + 1}</b></div>`).join('');
    h += `<div class="horas">${[...Array(hFim - hIni)].map((_, i) => `<div class="hora">${p2(hIni + i)}:00</div>`).join('')}</div>`;
    for (const d of dias) {
      const ymd = Fmt.ymd(d);
      const evs = A.eventos.filter(ev => Fmt.ymd(new Date(ev.inicio)) === ymd);
      h += `<div class="dia">${[...Array(hFim - hIni)].map((_, i) => `<div class="slot" data-slot="${ymd}T${p2(hIni + i)}:00" title="Agendar ${Fmt.data(ymd)} às ${p2(hIni + i)}:00"></div>`).join('')}
        ${evs.map(ev => htmlEvento(ev, true, hIni)).join('')}</div>`;
    }
    $('#ag-semana').innerHTML = h;

    // versão para celular: lista por dia
    $('#ag-lista').innerHTML = dias.map(d => {
      const ymd = Fmt.ymd(d), evs = A.eventos.filter(ev => Fmt.ymd(new Date(ev.inicio)) === ymd);
      return `<h3>${DIAS[d.getDay()]}, ${d.toLocaleDateString('pt-BR')}${ymd === hojeStr ? ' (hoje)' : ''}</h3>
        ${evs.length ? evs.map(ev => htmlEvento(ev, false)).join('') : '<p class="muted pequeno-txt">Livre</p>'}`;
    }).join('');

    const ativos = A.eventos.filter(e => e.status !== 'Cancelado');
    $('#ag-resumo').textContent = `${ativos.length} sessão(ões) na semana • ${ativos.filter(e => e.status === 'Atendido').length} atendida(s) • ${ativos.filter(e => e.status === 'Atendido' && !e.pago).length} sem pagamento`;
  }

  async function atualizar() { await carregar(); desenhar(); }

  function formulario(ev, sugestao = {}) {
    const novo = !ev;
    const ini = ev ? new Date(ev.inicio) : null;
    const pac = A.pacientes.find(p => p.id === (ev?.paciente_id || sugestao.paciente));
    ev = ev || {
      paciente_id: sugestao.paciente || '', profissional_id: A.profissional || App.usuario.user_id,
      duracao_min: 50, modalidade: 'Presencial', status: 'Agendado', valor: pac?.valor_sessao ?? '', pago: false,
    };
    const listaPac = A.pacientes.map(p => ({ v: p.id, t: p.nome }));
    if (!novo && !A.pacientes.some(p => p.id === ev.paciente_id)) listaPac.push({ v: ev.paciente_id, t: ev.pacientes?.nome || '(inativo)' });
    const m = UI.modal({
      titulo: novo ? 'Novo agendamento' : 'Agendamento',
      corpo: `<form id="f-ag" class="grade">
        ${UI.selecao('paciente_id', 'Paciente', listaPac, { col: 'c12', obrigatorio: true, valor: ev.paciente_id })}
        ${UI.selecao('profissional_id', 'Profissional', A.profs.map(p => ({ v: p.user_id, t: p.nome })), { col: 'c12', valor: ev.profissional_id, vazio: '(não definido)' })}
        ${UI.campo('data', 'Data', { col: 'c4', tipo: 'date', obrigatorio: true, valor: ini ? Fmt.ymd(ini) : sugestao.data })}
        ${UI.campo('hora', 'Horário', { col: 'c4', tipo: 'time', obrigatorio: true, valor: ini ? Fmt.hm(ini) : sugestao.hora, attrs: 'step="300"' })}
        ${UI.campo('duracao_min', 'Duração (min)', { col: 'c4', tipo: 'number', valor: ev.duracao_min, attrs: 'min="10" max="480" step="5"' })}
        ${UI.selecao('modalidade', 'Modalidade', ['Presencial', 'Online'], { col: 'c6', valor: ev.modalidade, vazio: false })}
        ${UI.selecao('status', 'Situação', STATUS, { col: 'c6', valor: ev.status, vazio: false })}
        ${UI.campo('valor', 'Valor (R$)', { col: 'c4', tipo: 'number', valor: ev.valor, attrs: 'min="0" step="0.01"' })}
        <label class="check c4" style="align-self:end"><input type="checkbox" name="pago"${ev.pago ? ' checked' : ''}> Pagamento recebido</label>
        ${UI.selecao('forma_pagamento', 'Forma de pagamento', FORMAS, { col: 'c4', valor: ev.forma_pagamento, vazio: '—' })}
        ${UI.texto('observacoes', 'Observações (administrativas)', { valor: ev.observacoes, linhas: 2 })}
        ${novo ? `${UI.campo('repetir', 'Repetir toda semana (quantas vezes a mais)', { col: 'c6', tipo: 'number', valor: 0, attrs: 'min="0" max="52"' })}` : ''}
      </form>`,
      rodape: `${!novo && App.ehAdmin() ? '<button class="btn perigo esq" data-excluir>Excluir</button>' : ''}
        ${!novo && ev.status === 'Agendado' ? '<button class="btn" data-atendido>✔ Marcar atendido</button>' : ''}
        <button class="btn" data-fechar>Cancelar</button><button class="btn primario" type="submit" form="f-ag">Salvar</button>`,
    });
    const f = $('#f-ag', m.el);
    // ao escolher o paciente, sugere o valor da sessão cadastrado
    f.paciente_id.addEventListener('change', () => {
      const p = A.pacientes.find(x => x.id === f.paciente_id.value);
      if (p?.valor_sessao != null && !f.valor.value) f.valor.value = p.valor_sessao;
    });
    UI.aoEnviar(f, async d => {
      const e = {};
      if (!d.paciente_id) e.paciente_id = 'Escolha o paciente.';
      if (!d.data) e.data = 'Informe a data.';
      if (!d.hora) e.hora = 'Informe o horário.';
      if (d.pago && !d.forma_pagamento) e.forma_pagamento = 'Informe como foi pago.';
      if (UI.erros(f, e)) return;
      const inicio = new Date(`${d.data}T${d.hora}:00`);
      const reg = {
        paciente_id: d.paciente_id, profissional_id: d.profissional_id || null, inicio: inicio.toISOString(),
        duracao_min: Number(d.duracao_min) || 50, modalidade: d.modalidade, status: d.status,
        valor: Number(d.valor) || 0, pago: d.pago, forma_pagamento: d.pago ? d.forma_pagamento : null,
        observacoes: d.observacoes || null,
      };
      if (!novo) {
        await q(sb.from('agendamentos').update(reg).eq('id', ev.id));
      } else {
        await q(sb.from('agendamentos').insert(reg));
        const falhas = [];
        for (let i = 1; i <= Math.min(Number(d.repetir) || 0, 52); i++) {
          const r = { ...reg, inicio: maisDias(inicio, 7 * i).toISOString(), status: 'Agendado', pago: false, forma_pagamento: null };
          const { error } = await sb.from('agendamentos').insert(r);
          if (error) falhas.push(Fmt.data(Fmt.ymd(maisDias(inicio, 7 * i))));
        }
        if (falhas.length) UI.aviso(`Não agendado por conflito de horário: ${falhas.join(', ')}`, 'erro');
      }
      m.fechar(); UI.aviso('Agendamento salvo.'); await atualizar();
    }, $('[form=f-ag]', m.el));
    $('[data-atendido]', m.el)?.addEventListener('click', () => { f.status.value = 'Atendido'; f.requestSubmit(); });
    $('[data-excluir]', m.el)?.addEventListener('click', async () => {
      if (!await UI.confirmar('Excluir este agendamento? Prefira marcar como "Cancelado" para manter o histórico.', 'Excluir')) return;
      try { await q(sb.from('agendamentos').delete().eq('id', ev.id)); m.fechar(); UI.aviso('Agendamento excluído.'); await atualizar(); }
      catch (err) { UI.aviso(err.message, 'erro'); }
    });
  }

  App.tela('agenda', {
    titulo: 'Agenda',
    async abrir(box, params) {
      [A.pacientes, A.profs] = await Promise.all([App.pacientesAtivos(), App.profissionais()]);
      box.innerHTML = `<div class="cabecalho"><div><h1>Agenda</h1><p id="ag-resumo"></p></div>
          <div class="acoes"><button class="btn primario" id="ag-novo">+ Agendar</button></div></div>
        <div class="filtros">
          <div class="agenda-nav"><button class="btn" id="ag-ant" aria-label="Semana anterior">‹</button>
            <button class="btn" id="ag-hoje">Hoje</button><button class="btn" id="ag-prox" aria-label="Próxima semana">›</button><h2 id="ag-titulo"></h2></div>
          <label class="campo" style="margin-left:auto"><span>Profissional</span><select id="ag-prof"><option value="">Todos</option>
            ${A.profs.map(p => `<option value="${p.user_id}"${A.profissional === p.user_id ? ' selected' : ''}>${esc(p.nome)}</option>`).join('')}</select></label>
        </div>
        <div class="semana" id="ag-semana"></div><div class="lista-dia" id="ag-lista"></div>
        <div class="legenda"><span>🟦 Agendado</span><span>🟩 Atendido</span><span>🟥 Faltou</span><span>⬜ Cancelado</span><span>💲 pago</span><span>⏳ atendido sem pagamento</span><span>Clique num horário vazio para agendar.</span></div>`;
      const mudar = async n => { A.segunda = n === 0 ? inicioSemana(new Date()) : maisDias(A.segunda, n); await atualizar(); };
      $('#ag-ant').onclick = () => mudar(-7); $('#ag-prox').onclick = () => mudar(7); $('#ag-hoje').onclick = () => mudar(0);
      $('#ag-prof').onchange = async e => { A.profissional = e.target.value; await atualizar(); };
      $('#ag-novo').onclick = () => { const d = new Date(); formulario(null, { data: Fmt.ymd(d), hora: `${p2(Math.min(d.getHours() + 1, 23))}:00` }); };
      const aoClicar = e => {
        const evEl = e.target.closest('[data-ev]');
        if (evEl) return formulario(A.eventos.find(x => x.id === evEl.dataset.ev));
        const s = e.target.closest('[data-slot]');
        if (s) { const [data, hora] = s.dataset.slot.split('T'); formulario(null, { data, hora }); }
      };
      $('#ag-semana').addEventListener('click', aoClicar);
      $('#ag-lista').addEventListener('click', aoClicar);
      await atualizar();
      if (params.paciente) {
        history.replaceState(null, '', '#/agenda');
        const d = new Date(); formulario(null, { paciente: params.paciente, data: Fmt.ymd(d), hora: `${p2(Math.min(d.getHours() + 1, 23))}:00` });
      }
    },
  });
})();
