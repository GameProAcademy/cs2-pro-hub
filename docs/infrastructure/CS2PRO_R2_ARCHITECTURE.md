# CS2 PRO — objetos no Cloudflare R2 (W3/W4), decisão de arquitetura — 16/12/2026

Regra do dono (16/12): o R2 é o único armazenamento de objetos. Demos novas, avatares, mídia de equipes e
evidências RAW ficam no R2. Nenhuma demo antiga é migrada; as demos antigas do Lovable podem ser excluídas
depois de classificadas. Dados analíticos e evidências RAW permanentes são preservados.

## Estado medido (fatos)

| Item                                    | Origem / evidência                                     | Estado                                                                                                                                                                                                                                                                         |
| --------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Buckets R2                              | API Cloudflare, 16/12 08:55 UTC                        | `cs2pro-raw-evidence` (4.866 objetos copiados na M6), `gamepro-backups` (backups cifrados, expira em 30 d), `gamepro-academy-private` (Academy, fora do escopo). Não existe bucket de demos nem de mídia.                                                                      |
| Supabase Storage no app                 | `grep storage.from(` em `src/`                         | 10 arquivos: `pipeline/storage.server.ts`, `avatar.ts`, `publicProfile.functions.ts`, `team/*.functions.ts`, `account/accountDeletion.server.ts`, `team-retention-cron.ts`, `h3eRetentionOperator.server.ts`, `r2Transfer.server.ts`                                           |
| Objetos no Lovable                      | `storage.objects`, 16/12                               | `avatars` 0, `team-media` 0, `demos` 1 (112 MB), `r5-forensic-staging` 1 (474 MB), `cs2-raw-evidence` 4.866 (já no R2), `database_export_15_12_26` 1                                                                                                                           |
| Objetos no `cs2pro`                     | `storage.objects`, 16/12                               | `avatars` 0, `team-media` 0                                                                                                                                                                                                                                                    |
| Contrato do parser                      | `services/cs2-demo-parser/app.py:313–365`              | recebe `demo_url` HTTPS e faz `GET` simples, sem cabeçalhos; a fila durável usa `bridge_url` + `bridge_secret` (`app.py:628–636`)                                                                                                                                              |
| URL do parser no app                    | `src/lib/pipeline/parser/remoteParser.server.ts:87–90` | com `NODE_ENV=production`, que é o que todo build usa, inclusive o staging, a URL é sempre `parser.gamepro.network` e `DEMO_PARSER_URL` é ignorada. **Precisa mudar antes da W5.** Hoje o staging não tem `DEMO_PARSER_TOKEN`, então o parser de produção recusaria a chamada. |
| Limite de corpo de requisição no Worker | plano Workers Paid                                     | 100 MB por requisição; demos passam disso, por exemplo 474 MB                                                                                                                                                                                                                  |

## Decisão

1. **Buckets por ambiente**, todos privados:
   - `cs2pro-demos-staging` e `cs2pro-demos`: `.dem` novos, chave `u/<user_id>/<upload_id>.dem`.
   - `cs2pro-media-staging` e `cs2pro-media`: avatares e mídia de equipes.
   - `cs2pro-raw-evidence-staging` para o staging. O `cs2pro-raw-evidence` existente fica com a produção.

   Criar bucket não tem custo. Armazenamento e operações ficam na franquia do R2 enquanto as demos forem
   apagadas em 6 h.

2. **App → R2 pelo binding do Worker** (sem chaves S3): leitura do cabeçalho, SHA-256 em stream, cópia,
   exclusão verificada, avatares e mídia.
3. **Upload do navegador** em partes de ≤ 50 MB, num multipart do R2 feito pelo Worker. O limite de 100 MB
   por requisição não deixa mandar o arquivo inteiro de uma vez. Cada parte é autenticada pela sessão do
   usuário e pela posse do `upload_id`. O multipart é concluído com o tamanho e o SHA-256 conferidos no
   servidor. A interface do `/upload` não muda: o cliente TUS atual (`resumableUpload.ts`) é trocado por um
   cliente de partes com a mesma API.
4. **Parser → R2** por URLs assinadas e curtas, servidas pelo Worker `gamepro-r2-gateway`, que fica fora da
   trava de staging e já guarda tokens por escopo. São HMAC-SHA256 sobre
   `método|bucket|chave|expiração|tamanho`: GET de demo e PUT de evidência RAW, com prefixo, método,
   validade (≤ 15 min) e tamanho limitados. O segredo HMAC é diferente em cada ambiente. O parser não muda:
   continua recebendo `demo_url` HTTPS.
5. **Fila durável no staging (W5):** o parser de staging precisa mandar o cabeçalho da trava nas chamadas à
   `bridge_url`. É uma mudança pequena no parser (`STAGING_ACCESS_HEADER` opcional), testada.
6. **URL do parser por ambiente:** `DEMO_PARSER_URL` passa a ser obrigatória fora da produção. O deploy de
   staging recusa a URL de produção, e o deploy de produção recusa a de staging, como no FACEIT.
7. **Retenção de 6 h:** o protocolo G.6 continua (`guard_demo_retention_lifecycle`,
   `evaluate_demo_deletion_gate`); só a exclusão física passa a ser `R2.delete` com verificação por
   `head`. A contagem começa no processamento concluído; retries não reiniciam; nada é apagado com job em
   andamento ou em estado desconhecido.
8. **Demos antigas (Lovable):** não são copiadas. Os 2 objetos (`demos` 112 MB, `r5-forensic-staging` 474 MB)
   serão classificados e excluídos no corte. `cs2-raw-evidence` (evidências) e `database_export_15_12_26`
   (export) não são demos e ficam.

## Testes exigidos (W3)

Demo pequena, média e grande (> 100 MB), upload interrompido e retomado, upload e job duplicados, falha de
download, parser indisponível, retry, falha de escrita e de leitura no R2, URL assinada expirada, exclusão
depois de 6 h, proteção contra exclusão durante o processamento, isolamento entre usuários. Só com arquivos
controlados.
