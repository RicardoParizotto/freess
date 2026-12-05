#!/usr/bin/env python3
"""Gera edu/examples.js a partir de test/run-*.sh (programa + parâmetros).

Uso:  python3 edu/tools/gen_examples.py   (a partir da raiz do repositório)
"""
import json, re, pathlib, shlex

ROOT = pathlib.Path(__file__).resolve().parents[2]
ALIASES = {"preg": "pregs"}  # getopt_long_only aceita prefixos

INTRO = {
    "ex1": ("Exemplo 1 — vetor a[i] = b[i] × c[i]",
            "Laço clássico com dois loads, uma multiplicação e um store. Bom para ver renomeação "
            "de registradores e o ROB segurando o commit enquanto o MUL termina."),
    "ex2": ("Exemplo 2 — incrementa vetor",
            "Carrega, soma 1 e grava de volta. Note a dependência LW → ADDI → SW em cada iteração."),
    "ex3": ("Exemplo 3 — mesmo laço, máquina estreita",
            "O mesmo programa do Exemplo 2 numa máquina de 2 vias com commit de 1 instrução/ciclo. "
            "Compare o IPC com o Exemplo 2!"),
    "ss05": ("Superescalar 05", "Exercício de superescalar com estruturas pequenas."),
}

def label(name):
    m = re.match(r"c(\d)(\d\d)(\d\d)(\d\d)([a-z]?)$", name)
    if m:
        _, yy, mm, dd, v = m.groups()
        return f"Prova {dd}/{mm}/20{yy}" + (f" ({v})" if v else "")
    return name

def parse(sh):
    text = sh.read_text()
    prog = re.search(r"<<EOF[^\n]*\n(.*?)\nEOF", text, re.S).group(1) + "\n"
    cmd = re.search(r'freess -exe \$testprog (.*?) \$\*', text).group(1)
    toks = shlex.split(cmd)
    params = {}
    for i in range(0, len(toks) - 1, 2):
        k = toks[i].lstrip("-")
        params[ALIASES.get(k, k)] = toks[i + 1]   # o último valor vence (como no getopt)
    return prog, params

items = []
for sh in sorted((ROOT / "test").glob("run-*.sh")):
    name = sh.stem[4:]
    if name.startswith("tom"):      # variantes internas dos testes c2*
        continue
    prog, params = parse(sh)
    title, desc = INTRO.get(name, (label(name), "Exercício de prova (configuração original do curso)."))
    group = "Exemplos" if name in INTRO else "Provas anteriores"
    items.append({"id": name, "group": group, "title": title, "desc": desc,
                  "program": prog, "params": params})

items.sort(key=lambda x: (x["group"] != "Exemplos", x["id"]))
out = ROOT / "edu" / "examples.js"
out.write_text("// Gerado por edu/tools/gen_examples.py a partir de test/run-*.sh — não edite à mão.\n"
               "window.FREESS_EXAMPLES = " + json.dumps(items, ensure_ascii=False, indent=1) + ";\n")
print(f"{len(items)} exemplos -> {out.relative_to(ROOT)}")
