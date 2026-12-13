# Checkpoint — CS2 PRO PARSER LAB 2.0 (2026-12-13)

O checkpoint de continuidade do repositório (`docs/CS2_PRO_CONTINUITY_CHECKPOINT.md`) fica na
`main`, que esta missão é proibida de alterar. Este arquivo cumpre esse papel **só para o
laboratório**, dentro da branch experimental.

## Estado inicial (fase 0, 09:50 BRT)

- main `f5e774a0`.
- PRs #604, #612, #619, #625, #629, #630 e #631 abertos, em Draft e sem merge; #631 com head
  `ff4e5593`.
- Produção: deployment `c372485e`, commit `4f7466e`, de 2026-11-25.
- Laboratório: deployment `1c9895f1` (1.0), dormindo, sem variáveis de janela de aceitação, limite
  de 128 MiB ativo.
- Fatura: uso de US$ 2,28.

## Estado atual

- Branch `lab/parser-lab-2-0`, criada a partir de `lab/parser-lab-1-0` @ `ff4e5593`. PR Draft #632,
  com base `lab/parser-lab-1-0`.
- Commits da missão:
  - `70865819`: benchmarks, memória separada, recuperação e interface;
  - `860ebd24`: progresso desatualizado;
  - `4641c87b`: contador de recuperação no log de eventos;
  - `c853996a`: configurações separadas e documentos;
  - `4839b4b6`: documentos;
  - `74e6c274` e `d3868885`: correções da revisão independente.
- Laboratório no Railway: serviço `parser-lab` seguindo `lab/parser-lab-2-0`, com `watchPatterns`
  restritos ao laboratório.
- Próximo passo, se a missão continuar:
  - medir demos reais de ~80, ~100, ~120 MB e perto de 128 MiB quando existirem;
  - repetir o Chrome em primeiro plano, só com a aba do laboratório;
  - testar numa máquina de 8 GB;
  - usar `compare` quando sair uma nova versão de motor.
