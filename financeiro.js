'use strict';
/* Tela financeira: sessões do período, se o paciente foi atendido e se já pagou */
(() => {
  const FORMAS = ['PIX', 'Dinheiro', 'Cartão de crédito', 'Cartão de débito', 'Transferência'];
  const hoje = new Date();
  const F = {
    inicio: Fmt.ymd(new Date(hoje.getFullYear(), hoje.getMonth(), 1)),
    fim: Fmt.ymd(new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0)),
    paciente: '', situacao: '',
  };
  let itens = [], pacientes = [];

  async function carregar() {
    let c = sb.from('agendamentos').select('*, pacientes(nome), membros(nome)')
      .gte('inicio', new Date(F.inicio + 'T00:00:00').toISOString())
      .lte('inicio', new Date(F.fim + 'T23:59:59').toISOString())
      .neq('status', 'Cancelado').order('inicio');
    if (F.paciente) c = c.eq('paciente_id', F.paciente);
    itens = await q(c);
  }

  const filtrar = () => itens.filter(a =>
    !F.situacao ||
    (F.situacao === 'a_receber' && a.status === 'Atendido' && !a.pago) ||
    (F.situacao === 'pagos' && a.pago) ||
    (F.situacao === 'nao_atendidos' && a.status !== 'Atendido'));

  function desenhar() {
    const soma = arr => arr.reduce((s, a) => s + Number(a.valor), 0);
    const atendidos = itens.filter(a => a.status === 'Atendido');
    const pagos = itens.filter(a => a.pago);
    const aReceber = atendidos.filter(a => !a.pago);
    const previstos = itens.filter(a => a.status === 'Agendado');
    $('#fin-numeros').innerHTML = `
      <div class="numero"><b>${atendidos.length}</b><span>sessões atendidas • ${itens.filter(a => a.status === 'Faltou').length} falta(s)</span></div>
      <div class="numero ok"><b>${Fmt.moeda(soma(pagos))}</b><span>recebido (${pagos.length})</span></div>
      <div class="numero perigo"><b>${Fmt.moeda(soma(aReceber))}</b><span>atendido e ainda não pago (${aReceber.length})</span></div>
      <div class="numero amarelo"><b>${Fmt.moeda(soma(previstos))}</b><span>previsto em sessões agendadas (${previstos.length})</span></div>`;
    const linhas = filtrar();
    $('#fin-lista').innerHTML = UI.tabela([
      { t: 'Data', f: a => `<span style="white-space:nowrap">${esc(Fmt.dataHora(a.inicio))}</span>` },
      { t: 'Paciente', f: a => esc(a.pacientes?.nome || '—') },
      { t: 'Profissional', f: a => esc(a.membros?.nome || '—') },
      { t: 'Atendido?', f: a => `<select data-status="${a.id}" aria-label="Situação">${['Agendado', 'Atendido', 'Faltou', 'Cancelado'].map(s => `<option${s === a.status ? ' selected' : ''}>${s}</option>`).join('')}</select>` },
      { t: 'Valor', num: true, f: a => Fmt.moeda(a.valor) },
      { t: 'Pago?', f: a => a.pago
          ? `${UI.selo('Pago', 'pago')} <span class="muted pequeno-txt">${esc(Fmt.data(a.data_pagamento))} • ${esc(a.forma_pagamento || '')}</span> <button class="btn pequeno" data-desfazer="${a.id}" title="Desfazer pagamento">↩</button>`
          : `${UI.selo('Pendente', 'pendente')} <button class="btn pequeno" data-pagar="${a.id}">Registrar pagamento</button>` },
    ], linhas, 'Nenhuma sessão no período escolhido.');
  }

  async function atualizar() { await carregar(); desenhar(); }

  function pagar(a) {
    const m = UI.modal({
      titulo: `Pagamento – ${a.pacientes?.nome || ''}`, tamanho: 'pequeno',
      corpo: `<form id="f-pag" class="grade"><p class="c12 muted">Sessão de ${esc(Fmt.dataHora(a.inicio))}</p>
        ${UI.campo('valor', 'Valor recebido (R$)', { col: 'c12', tipo: 'number', valor: a.valor, obrigatorio: true, attrs: 'min="0" step="0.01"' })}
        ${UI.selecao('forma_pagamento', 'Forma de pagamento', FORMAS, { col: 'c12', obrigatorio: true, valor: 'PIX' })}
        ${UI.campo('data_pagamento', 'Data do pagamento', { col: 'c12', tipo: 'date', obrigatorio: true, valor: Fmt.hoje(), attrs: `max="${Fmt.hoje()}"` })}</form>`,
      rodape: `<button class="btn" data-fechar>Cancelar</button><button class="btn primario" type="submit" form="f-pag">Confirmar pagamento</button>`,
    });
    const f = $('#f-pag', m.el);
    UI.aoEnviar(f, async d => {
      const e = {};
      if (!d.forma_pagamento) e.forma_pagamento = 'Escolha a forma.';
      if (!d.data_pagamento || d.data_pagamento > Fmt.hoje()) e.data_pagamento = 'Data inválida.';
      if (UI.erros(f, e)) return;
      await q(sb.from('agendamentos').update({ pago: true, valor: Number(d.valor) || 0, forma_pagamento: d.forma_pagamento, data_pagamento: d.data_pagamento }).eq('id', a.id));
      m.fechar(); UI.aviso('Pagamento registrado.'); await atualizar();
    }, $('[form=f-pag]', m.el));
  }

  function exportarCSV() {
    const cel = v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const linhas = [['Data', 'Paciente', 'Profissional', 'Situação', 'Valor', 'Pago', 'Data pagamento', 'Forma'],
      ...filtrar().map(a => [Fmt.dataHora(a.inicio), a.pacientes?.nome, a.membros?.nome, a.status, String(a.valor).replace('.', ','), a.pago ? 'Sim' : 'Não', a.data_pagamento ? Fmt.data(a.data_pagamento) : '', a.forma_pagamento])];
    const blob = new Blob(['﻿' + linhas.map(l => l.map(cel).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `financeiro_${F.inicio}_a_${F.fim}.csv`; link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  App.tela('financeiro', {
    titulo: 'Financeiro',
    async abrir(box) {
      pacientes = await q(sb.from('pacientes').select('id,nome').order('nome'));
      box.innerHTML = `<div class="cabecalho"><div><h1>Financeiro</h1><p>Sessões do período: se o paciente foi atendido e se já pagou.</p></div>
          <div class="acoes"><button class="btn" id="fin-csv">⬇ Exportar planilha (CSV)</button></div></div>
        <div class="filtros">
          <label class="campo"><span>De</span><input type="date" id="fin-ini" value="${F.inicio}"></label>
          <label class="campo"><span>Até</span><input type="date" id="fin-fim" value="${F.fim}"></label>
          <label class="campo"><span>Paciente</span><select id="fin-pac"><option value="">Todos</option>${pacientes.map(p => `<option value="${p.id}"${p.id === F.paciente ? ' selected' : ''}>${esc(p.nome)}</option>`).join('')}</select></label>
          <label class="campo"><span>Mostrar</span><select id="fin-sit">
            <option value="">Tudo</option><option value="a_receber">Atendidos e não pagos</option><option value="pagos">Pagos</option><option value="nao_atendidos">Ainda não atendidos / faltas</option></select></label>
        </div>
        <div class="numeros" id="fin-numeros"></div><div id="fin-lista"></div>`;
      $('#fin-sit').value = F.situacao;
      $('#fin-ini').onchange = async e => { F.inicio = e.target.value; await atualizar(); };
      $('#fin-fim').onchange = async e => { F.fim = e.target.value; await atualizar(); };
      $('#fin-pac').onchange = async e => { F.paciente = e.target.value; await atualizar(); };
      $('#fin-sit').onchange = e => { F.situacao = e.target.value; desenhar(); };
      $('#fin-csv').onclick = exportarCSV;
      const lista = $('#fin-lista');
      lista.addEventListener('change', async e => {
        const s = e.target.closest('[data-status]'); if (!s) return;
        try { await q(sb.from('agendamentos').update({ status: s.value }).eq('id', s.dataset.status)); UI.aviso('Situação atualizada.'); await atualizar(); }
        catch (err) { UI.aviso(err.message, 'erro'); await atualizar(); }
      });
      lista.addEventListener('click', async e => {
        const p = e.target.closest('[data-pagar]');
        if (p) return pagar(itens.find(a => a.id === p.dataset.pagar));
        const d = e.target.closest('[data-desfazer]');
        if (d && await UI.confirmar('Desfazer o registro deste pagamento?', 'Desfazer')) {
          try { await q(sb.from('agendamentos').update({ pago: false }).eq('id', d.dataset.desfazer)); UI.aviso('Pagamento desfeito.'); await atualizar(); }
          catch (err) { UI.aviso(err.message, 'erro'); }
        }
      });
      await atualizar();
    },
  });
})();
