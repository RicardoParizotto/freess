/* FREESS Edu — interface didática para o simulador FREESS */
(() => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const hex = (v, w = 2) => (v >>> 0).toString(16).toUpperCase().padStart(w, '0');

  // ======================================================================
  // Definições didáticas
  // ======================================================================
  const STAGES = [
    { k: 'F', name: 'Busca', en: 'Fetch', help: 'A instrução é lida da memória de instruções. Desvios são previstos como tomados.' },
    { k: 'D', name: 'Decodificação', en: 'Decode/Rename', help: 'A instrução é decodificada e seus registradores são renomeados: o destino ganha um registrador físico novo.' },
    { k: 'P', name: 'Despacho', en: 'Dispatch', help: 'A instrução entra na janela de instruções (ou estação de reserva) e ganha uma entrada no ROB.' },
    { k: 'I', name: 'Emissão', en: 'Issue', help: 'Com os operandos prontos e uma unidade livre, a instrução sai da janela e vai para a unidade funcional, possivelmente fora de ordem.' },
    { k: 'X', name: 'Execução', en: 'Execute', help: 'A unidade funcional calcula o resultado (ou o endereço, para loads/stores). Pode levar vários ciclos.' },
    { k: 'W', name: 'Write-back', en: 'Complete', help: 'O resultado é escrito no registrador físico e as instruções que dependiam dele são acordadas.' },
    { k: 'C', name: 'Commit', en: 'Commit/Retire', help: 'A instrução é efetivada em ordem, a partir da cabeça do ROB. O registrador físico antigo do destino é liberado.' },
  ];
  const WAIT_LABEL = {
    F: 'esperando vaga na decodificação', D: 'esperando para ser despachada', P: 'na janela, esperando operandos ou unidade livre',
    I: 'emitida, esperando início da execução', X: 'executando (operação de vários ciclos)', W: 'concluída, esperando sua vez no commit (ROB)',
  };
  const FU_NAMES = { A: 'ALU (inteiros)', M: 'Multiplicador', L: 'Load', S: 'Store', B: 'Desvio', F: 'Ponto flutuante', X: 'Mult. ponto flutuante', D: 'Divisor' };
  const FU_SHORT = { A: 'ALU', M: 'MUL', L: 'Load', S: 'Store', B: 'Desvio', D: 'DIV' };

  // Parâmetros do simulador (valores padrão conforme `freess -h`)
  const P = (key, label, def, help, extra = {}) => ({ key, label, def: String(def), help, ...extra });
  const PARAM_GROUPS = [
    { title: 'Largura de cada estágio (instruções por ciclo)', params: [
      P('fw', 'Busca (F)', 4, 'Quantas instruções podem ser buscadas por ciclo.'),
      P('dw', 'Decodificação (D)', 4, 'Quantas instruções podem ser decodificadas e renomeadas por ciclo.'),
      P('pw', 'Despacho (P)', 4, 'Quantas instruções podem entrar na janela/ROB por ciclo.'),
      P('iw', 'Emissão (I)', 4, 'Quantas instruções podem ser emitidas para as unidades funcionais por ciclo.'),
      P('ww', 'Write-back (W)', 4, 'Quantos resultados podem ser escritos por ciclo (portas de escrita).'),
      P('cw', 'Commit (C)', 4, 'Quantas instruções podem ser efetivadas por ciclo.'),
    ] },
    { title: 'Estruturas', params: [
      P('wins', 'Janela de instruções', 16, 'Número de entradas da janela de instruções (instruções esperando para serem emitidas).'),
      P('robs', 'Reorder buffer (ROB)', 16, 'Número de entradas do ROB: limita quantas instruções podem estar "em voo".'),
      P('pregs', 'Registradores físicos', 24, 'Quantos registradores físicos existem para a renomeação.'),
      P('lqs', 'Fila de loads', 1, 'Número de entradas da fila de loads (LQ).'),
      P('sqs', 'Fila de stores', 1, 'Número de entradas da fila de stores (SQ).'),
    ] },
    { title: 'Unidades funcionais', fu: [
      { name: 'ALU (add, addi)', n: P('afu', '', 4, 'Número de ALUs de inteiros.'), lat: P('alat', '', 0, 'Latência extra da ALU (0 = resultado no mesmo ciclo da emissão).') },
      { name: 'Multiplicador', n: P('mfu', '', 1, 'Número de multiplicadores.'), lat: P('mlat', '', 4, 'Latência da multiplicação em ciclos.'), pipe: P('mpipe', '', 'yes', 'Multiplicador com pipeline (aceita uma nova operação por ciclo).', { yesno: true }) },
      { name: 'Load', n: P('lfu', '', 1, 'Número de unidades de load.'), lat: P('llat', '', 2, 'Latência da leitura da memória.'), pipe: P('lpipe', '', 'yes', 'Unidade de load com pipeline.', { yesno: true }) },
      { name: 'Store', n: P('sfu', '', 1, 'Número de unidades de store.'), lat: P('slat', '', 1, 'Latência da escrita na memória.'), pipe: P('spipe', '', 'yes', 'Unidade de store com pipeline.', { yesno: true }) },
      { name: 'Desvio (beq, bne)', n: P('bfu', '', 1, 'Número de unidades de desvio.'), lat: P('blat', '', 0, 'Latência da unidade de desvio.') },
      { name: 'Divisor', n: P('dfu', '', 1, 'Número de divisores.'), lat: P('dlat', '', 4, 'Latência da divisão.'), pipe: P('dpipe', '', 'yes', 'Divisor com pipeline.', { yesno: true }) },
    ] },
    { title: 'Simulação', params: [
      P('iter', 'Iterações', 3, 'Quantos desvios são seguidos antes de parar de buscar instruções, ou seja, quantas iterações do laço são simuladas.'),
      P('stck', 'Ciclo inicial', 0, 'Número do primeiro ciclo (algumas provas começam em −1).'),
    ] },
    { title: 'Avançado', advanced: true, params: [
      P('tom', 'Modo Tomasulo', 'no', 'Usa estações de reserva por unidade funcional (algoritmo de Tomasulo) em vez de uma janela única.', { yesno: true }),
      P('ars', 'Est. reserva ALU', 100, 'Estações de reserva por ALU (modo Tomasulo).'),
      P('mrs', 'Est. reserva MUL', 100, 'Estações de reserva do multiplicador (modo Tomasulo).'),
      P('drs', 'Est. reserva DIV', 100, 'Estações de reserva do divisor (modo Tomasulo).'),
      P('lsrs', 'Est. reserva LD/ST', 100, 'Estações de reserva de load/store (modo Tomasulo).'),
      P('brs', 'Est. reserva desvio', 100, 'Estações de reserva da unidade de desvio (modo Tomasulo).'),
      P('rsrel', 'Libera ER na emissão', 'yes', 'Libera a estação de reserva assim que a instrução é emitida.', { yesno: true }),
      P('ioi', 'Emissão em ordem', 'no', 'Força a emissão na ordem do programa (sem execução fora de ordem).', { yesno: true }),
      P('ioc', 'Conclusão em ordem', 'no', 'Força o write-back na ordem do programa.', { yesno: true }),
      P('spec', 'Especulação', 'yes', 'Permite continuar buscando depois de um desvio ainda não resolvido.', { yesno: true }),
      P('swaits', 'Store espera conclusão', 'no', 'O store ocupa a emissão até ser concluído.', { yesno: true }),
      P('unilsu', 'Unidade LD/ST unificada', 'yes', 'Loads e stores compartilham a unidade de cálculo de endereço.', { yesno: true }),
      P('loadpri', 'Loads têm prioridade', 'yes', 'Loads têm prioridade sobre stores no acesso à memória.', { yesno: true }),
      P('mempipe', 'Memória com pipeline', 'yes', 'A memória de dados aceita um acesso novo por ciclo.', { yesno: true }),
      P('wblat', 'Latência do write-back', 0, 'Ciclos extras para escrever o resultado.'),
      P('lregs', 'Registradores lógicos', 8, 'Quantos registradores x1…xN o programa pode usar.'),
    ] },
  ];
  const ALL_PARAMS = {};
  for (const g of PARAM_GROUPS) {
    for (const p of g.params || []) ALL_PARAMS[p.key] = p;
    for (const f of g.fu || []) for (const p of [f.n, f.lat, f.pipe]) if (p) ALL_PARAMS[p.key] = p;
  }

  // ======================================================================
  // Estado
  // ======================================================================
  const state = {
    params: {},          // só os que diferem do padrão
    regs: {},            // valores iniciais {1: 16, ...}
    exampleId: '',
    asmResult: null,
    sim: null,           // { header, cycles, end, text, blocks, rows }
    cur: 0,
    focus: null,         // instrução destacada (n)
    pinned: null,
    playing: null,
    comp: null,          // componente aberto na janela de detalhes
    depFilters: { RAW: true, WAR: true, WAW: true },
  };
  const lregs = () => +(state.params.lregs ?? ALL_PARAMS.lregs.def);

  // ======================================================================
  // Utilidades
  // ======================================================================
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200);
  }
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem('freess-edu:' + k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem('freess-edu:' + k, JSON.stringify(v)); } catch { /* sem armazenamento */ } },
  };
  function parseRegVal(s) {
    s = String(s).trim(); if (!s) return 0;
    const neg = s.startsWith('-'); const b = s.replace(/^[-+]/, '');
    const v = /^0x[0-9a-f]+$/i.test(b) ? parseInt(b, 16) : /^\d+$/.test(b) ? parseInt(b, 10) : NaN;
    return neg ? -v : v;
  }
  function b64e(obj) { return btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(obj)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function b64d(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)))); }

  // ======================================================================
  // Tema
  // ======================================================================
  function applyTheme(t) { if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }
  applyTheme(store.get('theme'));
  $('#btn-theme').onclick = () => {
    const dark = document.documentElement.dataset.theme
      ? document.documentElement.dataset.theme === 'dark'
      : matchMedia('(prefers-color-scheme: dark)').matches;
    const t = dark ? 'light' : 'dark'; applyTheme(t); store.set('theme', t);
  };

  // ======================================================================
  // Ajuda
  // ======================================================================
  $('#stages-help').innerHTML = STAGES.map((s) => `<li><span class="st st-${s.k}">${s.k}</span><div><b>${s.name}</b> <span class="muted">(${s.en})</span>: ${s.help}</div></li>`).join('');
  $('#btn-help').onclick = () => $('#help').showModal();

  // ======================================================================
  // Editor
  // ======================================================================
  const asmEl = $('#asm'), gutter = $('#gutter');
  function renderGutter() {
    const n = asmEl.value.split('\n').length;
    const r = state.asmResult;
    const errL = new Set((r?.errors || []).map((e) => e.line));
    const warnL = new Set((r?.warnings || []).map((e) => e.line));
    let s = '';
    for (let i = 1; i <= n; ++i) s += errL.has(i) ? `<span class="e">${i}</span>\n` : warnL.has(i) ? `<span class="w">${i}</span>\n` : `${i}\n`;
    gutter.innerHTML = s;
    gutter.scrollTop = asmEl.scrollTop;
  }
  asmEl.addEventListener('scroll', () => { gutter.scrollTop = asmEl.scrollTop; });
  asmEl.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '  '); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
  });
  let asmTimer;
  asmEl.addEventListener('input', () => { clearTimeout(asmTimer); asmTimer = setTimeout(reassemble, 200); renderGutter(); saveDraft(); });

  function reassemble() {
    const r = FreessAsm.assemble(asmEl.value, { lregs: lregs(), regs: state.regs });
    state.asmResult = r;
    const msgs = [
      ...r.errors.map((e) => `<li class="e">Linha <b>${e.line}</b>: ${esc(e.msg)}</li>`),
      ...r.warnings.map((e) => `<li class="w">Linha <b>${e.line}</b>: ${esc(e.msg)}</li>`),
    ];
    if (!msgs.length) msgs.push(`<li class="ok">✓ ${r.instrs.length} instruções, sem erros.</li>`);
    $('#asm-msgs').innerHTML = msgs.join('');
    // tabela de código de máquina
    const rows = r.instrs.map((x) => {
      const [a, b, c] = x.fields;
      const tgt = x.fmt === 'B' && x.target != null ? ` <span class="muted">→ PC ${x.target}</span>` : '';
      return `<tr><td class="num">${x.pc}</td><td><code>${esc(x.text)}</code></td>
        <td class="mc"><span class="f op">${x.code}</span><span class="f">${a}</span><span class="f">${b}</span><span class="f">${c}</span>${tgt}</td>
        <td class="muted">${esc(FreessAsm.SYNTAX[x.fmt])}</td></tr>`;
    });
    const regsRows = Object.entries(state.regs).filter(([, v]) => v).map(([k, v]) => `<code>#x ${k} ${(v >>> 0).toString(16)}</code>`).join(' &nbsp; ');
    $('#machine-table').innerHTML = `<thead><tr><th class="num">PC</th><th>Assembly</th><th>opcode · campos</th><th>formato</th></tr></thead><tbody>${rows.join('')}</tbody>`
      + (regsRows ? `<tfoot><tr><td></td><td colspan="3" class="muted">Registradores iniciais (hex): ${regsRows}</td></tr></tfoot>` : '');
    renderGutter();
    return r;
  }

  $('#isa-table').innerHTML = '<thead><tr><th>Instrução</th><th class="num">opcode</th><th>O que faz</th></tr></thead><tbody>'
    + Object.entries(FreessAsm.OPS).map(([k, o]) => `<tr><td><code>${k} ${FreessAsm.SYNTAX[o.fmt]}</code></td><td class="num">${o.code}</td><td style="white-space:normal">${esc(o.desc)}</td></tr>`).join('')
    + '</tbody>';

  // ======================================================================
  // Registradores e parâmetros
  // ======================================================================
  function renderRegs() {
    const n = lregs();
    $('#regs-grid').innerHTML = Array.from({ length: n }, (_, i) => {
      const r = i + 1, v = state.regs[r];
      return `<label>x${r}<input type="text" data-reg="${r}" placeholder="0" value="${v ? '0x' + (v >>> 0).toString(16) : ''}" class="${v ? 'changed' : ''}"></label>`;
    }).join('');
    $$('#regs-grid input').forEach((inp) => inp.addEventListener('input', () => {
      const v = parseRegVal(inp.value);
      inp.style.borderColor = Number.isNaN(v) ? 'var(--err)' : '';
      if (Number.isNaN(v)) return;
      if (v) state.regs[inp.dataset.reg] = v; else delete state.regs[inp.dataset.reg];
      inp.classList.toggle('changed', !!v);
      reassemble(); saveDraft();
    }));
  }

  function paramInput(p) {
    const v = state.params[p.key] ?? p.def;
    if (p.yesno) return `<select data-p="${p.key}"><option value="yes"${v === 'yes' ? ' selected' : ''}>sim</option><option value="no"${v === 'no' ? ' selected' : ''}>não</option></select>`;
    return `<input type="number" data-p="${p.key}" value="${esc(v)}" placeholder="${esc(p.def)}">`;
  }
  function renderParams() {
    const html = PARAM_GROUPS.map((g) => {
      let body;
      if (g.fu) {
        body = `<table class="futab"><thead><tr><th>Unidade</th><th>Quantidade</th><th>Latência</th><th>Pipeline</th></tr></thead><tbody>`
          + g.fu.map((f) => `<tr><td>${f.name}</td>`
            + [f.n, f.lat, f.pipe].map((p) => p ? `<td title="${esc(p.help)} (padrão: ${p.yesno ? (p.def === 'yes' ? 'sim' : 'não') : p.def})" class="${state.params[p.key] != null ? 'changed' : ''}">${paramInput(p)}</td>` : '<td></td>').join('')
            + '</tr>').join('') + '</tbody></table>';
      } else {
        body = `<div class="pgrid">` + g.params.map((p) => `<label class="param ${state.params[p.key] != null ? 'changed' : ''}" title="${esc(p.help)} (padrão: ${p.yesno ? (p.def === 'yes' ? 'sim' : 'não') : p.def})"><span>${p.label}</span>${paramInput(p)}</label>`).join('') + '</div>';
      }
      if (g.advanced) return `<div class="pgroup"><details class="advanced"${Object.keys(state.params).some((k) => g.params.some((p) => p.key === k)) ? ' open' : ''}><summary>${g.title}</summary>${body}</details></div>`;
      return `<div class="pgroup"><h3>${g.title}</h3>${body}</div>`;
    }).join('');
    $('#params').innerHTML = html;
    $$('#params [data-p]').forEach((el) => el.addEventListener('change', () => {
      const p = ALL_PARAMS[el.dataset.p];
      const v = el.value.trim();
      if (v === '' || v === p.def) delete state.params[p.key]; else state.params[p.key] = v;
      (el.closest('.param') || el.closest('td')).classList.toggle('changed', state.params[p.key] != null);
      if (p.key === 'lregs') { renderRegs(); reassemble(); }
      saveDraft();
    }));
  }
  $('#btn-reset-params').onclick = () => { state.params = {}; renderParams(); renderRegs(); reassemble(); saveDraft(); };

  // ======================================================================
  // Exemplos, importação, rascunho e link
  // ======================================================================
  const EXAMPLES = window.FREESS_EXAMPLES || [];
  {
    const groups = {};
    for (const ex of EXAMPLES) (groups[ex.group] ||= []).push(ex);
    $('#sel-example').innerHTML += Object.entries(groups).map(([g, xs]) => `<optgroup label="${esc(g)}">${xs.map((x) => `<option value="${x.id}">${esc(x.title)}</option>`).join('')}</optgroup>`).join('');
  }
  function loadMachineProgram(text, params = {}, exampleId = '') {
    const d = FreessAsm.disassemble(text);
    state.params = {};
    for (const [k, v] of Object.entries(params)) if (ALL_PARAMS[k] && String(v) !== ALL_PARAMS[k].def) state.params[k] = String(v);
    state.regs = d.regs;
    state.exampleId = exampleId;
    asmEl.value = d.asm + '\n';
    afterLoad();
  }
  function afterLoad() {
    renderParams(); renderRegs(); reassemble();
    const ex = EXAMPLES.find((e) => e.id === state.exampleId);
    $('#sel-example').value = ex ? ex.id : '';
    $('#example-desc').textContent = ex ? ex.desc : '';
    saveDraft();
  }
  $('#sel-example').onchange = (e) => {
    const ex = EXAMPLES.find((x) => x.id === e.target.value);
    if (!ex) return;
    loadMachineProgram(ex.program, ex.params, ex.id);
    if (ex.id === 'ex1') asmEl.value = EX1_ASM;
    reassemble();
    toast(`Carregado: ${ex.title}`);
  };
  const EX1_ASM = `# Exemplo 1: a[i] = b[i] * c[i]
loop:  lw   x3, 0(x4)      # carrega b[i]
       lw   x7, 128(x5)    # carrega c[i]
       mul  x7, x7, x3     # b[i] * c[i]
       addi x1, x1, -1     # decrementa o contador
       sw   x7, 256(x6)    # grava a[i]
       addi x2, x2, 8      # avança o índice
       bne  x1, x0, loop   # repete o laço
`;
  $('#btn-import').onclick = () => $('#file-import').click();
  $('#file-import').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const text = await f.text();
    if (/^\s*#!\s*1/.test(text)) { loadMachineProgram(text, state.params); toast('Programa numérico importado e convertido para assembly.'); }
    else { asmEl.value = text; reassemble(); saveDraft(); toast('Arquivo importado.'); }
    e.target.value = '';
  };
  $('#btn-copy-machine').onclick = async () => {
    try { await navigator.clipboard.writeText(state.asmResult.machine); toast('Arquivo copiado.'); } catch { toast('Não foi possível copiar.'); }
  };
  $('#btn-download-machine').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([state.asmResult.machine], { type: 'text/plain' }));
    a.download = 'programa.txt'; a.click(); URL.revokeObjectURL(a.href);
  };
  function snapshot() { return { a: asmEl.value, r: state.regs, p: state.params, e: state.exampleId }; }
  function restore(s) { asmEl.value = s.a || ''; state.regs = s.r || {}; state.params = s.p || {}; state.exampleId = s.e || ''; afterLoad(); }
  let draftTimer;
  function saveDraft() { clearTimeout(draftTimer); draftTimer = setTimeout(() => store.set('draft', snapshot()), 300); }
  $('#btn-share').onclick = async () => {
    const url = location.href.split('#')[0] + '#p=' + b64e(snapshot());
    try { await navigator.clipboard.writeText(url); toast('Link copiado: quem abrir verá este programa e esta configuração.'); }
    catch { prompt('Copie o link:', url); }
  };

  // ======================================================================
  // Navegação entre telas
  // ======================================================================
  function showView(v) {
    $('#view-prog').classList.toggle('hidden', v !== 'prog');
    $('#view-sim').classList.toggle('hidden', v !== 'sim');
    if (v !== 'sim') { state.comp = null; $('#ma-win').hidden = true; }
    $('#tab-prog').classList.toggle('active', v === 'prog');
    $('#tab-sim').classList.toggle('active', v === 'sim');
    $('#tab-prog').setAttribute('aria-selected', v === 'prog');
    $('#tab-sim').setAttribute('aria-selected', v === 'sim');
    if (v !== 'sim') stop();
    window.scrollTo({ top: 0 });
  }
  $('#tab-prog').onclick = () => showView('prog');
  $('#tab-sim').onclick = () => state.sim && showView('sim');
  $('#btn-edit').onclick = () => showView('prog');

  // ======================================================================
  // Execução (Web Worker)
  // ======================================================================
  function buildArgs() {
    const args = [];
    for (const [k, v] of Object.entries(state.params)) args.push('-' + k, String(v));
    return args;
  }
  function run() {
    const r = reassemble();
    const st = $('#run-status');
    if (!r.ok) { st.className = 'status err'; st.textContent = 'Corrija os erros do programa antes de simular.'; asmEl.focus(); return; }
    st.className = 'status'; st.textContent = 'Simulando…';
    $('#btn-run').disabled = true;
    const w = new Worker('worker.js');
    const timer = setTimeout(() => { w.terminate(); done({ ok: false, error: 'A simulação demorou demais (mais de 20 s) e foi interrompida.' }); }, 20000);
    w.onmessage = (e) => { clearTimeout(timer); w.terminate(); done(e.data); };
    w.onerror = (e) => { clearTimeout(timer); w.terminate(); done({ ok: false, error: 'Erro ao executar o simulador: ' + (e.message || e) + '\n(Abra a página por um servidor HTTP, não direto do arquivo.)' }); };
    w.postMessage({ program: r.machine, args: buildArgs() });

    function done(res) {
      $('#btn-run').disabled = false;
      if (!res.ok) { st.className = 'status err'; st.textContent = res.error; return; }
      st.textContent = '';
      loadSim(res);
      $('#tab-sim').disabled = false;
      showView('sim');
    }
  }
  $('#btn-run').onclick = run;

  // ======================================================================
  // Preparação dos dados da simulação
  // ======================================================================
  function splitTextBlocks(text, n) {
    // cada ciclo começa com "=====" + "PHYSICAL REGS:"; a cada ciclo corresponde uma linha do JSON
    const starts = [];
    text.forEach((l, i) => { if (l.startsWith('PHYSICAL REGS:')) starts.push(Math.max(0, i - 1)); });
    return Array.from({ length: n }, (_, k) => text.slice(starts[k] ?? 0, starts[k + 1] ?? text.length).join('\n'));
  }
  function loadSim(res) {
    const last = res.cycles[res.cycles.length - 1];
    // linhas estáveis: todas as instruções dinâmicas (do último ciclo), com o número da iteração
    let it = 1;
    // nos desvios, troca o deslocamento numérico pelo rótulo do programa (se houver)
    const labelAt = {};
    for (const [name, pc] of Object.entries(state.asmResult?.labels || {})) labelAt[pc] ??= name;
    const withLabel = (x) => {
      if (x.fu !== 'B') return x;
      const off = +x.args.split(',').pop();
      const lab = labelAt[x.pc + 1 + off];
      return lab ? { ...x, args: x.args.replace(/,-?\d+$/, ',' + lab) } : x;
    };
    for (const c of res.cycles) c.instr = c.instr.map(withLabel);
    const rows = last.instr.map((x) => { const r = { ...x, it }; if (x.fu === 'B') it++; return r; });
    state.sim = { ...res, rows, blocks: splitTextBlocks(res.text, res.cycles.length) };
    state.cur = 0; state.focus = null; state.pinned = null;
    const sl = $('#slider'); sl.max = res.cycles.length - 1; sl.value = 0;
    $('#cyc-max').textContent = last.cycle;
    $('#legend').innerHTML = STAGES.map((s) => `<span class="lg" title="${esc(s.help)}"><span class="st st-${s.k}">${s.k}</span>${s.name}</span>`).join('')
      + `<span class="lg"><span class="wt g-wP"></span>esperando</span><span class="lg"><span class="wt g-wX"></span>executando</span><span class="lg"><span class="wt g-wW"></span>esperando commit</span>`;
    render();
  }

  // ======================================================================
  // Reprodução
  // ======================================================================
  function go(i) {
    if (!state.sim) return;
    const n = state.sim.cycles.length;
    state.cur = Math.max(0, Math.min(n - 1, i));
    $('#slider').value = state.cur;
    render();
    if (state.cur === n - 1) stop();
  }
  function play() {
    if (state.playing) return stop();
    if (state.cur >= state.sim.cycles.length - 1) go(0);
    $('#b-play').textContent = '❚❚'; $('#b-play').setAttribute('aria-label', 'Pausar');
    const tick = () => { go(state.cur + 1); if (state.playing) state.playing = setTimeout(tick, +$('#speed').value); };
    state.playing = setTimeout(tick, +$('#speed').value);
  }
  function stop() {
    clearTimeout(state.playing); state.playing = null;
    $('#b-play').textContent = '▶'; $('#b-play').setAttribute('aria-label', 'Reproduzir');
  }
  $('#b-first').onclick = () => go(0);
  $('#b-prev').onclick = () => go(state.cur - 1);
  $('#b-next').onclick = () => go(state.cur + 1);
  $('#b-last').onclick = () => go(Infinity);
  $('#b-play').onclick = play;
  $('#slider').oninput = (e) => go(+e.target.value);
  document.addEventListener('keydown', (e) => {
    if ($('#view-sim').classList.contains('hidden') || e.target.matches('input, textarea, select') || $('#help').open) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); go(state.cur + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(state.cur - 1); }
    else if (e.key === 'Home') { e.preventDefault(); go(0); }
    else if (e.key === 'End') { e.preventDefault(); go(Infinity); }
    else if (e.key === ' ') { e.preventDefault(); play(); }
    else if (e.key === 'Escape') { $('#panel-menu').open = false; closeComp(); state.pinned = null; renderDeps(); setFocus(null); }
  });

  // ======================================================================
  // Renderização da simulação
  // ======================================================================
  const insName = (x) => x ? `${x.op} ${x.args}` : '?';
  const insTag = (n, x) => `<span class="mono" data-n="${n}">#${n} ${esc(x ? x.op : '')}</span>`;
  const preg = (p) => (p == null ? '—' : 'P' + p);

  function render() {
    const S = state.sim; if (!S) return;
    const snap = S.cycles[state.cur];
    const prev = state.cur > 0 ? S.cycles[state.cur - 1] : null;
    const byN = new Map(snap.instr.map((x) => [x.n, x]));
    $('#cyc-now').textContent = snap.cycle;
    $('#ev-cyc').textContent = snap.cycle;
    renderKpis(S, snap);
    renderPipe(S, snap, prev);
    renderEvents(S, snap, byN);
    renderOccupancy(S, snap);
    renderRename(S, snap, prev);
    renderFUs(S, snap, byN);
    renderIW(S, snap, prev, byN);
    renderLSQ(S, snap);
    renderROB(S, snap, prev, byN);
    $('#raw').textContent = S.blocks[state.cur] || '';
    renderMicro(S, snap, prev, byN);
    renderDeps();
    applyFocus();
  }

  function renderKpis(S, snap) {
    const C = STAGES.findIndex((s) => s.k === 'C');
    const committed = snap.instr.filter((x) => x.t[C] != null).length;
    const total = S.rows.length;
    const startCk = S.header.config.start_ck;
    const elapsed = snap.cycle - startCk + 1;
    const lastSnap = S.cycles[S.cycles.length - 1];
    const totalCycles = lastSnap.cycle - startCk + 1;
    $('#kpis').innerHTML = `
      <div class="kpi" title="Instruções que já fizeram commit"><b>${committed}<span class="muted" style="font-size:13px">/${total}</span></b><span>efetivadas</span></div>
      <div class="kpi" title="Instruções efetivadas por ciclo até agora"><b>${elapsed > 0 ? (committed / elapsed).toFixed(2) : '—'}</b><span>IPC até agora</span></div>
      <div class="kpi" title="Total de ciclos e IPC da execução completa"><b>${totalCycles}</b><span>ciclos no total · IPC ${(total / totalCycles).toFixed(2)}</span></div>`;
  }

  // --- diagrama do pipeline -------------------------------------------------
  function cellState(t, x) {
    // estágios em que a instrução entrou exatamente no ciclo x
    const here = [];
    for (let s = 0; s < 7; ++s) if (t[s] === x) here.push(STAGES[s].k);
    if (here.length) return { cls: 'g-' + here[here.length - 1], txt: here.join(''), title: here.map((k) => STAGES.find((s) => s.k === k).name).join(' + ') };
    // senão: entre dois estágios?
    let lastS = -1;
    for (let s = 0; s < 7; ++s) if (t[s] != null && t[s] < x) lastS = s;
    if (lastS < 0 || lastS === 6) return null;
    const next = t.slice(lastS + 1).find((v) => v != null);
    if (next != null && next < x) return null;
    const k = STAGES[lastS].k;
    return { cls: 'g-w' + k, txt: k === 'X' ? '·' : '', title: WAIT_LABEL[k] };
  }
  function renderPipe(S, snap, prev) {
    const cycles = S.cycles.map((c) => c.cycle);
    const now = snap.cycle;
    const byN = new Map(snap.instr.map((x) => [x.n, x]));
    const prevN = prev ? new Map(prev.instr.map((x) => [x.n, x])) : new Map();
    let h = '<thead><tr><th class="lc c-n">#</th><th class="lc c-it" title="Iteração do laço">it.</th><th class="lc c-ins">Instrução</th>';
    h += STAGES.map((s, i) => `<th class="tnum${i === 6 ? ' last' : ''}" title="${esc(s.name)}: ciclo em que a instrução entrou neste estágio"><span class="st st-${s.k}">${s.k}</span></th>`).join('');
    h += cycles.map((c, i) => `<th class="cyc${c === now ? ' cur' : ''}" data-ci="${i}" title="Ir para o ciclo ${c}">${c}</th>`).join('');
    h += '</tr></thead><tbody>';
    for (const row of S.rows) {
      const x = byN.get(row.n);
      const px = prevN.get(row.n);
      const t = x ? x.t : [null, null, null, null, null, null, null];
      const done = t[6] != null;
      h += `<tr data-n="${row.n}" class="${x ? '' : 'future'}${done ? ' done' : ''}">`;
      h += `<td class="lc c-n">${row.n}</td><td class="lc c-it">${row.it}</td><td class="lc c-ins" title="PC ${row.pc}">${esc(row.op.padEnd(4))} ${esc(row.args)}</td>`;
      h += t.map((v, i) => `<td class="tnum${i === 6 ? ' last' : ''}${v != null && (!px || px.t[i] == null) ? ' new' : ''}">${v ?? ''}</td>`).join('');
      for (const c of cycles) {
        const st = c <= now && x ? cellState(t, c) : null;
        h += `<td class="cyc${c === now ? ' cur' : ''}">${st ? `<i class="${st.cls}" title="${esc(st.title)}">${st.txt}</i>` : ''}</td>`;
      }
      h += '</tr>';
    }
    h += '</tbody>';
    const tbl = $('#pipe');
    tbl.innerHTML = h;
    // mantém a coluna do ciclo atual visível
    const curTh = tbl.querySelector('th.cyc.cur');
    const sc = $('#pipe-scroll');
    if (curTh) {
      const left = curTh.offsetLeft, right = left + curTh.offsetWidth;
      const fixed = tbl.querySelector('th.tnum.last').offsetLeft + 28;
      if (left < sc.scrollLeft + fixed + 20) sc.scrollLeft = Math.max(0, left - fixed - 60);
      else if (right > sc.scrollLeft + sc.clientWidth - 20) sc.scrollLeft = right - sc.clientWidth + 60;
    }
  }
  $('#pipe').addEventListener('click', (e) => {
    const th = e.target.closest('th.cyc');
    if (th) return go(+th.dataset.ci);
    const tr = e.target.closest('tbody tr');
    if (tr) togglePin(+tr.dataset.n);
  });

  // --- eventos --------------------------------------------------------------
  function describe(sk, x, snap) {
    const fuName = FU_NAMES[x.fu] || x.fu;
    switch (sk) {
      case 'F': return `buscada da memória de instruções <small>(PC ${x.pc})</small>`;
      case 'D': {
        const parts = [];
        const srcs = [x.ps1, x.ps2, x.ps3].filter((p, i) => p != null && p !== 0 && !(i === 2 && x.imv === 1));
        if (x.pd != null && x.rd > 0) parts.push(`destino <b>x${x.rd} → P${x.pd}</b>` + (x.pold != null ? ` <small>(x${x.rd} estava em P${x.pold})</small>` : ''));
        if (srcs.length) parts.push(`lê ${srcs.map((p) => 'P' + p).join(', ')}`);
        return 'decodificada e renomeada' + (parts.length ? ': ' + parts.join('; ') : '');
      }
      case 'P': {
        const iw = snap.iw.find((e) => e.n === x.n);
        return `despachada para a janela de instruções${iw ? ` <small>(entrada ${iw.slot})</small>` : ''}` + (x.robn != null ? ` e ganhou a entrada <b>${x.robn}</b> do ROB` : '');
      }
      case 'I': return `emitida para a unidade <b>${fuName}</b>: seus operandos estavam prontos`;
      case 'X': return x.fu === 'L' || x.fu === 'S' ? `calcula o endereço e acessa a memória <small>(unidade ${fuName})</small>` : `executa na unidade <b>${fuName}</b>`;
      case 'W': return 'terminou (write-back)' + (x.pd != null ? `: <b>P${x.pd}</b> recebe o resultado e quem depende dele pode ser emitido` : '');
      case 'C': return 'efetivada (commit) na ordem do programa' + (x.pold != null ? `: <b>P${x.pold}</b> volta para a lista de registradores livres` : '');
    }
    return '';
  }
  function translateStall(msg) {
    const raw = msg.replace(/^@-?\d+\s+stall due to\s+/, '').trim();
    let m;
    const ins = (op, n) => `<span class="mono" data-n="${+n}">${op} #${+n}</span>`;
    const ST = Object.fromEntries(STAGES.map((s) => [s.k, s.name]));
    if (raw === 'ROB full') return 'O ROB está cheio: nenhuma instrução nova pode ser despachada até que alguma faça commit.';
    if (raw === 'IW Full') return 'A janela de instruções está cheia: o despacho fica bloqueado.';
    if (raw === 'LQ full') return 'A fila de loads está cheia.';
    if (raw === 'SQ full') return 'A fila de stores está cheia.';
    if (raw === 'Physical registers not available') return 'Não há registradores físicos livres para a renomeação.';
    if ((m = raw.match(/^no (\w)-unit available for (\w+)\/(\d+)$/))) return `${ins(m[2], m[3])} está pronta, mas não há unidade <b>${FU_NAMES[m[1]] || m[1]}</b> livre.`;
    if ((m = raw.match(/^(\w+) in (\w) when moving (\w+)\/(\d+) from (\w) to (\w)\.?$/))) {
      const [, cause, , op, n, from, to] = m;
      const why = {
        DATA_WAIT: to === 'C' ? 'ainda não pode fazer commit: o commit é em ordem e ela precisa estar concluída e na cabeça do ROB'
          : to === 'D' ? 'não conseguiu ser renomeada (faltam registradores físicos)' : 'está esperando operandos',
        NO_FU: 'não há unidade funcional livre',
        DELAYED: 'o estágio anterior ainda não terminou',
        NO_SLOTS: `o estágio ${ST[to]} já está cheio neste ciclo (limite da largura)`,
        NO_ROB_SLOTS: 'o ROB está cheio',
        NO_IW_SLOTS: 'a janela de instruções está cheia',
        NO_RS: 'não há estação de reserva livre para a sua unidade',
        MEMBUSY: 'a memória de dados está ocupada',
        BRANCH: 'a busca para depois de um desvio',
        CDB_WAIT: 'o barramento de resultados está ocupado',
      }[cause] || cause;
      return `${ins(op, n)} não avançou de <b>${ST[from]}</b> para <b>${ST[to]}</b>: ${why}.`;
    }
    return esc(raw);
  }
  function renderEvents(S, snap, byN) {
    const c = snap.cycle;
    let h = '';
    for (let s = 0; s < 7; ++s) {
      const xs = snap.instr.filter((x) => x.t[s] === c);
      for (const x of xs) {
        h += `<div class="ev" data-n="${x.n}"><span class="st st-${STAGES[s].k}" title="${esc(STAGES[s].name)}">${STAGES[s].k}</span>`
          + `<span class="ins">#${x.n} ${esc(insName(x))}</span><span class="what">${describe(STAGES[s].k, x, snap)}</span></div>`;
      }
    }
    if (!h) h = '<div class="ev-empty">Nenhuma instrução mudou de estágio neste ciclo.</div>';
    const stalls = (snap.log || '').split('\n').filter(Boolean);
    if (stalls.length) {
      h += `<div class="ev-sep">Bloqueios (stalls) neste ciclo</div>`;
      const counts = new Map();
      for (const l of stalls) { const k = l.replace(/^@-?\d+\s+/, ''); counts.set(k, (counts.get(k) || 0) + 1); }
      h += [...counts].map(([l, n]) => `<div class="ev stall" title="${esc(l)}"><span class="ico">${n > 1 ? n + '×' : '!'}</span><span class="what">${translateStall(l)}</span></div>`).join('');
    }
    $('#events').innerHTML = h;
  }

  // --- ocupação -------------------------------------------------------------
  function renderOccupancy(S, snap) {
    const cfg = S.header.config, r = snap.res;
    const item = (label, busy, tot, stalls, help) => {
      const pct = tot ? Math.min(100, (busy / tot) * 100) : 0;
      return `<div class="occ" title="${esc(help)}"><div class="occ-top"><span>${label}</span><b>${busy}/${tot}</b></div>
        <div class="bar${busy >= tot ? ' full' : ''}"><div style="width:${pct}%"></div></div>
        <small class="${stalls ? 'stl' : ''}">${stalls ? `${stalls} bloqueio${stalls > 1 ? 's' : ''} acumulado${stalls > 1 ? 's' : ''}` : 'sem bloqueios'}</small></div>`;
    };
    $('#occupancy').innerHTML =
      item('Registradores físicos', r.prf.busy, cfg.pregs, r.prf.stalls, 'Registradores físicos alocados') +
      item(cfg.tomasulo ? 'Estações de reserva / janela' : 'Janela de instruções', r.iw.busy, cfg.wins, r.iw.stalls, 'Entradas ocupadas da janela') +
      item('Reorder buffer', r.rob.busy, cfg.robs, r.rob.stalls, 'Entradas ocupadas do ROB') +
      item('Fila de loads', r.lq.busy, cfg.lqs, r.lq.stalls, 'Entradas ocupadas da LQ') +
      item('Fila de stores', r.sq.busy, cfg.sqs, r.sq.stalls, 'Entradas ocupadas da SQ');
  }

  // --- renomeação -----------------------------------------------------------
  function renderRename(S, snap, prev) {
    const pr = prev || null;
    let h = '<thead><tr><th>Lógico</th><th>Mapeado em</th><th>Estado</th><th class="num">Valor efetivado</th></tr></thead><tbody>';
    snap.rf.forEach((r, i) => {
      const old = pr && pr.rf[i];
      const ch = old && (old.pn !== r.pn || old.qi !== r.qi || old.vi !== r.vi);
      const state_ = r.pn < 0 ? '<span class="tag">sem mapeamento</span>' : r.qi ? '<span class="tag wait">valor pendente</span>' : '<span class="tag ok">pronto</span>';
      h += `<tr><td><b class="mono">x${i + 1}</b></td><td class="mono${ch ? ' changed-flash' : ''}">${r.pn < 0 ? '—' : 'P' + r.pn}</td><td>${state_}</td><td class="num mono">0x${hex(r.vi, 8)}</td></tr>`;
    });
    $('#rat').innerHTML = h + '</tbody>';
    const busy = snap.prf.filter((p) => p.busy).length;
    $('#prf-count').textContent = `(${busy} de ${snap.prf.length} alocados)`;
    $('#prf').innerHTML = snap.prf.map((p, i) => {
      const o = pr && pr.prf[i];
      const ch = o && (o.busy !== p.busy || o.qi !== p.qi || o.vi !== p.vi);
      const cls = !p.busy ? 'free' : p.qi ? 'wait' : 'ready';
      const tip = !p.busy ? 'livre' : `guarda x${p.ri}${p.qi ? ', esperando o resultado' : `, valor 0x${hex(p.vi, 8)}`}`;
      return `<div class="preg ${cls}${ch ? ' changed-flash' : ''}" title="P${i + 1}: ${tip}"><b>P${i + 1}</b>${p.busy ? `<span class="r">x${p.ri}</span>` : ''}<span class="v">${p.busy && !p.qi ? hex(p.vi) : p.busy ? '⏳' : '&nbsp;'}</span></div>`;
    }).join('');
  }

  // --- unidades funcionais ---------------------------------------------------
  function renderFUs(S, snap, byN) {
    const used = new Set(S.rows.map((r) => r.fu));
    if (S.header.config.unilsu) used.delete('S');
    const fus = S.header.fus.map((f, i) => ({ ...f, ...snap.fus[i] })).filter((f) => f.tot > 0 && used.has(f.name));
    $('#fus').innerHTML = fus.map((f) => {
      const label = f.name === 'L' && S.header.config.unilsu ? 'Load/Store' : (FU_NAMES[f.name] || f.name);
      return `<div class="fu-row"><span>${label}</span><div class="fu-units">${f.units.map((n) => n == null
        ? '<span class="fu-unit">livre</span>'
        : `<span class="fu-unit busy" data-n="${n}">#${n} ${esc(byN.get(n)?.op || '')}</span>`).join('')}</div></div>`;
    }).join('') || '<div class="empty">—</div>';
  }

  // --- janela de instruções -------------------------------------------------
  function opnd(p, c) {
    if (p == null) return '<span class="muted">—</span>';
    if (c === -2) return `<span class="tag wait">P${p} ⏳</span>`;
    if (c >= 0) return `<span class="tag ok" title="disponível no ciclo ${c}">P${p} ✓${c}</span>`;
    return `<span class="mono">P${p}</span>`;
  }
  function renderIW(S, snap, prev, byN) {
    const prevSet = new Set((prev?.iw || []).map((e) => e.n));
    const rows = [...snap.iw].sort((a, b) => a.n - b.n);
    $('#iw-count').textContent = `(${snap.res.iw.busy} de ${S.header.config.wins} ocupadas)`;
    if (!rows.length) { $('#iw').innerHTML = '<tbody><tr><td class="empty">Janela vazia.</td></tr></tbody>'; return; }
    let h = '<thead><tr><th class="num">Entrada</th><th>Instrução</th><th>Destino</th><th>Fonte 1</th><th>Fonte 2</th><th>Imediato / fonte 3</th><th>Situação</th></tr></thead><tbody>';
    for (const e of rows) {
      const x = byN.get(e.n);
      const status = e.issued ? '<span class="tag new">emitida neste ciclo</span>'
        : (e.cj === -2 || e.ck === -2 || e.cl === -2) ? '<span class="tag wait">esperando operando</span>'
        : '<span class="tag ok">pronta, esperando unidade</span>';
      const third = e.imm != null ? `<span class="mono">${e.imm}</span>` : opnd(e.pl, e.cl);
      h += `<tr data-n="${e.n}" class="${!prevSet.has(e.n) ? 'changed-flash' : ''}"><td class="num">${e.slot}</td><td class="mono">#${e.n} ${esc(x ? insName(x) : e.op)}</td>
        <td class="mono">${preg(e.pi)}</td><td>${opnd(e.pj, e.cj)}</td><td>${e.immk != null ? e.immk : opnd(e.pk, e.ck)}</td><td>${third}</td><td>${status}</td></tr>`;
    }
    $('#iw').innerHTML = h + '</tbody>';
  }

  // --- filas de load/store --------------------------------------------------
  function renderLSQ(S, snap) {
    const cfg = S.header.config;
    const q = (k, title, size, regLabel) => {
      const xs = snap.instr.filter((x) => x.lsq && x.lsq.q === k && x.lsq.inq === 1);
      const body = xs.length
        ? `<table class="mini"><thead><tr><th>Instrução</th><th>${regLabel}</th><th class="num">Endereço</th><th class="num">Pronto</th></tr></thead><tbody>`
          + xs.map((x) => `<tr data-n="${x.n}"><td class="mono">#${x.n} ${esc(x.op)}</td><td class="mono">${preg(x.lsq.reg)}</td><td class="num mono">0x${hex(x.lsq.efad, 4)}</td><td class="num">${x.lsq.c >= 0 ? x.lsq.c : '⏳'}</td></tr>`).join('')
          + '</tbody></table>'
        : '<div class="empty">vazia</div>';
      return `<div class="lsq-q"><h3>${title} <span class="muted">${xs.length}/${size}</span></h3>${body}</div>`;
    };
    $('#lsq').innerHTML = q('L', 'Fila de loads (LQ)', cfg.lqs, 'Destino') + q('S', 'Fila de stores (SQ)', cfg.sqs, 'Dado');
  }

  // --- ROB ------------------------------------------------------------------
  function renderROB(S, snap, prev, byN) {
    const cfg = S.header.config, r = snap.res.rob;
    $('#rob-count').textContent = `(${r.busy} de ${cfg.robs} ocupadas)`;
    const prevSet = new Set((prev?.rob || []).map((e) => e.n));
    // ordena a partir da cabeça (fila circular)
    const ents = [...snap.rob].sort((a, b) => ((a.slot - r.head + cfg.robs) % cfg.robs) - ((b.slot - r.head + cfg.robs) % cfg.robs));
    if (!ents.length) { $('#rob').innerHTML = '<tbody><tr><td class="empty">ROB vazio.</td></tr></tbody>'; return; }
    let h = '<thead><tr><th class="num">Entrada</th><th></th><th>Instrução</th><th>Destino lógico</th><th>Físico anterior <span class="muted">(liberado no commit)</span></th><th>Situação</th></tr></thead><tbody>';
    ents.forEach((e, i) => {
      const x = byN.get(e.n);
      h += `<tr data-n="${e.n}" class="${!prevSet.has(e.n) ? 'changed-flash' : ''}"><td class="num">${e.slot}</td>
        <td>${i === 0 ? '<span class="tag head" title="Próxima a fazer commit">cabeça</span>' : ''}</td>
        <td class="mono">#${e.n} ${esc(x ? insName(x) : '')}</td>
        <td class="mono">${e.ri >= 0 ? 'x' + e.ri : '—'}</td><td class="mono">${e.piold >= 0 ? 'P' + e.piold : '—'}</td>
        <td>${e.cplt ? '<span class="tag ok">concluída</span>' : '<span class="tag wait">em andamento</span>'}${e.st ? ' <span class="tag">store</span>' : ''}</td></tr>`;
    });
    $('#rob').innerHTML = h + '</tbody>';
  }

  // --- microarquitetura -----------------------------------------------------
  const cloneHtml = (sel) => { const el = $(sel); return el ? el.outerHTML.replace(/ id="[^"]*"/, '') : ''; };
  function renderMicro(S, snap, prev, byN) {
    const ctx = { S, snap, prev, byN };
    $('#ma').innerHTML = Microarch.render(ctx, state.comp);
    const panels = {
      iw: `<div class="table-scroll">${cloneHtml('#iw')}</div>`,
      rob: `<div class="table-scroll">${cloneHtml('#rob')}</div>`,
      lsq: cloneHtml('#lsq'),
      rat: cloneHtml('#rat'),
      prf: cloneHtml('#prf') + `<div class="legend small"><span class="chip free">livre</span><span class="chip wait">esperando valor</span><span class="chip ready">valor pronto</span></div>`,
    };
    const d = Microarch.detail(state.comp, ctx, panels);
    const win = $('#ma-win');
    if (d) {
      $('#ma-win-title').textContent = d.title;
      const body = $('#ma-win-body'), sc = body.scrollTop;
      body.innerHTML = d.html; body.scrollTop = sc;
    }
    win.hidden = !d;
  }
  function selectComp(id) {
    if (!id) return;
    state.comp = state.comp === id && !$('#ma-win').hidden ? null : id;
    const S = state.sim, snap = S.cycles[state.cur];
    renderMicro(S, snap, state.cur > 0 ? S.cycles[state.cur - 1] : null, new Map(snap.instr.map((x) => [x.n, x])));
    applyFocus();
  }
  function closeComp() { if (state.comp) selectComp(state.comp); }
  $('#ma-win-close').onclick = closeComp;
  // a janela pode ser arrastada pelo título
  $('#ma-win-head').addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const win = $('#ma-win'), r = win.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev) => {
      win.style.left = Math.max(0, Math.min(innerWidth - 80, ev.clientX - dx)) + 'px';
      win.style.top = Math.max(0, Math.min(innerHeight - 40, ev.clientY - dy)) + 'px';
      win.style.right = 'auto';
    };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });

  // --- painéis opcionais (menu "Painéis") -------------------------------------
  const PANELS = [
    ['pipe', 'Diagrama do pipeline', 'tabela F D P I X W C e linha do tempo', true],
    ['events', 'O que aconteceu no ciclo', 'eventos e bloqueios explicados', true],
    ['deps', 'Dependências', 'RAW, WAR, WAW e o que segura o commit', false],
    ['rename', 'Renomeação de registradores', 'tabela de mapeamento e registradores físicos', false],
    ['iw', 'Janela de instruções', 'operandos de cada entrada', false],
    ['rob', 'Reorder buffer (ROB)', 'todas as entradas, da cabeça à cauda', false],
    ['lsq', 'Filas de load / store', 'LQ e SQ com endereços', false],
    ['fus', 'Unidades funcionais', 'quem ocupa cada unidade', false],
    ['occupancy', 'Ocupação dos recursos', 'barras de uso e bloqueios', false],
    ['raw', 'Saída original do FREESS', 'texto do simulador, em inglês', false],
  ];
  state.panels = Object.assign(Object.fromEntries(PANELS.map(([k, , , on]) => [k, on])), store.get('panels') || {});
  function applyPanels() {
    $$('#view-sim [data-panel]').forEach((el) => el.classList.toggle('hidden', !state.panels[el.dataset.panel]));
    $$('#panel-list input').forEach((cb) => { cb.checked = !!state.panels[cb.dataset.p]; });
  }
  $('#panel-list').innerHTML = PANELS.map(([k, name, desc]) => `<label><input type="checkbox" data-p="${k}"><span>${name}<small>${desc}</small></span></label>`).join('')
    + '<div class="menu-actions"><button class="ghost small" data-act="min">Só o essencial</button><button class="ghost small" data-act="all">Mostrar tudo</button></div>';
  $('#panel-list').addEventListener('change', (e) => {
    const cb = e.target.closest('input[data-p]'); if (!cb) return;
    state.panels[cb.dataset.p] = cb.checked; store.set('panels', state.panels); applyPanels();
  });
  $('#panel-list').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    PANELS.forEach(([k, , , on]) => { state.panels[k] = b.dataset.act === 'all' ? true : on; });
    store.set('panels', state.panels); applyPanels();
  });
  document.addEventListener('click', (e) => { const m = $('#panel-menu'); if (m.open && !m.contains(e.target)) m.open = false; });
  applyPanels();
  $('#ma').addEventListener('click', (e) => { const g = e.target.closest('[data-comp]'); if (g) selectComp(g.dataset.comp); });
  $('#ma').addEventListener('keydown', (e) => {
    const g = e.target.closest('[data-comp]');
    if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); selectComp(g.dataset.comp); }
  });

  // --- dependências -----------------------------------------------------------
  function depCtx() {
    const S = state.sim, snap = S.cycles[state.cur];
    return { S, snap, byN: new Map(snap.instr.map((x) => [x.n, x])) };
  }
  function renderDeps() {
    if (!state.sim) return;
    const ctx = depCtx();
    const sc = $('#dep-graph').scrollTop;
    $('#dep-graph').innerHTML = Deps.graph(ctx, state.depFilters);
    $('#dep-graph').scrollTop = sc;
    $('#dep-side').innerHTML = Deps.side(ctx, state.pinned, state.depFilters);
    $('#dep-rob').innerHTML = Deps.robOrder(ctx);
  }
  $$('#dep-filters input').forEach((cb) => cb.addEventListener('change', () => {
    state.depFilters[cb.dataset.t] = cb.checked; renderDeps(); applyFocus();
  }));

  // --- destaque de uma instrução em todos os painéis -------------------------
  function setFocus(n) { state.focus = n; applyFocus(); }
  function applyFocus() {
    const n = state.pinned ?? state.focus;
    $$('#view-sim .hl, #ma-win .hl').forEach((el) => el.classList.remove('hl'));
    $$('#dep-graph .on').forEach((el) => el.classList.remove('on'));
    $('#dep-graph').classList.toggle('has-focus', n != null);
    if (n == null) return;
    $$(`#view-sim [data-n="${n}"], #ma-win [data-n="${n}"]`).forEach((el) => el.classList.add('hl'));
    $$(`#dep-graph .dep-n${n}`).forEach((el) => el.classList.add('on'));
  }
  function togglePin(n) { state.pinned = state.pinned === n ? null : n; renderDeps(); applyFocus(); }
  for (const root of [$('#view-sim'), $('#ma-win')]) {
    root.addEventListener('mouseover', (e) => {
      const el = e.target.closest('[data-n]');
      const n = el ? +el.dataset.n : null;
      if (n !== state.focus) setFocus(n);
    });
    root.addEventListener('mouseleave', () => setFocus(null));
    root.addEventListener('click', (e) => {
      if (e.target.closest('#pipe')) return;
      const el = e.target.closest('[data-n]');
      if (el) togglePin(+el.dataset.n);
    });
  }

  // ======================================================================
  // Inicialização
  // ======================================================================
  function init() {
    let loaded = false;
    const m = location.hash.match(/#p=([\w-]+)/);
    if (m) { try { restore(b64d(m[1])); loaded = true; toast('Programa carregado a partir do link.'); } catch { toast('Link inválido.'); } }
    if (!loaded) { const d = store.get('draft'); if (d && d.a) { restore(d); loaded = true; } }
    if (!loaded) {
      const ex = EXAMPLES.find((e) => e.id === 'ex1');
      if (ex) { loadMachineProgram(ex.program, ex.params, 'ex1'); asmEl.value = EX1_ASM; reassemble(); }
      else afterLoad();
    }
  }
  init();
})();
