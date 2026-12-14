# CS2 PRO — Server Parser Lab 1.1 — Fase 4: o processo pai

**Escopo:** só investigação e medição. Nada foi implementado:

- nenhuma mudança no formato JSON, nos contratos ou em `services/`;
- nenhum streaming do resultado.

Atenção: isto **não** é o streaming da leitura da demo. A demo continua mapeada pelo demoparser2 no filho; aqui se trata do arquivo de **resultado** que o filho entrega ao pai.

## Método

`lab/server-parser/tools/parent_probe.py` executa, num processo, o caminho real do pai no modo durável:

- `parser_isolated.parse_demo_file_isolated`, que abre o filho e depois faz `read_text` + `json.loads`;
- o payload e `prepare_evidence`, exatamente como `app._parse_downloaded` com `finalize_raw=False`;
- `build_hot_payload`;
- `RawArtifactWriter.write`.

**Ponte simulada:** os chunks são marcados como "já verificados", então **nada é enviado**. Rede, banco e Storage não são tocados, e o custo é zero.

**Medidas:**

- tempo e RSS do pai por etapa (`VmRSS` e `VmHWM`);
- tamanho e bytes por caractere da string do resultado;
- amostra a cada 50 ms do RSS do pai e do filho.

**Ambiente:** contêiner com 2 vCPU, Python 3.12.13 e o lock de produção. Valores absolutos de CPU não valem para os 8 vCPU de produção. Os de memória do pai valem melhor, porque não dependem do número de núcleos.

## Resultados medidos

| Demo          | Motor | Resultado (MiB) | `str` (MiB, bytes/caractere) | Pico do filho (MiB) | Pai enquanto o filho roda (MiB) | Pico do pai (VmHWM, MiB) | `read_text` (s) | `json.loads` (s) | HOT (s) | RAW (s) | Total (s) |
| ------------- | ----- | --------------- | ---------------------------- | ------------------- | ------------------------------- | ------------------------ | --------------- | ---------------- | ------- | ------- | --------- |
| public-test60 | B     | 96              | 189 (2)                      | 700                 | 23                              | 497                      | 0.23            | 0.80             | 0.09    | 9.0     | 23.8      |
| public-test60 | A     | 96              | 189 (2)                      | 1012                | 23                              | 497                      | 0.26            | 0.81             | 0.09    | 9.1     | 37.0      |
| D01           | B     | 117             | 230 (2)                      | 975                 | 23                              | 613                      | 0.28            | 0.94             | 0.07    | 10.6    | 26.1      |
| D01           | A     | 117             | 230 (2)                      | 1323                | 23                              | 613                      | 0.31            | 0.98             | 0.07    | 10.8    | 51.0      |
| D11           | B     | 242             | 484 (2)                      | 2093                | 23                              | 1252                     | 0.62            | 2.10             | 0.08    | 23.3    | 61.8      |
| D11           | A     | 242             | 484 (2)                      | 2557                | 23                              | 1252                     | 0.57            | 2.08             | 0.08    | 22.9    | 115.9     |
| D23           | B     | 405             | 810 (2)                      | 3016                | 23                              | 2086                     | 0.86            | 3.35             | 0.08    | 39.3    | 95.9      |
| D23           | A     | 405             | 810 (2)                      | 3991                | 23                              | 2086                     | 0.96            | 3.62             | 0.09    | 41.2    | 175.5     |
| D27           | B     | 700             | 1401 (2)                     | 4562                | 23                              | 3577                     | 1.66            | 6.01             | 0.09    | 70.2    | 151.4     |

- Na D27, A não foi medido nesta fase. O pai é o mesmo código e recebe os mesmos bytes, então seu pico seria o mesmo; o pico do filho de A nessa demo já está no Lab 1.0 (6.025 MiB).
- **O pico do pai é idêntico em A e B**, como esperado: o arquivo é o mesmo byte a byte e o código do pai é o mesmo.

## Conclusões

**1. O gargalo de memória do pai está confirmado.**

- O pico do pai é **cerca de 5,1× o tamanho do arquivo de resultado**: 497 MiB para 96 MiB, e **3.577 MiB para 700 MiB** na demo de 474 MB.
- Ele acontece em `json.loads`, quando coexistem a string inteira e os objetos Python.

**2. Cópias intermediárias:**

- **`read_text`** lê os bytes do arquivo e os decodifica para `str`. Por um instante existem os dois: na D27, o HWM chega a 2.813 MiB antes do `json.loads`.
- **A string ocupa 2 bytes por caractere em todas as 9 medições.** O CPython guarda a string inteira com a largura do caractere mais largo que ela contém, e um único caractere fora do Latin-1 (por exemplo, no nome de um jogador) dobra o tamanho da string inteira.
- **Hipótese, não medida:** um único caractere fora do plano básico (um emoji num nome) faria a string ocupar **4 bytes por caractere**, ou seja, ~2,8 GB só para a string da D27, e o pico do pai subiria na mesma proporção.

**3. Memória simultânea de pai e filho:**

- O pai espera o filho terminar antes de ler o resultado, então **os dois picos não se sobrepõem**. Durante o filho, o pai fica em ~23 MiB.
- O pico do serviço é o maior entre (filho + ~23 MiB) e o pico do pai.
- Com A na D27: o filho tem 6.025 MiB e o pai 3.577 MiB, então o pico do serviço é o do filho.
- Com B na D27: o filho cai para ~4.600 MiB, mas o pai continua em 3.577 MiB. **Depois do motor B, o pai passa a ser o segundo maior consumidor e pode virar o primeiro** (na hipótese dos 4 bytes por caractere).
- **Consistência com produção:** o pico de 4,82 GB em 7 dias, com demos de até 404 MB, cabe no padrão "filho de A". Na D23 (382 MB), o filho de A chega a 3.991 MiB mais o processo do worker. Isso é inferência, não medição em produção.

**4. Tempo: novo gargalo encontrado no pai.**

- `RawArtifactWriter.write` levou **9 a 70 s**, sem contar o envio.
- Com o motor B, isso é **comparável ao parse inteiro** (D27: parse com B ~73 s, RAW 70 s) e não usa mais de um núcleo.
- Em produção há ainda o envio dos chunks.
- **Perfil (cProfile, public-test60), maior custo:** `zlib.compress`, **5,1 s de ~9 s**. São 530 mil chamadas a `len(gzip.compress(line))`, uma por linha, só para conferir o limite de tamanho de cada registro.
- O segundo maior custo é `_json_safe`, com 4,0 s acumulados.

**5. Riscos de mudar a ordem dos registros ou os contratos:**

- Qualquer leitura em partes ou paralela precisa manter a ordem exata das linhas de cada seção do RAW. As linhas são encadeadas por `previous_chunk_sha256` e resumidas no `root_digest`.
- Mudar a ordem muda todos os digests e quebra o reprocessamento e a auditoria (ver D24 em `src/lib/pipeline/parserUpgrade.ts`).

## Oportunidades (não implementadas) e proposta de experimentos

| #   | Oportunidade                                                                                                                                                                                                                             | Benefício esperado                                                                                            | Risco                                                                                                                              | Contrato            |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| P1  | No `RawArtifactWriter`, pular `len(gzip.compress(line))` quando o tamanho da linha já garante que o gzip não passa de `CHUNK_HARD_MAX_BYTES`. O gzip de _n_ bytes tem um teto conhecido (teto conservador do zlib: _n_ + ⌈n/8⌉ + ⌈n/64⌉ + 5, mais 18 bytes do gzip) | **~55% do tempo do RAW (medido o peso da chamada, não o ganho)**: ~38 s a menos na D27 em 2 vCPU (estimativa)              | baixo: os bytes gravados não mudam, só se deixa de calcular um valor cujo resultado já é conhecido                                 | nenhum              |
| P2  | Ler o resultado como bytes e decodificar uma vez, sem manter bytes e `str` ao mesmo tempo                                                                                                                                                | reduz o HWM de `read_text` (2.813 MiB na D27); não reduz o pico de `json.loads`                                 | baixo                                                                                                                              | nenhum              |
| P3  | Filho entrega o resultado por seções (um arquivo por seção grande, por exemplo as amostras de granada), e o pai processa e grava o RAW seção a seção                                                                                     | pico do pai cai para perto do maior bloco, não do documento todo (estimativa: de 3,6 GB para < 1,5 GB na D27) | **médio:** muda o formato **interno** entre filho e pai (não o contrato público), e é preciso preservar a ordem e todos os digests | interno filho → pai |
| P4  | Reduzir `_json_safe` (percorre cada valor recursivamente antes de serializar)                                                                                                                                                            | parte dos 4,0 s de ~9 s do RAW                                                                                | baixo a médio: depende de provar os mesmos bytes                                                                                   | nenhum              |

**Experimento independente proposto (missão futura, sem custo):**

1. Criar `engine_b_parent` no laboratório, com P1 (e depois P4) aplicados só ao `raw_artifact.py` da cópia.
2. Usar `parent_probe.py` com uma ponte que **guarda** os chunks em disco local, em vez de descartá-los.
3. Comparar, entre o pai de A e o pai modificado, nas 28 demos:
   - os bytes de cada chunk gzip;
   - os SHA-256;
   - o `root_digest`;
   - o manifesto.
4. **Critério:** igualdade byte a byte em todos os chunks e manifestos, e o tempo do RAW reduzido ≥ 30%.
5. Fazer P3 só depois, com missão própria, porque muda o formato interno.

## Evidência que falta

- **Medição em produção:** pico do pai e do serviço inteiro, e tempo de envio dos chunks. Exigiria logs de jobs reais: os de `hot_payload_ready` saíram da janela de logs.
- **Caso de 4 bytes por caractere:** não há demo com emoji no conjunto.

## Atualização (fim do Lab 1.1)

- **P1 e P4 foram implementados e medidos.** O ganho real na D27 foi 67,94 → 39,18 s (−28,8 s) com a primeira versão de P4. Com a versão final, a soma das 28 demos foi de 792 para 488 s.
- **P5 (transporte ASCII) foi testado como alternativa à oportunidade P3,** para reduzir a memória do pai: −17% a −20%.
- **Detalhes:** `SERVER_PARSER_LAB_1_1_PARENT_EXPERIMENTS.md`.
- **Unidades:** os valores de memória deste documento são MiB, medidos por `VmHWM`. Onde um texto anterior dizia "GB", lia-se o valor em MiB dividido por 1.000.
