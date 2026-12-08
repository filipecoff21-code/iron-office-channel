# GATE — lente ALUNO-ZERO · plugin iron-office 0.43.0 (onda 93) — 2026-12-08 — condição 6 do veredito
fonte: branch onda93-sinal-de-vida (sobre 01ee016) · checklist ~/iron-office-channel/_auditoria/checklist-aluno-zero.md · subagente sonnet, contexto limpo
Resultado: APROVADO · nota 8,5/10 · 0 BLOQUEADOR

Rodado de verdade (HOME temporário, chave falsa, servidor local gravando o corpo):
- StopFailure com e-mail, caminho, sk-ant-api03-…, Bearer e "seu pedido das 14:30" no texto → saiu só {error:"rate_limit", code:"429"}, is_error, cwd null; nenhum texto; o horário solto NÃO saiu (condição 1 conferida).
- "resets 3pm" → resets_at 15:00. error com e-mail/token → "unknown".
- nulo, campo ausente, objeto no lugar de string, JSON inválido, [] e null → saída 0, sem exceção.
- QuotaResumed → tool_input {}. idle_prompt → 0 envios. Sem IRON_OFFICE_CHANNEL → 0 envios. PostToolUse com feed desligado → 0 (a exceção não abre o feed comum).

| Sev | Achado | Correção |
|-----|--------|----------|
| IMP | lista "o que sai da máquina" do README não citava o aviso novo | CORRIGIDO: item novo na lista |
| IMP | "levam só" omitia session_id e hook_version | CORRIGIDO: frase cita os dois |
| IMP (pré-existente, fora da onda) | LICENSE MIT × checklist (uso pessoal) / /termos | registrado pro Filipe |
| POL | "volta" como contexto pode pegar texto do Iron ("volta às 14:30") | MANTIDO: é a lista exata da condição 1 do veredito; sai no máximo um HH:MM errado, nunca texto |
| — | 7 (2FA/provenance): publicação manual por git push, sem provenance; 2FA não verificável daqui | registrado |

Preflight depois das correções: npm test 705/705 (rodado sozinho; uma rodada concorrente com o auditor deu 5 falhas no bloco de instruções, não reproduzidas).
