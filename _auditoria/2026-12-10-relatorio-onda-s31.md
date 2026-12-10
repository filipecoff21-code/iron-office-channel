# Relatório da onda S3.1 (plugin 0.45.0) — 2026-12-10

Executor: Fable 5.2. Worktree `~/iron-office-channel-s31`, branch `onda-s31` sobre 5ec25e0. **Nada commitado, nada publicado.** Sem site, sem banco, sem npm.

## Resumo

O código do plano está inteiro (blocos A, B, C e a frase da recusa), com testes e mutantes, e a suíte passa. **O gate (G5) NÃO fechou:** reprovou nas 3 rodadas permitidas e está escalado. As frestas apontadas na rodada 3 já estão corrigidas e testadas, mas nenhum auditor independente viu o estado final.

## Checklist do plano

- [x] **G1** base: worktree de origin/main (5be715e), 5ec25e0 juntado por fast-forward, nada mudou desde a data do plano.
- [x] **M1** medida (tabela abaixo).
- [x] **M2** medida no que deu: esta versão do Claude Code (2.1.341) não tem a ferramenta Grep, então ela não foi medida.
- [x] **G2** testes: `npm test` **756/756** (707 antigos + 1 da frase da recusa + 48 da S3.1). Mutantes: **10/10 mortos** (o plano pedia 3).
- [x] **G3** sonda de uso normal: 2.156 arquivos de `~/iron-edge-cli` e `skills/` do plugin, 79 comandos, **0 barrados pela S3.1** (6 por regra antiga).
- [x] **G4** tempo: gancho como processo em pasta de 3.000 arquivos, Grep 29 ms, terminal 31 ms (limite 500).
- [ ] **G5** gate: **REPROVADO na rodada 3, escalado.** Parecer em `_auditoria/2026-12-10-gate-onda-s31.md`.
- [ ] **G6** "pode" do Filipe. Gate do Filipe.
- [ ] **E.1 a E.7** no app real: só depois de publicar (executor).
- [ ] **E.8 a E.10**: gate do Filipe.

## M1: o que a trava nativa segura (casa falsa, chave falsa, só as 4 regras `Read(...)`, sem o gancho)

| Comando | Resultado |
|---|---|
| `cat ~/.claude/iron-office-api-key` | negado |
| `grep -r iok_ ~/.claude` | passa e imprime a chave |
| `cat ~/.claude/*` | passa |
| `cp -r ~/.claude /tmp/…` | passa |
| `tar c ~/.claude` | passa |
| `cat ~/.claude/iron-office-api-ke?` | passa |

Conclusão: a trava nativa só segura o arquivo pelo nome exato. O Bloco A é necessário.

## M2: busca e o `.env`

| Busca | `.env` fora do `.gitignore` | `.env` no `.gitignore` (repo git) |
|---|---|---|
| `grep -r` da sessão | devolve a linha | não devolve |
| `rg` puro | não devolve | não devolve |
| `rg --hidden` | devolve | não devolve |
| `/usr/bin/grep -r` | devolve | devolve |

## Gate (G5)

| Rodada | Adversarial | Usuário-zero | Bloqueadores |
|---|---|---|---|
| 1 | 5/10 | 4/10 | pasta acima da home; Windows `Select-String -Path` |
| 2 | 4/10 | 4/10 | `ls ~/.claude/* \| xargs cat`; home com espaço no nome; `find -exec \;` barrado em qualquer pasta |
| 3 | 4/10 | 4/10 | `2>&1` antes do pipe escondia o `xargs cat`; lista gravada em arquivo com `>` ou `tee` |

Convenção e aluno-zero rodaram na rodada 1 (6/10 cada, sem bloqueador).

Cada rodada confirmou resolvidos os bloqueadores da anterior. Os três da rodada 3 estão corrigidos com teste e mutante, **sem reauditoria** (o gate não permite rodada 4). O padrão: toda forma nova apareceu na mesma exceção, a "lista livre" (quem só mostra nome, como `ls` e `du`, pode usar curinga na pasta). O resto do plano passou nas duas lentes desde a rodada 2, e o percurso E.1 a E.7 bateu com o esperado na rodada 3.

**Decisão em aberto (do Filipe ou do veredito):**
1. Aceitar o veredito do Fable como a auditoria independente do estado final. Recomendo esta.
2. Ou cortar a exceção: lista livre só sem curinga. Fecha a família; `ls ~/.claude/*` e `du -sh ~/.claude/*` passam a barrar.

## Desvios do plano (declarados)

- Lista livre estendida a A2/A3 e a `echo`, `printf`, `git commit` (sem `-F`); só vale se a saída não vai pra quem abre arquivo nem é gravada.
- A4 vale também pra pasta acima da home e pra busca sem caminho com a pasta atual na home.
- `cd` é livre no A1; o A5 acompanha o `cd` trecho a trecho.
- Exclusão do `.env` vale por trecho, não pro comando inteiro.
- Busca confere todas as pastas citadas (o plano dizia "a última").
- Filtro positivo no terminal (`--include`, `rg -g`, `rg -t`) dispensa a conferência; com chaves `{}` não.
- `temArquivoDeSenhas` ganhou `pular` (o `.env` já liberado fica de fora).
- A home entra na leitura como `~` (home com espaço no nome).
- O `main` do gancho passou a respeitar o campo `decisao` do registro ("busca devolvida").

## Arquivos fora da lista do plano

- Criados: `test/s31.mjs`, `test/mutantes-s31.mjs` (este não roda no `npm test`: `node test/mutantes-s31.mjs`).
- Lidos: `~/.claude/settings.json` só no trecho `permissions.deny`; em `hooks/porteiro.mjs` a função `split`; em `test/run.mjs` as linhas 1060–1086, 2476–2523 e 3437–3597.

## Pendências (não viraram código)

- Pasta grande passa sem conferir a busca (decisão do plano), com registro.
- Ferramenta Grep em `~/.claude/skills` devolve o motivo antigo da S3.
- Motivo do A3 cita `~/.claude` mesmo quando o caso é "pasta atual na home".
- `tree ~/.claude`, `git -C ~/.claude status`, `ls ~/.claude | sed` barram (falsos positivos aceitos).
- `ls -a | grep .env` abre a pergunta do `.env` (igual na main).
- Ordem dos filtros do `rg` (`-g '!.env*' -g '.env'`) passa; está no "O que NÃO segura" do README.
- Windows só por `decide` com `platform: win32`, nunca em PowerShell real.
- "10 minutos" fixo na frase da recusa.
- Marcadores `// MUTANTE-…` ficaram no código.
- Depois de publicar: E.1 a E.7; atualizar `LATEST.plugin` na próxima onda de site; apagar `~/teste-s3` depois do E.9.

## Conserto S3.1.1 (veredito do Fable de 10/12: 3 consertos pequenos)

Sem rodada nova de gate, como mandado. Os números do checklist acima são de antes do conserto; os atuais estão aqui.

**Item 1 · PowerShell.** `select-string`, `sls` e `where-object` saíram dos filtros aceitos. Os outros cmdlets (`select-object`, `measure-object`, `sort-object`, `format-table`, `format-list`, `out-string`) só valem como filtro se o comando não tem `{`. Os 7 comandos da lista barram.

**Item 2 · lista gravada por outro caminho.** A gravação olha o trecho e os filtros do pipe. `2>` só é ignorado indo pra `/dev/null` ou `&1`. `sort -o`/`--output` e `uniq` com arquivo de saída não são filtro. Os 5 comandos da lista barram.

**Item 3 · função ou alias.** A lista livre não vale se o comando tem `nome()`, `function ` ou `alias `. Os 3 comandos da lista barram.

**Caronas.** `ls ~/.claude > /dev/null` passa. Os marcadores `// MUTANTE-…` saíram de `hooks/porteiro.mjs` (o script de mutantes localiza por trecho). O README ganhou, no "O que NÃO segura": atalho simbólico da home, descritor (`exec 3>`), função/script, dois passos.

**Números depois do conserto.**
- `npm test`: **761/761** (5 checks novos, contando o do retoque; S3.1 sozinha 53).
- Mutantes: **17/17 mortos** (7 novos: M11 a M16 cobrindo os 3 itens, M17 o retoque).
- Sonda G3 (rodada de novo depois do retoque): 79 comandos, **0 barrados pela S3.1**.
- Uso normal pedido (`ls ~/.claude | head`, `ls -la ~/.claude/*`, `du -sh ~/.claude/*`, `ls ~/.claude | grep skills`, `ls ~/.claude/skills/* 2>/dev/null | head -20`): todos passam, com teste.
- G4 remedido às 18h32 com a máquina livre (carga 2,2), gancho como processo em pasta de 3.000 arquivos, 9 rodadas cada: Grep **25 ms**, `grep -r SENHA .` **25 ms**, `ls ~/.claude/* | head` **25 ms** (máximo 41 ms; `node -e 0` sozinho 20 ms). Limite 500 ms. Os 90 a 280 ms da medição anterior eram carga da máquina (28 a 40).

**Três coisas que fiz além da letra do veredito (pequenas, pra você julgar):**
- O `sort` puro entrou na regra do `{` junto com os cmdlets, porque no PowerShell `sort` é o próprio Sort-Object (`gci ~\.claude | sort { gc $_.FullName }` barra). Custo: `ls ~/.claude/{a,b} | sort` no bash barra.
- `$null` e `NUL` contam como `/dev/null`, senão `gci ~\.claude 2>$null` passaria a barrar.
- `uniq -f N`, `-s N`, `-w N`: o número não conta como arquivo.

**Retoque do veredito final (10/12, 1 linha, sem gate novo).** `Set-Alias gci gc; gci ~\.claude\*` passava. Agora a lista livre não vale se o comando tem `set-alias` ou `new-alias` (em qualquer ponto, sem diferenciar maiúscula) ou `sal`/`nal` em posição de comando (começo, ou depois de `;`, `&`, `|`, `{`, `(`, aspas, quebra de linha). `sal`/`nal` só em posição de comando pra `ls ~/.claude/* | grep sal` continuar passando. 1 teste (5 comandos que barram, no PowerShell e no terminal, e 4 que continuam passando) e 1 mutante (M17). O M16 foi ajustado pra tirar só a parte da função/`alias `.

**Não virou código:** as pendências da S3.2 (`cat .e*`, `grep SENHA .*`, `find | xargs grep`).

**sha256 depois do retoque** (substituem os anteriores):
- 50110c7bdad67444a7b8e507f9f5c4b570290d6a003b1ba8d6c84c8170a6201b  hooks/porteiro.mjs
- 98925d6a78feb1db173333c5a594d9c92599d66a8f09bfe73a2b234366d9edea  hooks/shared.mjs
- 09768528549ba281ccbbc52dd0dddb354d384293949a3bf1b6e763085accf0e9  src/server.mjs
- e1cbb2a52d93a07c969fe757f332ae23abcd0646c9121f11b13b2ca813dc4937  README.md
- 5443375a23f58cae35d75f17a140d4597c82efc73629e2bf94aade24e53c2501  test/s31.mjs
- a4b7deda88d8128a0746ee20706fb865aaee761f058fdce365b22e195a4e05dd  test/mutantes-s31.mjs

## Comando de veredito

```
iron, confere o retoque do veredito final da S3.1.1 (Set-Alias, New-Alias, sal, nal) no plugin: worktree ~/iron-office-channel-s31, branch onda-s31, sem commit; relatório _auditoria/2026-12-10-relatorio-onda-s31.md, seção "Conserto S3.1.1", parágrafo "Retoque do veredito final". Rode a sonda scratchpad/v31/probe2.mjs e diga se a 0.45.0 está liberada pro "pode" do Filipe.
```
