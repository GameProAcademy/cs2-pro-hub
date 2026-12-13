# CS2 PRO PARSER LAB 2.0 — matriz de testes entre navegadores (2026-12-13)

Laboratório: `https://parser-lab-lab.up.railway.app`, build `parser-lab:70865819017c` (deployment
`b7e5c31b`), branch `lab/parser-lab-2-0`, PR Draft #632. Nada aqui toca a produção.

Convenção: **comprovado** = há evidência (ID de execução do laboratório); **hipótese** = ainda sem
prova; **não testado** = não executado, com o motivo.

## Máquina

Uma única máquina Windows ("predador"): Windows 11 (UA-CH `platformVersion` 19.0.0), x64, 20
threads lógicas, `navigator.deviceMemory` = 16. O valor real de RAM não foi lido no sistema
operacional, porque a permissão do Gerenciador de Tarefas não foi concedida. O mesmo vale para o
tipo de CPU.

| Navegador                   | Versão                                      | Ambiente no laboratório (`environment_id`) | Como foi acessado                                                     |
| --------------------------- | ------------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------- |
| Chrome                      | Google Chrome 158.0.8127.108                | `388ce7af834f`                             | aba do Chrome do usuário; token digitado pelo próprio usuário         |
| Edge                        | Microsoft Edge 159.0.4402.55 (Chromium 159) | `4360ef03cf43`                             | aba do Edge do usuário; token digitado pelo próprio usuário           |
| Firefox                     | —                                           | —                                          | **BLOCKED**: não aparece na lista de apps do Windows                  |
| Safari, macOS, Android, iOS | —                                           | —                                          | **NOT TESTED**: não há esses dispositivos; nenhum PASS por inferência |

`crossOriginIsolated = false` e `performance.measureUserAgentSpecificMemory` indisponível nos dois.
O token nunca foi lido de volta pelo agente: os auxiliares de teste usam o token do
`localStorage` só dentro da página.

## Demo pública (60.601.900 B, SHA-256 `84a1a419…`, `de_mirage`)

| #   | Teste                             | Chrome 158                                                                                                                                                                     | Edge 159                                                                          |
| --- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| 1   | Abrir o laboratório               | PASS                                                                                                                                                                           | PASS                                                                              |
| 2   | Autenticar com a sessão existente | PASS (token no `localStorage`, posto pelo usuário)                                                                                                                             | PASS (idem)                                                                       |
| 3   | Dashboard                         | PASS                                                                                                                                                                           | PASS                                                                              |
| 4   | Upload para o Railway             | PASS (`c70ae1ca`, SHA conferido no servidor)                                                                                                                                   | PASS (`be81a50d`)                                                                 |
| 5   | Motor A                           | PASS: `c70ae1ca` 39,1 s                                                                                                                                                        | PASS: `be81a50d` 38,1 s                                                           |
| 6   | Motor B                           | PASS: `e4a08e73` 81,1 s                                                                                                                                                        | PASS: `4d6d179e` 45,2 s                                                           |
| 7   | Ambos + comparação (3 rodadas)    | PASS na equivalência, 3/3 EQUIVALENT (`7e95e5fa`, `7d8ddf72`, `abdf582b`); **FAIL de estabilidade de tempo**: B 57,5 → 198,8 → 383,9 s                                         | PASS, 3/3 EQUIVALENT (`b7c0216c`, `36aaec34`, `fb473696`); B 44,1 / 43,3 / 43,2 s |
| 8   | Relatórios JSON/MD                | PASS (HTTP 200)                                                                                                                                                                | PASS (`d26de681`: `report.md` 200, 2.697 B; `report.json` 200)                    |
| 9   | Cancelar                          | PASS: `4991c428`, A `cancelled` em 22,0 s, B `CLIENT_CANCELLED`                                                                                                                | PASS: `44f3fc46`, A `cancelled`, B `CLIENT_CANCELLED`                             |
| 10  | Recuperar após o cancelamento     | PASS: `afbe307f` EQUIVALENT (B 365,5 s, mesma lentidão do item 7)                                                                                                              | PASS: `d26de681` EQUIVALENT (A e B ~46 s)                                         |
| 11  | Repetir o processamento           | PASS (série de 3 rodadas e recuperação)                                                                                                                                        | PASS (séries de 3 rodadas: padrão, `gc.collect`, `fresh`)                         |
| 12  | Limite 128 MiB + 1 no navegador   | PASS (`main.ts` usa o mesmo `CLIENT_DEMO_MAX_BYTES`; ver nota)                                                                                                                 | PASS: arquivo de 134.217.729 B recusado na página                                 |
| 13  | Limite no servidor                | PASS: `POST /api/runs` com 134.217.729 B → **413 `DEMO_SIZE_OUT_OF_RANGE`**; 134.217.728 B → **200** (`maxDemoBytes` 134.217.728). A sonda `92012046` foi cancelada sem upload | (mesmo servidor)                                                                  |

Nota do item 12: o teste com arquivo de 128 MiB + 1 foi feito no Edge. No Chrome vale o mesmo código,
mas esse arquivo não foi testado lá. Na página, `file.size > CLIENT_DEMO_MAX_BYTES` recusa (exatamente
128 MiB passa para a verificação de assinatura); no servidor, `_admit_size`; no motor,
`CLIENT_DEMO_MAX_BYTES` do serviço oficial.

## Demo de 112 MB (`cache112`, 112.183.291 B)

Status: **pendente**. É preciso que o usuário escolha o arquivo no seletor de cada navegador.
O agente não consegue entregar um arquivo de 112 MB à página: a ferramenta de upload aceita no
máximo 3,8 MB. Na 1.0 essa demo já deu EQUIVALENT, no Chrome headless local e no
navegador embutido; aquela execução não substitui o Chrome e o Edge do Windows.

## Achado: o motor B no Chrome perde velocidade, e a causa é de CPU, não de memória

Comprovado:

- Execuções B no Chrome: 81,1 / 57,5 / 198,8 / 383,9 / 365,5 s. A fase RUN (parse em Python)
  passou de 41,9 s para 193,5 s e depois para 347,9 s. As fases de configuração também
  ficaram lentas: hash 1,8 → 9,4 s, Pyodide 1,2 → 8,5 s.
- Memória do Chrome nas mesmas execuções: heap do Python sempre 736,5–736,6 MB; maior instância WASM
  208–218 MB; heap JS da página 18–79 MB. **Nada cresce entre as rodadas.** O Worker é
  encerrado ao fim de cada execução (`browserOfficial.service.ts`, `terminate()` no `finally`).
- Microbenchmark de CPU (laço inteiro de 2×10⁸ iterações, mesmo código), com as duas abas visíveis,
  com foco e ociosas:
  - Chrome: 3.064 / 3.047 / 3.152 ms na thread principal e 3.131 / 3.127 / 3.262 ms num Worker;
    repetido mais tarde, 3.067 / 3.116 / 3.331 ms;
  - Edge: 779 / 765 / 765 ms e 766 / 762 / 765 ms.
  - O Chrome está **~4× mais lento em CPU pura**, na mesma máquina e no mesmo momento.
- O Edge fica estável em todas as execuções: 43,2–46,3 s.

Evidência do sistema operacional: capturas do Gerenciador de Tarefas feitas pelo usuário às 10:58,
11:03 e 11:16. O agente não consegue ler o Gerenciador, que no Windows 11 sempre roda elevado, e por
isso a captura foi recusada.

- Os dois grupos (Chrome e Edge) aparecem com a folha verde de **modo de eficiência**.
- No Edge, aparecem em modo de eficiência a aba "Guia: CS2 PRO PARSER LAB", a pré-renderização, o
  processador e o processador de reposição. O navegador, a GPU e os utilitários não aparecem.
- No Chrome (24 processos), 8 processos aparecem em modo de eficiência. O Chrome não identifica as abas
  pelo nome, então não dá para saber se o renderer do laboratório é um deles.
- Às 11:16, com o laboratório parado nos dois navegadores, o Chrome ainda usava 13,3% de CPU e 5,4 Mbps
  de rede: um processo com 574,7 MB e 7,3% de CPU, outro com 267,2 MB e 3,1%. São outras abas ou
  extensões do usuário, que disputam CPU com o laboratório.
- Memória do Windows: 84% (10:58), 76% (11:03), 74–75% (11:16).

Hipótese, ainda não comprovada: o Windows trata processos do Chrome com EcoQoS (núcleos de
eficiência ou clock reduzido), e as outras abas ativas do Chrome somam carga. O Edge também mostra a
aba em modo de eficiência e ainda assim foi rápido em todas as medições. Por isso o modo de
eficiência, sozinho, **não** explica a diferença. O que falta para comprovar: repetir o
microbenchmark com o Chrome em primeiro plano e só a aba do laboratório aberta. Isso não foi feito
porque exigiria fechar abas ou mudar configurações do usuário, o que a missão proíbe.

Consequência: os tempos do Chrome **não** medem o parser. A comparação de equivalência continua válida;
a de desempenho entre navegadores, não. O motor B no Edge, nesta máquina, fica em ~44 s, contra
~38–40 s do motor A no Railway (2 vCPU).
