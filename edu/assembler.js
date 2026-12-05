/*
 * FREESS Edu — montador/desmontador para o formato de programa do FREESS.
 *
 * Formato do FREESS (versão 1):
 *   #! 1                 cabeçalho obrigatório
 *   #x <reg> <valorHex>  valor inicial de um registrador (hexadecimal!)
 *   <opcode> <a> <b> <c> uma instrução por linha
 *
 * Codificação (ver read_program() em superscalar.c):
 *   R  (ADD 5, MUL 7, DIV 8):   op rd  rs1 rs2      add  rd, rs1, rs2
 *   I  (ADDI 6, SGTI 9):        op rd  rs1 imm      addi rd, rs1, imm
 *   LW (1):                     1  rd  rs1 imm      lw   rd, imm(rs1)
 *   SW (2):                     2  rs2 rs1 imm      sw   rs2, imm(rs1)
 *   B  (BEQ 3, BNE 4):          op rs1 rs2 desl     bne  rs1, rs2, rótulo
 *       desl = alvo - (pc + 1)  (relativo à instrução SEGUINTE ao desvio)
 */
(function (root) {
  'use strict';

  const OPS = {
    lw:   { code: 1, fmt: 'LOAD',  desc: 'Carrega uma palavra da memória: rd ← mem[rs1 + imm]' },
    sw:   { code: 2, fmt: 'STORE', desc: 'Armazena uma palavra na memória: mem[rs1 + imm] ← rs2' },
    beq:  { code: 3, fmt: 'B',     desc: 'Desvia para o rótulo se rs1 == rs2' },
    bne:  { code: 4, fmt: 'B',     desc: 'Desvia para o rótulo se rs1 != rs2' },
    add:  { code: 5, fmt: 'R',     desc: 'Soma: rd ← rs1 + rs2' },
    addi: { code: 6, fmt: 'I',     desc: 'Soma com imediato: rd ← rs1 + imm' },
    mul:  { code: 7, fmt: 'R',     desc: 'Multiplicação: rd ← rs1 × rs2 (unidade M)' },
    div:  { code: 8, fmt: 'R',     desc: 'Divisão: rd ← rs1 ÷ rs2 (unidade D)' },
    sgti: { code: 9, fmt: 'I',     desc: 'rd ← 1 se rs1 > imm, senão 0' },
  };
  const BY_CODE = {};
  for (const [name, o] of Object.entries(OPS)) BY_CODE[o.code] = name;

  const SYNTAX = {
    R: 'rd, rs1, rs2', I: 'rd, rs1, imm', LOAD: 'rd, imm(rs1)',
    STORE: 'rs2, imm(rs1)', B: 'rs1, rs2, rótulo',
  };

  function stripComment(line) {
    const m = line.match(/^(.*?)(#|;|\/\/)(.*)$/);
    return m ? { code: m[1], comment: m[3].trim() } : { code: line, comment: '' };
  }

  function parseInt2(s) {
    s = s.trim();
    if (!/^[-+]?(0x[0-9a-f]+|\d+)$/i.test(s)) return NaN;
    const neg = s.startsWith('-');
    const body = s.replace(/^[-+]/, '');
    const v = body.toLowerCase().startsWith('0x') ? parseInt(body, 16) : parseInt(body, 10);
    return neg ? -v : v;
  }

  /**
   * Monta um programa em assembly.
   * @param {string} src     texto do editor
   * @param {object} opts    { lregs: 8, regs: {1: 16, 4: 64} }  (valores iniciais)
   * @returns {{ok, errors:[{line,msg}], warnings:[{line,msg}], instrs:[...], machine:string}}
   */
  function assemble(src, opts = {}) {
    const lregs = opts.lregs || 8;
    const errors = [], warnings = [];
    const lines = src.split(/\r?\n/);
    const labels = {};
    const pending = [];

    // 1ª passada: rótulos e instruções
    lines.forEach((raw, i) => {
      const lineNo = i + 1;
      let { code, comment } = stripComment(raw);
      code = code.trim();
      while (true) {
        const m = code.match(/^([A-Za-z_][\w.]*)\s*:\s*(.*)$/);
        if (!m) break;
        const name = m[1].toLowerCase();
        if (name in labels) errors.push({ line: lineNo, msg: `Rótulo "${m[1]}" definido mais de uma vez.` });
        labels[name] = pending.length;
        code = m[2].trim();
      }
      if (!code) return;
      const sp = code.search(/\s/);
      const mnem = (sp < 0 ? code : code.slice(0, sp)).toLowerCase();
      const rest = sp < 0 ? '' : code.slice(sp + 1).trim();
      pending.push({ line: lineNo, mnem, rest, comment, text: code });
    });

    const reg = (tok, line, allowX0 = true) => {
      const m = (tok || '').trim().match(/^x(\d+)$/i);
      if (!m) { errors.push({ line, msg: `"${(tok || '').trim()}" não é um registrador (use x0 … x${lregs}).` }); return 0; }
      const n = +m[1];
      if (n > lregs) { errors.push({ line, msg: `x${n} não existe: esta máquina tem ${lregs} registradores lógicos (x0 … x${lregs}).` }); return 0; }
      if (n === 0 && !allowX0) warnings.push({ line, msg: 'Escrever em x0 não tem efeito (x0 é sempre zero).' });
      return n;
    };
    const imm = (tok, line) => {
      const v = parseInt2(tok || '');
      if (Number.isNaN(v)) { errors.push({ line, msg: `"${(tok || '').trim()}" não é um número válido.` }); return 0; }
      return v;
    };
    const memOp = (tok, line) => {
      const m = (tok || '').trim().match(/^([-+]?(?:0x[0-9a-f]+|\d+))?\s*\(\s*(x\d+)\s*\)$/i);
      if (!m) { errors.push({ line, msg: `Esperado endereço no formato imm(xN), ex.: 128(x5). Recebido "${(tok || '').trim()}".` }); return [0, 0]; }
      return [m[1] ? imm(m[1], line) : 0, reg(m[2], line)];
    };

    // 2ª passada: codificação
    const instrs = pending.map((p, pc) => {
      const op = OPS[p.mnem];
      if (!op) {
        errors.push({ line: p.line, msg: `Instrução "${p.mnem}" desconhecida. Disponíveis: ${Object.keys(OPS).join(', ')}.` });
        return null;
      }
      const args = p.rest ? p.rest.split(',').map(s => s.trim()) : [];
      const want = { R: 3, I: 3, LOAD: 2, STORE: 2, B: 3 }[op.fmt];
      if (args.length !== want) {
        errors.push({ line: p.line, msg: `${p.mnem.toUpperCase()} espera ${want} operandos: ${p.mnem} ${SYNTAX[op.fmt]}` });
        return null;
      }
      let f; // os 3 campos numéricos depois do opcode
      let target = null;
      switch (op.fmt) {
        case 'R':     f = [reg(args[0], p.line, false), reg(args[1], p.line), reg(args[2], p.line)]; break;
        case 'I':     f = [reg(args[0], p.line, false), reg(args[1], p.line), imm(args[2], p.line)]; break;
        case 'LOAD':  { const [o, b] = memOp(args[1], p.line); f = [reg(args[0], p.line, false), b, o]; break; }
        case 'STORE': { const [o, b] = memOp(args[1], p.line); f = [reg(args[0], p.line), b, o]; break; }
        case 'B': {
          const t = args[2];
          let off;
          if (/^[A-Za-z_][\w.]*$/.test(t)) {
            if (!(t.toLowerCase() in labels)) { errors.push({ line: p.line, msg: `Rótulo "${t}" não encontrado.` }); off = 0; }
            else { target = labels[t.toLowerCase()]; off = target - (pc + 1); }
          } else {
            off = imm(t, p.line); target = pc + 1 + off;
          }
          if (target !== null && (target < 0 || target >= pending.length))
            errors.push({ line: p.line, msg: `O desvio aponta para fora do programa (instrução ${target}).` });
          f = [reg(args[0], p.line), reg(args[1], p.line), off];
          break;
        }
      }
      return { pc, line: p.line, op: p.mnem, code: op.code, fmt: op.fmt, fields: f, target, comment: p.comment, text: p.text };
    });

    const ok = instrs.filter(Boolean);
    if (pending.length === 0) errors.push({ line: 1, msg: 'O programa está vazio.' });
    else if (!errors.length) {
      const last = ok[ok.length - 1];
      if (!ok.some(x => x.fmt === 'B'))
        errors.push({ line: last.line, msg: 'O programa precisa de um desvio (BEQ/BNE) formando um laço: o FREESS simula um número fixo de iterações e para ao buscar o último desvio.' });
      else if (last.fmt !== 'B')
        warnings.push({ line: last.line, msg: 'A última instrução não é um desvio: a busca pode ultrapassar o fim do programa.' });
    }

    // Saída no formato do FREESS
    const out = ['#! 1'];
    const regs = opts.regs || {};
    for (let r = 1; r <= lregs; ++r) {
      const v = regs[r];
      if (v) out.push(`#x ${r} ${(v >>> 0).toString(16)}`);
    }
    for (const x of ok) out.push(`${x.code} ${x.fields.join(' ')}`.padEnd(16) + `# ${x.op.toUpperCase()} ${x.text.slice(x.op.length).trim()}`);

    return { ok: errors.length === 0, errors, warnings, instrs: ok, labels, machine: out.join('\n') + '\n' };
  }

  /**
   * Converte um programa no formato numérico do FREESS (#! 1 …) para assembly com rótulos.
   * @returns {{asm:string, regs:object}}
   */
  function disassemble(text) {
    const regs = {};
    const ins = [];
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#!')) continue;
      let m = line.match(/^#x\s+(\d+)\s+([0-9a-f]+)/i);
      if (m) { regs[+m[1]] = parseInt(m[2], 16); continue; }
      if (line.startsWith('#')) continue;
      const { code, comment } = stripComment(line);
      const n = code.trim().split(/\s+/).map(Number);
      if (n.length >= 4 && n.every(Number.isFinite)) ins.push({ n, comment });
    }
    const targets = new Map();
    ins.forEach((x, pc) => {
      const name = BY_CODE[x.n[0]];
      if (name && OPS[name].fmt === 'B') {
        const t = pc + 1 + x.n[3];
        if (!targets.has(t)) targets.set(t, targets.size === 0 ? 'loop' : `L${t}`);
      }
    });
    const lines = ins.map((x, pc) => {
      const [c, a, b, d] = x.n;
      const name = BY_CODE[c];
      let s;
      if (!name) s = `??? ${x.n.join(' ')}`;
      else switch (OPS[name].fmt) {
        case 'R': s = `${name.padEnd(4)} x${a}, x${b}, x${d}`; break;
        case 'I': s = `${name.padEnd(4)} x${a}, x${b}, ${d}`; break;
        case 'LOAD': s = `${name.padEnd(4)} x${a}, ${d}(x${b})`; break;
        case 'STORE': s = `${name.padEnd(4)} x${a}, ${d}(x${b})`; break;
        case 'B': s = `${name.padEnd(4)} x${a}, x${b}, ${targets.get(pc + 1 + d) ?? d}`; break;
      }
      const lab = targets.has(pc) ? (targets.get(pc) + ':').padEnd(7) : ''.padEnd(7);
      const com = x.comment && !/^(lw|sw|beq|bne|add|addi|mul|div|sgti)\b/i.test(x.comment) ? `   # ${x.comment}` : '';
      return lab + s + com;
    });
    return { asm: lines.join('\n'), regs };
  }

  const api = { assemble, disassemble, OPS, SYNTAX };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FreessAsm = api;
})(typeof self !== 'undefined' ? self : this);
