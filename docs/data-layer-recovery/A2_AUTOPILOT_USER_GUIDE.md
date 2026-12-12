# A2 Autopilot — guia do proprietário

O autopiloto executa sozinho tudo o que é seguro. Ele para exatamente onde precisa de você e diz o que fazer.

O que você precisa fazer resume-se a quatro coisas:

1. instalar o Docker Desktop (uma vez);
2. gerar e baixar o export no painel do Lovable;
3. conectar um pendrive ou HD externo;
4. rodar **um** comando.

> **Nunca** envie o export, uma cópia do banco, senha, chave privada, token ou print de dados para o Claude, ChatGPT, GitHub, CI ou qualquer pessoa. Compartilhe só os arquivos `shareable/*.json`, e só depois que o scan disser `PASS`.

## 1. O comando único

No terminal do Ubuntu (WSL2), dentro do clone do repositório na branch `feat/data-layer-backup-recovery-1-0`:

```bash
python3 tools/data-layer-recovery/a2/autopilot.py run
```

- Pode repetir quantas vezes quiser: passos já feitos são pulados.
- Nada é sobrescrito, e o export nunca é apagado.
- A resposta termina com `"next": {"step": …, "do": …}`, que diz o próximo passo seu.

Para ver onde está:

```bash
python3 tools/data-layer-recovery/a2/autopilot.py status
```

Tudo fica em `~/cs2pro-a2/`:

| Pasta ou arquivo | Conteúdo |
| --- | --- |
| `state.json` | progresso |
| `inventory/` | inventário |
| `manifests/` | manifestos |
| `runs/` | execuções |
| `reports/` | relatórios |

## 2. Preparar a máquina (uma vez)

O `autopilot.py doctor` verifica tudo e lista o que falta. Ele verifica:

- sistema (WSL2/Linux/macOS), Python, Docker, Compose, `pg_restore`/`psql` 17, Supabase CLI, age/GPG, Git;
- disco, memória, portas 54321–54324, contêineres e estado do repositório.

Se houver variáveis de produção no terminal, ele recusa e mostra só os **nomes**, nunca os valores.

O que costuma faltar no Windows:

1. **Docker Desktop**, com *Settings → Resources → WSL integration* ligado para o Ubuntu.
2. **Cliente PostgreSQL 17** no Ubuntu:
   ```bash
   sudo apt install -y postgresql-common
   sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh
   sudo apt install -y postgresql-client-17
   ```
3. **Supabase CLI**: `brew install supabase/tap/supabase` ou o pacote `.deb` do GitHub do Supabase. É só local: nenhum projeto remoto é criado.
4. **age**: `sudo apt install -y age`.
5. **Pilha local intocada**: numa pasta **vazia**, rode `supabase init && supabase start`. O autopiloto encontra o contêiner `supabase_db_*` sozinho. Nunca coloque dados de produção nele.

## 3. Inventário + export (os únicos passos no painel)

Faça os dois na mesma janela de tempo, porque o inventário tem de ser do mesmo momento que o export.

1. **Inventário.** Peça ao Claude: "faça o inventário de produção agora". Ele roda três consultas somente leitura e entrega `prod-AAAAMMDD.inventory.json` na sua pasta Downloads. Esse arquivo contém apenas contagens e hashes de estrutura, nenhum dado de usuário.
   - Alternativa manual: as consultas ficam em `~/cs2pro-a2/inventory/queries/`.
   - Em seguida rode:
     ```bash
     autopilot.py inventory --import ~/Downloads/prod-AAAAMMDD.inventory.json
     ```
     (ou `--import <pasta>` com `source-summary.json`, `source-objects.csv` e `source-rowcounts.csv`).
2. **Export.** No Lovable: **More → Database → Manage → Settings → Export project data → Export data → Start export**. Quando ficar pronto, baixe para `Downloads`.
   - **Não clique em Restore.**
   - **Não clique em Remove database.** Ele apaga banco, backups, usuários e arquivos, e não tem volta.
   - **Não apague** o export do Storage do Lovable.
3. Rode de novo `autopilot.py run`. Ele acha o export em Downloads, identifica o formato e cria o manifesto com o SHA-256.
   - Se houver mais de um candidato, use `--export <arquivo>`.

## 4. Duas cópias criptografadas (automático)

1. Crie sua chave age **uma vez**, guardada fora do PC (por exemplo, num gerenciador de senhas):
   ```bash
   age-keygen -o ~/age-chave-privada.txt
   ```
   A linha `# public key: age1…` é a chave pública. Ela **não** é segredo.
2. Conecte um pendrive ou HD externo. Ele aparece como `/mnt/e/` ou `/mnt/d/` no WSL.
3. Rode:
   ```bash
   autopilot.py run --dest1 /mnt/c/Users/Thiago/Backups-A2 --dest2 /mnt/e/Backups-A2 \
     --recipient age1SUACHAVEPUBLICA --identity ~/age-chave-privada.txt
   ```

O autopiloto então:

- criptografa duas vezes;
- **recusa** se os dois destinos estiverem no mesmo dispositivo;
- decripta cada cópia num arquivo temporário, confere o SHA-256 e apaga **só** esse temporário.

A chave privada é usada apenas localmente, e o caminho dela não é gravado em nenhum relatório.

Se a pasta 2 for uma pasta sincronizada com a nuvem (por exemplo OneDrive) no mesmo disco, você pode declarar `--attest-offsite`. Isso fica registrado como "declarado pelo proprietário, não verificado" e **não** dá PASS no A2.

## 5. Restore isolado + validação (automático)

Com as duas cópias verificadas, o `run` faz o restore. Ele só começa se tudo isto estiver OK:

- export real em formato restaurável;
- manifesto válido;
- inventário válido;
- duas cópias verificadas;
- Docker;
- `pg_restore` 17;
- nenhuma variável de produção.

O restore acontece num contêiner **sem rede** (`--network none`), num banco chamado `recovery`. Jobs do pg_cron e filas do pg_net nunca são carregados.

Depois o autopiloto valida:

- estrutura, contagens e PGMQ (`run_a2.sh`);
- auditoria de Auth e Storage, só com contagens;
- 15 testes negativos;
- scan de segredos e dados pessoais nos relatórios compartilháveis.

## 6. Resultado e limpeza

- `autopilot.py report` gera `~/cs2pro-a2/reports/a2-autopilot-report-*.json` e o escaneia. Envie ao Claude **somente** esse arquivo e os `runs/run-*/shareable/*.json`, e só se o scan for `PASS`.
- `autopilot.py cleanup` mostra o que seria removido. Com `--yes`, remove **apenas** o contêiner isolado e as pastas de socket. Export, cópias, manifestos e relatórios nunca são tocados.

## 7. O que conta como A2 PASS

Todos estes itens, ao mesmo tempo:

- export real;
- inventário real;
- duas cópias em **dispositivos diferentes** com teste de decriptação;
- restore real sem erros bloqueantes;
- auditoria de Auth/Storage sem divergência;
- testes negativos;
- scan PASS.

Uma execução no arquivo sintético (`--lab`, rótulo `lab-…`) aparece como `LAB` e nunca conta para o A2.
