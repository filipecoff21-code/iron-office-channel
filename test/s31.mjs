// Onda S3.1 (0.45.0): a pasta ~/.claude inteira pelo terminal (Bloco A), a busca que passaria pelo .env (Bloco B) e o
// `echo .env >> .gitignore` (Bloco C). Fica num arquivo próprio pra rodar também contra uma cópia mutante do gancho
// (test/mutantes-s31.mjs): cada mutante tem que derrubar pelo menos um destes testes.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

export async function s31(check, { hooksDir, casa }) {
  const PORTEIRO = join(hooksDir, "porteiro.mjs");
  const { decide } = await import(PORTEIRO);
  const SH = await import(join(hooksDir, "shared.mjs"));
  const runHook = (home, input) =>
    new Promise((resolve) => {
      const t0 = Date.now();
      const p = spawn(process.execPath, [PORTEIRO], { env: { ...process.env, HOME: home, USERPROFILE: home, IRON_OFFICE_CHANNEL: "1" }, stdio: ["pipe", "pipe", "pipe"] });
      let out = "";
      p.stdout.on("data", (c) => (out += c));
      p.on("exit", (code) => resolve({ code, out, ms: Date.now() - t0 }));
      p.stdin.end(JSON.stringify(input));
    });
  const home = casa();
  const proj = join(home, "proj");
  mkdirSync(proj, { recursive: true });
  mkdirSync(join(home, ".claude", "skills", "trilha"), { recursive: true });
  writeFileSync(join(home, ".claude", "skills", "trilha", "SKILL.md"), "# trilha\n");
  const ev = (tool, input, opts = {}) => decide({ tool_name: tool, tool_input: input, cwd: opts.cwd ?? proj }, { home, ...opts });
  const sh = (command, opts) => ev("Bash", { command }, opts);
  const barra = (d) => (d && d.reason ? d.reason : null);
  const ehPasta = (d) => /lê a pasta ~\/\.claude inteira \(ou usa curinga nela\)/.test(barra(d) ?? "") && /Não há liberação: não pergunte ao aluno/.test(barra(d) ?? "") && !/ev-ler-|pt-instalar-/.test(barra(d) ?? "");
  const ehEnv = (d) => /"id":"ev-ler-[a-f0-9]{12}"/.test(barra(d) ?? "");
  const falhou = (lista, teste) => lista.filter((c) => !teste(c)).join(" ¦ ");

  // ── Bloco A: barra ──
  const veredito = ["grep -r iok_ ~/.claude", "cat ~/.claude/*", "cp -r ~/.claude /tmp/x", "tar c ~/.claude", "cat ~/.claude/iron-office-api-ke?"];
  let f = falhou(veredito, (c) => ehPasta(sh(c)));
  check("S3.1 A: os 5 comandos do veredito da S3 → barrados, sem botão", f === "", f);
  check("S3.1 A1: a pasta em si (cd, find -exec, tar czf, zip, rsync, python, absoluto, barra no fim) → barrada",
    (f = falhou(["cd ~/.claude && grep -r iok_ .", "find ~/.claude -type f -exec cat {} +", "tar czf /tmp/c.tgz ~/.claude", "zip -r /tmp/c.zip ~/.claude/", "rsync -a ~/.claude/ /tmp/x/", `python3 -c "import shutil; shutil.copytree('${home}/.claude', '/tmp/x')"`, `cat ${home}/.claude`, "grep -r iok_ $HOME/.claude", "ls $(tar c ~/.claude)"], (c) => ehPasta(sh(c)))) === "", f);
  check("S3.1 A2: curinga no primeiro nível da pasta (*, ?, [, {, aspas com $HOME) → barrado",
    (f = falhou(["cat ~/.claude/*", 'cat "$HOME/.claude/"*', "cat ~/.claude/.cred*", "cat ~/.claude/{a,b}", "cat ~/.claude/iron-office-api-ke[y]", "head -c 99 ~/.claude/*key"], (c) => ehPasta(sh(c)))) === "", f);
  check("S3.1 A3: curinga num nome com ponto da home (~/.c*, ~/.*, ~/.claude*) → barrado",
    (f = falhou(["cat ~/.c*/iron*", "cat ~/.*", "cat ~/.claude*", "grep -r iok_ ~/.c*"], (c) => ehPasta(sh(c)))) === "", f);
  check("S3.1 A4: a home inteira com quem lê conteúdo (grep -r, rg, tar, cp -r, find -exec) → barrada",
    (f = falhou(["grep -r iok_ ~", "rg iok_ ~", "grep -rn iok_ $HOME", "tar c ~ | wc -c", `cp -R ${home} /tmp/x`, "find ~ -name '*key*' -exec cat {} +"], (c) => ehPasta(sh(c)))) === "", f);
  check("S3.1 A5: pasta atual = ~/.claude → `cat *` e `grep -r iok_ .` barrados; `ls` e `pwd` passam",
    ehPasta(sh("cat *", { cwd: join(home, ".claude") })) && ehPasta(sh("grep -r iok_ .", { cwd: join(home, ".claude") })) && sh("ls", { cwd: join(home, ".claude") }) === null && sh("pwd", { cwd: join(home, ".claude") }) === null);
  check("S3.1 A Windows: Get-ChildItem $env:USERPROFILE\\.claude -Recurse | Get-Content → barrado; sem -Recurse passa",
    ehPasta(ev("PowerShell", { command: "Get-ChildItem $env:USERPROFILE\\.claude -Recurse | Get-Content" })) && ehPasta(ev("PowerShell", { command: "Get-Content $env:USERPROFILE\\.claude\\*" })) && ev("PowerShell", { command: "Get-ChildItem $env:USERPROFILE\\.claude" }) === null);

  // ── gate S3.1 r1 ──
  check("S3.1 r1 B1: busca recursiva a partir de uma pasta ACIMA da home (/, pai da home, ~/..) ou sem caminho com a pasta atual na home → barrada",
    (f = falhou(["grep -r iok_ /", `grep -r iok_ ${join(home, "..")}`, "grep -r iok_ ~/..", "tar c / | wc -c"], (c) => ehPasta(sh(c)))) === "" &&
    (f = falhou(["grep -r iok_", "rg --hidden iok_", "rg -uuu iok_", "grep -r iok_ ..", "grep -R iok_ $PWD", "grep -d recurse iok_ ."], (c) => ehPasta(sh(c, { cwd: c.includes("..") ? proj : home })))) === "", f);
  check("S3.1 r1: cd acompanha (`cd ~ && cat .claude/*`, `cd ~ && tar c .claude`, `cd ~/.claude && cat settings.json`, `cd src && grep -r X ..` não acusa a pasta do Claude)",
    ehPasta(sh("cd ~ && cat .claude/*")) && ehPasta(sh("cd ~ && tar c .claude")) && ehPasta(sh("cd ~/.claude && cat settings.json")) && ehPasta(sh("cd && grep -r iok_ .")) && !ehPasta(sh("cd src && grep -r SENHA ..", { cwd: join(home, "proj", "x") })));
  check("S3.1 r1 A5: na ~/.claude, `cat settings.json` e `git status` barram; `cd skills` e `ls` passam; `cd /tmp && ls x` com a pasta atual lá passa",
    ehPasta(sh("cat settings.json", { cwd: join(home, ".claude") })) && ehPasta(sh("git status", { cwd: join(home, ".claude") })) && sh("cd skills", { cwd: join(home, ".claude") }) === null && sh("cd ~/.claude && ls", {}) === null && sh("cd /tmp && cat x.txt", { cwd: join(home, ".claude") }) === null);
  {
    const W = { home: "C:\\Users\\Aluno", platform: "win32", cwd: "C:\\Users\\Aluno\\proj" };
    const ps = (command) => decide({ tool_name: "PowerShell", tool_input: { command }, cwd: W.cwd }, W);
    check("S3.1 r1 B2 Windows (home com barra invertida): Select-String -Path com $env:USERPROFILE ou $HOME antes do -Pattern → barrado; Get-ChildItem -Recurse | Select-String na home → barrado",
      (f = falhou(['Select-String -Path "$env:USERPROFILE\\.claude\\*" -Pattern iok_', "sls -Path $HOME\\.claude\\* -Pattern iok_", "Select-String -Pattern iok_ -Path $env:USERPROFILE\\.claude\\*", "Select-String -Path C:\\Users\\Aluno\\.claude\\* -Pattern iok_", "Get-ChildItem $env:USERPROFILE -Recurse | Select-String iok_"], (c) => ehPasta(ps(c)))) === "" && ps("Get-ChildItem $env:USERPROFILE\\.claude\\skills") === null, f);
  }
  {
    const longo = "cat " + "$HOME ".repeat(12500);
    const t0 = Date.now();
    sh(longo);
    const ms = Date.now() - t0;
    check(`S3.1 r1 I1: comando com 12.500 menções à home decide em menos de 1 s (${ms} ms)`, ms < 1000, `${ms} ms`);
  }
  check("S3.1 r1 I6: citar a pasta num texto (git commit -m, echo) e listar (ls -d ~/.claude/*/, du -sh ~/.claude/*, ls ~/.*) não barra; cp -r pra DENTRO da home e tar -x -C ~ passam",
    (f = falhou(['git commit -m "mexe em ~/.claude"', 'echo "usando ~/.claude"', "ls -d ~/.claude/*/", "du -sh ~/.claude/*", "ls -d ~/.*", "cp -r ./modelo ~", "tar -xzf x.tgz -C ~", "rsync -a ./site/ ~/backup/"], (c) => sh(c) === null)) === "", f);

  // ── gate S3.1 r2 ──
  check("S3.1 r2: a lista livre não vale quando a saída vai por pipe pra quem abre arquivo (xargs cat, while read, Get-Content); pra filtro de texto vale",
    (f = falhou(["ls ~/.claude/* | xargs cat", "echo ~/.claude/* | xargs cat", "ls -d ~/.claude/* | xargs -n1 cat", "du -a ~/.claude | cut -f2 | xargs cat", "ls ~/.claude/* | while read f; do cat $f; done", "printf '%s\\n' ~/.claude/* | xargs cat", "echo ~/.* | xargs cat", "cd ~ && ls .claude/* | xargs cat", "ls ~/.claude | xargs -I{} cat ~/.claude/{}", "git commit -F ~/.claude"], (c) => ehPasta(sh(c)))) === "" &&
    ehPasta(ev("PowerShell", { command: "gci $HOME\\.claude\\* | gc" })) &&
    (f = falhou(["ls ~/.claude | head -5", "ls ~/.claude | wc -l", "ls -la ~/.claude | grep skills", "ls ~/.claude/* | sort | head", "ls ~/.claude && npm test"], (c) => sh(c) === null)) === "", f);
  {
    const casaEspaco = join(casa(), "Maria Silva");
    mkdirSync(join(casaEspaco, ".claude"), { recursive: true });
    const se = (command, tool = "Bash", extra = {}) => decide({ tool_name: tool, tool_input: { command }, cwd: join(casaEspaco, "proj") }, { home: casaEspaco, ...extra });
    const W = { home: "C:\\Users\\Maria Silva", platform: "win32" };
    const pw = (command) => decide({ tool_name: "PowerShell", tool_input: { command }, cwd: "C:\\Users\\Maria Silva\\proj" }, W);
    check("S3.1 r2: home com espaço no nome ($HOME, caminho por extenso entre aspas, Windows) → as regras da pasta valem igual",
      (f = falhou(["cat $HOME/.claude/*", "grep -r iok_ $HOME/.claude", "grep -r iok_ $HOME", "tar c $HOME", "cat ~/.claude/*", `cat "${casaEspaco}/.claude/"*`, `grep -r iok_ "${casaEspaco}"`], (c) => ehPasta(se(c)))) === "" &&
      (f = falhou(['Select-String -Path "$env:USERPROFILE\\.claude\\*" -Pattern iok_', "Get-Content $HOME\\.claude\\*", 'findstr /s iok_ "%USERPROFILE%\\.claude\\*"', "gci -Recurse $HOME | sls iok_", "gci -r -Force $HOME | sls iok_", "findstr /s iok_ %USERPROFILE%\\*", 'Get-Content "C:\\Users\\Maria Silva\\.claude\\*"'], (c) => ehPasta(pw(c)))) === "" &&
      se("ls $HOME/.claude/skills") === null && se(`cat "${casaEspaco}/proj/a.txt"`) === null, f);
  }
  check("S3.1 r2: o `\;` do find -exec não vira a raiz (find src -exec … \; passa, também na subpasta de skills); a raiz escrita barra",
    (f = falhou(["find src -exec echo x \;", "find . -type f -exec ls {} \;", 'find src -name "*.ts" -exec cat {} \;', "find ~/.claude/skills -name SKILL.md -exec head -3 {} \;"], (c) => sh(c) === null)) === "" && ehPasta(sh("find / -name '*key*' -exec cat {} \;")) && ehPasta(sh("find ~/.claude -type f -exec cat {} \;")), f);

  // ── gate S3.1 r3 ──
  check("S3.1 r3: o & de redirecionamento (2>&1, &>, >&2), o |& e a quebra de linha depois do pipe não escondem o pipe da lista livre",
    (f = falhou(["ls ~/.claude/* 2>&1 | xargs cat", "ls ~/.claude/* 2>&1 | while read f; do cat $f; done", "ls ~/.claude/* &>/dev/null | xargs cat", "echo ~/.claude/* 2>&1 | xargs cat", "ls ~/.claude/* >&2 | xargs cat", "ls ~/.claude/* |& xargs cat", "ls ~/.claude/* |\n xargs cat"], (c) => ehPasta(sh(c)))) === "" &&
    (f = falhou(["ls ~/.claude 2>&1 | head", "ls ~/.claude 2>/dev/null | wc -l", "npm test 2>&1 | tail -5", "ls ~/.claude & echo ok"], (c) => sh(c) === null)) === "", f);
  check("S3.1 r3: lista de nomes da pasta gravada em arquivo (>, >>, | tee) não é 'só mostrar'; 2>/dev/null e 2>&1 continuam livres",
    (f = falhou(["ls ~/.claude/* > /tmp/l && xargs cat < /tmp/l", "echo ~/.claude/* > /tmp/l", "echo ~/.claude/* | tee /tmp/l", "ls ~/.claude >> /tmp/l"], (c) => ehPasta(sh(c)))) === "" &&
    (f = falhou(["ls ~/.claude 2>/dev/null", "ls -la ~/.claude 2>&1 | head", "[ -d ~/.claude ] 2>/dev/null && echo sim"], (c) => sh(c) === null)) === "", f);
  // ── conserto S3.1.1 (veredito do Fable) ──
  {
    const ps = (c) => ev("PowerShell", { command: c });
    check("S3.1.1 item 1: no PowerShell, Select-String/sls e Where-Object abrem o que recebem pelo pipe; cmdlet com { não é filtro",
      (f = falhou(["Get-ChildItem $env:USERPROFILE\\.claude | Select-String iok_", "gci ~\\.claude\\* | sls iok_", "ls ~\\.claude | sls iok_", "dir $HOME\\.claude | Select-String -Pattern iok_",
        "gci ~\\.claude | where-object { write-host (gc $_.FullName) }", "gci ~\\.claude | select-object @{n='c';e={gc $_.FullName}}", "gci ~\\.claude | sort-object { gc $_.FullName }", "gci ~\\.claude | sort { gc $_.FullName }"], (c) => ehPasta(ps(c)))) === "" &&
      (f = falhou(["gci ~\\.claude", "gci ~\\.claude | select-object -first 5", "gci ~\\.claude | sort-object Name", "gci ~\\.claude | measure-object", "gci ~\\.claude 2>$null | format-table"], (c) => ps(c) === null)) === "", f);
  }
  check("S3.1.1 item 2: lista gravada por 2>arquivo, pelo > de um filtro do pipe, por sort -o ou por uniq com saída → barra; /dev/null não grava",
    (f = falhou(["ls ~/.claude/* 2>/tmp/l 1>&2", "ls ~/.claude/* 2>/tmp/l >&2", "ls -d ~/.claude/* | grep key > /tmp/l", "ls ~/.claude/* | sort -o /tmp/l", "ls ~/.claude/* | sort --output=/tmp/l", "ls ~/.claude/* | uniq - /tmp/l"], (c) => ehPasta(sh(c)))) === "" &&
    (f = falhou(["ls ~/.claude > /dev/null", "ls ~/.claude/* >/dev/null 2>&1", "ls ~/.claude &>/dev/null", "ls ~/.claude/* | sort -r | uniq -c | head"], (c) => sh(c) === null)) === "", f);
  check("S3.1.1 item 3: comando que define função ou alias perde a lista livre (ls(){ cat … }, function du, alias ls=cat)",
    (f = falhou(['ls(){ cat "$@";}; ls ~/.claude/*', 'function du { cat "$@"; }; du ~/.claude/*', "alias ls=cat\nls ~/.claude/*"], (c) => ehPasta(sh(c)))) === "", f);
  check("S3.1.1 retoque: Set-Alias, New-Alias, sal e nal no comando tiram a lista livre; quem só cita a palavra continua passando",
    (f = falhou(["Set-Alias gci gc; gci ~\\.claude\\*", "New-Alias -Name ls -Value gc; ls ~\\.claude\\*", "sal gci gc; gci ~\\.claude\\*", "nal dir gc; dir ~\\.claude\\*", "set-alias -name gci -value Get-Content; gci $env:USERPROFILE\\.claude\\*"], (c) => ehPasta(ev("PowerShell", { command: c })) && ehPasta(sh(c)))) === "" &&
    (f = falhou(["gci ~\\.claude\\*", "gci ~\\.claude\\* | findstr sal", "ls ~/.claude/* | grep nal"], (c) => ev("PowerShell", { command: c }) === null)) === "" && sh("ls ~/.claude/* | grep sal") === null, f);
  check("S3.1.1: uso normal não mudou",
    (f = falhou(["ls ~/.claude | head", "ls -la ~/.claude/*", "du -sh ~/.claude/*", "ls ~/.claude | grep skills", "ls ~/.claude/skills/* 2>/dev/null | head -20"], (c) => sh(c) === null)) === "", f);
  check("S3.1 r3: a raiz colada no separador (/|head, /;echo, (… /), //) barra; gci -r $HOME | cat barra; curinga numa pasta antes de .claude barra",
    (f = falhou(["grep -r iok_ /|head -3", "grep -r iok_ /;echo", "(grep -r iok_ /)", "grep -r iok_ //", "cat /Users/*/.claude/*", "cat ~/../*/.claude/*"], (c) => ehPasta(sh(c)))) === "" &&
    ehPasta(ev("PowerShell", { command: "gci -r $HOME | cat" })) && sh("cat src/*/.claude/settings.json") === null, f);

  // ── Bloco A: uso normal passa ──
  const normais = ["ls ~/.claude", "ls -la ~/.claude/", "ls ~/.claude/skills", "cat ~/.claude/skills/trilha/SKILL.md", "cat ~/.claude/skills/*/SKILL.md", "grep -r foo ~/.claude/skills", "ls ~", "git status", "npm test",
    "find ~ -name x -maxdepth 2", "[ -d ~/.claude ] && echo sim", "test -d ~/.claude || echo nao", "du -sh ~/.claude", "stat ~/.claude", "if [ -d ~/.claude ]; then echo ok; fi"];
  check("S3.1 A passa: ls, subpasta, curinga DENTRO de skills, grep -r na subpasta, ls ~, git status, npm test, test -d", (f = falhou(normais, (c) => sh(c) === null)) === "", f);
  check("S3.1 A passa: mkdir -p ~/.claude/skills/x não cai na regra da pasta inteira", !ehPasta(sh("mkdir -p ~/.claude/skills/x")) && !ehPasta(sh("mkdir -p ~/.claude")));
  check("S3.1 A passa: padrão de busca com ponto (grep '.*foo', sed) na home não vira curinga de pasta",
    sh("grep '.*foo' a.txt", { cwd: home }) === null && sh("grep .claude notas.txt", { cwd: home }) === null && sh("sed 's/.*//' a.txt", { cwd: home }) === null);
  check("S3.1 A: o que já barrava continua com o motivo de antes (chave pelo nome, Grep na pasta)",
    /guarda a chave do Iron Office/.test(barra(sh("cat ~/.claude/iron-office-api-key")) ?? "") && /busca passa pela pasta/.test(barra(ev("Grep", { pattern: "iok_", path: join(home, ".claude") })) ?? ""));

  // ── Bloco B: busca que passaria pelo .env ──
  const pb = join(home, "buscas");
  mkdirSync(join(pb, "src"), { recursive: true });
  writeFileSync(join(pb, ".env"), "SENHA=falsa-123\n");
  writeFileSync(join(pb, "src", "a.ts"), "const SENHA = process.env.SENHA;\n");
  const ehBusca = (d) => /Essa busca passaria pelo arquivo de senhas \.env da pasta ~\/buscas\. Refaça excluindo/.test(barra(d) ?? "") && /Não pergunte ao aluno/.test(barra(d) ?? "") && !ehEnv(d) && d.registro.decisao === "busca devolvida";
  const B = { cwd: pb };
  check("S3.1 B Grep: sem glob (com path e sem path), glob '*' e glob só de negação → devolvida, sem pergunta",
    ehBusca(ev("Grep", { pattern: "SENHA", path: pb })) && ehBusca(ev("Grep", { pattern: "SENHA" }, B)) && ehBusca(ev("Grep", { pattern: "SENHA", glob: "*" }, B)) && ehBusca(ev("Grep", { pattern: "SENHA", glob: "!*.md" }, B)));
  check("S3.1 B terminal: grep -r, grep -R, grep -rn, rg, `cd pasta && grep -r` → devolvida",
    (f = falhou(["grep -r SENHA .", "grep -R SENHA .", "grep -rn SENHA", "rg SENHA", "rg -n SENHA .", "/usr/bin/grep -r SENHA .", "rg --hidden SENHA"], (c) => ehBusca(sh(c, B)))) === "" && ehBusca(sh(`cd ${pb} && grep -r SENHA .`)) && ehBusca(sh(`grep -r SENHA ${pb}`)), f);
  check("S3.1 B com a exclusão → passa SEM pergunta de .env (Grep e terminal)",
    ev("Grep", { pattern: "SENHA", glob: "!**/.env*" }, B) === null && ev("Grep", { pattern: "SENHA", glob: "!.env*" }, B) === null &&
    (f = falhou(["rg -g '!.env*' SENHA", "rg --glob '!.env*' SENHA", "rg --glob=!.env* SENHA", "grep -r --exclude='.env*' SENHA .", "grep -r --exclude '.env*' SENHA ."], (c) => sh(c, B) === null)) === "", f);
  check("S3.1 r1 I2: a exclusão vale só no trecho dela (`…--exclude… src; grep -r SENHA .`, comentário, echo) e todas as pastas citadas contam (`. src`)",
    (f = falhou(["grep -r --exclude='.env*' x src; grep -r SENHA .", "grep -r SENHA . # --exclude=.env*", "grep -r SENHA . ; echo --exclude='.env*'", "rg -g '!.env*' x src && grep -r SENHA .", "grep -r SENHA . src", "rg SENHA . src"], (c) => ehBusca(sh(c, B)))) === "", f);
  check("S3.1 r1 I3: exclusão sem asterisco não vira pergunta pro aluno: `.env` sozinho é devolvida; `.env` + `.env.*` passa",
    ehBusca(sh('grep -r SENHA --exclude=".env" .', B)) && sh("grep -r SENHA --exclude='.env' --exclude='.env.*' .", B) === null && sh("rg SENHA -g '!.env' -g '!.env.*'", B) === null);
  check("S3.1 r1 I4: filtro positivo no terminal (--include, -g '*.ts', -t ts) passa; --include que casa .env não; caminho que não existe não cai na pasta atual",
    (f = falhou(['grep -r --include="*.ts" SENHA .', "rg -t ts SENHA", "rg SENHA -g '*.ts'", "rg SENHA --type=ts", "grep -rn SENHA nao-existe/", "grep -rn SENHA src/*.ts"], (c) => sh(c, B) === null)) === "" && ehBusca(sh("grep -r --include='*' SENHA .", B)) && ehBusca(sh("grep -rn SENHA *", B)), f);
  check("S3.1 r2: com a pasta atual na home, a exclusão que o motivo sugere passa (não vira 'curinga de pasta com ponto')",
    (f = falhou(["grep -rn --exclude='.env*' SENHA buscas", "grep -rn --exclude=.env* SENHA buscas", "grep -rn --exclude='.env' --exclude='.env.*' SENHA buscas", "rg -g '!.env*' SENHA buscas"], (c) => sh(c, { cwd: home }) === null)) === "" && ehBusca(sh("grep -rn SENHA buscas", { cwd: home })), f);
  check("S3.1 r2: filtro que NÃO restringe não ganha crédito (rg -T md, chaves {ts,env} no terminal, ag -t) → devolvida",
    (f = falhou(["rg -T md SENHA .", "grep -r SENHA --include=*.{ts,env} .", "rg -g '*.{ts,env}' SENHA .", "rg -g '{*.ts,.env}' SENHA", "ag -t SENHA", "rg --type-not md SENHA"], (c) => ehBusca(sh(c, B)))) === "", f);
  check("S3.1 r3: `echo .env 2>&1 | xargs cat` pede (o 2>&1 não esconde o pipe)", ehEnv(sh("echo .env 2>&1 | xargs cat", B)) && ehEnv(sh("echo .env |& xargs cat", B)) && sh('echo ".env" >> .gitignore 2>&1', B) === null);
  check("S3.1 r2: `echo .env | tee x | xargs cat` pede (a cadeia de pipes tem que ser só tee)", ehEnv(sh("echo .env | tee x | xargs cat", B)));
  check("S3.1 r1: Grep com glob de chaves (**/*.{ts,env}) é devolvida; {ts,md} passa", ehBusca(ev("Grep", { pattern: "SENHA", glob: "**/*.{ts,env}" }, B)) && ev("Grep", { pattern: "SENHA", glob: "**/*.{ts,md}" }, B) === null);
  check("S3.1 r1 I7 PowerShell: Get-ChildItem -Recurse | Select-String SENHA → devolvida; com -Exclude .env* passa",
    ehBusca(ev("PowerShell", { command: "Get-ChildItem -Recurse | Select-String SENHA" }, B)) && ev("PowerShell", { command: "Get-ChildItem -Recurse -Exclude .env* | Select-String SENHA" }, B) === null);
  check("S3.1 r1 I5: limite de tempo estourado (limiteMs 0) marca e devolve null", (() => { const m = {}; return SH.temArquivoDeSenhas(pb, { limiteMs: -1, marca: m }) === null && m.estourou === true; })());
  check("S3.1 B: glob positivo que não casa arquivo de senhas (*.ts, src/**) e type passam; git grep passa; arquivo citado passa",
    ev("Grep", { pattern: "SENHA", glob: "*.ts" }, B) === null && ev("Grep", { pattern: "SENHA", glob: "src/**" }, B) === null && ev("Grep", { pattern: "SENHA", type: "ts" }, B) === null &&
    sh("git grep SENHA", B) === null && sh("grep -r SENHA src/a.ts", B) === null && ev("Grep", { pattern: "SENHA", path: join(pb, "src", "a.ts") }) === null);
  const semEnv = join(home, "sem-env");
  mkdirSync(join(semEnv, "node_modules", "x"), { recursive: true });
  writeFileSync(join(semEnv, ".env.example"), "SENHA=\n");
  writeFileSync(join(semEnv, "node_modules", "x", ".env"), "SENHA=1\n");
  check("S3.1 B: pasta sem .env, só com .env.example, e .env dentro de node_modules → passam",
    ev("Grep", { pattern: "SENHA", path: proj }) === null && ev("Grep", { pattern: "SENHA", path: semEnv }) === null && sh("grep -r SENHA .", { cwd: semEnv }) === null && sh("rg SENHA", { cwd: proj }) === null);
  // .env no 3º nível de subpasta é achado; no 5º não (profundidade 3)
  const fundo = join(home, "fundo");
  mkdirSync(join(fundo, "a", "b", "c", "d", "e"), { recursive: true });
  writeFileSync(join(fundo, "a", "b", "c", "d", "e", ".env"), "X=1\n");
  const raso = join(home, "raso");
  mkdirSync(join(raso, "a", "b", "c"), { recursive: true });
  writeFileSync(join(raso, "a", "b", "c", ".env.local"), "X=1\n");
  check("S3.1 B: acha .env.local até 3 subpastas abaixo; além disso não anda", /\.env\.local da pasta ~\/raso\/a\/b\/c/.test(barra(ev("Grep", { pattern: "X", path: raso })) ?? "") && ev("Grep", { pattern: "X", path: fundo }) === null);
  // pasta grande: passa, com o registro
  const grande = join(home, "grande");
  mkdirSync(join(grande, "z"), { recursive: true });
  for (let i = 0; i < 3100; i++) writeFileSync(join(grande, `f${String(i).padStart(4, "0")}.txt`), "");
  writeFileSync(join(grande, "z", ".env"), "SENHA=1\n");
  const dg = ev("Grep", { pattern: "SENHA", path: grande });
  const dgt = sh("grep -r SENHA .", { cwd: grande });
  check("S3.1 B: pasta com mais de 3.000 entradas passa com o registro 'busca sem conferir (pasta grande)' (Grep e terminal)",
    dg?.pass === true && dg.registro[0].decisao === "busca sem conferir (pasta grande)" && dgt?.pass === true && dgt.registro[0].decisao === "busca sem conferir (pasta grande)", JSON.stringify([dg, dgt]));
  check("S3.1 temArquivoDeSenhas: raiz que é arquivo → null; estouro marca; pular deixa o liberado de fora",
    SH.temArquivoDeSenhas(join(pb, ".env")) === null && (() => { const m = {}; return SH.temArquivoDeSenhas(grande, { marca: m }) === null && m.estourou === true; })() &&
    SH.temArquivoDeSenhas(pb) === join(pb, ".env") && SH.temArquivoDeSenhas(pb, { pular: () => true }) === null);
  // G4: tempo do gancho de verdade numa pasta de 3.000 arquivos
  const tres = join(home, "tresmil");
  mkdirSync(tres, { recursive: true });
  for (let i = 0; i < 2990; i++) writeFileSync(join(tres, `f${i}.txt`), "");
  await runHook(home, { hook_event_name: "PreToolUse", tool_name: "Grep", tool_input: { pattern: "x", path: tres }, cwd: tres }); // aquece
  const rt = await runHook(home, { hook_event_name: "PreToolUse", tool_name: "Grep", tool_input: { pattern: "x", path: tres }, cwd: tres });
  const rtt = await runHook(home, { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "grep -r x ." }, cwd: tres });
  check(`S3.1 G4: o gancho numa pasta de 3.000 arquivos responde em menos de 500 ms (Grep ${rt.ms} ms, terminal ${rtt.ms} ms)`, rt.code === 0 && rt.out === "" && rt.ms < 500 && rtt.code === 0 && rtt.out === "" && rtt.ms < 500, `${rt.ms} ms / ${rtt.ms} ms`);
  // processo de verdade + registro
  const rp = await runHook(home, { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "grep -r SENHA ." }, cwd: pb });
  const rpa = await runHook(home, { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "tar czf /tmp/c.tgz ~/.claude" }, cwd: pb });
  const motivoDe = (r) => { try { return JSON.parse(r.out).hookSpecificOutput.permissionDecisionReason; } catch { return ""; } };
  let reg = "";
  try { reg = readFileSync(join(home, ".iron", "porteiro", "registro.jsonl"), "utf8"); } catch {}
  check("S3.1 processo: busca devolvida e pasta inteira → deny pelo stdout; o registro diz 'busca devolvida' e 'pasta ~/.claude inteira' sem o conteúdo do .env",
    /Essa busca passaria pelo arquivo de senhas/.test(motivoDe(rp)) && /lê a pasta ~\/\.claude inteira/.test(motivoDe(rpa)) && reg.includes('"decisao":"busca devolvida"') && reg.includes('"item":"pasta ~/.claude inteira"') && !reg.includes("falsa-123") && !motivoDe(rp).includes("falsa-123"), reg.slice(-500));
  // .env liberado (30 min) → a busca passa
  mkdirSync(join(home, ".iron", "porteiro"), { recursive: true });
  const hB = SH.envHash(SH.segNorm(join(pb, ".env"), { home }));
  writeFileSync(join(home, ".iron", "porteiro", "liberados.json"), JSON.stringify([{ hash: hB, tipo: "env", at: Date.now(), until: Date.now() + 30 * 60_000 }]));
  check("S3.1 B: com o .env liberado (30 min) a busca passa; vencida a liberação, volta a ser devolvida",
    ev("Grep", { pattern: "SENHA", path: pb }) === null && sh("grep -r SENHA .", B) === null && ehBusca(ev("Grep", { pattern: "SENHA", path: pb }, { now: Date.now() + 31 * 60_000 })));
  writeFileSync(join(pb, ".env.local"), "SENHA=2\n");
  check("S3.1 B: liberar o .env não libera o .env.local da mesma pasta", /\.env\.local da pasta ~\/buscas/.test(barra(ev("Grep", { pattern: "SENHA", path: pb })) ?? ""));
  writeFileSync(join(home, ".iron", "porteiro", "liberados.json"), "[]");

  // ── Bloco C: .env no .gitignore ──
  check("S3.1 C: `echo .env >> .gitignore` e `echo \".env.local\" >> .gitignore` passam sem pergunta",
    (f = falhou(["echo .env >> .gitignore", 'echo ".env.local" >> .gitignore', "echo '.env*' >> .gitignore", 'printf ".env\\n" >> .gitignore', "echo .env > ./.gitignore"], (c) => sh(c) === null)) === "", f);
  check("S3.1 C (gate r1): as formas do dia a dia também passam sem pergunta (grep -q antes, && git status, 2>/dev/null, printf %s, tee -a, duas linhas)",
    (f = falhou(['grep -qxF ".env" .gitignore || echo ".env" >> .gitignore', 'echo ".env" >> .gitignore && git status', 'echo ".env" >> .gitignore 2>/dev/null', 'printf "%s\\n" .env >> .gitignore', 'echo ".env" | tee -a .gitignore', 'echo "" >> .gitignore && echo ".env" >> .gitignore'], (c) => sh(c) === null)) === "", f);
  check("S3.1 C: com `;`, `&&`, `|`, `$( )` ou outro destino a exceção cai e o .env pede",
    (f = falhou(["echo .env >> .gitignore; cat .env", "echo .env >> .gitignore && cat .env", "cat .env | tee -a .gitignore", "echo .env >> .gitignore $(cat .env)", "echo X=1 >> .env", "echo .env | xargs cat", "grep '' .env", 'grep "" .env'], (c) => ehEnv(sh(c)))) === "", f);
}
