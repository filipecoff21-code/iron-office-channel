// Iron Office — gancho Stop do "chat calado" (0.46.0, onda 100).
// Quando a vez do Claude termina e ficou mensagem do aluno sem resposta no chat (a fila do lote, que o servidor do
// canal grava em ~/.iron/office-pendentes.json só com ids e horários), o gancho:
//   1ª vez (stop_hook_active falso): segura o fim UMA vez e manda o Iron responder pelo reply;
//   2ª vez (stop_hook_active verdadeiro): não segura de novo (sem laço) e avisa o site com o sinal SemResposta, que
//   leva SÓ o id da mensagem. Sai mesmo com o feed desligado, sem pasta e sem texto.
// Sem pendente, fora do canal (IRON_OFFICE_CHANNEL ≠ 1) ou com qualquer erro: não faz nada. Sai 0 SEMPRE.
import { semResposta, sinal, readKey, hookVersion, post, MOTIVO_CALADO } from "./shared.mjs";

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
  if (process.env.IRON_OFFICE_CHANNEL !== "1") return;
  let hook;
  try {
    hook = JSON.parse(await readStdin());
  } catch {
    return;
  }
  if (!hook || typeof hook !== "object") return;
  const p = semResposta();
  if (!p) return;
  if (hook.stop_hook_active !== true) {
    process.stdout.write(JSON.stringify({ decision: "block", reason: MOTIVO_CALADO(p.id, p.chat_id) }));
    return;
  }
  const key = readKey();
  if (!key) return;
  const vida = sinal({ hook_event_name: "SemResposta", message_id: p.id });
  await post(key, {
    ...vida,
    tool_response: null,
    is_error: false,
    cwd: null,
    session_id: typeof hook.session_id === "string" ? hook.session_id : null,
    hook_version: hookVersion(),
  });
}

main()
  .catch(() => {})
  .finally(() => process.exit(0));
