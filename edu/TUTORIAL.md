# Tutorial: rodando o FREESS Edu no navegador

Este tutorial mostra, passo a passo, como abrir o simulador FREESS Edu no seu navegador
e fazer uma primeira simulação. Você **não precisa compilar nada**: os arquivos
`edu/freess.js` e `edu/freess.wasm` (o simulador em C já compilado para WebAssembly)
estão no repositório.

---

## 1. Pré-requisitos

- Um navegador recente (Firefox, Chrome, Edge ou Safari).
- **Python 3** (já vem instalado na maioria dos Linux e no macOS; no Windows, instale em
  <https://www.python.org/downloads/> e marque "Add Python to PATH").
- **git**, para baixar o repositório (ou baixe o ZIP pelo botão *Code → Download ZIP* no GitHub).

> **Por que preciso do Python?** O navegador não carrega WebAssembly nem Web Workers de uma página
> aberta direto do disco (`file:///...`). É preciso servir a pasta por HTTP, e o Python já traz
> um servidor web simples. Qualquer outro servidor estático também funciona (veja a seção 6).

---

## 2. Baixar o repositório

```bash
git clone https://github.com/RicardoParizotto/freess.git
cd freess
```

---

## 3. Iniciar o servidor local

```bash
cd edu
python3 -m http.server 8000
```

No Windows, se `python3` não for reconhecido, use `python -m http.server 8000` ou `py -m http.server 8000`.

Deve aparecer algo como:

```
Serving HTTP on 0.0.0.0 port 8000 (http://0.0.0.0:8000/) ...
```

Deixe esse terminal aberto enquanto usa o simulador. Para encerrar, pressione **Ctrl+C**.

---

## 4. Abrir no navegador

Acesse **<http://localhost:8000>**.

A página tem duas etapas, nas abas do topo: **Programa** e **Simulação**.

---

## 5. Primeira simulação (passo a passo)

### 5.1 Escolher um exercício
Na aba **Programa**, abra o seletor de exemplos e escolha
**"Exemplo 1 — vetor a[i] = b[i] × c[i]"**. O programa aparece no editor em assembly
(com rótulos como `loop:`), e ao lado aparece o código de máquina no formato numérico
original do FREESS.

Você também pode:
- **escrever seu próprio programa** no editor: erros de sintaxe são explicados logo abaixo;
- **Importar arquivo…**: carregar um programa no formato numérico original (por exemplo, `test/program-ex1`);
- **Copiar / Baixar arquivo**: obter o programa no formato numérico, para usar no FREESS de linha de comando.

### 5.2 Ajustar registradores e processador
- **Valores iniciais dos registradores**: defina o conteúdo de `x1`, `x2`, ….
- **Configuração do processador**: largura do pipeline, tamanho da janela de instruções,
  número de registradores físicos, tamanho do ROB, filas de load/store, latências e unidades
  funcionais. Passe o mouse sobre cada parâmetro para ver a explicação.
  **Restaurar padrão** volta tudo aos valores originais.
- **Referência rápida das instruções**: tabela com todas as instruções aceitas.

### 5.3 Simular
Clique em **▶ Simular**. A simulação roda em segundo plano e a página muda para a aba **Simulação**.

### 5.4 Navegar pelos ciclos
Use os controles do topo ou o teclado:

| Ação | Botão | Teclado |
|---|---|---|
| Primeiro ciclo | ⏮ | Home |
| Ciclo anterior | ◀ | ← |
| Reproduzir / pausar | ▶ | espaço |
| Próximo ciclo | ▶︎▏ | → |
| Último ciclo | ⏭ | End |

A barra deslizante leva a qualquer ciclo, e o controle de velocidade ajusta a reprodução automática.

### 5.5 Entender o que está acontecendo
Na aba **Simulação** você encontra, por padrão:

- **Microarquitetura**: diagrama do processador no estilo do diagrama original do FREESS: os estágios
  F D P I X1…Xn W C no topo e, em cada estágio, a instrução que está nele neste ciclo. Embaixo fica o
  **ROB**: as instruções em ordem de programa, da cauda à cabeça, coloridas pelo estado (na janela,
  executando ou concluída). Só a da cabeça pode fazer commit.
  **Clique num bloco** (busca, janela, multiplicador, load/store, commit/ROB, registradores…) para abrir
  uma **janela** com o conteúdo dele no ciclo atual. A janela pode ser arrastada e acompanha a navegação.
- **Diagrama do pipeline**: a tabela F D P I X W C (a mesma dos exercícios em sala) e uma
  linha do tempo colorida.
- **O que aconteceu no ciclo**: eventos e bloqueios (*stalls*) explicados em português.

O botão **☰ Painéis** liga ou desliga os painéis extras: **Dependências** (grafo RAW, WAR e WAW e o
que segura o commit), **Renomeação de registradores**, **Janela de instruções**, **Reorder Buffer (ROB)**,
**Filas de load/store**, **Unidades funcionais**, **Ocupação dos recursos** e a **Saída original do FREESS**
(o texto exatamente como o simulador de linha de comando imprime). A escolha fica salva no navegador;
**Só o essencial** volta ao padrão.

Dica: **clique numa instrução** em qualquer painel para destacá-la em todos os outros.

Para voltar e mudar o programa, use **✎ Editar programa**. O botão **? Ajuda** explica
os estágios do processador, e **◐** alterna entre tema claro e escuro.

### 5.6 Compartilhar um exercício
Na aba **Programa**, **Copiar link** copia um endereço que já contém o programa e a configuração.
Quem abrir o link vê exatamente a mesma simulação. Isso é útil para o professor enviar exercícios.

> O link só funciona para outras pessoas se a página estiver publicada num servidor acessível
> (veja a seção 7). Um link `localhost` só funciona no seu próprio computador.

---

## 6. Outros servidores (alternativas ao Python)

Execute qualquer um destes comandos **dentro da pasta `edu/`**:

```bash
npx serve .                 # Node.js
php -S localhost:8000       # PHP
busybox httpd -f -p 8000    # BusyBox
```

No VS Code, a extensão *Live Server* também funciona: abra `edu/index.html` e clique em *Go Live*.

---

## 7. Publicar na web com o GitHub Pages

Como a interface é só HTML, CSS, JavaScript e WebAssembly, dá para publicá-la de graça:

1. No GitHub, abra o repositório e vá em **Settings → Pages**.
2. Em **Build and deployment → Source**, escolha **Deploy from a branch**.
3. Selecione a branch (por exemplo, `main`) e a pasta **`/ (root)`**, e clique em **Save**.
4. Depois de um ou dois minutos, o simulador estará em
   `https://<seu-usuario>.github.io/freess/edu/`.

Para qualquer outro servidor, basta copiar o conteúdo da pasta `edu/`.

---

## 8. Problemas comuns

| Sintoma | Causa provável e solução |
|---|---|
| Página abre, mas **▶ Simular** não faz nada ou mostra erro de WebAssembly/Worker | A página foi aberta como `file:///...`. Use o servidor HTTP (seção 3) e acesse `http://localhost:8000`. |
| `OSError: [Errno 98] Address already in use` | A porta 8000 já está em uso. Use outra: `python3 -m http.server 8080` e acesse `http://localhost:8080`. |
| `python3: command not found` | Instale o Python 3, ou use `python` / `py` no Windows, ou um dos servidores da seção 6. |
| Página em branco ou 404 | O servidor foi iniciado fora da pasta `edu/`. Entre em `edu/` antes de iniciar, ou acesse `http://localhost:8000/edu/` se iniciou na raiz do repositório. |
| Mudanças no código não aparecem | O navegador guardou a versão antiga em cache. Recarregue com **Ctrl+Shift+R** (ou **Cmd+Shift+R** no macOS). |

---

## 9. (Opcional) Recompilar o simulador

Só é necessário se você alterar o código C (`superscalar.c`, `main.c`, `json_export.inc`) ou os testes.

1. Instale o [Emscripten (emsdk)](https://emscripten.org/docs/getting_started/downloads.html):
   ```bash
   git clone https://github.com/emscripten-core/emsdk.git ~/emsdk
   cd ~/emsdk && ./emsdk install latest && ./emsdk activate latest
   ```
2. Na raiz do repositório:
   ```bash
   source ~/emsdk/emsdk_env.sh
   make wasm-edu                       # regenera edu/freess.js e edu/freess.wasm
   python3 edu/tools/gen_examples.py   # regenera edu/examples.js a partir de test/run-*.sh
   ```
3. Para conferir que o núcleo C continua fiel ao original:
   ```bash
   make && make test                   # deve terminar com "Passed 21/21 tests."
   ```
