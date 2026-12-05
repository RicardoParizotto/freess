/*
 * FREESS Edu — executa o simulador (WebAssembly) fora da thread da interface.
 * Mensagem de entrada: { program: string, args: string[] }
 * Resposta:            { ok, header, cycles: [...], end, text: string[], error? }
 *
 * Cada execução cria uma instância NOVA do módulo: o código C usa variáveis
 * globais e não pode ser reexecutado na mesma instância.
 */
importScripts('freess.js');

self.onmessage = async (ev) => {
  const { program, args } = ev.data;
  const text = [];
  let M;
  try {
    M = await createFreess({
      print: (t) => text.push(t),
      printErr: (t) => text.push(t),
      // getenv() lê ENV durante a inicialização do runtime: tem que ser no preRun
      preRun: [(mod) => { (mod || M).ENV.FREESS_JSON = '/freess.jsonl'; }],
    });
  } catch (e) {
    self.postMessage({ ok: false, error: 'Não foi possível carregar o simulador (freess.wasm): ' + e, text });
    return;
  }

  // lib/sui.c (versão WASM) sempre lê o arquivo /program-ex1; usamos o mesmo nome.
  M.FS.writeFile('/program-ex1', program);
  M.FS.chdir('/');
  let exitErr = null;
  try {
    M.callMain(['-exe', '/program-ex1', '-int', 'no', ...args]);
  } catch (e) {
    // ExitProg() chama exit(): o Emscripten lança ExitStatus
    if (!(e && e.name === 'ExitStatus' && e.status === 0)) exitErr = e;
  }

  let lines = [];
  try {
    lines = M.FS.readFile('/freess.jsonl', { encoding: 'utf8' }).split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch (e) { /* sem JSON: erro antes do início da simulação */ }

  const header = lines.find((l) => l.type === 'header');
  const end = lines.find((l) => l.type === 'end');
  const cycles = lines.filter((l) => l.type === 'cycle');
  if (!header || !end || !cycles.length) {
    const errLines = text.filter((t) => /error|erro|cannot|bad|range/i.test(t));
    self.postMessage({
      ok: false, text, cycles, header,
      error: (errLines.join('\n') || (exitErr ? String(exitErr.message || exitErr) : 'A simulação terminou sem produzir resultados.')),
    });
    return;
  }
  self.postMessage({ ok: true, header, cycles, end, text });
};
