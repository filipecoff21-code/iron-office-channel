// Mutantes da onda 100 (chat calado): cada um estraga UMA regra numa cópia do plugin e roda a suíte inteira contra a cópia.
// Morre quando algum teste "100 …" falha. Uso: node test/mutantes-100.mjs
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MUTANTES = [
  { nome: "M1 tirar a checagem de stop_hook_active (segura sempre: laço)", arq: "hooks/calado.mjs",
    de: "if (hook.stop_hook_active !== true) {", para: "if (true) {" },
  { nome: "M2 texto da mensagem no arquivo de pendentes", arq: ["src/server.mjs", "hooks/shared.mjs"],
    de: ["itens.push({ id: p.id, chat_id, ts: p.ts, sistema: p.sistema });", 'const o = { id: String(i.id), chat_id: String(i.chat_id ?? ""), ts: i.ts };'],
    para: ["itens.push({ id: p.id, chat_id, ts: p.ts, sistema: p.sistema, trecho: p.trecho });", 'const o = { ...i, id: String(i.id), chat_id: String(i.chat_id ?? ""), ts: i.ts };'] },
  { nome: "M3 tirar o filtro de sistema no gancho", arq: "hooks/shared.mjs",
    de: ".filter((i) => i && typeof i === \"object\" && !i.sistema && ", para: ".filter((i) => i && typeof i === \"object\" && " },
  { nome: "M4 servidor sem marcar a mensagem do sistema", arq: "src/server.mjs",
    de: "pendenteEntrou(chatId, m.id, content, system);", para: "pendenteEntrou(chatId, m.id, content);" },
  { nome: "M5 gancho sem conferir se o servidor está vivo", arq: "hooks/shared.mjs",
    de: "!Array.isArray(dado.itens) || !pidVivo(dado.pid)) return null;", para: "!Array.isArray(dado.itens)) return null;" },
];
let vivos = 0;
for (const m of MUTANTES) {
  const dir = mkdtempSync(join(tmpdir(), "mut100-"));
  cpSync(ROOT, dir, { recursive: true, filter: (s) => !s.includes("node_modules") && !s.includes("/.git") && !s.includes("_auditoria") });
  symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
  const arqs = [].concat(m.arq), des = [].concat(m.de), paras = [].concat(m.para);
  let ok = true;
  des.forEach((de, k) => {
    const a = join(dir, arqs[Math.min(k, arqs.length - 1)]);
    const txt = readFileSync(a, "utf8");
    if (txt.split(de).length !== 2) { ok = false; console.log(`  ERRO ${m.nome}: trecho não achado uma vez em ${a}`); }
    writeFileSync(a, txt.replace(de, paras[k]));
  });
  if (!ok) { vivos++; continue; }
  const r = spawnSync("npm", ["test"], { cwd: dir, encoding: "utf8", timeout: 900_000 });
  const mortos = (r.stdout || "").split("\n").filter((l) => /FALHOU\s+100 /.test(l));
  if (mortos.length) console.log(`  morto  ${m.nome}  (${mortos.length}: ${mortos[0].trim()})`);
  else { vivos++; console.log(`  VIVO   ${m.nome}`); }
  rmSync(dir, { recursive: true, force: true });
}
console.log(`\nmutantes 100: ${MUTANTES.length - vivos}/${MUTANTES.length} mortos`);
process.exit(vivos ? 1 : 0);
