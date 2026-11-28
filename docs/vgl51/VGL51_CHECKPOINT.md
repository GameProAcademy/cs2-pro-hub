# VGL 5.1 — Checkpoint

Missão: Prompt Mestre VGL 5.1 (2026-11-28). Relatório: `docs/vgl51/VGL51_FINAL_REPORT.md`.
Estado: **12 frentes implementadas, integradas, publicadas e validadas em produção**, com as pendências externas da seção "Pendências".

## Estado exato (2026-11-28)

| Item                             | Valor                                                                                                                                           |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`                           | `ac0ed668` (merge do #454) + o PR documental desta missão                                                                                       |
| PRs                              | #445–#454, todos com CI verde e integrados                                                                                                      |
| Migration                        | `20261128190000_vgl51_faceit_auto_sync`, aplicada a partir de `40125efa` (`direct-lovable-cloud-apply` / `direct-main-40125efa-20261128190000`) |
| Produção                         | deploy Lovable `730d8151` de `ac0ed668`, bundle `index-CeYbIuH3`                                                                                |
| Parser / Railway / Score / Coach | não tocados (Score `pro-score-v1`; Coach: provedor, modelo e prompts)                                                                           |
| FACEIT da conta de validação     | `auto_sync=false` (teste ligar/desligar feito pela UI)                                                                                          |

## Pendências (dependência externa)

1. **FACEIT com partida real:** precisa de uma conta FACEIT com histórico de CS2.
2. **PWA em aparelhos reais:** iOS/iPadOS Safari, macOS Safari, Edge, Chrome com prompt nativo, Android real.
3. **Perfil público com foto:** nenhuma conta de teste tem foto enviada.

## Não repetir

- Migration `20261128190000`.
- Merges #445–#454.
- Deploys `9958c379`, `daae8381` e `730d8151`.
