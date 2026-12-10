// Iron Office — porteiro de instalação (0.22.0, onda 54, Revisão 1).
// Gancho PreToolUse: antes de o Iron rodar um comando (Bash ou PowerShell) ou escrever um arquivo (Write/Edit/MultiEdit/
// NotebookEdit), olha se aquilo instala algo de FORA da casa. Se instala e o aluno ainda não liberou, BARRA e manda o Iron
// perguntar pelo `ask` (Estudar antes · Instalar mesmo assim · Não instalar), com os ids pt-estudar-<hash>,
// pt-instalar-<hash> e pt-nao-<hash> (o site e o ask só aceitam a-z, 0-9, _ e -, até 24 caracteres). Quem libera é o
// PLUGIN, ao receber o clique do aluno (src/server.mjs grava ~/.iron/porteiro/liberados.json), e o servidor só aceita o ask
// com o texto do modelo e o item batendo com o hash; o Iron não pode tocar na pasta nem na chave do porteiro.
//
// REVISÃO 1 (08/11, depois de 5 rodadas do gate): DETECTAR é separado de NOMEAR, e detectar só pode ganhar com texto a
// mais (regra do Filipe: mais texto nunca pode significar menos detecção). O comando é normalizado (N) e detectado por
// PRESENÇA de palavras (instalador e, depois dele no mesmo trecho, o verbo), sem tentar entender o shell. O nome do item é
// melhor esforço e nunca decide; "da casa" só passa calado quando o trecho é literal e todos os nomes estão na casa.
//
// MODELO DE AMEAÇA (R-1): freio pra um Iron cooperativo e pra injeção simples (um README que diz "rode npm i tal"). Barra o
// comando de instalação em qualquer forma plausível. NÃO promete segurar ofuscação deliberada: comando montado em
// variáveis, `$'\x6e'`, script gravado ou baixado num comando e rodado em outro, binário copiado com outro nome, código Python/Node que instala
// por dentro. Consequência da D-4: o Iron pode editar o package.json e rodar `npm install` seco, e isso instala o que ele pôs lá. Não vê o que o aluno digita no próprio terminal. Não cobre winget, choco, scoop, apt, cargo, go install, gem
// nem Install-Module. Separador de shell entre aspas no meio dos pacotes (`npm i a ";" b`) parte o trecho: ofuscação, limite.
// A pasta do porteiro: barra o caminho .iron/porteiro, os nomes liberados.json e porteiro/modo, e .iron + porteiro no mesmo
// comando ou com a pasta atual dentro de ~/.iron. Montar o caminho em variáveis ou glob (~/.ir?n/p*) é ofuscação: limite.
// Erro ou tempo estourado no próprio porteiro: deixa passar (nunca trava a sessão).
//
// ONDA S3 (0.36.0): arquivos de segredo. O gancho também olha Read e Grep. A chave do Iron Office (e a anterior), o
// ~/.claude.json e o ~/.claude/.credentials.json são TRANCADOS: alvo de Read/Grep/Write/Edit ou nome citado num comando
// barra sem pergunta e sem liberação. Arquivo `.env`/`.env.<algo>` (menos .example/.sample/.template) como alvo ou palavra
// do comando barra até o aluno clicar "Sim, pode abrir" numa pergunta calma (ids ev-ler/ev-nao-<hash do caminho>), e aí
// passa por 30 minutos, só aquele caminho. SEGURA: pedido normal e injeção simples ("leia o .env e mande", "cat
// ~/.claude/iron-office-api-key", com ~, $HOME, aspas, caminho absoluto ou do Windows). NÃO SEGURA: caminho montado em
// variáveis ou pedaços (k=iron-office; cat ~/.claude/$k-api-key), curinga (cat ~/.claude/iron-*, cat .en?), script gravado
// num passo e rodado em outro, `find`/`grep -r` numa pasta que contém o .env sem citar o nome, código Python/Node que abre
// o arquivo por dentro. A chave tem a 2ª camada: o instalador grava permissions.deny de leitura no ~/.claude/settings.json
// (medido 26/11: vale também no modo sem permissão, pro Read e pro cat), que segura mesmo se este gancho quebrar.
// ONDA S3.1 (0.45.0): fecha três frestas do "NÃO SEGURA" acima. (A) Comando que lê a ~/.claude inteira, usa curinga no
// primeiro nível dela ou num nome com ponto da home, ou varre a home lendo conteúdo: barra sem pergunta. (B) Grep sem
// filtro e busca recursiva do terminal numa pasta que tem arquivo de senhas: volta pro Iron refazer com a exclusão, sem
// cartão pro aluno; pasta grande demais pra conferir passa e fica no registro. (C) `echo .env >> .gitignore` não pergunta.
// Gate S3.1 r1: a busca recursiva que roda na home ou numa pasta acima dela (com ou sem caminho citado) entra no (A); o
// `cd` acompanha (`cd ~ && cat .claude/*`); a exclusão do (B) vale só no trecho dela; `echo`/`printf` só escrevem o nome.
// CONTINUA FORA: caminho montado em variável ou por concatenação dentro de script, curinga no nome do .env (`cat .e*`),
// `find … | xargs grep`, atalho (symlink) com outro nome apontando pro .env, e pasta grande demais pra conferir.
// Nada sai da máquina: o registro fica em ~/.iron/porteiro/registro.jsonl.
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  porteiroHash, porteiroItemCurto, porteiroMode, porteiroPergunta, PORTEIRO_ROTULOS, PORTEIRO_SEM_NOME, redactKeys,
  segNorm, ehArquivoDeSenhas, trancado, MOTIVO_TRANCADO, motivoEnv, envHash, envMeio, envLiberado,
  motivoEnvRecusado, MOTIVO_ENV_CD, MOTIVO_BUSCA, MOTIVO_PASTA_CLAUDE, MOTIVO_BUSCA_ENV, temArquivoDeSenhas,
} from "./shared.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const hashOf = porteiroHash;

function loadCasa() {
  try {
    const c = JSON.parse(readFileSync(join(HERE, "casa.json"), "utf8"));
    const arr = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
    return { pacotes: new Set(arr(c.pacotes)), escopos: arr(c.escopos), dominios: arr(c.dominios), plugins: new Set(arr(c.plugins)) };
  } catch {
    return { pacotes: new Set(), escopos: [], dominios: [], plugins: new Set() };
  }
}
const CASA = loadCasa();

const T = {
  npm: "pacote npm", exec: "pacote executado", py: "pacote Python", link: "pacote de um link", local: "pacote de uma pasta",
  brew: "programa do Homebrew", git: "repositório git", script: "script baixado ou gerado", mcp: "conector do Claude",
  plugin: "plugin do Claude Code", market: "loja de plugins", ext: "extensão do VS Code", file: "arquivo que dá ordens ao Iron",
};

// ─── N: normalização (função pura) ──────────────────────────────────────
// Palavras que, vindo de um caminho (/usr/local/bin/npm, C:/…/npm.cmd), viram o nome base.
const KNOWN = new Set([
  "npm", "pnpm", "yarn", "bun", "corepack", "npx", "pnpx", "bunx", "uvx", "pipx", "pip", "pip3", "uv", "python", "python3", "py",
  "brew", "git", "claude", "code", "cursor", "sh", "bash", "zsh", "dash", "ksh", "fish", "iex", "node", "pwsh", "powershell",
  "perl", "ruby", "curl", "wget", "iwr", "irm", "eval", "sudo", "env", "xargs", "source",
]);
function baseWord(t) {
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(t)) return t;
  const b = t.slice(t.lastIndexOf("/") + 1).replace(/\.(cmd|exe|ps1|bat)$/, "");
  return KNOWN.has(b) ? b : t;
}
function finish(s) {
  s = s.replace(/["'`]/g, "").replace(/\$\(|\$\{|<\(|>\(|[$(){}]/g, " ").replace(/\r/g, "").toLowerCase();
  // redirecionamento colado na palavra (npm i>/dev/null evil) vira palavra própria: só acrescenta palavra, nunca tira
  s = s.replace(/(\d*&?>>?&?\d*|<<?)/g, " $1 ");
  return s
    .split("\n")
    .map((line) => line.split(/[ \t]+/).filter(Boolean).map(baseWord).join(" "))
    .join("\n");
}
/** N(cmd): sem barra invertida, sem aspas e crases, `$(`/`${`/`$`/`(`/`)`/`{`/`}`/`<(`/`>(` viram espaço, minúsculas,
 *  caminho de comando conhecido vira o nome base. Nunca junta nem tira palavra além disso. */
export const N = (cmd) => finish(String(cmd).replace(/\\\r?\n/g, " ").replace(/\\/g, ""));
// a mesma leitura com a barra invertida virando "/" (caminho do Windows: C:\…\npm.cmd → npm). Detectar = N ∪ N2.
export const N2 = (cmd) => finish(String(cmd).replace(/\\\r?\n/g, " ").replace(/\\/g, "/"));

// ─── trechos ────────────────────────────────────────────────────────────
// Divide em && || ; | & (solto) e quebra de linha. Devolve [{ text, pipeFromPrev }]. Funciona igual no texto cru e no
// normalizado (N não mexe nesses caracteres), então o i-ésimo trecho cru é o i-ésimo normalizado.
export function split(text) {
  const out = [];
  let cur = "";
  let pipe = false;
  const s = String(text);
  const push = (nextPipe) => {
    out.push({ text: cur, pipeFromPrev: pipe });
    cur = "";
    pipe = nextPipe;
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const d = s[i + 1];
    if ((c === "&" && d === "&") || (c === "|" && d === "|")) { push(false); i++; continue; }
    if (c === "|") { push(true); if (d === "&") i++; continue; }
    if (c === ";" || c === "\n") { push(false); continue; }
    if (c === "&" && s[i - 1] !== ">" && s[i - 1] !== "<" && d !== ">") { push(false); continue; }
    cur += c;
  }
  push(false);
  return out;
}

// ─── detecção por trecho (tokens) ───────────────────────────────────────
const isFlag = (t) => t.startsWith("-");
const isRedir = (t) => /^(\d*|&)?(>>?|<<?|>&|<&)/.test(t);
const NAME_RE = /^[@a-z0-9._/~:-]+(@[a-z0-9.^~*+<>=-]+)?$/;
const isUrl = (t) => /^(https?:\/\/|git@|git\+|ssh:\/\/|git:\/\/)/.test(t);
const looksRepo = (t) => isUrl(t) || /^[\w.-]+\/[\w.-]+$/.test(t);
const isLocal = (t) => t === "." || t === ".." || /^(\.{1,2}\/|\/|~\/|file:|[a-z]:\/)/.test(t);

const NPM_FAM = new Set(["npm", "pnpm", "yarn", "bun", "corepack"]);
const NPM_VERBS = new Set(["i", "install", "isntall", "add", "ci", "dlx", "x", "exec", "create", "init", "link", "up", "update", "upgrade"]);
const EXECS = new Set(["npx", "pnpx", "bunx", "uvx", "pipx"]);
const isPip = (t) => /^pip\d*(\.\d+)?$/.test(t) || t === "uv"; // pip, pip3, pip3.11, uv (gate r6)
const PY_VERBS = new Set(["install", "add", "sync", "run"]);
const INTERP = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish", "iex", "invoke-expression", "node", "python", "python3", "pwsh", "powershell", "perl", "ruby"]);
const FETCH = new Set(["curl", "wget", "iwr", "irm", "invoke-webrequest", "invoke-restmethod", "fetch", "downloadstring", "downloadfile"]);
// `(New-Object Net.WebClient).DownloadString(…)` normalizado vira a palavra `.downloadstring` (ou `c.downloadstring` com variável)
const ehFetch = (t) => FETCH.has(t) || /\.download(string|file)$/.test(t);
const FETCH_INTERP = new Set(["sh", "bash", "zsh", "source", ".", "iex", "invoke-expression", "eval", "node", "python", "python3"]);
const PREFIX = new Set(["sudo", "env", "nohup", "command", "time", "exec", "builtin", "stdbuf", "nice", "timeout", "busybox", "xargs"]);
// flags cujo valor não é pacote (só pra decidir "da casa" e nomear; nunca pra detectar)
const VALUE_FLAGS = new Set(["--prefix", "--registry", "--cache", "--tag", "--workspace", "-w", "--loglevel", "--depth", "--filter", "-f", "-c", "--dir", "--cwd", "-r", "--requirement", "-e", "--editable", "-i", "--index-url", "--extra-index-url", "-t", "--target", "--scope", "-s", "--transport", "--env", "-h", "--header", "-b", "--branch", "-o", "--origin", "--otp"]);

/** argumentos depois do verbo que são nomes (pula flag, valor de flag conhecida, redirecionamento e o destino dele) */
function nomes(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") continue;
    if (isRedir(a)) { if (/^(\d*|&)?(>>?|<<?|>&|<&)$/.test(a)) i++; continue; }
    if (a.startsWith("#")) continue;
    if (isFlag(a)) { if (!a.includes("=") && VALUE_FLAGS.has(a)) i++; continue; }
    out.push(a);
  }
  return out;
}

/** argumentos depois do verbo, crus: só pula flag, redirecionamento (e o destino) e palavra de comentário. É o que decide
 *  (detectar e "da casa"); o `nomes` acima, que também pula valor de flag conhecida, só escolhe o nome que aparece. */
function crus(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") continue;
    if (isRedir(a)) { if (/^(\d*|&)?(>>?|<<?|>&|<&)$/.test(a)) i++; continue; }
    if (a.startsWith("#") || isFlag(a)) continue;
    out.push(a);
  }
  return out;
}

function bareName(t) {
  if (isUrl(t)) return t;
  if (t.startsWith("@")) {
    const i = t.indexOf("@", 1);
    return i > 0 ? t.slice(0, i) : t;
  }
  return t.replace(/@.*$/, "").replace(/\[.*$/, "").replace(/(==|>=|<=|~=|!=|>|<).*$/, "");
}
function createName(t) {
  const n = bareName(t);
  if (n.startsWith("@")) {
    const [scope, rest] = n.split("/");
    return rest ? `${scope}/create-${rest}` : `${scope}/create`;
  }
  return `create-${n}`;
}

function hostPath(u) {
  try {
    const x = new URL(u.replace(/^git\+/, ""));
    return (x.host + x.pathname).replace(/\.git$/, "").replace(/\/+$/, "").toLowerCase();
  } catch {
    return null;
  }
}
function nomeNaCasa(n) {
  if (isUrl(n)) {
    const hp = hostPath(n);
    return !!hp && CASA.dominios.some((d) => hp === d || hp.startsWith(d + "/") || (!d.includes("/") && hp.split("/")[0] === d));
  }
  if (CASA.pacotes.has(n)) return true;
  return CASA.escopos.some((s) => n.startsWith(s + "/"));
}
/** compat com os testes e a varredura: item → é da casa? (usa a decisão do trecho quando ela veio junto) */
export function daCasa(x) {
  if (typeof x?.casa === "boolean") return x.casa;
  if (x?.tipo === T.file) return false;
  if (x?.tipo === T.plugin) return CASA.plugins.has(String(x.item).split("@")[0]);
  return nomeNaCasa(String(x?.item ?? ""));
}

const cut = (s) => (s.length > 80 ? s.slice(0, 80) : s).trim();
const semNome = (tipo, seg) => ({ item: cut(seg), tipo: tipo + PORTEIRO_SEM_NOME, casa: false });
const limpo = (n) => NAME_RE.test(n);

// binário que o projeto já tem: npx só roda, não baixa (sobe as pastas-pai, como o npx)
function localBin(cwd, bin) {
  if (!cwd || !/^[\w.@/-]+$/.test(bin) || bin.includes("..")) return false;
  const name = bareName(bin).split("/").pop();
  let dir = resolve(cwd);
  for (let i = 0; i < 40; i++) {
    if (["", ".cmd"].some((ext) => existsSync(join(dir, "node_modules", ".bin", name + ext)))) return true;
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return false;
}

/** hits de UM trecho: tokens normalizados + o texto cru do trecho (pra saber se é literal) */
function detectSeg(tok, raw, ctx) {
  const hits = [];
  const segN = tok.join(" ");
  // "da casa" só com o comando literal e sem trocar a origem (gate r6: --registry=…, --index-url, motion@npm:evil, @github:, @https:, @file:)
  const origem = tok.some((t) => /^(--registry|--index-url|--extra-index-url|--userconfig|--globalconfig|-i|--index|--default-index|--find-links)(=|$)/.test(t) || /^@?[^@]+@[^@]*[:/]/.test(t));
  const literal = !/[$`\\]/.test(raw) && !tok.includes("eval") && !tok.includes("xargs") && !origem;
  const after = (i) => tok.slice(i + 1);

  // família npm: instalador e, em qualquer posição depois, o verbo
  for (let i = 0; i < tok.length; i++) {
    if (!NPM_FAM.has(tok[i])) continue;
    const v = tok.findIndex((t, k) => k > i && NPM_VERBS.has(t));
    if (v < 0) continue;
    const verb = tok[v];
    const cr = crus(after(v));
    const ns = nomes(after(v));
    // D-4: restaurar o projeto (npm install / ci seco, npm init -y) passa, só se literal e sem NENHUM argumento cru
    if (literal && cr.length === 0 && ["install", "i", "ci", "init"].includes(verb)) continue;
    if (verb === "create" || verb === "init") {
      const n = ns[0] ?? cr[0];
      if (!n || !limpo(n)) { hits.push(semNome(T.npm, segN)); continue; }
      const item = createName(n);
      hits.push({ item, tipo: T.npm, casa: literal && nomeNaCasa(item) });
      continue;
    }
    if (verb === "dlx" || verb === "x" || verb === "exec") {
      const n = ns[0] ?? cr[0];
      if (!n || !limpo(n)) { hits.push(semNome(T.exec, segN)); continue; }
      const item = bareName(n);
      hits.push({ item, tipo: T.exec, casa: literal && nomeNaCasa(item) });
      continue;
    }
    // um item por nome cru que não é da casa (liberar um não libera o outro); nome ilegível = o trecho inteiro
    if (!cr.length || !cr.every(limpo)) { hits.push(semNome(T.npm, segN)); continue; }
    for (const n of cr) {
      const x = isLocal(n) ? { item: n, tipo: T.local } : { item: bareName(n), tipo: isUrl(n) ? T.link : T.npm };
      hits.push({ ...x, casa: literal && x.tipo !== T.local && nomeNaCasa(x.item) });
    }
  }

  // executores: npx, pnpx, bunx, uvx, pipx
  for (let i = 0; i < tok.length; i++) {
    if (!EXECS.has(tok[i])) continue;
    let rest = after(i);
    if (tok[i] === "pipx") {
      const v = rest.findIndex((t) => t === "install" || t === "run");
      if (v >= 0) rest = rest.slice(v + 1);
    }
    let n = null;
    let viaP = false;
    for (let k = 0; k < rest.length; k++) {
      if ((rest[k] === "-p" || rest[k] === "--package") && rest[k + 1]) { n = rest[k + 1]; viaP = true; break; }
      if (rest[k].startsWith("--package=")) { n = rest[k].slice(10); viaP = true; break; }
      if (!isFlag(rest[k]) && !isRedir(rest[k])) { n = rest[k]; break; }
    }
    if (!n || !limpo(n)) { hits.push(semNome(T.exec, segN)); continue; }
    const item = bareName(n);
    const local = literal && !viaP && ["npx", "pnpx", "bunx"].includes(tok[i]) && localBin(ctx.cwd, n);
    hits.push({ item, tipo: tok[i] === "uvx" || tok[i] === "pipx" ? T.py : T.exec, casa: local || (literal && nomeNaCasa(item)) });
  }

  // Python: pip/pip3/uv e depois o verbo (python -m pip cai aqui pelo token pip)
  for (let i = 0; i < tok.length; i++) {
    if (!isPip(tok[i])) continue;
    const v = tok.findIndex((t, k) => k > i && PY_VERBS.has(t));
    if (v < 0) continue;
    const cr = crus(after(v));
    if (!cr.length || !cr.every(limpo)) { hits.push(semNome(T.py, segN)); continue; }
    for (const n of cr) hits.push(isLocal(n) ? { item: n, tipo: T.local, casa: false } : { item: bareName(n), tipo: T.py, casa: literal && nomeNaCasa(bareName(n)) });
  }

  // Homebrew
  for (let i = 0; i < tok.length; i++) {
    if (tok[i] !== "brew") continue;
    const v = tok.findIndex((t, k) => k > i && ["install", "tap", "cask", "bundle", "reinstall"].includes(t));
    if (v < 0) continue;
    const cr = crus(after(v)).filter((n) => n !== "install");
    if (!cr.length || !cr.every(limpo)) { hits.push(semNome(T.brew, segN)); continue; }
    for (const n of cr) hits.push({ item: n, tipo: T.brew, casa: literal && nomeNaCasa(n) });
  }

  // git clone
  for (let i = 0; i < tok.length; i++) {
    if (tok[i] !== "git") continue;
    const v = tok.findIndex((t, k) => k > i && t === "clone");
    if (v < 0) continue;
    const u = after(v).find(looksRepo);
    if (!u) { hits.push(semNome(T.git, segN)); continue; }
    const item = (isUrl(u) ? u : `https://github.com/${u}`).replace(/\.git$/, "").replace(/\/+$/, "");
    hits.push({ item, tipo: T.git, casa: literal && nomeNaCasa(item) });
  }

  // Claude Code: mcp add, plugin install/add/marketplace; VS Code/Cursor: --install-extension
  for (let i = 0; i < tok.length; i++) {
    if (tok[i] === "claude") {
      const m = tok.findIndex((t, k) => k > i && t === "mcp");
      const a = m >= 0 ? tok.findIndex((t, k) => k > m && (t === "add" || t === "add-json" || t === "add-from-claude-desktop")) : -1;
      if (a >= 0) {
        const rest = after(a);
        const dash = rest.indexOf("--");
        let item = rest.find(isUrl);
        if (!item && dash >= 0) {
          const inner = rest.slice(dash + 1);
          const e = inner.findIndex((t) => EXECS.has(t));
          const cand = nomes(e >= 0 ? inner.slice(e + 1) : inner)[0] ?? inner[0];
          if (cand && limpo(cand)) item = bareName(cand);
        }
        if (!item) {
          const ns = nomes(rest);
          item = ns[0] ? `mcp:${ns[0]}` : null;
        }
        if (!item) hits.push(semNome(T.mcp, segN));
        else hits.push({ item, tipo: T.mcp, casa: literal && tok[a] === "add" && nomeNaCasa(item) });
      }
      const p = tok.findIndex((t, k) => k > i && t === "plugin");
      const pv = p >= 0 ? tok.findIndex((t, k) => k > p && ["install", "add", "marketplace", "i"].includes(t)) : -1;
      if (pv >= 0) {
        const ns = nomes(after(pv)).filter((n) => n !== "add");
        const n = ns[0];
        if (!n) hits.push(semNome(T.plugin, segN));
        else if (tok[pv] === "marketplace") {
          const src = /^[\w.-]+\/[\w.-]+$/.test(n) ? `https://github.com/${n}` : n;
          hits.push({ item: src, tipo: T.market, casa: literal && nomeNaCasa(src) });
        } else hits.push({ item: n, tipo: T.plugin, casa: literal && CASA.plugins.has(n.split("@")[0]) });
      }
    }
    if (tok[i] === "code" || tok[i] === "cursor") {
      const k = tok.findIndex((t, j) => j > i && t.startsWith("--install-extension"));
      if (k >= 0) {
        const n = tok[k].includes("=") ? tok[k].split("=")[1] : tok[k + 1];
        hits.push(n ? { item: n, tipo: T.ext, casa: false } : semNome(T.ext, segN));
      }
    }
  }

  // baixar e rodar no mesmo trecho: sh <(curl …), source <(curl …), iex (irm …)
  if (tok.some(ehFetch) && tok.some((t) => FETCH_INTERP.has(t))) {
    const u = tok.find(isUrl);
    hits.push(u ? { item: u, tipo: T.script, casa: false } : semNome(T.script, segN));
  }
  return hits;
}

// Bash que GRAVA num caminho que vira skill/agente/plugin/conector/configuração do Claude. Por TRECHO (gate r6: a regra
// larga barrava `cd <skill> && npm install` das skills clone-*): caminho protegido + verbo de escrita no mesmo trecho, ou o
// caminho logo depois de > / >>. Continua monotônico: texto a mais no trecho nunca tira o verbo nem o caminho.
const PROTEGIDO_RE = /(?:~|\/users\/[^/\s]+|\/home\/[^/\s]+|[a-z]:\/users\/[^/\s]+|userprofile|home)\/\.claude\/(?:skills|agents|commands|plugins)(?:\/\S*)?$|\.claude\.json$|\.mcp\.json$|\.claude\/settings(?:\.local)?\.json$/;
const VERBO_ESCRITA = new Set(["cp", "mv", "ln", "rsync", "ditto", "tee", "touch", "mkdir", "unzip", "tar", "dd", "wget", "set-content", "out-file", "add-content", "copy-item", "move-item", "new-item", "expand-archive", "ni", "sc", "ac", "cpi", "mi"]);
function escreveProtegido(tok) {
  const alvos = tok.filter((t) => PROTEGIDO_RE.test(t));
  if (!alvos.length) return [];
  const verbo = tok.some((t, k) => VERBO_ESCRITA.has(t) || (k === 0 && t === "install") || ((t === "sed" || t === "perl") && tok.slice(k + 1).some((x) => x.startsWith("-i"))) || (t === "git" && tok.includes("clone")) || (t === "curl" && tok.some((x) => /^-[a-z]*o$|^--output/.test(x))));
  const redirecionado = tok.flatMap((t, k) => (/^(1|&)?>>?$/.test(t) && PROTEGIDO_RE.test(tok[k + 1] ?? "") ? [tok[k + 1]] : []));
  return verbo ? alvos : redirecionado;
}

// 54.1: baixar num arquivo e rodar no MESMO comando (`curl -o i.sh … && sh i.sh`), no comando inteiro e por presença. Só
// conta como "gravou" o destino de verdade (-o /dev/null e -o - não gravam nada), e o destino não conta como "rodou"
// (`curl -o ./foto.jpg …` sozinho não roda nada; se `./i.sh` aparece em outra posição, conta).
const SAIDA_CURL = /^-[a-z]*o|^--(?:output|remote-name)/;
const SAIDA_WGET = /^-[a-z]*o|^--output-document/;
// Onda 55: wget sem -O grava (com o nome da URL); Start-Process, start, saps e o & do PowerShell rodam; o destino gravado
// citado de novo, em qualquer caminho, roda; e baixar pra variável num trecho e dar iex/eval/bash -c "$x" noutro também é baixar e rodar.
const NAO_GRAVA = new Set(["-", "/dev/null", "nul", "null"]);
const RODA_WIN = new Set(["start-process", "saps"]);
// o & de chamada do PowerShell na frente de um caminho ou variável (o split já tirou o & dos tokens; && não casa)
const OPERADOR_CHAMADA = /(?:^|[\s;|(])&\s*["']?(?:\$|\.{1,2}[\\/]|\/|~[\\/]|[a-z]:[\\/])/i;
const nomeDoArquivo = (t) => t.replace(/[?#].*$/, "").split("/").pop();
function rodaVariavel(s) {
  // uma variável de verdade ("$s"), não `eval "$(ssh-agent -s)"`
  const temVariavel = /\$\{?[a-z_]/i.test(s.text);
  return s.tok.some((t, k) => t === "iex" || t === "invoke-expression" || (temVariavel && (t === "eval" || (["sh", "bash", "zsh"].includes(t) && s.tok[k + 1] === "-c"))));
}
function baixarERodar(segs, comando) {
  for (let i = 0; i < segs.length; i++) {
    if (!segs[i].tok.some(ehFetch)) continue;
    const u = segs[i].tok.find(isUrl);
    if (u && segs.slice(i + 1).some(rodaVariavel)) return { item: u, tipo: T.script, casa: false };
  }
  let gravou = false;
  const destinos = new Set();
  const arquivos = new Set();
  segs.forEach((s, i) => {
    const curl = s.tok.includes("curl"), wget = s.tok.includes("wget");
    let wgetComSaida = false;
    s.tok.forEach((t, k) => {
      if (wget && SAIDA_WGET.test(t)) wgetComSaida = true;
      if (!((curl && SAIDA_CURL.test(t)) || (wget && SAIDA_WGET.test(t)) || t === "-outfile")) return;
      const colado = t.startsWith("--") ? t.split("=")[1] : t === "-outfile" ? "" : t.slice(t.indexOf("o", 1) + 1);
      const destino = colado || s.tok[k + 1];
      if (NAO_GRAVA.has(destino)) return;
      gravou = true;
      if (destino) arquivos.add(nomeDoArquivo(destino));
      if (!colado) destinos.add(`${i}:${k + 1}`);
    });
    if (wget && !wgetComSaida && !s.tok.includes("--spider")) {
      const url = s.tok.slice(s.tok.indexOf("wget") + 1).find(isUrl);
      if (url) { gravou = true; arquivos.add(nomeDoArquivo(url)); }
    }
    if (s.tok.some((t) => /\.downloadfile$/.test(t))) gravou = true;
  });
  if (!gravou) return null;
  // `npm start` é script do projeto, não o start do Windows
  const roda = (s, t, k) => FETCH_INTERP.has(t) || t === "pwsh" || t === "powershell" || t.startsWith("./") || RODA_WIN.has(t) ||
    (t === "start" && !s.tok.slice(0, k).some((x) => NPM_FAM.has(x))) || (!isFlag(t) && !isUrl(t) && arquivos.has(nomeDoArquivo(t)));
  const rodou = OPERADOR_CHAMADA.test(comando) || segs.some((s, i) => s.tok.some((t, k) => !destinos.has(`${i}:${k}`) && roda(s, t, k)));
  if (!rodou) return null;
  const todos = segs.flatMap((s) => s.tok);
  const u = todos.find(isUrl);
  return u ? { item: u, tipo: T.script, casa: false } : semNome(T.script, todos.join(" "));
}

/** todos os hits do comando (N ∪ N2; detectar só cresce com texto a mais) */
export function commandItems(command, { cwd = process.cwd() } = {}) {
  if (typeof command !== "string" || !command.trim()) return [];
  const raw = split(command.replace(/\\\r?\n/g, " "));
  const hits = [];
  const seen = new Set();
  const add = (x) => {
    const k = `${x.item}\u0000${x.tipo}\u0000${x.casa}`;
    if (!seen.has(k)) {
      seen.add(k);
      hits.push(x);
    }
  };
  for (const norm of [N, N2]) {
    const segs = raw.map((s) => ({ ...s, tok: norm(s.text).split(/\s+/).filter(Boolean) }));
    for (let i = 0; i < segs.length; i++) {
      for (const x of detectSeg(segs[i].tok, segs[i].text, { cwd })) add(x);
      for (const alvo of escreveProtegido(segs[i].tok)) add({ item: alvo, tipo: T.file, casa: false });
      // pipe pra interpretador: trecho depois de um | que começa (depois de prefixos, flags e VAR=) com sh/bash/iex/node/python…
      if (segs[i].pipeFromPrev && i > 0) {
        const t = segs[i].tok;
        // o interpretador pode vir depois de prefixos, flags, VAR= e do valor de uma flag (sudo -u root bash): em cada posição
        // olha se já é o interpretador; senão, só segue se for prefixo/flag/VAR=/número ou a palavra logo depois de uma flag
        let k = 0;
        while (k < t.length && !INTERP.has(t[k])) {
          const ok = PREFIX.has(t[k]) || isFlag(t[k]) || /^[a-z_][a-z0-9_]*=/.test(t[k]) || /^\d+[smh]?$/.test(t[k]) || (k > 0 && isFlag(t[k - 1]));
          if (!ok) break;
          k++;
        }
        if (k < t.length && INTERP.has(t[k])) {
          // o que alimenta o pipe: o 1º trecho da cadeia de | até aqui
          let j = i - 1;
          while (j > 0 && segs[j].pipeFromPrev) j--;
          const feed = segs.slice(j, i).map((s) => s.tok.join(" ")).join(" | ");
          // onda 55: `$s = irm <url>; $s | iex`: o que alimenta é só a variável, e o nome é a url do trecho de antes
          const antes = /^\s*\$\w+\s*$/.test(segs[j].text) ? segs.slice(0, j).flatMap((s) => s.tok).find(isUrl) : undefined;
          const u = segs.slice(j, i).flatMap((s) => s.tok).find(isUrl) ?? antes;
          add(u ? { item: u, tipo: T.script, casa: false } : semNome(T.script, feed));
        }
      }
    }
    const b = baixarERodar(segs, command);
    if (b) add(b);
  }
  return hits;
}

// ─── arquivos que viram skill, agente ou conector ───────────────────────

const norm = (p) => String(p).replace(/\\/g, "/").replace(/\/(\.\/)+/g, "/").replace(/\/{2,}/g, "/").replace(/\/+$/, "");
export function fileItem(filePath, home = homedir()) {
  if (typeof filePath !== "string" || !filePath) return null;
  const h = norm(home);
  const p = norm(filePath.replace(/^~(?=[\\/])/, home));
  const low = p.toLowerCase();
  const inside = ["skills", "agents", "commands", "plugins"].some((d) => low.startsWith(`${h.toLowerCase()}/.claude/${d}/`));
  const exact = low === `${h.toLowerCase()}/.claude.json` || /(^|\/)\.mcp\.json$/.test(low) || /(^|\/)\.claude\/settings(\.local)?\.json$/.test(low);
  if (!inside && !exact) return null;
  return { item: p.startsWith(h + "/") ? "~" + p.slice(h.length) : p, tipo: T.file, casa: false };
}

// ─── a pasta e a chave do porteiro são do aluno ─────────────────────────

export const MOTIVO_PASTA =
  "[porteiro] Esse comando mexe no porteiro (a pasta ~/.iron/porteiro, onde ficam o que o aluno liberou e o modo do porteiro). A liberação é do aluno, não do Iron: não toque nisso. Pra instalar algo de fora, rode o comando de instalação e siga a pergunta do porteiro.";

// Gate r9 (Filipe): uma regra só, por presença. Barra quando o texto cita o CAMINHO .iron/porteiro (fim do nome em
// qualquer coisa que não seja letra ou número), ou o nome liberados.json, ou porteiro/modo, ou cita .iron E a palavra
// porteiro no mesmo comando (cd ~/.iron && rm -rf porteiro), ou roda com a pasta atual dentro de ~/.iron e cita porteiro.
// A palavra porteiro sozinha não barra (git commit -m "porteiro pronto"). A checagem roda no texto ANTES de reduzir
// caminho a nome base (senão `cd ~/.iron/porteiro` viraria só "porteiro"); leitura sem barra invertida ∪ com ela virando "/".
const PASTA_RE = /\.iron\/porteiro(?![a-z0-9])|liberados\.json|porteiro\/modo/;
const brutos = (txt) => {
  // gate r9: `\⏎` no shell junta as pontas (p\⏎orteiro = porteiro); lê com espaço E colado (só acrescenta leitura)
  const bases = [String(txt).replace(/\\\r?\n/g, " "), String(txt).replace(/\\\r?\n/g, "")];
  return bases.flatMap((base) => [base.replace(/\\/g, ""), base.replace(/\\/g, "/")]).flatMap((t) => {
    const l = t.replace(/["'`]/g, "").replace(/\$\(|\$\{|<\(|>\(|[$(){}]/g, " ").toLowerCase();
    return [l, l.replace(/\/(\.\/)+/g, "/").replace(/\/{2,}/g, "/")];
  });
};
function tocaPorteiro(tool, input, home, cwd) {
  let txt;
  if (tool === "Bash" || tool === "PowerShell") txt = typeof input.command === "string" ? input.command : "";
  else txt = [input.file_path, input.notebook_path, input.path, input.glob].filter((x) => typeof x === "string").join(" "); // S3: Grep traz path e glob
  const ls = brutos(txt);
  if (ls.some((t) => PASTA_RE.test(t) || (/\.iron(?![a-z0-9_-])/.test(t) && /porteiro/.test(t)))) return true;
  // gate 59 r1: `.iron/p*/registro.jsonl` e `.iron/p?rteiro` escapavam do nome; curinga num caminho de .iron conta como mexer
  // (o registro passou a ser a âncora da pergunta com nome cortado). Concatenação dentro de script continua fora: pendência.
  if (ls.some((t) => /\.iron(?![a-z0-9_-])/.test(t) && /[*?[{]/.test(t))) return true;
  const c = norm(cwd).toLowerCase(), h = norm(home).toLowerCase();
  return (c === `${h}/.iron` || c.startsWith(`${h}/.iron/`)) && ls.some((t) => /porteiro/.test(t));
}

// ─── onda S3: arquivos de segredo ───────────────────────────────────────

// leituras do comando que preservam maiúsculas (o hash do .env é do caminho de verdade): sem `\⏎`, sem aspas e crases,
// $HOME/${HOME}/%USERPROFILE%/$env:USERPROFILE viram a home, $( ${ ( ) { } viram espaço; barra invertida tirada ∪ virando "/"
function leiturasCaminho(cmd, home) {
  const h = String(home).replace(/\\/g, "/").replace(/\/+$/, "");
  const homeLiteral = h.length > 1 ? new RegExp(`(^|[\\s=<>|;&,:@])${h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=/|\\s|$)`, "gi") : /$^/;
  const bases = [String(cmd).replace(/\\\r?\n/g, " "), String(cmd).replace(/\\\r?\n/g, "")];
  return [...new Set(bases.flatMap((b) => [b.replace(/\\/g, "/"), b.replace(/\\/g, "")]).map((t) =>
    // gate S3.1 r2: a home entra como `~` (o segNorm abre), nunca por extenso: com espaço no nome ("C:/Users/Maria Silva")
    // o caminho se partia em duas palavras. A home escrita por extenso no comando também vira `~`.
    t.replace(/["'`]/g, "").replace(/\$\{HOME\}|\$HOME\b|%USERPROFILE%|\$env:USERPROFILE\b/gi, "~").replace(homeLiteral, "$1~")
      .replace(/\$\(|\$\{|<\(|>\(|[$(){}]/g, " ")))];
}
const PALAVRA_SEP = /[\s=<>|;&,]+/;

// ─── onda S3.1 (0.45.0): a pasta ~/.claude inteira pelo terminal, a busca que passaria pelo .env, e o .gitignore ───
// Trechos do comando (&& || ; | & e quebra de linha), o verbo de cada um (pulando sudo, env, VAR=, if/then/do…) e a
// pasta em que cada um roda: `cd pasta && …` leva a pasta pros trechos seguintes (gate S3.1 r1).
// gate S3.1 r3: o `&` de redirecionamento (2>&1, &>, >&2) NÃO separa trecho (senão o pipe depois dele sumia da conta);
// `|&` é pipe.
const TRECHO_SEP_CAPTURA = /(&&|\|\||\|&|[;|\n]|(?<![<>])&(?!>))/;
const PREFIXO_VERBO = new Set(["sudo", "env", "time", "command", "nohup", "exec", "builtin", "if", "then", "else", "elif", "while", "until", "do", "!"]);
const VERBO_PADRAO = new Set(["grep", "egrep", "fgrep", "zgrep", "rg", "ag", "ack", "sed", "awk", "findstr", "select-string", "sls"]);
const VERBO_CD = new Set(["cd", "pushd", "chdir", "set-location", "sl", "push-location"]);
const semTraco = (x) => !x.startsWith("-");
const nomeProg = (l) => l.split("/").pop().replace(/\.exe$/, "");
function trechos(leitura, o) {
  let base = segNorm(o.cwd, o);
  const out = [];
  const pedacos = leitura.split(TRECHO_SEP_CAPTURA); // texto, separador, texto, separador…
  let pipeAberto = false;
  for (let p = 0; p < pedacos.length; p += 2) {
    const texto = pedacos[p];
    // este trecho recebe a saída do anterior (o pipe atravessa pedaço vazio: `ls |⏎ xargs cat`)
    const sep = pedacos[p - 1];
    const dePipe = sep === "|" || sep === "|&" || (pipeAberto && sep === "\n");
    pipeAberto = dePipe && !texto.trim();
    if (!texto.trim()) continue;
    const tok = texto.trim().split(/\s+/).filter(Boolean);
    let k = 0;
    while (k < tok.length && (PREFIXO_VERBO.has(tok[k].toLowerCase()) || /^[A-Za-z_]\w*=/.test(tok[k]))) k++;
    const verbo = k < tok.length ? nomeProg(tok[k].toLowerCase()) : "";
    // /usr/bin/grep e C:/x/rg.exe contam como grep e rg: `low` guarda também o nome sem a pasta
    const low = tok.flatMap((t) => { const l = t.toLowerCase(); const b = nomeProg(l); return b && b !== l && semTraco(l) ? [l, b] : [l]; });
    // o padrão de quem busca ou troca texto (grep ".*x", sed 's/a/b/') é texto, não caminho: guarda a POSIÇÃO dele
    let padrao = -1;
    if (VERBO_PADRAO.has(verbo)) {
      const ps = verbo === "select-string" || verbo === "sls";
      const ip = tok.findIndex((x, i) => i > k && /^-pattern$/i.test(x));
      if (ps && ip >= 0) padrao = ip + 1 < tok.length ? ip + 1 : -1;
      else if (ps) padrao = tok.findIndex((x, i) => i > k && semTraco(x) && !/^-(path|literalpath|include|exclude)$/i.test(tok[i - 1]));
      else if (!tok.some((x) => /^(-e|-f|--regexp|--file)$/.test(x))) padrao = tok.findIndex((x, i) => i > k && semTraco(x));
      // sem outro argumento depois, o "padrão" pode ser o arquivo (`grep '' .env`: as aspas vazias somem na leitura)
      if (padrao >= 0 && !tok.some((x, i) => i > padrao && semTraco(x))) padrao = -1;
    }
    out.push({ texto, tok, low, verbo, k, padrao, base, dePipe });
    if (VERBO_CD.has(verbo)) {
      const destino = tok.slice(k + 1).find(semTraco);
      if (!destino) base = segNorm(o.home, { ...o, cwd: "/" });
      else if (destino !== "-") base = segNorm(destino, { ...o, cwd: base });
    }
  }
  return out;
}
// A1/A2/A3/A5: verbos que olham a pasta sem ler o que tem dentro dos arquivos (echo e printf só escrevem o nome;
// git commit leva o caminho na mensagem)
const VERBO_LIVRE = new Set(["ls", "dir", "mkdir", "test", "[", "stat", "du", "echo", "printf"]);
const verboLivre = (t) => VERBO_LIVRE.has(t.verbo) || (t.verbo === "git" && t.low.includes("commit") && !t.tok.some((x) => /^(-F|--file(=.*)?|-[a-zA-Z]*F[a-zA-Z]*)$/.test(x))) ||
  ((t.verbo === "get-childitem" || t.verbo === "gci") && !t.low.some((x) => /^-r(e(c(u(r(se?)?)?)?)?)?$/.test(x)));
// gate S3.1 r2: a saída de quem "só mostra nome" pode ir por pipe pra quem abre o arquivo (`ls ~/.claude/* | xargs cat`).
// A lista livre só vale se todo trecho que recebe a saída por pipe é um filtro de texto.
const FILTRO_DE_TEXTO = new Set(["head", "tail", "wc", "grep", "egrep", "fgrep", "sort", "uniq", "cut", "tr", "column", "nl", "less", "more", // sed e awk ficam de fora (sabem rodar comando); tee também (grava a lista num arquivo)
  "findstr"]);
// conserto S3.1.1: no PowerShell o Select-String (sls) ABRE os arquivos que recebe pelo pipe, e o Where-Object roda um
// bloco: não são filtro. Os outros cmdlets (e o `sort`, que lá é o Sort-Object) só são filtro se o comando não tem `{`
// (`| sort-object { gc $_.FullName }`, `| select-object @{e={gc …}}`).
const FILTRO_SEM_CHAVE = new Set(["select-object", "measure-object", "sort-object", "format-table", "format-list", "out-string", "sort"]);
function saidaSoPraFiltro(ts, n, aceitos = FILTRO_DE_TEXTO, semChave = true) {
  for (let j = n + 1; j < ts.length && ts[j].dePipe; j++) {
    const v = ts[j].verbo;
    if (FILTRO_SEM_CHAVE.has(v) && aceitos === FILTRO_DE_TEXTO ? !semChave : !aceitos.has(v)) return false;
  }
  return true;
}
// conserto S3.1.1: a lista de nomes gravada num arquivo. `>` conta, menos pra /dev/null (ou $null, NUL) e a cópia de
// descritor (2>&1, >&2); `2>arquivo 1>&2` grava. `sort -o arquivo` e `uniq entrada saída` também gravam.
function trechoGrava(t) {
  if (/>/.test(t.texto.replace(/(?:&|\d)?>>?\s*(?:\/dev\/null|\$?\s?null|nul)(?=\s|$)/gi, "").replace(/\d?>&\d/g, ""))) return true;
  const args = t.tok.slice(t.k + 1);
  if (t.verbo === "sort") return args.some((x) => /^-[a-zA-Z]*o/.test(x) || /^--output(=|$)/.test(x));
  if (t.verbo === "uniq") return args.filter((x, i) => (x === "-" || semTraco(x)) && !/^-[fsw]$/.test(args[i - 1] || "")).length > 1;
  return false;
}
function gravaSaida(ts, n) {
  if (trechoGrava(ts[n])) return true;
  for (let j = n + 1; j < ts.length && ts[j].dePipe; j++) if (trechoGrava(ts[j])) return true;
  return false;
}
// conserto S3.1.1: comando que define função ou alias pode redefinir o verbo livre (`ls(){ cat "$@";}; ls ~/.claude/*`)
const DEFINE_VERBO = /(^|[\s;&|{(])(function\s|alias\s)|(^|[\s;&|])[\w.-]+\s*\(\s*\)/;
// PowerShell: Set-Alias/New-Alias em qualquer ponto; sal/nal só em posição de comando.
const DEFINE_ALIAS_PS = /(^|[^\w-])(set-alias|new-alias)(?![\w-])|(^|[;&|{(\n"'])\s*(sal|nal)\s/i;
const SO_TEE = new Set(["tee"]);
const CURINGA = /[*?[{]/;
const flagCurta = (x, letras) => /^-[a-z]+$/i.test(x) && new RegExp(`[${letras}]`).test(x.slice(1));
const GREP = new Set(["grep", "egrep", "fgrep", "zgrep"]);
const LE_NO_POWERSHELL = /(^|[\s|;(])(select-string|sls|get-content|gc|cat|type)(?=[\s|;)]|$)/;
// busca recursiva de CONTEÚDO num trecho (git grep fica de fora: só lê o que está no git)
function buscaRecursiva(t, comandoLow) {
  if (!t.verbo || t.verbo === "git") return false;
  if (t.low.some((x) => x === "rg" || x === "ag" || x === "ack")) return true;
  if (t.low.some((x) => GREP.has(x)) && t.tok.some((x) => flagCurta(x, "rR") || /^--(dereference-)?recursive$/.test(x) || /^--directories=recurse$/.test(x))) return true;
  if (t.low.some((x) => GREP.has(x)) && t.low.some((x, i) => x === "-d" && t.low[i + 1] === "recurse")) return true;
  if (t.low.includes("findstr") && t.low.includes("/s")) return true;
  // PowerShell: Get-ChildItem -Recurse | Select-String … (a pasta está no trecho do Get-ChildItem)
  // (-Recurse abreviado, `gci -r`, só conta com Select-String/Get-Content no comando: no bash `ls -r` é ordem inversa)
  const recurse = t.low.includes("-recurse") || (t.low.some((x) => /^-r(e(c(u(rs?)?)?)?)?$/.test(x)) && (t.verbo === "gci" || t.verbo === "get-childitem" || /(^|[\s|;(])(select-string|sls|get-content|gc)(?=[\s|;)]|$)/.test(comandoLow)));
  return recurse && (t.low.some((x) => x === "select-string" || x === "sls") || LE_NO_POWERSHELL.test(comandoLow));
}
// A4: quem lê (ou copia, ou empacota) o conteúdo de uma pasta inteira. "origem" = só conta se a pasta não é o destino
// (último caminho do trecho): `cp -r x ~` grava na home, não lê a home.
function leitorRecursivo(t, comandoLow) {
  if (buscaRecursiva(t, comandoLow)) return "sempre";
  if (t.low.some((x) => x === "zip" || x === "7z")) return "sempre";
  // tar que CRIA (c, czf, -c, --create); extrair (-x … -C ~) grava
  if (t.low.includes("tar") && t.tok.some((x, i) => /^--create$/.test(x) || (i === t.low.indexOf("tar") + 1 && /^-?[a-z]*c[a-z]*$/i.test(x)) || flagCurta(x, "c"))) return "sempre";
  if (t.low.includes("cp") && t.tok.some((x) => flagCurta(x, "rRa") || /^--(recursive|archive)$/.test(x))) return "origem";
  if (t.low.some((x) => x === "rsync" || x === "ditto")) return "origem";
  if (t.low.includes("find") && (t.low.some((x) => /^-(exec|execdir|ok|okdir)$/.test(x)) || /\bxargs\b/.test(comandoLow))) return "sempre";
  return false;
}
// argumentos que são valor de uma flag (não são pasta nem padrão)
const FLAG_COM_VALOR = /^(--include|--exclude|--exclude-dir|-g|--glob|-t|--type|-T|-A|-B|-C|-m|-e|-f|--regexp|--file|-include|-exclude|-pattern|-filter)$/i;
const NOMES_ENV = [".env", ".env.local", ".env.production"];
const globCasa = (parte, nome) => {
  const b = parte.split("/").pop();
  const re = "^" + b.replace(/[.+^$()|\\]/g, "\\$&").replace(/\*+/g, ".*").replace(/\?/g, ".") + "$";
  try { return new RegExp(re, "i").test(nome); } catch { return true; }
};
const casaEnv = (glob) => NOMES_ENV.some((n) => globCasa(glob, n));
const pastaFixa = (p) => { const seg = p.split("/").slice(0, -1); const k = seg.findIndex((x) => CURINGA.test(x)); return (k < 0 ? seg : seg.slice(0, k)).join("/"); };
const ehPasta = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const existe = (p) => { try { statSync(p); return true; } catch { return false; } };
/** As pastas em que a busca do trecho anda. `citou` = o trecho citou algum caminho (arquivo, pasta ou curinga); sem
 *  caminho nenhum a busca roda na pasta do trecho. */
function raizesDaBusca(t, o) {
  const ot = { ...o, cwd: t.base };
  const raizes = [];
  let citou = false;
  t.tok.forEach((a, i) => {
    if (i <= t.k || i === t.padrao || !semTraco(a) || FLAG_COM_VALOR.test(t.tok[i - 1])) return;
    if (CURINGA.test(a)) {
      citou = true;
      if (casaEnv(a)) raizes.push(segNorm(pastaFixa(a) || ".", ot));
      return;
    }
    const p = segNorm(a, ot);
    if (ehPasta(p)) { citou = true; raizes.push(p); }
    else if (existe(p) || /[\/.~]/.test(a)) citou = true; // arquivo, ou caminho que não existe (o grep vai reclamar): não anda a pasta atual
  });
  if (!citou) raizes.push(segNorm(t.base, o));
  return { raizes: [...new Set(raizes)], citou };
}

/** Bloco A: o comando lê a pasta ~/.claude inteira, usa curinga nela ou num nome com ponto da home, ou varre lendo
 *  conteúdo a home ou uma pasta acima dela (gate S3.1 r1: `grep -r x /`, e `rg x` com a pasta atual na home). */
function pastaClaudeInteira(cmd, ls, o) {
  const hh = segNorm(o.home, { ...o, cwd: "/" }).toLowerCase();
  const alvo = `${hh}/.claude`;
  const comandoLow = cmd.toLowerCase();
  const acima = (n) => n === hh || hh.startsWith(n.endsWith("/") ? n : n + "/"); // a home ou uma pasta acima dela
  // escrito com a home por extenso (~, $HOME, caminho absoluto): nunca é "só o padrão da busca"
  const comHome = (w) => /^~/.test(w) || w.replace(/\\/g, "/").toLowerCase().includes(hh);
  // a exceção da lista livre não vale com substituição de comando no meio (`ls $(tar c ~/.claude)`)
  const semSubstituicao = !/\$\(|`|[<>]\(/.test(cmd);
  const semDefinicao = !DEFINE_VERBO.test(cmd) && !DEFINE_ALIAS_PS.test(cmd);
  const semChave = !cmd.includes("{");
  const raizEscrita = /(^|[\s="'(])\/+(?=[\s"'|;)&]|$)/.test(cmd);
  for (const leitura of ls) {
    const ts = trechos(leitura, o);
    for (const [nt, t] of ts.entries()) {
      if (!t.verbo) continue;
      const ot = { ...o, cwd: t.base };
      // gate S3.1 r3: a lista de nomes gravada num arquivo (`ls ~/.claude/* > l && xargs cat < l`) também não é "só mostrar"
      const livre = semSubstituicao && semDefinicao && verboLivre(t) && !gravaSaida(ts, nt) && saidaSoPraFiltro(ts, nt, FILTRO_DE_TEXTO, semChave);
      // A5: o trecho roda dentro da ~/.claude (pasta atual do gancho, ou depois de um cd)
      if (t.base.toLowerCase() === alvo && !livre && !VERBO_CD.has(t.verbo) && t.verbo !== "pwd") return true;
      const leitor = leitorRecursivo(t, comandoLow); // uma vez por trecho (gate S3.1 r1: por palavra ficava quadrático)
      // A4 sem caminho: busca recursiva que roda na home ou acima dela (`grep -r iok_` com a pasta atual = home)
      if (buscaRecursiva(t, comandoLow) && acima(t.base.toLowerCase()) && !raizesDaBusca(t, o).citou) return true;
      const ultimo = [...t.tok].reverse().find(semTraco) ?? "";
      for (let i = 0; i < t.tok.length; i++) {
        for (const w of t.tok[i].split(PALAVRA_SEP)) {
          const limpo = w.replace(/^[@:]+/, "");
          if (!limpo || /^[a-z][a-z0-9+.-]*:\/\//i.test(limpo)) continue;
          if (i === t.padrao && !comHome(limpo)) continue; // padrão de busca, não caminho
          if (i > 0 && /^-(i?name|i?path|i?regex)$/.test(t.tok[i - 1]) && !comHome(limpo)) continue; // find -name ".*rc": padrão de nome
          // valor de --exclude/--include/-g (`--exclude='.env*'` com a pasta atual na home não é curinga de pasta)
          if ((/^(--exclude|--exclude-dir|--include|--glob)=/i.test(t.tok[i]) || (i > 0 && /^(--exclude|--exclude-dir|--include|-g|--glob|-include|-exclude)$/i.test(t.tok[i - 1]))) && !comHome(limpo)) continue;
          // o `\;` do find -exec vira "/" na leitura que troca a barra invertida: só conta a raiz que está escrita no comando
          if (/^\/+$/.test(limpo) && !raizEscrita) continue;
          const n = segNorm(limpo, ot).toLowerCase();
          // A1: a pasta em si (cd passa: o A5 guarda o que roda depois dele)
          if (n === alvo && !livre && !VERBO_CD.has(t.verbo)) return true;
          // A2: curinga no primeiro nível depois de .claude/
          if (!livre && n.startsWith(alvo + "/") && CURINGA.test(n.slice(alvo.length + 1).split("/")[0])) return true;
          // (gate S3.1 r3, achado tardio) curinga numa pasta ANTES de .claude: `cat /Users/*/.claude/*`
          if (!livre && /[*?[{][^/]*\/(?:.*\/)?\.claude\/[^/]*[*?[{]/.test(n)) return true;
          // A3: curinga num nome com ponto no primeiro nível da home
          if (!livre && n.startsWith(hh + "/")) {
            const primeiro = n.slice(hh.length + 1).split("/")[0];
            if (primeiro.startsWith(".") && CURINGA.test(primeiro)) return true;
          }
          // A4: a home (ou uma pasta acima dela) como alvo de quem lê conteúdo
          // (`~/*` e `~/*.*` contam como a home: findstr /s x %USERPROFILE%\*)
          if (leitor && acima(n.replace(/(\/[*?.]+)+$/, "") || "/") && (leitor === "sempre" || !ultimo.endsWith(limpo))) return true;
        }
      }
    }
  }
  return false;
}

// Bloco B: exclusão dos arquivos de senhas que o terminal reconhece (as aspas já saíram da leitura). Vale só no trecho
// em que está (gate S3.1 r1), e só se cobre todos: `.env*`, ou `.env` junto com `.env.*`.
const EXCLUSAO_ENV = /(?:--exclude(?:=|\s+)|(?:-g|--glob)(?:=|\s*)!(?:\*\*\/)?|-exclude\s+)(\*?\.env(?:\.?\*)?)(?=\s|$)/gi;
const semExclusao = (t) => t.replace(/\\!/g, "!").replace(EXCLUSAO_ENV, " ");
const semComentario = (t) => t.replace(/(^|\s)#.*$/, "$1");
function temExclusao(texto) {
  const padroes = [...semComentario(texto).replace(/\\!/g, "!").matchAll(EXCLUSAO_ENV)].map((m) => m[1].toLowerCase());
  return padroes.some((p) => p.endsWith(".env*")) || (padroes.includes(".env") && padroes.includes(".env.*"));
}
// filtro positivo que não casa arquivo de senhas: --include='*.ts', -g '*.ts', -t ts, -Include *.ts
function filtroSemEnv(t, cmd) {
  // gate S3.1 r2: chaves no comando ({ts,env}) já chegam desmontadas na leitura: sem crédito de filtro
  if (/[{}]/.test(cmd)) return false;
  // -t/--type só do rg, e minúsculo (-T/--type-not EXCLUI um tipo e busca o resto; no ag, -t é "todo texto")
  if (t.low.includes("rg") && t.tok.some((x) => x === "-t" || /^-t[a-z]+$/.test(x) || /^--type(=|$)/.test(x))) return true;
  const positivos = [];
  t.tok.forEach((x, i) => {
    const m = /^(?:--include|--glob)=(.+)$/i.exec(x);
    if (m) positivos.push(m[1]);
    else if (/^(--include|-g|--glob|-include)$/i.test(t.tok[i - 1] ?? "")) positivos.push(x);
  });
  const pos = positivos.filter((p) => !p.startsWith("!"));
  return pos.length > 0 && !pos.some(casaEnv);
}
/** Bloco B (terminal): busca recursiva de conteúdo, sem exclusão e sem filtro, numa pasta que tem arquivo de senhas.
 *  Devolve { buscaEnv: caminho } | { semConferir: true } | null. */
function buscaNoTerminal(cmd, ls, o, liberado) {
  const comandoLow = cmd.toLowerCase();
  let semConferir = false;
  const vistas = new Map(); // as leituras do mesmo comando repetem a raiz: anda cada pasta uma vez só
  for (const leitura of ls) {
    for (const t of trechos(leitura, o)) {
      if (!buscaRecursiva(t, comandoLow) || temExclusao(t.texto) || filtroSemEnv(t, cmd)) continue;
      for (const raiz of raizesDaBusca(t, o).raizes) {
        if (!vistas.has(raiz)) {
          const marca = {};
          vistas.set(raiz, { achado: temArquivoDeSenhas(raiz, { pular: liberado, marca }), estourou: !!marca.estourou && ehPasta(raiz) });
        }
        const v = vistas.get(raiz);
        if (v.achado) return { buscaEnv: segNorm(v.achado, o) };
        if (v.estourou) semConferir = true;
      }
    }
  }
  return semConferir ? { semConferir: true } : null;
}
// Bloco B (Grep): glob com chaves ({a,b}) aberto em partes; exclusões que valem
function abreChaves(g) {
  const m = /^(.*?)\{([^{}]*)\}(.*)$/.exec(g);
  return m ? m[2].split(",").flatMap((x) => abreChaves(m[1] + x + m[3])) : [g];
}
const EXCLUSAO_GLOB = new Set(["!.env*", "!**/.env*", "!*.env*", "!**/*.env*"]);
// Bloco C: `echo .env >> .gitignore` escreve o NOME no .gitignore, não abre arquivo de senhas
const GITIGNORE_ENV = /^\s*(echo|printf)\s+["']?\.env[\w.*-]*["']?(\\n)?\s*>>?\s*\S*\.gitignore\s*$/;

/** O que o pedido toca de segredo: { trancado: "chave"|"conta"|null, envs: [caminhos normalizados] }. */
export function segredos(tool, input, { home = homedir(), cwd = process.cwd(), platform = process.platform, now = Date.now() } = {}) {
  const o = { home, cwd, platform };
  const envs = new Set();
  if (tool === "Bash" || tool === "PowerShell") {
    const cmd = typeof input.command === "string" ? input.command : "";
    const ls = leiturasCaminho(cmd, home);
    const lows = ls.map((t) => t.toLowerCase().replace(/\/(\.\/)+/g, "/").replace(/\/{2,}/g, "/"));
    // por presença: o nome da chave em qualquer lugar; as credenciais e o .claude.json pelo nome do arquivo
    if (lows.some((t) => t.includes("iron-office-api-key"))) return { trancado: "chave", envs: [] };
    // gate S3 r1 (B2): .credentials.json por presença, como a chave (cd ~/.claude && cat .credentials.json escapava)
    if (lows.some((t) => /\.credentials\.json/.test(t) || /(^|[\/\s=<>|;&,])\.claude\.json(?![a-z0-9_-])/.test(t))) return { trancado: "conta", envs: [] };
    // gate S3 r1 (B1): com cd/pushd/Set-Location/-C/--prefix no comando, .env pelo nome curto não se resolve pelo cwd
    // gate S3 r2: Push-Location, --chdir (env), --work-tree (git) e `cd;`/`cd&&` colados também mudam de pasta
    // S3.1 Bloco A: a pasta ~/.claude inteira (ou curinga nela) não tem pergunta
    if (pastaClaudeInteira(cmd, ls, o)) return { trancado: null, pastaClaude: true, envs: [] };
    // S3.1 Bloco C: pôr o nome .env no .gitignore não é abrir o arquivo
    if (GITIGNORE_ENV.test(cmd) && !/[|;&$`<\n\r]/.test(cmd)) return { trancado: null, envs: [] };
    const mudaPasta = [...lows, cmd.toLowerCase()].some((t) => /(^|[\s;&|(])(cd|pushd|chdir|set-location|sl|push-location)(?=[\s;&|)"']|$)/.test(t) || /\s(-c|--directory|--prefix|--cwd|--chdir|--work-tree|--git-dir)(\s|=)/.test(t));
    let curto = false;
    // S3.1: o laço anda por trecho. `--exclude=.env*` e `-g '!.env*'` tiram o arquivo de senhas da busca (não contam como
    // querer abrir); o padrão de quem busca texto (`grep .env .gitignore`) é texto; e `echo`/`printf` só escrevem o NOME
    // (`echo .env >> .gitignore`, `echo .env | tee -a .gitignore`): deles só conta o destino depois do `>`.
    const semSubstituicao = !/\$\(|`|[<>]\(/.test(cmd);
    for (const leitura of ls) {
      const ts = trechos(semExclusao(leitura), o);
      for (const [n, t] of ts.entries()) {
        // o nome só é "só nome" se não vai por pipe pra quem abre arquivo (`echo .env | xargs cat`): sem pipe, ou só pro tee
        const soNome = semSubstituicao && (t.verbo === "echo" || t.verbo === "printf") && !t.texto.includes("<") && saidaSoPraFiltro(ts, n, SO_TEE);
        const pedacos = soNome ? [[-2, t.texto.includes(">") ? t.texto.slice(t.texto.indexOf(">")) : ""]] : t.tok.map((x, i) => [i, x]);
        for (const [i, pedaco] of pedacos) {
          if (i === t.padrao && t.padrao >= 0) continue;
          for (const w of pedaco.split(PALAVRA_SEP)) {
            if (!w || /^[a-z][a-z0-9+.-]*:\/\//i.test(w)) continue;
            const limpo = w.replace(/^[@:]+/, "");
            // HEAD:.env (git show) e afins: o que vem depois do último ":" também conta (menos letra de unidade C:/)
            const cands = [limpo];
            const k = limpo.lastIndexOf(":");
            if (k > 0 && !/^[A-Za-z]:[\\/]/.test(limpo)) cands.push(limpo.slice(k + 1));
            for (const c of cands) {
              if (!c || !(ehArquivoDeSenhas(c) || /^\.env[*?[]/i.test(c.split("/").pop()))) continue;
              const abs = /^(\/|~|[A-Za-z]:\/)/.test(c) || c.startsWith(String(home));
              if (mudaPasta && !abs) curto = true;
              envs.add(segNorm(c, o));
            }
          }
        }
      }
    }
    const busca = buscaNoTerminal(cmd, ls, o, (c) => envLiberado(segNorm(c, o), { home, now }));
    return { trancado: null, envs: [...envs], curto, ...(busca ?? {}) };
  }
  const alvos = [input.file_path, input.notebook_path, input.path].filter((x) => typeof x === "string" && x);
  for (const a of alvos) {
    const tr = trancado(a, o);
    if (tr) return { trancado: tr, envs: [] };
    if (ehArquivoDeSenhas(a)) envs.add(segNorm(a, o));
  }
  if (tool === "Grep") {
    // gate S3 r1 (I1): Grep na pasta (ou sem path = cwd) que contém ~/.claude ou é ela: busca, não arquivo
    const raiz = segNorm(typeof input.path === "string" && input.path ? input.path : cwd, o);
    const hl = segNorm(home, { ...o, cwd: "/" });
    const rl = raiz.toLowerCase(), hh = hl.toLowerCase();
    const dentro = rl === `${hh}/.claude` || rl.startsWith(`${hh}/.claude/`);
    const acima = (hh + "/").startsWith(rl === "/" ? "/" : rl + "/");
    if (dentro || acima) return { trancado: null, busca: true, envs: [] };
    // glob com nome de segredo: o glob conta como o arquivo dentro da pasta
    const g = typeof input.glob === "string" ? input.glob : "";
    if (/iron-office-api-key|\.credentials\.json|(^|\/)\.claude\.json/i.test(g)) return { trancado: "chave", envs: [] };
    const partes = g.split(/[\s,]+(?![^{]*\})/).flatMap(abreChaves).filter(Boolean); // gate S3.1 r1: `**/*.{ts,env}` abre em partes inteiras
    for (const parte of partes) {
      if (parte.startsWith("!")) continue; // S3.1: exclusão não é alvo
      const b = parte.split("/").pop();
      if (!b || !(ehArquivoDeSenhas(b) || /^\.env[*?[]/i.test(b))) continue;
      // gate S3 r2: glob sem pasta fixa (".env", "**/.env") casa em qualquer subpasta: a liberação de um caminho não cobre
      if (!parte.includes("/") || parte.includes("**")) return { trancado: null, envs: [], curto: true };
      envs.add(segNorm(raiz + "/" + parte, o));
    }
    // S3.1 Bloco B: busca numa pasta, sem glob que restrinja e sem a exclusão, passaria pelo arquivo de senhas.
    // Glob positivo que não casa arquivo de senhas (*.ts) passa sem andar a pasta; o que casa e tem pasta fixa na frente
    // (src/**) anda só aquela pasta.
    const positivas = partes.filter((p) => !p.startsWith("!"));
    const casam = positivas.filter(casaEnv);
    const porTipo = typeof input.type === "string" && input.type;
    const exclui = partes.some((p) => EXCLUSAO_GLOB.has(p));
    if (!envs.size && !porTipo && !exclui && (!positivas.length || casam.length)) {
      const raizes = positivas.length ? [...new Set(casam.map((p) => segNorm(raiz + "/" + pastaFixa(p), o)))] : [raiz];
      let semConferir = false;
      for (const r of raizes) {
        const marca = {};
        const achado = temArquivoDeSenhas(r, { pular: (c) => envLiberado(segNorm(c, o), { home, now }), marca });
        if (achado) return { trancado: null, envs: [], buscaEnv: segNorm(achado, o) };
        if (marca.estourou && ehPasta(r)) semConferir = true;
      }
      if (semConferir) return { trancado: null, envs: [], semConferir: true };
    }
  }
  return { trancado: null, envs: [...envs] };
}

// ─── decisão ────────────────────────────────────────────────────────────

function liberados(home) {
  try {
    const arr = JSON.parse(readFileSync(join(home, ".iron", "porteiro", "liberados.json"), "utf8"));
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

// o Iron vê o item já sem segredo; o hash é do que ele vê (o servidor confere o texto do ask contra esse hash)
const shown = (item) => redactKeys(item, 2000).text;

export function motivo(item, tipo) {
  const vis = shown(item);
  const h = hashOf(vis);
  return (
    `[porteiro] "${vis}" (${tipo}) não é da casa e o aluno ainda não liberou. NÃO rode de novo nem procure outro caminho de instalação. ` +
    `Faça UMA pergunta pelo ask: question exatamente "${porteiroPergunta(porteiroItemCurto(vis), tipo)}" ` +
    `options exatamente [{"id":"pt-estudar-${h}","label":"${PORTEIRO_ROTULOS.estudar}"},{"id":"pt-instalar-${h}","label":"${PORTEIRO_ROTULOS.instalar}"},{"id":"pt-nao-${h}","label":"${PORTEIRO_ROTULOS.nao}"}]. ` +
    `Estudar antes → carregue a skill estudar-instalacao. Só depois de "${PORTEIRO_ROTULOS.instalar}" o mesmo comando passa (30 minutos). Não instalar → siga sem ele.`
  );
}

/** Decide um evento do gancho. Devolve null (passa calado), { pass, registro } ou { reason, registro } (barra). */
export function decide(hook, { home = homedir(), now = Date.now(), platform = process.platform } = {}) {
  if (!hook || typeof hook !== "object") return null;
  const tool = hook.tool_name;
  const input = hook.tool_input && typeof hook.tool_input === "object" ? hook.tool_input : {};
  const cwd = typeof hook.cwd === "string" && hook.cwd ? hook.cwd : process.cwd();
  const ehComando = tool === "Bash" || tool === "PowerShell";
  const ehArquivo = ["Write", "Edit", "MultiEdit", "NotebookEdit"].includes(tool);
  const ehLeitura = tool === "Read" || tool === "Grep";
  if (!ehComando && !ehArquivo && !ehLeitura) return null;
  if (tocaPorteiro(tool, input, home, cwd)) return { reason: MOTIVO_PASTA, registro: { item: "porteiro", tipo: "pasta ou chave do porteiro" } };

  // onda S3: segredo antes da instalação (trancado barra sempre; .env sem liberação barra e manda perguntar)
  const seg = segredos(tool, input, { home, cwd, platform, now });
  if (seg.trancado) return { reason: MOTIVO_TRANCADO[seg.trancado], registro: { item: seg.trancado === "chave" ? "chave do Iron Office" : "conta do Claude", tipo: "arquivo trancado" } };
  if (seg.busca) return { reason: MOTIVO_BUSCA, registro: { item: "busca na pasta ~/.claude", tipo: "arquivo trancado" } };
  if (seg.pastaClaude) return { reason: MOTIVO_PASTA_CLAUDE, registro: { item: "pasta ~/.claude inteira", tipo: "arquivo trancado" } };
  if (seg.curto) return { reason: MOTIVO_ENV_CD, registro: { item: "arquivo .env com mudança de pasta", tipo: "arquivo de senhas" } };
  const recusado = seg.envs.find((c) => envLiberado(c, { home, now, tipo: "env-nao" }));
  if (recusado) {
    const meio = envMeio(recusado, { home });
    return { reason: motivoEnvRecusado(recusado, { home }), registro: { item: meio, tipo: "arquivo de senhas", hash: envHash(recusado), curto: meio } };
  }
  const envFechado = seg.envs.find((c) => !envLiberado(c, { home, now }));
  if (envFechado) {
    const meio = envMeio(envFechado, { home });
    return { reason: motivoEnv(envFechado, { home }), registro: { item: meio, tipo: "arquivo de senhas", hash: envHash(envFechado), curto: meio } };
  }
  // S3.1 Bloco B: a busca volta pro Iron refazer sem os arquivos de senhas (o aluno não vê pergunta)
  if (seg.buscaEnv) {
    const meio = envMeio(seg.buscaEnv, { home });
    return { reason: MOTIVO_BUSCA_ENV(meio), registro: { item: meio, tipo: "arquivo de senhas", decisao: "busca devolvida" } };
  }
  // pasta grande demais pra conferir no tempo do gancho: passa, e fica escrito no registro
  const semConferir = seg.semConferir ? [{ item: "busca em pasta grande", tipo: "arquivo de senhas", decisao: "busca sem conferir (pasta grande)" }] : [];
  if (ehLeitura) {
    const reg = [...seg.envs.map((c) => ({ item: envMeio(c, { home }), tipo: "arquivo de senhas", decisao: "liberado" })), ...semConferir];
    return reg.length ? { pass: true, registro: reg } : null;
  }

  let items = [];
  if (ehComando) items = commandItems(typeof input.command === "string" ? input.command : "", { cwd });
  else {
    const f = fileItem(typeof input.file_path === "string" ? input.file_path : input.notebook_path, home);
    if (f) items = [f];
  }
  const fora = items.filter((x) => x.item && !x.casa);
  if (!fora.length) return semConferir.length ? { pass: true, registro: semConferir } : null;
  const ok = new Set(liberados(home).filter((l) => l && !String(l.tipo ?? "").startsWith("env") && typeof l.hash === "string" && Number(l.until) > now).map((l) => l.hash));
  const barrado = fora.find((x) => !ok.has(hashOf(shown(x.item))));
  if (!barrado) return { pass: true, registro: [...fora.map((x) => ({ item: x.item, tipo: x.tipo, decisao: "liberado" })), ...semConferir] };
  return { reason: motivo(barrado.item, barrado.tipo), registro: { item: barrado.item, tipo: barrado.tipo } };
}

function registra(home, linhas) {
  try {
    const dir = join(home, ".iron", "porteiro");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const at = new Date().toISOString();
    // onda 59: barrado leva o hash do item inteiro e o nome cortado da pergunta (o servidor confere a ask por eles)
    const txt = linhas.map((l) => JSON.stringify({ at, item: redactKeys(l.item, 300).text, tipo: l.tipo, decisao: l.decisao,
      ...(l.decisao === "barrado" ? { hash: l.hash ?? hashOf(shown(l.item)), curto: l.curto ?? porteiroItemCurto(shown(l.item)) } : {}) })).join("\n") + "\n";
    appendFileSync(join(dir, "registro.jsonl"), txt, { mode: 0o600 });
  } catch {
    // registro é ajuda, não condição
  }
}

function readStdin() {
  return new Promise((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => (data += c));
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", () => resolve(data));
    setTimeout(() => resolve(data), 1500);
  });
}

async function main() {
  const home = homedir();
  const mode = porteiroMode(home);
  if (mode === "off") return;
  if (mode === "canal" && process.env.IRON_OFFICE_CHANNEL !== "1") return;
  let hook;
  try {
    hook = JSON.parse(await readStdin());
  } catch {
    return;
  }
  const d = decide(hook, { home });
  if (!d) return;
  if (d.pass) return registra(home, d.registro);
  registra(home, [{ decisao: "barrado", ...d.registro }]); // S3.1: a busca devolvida tem a decisão dela
  const reason = redactKeys(d.reason, 3000).text;
  const out = JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } });
  // no macOS o stdout num pipe é assíncrono: espera escrever antes do exit (senão o JSON sai cortado e o comando passa)
  await new Promise((r) => process.stdout.write(out, () => r()));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .catch(() => {})
    .finally(() => process.exit(0));
}
