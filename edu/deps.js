/*
 * FREESS Edu — dependências entre instruções e o papel do ROB.
 *
 * As dependências são calculadas a partir dos registradores LÓGICOS do programa
 * (cabeçalho do JSON) seguindo a ordem dinâmica das instruções:
 *   RAW (verdadeira): j lê xr escrito antes por i      → j espera o resultado de i (tag P)
 *   WAR (anti):       j escreve xr que i (anterior) lê  → eliminada pela renomeação
 *   WAW (saída):      j escreve xr já escrito por i     → eliminada pela renomeação;
 *                                                        o ROB efetiva em ordem e libera o P antigo
 * O estado de cada dependência ("resolvida", "pendente") usa os tempos do ciclo atual.
 */
(function () {
  'use strict';
  const F = 0, D = 1, P = 2, I = 3, X = 4, W = 5, C = 6;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const TYPES = {
    RAW: { name: 'RAW', long: 'leitura após escrita', what: 'dependência verdadeira', color: 'raw' },
    WAR: { name: 'WAR', long: 'escrita após leitura', what: 'antidependência (falsa)', color: 'war' },
    WAW: { name: 'WAW', long: 'escrita após escrita', what: 'dependência de saída (falsa)', color: 'waw' },
  };

  // ---------------------------------------------------------------------------
  function srcsOf(st) {
    // read_program(): R → rs1,rs2 · I/LW → rs1 · SW → rs1 (dado), rs2 (base) · BEQ/BNE → rs1, rs2
    const out = [];
    if (st.rs1 > 0) out.push({ r: st.rs1, slot: 1 });
    if (st.rs2 > 0) out.push({ r: st.rs2, slot: 2 });
    if (st.imv === 0 && st.rs3 > 0) out.push({ r: st.rs3, slot: 3 });
    return out;
  }
  function compute(S) {
    if (S._deps) return S._deps;
    const prog = S.header.program;
    const rows = S.rows;
    const lastW = {}, readers = {};
    const deps = [];
    rows.forEach((row, j) => {
      const st = prog[row.pc];
      if (!st) return;
      for (const s of srcsOf(st)) {
        if (lastW[s.r] != null) deps.push({ type: 'RAW', a: lastW[s.r], b: j, r: s.r, slot: s.slot });
        (readers[s.r] ||= []).push({ j, slot: s.slot });
      }
      if (st.rd > 0) {
        const r = st.rd;
        for (const k of readers[r] || []) if (k.j !== j) deps.push({ type: 'WAR', a: k.j, b: j, r, slot: k.slot });
        if (lastW[r] != null) deps.push({ type: 'WAW', a: lastW[r], b: j, r });
        lastW[r] = j; readers[r] = [];
      }
    });
    // a e b são índices em rows; guardamos também o número da instrução
    for (const d of deps) { d.na = rows[d.a].n; d.nb = rows[d.b].n; }
    S._deps = deps;
    return deps;
  }

  // ---------------------------------------------------------------------------
  // Estado e explicação de uma dependência no ciclo atual
  // ---------------------------------------------------------------------------
  const tag = (x) => `<span class="mono" data-n="${x.n}">#${x.n} ${esc(x.op)}</span>`;
  function explain(d, ctx) {
    const { snap } = ctx;
    const now = snap.cycle;
    const byN = ctx.byN;
    const A = byN.get(d.na), B = byN.get(d.nb);
    const r = `x${d.r}`;
    const at = (x, s) => (x && x.t[s] != null && x.t[s] <= now ? x.t[s] : null);
    if (!B) return { status: 'future', text: 'A instrução dependente ainda não foi buscada.' };
    if (d.type === 'RAW') {
      const p = A?.pd;
      const wA = at(A, W), iB = at(B, I), pB = at(B, P);
      let status, text;
      const storeData = B.fu === 'S' && d.slot === 1;
      if (storeData) {
        // o store é emitido para calcular o endereço; o DADO é esperado na fila de stores
        status = wA != null ? 'done' : 'wait';
        text = `O store não precisa do dado para calcular o endereço: ${tag(B)} vai para a fila de stores (SQ) e lá espera o dado <b>P${p}</b>. `
          + (wA != null ? `O dado chegou quando ${tag(A)} fez write-back no ciclo <b>${wA}</b>.` : `Ele ainda não chegou: ${tag(A)} não terminou.`);
      } else if (iB != null) {
        status = 'done';
        text = wA == null
          ? `${tag(B)} foi emitida sem esperar <b>P${p}</b>.`
          : pB != null && wA >= pB
          ? `${tag(B)} esperou na janela pelo resultado de ${tag(A)}. Quando ${tag(A)} fez write-back no ciclo <b>${wA}</b>, <b>P${p}</b> ficou pronto pelo barramento de resultados e ${tag(B)} pôde ser emitida (ciclo <b>${iB}</b>).`
          : `O valor de ${r} (<b>P${p}</b>) já estava pronto quando ${tag(B)} chegou à janela, então essa dependência não causou espera.`;
      } else if (wA != null) {
        status = 'ready';
        text = `<b>P${p}</b> já está pronto (write-back de ${tag(A)} no ciclo ${wA}). Se ${tag(B)} ainda não foi emitida, ela está esperando outro operando ou uma unidade livre.`;
      } else {
        status = 'wait';
        text = `${tag(B)} precisa de ${r}, que ${tag(A)} vai produzir em <b>P${p ?? '?'}</b>. Até o write-back de ${tag(A)}, ${tag(B)} espera na janela com o operando marcado ⏳.`;
      }
      return { status, text: `${r}: ${tag(A)} escreve, ${tag(B)} lê. ` + text };
    }
    if (d.type === 'WAR') {
      const iA = at(A, I), wB = at(B, W);
      const ooo = wB != null && (iA == null || wB < iA);
      return {
        status: ooo ? 'ooo' : 'renamed',
        text: `${tag(A)} lê ${r} e depois ${tag(B)} escreve ${r}. Com a renomeação, ${tag(B)} escreve num registrador físico novo (<b>P${B.pd ?? '?'}</b>), e ${tag(A)} continua lendo o antigo (<b>P${A?.[`ps${d.slot ?? 1}`] ?? '?'}</b>), então nada precisa esperar.`
          + (ooo ? ` <b>Aconteceu de fato:</b> ${tag(B)} escreveu no ciclo ${wB}, ${iA == null ? 'antes de ' + tag(A) + ' ser emitida' : 'antes de ' + tag(A) + ' ler, no ciclo ' + iA}. Sem renomeação, ${tag(A)} leria o valor errado.` : ''),
      };
    }
    // WAW
    const wA = at(A, W), wB = at(B, W), cB = at(B, C);
    const ooo = wB != null && (wA == null || wB < wA);
    return {
      status: ooo ? 'ooo' : 'renamed',
      text: `${tag(A)} e ${tag(B)} escrevem ${r}, em registradores físicos diferentes (<b>P${A?.pd ?? '?'}</b> e <b>P${B.pd ?? '?'}</b>). `
        + `O ROB efetiva as duas em ordem, então o valor final de ${r} é o de ${tag(B)}. Quando ${tag(B)} fizer commit, o físico antigo <b>P${B.pold ?? '?'}</b> é liberado`
        + (cB != null ? ` (aconteceu no ciclo ${cB}).` : '.')
        + (ooo ? ` <b>Aconteceu de fato:</b> ${tag(B)} terminou ${wA == null ? 'antes de ' + tag(A) : 'no ciclo ' + wB + ', antes de ' + tag(A) + ' (ciclo ' + wA + ')'}.` : ''),
    };
  }
  const STATUS = {
    done: ['resolvida', 'ok'], ready: ['valor pronto', 'ok'], wait: ['esperando', 'wait'],
    renamed: ['eliminada pela renomeação', ''], ooo: ['eliminada pela renomeação (fora de ordem!)', 'new'], future: ['futura', ''],
  };

  // ---------------------------------------------------------------------------
  // Grafo (SVG): instruções em linhas, arcos à esquerda
  // ---------------------------------------------------------------------------
  function graph(ctx, filters) {
    const { S, snap } = ctx;
    const deps = compute(S).filter((d) => filters[d.type]);
    const now = snap.cycle;
    const RH = 24, TOP = 8, ARC = 170, XT = ARC + 14;
    const rows = S.rows;
    const H = TOP + rows.length * RH + 8;
    const y = (i) => TOP + i * RH + RH / 2;
    let s = `<svg class="dep-svg" viewBox="0 0 560 ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Grafo de dependências">`;
    s += `<defs>${['raw', 'war', 'waw'].map((c) => `<marker id="dep-arr-${c}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L8,4 L0,8 z" class="dep-head-${c}"/></marker>`).join('')}</defs>`;
    rows.forEach((row, i) => {
      const x = ctx.byN.get(row.n);
      const fut = !x;
      const done = x && x.t[C] != null;
      s += `<g class="dep-row${fut ? ' fut' : ''}${done ? ' done' : ''}" data-n="${row.n}">`
        + `<rect class="dep-rowbg" x="${XT - 4}" y="${TOP + i * RH + 1}" width="${560 - XT}" height="${RH - 2}" rx="4"/>`
        + `<circle class="dep-dot" cx="${ARC + 4}" cy="${y(i)}" r="3.5"/>`
        + `<text class="dep-n" x="${XT + 24}" y="${y(i) + 4}" text-anchor="end">#${row.n}</text>`
        + `<text class="dep-ins" x="${XT + 32}" y="${y(i) + 4}">${esc(row.op.padEnd(4))} ${esc(row.args)}</text>`
        + `<text class="dep-ren" x="${XT + 220}" y="${y(i) + 4}">${row.pd != null && row.rd > 0 ? `x${row.rd}→P${row.pd}` : ''}</text>`
        + `<text class="dep-it" x="552" y="${y(i) + 4}" text-anchor="end">it.${row.it}</text></g>`;
    });
    // arcos: mais longos ficam mais à esquerda
    const sorted = [...deps].sort((p, q) => (q.b - q.a) - (p.b - p.a));
    for (const d of sorted) {
      const span = d.b - d.a;
      const bulge = Math.min(ARC - 10, 18 + span * 13) + (d.type === 'RAW' ? 0 : d.type === 'WAR' ? 5 : 10);
      const x0 = ARC, y0 = y(d.a), y1 = y(d.b);
      const B = ctx.byN.get(d.nb);
      const active = B && d.type === 'RAW' && !(B.t[I] != null && B.t[I] <= now);
      const fut = !B;
      const cls = `dep-arc ${TYPES[d.type].color}${active ? ' active' : ''}${fut ? ' fut' : ''} dep-n${d.na} dep-n${d.nb}`;
      s += `<path class="${cls}" d="M${x0},${y0} C${x0 - bulge},${y0} ${x0 - bulge},${y1} ${x0 + 1},${y1}" marker-end="url(#dep-arr-${TYPES[d.type].color})"><title>${d.type} em x${d.r}: #${d.na} → #${d.nb}</title></path>`;
      s += `<text class="dep-lbl ${TYPES[d.type].color} dep-n${d.na} dep-n${d.nb}${fut ? ' fut' : ''}" x="${x0 - bulge * 0.75 - 2}" y="${(y0 + y1) / 2 + 3}" text-anchor="end">x${d.r}</text>`;
    }
    s += '</svg>';
    return s;
  }

  // ---------------------------------------------------------------------------
  // Painel da instrução selecionada / resumo
  // ---------------------------------------------------------------------------
  function side(ctx, n, filters) {
    const { S } = ctx;
    const deps = compute(S).filter((d) => filters[d.type]);
    const count = (t) => compute(S).filter((d) => d.type === t).length;
    if (n == null) {
      return `<h3>Três tipos de dependência</h3>
        <div class="dep-card raw"><b>RAW: ${TYPES.RAW.long}</b> <span class="muted">(${count('RAW')} no programa)</span><br>
          Dependência <b>verdadeira</b>: a instrução precisa do valor. Ela espera na <b>janela</b> com o operando marcado ⏳ até o produtor fazer write-back;
          o resultado chega pelo barramento de resultados, identificado pelo registrador físico (P).</div>
        <div class="dep-card war"><b>WAR: ${TYPES.WAR.long}</b> <span class="muted">(${count('WAR')})</span><br>
          Dependência <b>falsa</b>: só existe porque as duas usam o mesmo nome de registrador. A <b>renomeação</b> dá um P novo para quem escreve, e o leitor continua com o antigo.</div>
        <div class="dep-card waw"><b>WAW: ${TYPES.WAW.long}</b> <span class="muted">(${count('WAW')})</span><br>
          Também <b>falsa</b> e eliminada pela renomeação. O <b>ROB</b> garante que os resultados sejam efetivados na ordem do programa, e o P antigo só é liberado no commit de quem o substituiu.</div>
        <p class="hint">Clique numa instrução (aqui ou em qualquer painel) para ver as dependências dela e como foram resolvidas neste ciclo.</p>`;
    }
    const x = S.rows.find((r) => r.n === n);
    const mine = deps.filter((d) => d.na === n || d.nb === n);
    let h = `<h3>Dependências de <span class="mono">#${n} ${esc(x?.op)} ${esc(x?.args)}</span></h3>`;
    if (!mine.length) return h + '<div class="empty">Nenhuma dependência (com os filtros atuais).</div>';
    const groups = [['RAW', mine.filter((d) => d.type === 'RAW' && d.nb === n), 'Precisa de valores de'],
      ['RAW', mine.filter((d) => d.type === 'RAW' && d.na === n), 'Fornece valor para'],
      ['WAR', mine.filter((d) => d.type === 'WAR'), 'Antidependências (WAR)'],
      ['WAW', mine.filter((d) => d.type === 'WAW'), 'Dependências de saída (WAW)']];
    for (const [t, list, title] of groups) {
      if (!list.length) continue;
      h += `<div class="dep-group"><div class="dep-gt ${TYPES[t].color}">${title}</div>`;
      for (const d of list) {
        const e = explain(d, ctx);
        const [lab, cls] = STATUS[e.status];
        h += `<div class="dep-item"><span class="tag ${cls}">${lab}</span> ${e.text}</div>`;
      }
      h += '</div>';
    }
    return h;
  }

  // ---------------------------------------------------------------------------
  // ROB: commit em ordem neste ciclo
  // ---------------------------------------------------------------------------
  function robOrder(ctx) {
    const { S, snap } = ctx;
    const cfg = S.header.config, r = snap.res.rob, now = snap.cycle;
    const ents = [...snap.rob].sort((a, b) => ((a.slot - r.head + cfg.robs) % cfg.robs) - ((b.slot - r.head + cfg.robs) % cfg.robs));
    const committed = snap.instr.filter((x) => x.t[C] === now);
    let h = '';
    if (committed.length) h += `<p>Neste ciclo fizeram commit: ${committed.map((x) => `<span class="mono" data-n="${x.n}">#${x.n} ${esc(x.op)}</span>`).join(', ')}${committed.some((x) => x.pold != null) ? `, liberando ${committed.filter((x) => x.pold != null).map((x) => 'P' + x.pold).join(', ')}` : ''}.</p>`;
    if (!ents.length) return h + '<div class="empty">ROB vazio neste ciclo.</div>';
    const blockerIdx = ents.findIndex((e) => !e.cplt);
    const blocker = blockerIdx >= 0 ? ctx.byN.get(ents[blockerIdx].n) : null;
    const waiting = blockerIdx >= 0 ? ents.slice(blockerIdx + 1).filter((e) => e.cplt) : [];
    if (blocker) {
      const fin = S.rows.find((x) => x.n === blocker.n)?.t[W];
      h += `<div class="dep-card rob"><b>Quem segura o commit:</b> <span class="mono" data-n="${blocker.n}">#${blocker.n} ${esc(blocker.op)} ${esc(blocker.args)}</span>
        é a instrução mais antiga ainda não concluída${blockerIdx === 0 ? ' e está na cabeça do ROB' : ''}.
        ${waiting.length ? `<b>${waiting.length}</b> instrução(ões) mais nova(s) já terminaram, mas só podem fazer commit depois dela: ${waiting.map((e) => { const x = ctx.byN.get(e.n); return `<span class="mono" data-n="${e.n}">#${e.n} ${esc(x?.op)}</span>`; }).join(', ')}.` : ''}
        ${fin != null ? `<span class="muted">(Ela termina no ciclo ${fin}.)</span>` : ''}
        ${blockerIdx > 0 ? `<br>As ${blockerIdx} instrução(ões) à frente dela já terminaram e saem nos próximos ciclos: o commit retira no máximo <b>${cfg.cw}</b> por ciclo.` : ''}</div>`;
    } else {
      h += `<div class="dep-card rob">Todas as instruções no ROB já terminaram. O commit só não é imediato por causa da largura do commit (${cfg.cw} por ciclo).</div>`;
    }
    // faixa do ROB em ordem
    h += '<div class="rob-strip" aria-label="ROB da cabeça para a cauda">';
    ents.forEach((e, i) => {
      const x = ctx.byN.get(e.n);
      const cls = e.cplt ? 'done' : (i === blockerIdx ? 'block' : 'run');
      const waitC = e.cplt && x && x.t[W] != null ? now - x.t[W] : null;
      h += `<div class="rob-cell ${cls}" data-n="${e.n}" title="#${e.n} ${esc(x ? x.op + ' ' + x.args : '')}${e.cplt ? ` · concluída no ciclo ${x?.t[W]}` : ' · em andamento'}">`
        + `${i === 0 ? '<span class="rob-head">cabeça</span>' : ''}<b>#${e.n}</b><span>${esc(x?.op || '')}</span>`
        + `<small>${e.cplt ? (waitC > 0 ? `✓ esperando ${waitC}c` : '✓') : i === blockerIdx ? '⏳ bloqueia' : '…'}</small></div>`;
    });
    h += '</div><p class="hint">Da cabeça (à esquerda, mais antiga) para a cauda. Verde: concluída. Vermelho: a mais antiga não concluída, que impede o commit de todas atrás dela.</p>';
    return h;
  }

  window.Deps = { compute, graph, side, robOrder, TYPES };
})();
