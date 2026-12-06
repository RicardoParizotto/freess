/*
 * FREESS Edu — diagrama da microarquitetura (inspirado em processor_diagram.png).
 *
 * O desenho é gerado a partir da configuração da máquina (larguras, nº de ALUs,
 * estágios do multiplicador, tamanho das filas…) e mostra, em cada bloco, as
 * instruções que estão nele no ciclo atual. Cada bloco é clicável: detail()
 * devolve o HTML com o conteúdo do bloco nesse ciclo.
 *
 * Posição de cada instrução, a partir dos tempos t = [F,D,P,I,X,W,C] do ciclo atual:
 *   fila de busca  último estágio alcançado = F
 *   decodificação  último estágio alcançado = D
 *   janela         entradas da janela de instruções (snap.iw)
 *   unidades       entre X e W: o estágio k = ciclo − t[X]
 *   write-back     t[W] == ciclo
 *   commit         t[C] == ciclo; o ROB vem de snap.rob
 */
(function () {
  'use strict';
  const F = 0, D = 1, P = 2, I = 3, X = 4, W = 5, C = 6;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const lastStage = (t) => { let s = -1; for (let i = 0; i < 7; ++i) if (t[i] != null) s = i; return s; };

  // ---------------------------------------------------------------------------
  // Onde está cada instrução neste ciclo
  // ---------------------------------------------------------------------------
  function locate(ctx) {
    const { S, snap } = ctx;
    const cfg = S.header.config;
    const now = snap.cycle;
    const L = { fetch: [], decode: [], dispatch: [], iw: [], issue: [], wb: [], commit: [],
      mul: [], alu: [], br: [], div: [], agu: [], dcache: [], lq: [], sq: [] };
    for (const x of snap.instr) {
      const t = x.t, ls = lastStage(t);
      if (ls === F) L.fetch.push(x);
      if (ls === D) L.decode.push(x);
      if (t[P] === now) L.dispatch.push(x);
      if (t[I] === now) L.issue.push(x);
      if (t[W] === now) L.wb.push(x);
      if (t[C] === now) L.commit.push(x);
      if (x.lsq && x.lsq.inq === 1) (x.lsq.q === 'L' ? L.lq : L.sq).push(x);
      // em execução: entre X (inclusive) e W (exclusive)
      const executing = t[X] != null && t[X] <= now && (t[W] == null || t[W] > now);
      const issuedNow = t[I] === now;
      const k = t[X] != null ? now - t[X] : -1;
      switch (x.fu) {
        case 'M': if (executing) L.mul.push({ x, k, lat: cfg.mlat }); break;
        case 'D': if (executing) L.div.push({ x, k, lat: cfg.dlat }); break;
        case 'A': if (executing || issuedNow) L.alu.push({ x, k: Math.max(0, k), lat: Math.max(1, cfg.alat) }); break;
        case 'B': if (executing || issuedNow) L.br.push({ x, k: Math.max(0, k), lat: Math.max(1, cfg.blat) }); break;
        case 'L': case 'S':
          if (issuedNow) L.agu.push({ x });
          if (executing && x.fu === 'L') L.dcache.push({ x, k, lat: cfg.llat });
          break;
      }
    }
    const byN = new Map(snap.instr.map((x) => [x.n, x]));
    L.iw = [...snap.iw].sort((a, b) => a.n - b.n).map((e) => ({ e, x: byN.get(e.n) }));
    L.rob = snap.rob;
    return L;
  }

  // Distribui as instruções em execução pelas unidades (usa a ocupação real quando disponível)
  function assignUnits(list, nUnits, unitsArr) {
    const lanes = Array.from({ length: nUnits }, () => []);
    const rest = [];
    for (const it of list) {
      const u = unitsArr ? unitsArr.indexOf(it.x.n) : -1;
      if (u >= 0 && u < nUnits) lanes[u].push(it); else rest.push(it);
    }
    rest.sort((a, b) => b.k - a.k).forEach((it, i) => {
      // procura uma unidade sem ninguém no mesmo estágio
      let u = lanes.findIndex((l) => !l.some((o) => Math.min(o.k, o.lat - 1) === Math.min(it.k, it.lat - 1)));
      if (u < 0) u = i % nUnits;
      lanes[u].push(it);
    });
    return lanes;
  }

  // ---------------------------------------------------------------------------
  // SVG, no estilo do diagrama original (processor_diagram.png) e do Ripes:
  // registradores de pipeline como barras verticais, estágios F D P I X1…Xn W C
  // no topo e, em cada estágio, o texto da instrução que está nele.
  // ---------------------------------------------------------------------------
  const CHW = 6.4;   // largura aproximada de um caractere (10.5px, monoespaçada)
  function ins(x, cx, cy, maxW, anchor = 'middle', extra = '') {
    if (!x) return '';
    const op = String(x.op || '').toLowerCase();
    const full = `#${x.n} ${op} ${x.args || ''}`.trim() + extra;
    const short = `#${x.n} ${op}`.trim() + extra;
    const t = full.length * CHW <= maxW ? full : short.length * CHW <= maxW ? short : `#${x.n}` + extra;
    const w = t.length * CHW + 6;
    const rx = anchor === 'middle' ? cx - w / 2 : anchor === 'end' ? cx - w + 3 : cx - 3;
    return `<g class="ma-ins" data-n="${x.n}"><rect x="${rx}" y="${cy - 11}" width="${w}" height="15" rx="3"/>`
      + `<text x="${cx}" y="${cy}" text-anchor="${anchor}">${esc(t)}</text><title>#${x.n} ${esc(x.op)} ${esc(x.args)}</title></g>`;
  }
  function comp(id, sel, inner, title) {
    return `<g class="ma-comp${sel === id ? ' sel' : ''}" data-comp="${id}" tabindex="0" role="button" aria-label="${esc(title)}"><title>${esc(title)} (clique para ver os detalhes)</title>${inner}</g>`;
  }
  const arrow = (x1, y1, x2, y2, cls = '') => `<line class="ma-wire ${cls}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" marker-end="url(#ma-arr)"/>`;
  const wire = (pts, cls = '', arr = true) => `<polyline class="ma-wire ${cls}" points="${pts.map((p) => p.join(',')).join(' ')}" fill="none"${arr ? ' marker-end="url(#ma-arr)"' : ''}/>`;
  const label = (x, y, txt, cls = '', anchor = 'middle') => `<text class="ma-label ${cls}" x="${x}" y="${y}" text-anchor="${anchor}">${esc(txt)}</text>`;
  const hit = (x, y, w, h) => `<rect class="ma-hit" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
  // registrador de pipeline (barra vertical), opcionalmente dividido em n partes
  const preg = (x, y, w, h, cls, n = 1) => {
    let r = `<rect class="ma-preg ${cls}" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
    for (let i = 1; i < n; ++i) r += `<line class="ma-preg-div" x1="${x}" y1="${y + (i * h) / n}" x2="${x + w}" y2="${y + (i * h) / n}"/>`;
    return r;
  };

  function render(ctx, sel) {
    const { S, snap } = ctx;
    const cfg = S.header.config;
    const L = locate(ctx);
    const fusUsed = new Set(S.rows.map((r) => r.fu));
    const fuSnap = Object.fromEntries(S.header.fus.map((f, i) => [f.name, snap.fus[i]]));

    // ---- linhas de unidades funcionais (como no diagrama original: Mult., LSU, inteiros)
    const rows = [];
    const mulN = Math.max(1, cfg.mlat), dcN = Math.max(1, cfg.llat), divN = Math.max(1, cfg.dlat);
    if (cfg.mfu > 0) {
      const lanes = assignUnits(L.mul, cfg.mfu, fuSnap.M?.units);
      for (let u = 0; u < cfg.mfu; ++u) rows.push({ kind: 'mul', u, items: lanes[u] });
    }
    const hasLSU = cfg.lfu > 0 || fusUsed.has('L') || fusUsed.has('S');
    if (hasLSU) { rows.push({ kind: 'lq' }); rows.push({ kind: 'sq' }); }
    if (cfg.afu > 0) {
      const lanes = assignUnits(L.alu, cfg.afu, fuSnap.A?.units);
      for (let u = 0; u < cfg.afu; ++u) rows.push({ kind: 'alu', u, items: lanes[u] });
    }
    if (cfg.bfu > 0) {
      const lanes = assignUnits(L.br, cfg.bfu, fuSnap.B?.units);
      for (let u = 0; u < cfg.bfu; ++u) rows.push({ kind: 'br', u, items: lanes[u] });
    }
    if (fusUsed.has('D') && cfg.dfu > 0) {
      const lanes = assignUnits(L.div, cfg.dfu, fuSnap.D?.units);
      for (let u = 0; u < cfg.dfu; ++u) rows.push({ kind: 'div', u, items: lanes[u] });
    }
    const nX = Math.max(1, cfg.mfu > 0 ? mulN : 1, hasLSU ? 1 + dcN : 1, rows.some((r) => r.kind === 'div') ? divN : 1);

    // ---- geometria
    const TOP = 70, RH = 50, LANE = 44;
    const nL = Math.max(1, Math.min(8, Math.max(cfg.fw, cfg.dw, cfg.pw || 0)));
    const IWCW = 66, IWCH = 20;
    let FH = nL * LANE;
    let iwRows = Math.max(Math.min(cfg.wins, 8), Math.floor((FH - 8) / IWCH));
    const iwCols = Math.max(1, Math.ceil(cfg.wins / iwRows));
    iwRows = Math.ceil(cfg.wins / iwCols);
    const iwW = iwCols * IWCW + 6, iwH = iwRows * IWCH + 6;
    FH = Math.max(FH, iwH);
    const laneY = (i) => TOP + ((i + 0.5) * FH) / nL;   // as vias se espalham pela altura da frente
    const xIC = 6, xF = 40, wF = 112, xFQ = xF + wF, xDP = xFQ + 10 + 128, xIW = xDP + 10 + 112;
    const xIss = xIW + iwW + 26, xX0 = xIss + 26, XC = 120;
    const xW = xX0 + nX * XC + 8, xC = xW + 128, WIDTH = xC + 150;
    const iwY = TOP + (FH - iwH) / 2;
    const regsY = TOP + FH + 46, regsH = 70, xR = xFQ + 40, wR = 150;
    const LSU_PAD = 12;
    const rowTop = [];
    let acc = 0;
    rows.forEach((r) => { rowTop.push(acc); acc += RH + (r.kind === 'lq' || r.kind === 'sq' ? LSU_PAD : 0); });
    const fuH = acc;
    const bodyBot = Math.max(TOP + fuH, regsY + regsH);
    const loopY = bodyBot + 22;
    const ROB_ROWS = 2;
    // altura fixa (pelo tamanho do ROB), para o desenho não pular de um ciclo para outro
    const robRows = Math.min(ROB_ROWS, Math.max(1, Math.ceil(cfg.robs / Math.max(1, Math.floor((xC + 132 - xF - 12) / 96)))));
    const robY = loopY + 46, robH = robRows * 42 + 6;
    const H = robY + robH + 30;
    // topo da linha i (a LQ tem uma folga em cima, a SQ embaixo, para os rótulos)
    const rowY = (i) => TOP + rowTop[i] + (rows[i]?.kind === 'lq' ? LSU_PAD : 0);
    const rowMid = (i) => rowY(i) + RH / 2 + 4;       // altura da seta da linha i

    let s = `<svg class="ma" viewBox="0 0 ${WIDTH} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Diagrama da microarquitetura">`;
    s += `<defs><marker id="ma-arr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 z" class="ma-arrhead"/></marker></defs>`;

    // ---- cabeçalho: um quadro por estágio, como no diagrama original
    const heads = [
      ['F', (xF + xFQ + 10) / 2, 'Busca'], ['D', (xFQ + 10 + xDP) / 2, 'Decodificação'],
      ['P', (xDP + xIW + iwW) / 2, 'Despacho'], ['I', xIss, 'Emissão'],
    ];
    for (let k = 0; k < nX; ++k) heads.push([nX > 1 ? `X${k + 1}` : 'X', xX0 + k * XC + XC / 2, '']);
    heads.push(['W', xW + 60, 'Write-back'], ['C', xC + 66, 'Commit']);
    for (const [k, hx, name] of heads) {
      const w = k.length > 1 ? 40 : 32;
      s += `<g class="ma-stage"><rect x="${hx - w / 2}" y="8" width="${w}" height="28"/><text x="${hx}" y="29">${k}</text></g>`;
      if (name) s += label(hx, 52, name, 'tiny');
    }
    s += label(xX0 + (nX * XC) / 2, 52, 'Execução', 'tiny');

    // ---- busca: I-cache → unidade de busca → fila de busca
    let g = `<rect class="ma-icache" x="${xIC}" y="${TOP + FH / 2 - 34}" width="22" height="68"/>`
      + `<text class="ma-vlabel" transform="translate(${xIC + 15},${TOP + FH / 2}) rotate(-90)">I-cache</text>`
      + arrow(xIC + 22, TOP + FH / 2, xF - 2, TOP + FH / 2)
      + `<rect class="ma-fetch" x="${xF}" y="${TOP}" width="${wF}" height="${FH}"/>`
      + preg(xFQ, TOP, 10, FH, 'fq', nL);
    for (let i = 0; i < nL; ++i) g += ins(L.fetch[i], xF + wF / 2, laneY(i) + 4, wF - 8);
    if (L.fetch.length > nL) g += label(xF + wF / 2, TOP + FH - 4, `+${L.fetch.length - nL} na fila`, 'tiny');
    g += label(xF + wF / 2, TOP + FH + 16, 'Unidade de busca', 'tiny') + label(xF + wF / 2, TOP + FH + 28, '+ fila de busca', 'tiny');
    s += comp('fetch', sel, g, 'Unidade de busca e fila de busca');

    // ---- decodificação/renomeação: uma via por instrução decodificada no ciclo
    g = hit(xFQ + 10, TOP, xDP - xFQ - 10, FH);
    for (let i = 0; i < nL; ++i) {
      g += arrow(xFQ + 10, laneY(i) + 8, xDP - 1, laneY(i) + 8, i < cfg.dw ? '' : 'faint');
      g += ins(L.decode[i], (xFQ + 10 + xDP) / 2, laneY(i) + 2, xDP - xFQ - 16);
    }
    g += preg(xDP, TOP, 10, FH, 'dp', nL);
    g += label((xFQ + 10 + xDP) / 2, TOP + FH + 16, 'Decodificação', 'tiny') + label((xFQ + 10 + xDP) / 2, TOP + FH + 28, '+ renomeação', 'tiny');
    s += comp('decode', sel, g, 'Decodificação e renomeação');

    // ---- despacho → janela de instruções
    g = `<rect class="ma-parea" x="${xDP + 10}" y="${TOP}" width="${xIW - xDP - 14}" height="${FH}"/>`;
    for (let i = 0; i < nL; ++i) {
      g += arrow(xDP + 10, laneY(i) + 8, xIW - 1, laneY(i) + 8, i < (cfg.pw || cfg.dw) ? '' : 'faint');
      g += ins(L.dispatch[i], (xDP + 10 + xIW) / 2, laneY(i) + 2, xIW - xDP - 18);
    }
    g += `<rect class="ma-iw" x="${xIW}" y="${iwY}" width="${iwW}" height="${iwH}"/>`;
    const iwBySlot = new Map(L.iw.map((o) => [o.e.slot, o]));
    for (let k = 0; k < cfg.wins; ++k) {
      const col = Math.floor(k / iwRows), row = k % iwRows;
      const cx = xIW + 3 + col * IWCW, cy = iwY + 3 + row * IWCH;
      g += `<rect class="ma-iwslot" x="${cx}" y="${cy}" width="${IWCW}" height="${IWCH}"/>`;
      const o = iwBySlot.get(k);
      if (o) g += ins(o.x || { n: o.e.n, op: o.e.op, args: '' }, cx + 4, cy + 14, IWCW - 6, 'start', o.e.issued ? '↗' : '');
    }
    g += label(xIW + iwW / 2, TOP + FH + 16, cfg.tomasulo ? 'Estações de reserva' : 'Janela de instruções', 'tiny')
      + label(xIW + iwW / 2, TOP + FH + 28, `${L.iw.filter((o) => !o.e.issued).length}/${cfg.wins} ocupadas`, 'tiny');
    s += comp('iw', sel, g, 'Janela de instruções');

    // ---- emissão: a janela alimenta todas as unidades
    const firstMid = rowMid(0), lastMid = rowMid(Math.max(0, rows.length - 1));
    const opY = regsY + regsH / 2;
    g = hit(xIss - 10, TOP, 20, Math.max(lastMid, opY) - TOP + 4);
    g += `<line class="ma-wire" x1="${xIW + iwW}" y1="${iwY + iwH / 2}" x2="${xIss}" y2="${iwY + iwH / 2}"/>`;
    g += `<line class="ma-wire" x1="${xIss}" y1="${Math.min(firstMid, iwY + iwH / 2)}" x2="${xIss}" y2="${Math.max(lastMid, opY)}"/>`;
    rows.forEach((r, i) => { if (r.kind !== 'sq') g += arrow(xIss, rowMid(i), xX0 - 1, rowMid(i)); });
    if (L.issue.length) g += label(xIss + 4, TOP - 4, `${L.issue.length} emitida${L.issue.length > 1 ? 's' : ''}`, 'tiny strong', 'start');
    s += comp('issue', sel, g, 'Emissão (issue)');

    // ---- unidades funcionais
    const BAR = 8;
    const pipeRow = (i, n, items, name, cls) => {
      const y = rowY(i) + 4, h = RH - 10, my = rowMid(i);
      let r = '';
      for (let k = 0; k < n; ++k) {
        const bx = xX0 + k * XC;
        r += preg(bx, y, BAR, h, cls);
        r += label(bx + BAR + (XC - BAR) / 2, y + 11, n > 1 ? `${name} ${k + 1}` : name, 'unit');
        const it = items.filter((o) => Math.min(o.k, n - 1) === k);
        if (it[0]) r += ins(it[0].x, bx + BAR + (XC - BAR) / 2, my - 3, XC - BAR - 10, 'middle', it[0].k >= n ? ' ⏳' : '');
        if (it.length > 1) r += label(bx + XC - 6, y + 11, `+${it.length - 1}`, 'tiny strong', 'end');
        r += arrow(bx + BAR, my + 6, k < n - 1 ? bx + XC - 1 : xW - 1, my + 6);
      }
      return r;
    };
    rows.forEach((r, i) => {
      if (r.kind === 'mul') s += comp('mul', sel, pipeRow(i, mulN, r.items, 'Mult.', 'mul'), 'Multiplicador');
      if (r.kind === 'div') s += comp('div', sel, pipeRow(i, divN, r.items, 'Div.', 'mul'), 'Divisor');
      if (r.kind === 'alu') s += comp('alu', sel, pipeRow(i, 1, r.items, cfg.afu > 1 ? `Inteiros ${r.u + 1}` : 'Inteiros', 'mul'), 'ALUs de inteiros');
      if (r.kind === 'br') s += comp('br', sel, pipeRow(i, 1, r.items, cfg.bfu > 1 ? `Desvio ${r.u + 1}` : 'Desvio', 'mul'), 'Unidade de desvio');
      if (r.kind === 'lq') {
        // endereço (X1) → LQ → D-cache 1 … ; SQ na linha de baixo
        const y = rowY(i) + 4, h = RH - 10, my = rowMid(i);
        const y2 = rowY(i + 1) + 4, my2 = rowMid(i + 1);
        const QW = 30, xQ = xX0 + XC;
        let q = preg(xX0, y, BAR, h, 'lsu');
        q += label(xX0 + BAR + (XC - BAR) / 2, y + 11, 'Endereço', 'unit');
        if (L.agu[0]) q += ins(L.agu[0].x, xX0 + BAR + (XC - BAR) / 2, my - 3, XC - BAR - 10);
        if (L.agu.length > 1) q += label(xX0 + XC - 6, y + 11, `+${L.agu.length - 1}`, 'tiny strong', 'end');
        q += arrow(xX0 + BAR, my + 6, xQ - 1, my + 6);
        q += wire([[xX0 + BAR + 14, my + 6], [xX0 + BAR + 14, my2 + 6], [xQ - 1, my2 + 6]]);
        q += preg(xQ, y, QW, h, 'lsu', 1) + preg(xQ, y2, QW, h, 'lsu', 1);
        for (let j = 1; j < Math.min(cfg.lqs, 6); ++j) q += `<line class="ma-preg-div" x1="${xQ + (j * QW) / Math.min(cfg.lqs, 6)}" y1="${y}" x2="${xQ + (j * QW) / Math.min(cfg.lqs, 6)}" y2="${y + h}"/>`;
        for (let j = 1; j < Math.min(cfg.sqs, 6); ++j) q += `<line class="ma-preg-div" x1="${xQ + (j * QW) / Math.min(cfg.sqs, 6)}" y1="${y2}" x2="${xQ + (j * QW) / Math.min(cfg.sqs, 6)}" y2="${y2 + h}"/>`;
        q += label(xQ + QW / 2, y - 3, `LQ ${L.lq.length}/${cfg.lqs}`, 'unit');
        q += label(xQ + QW / 2, y2 + h + 11, `SQ ${L.sq.length}/${cfg.sqs}`, 'unit');
        L.sq.slice(0, 1).forEach((x) => { q += ins(x, xQ + QW + 6, my2 - 3, XC - QW - 12, 'start'); });
        // SQ → acesso à memória
        q += wire([[xQ + QW, my2 + 6], [xQ + QW + 20, my2 + 6], [xQ + QW + 20, my + 8]]);
        for (let k = 0; k < dcN; ++k) {
          const bx = xX0 + (1 + k) * XC, x0 = k === 0 ? bx + QW : bx + BAR;
          if (k > 0) q += preg(bx, y, BAR, h, 'lsu');
          q += label((x0 + bx + XC) / 2, y + 11, `D-cache ${k + 1}`, 'unit');
          const it = L.dcache.filter((o) => Math.min(o.k, dcN - 1) === k);
          if (it[0]) q += ins(it[0].x, (x0 + bx + XC) / 2, my - 3, bx + XC - x0 - 10);
          q += arrow(x0, my + 6, k < dcN - 1 ? bx + XC - 1 : xW - 1, my + 6);
        }
        s += comp('lsu', sel, q, 'Unidade de load/store');
      }
    });

    // ---- write-back: cada resultado aparece na linha da unidade que o produziu
    g = preg(xW, TOP + 4, BAR, Math.max(fuH - 10, 20), 'wb');
    const kindOf = { M: 'mul', A: 'alu', B: 'br', D: 'div', L: 'lq', S: 'lq' };
    const usedRow = new Set();
    const extra = [];
    for (const x of L.wb) {
      const i = rows.findIndex((r, j) => r.kind === kindOf[x.fu] && !usedRow.has(j));
      if (i >= 0) { usedRow.add(i); g += ins(x, xW + BAR + 6, rowMid(i) - 3, 110, 'start'); } else extra.push(x);
    }
    extra.forEach((x, j) => { g += ins(x, xW + BAR + 6, TOP + fuH + 14 + j * 16, 110, 'start'); });
    s += comp('wb', sel, g, 'Write-back');

    // ---- commit + ROB (a ordem do programa é restaurada aqui)
    const cH = Math.max(3, Math.min(cfg.cw, 6)) * 17 + 26;
    g = `<rect class="ma-commit" x="${xC}" y="${TOP}" width="132" height="${cH}"/>`;
    g += label(xC + 66, TOP + 16, `Efetivadas ${L.commit.length}/${cfg.cw}`, 'unit');
    L.commit.slice(0, 6).forEach((x, i) => { g += ins(x, xC + 66, TOP + 36 + i * 17, 124); });
    if (!L.commit.length) g += label(xC + 66, TOP + 40, 'nenhuma neste ciclo', 'tiny');
    s += comp('commit', sel, g, 'Commit');

    // ---- ROB embaixo do diagrama: as instruções em ordem de programa e o estado de cada uma
    const ents = [...L.rob].sort((a, b) => ((a.slot - snap.res.rob.head + cfg.robs) % cfg.robs) - ((b.slot - snap.res.rob.head + cfg.robs) % cfg.robs));
    const robL = xF, robR = xC + 132, RCW = 92, RCH = 36;
    const perRow = Math.max(1, Math.floor((robR - robL - 12) / (RCW + 4)));
    const shown = ents.slice(0, perRow * ROB_ROWS);
    g = `<rect class="ma-rob" x="${robL}" y="${robY}" width="${robR - robL}" height="${robH}"/>`;
    g += `<text class="ma-label unit" x="${robL + 8}" y="${robY - 8}" text-anchor="start">Reorder buffer (ROB) · ${snap.res.rob.busy}/${cfg.robs} entradas</text>`;
    g += label(robR - 120, robY - 8, 'cauda (mais nova)  ←  ordem do programa  ←  cabeça (mais antiga)', 'tiny', 'end');
    shown.forEach((e, i) => {
      const x = ctx.byN.get(e.n);
      const t = x ? x.t : [];
      const st = e.cplt ? 'done' : t[I] != null && t[I] <= snap.cycle ? 'exec' : 'wait';
      const txt = { done: 'concluída ✓', exec: 'executando', wait: 'na janela' }[st];
      const row = Math.floor(i / perRow), col = i % perRow;
      const cx = robR - 6 - (col + 1) * (RCW + 4) + 4, cy = robY + 6 + row * (RCH + 6);
      g += `<g class="ma-robcell ${st}${i === 0 ? ' head' : ''}" data-n="${e.n}"><rect x="${cx}" y="${cy}" width="${RCW}" height="${RCH}" rx="4"/>`
        + `<title>#${e.n} ${esc(x ? x.op + ' ' + x.args : '')} · entrada ${e.slot} do ROB · ${txt}</title></g>`;
      if (x) g += ins(x, cx + RCW / 2, cy + 15, RCW - 6);
      g += `<text class="ma-label tiny" x="${cx + RCW / 2}" y="${cy + 30}" text-anchor="middle">${txt}</text>`;
      if (i === 0) g += `<text class="ma-label strong" x="${cx + RCW / 2}" y="${robY + robH + 14}" text-anchor="middle">▲ cabeça</text>`;
    });
    if (!ents.length) g += label((robL + robR) / 2, robY + 24, 'ROB vazio', 'tiny');
    if (ents.length > shown.length) g += label(robL + 10, robY + robH - 8, `+${ents.length - shown.length} mais novas`, 'tiny strong', 'start');
    // a cabeça do ROB é quem pode fazer commit
    const hx = robR - 6 - (RCW + 4) / 2 - 2;
    g += arrow(hx, robY - 16, hx, TOP + cH + 3);
    // legenda
    const lgY = robY + robH + 16;
    [['wait', 'esperando operandos/unidade (na janela)'], ['exec', 'emitida, executando'], ['done', 'concluída: pode fazer commit quando chegar à cabeça']].forEach(([c, t], i) => {
      const lx = robL + i * 290;
      g += `<g class="ma-robcell ${c}"><rect x="${lx}" y="${lgY - 9}" width="14" height="11" rx="2"/></g>` + label(lx + 20, lgY, t, 'tiny', 'start');
    });
    s += comp('rob', sel, g, 'Reorder buffer (ROB)');

    // ---- banco de registradores e caminhos de volta
    const prfBusy = snap.res.prf.busy;
    g = `<rect class="ma-regs" x="${xR}" y="${regsY}" width="${wR}" height="${regsH}"/>`;
    for (let i = 1; i < 4; ++i) g += `<line class="ma-regs-div" x1="${xR}" y1="${regsY + (i * regsH) / 4}" x2="${xR + 14}" y2="${regsY + (i * regsH) / 4}"/>`;
    g += `<line class="ma-regs-div" x1="${xR + 14}" y1="${regsY}" x2="${xR + 14}" y2="${regsY + regsH}"/>`;
    g += `<text class="ma-regs-t" x="${xR + 14 + (wR - 14) / 2}" y="${regsY + 24}">Regs</text>`;
    g += `<text class="ma-regs-s" x="${xR + 14 + (wR - 14) / 2}" y="${regsY + 42}">x1…x${cfg.lregs} → P1…P${cfg.pregs}</text>`;
    g += `<text class="ma-regs-s" x="${xR + 14 + (wR - 14) / 2}" y="${regsY + 58}">${prfBusy}/${cfg.pregs} físicos em uso</text>`;
    s += comp('regs', sel, g, 'Banco de registradores e renomeação');
    // leitura de operandos (Regs → emissão)
    s += `<line class="ma-wire" x1="${xR + wR}" y1="${opY}" x2="${xIss}" y2="${opY}"/>`;
    s += `<circle class="ma-dot" cx="${xIss}" cy="${opY}" r="2.5"/>`;
    s += label((xR + wR + xIss) / 2, opY - 5, 'leitura de operandos', 'tiny');
    // resultados (W → Regs e janela)
    s += wire([[xW + BAR / 2, TOP + Math.max(fuH - 6, 24)], [xW + BAR / 2, loopY], [xR - 18, loopY], [xR - 18, opY], [xR - 1, opY]]);
    s += wire([[xIW + iwW / 2, loopY], [xIW + iwW / 2, TOP + FH + 34]]);
    s += `<circle class="ma-dot" cx="${xIW + iwW / 2}" cy="${loopY}" r="2.5"/>`;
    s += label((xIss + xW) / 2, loopY - 5, 'resultados (write-back): atualizam os registradores e acordam quem espera na janela', 'tiny');
    s += '</svg>';
    return s;
  }

  // ---------------------------------------------------------------------------
  // Painel de detalhes de cada componente
  // ---------------------------------------------------------------------------
  const insH = (x) => x ? `<span class="mono" data-n="${x.n}">#${x.n} ${esc(x.op)} ${esc(x.args)}</span>` : '';
  const list = (items, fn, empty) => items.length
    ? `<table class="mini"><tbody>${items.map(fn).join('')}</tbody></table>` : `<div class="empty">${empty}</div>`;

  const INFO = {
    fetch: ['Unidade de busca e fila de busca', 'Lê até <b>{fw}</b> instruções por ciclo da cache de instruções (I$) e as coloca na fila. Desvios são previstos como <b>tomados</b>: a busca continua no alvo do desvio.'],
    decode: ['Decodificação e renomeação', 'Até <b>{dw}</b> instruções por ciclo. Cada registrador de destino ganha um registrador físico novo; os operandos passam a apontar para os registradores físicos que vão conter seus valores.'],
    iw: ['Janela de instruções', 'As instruções esperam aqui até que seus operandos fiquem prontos e haja uma unidade livre. A emissão pode acontecer <b>fora de ordem</b>. Tamanho: <b>{wins}</b> entradas.'],
    issue: ['Emissão (issue)', 'Até <b>{iw}</b> instruções por ciclo saem da janela para as unidades funcionais, lendo seus operandos do banco de registradores.'],
    mul: ['Multiplicador', '<b>{mfu}</b> unidade(s) de multiplicação com <b>{mlat}</b> ciclos de latência{mpipeTxt}.'],
    div: ['Divisor', '<b>{dfu}</b> unidade(s) de divisão com <b>{dlat}</b> ciclos de latência.'],
    alu: ['ALUs de inteiros', '<b>{afu}</b> ALU(s) para ADD/ADDI. Com latência {alat}, o resultado sai no mesmo ciclo da emissão.'],
    br: ['Unidade de desvio', 'Verifica BEQ/BNE. No FREESS os desvios são sempre previstos como tomados.'],
    lsu: ['Unidade de load/store', 'Calcula o endereço efetivo e coloca a instrução na fila de loads (LQ, {lqs} entradas) ou de stores (SQ, {sqs} entradas). Os loads acessam a cache de dados em <b>{llat}</b> ciclo(s).'],
    wb: ['Write-back', 'Até <b>{ww}</b> resultados por ciclo são escritos nos registradores físicos e enviados pelo barramento de resultados, acordando as instruções que dependem deles.'],
    rob: ['Reorder buffer (ROB)', 'Guarda as instruções na ordem do programa ({robs} entradas). Cada uma entra no despacho (P), é marcada como concluída no write-back (W) e só sai pela cabeça, em ordem, no commit (C). Por isso instruções rápidas esperam as lentas.'],
    commit: ['Commit e reorder buffer (ROB)', 'O ROB ({robs} entradas) guarda as instruções na ordem do programa. Até <b>{cw}</b> instruções por ciclo saem pela cabeça, e só depois de concluídas. Ao efetivar, o registrador físico antigo do destino é liberado.'],
    regs: ['Banco de registradores e renomeação', 'A tabela de mapeamento diz em qual registrador físico está o valor mais recente de cada registrador lógico.'],
  };
  function fill(txt, cfg) {
    return txt.replace(/\{(\w+)\}/g, (_, k) => k === 'mpipeTxt' ? (cfg.mpipe ? ', com pipeline (aceita uma nova a cada ciclo)' : ', sem pipeline') : (cfg[k] ?? k));
  }

  function detail(id, ctx, panels) {
    if (!id) return null;
    const { S, snap } = ctx;
    const cfg = S.header.config, now = snap.cycle;
    const L = locate(ctx);
    const [title, info] = INFO[id] || [id, ''];
    let body = '';
    const stageRow = (o, n, what) => `<tr data-n="${o.x.n}"><td>${insH(o.x)}</td><td>${o.k >= n ? 'terminou, esperando write-back' : `${what} ${Math.min(o.k, n - 1) + 1} de ${n}`}</td><td class="muted">desde o ciclo ${o.x.t[X]}</td></tr>`;
    switch (id) {
      case 'fetch':
        body = `<h3>Na fila de busca (${L.fetch.length})</h3>` + list(L.fetch, (x) => `<tr data-n="${x.n}"><td>${insH(x)}</td><td class="muted">PC ${x.pc}${x.t[F] === now ? ' · buscada agora' : ` · buscada no ciclo ${x.t[F]}`}${x.fu === 'B' ? ' · previsto tomado' : ''}</td></tr>`, 'Fila vazia neste ciclo.');
        break;
      case 'decode':
        body = `<h3>Em decodificação (${L.decode.length})</h3>` + list(L.decode, (x) => `<tr data-n="${x.n}"><td>${insH(x)}</td><td>${x.pd != null && x.rd > 0 ? `x${x.rd} → <b>P${x.pd}</b>${x.pold != null ? ` <span class="muted">(antes P${x.pold})</span>` : ''}` : '<span class="muted">sem destino</span>'}</td></tr>`, 'Nenhuma instrução neste estágio.');
        if (L.dispatch.length) body += `<h3>Despachadas para a janela neste ciclo</h3>` + list(L.dispatch, (x) => `<tr data-n="${x.n}"><td>${insH(x)}</td><td class="muted">ROB ${x.robn ?? '—'}</td></tr>`, '');
        break;
      case 'iw': body = panels.iw; break;
      case 'issue':
        body = `<h3>Emitidas neste ciclo (${L.issue.length}/${cfg.iw})</h3>` + list(L.issue, (x) => `<tr data-n="${x.n}"><td>${insH(x)}</td><td class="muted">para a unidade ${esc(x.fu)}</td></tr>`, 'Nenhuma instrução emitida neste ciclo.');
        break;
      case 'mul': body = `<h3>Em execução</h3>` + list(L.mul, (o) => stageRow(o, Math.max(1, cfg.mlat), 'estágio'), 'Multiplicador ocioso.'); break;
      case 'div': body = `<h3>Em execução</h3>` + list(L.div, (o) => stageRow(o, Math.max(1, cfg.dlat), 'estágio'), 'Divisor ocioso.'); break;
      case 'alu': body = `<h3>Executando neste ciclo</h3>` + list(L.alu, (o) => `<tr data-n="${o.x.n}"><td>${insH(o.x)}</td><td class="muted">resultado em P${o.x.pd ?? '—'}</td></tr>`, 'Todas as ALUs livres.'); break;
      case 'br': body = `<h3>Executando neste ciclo</h3>` + list(L.br, (o) => `<tr data-n="${o.x.n}"><td>${insH(o.x)}</td></tr>`, 'Unidade de desvio livre.'); break;
      case 'lsu':
        body = `<h3>Cálculo de endereço neste ciclo</h3>` + list(L.agu, (o) => `<tr data-n="${o.x.n}"><td>${insH(o.x)}</td></tr>`, 'Nenhum.')
          + `<h3>Acessando a cache de dados</h3>` + list(L.dcache, (o) => stageRow(o, Math.max(1, cfg.llat), 'D-cache'), 'Nenhum load acessando a memória.')
          + panels.lsq;
        break;
      case 'wb':
        body = `<h3>Write-back neste ciclo (${L.wb.length}/${cfg.ww})</h3>` + list(L.wb, (x) => `<tr data-n="${x.n}"><td>${insH(x)}</td><td>${x.pd != null ? `<b>P${x.pd}</b> fica pronto` : '<span class="muted">sem registrador de destino</span>'}</td></tr>`, 'Nenhum resultado escrito neste ciclo.');
        break;
      case 'commit':
        body = `<h3>Efetivadas neste ciclo (${L.commit.length}/${cfg.cw})</h3>` + list(L.commit, (x) => `<tr data-n="${x.n}"><td>${insH(x)}</td><td>${x.pold != null ? `libera <b>P${x.pold}</b>` : ''}</td></tr>`, 'Nenhuma instrução efetivada neste ciclo.')
          + `<h3>Conteúdo do ROB</h3>` + panels.rob;
        break;
      case 'rob': body = panels.rob; break;
      case 'regs': body = `<h3>Tabela de mapeamento</h3>${panels.rat}<h3>Registradores físicos</h3>${panels.prf}`; break;
    }
    return { title: `${title} · ciclo ${now}`, html: `<p class="hint">${fill(info, cfg)}</p>${body}` };
  }

  window.Microarch = { render, detail };
})();
