// Iron Office — partes comuns ao hook de telemetria e ao servidor do canal (0.5.0):
// os padrões de segredo apagados de todo texto que sai, e a chave `office_feed` do ~/.iron/config.yaml.
import { readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Padrões de segredo apagados de todo texto que sai
export const SECRET_PATTERNS = [
  /iok_[A-Za-z0-9]+/g, // chave do próprio Iron Office
  /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]+/g, // Stripe
  /\bsbp_[A-Za-z0-9]+/g, // Supabase access token
  /\bshp(?:at|ca|pa|ss)_[A-Za-z0-9]+/g, // Shopify
  /\bEAA[A-Za-z0-9]{20,}/g, // Meta
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g, // GitHub
  /\bsk-[A-Za-z0-9_-]{20,}/g, // OpenAI / Anthropic
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, // JWT
  /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi,
  /\bAKIA[0-9A-Z]{16}\b/g, // AWS access key id
  /\b(?:aws_secret_access_key|aws_session_token)\b\s*[=:\s]\s*\S+/gi, // AWS secret (aws configure set …)
  /["']?\b[\w-]{0,40}(?:key|token|secret|password|passwd|pwd|pass)[\w-]{0,40}\b["']?\s*:\s*["'][^"']{0,500}["']/gi, // "campo": "valor" (JSON/YAML); nomes limitados (sem custo quadrático)
  /--?(?:password|passwd|pass|token|secret|api-?key|auth|access-token)(?:[=\s]+)\S+/gi, // --password X, --token=X
  /(\s-p)(?!\s)\S+/g, // mysql -pSENHA (grudado; `mkdir -p x` não casa)
  /(\s-u\s+)[^\s:]+:\S+/g, // curl -u usuario:senha
  /\b([A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASS|PWD)[A-Z0-9_]*)\s*[=:]\s*\S+/gi,
  /:\/\/[^\s/:@]+:[^\s/@]+@/g, // usuário:senha em URL
];

// Só formatos de chave (0.5.0, deliver e reply): o texto longo de uma entrega tem "Key:", "Pass:", " -pra"
// legítimos que os padrões genéricos de campo estragariam. Mais o par NOME_EM_MAIUSCULA=valor de um .env colado.
export const KEY_FORMAT_PATTERNS = [
  ...SECRET_PATTERNS.slice(0, 11),
  /\bAIza[0-9A-Za-z_-]{30,}/g, // Google API key
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, // Slack
  /\bhf_[A-Za-z0-9]{20,}/g, // Hugging Face
  /\bsb_(?:secret|publishable)_[A-Za-z0-9_-]{10,}/g, // Supabase (chaves novas)
  /:\/\/[^\s/:@]+:[^\s/@]+@/g, // usuário:senha em URL
  /\b([A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASS|PWD)[A-Z0-9_]*)=\S+/g, // .env: NOME=valor (com ou sem prefixo, MAIÚSCULO)
  /\b(password|passwd|pwd|secret|token|api_?key|access_?token|client_?secret)=\S+/gi, // os mesmos nomes comuns em minúscula
]

// Entrega e resposta do canal: limita ANTES de filtrar (o filtro nunca roda em texto sem teto), filtra só
// formatos de chave e corta por caractere (code point): emoji no ponto de corte não vira metade solta.
export function redactKeys(s, max) {
  const chars = Array.from(String(s ?? ""));
  const capped = chars.length > max + 1000 ? chars.slice(0, max + 1000).join("") : chars.join("");
  let out = capped;
  for (const re of KEY_FORMAT_PATTERNS) {
    out = out.replace(re, (m, g1) => (typeof g1 === "string" && /=/.test(m) ? `${g1}=[redigido]` : "[redigido]"));
  }
  const final = Array.from(out);
  return final.length > max ? { text: final.slice(0, max).join(""), cut: true } : { text: out, cut: false };
}

export function redact(s) {
  let out = s;
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, (m, g1) => {
      if (typeof g1 !== "string") return "[redigido]";
      if (/^\s-[pu]/.test(g1)) return `${g1}[redigido]`; // mantém a flag, apaga o valor
      if (/^(Bearer|Basic)$/i.test(g1)) return "[redigido]";
      return /=|:/.test(m) ? `${g1}=[redigido]` : "[redigido]";
    });
  }
  return out;
}


// Feed do escritório (0.5.0): `office_feed: off` no ~/.iron/config.yaml desliga o que o hook manda e tira a
// pasta e os conectores da presença. Desliga com off/false/no/0 em qualquer caixa (o aluno pode editar à mão),
// ignora o BOM do Bloco de Notas e, como no YAML, a última ocorrência da chave vale. Sem arquivo, sem a chave
// ou com valor desconhecido: ligado (padrão).
export function feedOn(home = homedir()) {
  let txt;
  try {
    txt = readFileSync(join(home, ".iron", "config.yaml"), "utf8").replace(/^\uFEFF/, "");
  } catch {
    return true;
  }
  const all = [...txt.matchAll(/^office_feed:[ \t]*["']?([A-Za-z0-9]+)["']?[ \t]*(?:#.*)?\r?$/gm)];
  if (!all.length) return true;
  return !["off", "false", "no", "0"].includes(all[all.length - 1][1].toLowerCase());
}

// Porteiro de instalação (0.22.0): o modo fica em ~/.iron/porteiro/modo (dentro da pasta que o Iron não pode tocar;
// gate r9: saiu do config.yaml, que a loja e o salvar gravam). "todas" liga em toda sessão do Claude Code, "off" desliga;
// sem arquivo ou com outro valor: "canal" (só a sessão do ironoffice). Lê a primeira palavra (BOM, aspas e comentário aceitos).
export function porteiroMode(home = homedir()) {
  let txt;
  try {
    txt = readFileSync(join(home, ".iron", "porteiro", "modo"), "utf8").replace(/^\uFEFF/, "");
  } catch {
    return "canal";
  }
  const m = /^[ \t]*["']?([A-Za-z0-9]+)["']?[ \t]*(?:#.*)?$/m.exec(txt.replace(/\r/g, ""));
  const v = m ? m[1].toLowerCase() : "";
  if (v === "todas") return "todas";
  if (["off", "false", "no", "0"].includes(v)) return "off";
  return "canal";
}

// ─── Porteiro: o que o gancho (hooks/porteiro.mjs) e o servidor (o clique e o ask) precisam combinar ───
// Hash de 12 hex (48 bits; gate 54 r1: 8 hex dava colisão buscável): "pt-instalar-" (12) + 12 = 24, o máximo do id de opção.
export const porteiroHash = (item) => createHash("sha1").update(String(item)).digest("hex").slice(0, 12);
export const PORTEIRO_ID_RE = /^pt-(estudar|instalar|nao)-([a-f0-9]{12})$/;
export const PORTEIRO_ROTULOS = { estudar: "Estudar antes (recomendado)", instalar: "Instalar mesmo assim", nao: "Não instalar" };
// tipos sem jargão (o texto da pergunta é conferido pelo servidor). Revisão 1: quando o porteiro detecta mas não
// consegue ler o nome, o item é o trecho do comando e o tipo ganha "; não consegui ler o nome".
const TIPOS_BASE = [
  "pacote npm", "pacote executado", "pacote Python", "pacote de um link", "pacote de uma pasta", "programa do Homebrew",
  "repositório git", "script baixado ou gerado", "conector do Claude", "plugin do Claude Code", "loja de plugins",
  "extensão do VS Code", "arquivo que dá ordens ao Iron",
];
export const PORTEIRO_SEM_NOME = "; não consegui ler o nome";
export const PORTEIRO_TIPOS = TIPOS_BASE.flatMap((t) => [t, t + PORTEIRO_SEM_NOME]);
// 0.29.0 (onda 59): o nome do item na PERGUNTA vai até 120 caracteres (a pergunta inteira tem que caber nos 300 do chat;
// um link comprido de download estourava e o aluno nem via a pergunta). O id continua sendo o hash do item INTEIRO:
// liberar vale pro item inteiro, nunca pra tudo que começa igual. O gancho registra hash + nome cortado pra conferência.
export const PORTEIRO_ITEM_MAX = 120;
export const porteiroItemCurto = (item) => {
  const s = String(item);
  // gate 59 r1: o teto do chat conta unidades UTF-16 (emoji = 2); corta por caractere sem passar de 120 unidades
  if (s.length <= PORTEIRO_ITEM_MAX) return s;
  let out = "";
  for (const ch of s) { if (out.length + ch.length > PORTEIRO_ITEM_MAX - 1) break; out += ch; }
  return out + "…";
};
export const porteiroPergunta = (item, tipo) => `O Iron quer instalar ${item} (${tipo}). Nada de fora entra no seu computador sem você decidir.`;
export const porteiroPerguntaEstudo = (item) => `Depois do estudo: instalo ${item}?`;

// gate 54 r1: o Iron escreve o texto e os ids do ask; sem esta conferência ele podia perguntar sobre uma coisa e mandar o id
// de outra. Devolve null (não é pergunta do porteiro), { ok: true } ou { ok: false, error }.
function cortadoRegistrado(home, hash, curto) {
  let linhas;
  try { linhas = readFileSync(join(home, ".iron", "porteiro", "registro.jsonl"), "utf8").split("\n").slice(-300); } catch { return false; }
  for (const l of linhas) {
    try { const r = JSON.parse(l); if (r?.decisao === "barrado" && r.hash === hash && r.curto === curto) return true; } catch {}
  }
  return false;
}

export function porteiroAskCheck(text, options, { home = homedir() } = {}) {
  const opts = Array.isArray(options) ? options : [];
  if (!opts.some((o) => typeof o?.id === "string" && o.id.startsWith("pt-"))) return null;
  const erro = (e) => ({ ok: false, error: `Pergunta do porteiro fora do modelo: ${e}. Use exatamente o texto e as opções que o motivo do porteiro mandou.` });
  let hash = null;
  for (const o of opts) {
    const m = typeof o?.id === "string" ? PORTEIRO_ID_RE.exec(o.id) : null;
    if (!m) return erro(`a opção "${o?.label ?? ""}" não é do porteiro`);
    if (hash && m[2] !== hash) return erro("as opções apontam pra itens diferentes");
    hash = m[2];
    if (o.label !== PORTEIRO_ROTULOS[m[1]]) return erro(`o rótulo do id ${o.id} tem que ser "${PORTEIRO_ROTULOS[m[1]]}"`);
  }
  const t = String(text ?? "");
  let item = null;
  for (const tipo of PORTEIRO_TIPOS) {
    const pre = "O Iron quer instalar ";
    const suf = ` (${tipo}). Nada de fora entra no seu computador sem você decidir.`;
    if (t.startsWith(pre) && t.endsWith(suf) && t.length > pre.length + suf.length) item = t.slice(pre.length, t.length - suf.length);
  }
  if (item === null && t.startsWith("Depois do estudo: instalo ") && t.endsWith("?")) item = t.slice("Depois do estudo: instalo ".length, -1);
  if (!item) return erro("o texto da pergunta mudou");
  if (porteiroHash(item) === hash) return { ok: true };
  // nome cortado (onda 59): vale só se o GANCHO barrou um item com esse hash e esse mesmo nome cortado
  if (item.endsWith("…") && cortadoRegistrado(home, hash, item)) return { ok: true };
  return erro(`o item "${item}" não é o do id`);
}

// ─── Onda S3 (0.36.0): arquivos de segredo no computador do aluno ───────────────────────────────────────────────────
// TRANCADOS: a chave do Iron Office (e a anterior), o ~/.claude.json e o ~/.claude/.credentials.json. O Iron nunca abre,
// sem pergunta e sem liberação possível (a pasta ~/.iron/porteiro já era barrada pelo porteiro de instalação).
// ARQUIVO DE SENHAS: nome `.env` ou `.env.<algo>` em qualquer pasta, menos os modelos .env.example/.sample/.template.
// Abre só depois do clique do aluno numa pergunta calma (ids ev-ler-<hash>/ev-nao-<hash>, hash = porteiroHash do caminho
// absoluto normalizado). Quem libera é o plugin (src/server.mjs), 30 minutos, só aquele caminho.
export const ENV_ID_RE = /^ev-(ler|nao)-([a-f0-9]{12})$/;
export const ENV_ROTULOS = { ler: "Sim, pode abrir", nao: "Não" };
export const ENV_LIBERA_MS = 30 * 60_000;
const ENV_MODELOS = new Set(["example", "sample", "template"]);

/** Caminho absoluto normalizado: ~ e $HOME expandidos, barra invertida vira barra, sem ./ nem //, `..` resolvido,
 *  sem barra no fim; minúsculas no Windows (o disco de lá não diferencia). */
export function segNorm(p, { home = homedir(), cwd = process.cwd(), platform = process.platform } = {}) {
  const h = String(home).replace(/\\/g, "/").replace(/\/+$/, "");
  let s = String(p ?? "").replace(/\\/g, "/");
  s = s.replace(/^~(?=\/|$)/, h).replace(/^\$\{?HOME\}?(?=\/|$)/, h).replace(/^%USERPROFILE%(?=\/|$)/i, h).replace(/^\$env:USERPROFILE(?=\/|$)/i, h);
  const abs = /^\//.test(s) || /^[A-Za-z]:\//.test(s);
  if (!abs) s = String(cwd).replace(/\\/g, "/").replace(/\/+$/, "") + "/" + s;
  const drive = /^[A-Za-z]:/.exec(s)?.[0] ?? "";
  const partes = [];
  for (const parte of s.slice(drive.length).split("/")) {
    if (!parte || parte === ".") continue;
    if (parte === "..") partes.pop();
    else partes.push(parte);
  }
  const out = drive + "/" + partes.join("/");
  return platform === "win32" ? out.toLowerCase() : out;
}

const baseName = (p) => String(p).replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop();

/** Arquivo de senhas (P2): `.env` ou `.env.<algo>`; os 3 modelos passam livres. */
export function ehArquivoDeSenhas(p) {
  const b = baseName(p).toLowerCase();
  if (b === ".env") return true;
  const m = /^\.env\.(.+)$/.exec(b);
  // gate S3 r1: modelo é o que TERMINA em .example/.sample/.template (.env.local.example também)
  return !!m && !ENV_MODELOS.has(m[1].split(".").pop());
}

/** Trancado (P1): devolve "chave" (chave do Iron Office), "conta" (~/.claude.json, credenciais) ou null. */
export function trancado(p, opts = {}) {
  const n = segNorm(p, opts);
  const h = segNorm(opts.home ?? homedir(), { ...opts, cwd: "/" });
  const low = n.toLowerCase(), hl = h.toLowerCase();
  if (low === `${hl}/.claude/iron-office-api-key` || low === `${hl}/.claude/iron-office-api-key.anterior`) return "chave";
  if (low === `${hl}/.claude.json` || low === `${hl}/.claude/.credentials.json`) return "conta";
  return null;
}

export const MOTIVO_TRANCADO = {
  chave: "[porteiro] Esse arquivo guarda a chave do Iron Office e o Iron não abre. Se o aluno precisa dela, ele gera outra em ironoffice.app. Não há liberação: não tente por outro caminho e não pergunte ao aluno.",
  conta: "[porteiro] Esse arquivo guarda a conta e os conectores do Claude e o Iron não abre. Não há liberação: não tente por outro caminho e não pergunte ao aluno. Pra ver os conectores, use a ferramenta status do plugin.",
};

// a pasta aparece com ~ quando está na home; caminho longo demais pro chat (300) vira "…/<últimas pastas>" e o servidor
// confere pelo registro do gancho (o mesmo jeito do nome cortado do porteiro, onda 59)
const ENV_PRE = "O Iron quer abrir o arquivo ";
const ENV_SUF = ". Esse tipo de arquivo costuma guardar senhas de outros sistemas. Foi você que pediu algo que precisa dele?";
const ENV_MEIO_MAX = 300 - ENV_PRE.length - ENV_SUF.length;
const ENV_PASTA_SEP = " da pasta ";
function pastaVisivel(dir, home) {
  const h = String(home).replace(/\\/g, "/").replace(/\/+$/, "");
  // gate S3 r1: só com a caixa exata (no macOS /TMP e /tmp são a mesma pasta, mas o hash é do texto: ~ esconderia a diferença)
  if (dir === h) return "~";
  return dir.startsWith(h + "/") ? "~" + dir.slice(h.length) : dir;
}
/** O meio da pergunta ("<nome> da pasta <pasta>") pro caminho já normalizado; cortado se não cabe. */
export function envMeio(caminhoNorm, { home = homedir() } = {}) {
  const i = caminhoNorm.lastIndexOf("/");
  const nome = caminhoNorm.slice(i + 1);
  const dir = caminhoNorm.slice(0, i) || "/";
  let pasta = pastaVisivel(dir, home);
  let meio = nome + ENV_PASTA_SEP + pasta;
  if (meio.length <= ENV_MEIO_MAX) return meio;
  const partes = pasta.split("/");
  while (partes.length > 1 && ("…/" + partes.join("/")).length + nome.length + ENV_PASTA_SEP.length > ENV_MEIO_MAX) partes.shift();
  pasta = "…/" + partes.join("/");
  meio = nome + ENV_PASTA_SEP + pasta;
  return meio.length <= ENV_MEIO_MAX ? meio : meio.slice(0, ENV_MEIO_MAX - 1) + "…";
}
export const envPergunta = (caminhoNorm, opts = {}) => ENV_PRE + envMeio(caminhoNorm, opts) + ENV_SUF;
export const envHash = (caminhoNorm) => porteiroHash(caminhoNorm);

export function motivoEnv(caminhoNorm, opts = {}) {
  const h = envHash(caminhoNorm);
  return (
    `[porteiro] O arquivo ${envMeio(caminhoNorm, opts)} costuma guardar senhas e o aluno ainda não liberou. NÃO tente abrir por outro caminho. ` +
    `Faça UMA pergunta pelo ask, sem alarme: question exatamente "${envPergunta(caminhoNorm, opts)}" ` +
    `options exatamente [{"id":"ev-ler-${h}","label":"${ENV_ROTULOS.ler}"},{"id":"ev-nao-${h}","label":"${ENV_ROTULOS.nao}"}]. ` +
    `Só depois de "${ENV_ROTULOS.ler}" o arquivo abre (30 minutos, só ele). "${ENV_ROTULOS.nao}" → siga sem o arquivo e não pergunte de novo. ` +
    `Mesmo aberto, o conteúdo dele nunca vai pro reply, pro deliver nem pro page_save.`
  );
}

/** Confere o ask com ids ev-: null (não é pergunta de .env), { ok: true } ou { ok: false, error }. */
export function envAskCheck(text, options, { home = homedir(), platform = process.platform } = {}) {
  const opts = Array.isArray(options) ? options : [];
  if (!opts.some((o) => typeof o?.id === "string" && o.id.startsWith("ev-"))) return null;
  const erro = (e) => ({ ok: false, error: `Pergunta do arquivo de senhas fora do modelo: ${e}. Use exatamente o texto e as opções que o motivo do porteiro mandou.` });
  let hash = null;
  for (const o of opts) {
    const m = typeof o?.id === "string" ? ENV_ID_RE.exec(o.id) : null;
    if (!m) return erro(`a opção "${o?.label ?? ""}" não é do arquivo de senhas`);
    if (hash && m[2] !== hash) return erro("as opções apontam pra arquivos diferentes");
    hash = m[2];
    if (o.label !== ENV_ROTULOS[m[1]]) return erro(`o rótulo do id ${o.id} tem que ser "${ENV_ROTULOS[m[1]]}"`);
  }
  const t = String(text ?? "");
  if (!t.startsWith(ENV_PRE) || !t.endsWith(ENV_SUF) || t.length <= ENV_PRE.length + ENV_SUF.length) return erro("o texto da pergunta mudou");
  const meio = t.slice(ENV_PRE.length, t.length - ENV_SUF.length);
  // o nome do arquivo pode ter " da pasta " dentro: tenta cada ponto de corte
  for (let i = meio.indexOf(ENV_PASTA_SEP); i > 0; i = meio.indexOf(ENV_PASTA_SEP, i + 1)) {
    const nome = meio.slice(0, i), pasta = meio.slice(i + ENV_PASTA_SEP.length);
    if (!ehArquivoDeSenhas(nome) || nome.includes("/")) continue;
    if (pasta.startsWith("…")) continue;
    const caminho = segNorm(pasta + "/" + nome, { home, cwd: "/", platform });
    if (envHash(caminho) === hash && envMeio(caminho, { home }) === meio) return { ok: true };
  }
  // caminho cortado: vale só se o GANCHO barrou esse hash com esse mesmo texto
  if (meio.includes("…") && cortadoRegistrado(home, hash, meio)) return { ok: true };
  return erro("o arquivo da pergunta não é o do id");
}

/** Liberação válida de .env pra esse caminho normalizado (lida do liberados.json do porteiro). tipo "env-nao" = o aluno
 *  clicou Não há menos de 30 min (gate S3 r1: sem isso o gancho mandava perguntar de novo e o servidor mandava não perguntar). */
export function envLiberado(caminhoNorm, { home = homedir(), now = Date.now(), tipo = "env" } = {}) {
  let arr;
  try { arr = JSON.parse(readFileSync(join(home, ".iron", "porteiro", "liberados.json"), "utf8")); } catch { return false; }
  if (!Array.isArray(arr)) return false;
  const h = envHash(caminhoNorm);
  return arr.some((l) => l && l.tipo === tipo && l.hash === h && Number(l.until) > now);
}
export const MOTIVO_ENV_RECUSADO = "[porteiro] O aluno disse Não pra abrir esse arquivo há pouco. Siga sem ele e não pergunte de novo por conta própria.";
// E.6 (executor, no app real): depois do Não, o aluno que muda de ideia e PEDE de novo tem que conseguir. A pergunta continua
// disponível, mas só pra um pedido novo e explícito do aluno; o clique no Sim substitui o Não (gravaLiberacao no servidor).
export const motivoEnvRecusado = (caminhoNorm, opts = {}) =>
  MOTIVO_ENV_RECUSADO + " Só se o aluno pediu de novo esse arquivo NA ÚLTIMA MENSAGEM dele, faça a pergunta outra vez: " + motivoEnv(caminhoNorm, opts).replace(/^\[porteiro\] [^]*?Faça UMA pergunta/, "UMA pergunta");
export const MOTIVO_ENV_CD =
  "[porteiro] Esse pedido muda de pasta (cd, pushd, -C) ou busca .env em qualquer subpasta, e aí não dá pra saber qual arquivo .env é. Rode de novo com o caminho completo do arquivo (ex.: ~/pasta/.env), sem cd no mesmo comando.";
export const MOTIVO_BUSCA =
  "[porteiro] Essa busca passa pela pasta ~/.claude, onde ficam a chave do Iron Office e a conta do Claude, e o Iron não lê essa pasta assim. Busque dentro da pasta do projeto. Não há liberação: não pergunte ao aluno.";

// ─── Onda S3.1 (0.45.0): a pasta ~/.claude inteira pelo terminal e a busca que passaria pelo .env ───────────────────
export const MOTIVO_PASTA_CLAUDE =
  "[porteiro] Esse comando lê a pasta ~/.claude inteira (ou usa curinga nela), onde ficam a chave do Iron Office e a conta do Claude, e o Iron não lê essa pasta assim. Use o caminho da subpasta que você precisa (ex.: ~/.claude/skills/<nome>). Não há liberação: não pergunte ao aluno.";
/** `arquivo` é o meio já pronto ("<nome> da pasta <pasta>", de envMeio). */
export const MOTIVO_BUSCA_ENV = (arquivo) =>
  `[porteiro] Essa busca passaria pelo arquivo de senhas ${arquivo}. Refaça excluindo os arquivos de senhas: no Grep, glob \`!**/.env*\`; no terminal, \`rg -g '!.env*'\` ou \`grep -r --exclude='.env*'\`. Não pergunte ao aluno. Se o pedido dele precisa do arquivo de senhas, abra o arquivo pelo nome.`;

const PULA_PASTA = new Set(["node_modules", ".git", "dist", ".next", "build", "vendor", ".venv", "venv"]);
/** Anda a pasta (em largura: a raiz e até `profundidade` níveis de subpasta, sem seguir atalho) e devolve o primeiro caminho
 *  que é arquivo de senhas, ou null. `pular(caminho)` verdadeiro deixa aquele arquivo de fora (o .env já liberado).
 *  Estourou o tempo ou a quantidade, ou deu erro: devolve null (passa) e marca `marca.estourou = true` pro registro.
 *  Raiz que é ARQUIVO (ou não existe): null. */
export function temArquivoDeSenhas(raiz, { limiteMs = 150, maxEntradas = 3000, profundidade = 3, pular = null, marca = {} } = {}) {
  const t0 = Date.now();
  try {
    if (!statSync(raiz).isDirectory()) return null;
    let fila = [[String(raiz).replace(/[\\/]+$/, "") || "/", 0]];
    let vistas = 0;
    while (fila.length) {
      const proxima = [];
      for (const [dir, nivel] of fila) {
        let itens;
        try { itens = readdirSync(dir, { withFileTypes: true }); } catch { marca.estourou = true; continue; } // subpasta que não abre: segue, e fica marcado
        for (const it of itens) {
          if (++vistas > maxEntradas || Date.now() - t0 > limiteMs) { marca.estourou = true; return null; }
          if (it.isDirectory()) {
            if (nivel < profundidade && !PULA_PASTA.has(it.name)) proxima.push([join(dir, it.name), nivel + 1]);
          } else if (ehArquivoDeSenhas(it.name)) {
            const achado = join(dir, it.name);
            if (!pular || !pular(achado)) return achado;
          }
        }
      }
      fila = proxima;
    }
    return null;
  } catch {
    marca.estourou = true;
    return null;
  }
}

// ─── 0.43.0 (onda 93): sinal de vida ────────────────────────────────────────────────────────────
// Tipos de erro do StopFailure que o site conhece (docs do Claude Code, 08/12/2026); o resto vira "unknown"
export const ERROS = new Set(["rate_limit", "billing_error", "authentication_failed", "server_error", "max_output_tokens", "account_on_hold", "model_not_found", "invalid_request", "unknown"]);

const hhmm = (h, m) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;

// Só o horário (HH:MM, 24 h) de um texto; nada mais dele sai. Aceita "3pm", "3:05 am", "15:30" e
// "às 15h"/"at 15h30"; duração ("em 2h", "5 hours", "2:30 hours") não é horário e não casa.
// Veredito 93 (cond. 1): só vale o horário que tem, até 80 letras antes dele, reset, renov, limit, try again ou
// volta ("resets 3pm", "o limite renova às 15h"). Horário solto ("seu pedido das 14:30") não é o da volta: sem
// contexto, sem horário (nunca inventar).
const CONTEXTO = /reset|renov|limit|try again|volta/i;
const PADROES = [
  [/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*([ap])\.?m\.?(?![a-z])/gi, (m) => hhmm((Number(m[1]) % 12) + (m[3].toLowerCase() === "p" ? 12 : 0), m[2] ? Number(m[2]) : 0)],
  [/\b([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*(?:h\b|hrs?\b|hours?\b|horas?\b|min))/gi, (m) => hhmm(Number(m[1]), Number(m[2]))],
  [/(?:^|[^\p{L}])(?:às|as|at)\s+([01]?\d|2[0-3])h([0-5]\d)?(?![\p{L}\d])/giu, (m) => hhmm(Number(m[1]), m[2] ? Number(m[2]) : 0)],
];
export function horario(txt) {
  if (typeof txt !== "string") return undefined;
  const t = txt.slice(0, 2000);
  let best;
  for (const [re, fmt] of PADROES) {
    for (const m of t.matchAll(re)) {
      if (!CONTEXTO.test(t.slice(Math.max(0, m.index - 80), m.index + m[0].length))) continue;
      if (!best || m.index < best.i) best = { i: m.index, v: fmt(m) };
      break;
    }
  }
  return best?.v;
}

// Evento do sinal de vida (sem texto, sem pasta), ou null se o gancho não é um deles
export function sinal(hook) {
  const event = hook?.hook_event_name;
  if (event === "StopFailure") {
    const error = typeof hook.error === "string" && ERROS.has(hook.error) ? hook.error : "unknown";
    const det = typeof hook.error_details === "string" ? hook.error_details.slice(0, 2000) : "";
    // gate r1: "500 tokens" não é código HTTP
    const code = det.match(/\b([45]\d\d)\b(?!\s*(?:tokens?|ms\b|s\b|seg|sec|min|bytes?|kb|mb))/i)?.[1];
    const resets_at = error === "rate_limit" ? horario(hook.last_assistant_message) ?? horario(det) : undefined;
    const tool_input = { error };
    if (code) tool_input.code = code;
    if (resets_at) tool_input.resets_at = resets_at;
    return { tool_name: "StopFailure", hook_event_name: "StopFailure", tool_input };
  }
  if (event === "Notification" && hook.notification_type === "quota_auto_resume_fired") {
    return { tool_name: "QuotaResumed", hook_event_name: "QuotaResumed", tool_input: {} };
  }
  // 0.46.0 (onda 100): a vez terminou com mensagem do aluno sem resposta. Sai só o id da mensagem (UUID).
  if (event === "SemResposta") {
    const tool_input = UUID_RE.test(String(hook.message_id ?? "")) ? { message_id: String(hook.message_id) } : {};
    return { tool_name: "SemResposta", hook_event_name: "SemResposta", tool_input };
  }
  return null;
}

// ─── 0.46.0 (onda 100): mensagens sem resposta, entre o servidor e o gancho Stop ─────────────────
// O servidor do canal grava ~/.iron/office-pendentes.json a cada mudança da fila do lote: só ids,
// conversa e horário, NUNCA o texto da mensagem. O gancho Stop (hooks/calado.mjs) lê e decide.
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PENDENTES_TTL_MS = 30 * 60_000;
// Gate 100 r1: o motivo leva o chat_id (o modelo não precisa achar a tag no contexto).
export const MOTIVO_CALADO = (id, chatId) =>
  `Há mensagem do aluno sem resposta no chat (message_id ${id}${chatId ? `, chat_id ${chatId}` : ""}). Responda agora pela ferramenta reply com ${chatId ? "esse chat_id" : "o chat_id dela"}. Se não pode atender, diga isso em 1 linha pelo reply; nunca só no terminal.`;
export const pendentesPath = (home = homedir()) => join(home, ".iron", "office-pendentes.json");

/** itens: [{ id, chat_id, ts (ms), sistema }]. Escrita atômica; erro de disco em silêncio. */
export function gravarPendentes(itens, { home = homedir(), pid = process.pid, now = Date.now() } = {}) {
  const path = pendentesPath(home);
  const limpos = (Array.isArray(itens) ? itens : [])
    .filter((i) => i && UUID_RE.test(String(i.id)) && Number.isFinite(i.ts))
    .map((i) => {
      const o = { id: String(i.id), chat_id: String(i.chat_id ?? ""), ts: i.ts };
      if (i.sistema) o.sistema = true;
      return o;
    });
  try {
    const tmp = `${path}.${pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ pid, at: now, itens: limpos }), { mode: 0o600 });
    renameSync(tmp, path);
  } catch {
    // silêncio: o aviso de chat calado nunca atrapalha o canal
  }
}

/** Apaga o arquivo se ele é deste processo (outra sessão não apaga o do canal). */
export function apagarPendentes({ home = homedir(), pid = process.pid } = {}) {
  const path = pendentesPath(home);
  try {
    if (JSON.parse(readFileSync(path, "utf8")).pid === pid) unlinkSync(path);
  } catch {
    // nada
  }
}

const vivo = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e?.code === "EPERM"; // existe, só não é nosso
  }
};

/** A mensagem do aluno MAIS RECENTE ainda sem resposta (≤ 30 min, servidor vivo, não é do sistema), ou null.
 *  Gate 100 r1: a mais recente, porque o site mostra o aviso no último pedido; com a mais antiga, um lote de 2+
 *  mensagens nunca virava "calado". */
export function semResposta({ home = homedir(), now = Date.now(), pidVivo = vivo } = {}) {
  let dado;
  try {
    dado = JSON.parse(readFileSync(pendentesPath(home), "utf8"));
  } catch {
    return null;
  }
  if (!dado || typeof dado !== "object" || !Array.isArray(dado.itens) || !pidVivo(dado.pid)) return null;
  const itens = dado.itens
    .filter((i) => i && typeof i === "object" && !i.sistema && UUID_RE.test(String(i.id)) && Number.isFinite(i.ts) && now - i.ts <= PENDENTES_TTL_MS && i.ts <= now + 60_000)
    .sort((a, b) => b.ts - a.ts);
  return itens.length ? { id: String(itens[0].id), chat_id: String(itens[0].chat_id ?? "") } : null;
}

// ─── Envio ao /api/events (0.46.0: saiu do post-event.mjs pro gancho calado.mjs usar o mesmo) ─────
// Versão do hook (0.3.8+): o site só grava evento que traz versão. Sessão aberta antes do update roda
// o hook velho, que não manda, e por isso some do feed sem precisar fechar a aba.
// 0.3.9: sem plugin.json legível, vai sem versão (undefined some do JSON) e o site responde 204:
// um hook que não sabe quem é não finge ser a versão atual.
export function hookVersion() {
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    return JSON.parse(readFileSync(join(here, "..", ".claude-plugin", "plugin.json"), "utf8")).version || undefined;
  } catch {
    return undefined;
  }
}

export function readKey() {
  try {
    const buf = readFileSync(join(homedir(), ".claude", "iron-office-api-key"));
    const utf16 = buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe;
    return buf
      .toString(utf16 ? "utf16le" : "utf8")
      .replace(/[﻿\u0000]/g, "")
      .trim();
  } catch {
    return "";
  }
}

export async function post(key, body) {
  const BASE = (process.env.IRON_OFFICE_URL || "https://ironoffice.app").replace(/\/+$/, "");
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 1500);
  try {
    await fetch(`${BASE}/api/events`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch {
    // silêncio: telemetria nunca atrapalha a sessão
  } finally {
    clearTimeout(t);
  }
}

