'use strict';
/* =====================================================================
   Núcleo: conexão com o Supabase, login, menu, rotas e utilitários de tela.
   As telas (pacientes.js, agenda.js, ...) se registram com App.tela().
   ===================================================================== */

const CFG = window.CLINICA_CONFIG;
const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, storage: window.sessionStorage },
});

/* ---------------- utilitários ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const p2 = n => String(n).padStart(2, '0');

const Fmt = {
  dig: s => String(s ?? '').replace(/\D/g, ''),
  moeda: n => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(n) || 0),
  data: d => d ? new Date(String(d).length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('pt-BR') : '—',
  hora: d => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
  dataHora: d => d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—',
  ymd: d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`,
  hm: d => `${p2(d.getHours())}:${p2(d.getMinutes())}`,
  hoje: () => Fmt.ymd(new Date()),
  cpf(v) { const d = Fmt.dig(v).slice(0, 11); return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2'); },
  tel(v) {
    const d = Fmt.dig(v).slice(0, 11);
    if (d.length <= 2) return d; if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  },
  idade(iso) {
    if (!iso) return '';
    const [y, m, d] = iso.split('-').map(Number), t = new Date();
    let a = t.getFullYear() - y; if (t.getMonth() + 1 < m || (t.getMonth() + 1 === m && t.getDate() < d)) a--;
    return a;
  },
};
const Valida = {
  cpf(v) {
    const c = Fmt.dig(v); if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
    for (const t of [9, 10]) { let s = 0; for (let i = 0; i < t; i++) s += +c[i] * (t + 1 - i); if (((s * 10) % 11) % 10 !== +c[t]) return false; }
    return true;
  },
  email: v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || '').trim()),
};

/** Converte erros do Supabase em mensagens em português. */
function mensagemErro(e) {
  const m = String(e?.message || e || '');
  if (/Invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
  if (/Email not confirmed/i.test(m)) return 'E-mail ainda não confirmado. Peça ao administrador para confirmar o usuário.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Sem conexão com o servidor. Verifique a internet.';
  if (e?.code === '23505' && /cpf/i.test(m)) return 'Já existe um paciente com este CPF.';
  if (e?.code === '23503') return 'Não é possível excluir: existem atendimentos ligados a este paciente. Marque o paciente como inativo.';
  if (e?.code === '42501' || /row-level security/i.test(m)) return 'Você não tem permissão para esta ação.';
  if (/JWT expired/i.test(m)) return 'Sua sessão expirou. Entre novamente.';
  if (/Password should be at least/i.test(m)) return 'A senha deve ter pelo menos 8 caracteres.';
  if (/different from the old/i.test(m)) return 'A nova senha deve ser diferente da atual.';
  return m || 'Erro inesperado.';
}
/** Executa uma consulta do Supabase e lança erro legível se falhar. */
async function q(promessa) {
  const { data, error, count } = await promessa;
  if (error) throw new Error(mensagemErro(error), { cause: error });
  return count != null && data == null ? count : data;
}

/* ---------------- interface ---------------- */
const UI = {
  aviso(msg, tipo = 'ok') {
    const el = document.createElement('div');
    el.className = 'aviso' + (tipo === 'erro' ? ' erro' : '');
    el.textContent = msg; $('#avisos').appendChild(el);
    setTimeout(() => el.remove(), tipo === 'erro' ? 6000 : 3500);
  },
  modal({ titulo, corpo, rodape = '', tamanho = '' }) {
    const f = document.createElement('div');
    f.className = 'modal-fundo';
    f.innerHTML = `<div class="modal ${tamanho}" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
      <div class="modal-cab"><h3>${esc(titulo)}</h3><button class="btn-icone" data-fechar aria-label="Fechar">×</button></div>
      <div class="modal-corpo">${corpo}</div>${rodape ? `<div class="modal-rodape">${rodape}</div>` : ''}</div>`;
    const fechar = () => f.remove();
    f.addEventListener('mousedown', e => { if (e.target === f) fechar(); });
    f.addEventListener('click', e => { if (e.target.closest('[data-fechar]')) fechar(); });
    $('#modais').appendChild(f);
    setTimeout(() => ($('input:not([type=hidden]):not([type=checkbox]), select, textarea', f) || f).focus?.(), 30);
    return { el: f, fechar };
  },
  confirmar(mensagem, textoOk = 'Confirmar') {
    return new Promise(res => {
      const m = UI.modal({ titulo: 'Confirmação', tamanho: 'pequeno', corpo: `<p>${esc(mensagem)}</p>`,
        rodape: `<button class="btn" data-fechar>Cancelar</button><button class="btn primario" data-ok>${esc(textoOk)}</button>` });
      let ok = false;
      $('[data-ok]', m.el).onclick = () => { ok = true; m.fechar(); };
      new MutationObserver((_, o) => { if (!m.el.isConnected) { o.disconnect(); res(ok); } }).observe($('#modais'), { childList: true });
    });
  },
  campo(nome, rotulo, o = {}) {
    const attrs = `${o.obrigatorio ? ' required' : ''}${o.attrs ? ' ' + o.attrs : ''}`;
    return `<label class="campo ${o.col || 'c6'}"><span>${esc(rotulo)}${o.obrigatorio ? ' *' : ''}</span>
      <input type="${o.tipo || 'text'}" name="${nome}" value="${esc(o.valor ?? '')}"${attrs}></label>`;
  },
  selecao(nome, rotulo, opcoes, o = {}) {
    const ops = opcoes.map(x => typeof x === 'string' ? { v: x, t: x } : x);
    return `<label class="campo ${o.col || 'c6'}"><span>${esc(rotulo)}${o.obrigatorio ? ' *' : ''}</span>
      <select name="${nome}"${o.obrigatorio ? ' required' : ''}${o.attrs ? ' ' + o.attrs : ''}>${o.vazio !== false ? `<option value="">${esc(o.vazio || 'Selecione…')}</option>` : ''}
      ${ops.map(x => `<option value="${esc(x.v)}"${String(x.v) === String(o.valor ?? '') ? ' selected' : ''}>${esc(x.t)}</option>`).join('')}</select></label>`;
  },
  texto(nome, rotulo, o = {}) {
    return `<label class="campo ${o.col || 'c12'}"><span>${esc(rotulo)}</span><textarea name="${nome}" rows="${o.linhas || 3}">${esc(o.valor ?? '')}</textarea></label>`;
  },
  dados(form) {
    const o = {};
    for (const el of $$('[name]', form)) o[el.name] = el.type === 'checkbox' ? el.checked : el.value.trim();
    return o;
  },
  /** Mostra erros por campo ({nome: mensagem}) e devolve true se houver algum. */
  erros(form, erros) {
    $$('.campo.invalido', form).forEach(c => c.classList.remove('invalido'));
    $$('.erro-campo, .alerta.erro', form).forEach(e => e.remove());
    let primeiro = null;
    for (const [n, msg] of Object.entries(erros)) {
      const el = form.querySelector(`[name="${n}"]`); const c = el?.closest('.campo');
      if (!c) continue; c.classList.add('invalido'); c.insertAdjacentHTML('beforeend', `<small class="erro-campo">${esc(msg)}</small>`); primeiro ||= el;
    }
    primeiro?.focus();
    return Object.keys(erros).length > 0;
  },
  /** Liga o envio de um formulário a uma função assíncrona, com botão ocupado e erro na tela. */
  aoEnviar(form, fn, botao) {
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const b = botao || $('button[type=submit]', form);
      if (b?.disabled) return; if (b) b.disabled = true;
      $$('.alerta.erro', form).forEach(x => x.remove());
      try { await fn(UI.dados(form)); }
      catch (err) { form.insertAdjacentHTML('afterbegin', `<div class="alerta erro">${esc(err.message)}</div>`); }
      finally { if (b) b.disabled = false; }
    });
  },
  selo: (t, cls = t) => `<span class="selo ${esc(cls)}">${esc(t)}</span>`,
  tabela(colunas, linhas, vazio = 'Nenhum registro encontrado.') {
    if (!linhas.length) return `<div class="cartao vazio">${esc(vazio)}</div>`;
    return `<div class="tabela-box cartao" style="padding:0"><table class="responsiva"><thead><tr>${colunas.map(c => `<th class="${c.num ? 'num' : ''}">${esc(c.t)}</th>`).join('')}</tr></thead>
      <tbody>${linhas.map(l => `<tr>${colunas.map(c => `<td class="${c.num ? 'num' : ''}" data-rotulo="${esc(c.t)}">${c.f(l)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  },
};

// máscaras simples: <input data-mascara="cpf|tel">
document.addEventListener('input', e => {
  const m = e.target.dataset?.mascara;
  if (m === 'cpf') e.target.value = Fmt.cpf(e.target.value);
  if (m === 'tel') e.target.value = Fmt.tel(e.target.value);
});

/* ---------------- aplicação ---------------- */
const App = {
  usuario: null,   // { user_id, nome, email, papel }
  telas: {},
  ehAdmin: () => App.usuario?.papel === 'admin',
  tela(nome, def) { App.telas[nome] = def; },

  mostrarLogin(msg) {
    $('#modais').innerHTML = '';
    $('#app').hidden = true; $('#tela-login').hidden = false;
    $('#login-erro').hidden = !msg; $('#login-erro').textContent = msg || '';
    App.usuario = null;
  },

  async carregarUsuario() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return App.mostrarLogin();
    const { data: m, error } = await sb.from('membros').select('user_id,nome,email,papel,ativo').eq('user_id', session.user.id).maybeSingle();
    if (error || !m || !m.ativo) {
      await sb.auth.signOut();
      return App.mostrarLogin(error ? mensagemErro(error) : 'Seu usuário não tem acesso liberado. Fale com o administrador.');
    }
    App.usuario = m;
    $('#usuario-nome').textContent = m.nome;
    $('#usuario-papel').textContent = m.papel === 'admin' ? 'Administrador(a)' : 'Equipe';
    $$('[data-so-admin]').forEach(el => { el.hidden = !App.ehAdmin(); });
    $('#tela-login').hidden = true; $('#app').hidden = false;
    if (!location.hash || location.hash === '#') location.hash = '#/agenda'; else App.rota();
  },

  async rota() {
    if (!App.usuario) return;
    const [caminho, qs = ''] = location.hash.replace(/^#\/?/, '').split('?');
    const nome = caminho.split('/')[0] || 'agenda';
    const tela = App.telas[nome];
    if (!tela || (tela.soAdmin && !App.ehAdmin())) { location.hash = '#/agenda'; return; }
    $$('#nav a').forEach(a => a.classList.toggle('ativo', a.dataset.nav === nome));
    $('#menu').classList.remove('aberto'); $('#fundo-menu').classList.remove('aberto');
    document.title = `${tela.titulo} – ${CFG.nomeClinica}`;
    const box = $('#conteudo');
    box.innerHTML = '<div class="vazio">Carregando…</div>';
    try { await tela.abrir(box, Object.fromEntries(new URLSearchParams(qs))); }
    catch (e) { box.innerHTML = `<div class="alerta erro">${esc(e.message)}</div><button class="btn" onclick="App.rota()">Tentar de novo</button>`; }
  },

  modalSenha() {
    const m = UI.modal({ titulo: 'Alterar minha senha', tamanho: 'pequeno',
      corpo: `<form id="f-senha">${UI.campo('senha', 'Nova senha', { tipo: 'password', col: 'c12', obrigatorio: true, attrs: 'autocomplete="new-password"' })}
        ${UI.campo('confirma', 'Repita a nova senha', { tipo: 'password', col: 'c12', obrigatorio: true, attrs: 'autocomplete="new-password"' })}
        <p class="muted pequeno-txt">Mínimo de 8 caracteres, com letras e números.</p></form>`,
      rodape: `<button class="btn" data-fechar>Cancelar</button><button class="btn primario" type="submit" form="f-senha">Salvar</button>` });
    const f = $('#f-senha', m.el);
    UI.aoEnviar(f, async d => {
      const e = {};
      if (d.senha.length < 8 || !/[A-Za-z]/.test(d.senha) || !/\d/.test(d.senha)) e.senha = 'Use 8+ caracteres, com letras e números.';
      if (d.senha !== d.confirma) e.confirma = 'As senhas não coincidem.';
      if (UI.erros(f, e)) return;
      const { error } = await sb.auth.updateUser({ password: d.senha });
      if (error) throw new Error(mensagemErro(error));
      m.fechar(); UI.aviso('Senha alterada.');
    }, $('[form=f-senha]', m.el));
  },

  async sair(msg) { await sb.auth.signOut(); location.hash = ''; App.mostrarLogin(msg); },

  /** Sai automaticamente depois de X minutos sem uso (computador esquecido aberto). */
  vigiarInatividade() {
    let t; const limite = (CFG.minutosInatividade || 60) * 60000;
    const reinicia = () => { clearTimeout(t); t = setTimeout(() => { if (App.usuario) App.sair('Você saiu por inatividade.'); }, limite); };
    ['click', 'keydown', 'mousemove', 'touchstart'].forEach(ev => document.addEventListener(ev, reinicia, { passive: true }));
    reinicia();
  },

  async iniciar() {
    $$('[data-nome-clinica]').forEach(e => { e.textContent = CFG.nomeClinica; });
    if (/SEU-PROJETO|COLE-AQUI/.test(CFG.supabaseUrl + CFG.supabaseKey)) {
      return App.mostrarLogin('Configure o arquivo js/config.js com o endereço e a chave pública do seu projeto Supabase (veja o LEIA-ME).');
    }
    const lf = $('#form-login');
    lf.addEventListener('submit', async e => {
      e.preventDefault();
      const b = $('button', lf); b.disabled = true; $('#login-erro').hidden = true;
      const { error } = await sb.auth.signInWithPassword({ email: lf.email.value.trim(), password: lf.senha.value });
      b.disabled = false;
      if (error) { $('#login-erro').textContent = mensagemErro(error); $('#login-erro').hidden = false; lf.senha.value = ''; return; }
      lf.reset(); await App.carregarUsuario();
    });
    $('#btn-sair').onclick = () => App.sair();
    $('#btn-senha').onclick = () => App.modalSenha();
    $('#btn-menu').onclick = () => { $('#menu').classList.add('aberto'); $('#fundo-menu').classList.add('aberto'); };
    $('#fundo-menu').onclick = () => { $('#menu').classList.remove('aberto'); $('#fundo-menu').classList.remove('aberto'); };
    document.addEventListener('keydown', e => { if (e.key === 'Escape') $('#modais .modal-fundo:last-child')?.remove(); });
    window.addEventListener('hashchange', () => App.rota());
    sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && App.usuario) App.mostrarLogin('Sua sessão terminou. Entre novamente.'); });
    App.vigiarInatividade();
    await App.carregarUsuario();
  },

  /* dados compartilhados entre telas */
  async pacientesAtivos() {
    return q(sb.from('pacientes').select('id,nome,valor_sessao').eq('ativo', true).order('nome'));
  },
  async profissionais() {
    return q(sb.from('membros').select('user_id,nome').eq('ativo', true).order('nome'));
  },
};
