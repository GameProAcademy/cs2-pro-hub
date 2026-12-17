# CS2 PRO — proteção das evidências RAW permanentes no R2 (proposta, W7)

> **Proposta para decisão do dono. Nada foi ativado.** Nenhuma regra de _bucket lock_, cópia
> ou mudança de política foi aplicada (estado lido em 17/12/2026 às 06:40 UTC: `lock.rules = []`
> nos 6 buckets).

## 1. O que existe hoje (comprovado)

| Bucket                                                     | Objetos | Tamanho  | Conteúdo                                                   | Proteção hoje                                                          |
| ---------------------------------------------------------- | ------- | -------- | ---------------------------------------------------------- | ---------------------------------------------------------------------- |
| `cs2pro-raw-evidence`                                      | 4.866   | 628,4 MB | RAW de produção (55 manifestos + 4.811 chunks, do Lovable) | nenhuma                                                                |
| `cs2pro-raw-evidence-staging`                              | 301     | 43,8 MB  | RAW do staging                                             | nenhuma                                                                |
| `cs2pro-demos-staging`                                     | 5       | 1,53 GB  | `.dem` em retenção de 6 h                                  | lifecycle (`abort-incomplete-multipart-1d`, `orphan-demo-backstop-5d`) |
| `gamepro-backups`                                          | 33      | 48,3 MB  | dumps cifrados (30 dias)                                   | lifecycle 30 dias                                                      |
| outros (`cs2pro-media-staging`, `gamepro-academy-private`) | 25      | 3,5 MB   | —                                                          | —                                                                      |

**Total na conta: cerca de 2,25 GB**, dentro dos 10 GB-mês grátis do R2.

Quem pode apagar evidência RAW hoje:

1. **O gateway `gamepro-r2-gateway` não pode.** Ele não expõe `DELETE` (`r2gw/worker.js:3`). Um `PUT` numa chave existente com conteúdo diferente devolve `409`, e com o mesmo conteúdo devolve `200` sem gravar de novo (`r2gw/worker.js:86-92`).
2. **O Worker do app pode**, pelo binding `EVIDENCE`. Hoje só há um caminho de exclusão: a exclusão de conta em modo **erase** apaga o prefixo do usuário (`src/lib/account/accountDeletion.server.ts:67-68`, via `compatRemovePrefixR2`).
3. **O modo erase só é escolhido** quando a conta **não** tem registro em ledger imutável (`raw_admission_decisions`, `h3e_attempt_authorizations`, `canonical_match_quarantine`). Com registro, a conta é **anonimizada** e o RAW fica (`supabase/migrations/20261209110000_account_lifecycle.sql:342`).
4. **Medido no `cs2pro`:** de 6 usuários com RAW, **1** cairia no modo erase, e 11 de 60 artefatos não têm decisão de admissão.
5. **Qualquer pessoa com token da Cloudflare com permissão de R2** pode apagar. Esse é o risco de erro humano ou de token vazado.

### Reconciliação banco × R2 (comprovada em 17/12/2026, ~07:05 UTC, só leitura)

Para cada era, o mesmo digest foi calculado dos dois lados: SHA-256 da lista ordenada (`COLLATE "C"`) de `caminho:tamanho` de cada chunk, e da lista de caminhos de manifesto.

- **Banco:** `raw_evidence_chunks.storage_path:byte_size` e `raw_evidence_artifacts.manifest_storage_path`.
- **R2:** chaves e tamanhos listados pela API da Cloudflare, sem o prefixo `cs2-raw-evidence/`.

| Origem                                            | Chunks | Digest dos chunks (banco = R2)        | Manifestos | Digest dos manifestos (banco = R2)    |
| ------------------------------------------------- | ------ | ------------------------------------- | ---------- | ------------------------------------- |
| Era Lovable → `cs2pro-raw-evidence`               | 4.811  | `f606fff9…29cf73` = `f606fff9…29cf73` | 55         | `e2e84bc4…91e7b` = `e2e84bc4…91e7b`   |
| Testes do staging → `cs2pro-raw-evidence-staging` | 296    | `0ac55a04…40d7d3` = `0ac55a04…40d7d3` | 5          | `c2b46bdf…65b3de` = `c2b46bdf…65b3de` |

**Conclusão comprovada:** todo chunk e todo manifesto referenciado no banco existe no R2 com o tamanho exato, e não há objeto sobrando nos dois buckets (4.866 = 4.811 + 55; 301 = 296 + 5). Este é o método da reconciliação diária proposta em F. É também a linha de base para a verificação das 10:45: o digest do staging tem de continuar igual.

## 2. Requisitos

- Impedir a perda **acidental** de RAW: erro de script, token, operador ou bug.
- **Não quebrar** a exclusão de conta em modo erase (direito de exclusão).
- **Não interferir** na retenção de 6 h das demos. As demos ficam em **outro bucket**, e locks valem por bucket ou prefixo.
- Ter recuperação documentada.
- **Custo zero ou aprovado pelo dono.**

## 3. Alternativas

| #   | Mecanismo                                                                                                                                                                                                                                                                             | Protege contra                                                                 | Custo (tabela do R2, 17/12)                                                                                                                                                                                                       | Compatibilidade                                                                                                                                                                                                                                                                 | Limitações                                                                                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A   | **Bucket lock `Indefinite`** em `cs2pro-raw-evidence`                                                                                                                                                                                                                                 | exclusão e sobrescrita por qualquer caminho: app, token, lifecycle             | a documentação **não cita preço** (hipótese: sem custo; confirmar na fatura)                                                                                                                                                      | **Quebra o modo erase**: a exclusão de conta recebe `409`/`ObjectLockedByBucketPolicy`, faz 5 tentativas e o job termina em `failed`. A conta (1 de 6 hoje) não seria excluída. Gravação nova e reenvio idempotente continuam funcionando (o gateway não regrava a mesma chave) | regras podem ser removidas por quem tem permissão de editar a configuração do bucket: protege contra acidente, **não** contra um administrador; com regra ativa o bucket não pode ser esvaziado |
| B   | **Bucket lock por idade** (ex.: 30 dias)                                                                                                                                                                                                                                              | perda de evidência recente (≤ 30 dias)                                         | idem A                                                                                                                                                                                                                            | erase só fica bloqueado nos primeiros 30 dias. Como só contas **inativas** são excluídas, o conflito é improvável                                                                                                                                                               | **não protege** a evidência antiga, que é a maior parte                                                                                                                                         |
| C   | **Cópia para um bucket-cofre** (`cs2pro-raw-evidence-vault`), feita pelo `db-backup` com token só de leitura na origem e só de escrita no cofre; uma exclusão na origem só vale no cofre **30 dias depois**, e só se houver `account_deletion_jobs` em modo erase para aquele usuário | exclusão acidental na origem (há 30 dias para recuperar); token vazado do app  | armazenamento: +0,67 GB (total ≈ 2,9 GB, **dentro dos 10 GB grátis**); cópia inicial ≈ 5.200 `CopyObject`/`PUT` Classe A (**dentro de 1 milhão/mês grátis**); Railway: alguns minutos por dia no serviço que já existe (centavos) | compatível com erase (exclusão diferida e documentada) e com a retenção de demos (outro bucket)                                                                                                                                                                                 | o cofre está na mesma conta Cloudflare: não protege contra comprometimento total da conta; precisa de código e testes                                                                           |
| D   | **Cofre C + bucket lock por idade de 35 dias no cofre**                                                                                                                                                                                                                               | o mesmo que C, e também impede apagar o cofre por engano nos primeiros 35 dias | idem C                                                                                                                                                                                                                            | compatível: a exclusão diferida acontece depois de 35 dias                                                                                                                                                                                                                      | mesma ressalva de conta única                                                                                                                                                                   |
| E   | **Cópia fora da Cloudflare** (outro provedor)                                                                                                                                                                                                                                         | comprometimento da conta Cloudflare                                            | **pago** (outro provedor); exige aprovação                                                                                                                                                                                        | compatível                                                                                                                                                                                                                                                                      | mais um fornecedor e mais uma credencial                                                                                                                                                        |
| F   | **Menor privilégio** no app (gratuito): o binding `EVIDENCE` só aceita exclusão pela rotina de exclusão de conta, com teste que falha se outro caminho aparecer; reconciliação diária manifesto × objetos com alerta                                                                  | bug no app e perda silenciosa (detecção)                                       | zero                                                                                                                                                                                                                              | compatível                                                                                                                                                                                                                                                                      | não impede um operador com token                                                                                                                                                                |

**Versionamento de objetos:** a página de preços do R2 não o menciona, e o R2 não o oferece como no S3. Não é uma opção.

## 4. Recomendação

1. **Agora, sem custo:** **F**, com código, testes e alerta de reconciliação, mais **C/D** (cofre com exclusão diferida e lock por idade). Tudo cabe no plano grátis do R2. O custo marginal estimado é **US$ 0,00/mês** enquanto o total ficar abaixo de 10 GB. Se passar, o adicional é US$ 0,0185 por GB-mês, cerca de US$ 0,01/mês para os 0,67 GB atuais.
2. **Não ativar A** enquanto o modo erase existir. Se o dono quiser A, primeiro é preciso uma **decisão de privacidade**:
   - o RAW de contas apagadas passa a ser mantido pseudonimizado, com troca do modo erase para o RAW;
   - ou o RAW passa a ter chave sem o id do usuário.

   As duas exigem mudança de código e de política de privacidade.

3. **E** fica para depois, se o dono quiser proteção contra comprometimento da conta Cloudflare, e com aprovação de custo.

## 5. Recuperação

- **Cofre (C/D):** `CopyObject` do cofre de volta para a chave original, que é a mesma. Depois, `verifyRawArtifact` no job confere SHA-256 e manifesto. Prazo: minutos para dezenas de artefatos.
- **Lock (A/B):** não há o que recuperar, porque o objeto não pode ser apagado.

## 6. Efeito nos backups

- `gamepro-backups` continua **sem lock**. Um lock nele impediria o lifecycle de 30 dias de apagar dumps antigos, porque o lock tem precedência.
- O dump do banco **não** contém os objetos RAW, só as referências. Restaurar o banco sem o R2 gera artefatos órfãos, e o cofre fecha essa lacuna.

## 7. Decisões do dono

- [ ] Aprovar C/D (cofre com exclusão diferida de 30 dias e lock de 35 dias no cofre): sem custo previsto.
- [ ] Aprovar F (menor privilégio + reconciliação diária).
- [ ] Decidir sobre A, que exige decisão de privacidade antes.
- [ ] Decidir sobre E (pago).
