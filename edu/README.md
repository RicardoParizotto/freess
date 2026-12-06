# FREESS Edu

> Esta é apenas uma **versão adaptada** do [FREESS original](https://github.com/robgiorgi/freess)
> (Roberto Giorgi): o mesmo simulador, agora com uma **interface web** e programas escritos
> em **assembly RISC-V**.

Interface didática (em português) para o simulador [FREESS](../README.md).
O núcleo de simulação é o **mesmo código C** do FREESS, compilado para WebAssembly;
esta pasta só acrescenta uma interface mais fácil de entender.

## O que muda para o estudante

- **Assembly com rótulos** (`loop:` … `bne x1, x0, loop`) em vez de opcodes numéricos,
  com erros explicados e o código de máquina gerado ao lado.
- **Parâmetros com nomes e explicações**, agrupados (larguras, estruturas, unidades funcionais).
- **Diagrama da microarquitetura** no estilo do `processor_diagram.png` original (e do Ripes): estágios
  F D P I X1…Xn W C no topo, registradores de pipeline como barras e, em cada estágio, a instrução que está nele.
  Embaixo, o **ROB** com as instruções em ordem de programa e o estado de cada uma (na janela, executando,
  concluída) até a cabeça. É gerado a partir da configuração; clique num bloco para abrir os detalhes dele numa **janela flutuante**.
- **Tela enxuta**: por padrão só aparecem o diagrama, o diagrama do pipeline e os eventos do ciclo. O menu
  **☰ Painéis** liga os painéis extras (dependências, renomeação, janela de instruções, ROB, filas de load/store,
  unidades funcionais, ocupação e a saída original); a escolha fica salva no navegador.
- **Navegação ciclo a ciclo** (◀ ▶, barra deslizante, teclado ← → Home End espaço).
- **Diagrama do pipeline**: a tabela F D P I X W C dos exercícios + linha do tempo colorida.
- **"O que aconteceu neste ciclo"**: eventos e bloqueios (stalls) explicados em português.
- **Exercícios prontos**: os exemplos e as provas anteriores de `test/` (gerados por `tools/gen_examples.py`).
- **Copiar link**: compartilha programa + configuração (útil para o professor enviar exercícios).

## Como usar

> Passo a passo completo (instalação, primeira simulação, GitHub Pages e problemas comuns): **[TUTORIAL.md](TUTORIAL.md)**.

O navegador precisa abrir a página por HTTP (não direto do arquivo, por causa do WebAssembly):

```
cd edu
python3 -m http.server 8000
# abra http://localhost:8000
```

Para publicar, basta copiar a pasta `edu/` para qualquer servidor estático (por exemplo, GitHub Pages).

## Como recompilar

```
make wasm-edu                       # gera edu/freess.js e edu/freess.wasm (precisa do emsdk)
python3 edu/tools/gen_examples.py   # regenera edu/examples.js a partir de test/run-*.sh
```

## Como funciona por dentro

O simulador C ganhou uma exportação estruturada opcional (`json_export.inc`): com a variável de
ambiente `FREESS_JSON=<arquivo>`, ele grava uma linha JSON por ciclo com todo o estado
(registradores, janela, ROB, filas, unidades, tempos de cada instrução e bloqueios).
Sem essa variável, o comportamento é idêntico ao original, e `make test` continua passando.

```
FREESS_JSON=saida.jsonl ./freess -exe test/program-ex1 -int no
```

| Arquivo | Papel |
|---|---|
| `index.html`, `style.css`, `app.js` | interface |
| `microarch.js` | diagrama da microarquitetura e painel de detalhes de cada bloco |
| `deps.js` | cálculo e explicação das dependências; visão do commit em ordem no ROB |
| `assembler.js` | montador/desmontador assembly ↔ formato numérico do FREESS |
| `worker.js` | roda o simulador num Web Worker (uma instância nova por simulação) |
| `examples.js` | exercícios (gerado) |
| `freess.js`, `freess.wasm` | simulador compilado (gerado por `make wasm-edu`) |
