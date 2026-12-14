# CS2 PRO — Server Parser Lab 1.1 — Relatório: homologação controlada, revisão e gates

**Data:** 2026-12-14 (America/Sao_Paulo).

**Branch:** `lab/server-parser-optimization-1-0`. Draft PR #635.

**Regras seguidas nesta missão:**

- produção, `main`, Lovable Cloud, banco, PGMQ, Storage, upload, extensão, contratos e Metrics Engine **intactos**;
- **nenhum custo criado**;
- **nenhuma demo apagada, movida ou modificada**.

Estados: **PASS · PARTIAL · FAIL · BLOCKED · NOT TESTED**.

## Documentos desta missão

| Fase | Documento                                                                                                                        |
| ---- | -------------------------------------------------------------------------------------------------------------------------------- |
| 1    | `SERVER_PARSER_LAB_1_1_TECHNICAL_REVIEW.md` — revisão técnica para leitura humana                                                |
| 3    | `SERVER_PARSER_LAB_1_1_INGESTION_INTEGRATION.md` — fluxo A→K e as 10 perguntas                                                   |
| 4    | `SERVER_PARSER_LAB_1_1_PARENT_PROCESS.md` — o processo pai medido                                                                |
| 5–6  | `SERVER_PARSER_LAB_1_1_HOMOLOGATION_PLAN.md` — plano de 8 vCPU, matriz e custos                                                  |
| 7    | `SERVER_PARSER_LAB_1_1_ROLLBACK.md` — procedimento de rollback                                                                   |
| 2    | Atualizações nos documentos do Lab 1.0, marcadas como "Atualização Lab 1.1" ou "Nota de conferência", com o histórico preservado |

## Fase 0 — Estado real (conferido nesta missão, não no checkpoint)

| #   | Item                                | Evidência                                                                                                                                                                                                                                            | Estado      |
| --- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| 1   | PR #635                             | open, **draft: true**, merged: false, mergeable_state clean, 0 revisões, 0 comentários (GitHub API, 2026-12-14)                                                                                                                                      | PASS        |
| 2   | Branch / base / head                | `lab/server-parser-optimization-1-0` → `main`; head `6b59c67e6a13…`; 3 commits: `91361edc`, `d7cb7a4d`, `6b59c67e` (remoto = local)                                                                                                                  | PASS        |
| 3   | Continua draft, não mesclado        | sim                                                                                                                                                                                                                                                  | PASS        |
| 4   | CI do head                          | **5/5 SUCCESS**, workflow run `49205248305`: Main required gates (`151384448075`), CS2 parser tests (`151371900621`), Contract-sensitive parser tests (`151371899859`), F553 R11.2 EXECUTION (`151371899820`), Web tests/lint/build (`151371899695`) | PASS        |
| 5   | `main`                              | `f5e774a0` (#628, 2026-12-12), sem mudança desde o relatório final do Lab 1.0; `services/cs2-demo-parser` em `main` idêntico a `4f7466ec` (diff vazio)                                                                                               | PASS        |
| 6   | Produção (Railway, somente leitura) | `cs2-demo-parser`: deployment `c372485e` SUCCESS, commit `4f7466ec`, "can roll back"                                                                                                                                                                 | PASS        |
| 7   | Arquivos do laboratório             | 14 documentos do Lab 1.0 presentes; árvore de trabalho limpa antes desta missão                                                                                                                                                                      | PASS        |
| 8   | Motor A = oficial                   | 25/25 arquivos com SHA-256 igual aos blobs de `4f7466ec` (sem `tests/` e `docs/`)                                                                                                                                                                    | PASS        |
| 9   | Motor B isolado                     | nada em `services/`, `src/`, `supabase/` ou nos workflows referencia `lab/server-parser`; o PR só altera `lab/server-parser/**`, `docs/server-parser/**` e o checkpoint                                                                              | PASS        |
| 10  | Mudanças após o relatório final     | nenhuma no PR, em `main` ou na produção. **Fora do PR:** o serviço de laboratório `parser-lab` agora roda outra frente (branch `lab/parser-lab-4-0`, deploy 2026-12-14 00:00). Não foi tocado                                                        | informativo |

## Fase 2 — Documentação conferida

| Correção                                                                                               | Onde                                          |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| CI: a F553 "em andamento" virou o resultado atual (5/5 SUCCESS, SHA e run), com o histórico mantido    | `FINAL_REPORT` §R, `PRODUCTION_PROMOTION` G14 |
| Números das primeiras medições (T1–T5) reconciliados com o perfil de máquina ociosa                    | `RESEARCH`, nota de conferência               |
| Critério de promoção que faltava: build com lock                                                       | `PRODUCTION_PROMOTION`, atualização Lab 1.1   |
| Afirmação sobre upload/extensão confirmada no código, com detalhe novo: a extensão não envia o arquivo | `INGESTION_INTEGRATION`, último parágrafo     |

Nenhum resultado histórico foi apagado ou reescrito.

## Fase 8 — Pasta temporária `Downloads\_cs2pro_server_parser_lab_tmp\` (somente leitura)

| Arquivo                                   | Bytes       | SHA-256             |
| ----------------------------------------- | ----------- | ------------------- |
| `<arquivo original de D27>.part.00` (D27) | 240.000.000 | `dacf3518…0a3ba9`   |
| `<arquivo original de D27>.part.01` (D27) | 233.748.061 | `82b039ac…5d368e03` |
| `<arquivo original de D27>.sha256`        | 65          | contém `0caa7c97…`  |
| `<arquivo original de D26>.part.00` (D26) | 240.000.000 | `9b85983f…066b4715` |
| `<arquivo original de D26>.part.01` (D26) | 175.821.339 | `58e4b4a7…dd88c7f0` |
| `<arquivo original de D26>.sha256`        | 65          | contém `5aa76d2e…`  |

**Conferências, feitas no próprio computador e sem copiar nada:**

- **D27:** as partes remontadas dão `0caa7c97…e8ae3d`, igual ao original `<arquivo original de D27>` (473.748.061 bytes, modificado em 2026-09-08, antes do laboratório).
- **D26:** as partes remontadas dão `5aa76d2e…48ba5f`, igual ao original `<arquivo original de D26>` (415.821.339 bytes, modificado em 2026-11-24, antes do laboratório).
- **Os originais estão intactos.**

**As partes ainda são necessárias? Não.**

- O ambiente de laboratório tem cópias completas e conferidas das duas demos.
- Se esse ambiente for perdido, as partes podem ser geradas de novo a partir dos originais.

**Pode ser apagado com segurança:** a pasta `_cs2pro_server_parser_lab_tmp` inteira (6 arquivos, 889.569.530 bytes). **Não apagar** os dois originais em `Downloads`.

A exclusão depende da autorização explícita do dono.

## Achados novos desta missão

| #   | Achado                                                                                                                                                                          | Evidência                                                      | Impacto                                                                                                                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1  | **Build sem lock.** O Dockerfile de produção instala só as dependências diretas fixadas. O pandas 3.1.2 já está no PyPI, então um rebuild hoje traria uma versão não comprovada | PyPI (2026-12-14); `services/cs2-demo-parser/requirements.txt` | Com pandas 3.1.2: A dá os mesmos dados (public-test60); B fecha a trava e perde o ganho principal (−13% de tempo em vez de −48%). **Afeta também a produção atual em qualquer rebuild** |
| N2  | **Pico do pai ≈ 5,1× o arquivo de resultado**, com `str` de 2 bytes por caractere: 3.577 MiB na D27                                                                               | `parent_probe.py`, 9 medições                                  | Depois de B, o pai é o segundo maior consumidor de memória                                                                                                                              |
| N3  | **A gravação do RAW no pai leva 9 a 70 s** (uma única thread)                                                                                                                   | `parent_probe.py`, cProfile                                    | Novo gargalo depois de B: ~55% está em `zlib.compress` por linha, só para conferir o limite (experimento P1 proposto)                                                                   |
| N4  | **HOT e RAW iguais entre A e B**: SHA-256 do HOT, SHA-256 dos chunks e `root_digest`                                                                                            | `parent_probe.py` em public-test60 e D01                       | Itens 8 e 9 da matriz parcialmente cobertos, sem custo                                                                                                                                  |
| N5  | **Troca de revisão:** promover exige uma nova revisão `git:` no app e no Railway; os jobs já processados passam a aparecer como "parser antigo"                                 | `src/lib/pipeline/parser/adapter.ts`, `parserUpgrade.ts`       | Decisão de produto antes da promoção                                                                                                                                                    |

## Fase 9 — Decisão técnica

| Critério        | Estado              | Base                                                                                                                               |
| --------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Equivalência    | **PASS**            | 28/28 byte a byte com o código final; 174 frames do lote conferidos; HOT e RAW iguais em 2 demos                                   |
| Integridade     | **PASS**            | escrita atômica inalterada; SHA da demo conferido em cada execução; originais intactos                                             |
| Compatibilidade | **PARTIAL**         | contratos iguais; **N1** (build com lock) e **N5** (troca de revisão) pendentes                                                    |
| Upload normal   | **BLOCKED**         | sem mudança necessária, mas sem teste ponta a ponta: exige app + Supabase apontando para B (não existe staging; produção proibida) |
| Extensão Chrome | **BLOCKED**         | idem; a extensão delega ao upload da página                                                                                        |
| Filas           | **NOT TESTED**      | o protocolo da PGMQ não muda; não há teste com a ponte real                                                                        |
| Recuperação     | **PARTIAL**         | timeout, morte do filho e limite de memória têm o mesmo desfecho em A e B; recuperação da fila não testada                         |
| Concorrência    | **PARTIAL**         | 1/2/4 jobs só em 2 vCPU                                                                                                            |
| Memória         | **PARTIAL**         | filho −18% a −30%; pai medido (N2) e inalterado por B; RSS total do serviço não medido (sem cgroup aqui)                           |
| Desempenho      | **PASS** (2 vCPU)   | −48% a −66% de tempo; rodada intercalada confirma                                                                                  |
| 8 vCPU          | **NOT TESTED**      | exige o serviço temporário pago                                                                                                    |
| Revisão humana  | **BLOCKED**         | nenhuma revisão humana no #635 (0 revisões). A revisão técnica desta missão não a substitui                                        |
| Rollback        | **PARTIAL**         | procedimento documentado e versão anterior conferida; não exercitado                                                               |
| Custo           | **PASS** (estimado) | teto de ~US$ 1,39 para 4 h de homologação; custo por demo do parse cai ~66–71% (estimativa)                                        |

**Decisão: o motor B NÃO está aprovado para produção.** Critérios obrigatórios continuam pendentes:

- revisão humana;
- upload e extensão;
- 8 vCPU;
- build com lock;
- rollback exercitado.

**O motor B está pronto para homologação controlada**, se o dono autorizar.

## Gate de autorização (parada obrigatória)

Esta missão parou aqui. Nada foi criado.

Para a homologação, é preciso uma **autorização explícita** com:

1. **criar** o serviço temporário `parser-homolog` (8 vCPU / 8 GB, volume de 10 GB) no projeto de laboratório, com teto de **4 horas e US$ 1,50**, apagado no mesmo dia;
2. **escolher a opção de demos:**
   - H-1: só a demo pública;
   - H-2: a demo pública + D01, D11, D23, D26, D27, apagadas no fim.

Silêncio, continuidade da conversa ou aprovação deste relatório **não** contam como autorização.
