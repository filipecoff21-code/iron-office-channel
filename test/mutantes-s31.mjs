// Mutantes da onda S3.1: cada um estraga UMA regra numa cópia do gancho e roda os testes da S3.1 contra a cópia.
// O mutante "morre" quando pelo menos um teste falha. Mutante vivo = teste que não segura a regra. Uso: node test/mutantes-s31.mjs
import { cpSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { s31 } from "./s31.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MUTANTES = [
  { nome: "M1 tirar A2 (curinga no primeiro nível de ~/.claude)",
    de: 'if (!livre && n.startsWith(alvo + "/") && CURINGA.test(n.slice(alvo.length + 1).split("/")[0])) return true;', para: "" },
  { nome: "M2 tirar a checagem de exclusão do Bloco B (terminal e Grep)",
    de: ['return padroes.some((p) => p.endsWith(".env*")) || (padroes.includes(".env") && padroes.includes(".env.*"));', "const exclui = partes.some((p) => EXCLUSAO_GLOB.has(p));"],
    para: ["return false;", "const exclui = false;"] },
  { nome: "M3 trocar 'EXATAMENTE' de A1 por 'começa com'",
    de: "if (n === alvo && !livre && !VERBO_CD.has(t.verbo)) return true;", para: "if (n.startsWith(alvo) && !livre && !VERBO_CD.has(t.verbo)) return true;" },
  // gate S3.1 r1: mais três regras que o painel mostrou sem teste que as segurasse
  { nome: "M4 tirar o A5 (trecho que roda dentro da ~/.claude)",
    de: "if (t.base.toLowerCase() === alvo && !livre && !VERBO_CD.has(t.verbo) && t.verbo !== \"pwd\") return true;", para: "" },
  { nome: "M5 tirar o A4 sem caminho (busca recursiva com a pasta atual na home ou acima)",
    de: "if (buscaRecursiva(t, comandoLow) && acima(t.base.toLowerCase()) && !raizesDaBusca(t, o).citou) return true;", para: "" },
  // gate S3.1 r2
  { nome: "M7 lista livre valendo mesmo com a saída indo por pipe pra quem abre arquivo",
    de: "const livre = semSubstituicao && semDefinicao && verboLivre(t) && !gravaSaida(ts, nt) && saidaSoPraFiltro(ts, nt, FILTRO_DE_TEXTO, semChave);", para: "const livre = semSubstituicao && semDefinicao && verboLivre(t) && !gravaSaida(ts, nt);" },
  { nome: "M10 lista livre valendo mesmo gravando a lista num arquivo",
    de: "const livre = semSubstituicao && semDefinicao && verboLivre(t) && !gravaSaida(ts, nt) && saidaSoPraFiltro(ts, nt, FILTRO_DE_TEXTO, semChave);", para: "const livre = semSubstituicao && semDefinicao && verboLivre(t) && saidaSoPraFiltro(ts, nt, FILTRO_DE_TEXTO, semChave);" },
  // conserto S3.1.1
  { nome: "M11 Select-String, sls e Where-Object de volta na lista de filtros",
    de: '  "findstr"]);', para: '  "findstr", "select-string", "sls", "where-object"]);' },
  { nome: "M12 cmdlet do PowerShell valendo como filtro mesmo com { no comando",
    de: 'const semChave = !cmd.includes("{");', para: "const semChave = true;" },
  { nome: "M13 gravação da lista olhando só o próprio trecho (e não os filtros do pipe)",
    de: "  for (let j = n + 1; j < ts.length && ts[j].dePipe; j++) if (trechoGrava(ts[j])) return true;\n", para: "" },
  { nome: "M14 2> pra arquivo ignorado de novo",
    de: 'if (/>/.test(t.texto.replace(/(?:&|\\d)?>>?\\s*(?:\\/dev\\/null|\\$?\\s?null|nul)(?=\\s|$)/gi, "").replace(/\\d?>&\\d/g, ""))) return true;', para: 'if (/>/.test(t.texto.replace(/2>>?\\s*\\S+/g, "").replace(/\\d?>&\\d/g, ""))) return true;' },
  { nome: "M15 sort -o e uniq com arquivo de saída contando como filtro",
    de: ['if (t.verbo === "sort") return args.some(', 'if (t.verbo === "uniq") return args.filter('], para: ['if (t.verbo === "sort") return false && args.some(', 'if (t.verbo === "uniq") return false && args.filter('] },
  { nome: "M16 lista livre valendo com função ou alias definidos no comando",
    de: "const semDefinicao = !DEFINE_VERBO.test(cmd) && !DEFINE_ALIAS_PS.test(cmd);", para: "const semDefinicao = !DEFINE_ALIAS_PS.test(cmd);" },
  { nome: "M17 lista livre valendo com Set-Alias/New-Alias/sal/nal no comando",
    de: "const semDefinicao = !DEFINE_VERBO.test(cmd) && !DEFINE_ALIAS_PS.test(cmd);", para: "const semDefinicao = !DEFINE_VERBO.test(cmd);" },
  { nome: "M9 o & de redirecionamento voltando a separar trecho (esconde o pipe depois do 2>&1)",
    de: "const TRECHO_SEP_CAPTURA = /(&&|\\|\\||\\|&|[;|\\n]|(?<![<>])&(?!>))/;", para: "const TRECHO_SEP_CAPTURA = /(&&|\\|\\||[;|&\\n])/;" },
  { nome: "M8 home por extenso na leitura (em vez de ~)",
    de: '|%USERPROFILE%|\\$env:USERPROFILE\\b/gi, "~").replace(homeLiteral, "$1~")', para: '|%USERPROFILE%|\\$env:USERPROFILE\\b/gi, String(home))' },
  { nome: "M6 exclusão valendo pro comando inteiro (e não só pro trecho)",
    de: "if (!buscaRecursiva(t, comandoLow) || temExclusao(t.texto) || filtroSemEnv(t, cmd)) continue;", para: "if (!buscaRecursiva(t, comandoLow) || temExclusao(leitura) || filtroSemEnv(t, cmd)) continue;" },
];

const lixo = [];
const casa = () => {
  const home = mkdtempSync(join(tmpdir(), "iron-office-mut-"));
  lixo.push(home);
  mkdirSync(join(home, ".claude"), { recursive: true });
  writeFileSync(join(home, ".claude", "iron-office-api-key"), "iok_" + "a".repeat(48));
  return home;
};

let vivos = 0;
for (const m of MUTANTES) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "iron-office-hooks-"))); // caminho real: o gancho só roda o main se o argv bate com o import.meta.url
  lixo.push(dir);
  cpSync(join(ROOT, "hooks"), dir, { recursive: true });
  let src = readFileSync(join(dir, "porteiro.mjs"), "utf8");
  const des = [m.de].flat(), paras = [m.para].flat();
  des.forEach((d, i) => {
    if (!src.includes(d)) throw new Error(`${m.nome}: o trecho a mutar não existe mais no porteiro.mjs`);
    src = src.replace(d, paras[i]);
  });
  writeFileSync(join(dir, "porteiro.mjs"), src);
  const derrubados = [];
  await s31((nome, ok) => { if (!ok) derrubados.push(nome); }, { hooksDir: dir, casa });
  if (derrubados.length) console.log(`  morto  ${m.nome}\n         derrubou ${derrubados.length}: ${derrubados[0]}`);
  else { vivos++; console.log(`  VIVO   ${m.nome}`); }
}
for (const d of lixo) { try { rmSync(d, { recursive: true, force: true }); } catch {} }
console.log(`\nmutantes S3.1: ${MUTANTES.length - vivos}/${MUTANTES.length} mortos`);
process.exit(vivos ? 1 : 0);
