# CS2 PRO — Server Parser Lab 1.1 — Dependências fixadas e build reproduzível (laboratório)

**Escopo:** o Dockerfile de produção (`services/cs2-demo-parser/Dockerfile`) **não foi alterado**. Tudo abaixo vale para o laboratório (`lab/server-parser/homolog/`).

## Problema (achado N1 do Lab 1.1)

O Dockerfile de produção instala `requirements.txt`, que fixa só as 4 dependências diretas (fastapi, uvicorn, httpx, demoparser2==0.42.2). As 26 transitivas (pandas, numpy, pyarrow, polars…) ficam livres.

O **pandas 3.1.2** já foi publicado. Um rebuild hoje instalaria uma versão diferente da que está em produção (3.1.1), sem nenhuma prova de equivalência.

## Solução no laboratório

| Item | O que foi feito | Evidência |
| --- | --- | --- |
| Lock completo | `lab/server-parser/homolog/requirements.lock.txt` = o lock de 30 pacotes extraído do log do build de produção `c372485e` (PR #619, `tools/backup-recovery/locks/worker-4f7466ec.requirements.lock.txt`), copiado sem mudança | SHA-256 do arquivo `2a34a9e8…`, igual ao do PR #619 |
| Versões fixadas | as 30 (`==`) | o arquivo |
| Hashes | um `--hash=sha256:` por pacote; instalação com `--no-deps --require-hashes` | build no Railway: "Successfully installed …" sem nenhum download fora do lock |
| Completo (sem transitiva faltando) | `pip check` sem erro, num venv limpo e na imagem | local: "All installed packages are compatible"; Railway: "No broken requirements found." |
| Imagem base fixada | `python:3.12-slim@sha256:191083cd…51b4b` (o mesmo digest do build de produção) | `lab/server-parser/homolog/Dockerfile` |
| Build reproduzível | o mesmo conjunto de pacotes no laboratório local e na imagem Railway | fingerprint dos 30 pacotes (nome==versão, ordenado), SHA-256 **`0f6d6949…`** nos dois lugares. Python 3.12.16 na imagem (igual à produção) e 3.12.13 local |
| Motores A e B com o lock | toda a equivalência e os benchmarks do Lab 1.0/1.1 rodaram neste conjunto de pacotes | `pip freeze` local = venv dos testes (`fbd60140…`); na imagem, a homologação (`SERVER_PARSER_LAB_1_1_HOMOLOGATION_RESULTS.md`) |
| Compatibilidade | **só Linux x86-64, CPython 3.12**: o lock traz uma única wheel por pacote (manylinux cp312) | é a plataforma da produção |

Digest da imagem de homologação construída a partir do commit `2a3cb63d`: `sha256:8b0ba7e795cf2715a9568543d2b14000bc5dd2cee22f4269e838135b7a618541`. Railway, deployment `3818707a`.

## Achado adicional: pandas 3.1.2

| Teste (demo public-test60) | Resultado |
| --- | --- |
| Motor A com pandas 3.1.2 | dados parseados idênticos aos do 3.1.1; só mudam o caminho do pacote e os digests que dependem dele |
| Motor B com pandas 3.1.2 | a trava de versões desliga B1/B5/B6; saída = A; −13% de tempo (contra −48% com o lock) |
| B5/B6 com a trava forçada aberta (teste unitário) | 300/300 iguais a `to_dict` |

## Recomendação para uma futura promoção (não executada; exige autorização)

Mudar o Dockerfile de produção para instalar a partir do lock com hashes, igual ao `homolog/Dockerfile`:
- `COPY` de um arquivo de lock no diretório do serviço;
- `pip install --no-cache-dir --no-deps --require-hashes -r <lock> && pip check`;
- base fixada por digest.

**Isso muda o build também do motor A.** Atualizar qualquer pacote passa a ser uma decisão explícita, que refaz a equivalência.
