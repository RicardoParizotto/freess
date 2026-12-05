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
  // SVG
  // ---------------------------------------------------------------------------
  const CHIP_W = 70, CHIP_H = 22;
  function chip(x, cx, cy, w = CHIP_W, extra = '') {
    if (!x) return '';
    const label = `#${x.n} ${x.op}`;
    return `<g class="ma-chip ma-fu-${x.fu}" data-n="${x.n}"><rect x="${cx}" y="${cy}" width="${w}" height="${CHIP_H}" rx="4"/>`
      + `<text x="${cx + w / 2}" y="${cy + 15}">${esc(label)}${extra}</text><title>#${x.n} ${esc(x.op)} ${esc(x.args)}</title></g>`;
  }
  function comp(id, sel, inner, title) {
    return `<g class="ma-comp${sel === id ? ' sel' : ''}" data-comp="${id}" tabindex="0" role="button" aria-label="${esc(title)}"><title>${esc(title)} (clique para ver o conteúdo)</title>${inner}</g>`;
  }
  const arrow = (x1, y1, x2, y2, cls = '') => `<line class="ma-wire ${cls}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" marker-end="url(#ma-arr)"/>`;
  const label = (x, y, txt, cls = '', anchor = 'middle') => `<text class="ma-label ${cls}" x="${x}" y="${y}" text-anchor="${anchor}">${esc(txt)}</text>`;

  function render(ctx, sel) {
    const { S } = ctx;
    const cfg = S.header.config;
    const L = locate(ctx);
    const fusUsed = new Set(S.rows.map((r) => r.fu));
    const fuSnap = Object.fromEntries(S.header.fus.map((f, i) => [f.name, ctx.snap.fus[i]]));

    // ---- linhas de unidades funcionais (lado direito)
    const ROW = 40, GAP = 22;
    const rows = [];
    const mulLanes = assignUnits(L.mul, Math.max(1, cfg.mfu), fuSnap.M?.units);
    for (let u = 0; u < cfg.mfu; ++u) rows.push({ kind: 'mul', u, items: mulLanes[u] });
    rows.push({ kind: 'lsu' }); rows.push({ kind: 'lsu2' });
    const aluLanes = assignUnits(L.alu, Math.max(1, cfg.afu), fuSnap.A?.units);
    for (let u = 0; u < cfg.afu; ++u) rows.push({ kind: 'alu', u, items: aluLanes[u] });
    const brLanes = assignUnits(L.br, Math.max(1, cfg.bfu), fuSnap.B?.units);
    for (let u = 0; u < cfg.bfu; ++u) rows.push({ kind: 'br', u, items: brLanes[u] });
    if (fusUsed.has('D')) {
      const divLanes = assignUnits(L.div, Math.max(1, cfg.dfu), fuSnap.D?.units);
      for (let u = 0; u < cfg.dfu; ++u) rows.push({ kind: 'div', u, items: divLanes[u] });
    }

    // ---- geometria
    const TOP = 84;
    const xFetch = 38, xFQ = 92, xDec = 200, xIW = 326, xIss = 492, xFU = 520, xWB = 1030, xC = 1136, WIDTH = 1280;
    const fuH = rows.length * (ROW + GAP);
    const nIW = cfg.wins, iwCols = nIW > 12 ? 2 : 1, iwRows = Math.ceil(nIW / iwCols);
    const IWCH = 26;
    const frontH = Math.max(cfg.fw, cfg.dw) * (CHIP_H + 14) + 20;
    const iwH = iwRows * IWCH + 14;
    const iwW0 = iwCols * (CHIP_W + 6) + 8;
    const commitH = Math.min(cfg.cw, 6) * (CHIP_H + 4) + 34;
    const upperBottom = TOP + Math.max(fuH + 26, frontH + 40, iwH + 40, commitH + 20);
    const busY = upperBottom + 14;
    const robY = busY + 58, ROBH = 46;
    const regsY = busY + 22, RH_ = 86;
    const H = Math.max(robY + ROBH + 40, regsY + RH_ + 24);

    let s = `<svg class="ma" viewBox="0 0 ${WIDTH} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Diagrama da microarquitetura">`;
    s += `<defs><marker id="ma-arr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 z" class="ma-arrhead"/></marker></defs>`;

    // ---- faixas dos estágios (o pipeline lido da esquerda para a direita)
    const bands = [
      ['F', 'Busca', 0, xDec - 14], ['D', 'Decodificação', xDec - 14, xIW - 14],
      ['P', 'Despacho', xIW - 14, xIW + iwW0 + 10], ['I', 'Emissão', xIW + iwW0 + 10, xFU + 6],
      ['X', 'Execução', xFU + 6, xWB - 10], ['W', 'Write-back', xWB - 10, xC - 10], ['C', 'Commit', xC - 10, WIDTH],
    ];
    bands.forEach(([k, name, x0, x1], i) => {
      s += `<rect class="ma-band ${i % 2 ? 'b' : 'a'}" x="${x0}" y="4" width="${x1 - x0}" height="${H - 8}"/>`;
      if (i) s += `<line class="ma-bandsep" x1="${x0}" y1="4" x2="${x0}" y2="${H - 4}"/>`;
      const hx = (x0 + x1) / 2;
      s += `<g class="ma-stage"><rect x="${hx - 15}" y="10" width="30" height="26" rx="5" class="st-${k}"/><text x="${hx}" y="28">${k}</text></g>`;
      s += label(hx, 52, name, 'small');
    });
    // ---- Unidade de busca + I-cache
    const fy = TOP, fh = frontH;
    s += comp('fetch', sel,
      `<rect class="ma-icache" x="4" y="${fy + fh / 2 - 26}" width="28" height="52" rx="3"/>${label(18, fy + fh / 2 + 4, 'I$', 'small')}`
      + `<rect class="ma-fetch" x="${xFetch}" y="${fy}" width="46" height="${fh}" rx="4"/>`
      + `<text class="ma-vlabel" transform="translate(${xFetch + 27},${fy + fh / 2}) rotate(-90)">Busca</text>`
      + `<rect class="ma-fq" x="${xFQ}" y="${fy}" width="${CHIP_W + 12}" height="${fh}" rx="4"/>`
      + Array.from({ length: cfg.fw }, (_, i) => `<rect class="ma-slot" x="${xFQ + 6}" y="${fy + 8 + i * (CHIP_H + 14)}" width="${CHIP_W}" height="${CHIP_H}" rx="4"/>` + chip(L.fetch[i], xFQ + 6, fy + 8 + i * (CHIP_H + 14))).join('')
      + label(xFQ + 38, fy + fh + 16, 'Fila de busca', 'small')
      + (L.fetch.length > cfg.fw ? label(xFQ + 38, fy + fh + 30, `+${L.fetch.length - cfg.fw}`, 'small') : ''),
      'Unidade de busca e fila de busca');
    s += arrow(xFQ + CHIP_W + 12, fy + fh / 2, xDec - 4, fy + fh / 2);

    // ---- Decodificação / renomeação
    s += comp('decode', sel,
      `<rect class="ma-dec" x="${xDec}" y="${fy}" width="${CHIP_W + 12}" height="${fh}" rx="4"/>`
      + Array.from({ length: cfg.dw }, (_, i) => `<rect class="ma-slot" x="${xDec + 6}" y="${fy + 8 + i * (CHIP_H + 14)}" width="${CHIP_W}" height="${CHIP_H}" rx="4"/>` + chip(L.decode[i], xDec + 6, fy + 8 + i * (CHIP_H + 14))).join('')
      + label(xDec + 38, fy + fh + 16, 'Decodificação', 'small') + label(xDec + 38, fy + fh + 29, '+ renomeação', 'small'),
      'Decodificação e renomeação');
    s += arrow(xDec + CHIP_W + 12, fy + fh / 2, xIW - 4, fy + fh / 2);

    // ---- Janela de instruções (unidade de despacho)
    const iwY = TOP, iwW = iwCols * (CHIP_W + 6) + 8;
    const iwBySlot = new Map(L.iw.map((o) => [o.e.slot, o]));
    let iwInner = `<rect class="ma-iw" x="${xIW}" y="${iwY}" width="${iwW}" height="${iwH}" rx="4"/>`;
    for (let k = 0; k < nIW; ++k) {
      const col = Math.floor(k / iwRows), row = k % iwRows;
      const cx = xIW + 4 + col * (CHIP_W + 6), cy = iwY + 7 + row * IWCH;
      const o = iwBySlot.get(k);
      iwInner += `<rect class="ma-iwslot" x="${cx}" y="${cy}" width="${CHIP_W + 2}" height="${IWCH - 3}" rx="2"/>`;
      if (o) iwInner += chip(o.x || { n: o.e.n, op: o.e.op, fu: '', args: '' }, cx + 1, cy - 1, CHIP_W, o.e.issued ? ' ↗' : '');
    }
    iwInner += label(xIW + iwW / 2, iwY + iwH + 16, cfg.tomasulo ? 'Estações de reserva' : 'Janela de instruções', 'small')
      + label(xIW + iwW / 2, iwY + iwH + 29, `${L.iw.filter((o) => !o.e.issued).length}/${nIW} ocupadas`, 'small muted');
    s += comp('iw', sel, iwInner, 'Janela de instruções');

    // ---- Barramento de emissão
    const busTop = TOP - 4, busBot = TOP + fuH;
    s += comp('issue', sel, `<rect class="ma-issue" x="${xIss}" y="${busTop}" width="14" height="${busBot - busTop}" rx="3"/>`
      + (L.issue.length ? `<text class="ma-badge" x="${xIss + 7}" y="${busBot + 16}">${L.issue.length}↗</text>` : ''),
      'Emissão (issue)');
    s += arrow(xIW + iwW, iwY + iwH / 2, xIss - 2, iwY + iwH / 2);

    // ---- Unidades funcionais
    const stagesRow = (id, y, n, items, name, cls) => {
      const w = Math.min(110, (xWB - 30 - (xFU + 16)) / Math.max(n, 1)) - 8;
      let r = '';
      for (let k = 0; k < n; ++k) {
        const bx = xFU + 16 + k * (w + 8);
        r += `<rect class="ma-unit ${cls}" x="${bx}" y="${y}" width="${w}" height="${ROW}" rx="4"/>`;
        r += label(bx + w / 2, y - 4, n > 1 ? `${name} ${k + 1}` : name, 'tiny');
        const it = items.filter((o) => Math.min(o.k, n - 1) === k);
        it.slice(0, 1).forEach((o) => { r += chip(o.x, bx + 3, y + 9, Math.min(CHIP_W, w - 6), o.k >= n ? ' ⏳' : ''); });
        if (it.length > 1) r += `<text class="ma-badge" x="${bx + w - 6}" y="${y + 10}">+${it.length - 1}</text>`;
        if (k < n - 1) r += arrow(bx + w, y + ROW / 2, bx + w + 7, y + ROW / 2);
      }
      const endX = xFU + 16 + n * (w + 8) - 8;
      r += arrow(endX, y + ROW / 2, xWB - 3, y + ROW / 2, 'faint');
      r += arrow(xIss + 14, y + ROW / 2, xFU + 14, y + ROW / 2);
      return comp(id, sel, r, name);
    };
    let fuSvg = '';
    rows.forEach((r, i) => {
      const y = TOP + 8 + i * (ROW + GAP);
      if (r.kind === 'mul') fuSvg += stagesRow('mul', y, Math.max(1, cfg.mlat), r.items, cfg.mfu > 1 ? `Mult.${r.u + 1}` : 'Mult.', 'mul');
      if (r.kind === 'div') fuSvg += stagesRow('div', y, Math.max(1, cfg.dlat), r.items, 'Div.', 'mul');
      if (r.kind === 'alu') fuSvg += stagesRow('alu', y, 1, r.items, `ALU ${r.u + 1}`, 'alu');
      if (r.kind === 'br') fuSvg += stagesRow('br', y, 1, r.items, cfg.bfu > 1 ? `Desvio ${r.u + 1}` : 'Desvio', 'alu');
      if (r.kind === 'lsu') {
        // AGU → LQ → D-cache …; SQ na linha de baixo
        const y2 = y + ROW + GAP;
        const qW = (n) => Math.min(150, Math.max(46, n * 22));
        const xA = xFU + 16, xQ = xA + 86, wLQ = qW(cfg.lqs), wSQ = qW(cfg.sqs);
        const xDc = xQ + Math.max(wLQ, wSQ) + 22;
        const nDc = Math.max(1, cfg.llat);
        const wDc = Math.min(100, (xWB - 30 - xDc) / nDc) - 8;
        let g = arrow(xIss + 14, y + ROW / 2, xA - 2, y + ROW / 2) + arrow(xIss + 14, y2 + ROW / 2, xA - 2, y2 + ROW / 2);
        g += `<rect class="ma-unit lsu" x="${xA}" y="${y}" width="70" height="${ROW * 2 + GAP}" rx="4"/>` + label(xA + 35, y - 2, 'Endereço', 'tiny');
        L.agu.slice(0, 3).forEach((o, j) => { g += chip(o.x, xA + 3, y + 6 + j * (CHIP_H + 4), 64); });
        const queue = (yy, list, n, w, nm) => {
          let q = `<rect class="ma-unit lsu" x="${xQ}" y="${yy}" width="${w}" height="${ROW}" rx="4"/>` + label(xQ + w / 2, yy - 2, `${nm} (${list.length}/${n})`, 'tiny');
          const cw = w / n;
          for (let j = 1; j < n; ++j) q += `<line class="ma-div" x1="${xQ + j * cw}" y1="${yy + 3}" x2="${xQ + j * cw}" y2="${yy + ROW - 3}"/>`;
          list.slice(0, n).forEach((x, j) => { q += `<g class="ma-chip ma-fu-${x.fu}" data-n="${x.n}"><rect x="${xQ + j * cw + 2}" y="${yy + 9}" width="${cw - 4}" height="${CHIP_H}" rx="3"/><text x="${xQ + j * cw + cw / 2}" y="${yy + 24}">${cw > 40 ? '#' + x.n : x.n}</text><title>#${x.n} ${esc(x.op)} ${esc(x.args)}</title></g>`; });
          return q;
        };
        g += arrow(xA + 70, y + ROW / 2, xQ - 2, y + ROW / 2) + arrow(xA + 70, y2 + ROW / 2, xQ - 2, y2 + ROW / 2);
        g += queue(y, L.lq, cfg.lqs, wLQ, 'LQ') + queue(y2, L.sq, cfg.sqs, wSQ, 'SQ');
        g += arrow(xQ + wLQ, y + ROW / 2, xDc - 2, y + ROW / 2);
        g += `<polyline class="ma-wire" points="${xQ + wSQ},${y2 + ROW / 2} ${xDc - 10},${y2 + ROW / 2} ${xDc - 10},${y + ROW + 1}" marker-end="url(#ma-arr)" fill="none"/>`;
        for (let k = 0; k < nDc; ++k) {
          const bx = xDc + k * (wDc + 8);
          g += `<rect class="ma-unit lsu" x="${bx}" y="${y}" width="${wDc}" height="${ROW}" rx="4"/>` + label(bx + wDc / 2, y - 2, `D-cache ${k + 1}`, 'tiny');
          const it = L.dcache.filter((o) => Math.min(o.k, nDc - 1) === k);
          if (it[0]) g += chip(it[0].x, bx + 3, y + 9, Math.min(CHIP_W, wDc - 6));
          if (k < nDc - 1) g += arrow(bx + wDc, y + ROW / 2, bx + wDc + 7, y + ROW / 2);
        }
        g += arrow(xDc + nDc * (wDc + 8) - 8, y + ROW / 2, xWB - 3, y + ROW / 2, 'faint');
        fuSvg += comp('lsu', sel, g, 'Unidade de load/store');
      }
    });
    s += fuSvg;

    // ---- Write-back
    const wbH = fuH;
    let wb = `<rect class="ma-wb" x="${xWB}" y="${TOP}" width="12" height="${wbH}" rx="3"/>`;
    L.wb.slice(0, Math.max(cfg.ww, 6)).forEach((x, i) => { wb += chip(x, xWB + 18, TOP + 4 + i * (CHIP_H + 6), 66); });
    wb += label(xWB + 50, TOP + wbH + 18, `${L.wb.length}/${cfg.ww} neste ciclo`, 'tiny');
    s += comp('wb', sel, wb, 'Write-back');

    // ---- Commit (coluna C): quem saiu do ROB neste ciclo
    let cm = `<rect class="ma-commit" x="${xC}" y="${TOP}" width="128" height="${commitH}" rx="4"/>`;
    cm += label(xC + 64, TOP + 16, `Commit (${L.commit.length}/${cfg.cw})`, 'small');
    L.commit.slice(0, 6).forEach((x, i) => { cm += chip(x, xC + 8, TOP + 24 + i * (CHIP_H + 4), 112); });
    if (!L.commit.length) cm += label(xC + 64, TOP + 40, 'nenhum neste ciclo', 'tiny');
    cm += label(xC + 64, TOP + commitH + 14, 'atualiza o estado', 'tiny muted') + label(xC + 64, TOP + commitH + 26, 'arquitetural (x1…xN)', 'tiny muted');

    // ---- ROB: faixa horizontal do despacho (P) até o commit (C)
    const robL = xIW - 6, robR = xC + 128;
    const ents = [...L.rob].sort((a, b) => ((a.slot - ctx.snap.res.rob.head + cfg.robs) % cfg.robs) - ((b.slot - ctx.snap.res.rob.head + cfg.robs) % cfg.robs));
    const CW = 70, fit = Math.floor((robR - robL - 70) / (CW + 4));
    let rb = `<rect class="ma-rob" x="${robL}" y="${robY}" width="${robR - robL}" height="${ROBH}" rx="5"/>`;
    rb += `<text class="ma-label small" x="${robL + 8}" y="${robY - 7}" text-anchor="start">Reorder buffer (ROB) · ${ctx.snap.res.rob.busy}/${cfg.robs} entradas · a instrução fica aqui do despacho (P) até o commit (C)</text>`;
    ents.slice(0, fit).forEach((e, i) => {
      const x = ctx.byN.get(e.n);
      const cx = robR - 8 - (i + 1) * (CW + 4) + 4;
      if (x) rb += `<g class="ma-robent ${e.cplt ? 'done' : 'run'}">` + chip(x, cx, robY + 7, CW, e.cplt ? ' ✓' : '') + '</g>';
    });
    if (ents.length > fit) rb += `<text class="ma-label tiny" x="${robL + 30}" y="${robY + 22}">+${ents.length - fit}</text><text class="ma-label tiny" x="${robL + 30}" y="${robY + 34}">mais novas</text>`;
    if (ents.length) rb += label(robR - 8 - (CW + 4) / 2, robY + ROBH + 12, 'cabeça (mais antiga)', 'tiny');
    if (ents.length > 1) rb += label(robR - 8 - Math.min(ents.length, fit) * (CW + 4) + CW / 2, robY + ROBH + 12, 'cauda', 'tiny');
    // ① aloca no despacho · ② marca concluída no write-back · ③ retira pela cabeça no commit
    const xa = xIW - 8;
    rb += `<polyline class="ma-wire rob" points="${xa},${fy + fh / 2} ${xa},${robY - 2}" fill="none" marker-end="url(#ma-arr)"/>`;
    rb += `<text class="ma-label tiny rob" x="${xa + 5}" y="${robY - 22}" text-anchor="start">① aloca no despacho (P)</text>`;
    const xw = xWB + 60;
    rb += `<polyline class="ma-wire rob" points="${xw},${TOP + wbH + 24} ${xw},${robY - 2}" fill="none" marker-end="url(#ma-arr)"/>`;
    rb += `<text class="ma-label tiny rob" x="${xw - 4}" y="${robY - 22}" text-anchor="end">② marca concluída (W)</text>`;
    const xr = xC + 64;
    rb += `<polyline class="ma-wire rob" points="${xr},${robY} ${xr},${TOP + commitH + 32}" fill="none" marker-end="url(#ma-arr)"/>`;
    rb += `<text class="ma-label tiny rob" x="${xr + 4}" y="${robY - 22}" text-anchor="start">③ retira</text>`;
    s += comp('commit', sel, cm + rb, 'Reorder buffer e commit');

    // ---- Banco de registradores
    const rx = 40, rw = 236, rh = RH_;
    const prfBusy = ctx.snap.res.prf.busy;
    let rg = `<rect class="ma-regs" x="${rx}" y="${regsY}" width="${rw}" height="${rh}" rx="5"/>`;
    rg += `<text class="ma-regs-t" x="${rx + rw / 2}" y="${regsY + 22}">Registradores</text>`;
    rg += `<text class="ma-regs-s" x="${rx + rw / 2}" y="${regsY + 42}">x1…x${cfg.lregs} → P1…P${cfg.pregs}</text>`;
    rg += `<text class="ma-regs-s" x="${rx + rw / 2}" y="${regsY + 60}">${prfBusy}/${cfg.pregs} físicos alocados</text>`;
    const pend = ctx.snap.prf.filter((p) => p.busy && p.qi).length;
    rg += `<text class="ma-regs-s" x="${rx + rw / 2}" y="${regsY + 77}">${pend} esperando resultado</text>`;
    s += comp('regs', sel, rg, 'Banco de registradores e renomeação');
    // barramento de resultados: W → registradores e janela
    s += `<polyline class="ma-wire bus" points="${xWB + 6},${TOP + wbH} ${xWB + 6},${busY} ${rx + 60},${busY} ${rx + 60},${regsY - 2}" fill="none" marker-end="url(#ma-arr)"/>`;
    s += `<polyline class="ma-wire bus" points="${xIW + iwW / 2},${busY} ${xIW + iwW / 2},${iwY + iwH + 34}" fill="none" marker-end="url(#ma-arr)"/>`;
    s += label((xFU + xWB) / 2, busY - 5, 'barramento de resultados (acorda instruções dependentes na janela)', 'tiny muted');
    s += `<polyline class="ma-wire" points="${rx + rw - 30},${regsY} ${rx + rw - 30},${busY - 14} ${xIss - 8},${busY - 14} ${xIss - 8},${busBot - 6} ${xIss - 2},${busBot - 6}" fill="none" marker-end="url(#ma-arr)"/>`;
    s += label(rx + rw - 24, busY - 18, 'leitura de operandos', 'tiny muted', 'start');
    s += '</svg>';
    return s;
  }

  // ---------------------------------------------------------------------------
  // Painel de detalhes de cada componente
  // ---------------------------------------------------------------------------
  const ins = (x) => x ? `<span class="mono" data-n="${x.n}">#${x.n} ${esc(x.op)} ${esc(x.args)}</span>` : '';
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
    commit: ['Reorder buffer e commit', 'O ROB ({robs} entradas) guarda as instruções na ordem do programa. Até <b>{cw}</b> instruções por ciclo saem pela cabeça, e só depois de concluídas. Ao efetivar, o registrador físico antigo do destino é liberado.'],
    regs: ['Banco de registradores e renomeação', 'A tabela de mapeamento diz em qual registrador físico está o valor mais recente de cada registrador lógico.'],
  };
  function fill(txt, cfg) {
    return txt.replace(/\{(\w+)\}/g, (_, k) => k === 'mpipeTxt' ? (cfg.mpipe ? ', com pipeline (aceita uma nova a cada ciclo)' : ', sem pipeline') : (cfg[k] ?? k));
  }

  function detail(id, ctx, panels) {
    const { S, snap } = ctx;
    const cfg = S.header.config, now = snap.cycle;
    const L = locate(ctx);
    const [title, info] = INFO[id] || [id, ''];
    let body = '';
    const stageRow = (o, n, what) => `<tr data-n="${o.x.n}"><td>${ins(o.x)}</td><td>${o.k >= n ? 'terminou, esperando write-back' : `${what} ${Math.min(o.k, n - 1) + 1} de ${n}`}</td><td class="muted">desde o ciclo ${o.x.t[X]}</td></tr>`;
    switch (id) {
      case 'fetch':
        body = `<h3>Na fila de busca (${L.fetch.length})</h3>` + list(L.fetch, (x) => `<tr data-n="${x.n}"><td>${ins(x)}</td><td class="muted">PC ${x.pc}${x.t[F] === now ? ' · buscada agora' : ` · buscada no ciclo ${x.t[F]}`}${x.fu === 'B' ? ' · previsto tomado' : ''}</td></tr>`, 'Fila vazia neste ciclo.');
        break;
      case 'decode':
        body = `<h3>Em decodificação (${L.decode.length})</h3>` + list(L.decode, (x) => `<tr data-n="${x.n}"><td>${ins(x)}</td><td>${x.pd != null && x.rd > 0 ? `x${x.rd} → <b>P${x.pd}</b>${x.pold != null ? ` <span class="muted">(antes P${x.pold})</span>` : ''}` : '<span class="muted">sem destino</span>'}</td></tr>`, 'Nenhuma instrução neste estágio.');
        if (L.dispatch.length) body += `<h3>Despachadas para a janela neste ciclo</h3>` + list(L.dispatch, (x) => `<tr data-n="${x.n}"><td>${ins(x)}</td><td class="muted">ROB ${x.robn ?? '—'}</td></tr>`, '');
        break;
      case 'iw': body = panels.iw; break;
      case 'issue':
        body = `<h3>Emitidas neste ciclo (${L.issue.length}/${cfg.iw})</h3>` + list(L.issue, (x) => `<tr data-n="${x.n}"><td>${ins(x)}</td><td class="muted">para a unidade ${esc(x.fu)}</td></tr>`, 'Nenhuma instrução emitida neste ciclo.');
        break;
      case 'mul': body = `<h3>Em execução</h3>` + list(L.mul, (o) => stageRow(o, Math.max(1, cfg.mlat), 'estágio'), 'Multiplicador ocioso.'); break;
      case 'div': body = `<h3>Em execução</h3>` + list(L.div, (o) => stageRow(o, Math.max(1, cfg.dlat), 'estágio'), 'Divisor ocioso.'); break;
      case 'alu': body = `<h3>Executando neste ciclo</h3>` + list(L.alu, (o) => `<tr data-n="${o.x.n}"><td>${ins(o.x)}</td><td class="muted">resultado em P${o.x.pd ?? '—'}</td></tr>`, 'Todas as ALUs livres.'); break;
      case 'br': body = `<h3>Executando neste ciclo</h3>` + list(L.br, (o) => `<tr data-n="${o.x.n}"><td>${ins(o.x)}</td></tr>`, 'Unidade de desvio livre.'); break;
      case 'lsu':
        body = `<h3>Cálculo de endereço neste ciclo</h3>` + list(L.agu, (o) => `<tr data-n="${o.x.n}"><td>${ins(o.x)}</td></tr>`, 'Nenhum.')
          + `<h3>Acessando a cache de dados</h3>` + list(L.dcache, (o) => stageRow(o, Math.max(1, cfg.llat), 'D-cache'), 'Nenhum load acessando a memória.')
          + panels.lsq;
        break;
      case 'wb':
        body = `<h3>Write-back neste ciclo (${L.wb.length}/${cfg.ww})</h3>` + list(L.wb, (x) => `<tr data-n="${x.n}"><td>${ins(x)}</td><td>${x.pd != null ? `<b>P${x.pd}</b> fica pronto` : '<span class="muted">sem registrador de destino</span>'}</td></tr>`, 'Nenhum resultado escrito neste ciclo.');
        break;
      case 'commit':
        body = `<h3>Efetivadas neste ciclo (${L.commit.length}/${cfg.cw})</h3>` + list(L.commit, (x) => `<tr data-n="${x.n}"><td>${ins(x)}</td><td>${x.pold != null ? `libera <b>P${x.pold}</b>` : ''}</td></tr>`, 'Nenhuma instrução efetivada neste ciclo.')
          + `<h3>Conteúdo do ROB</h3>` + panels.rob;
        break;
      case 'regs': body = `<h3>Tabela de mapeamento</h3>${panels.rat}<h3>Registradores físicos</h3>${panels.prf}`; break;
    }
    return `<div class="ma-detail-head"><h2>${esc(title)} <span class="muted">· ciclo ${now}</span></h2></div><p class="hint">${fill(info, cfg)}</p>${body}`;
  }

  window.Microarch = { render, detail };
})();
