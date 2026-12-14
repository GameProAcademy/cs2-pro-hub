# CS2 PRO — Server Parser Lab 1.0 — Fase 3: benchmarks com demos reais

## Regras seguidas

- **Mesmos bytes:** os mesmos arquivos foram usados em A e B. O SHA-256 de cada demo é conferido antes de **cada** execução (`tools/run_engine.py`), e uma execução com hash diferente aborta.
- **Caminho de produção:** cada execução roda o caminho do processo filho de produção (`parser_child.run`, parse + escrita do resultado) num processo novo.
  - O CPU (user+sys) e o pico de RSS do filho vêm de `os.wait4`.
- **Ambiente:** contêiner com 2 vCPU / 7,8 GiB e Python 3.12.13 com o lock de produção.
  - Uma execução por vez, máquina sem outra carga de parse.
- **Benchmark repetido (`tools/bench.py`):**
  - 1 aquecimento (descartado), depois rodadas medidas;
  - cada rodada roda A e depois B;
  - 5 rodadas nas demos até 306 MB; 3 rodadas nas três maiores, porque A leva 2–3 min por execução nelas;
  - o SHA-256 de toda saída é gravado.
- **Ajuste por B6:** depois da mudança B6, só B foi medido de novo, com as mesmas regras. As rodadas de A são as da primeira medição: A não mudou e é determinístico.
- **Demos não incluídas no benchmark repetido:** uma execução de cada motor, ambas a frio.
  - A veio da rodada de equivalência; B foi medido depois.
  - Não são intercaladas e servem como indicação, não como benchmark.
- **Demos fora do repositório:** as demos e os resultados brutos ficaram fora do GitHub e da CI.

## 1. Inventário das demos (Fase 3)

Arquivos lidos da pasta Downloads do dono, só leitura (os originais não foram alterados), mais a demo pública test60.

O repositório é público. Por isso os nomes de arquivo das demos do dono, que trazem nomes de times e apelidos de terceiros, foram trocados por identificadores D01–D27 em ordem de tamanho. A tabela de correspondência ficou só no ambiente local. O tamanho em bytes e o SHA-256 identificam cada arquivo sem expor o nome.

| #   | Demo              | Bytes       | Faixa     | SHA-256 (16 primeiros) | Formato | Estrutura válida |
| --- | ----------------- | ----------- | --------- | ---------------------- | ------- | ---------------- |
| 1   | public-test60.dem | 60.601.900  | 50-100MB  | `84a1a4191302bdd2`     | PBDEMS2 | sim              |
| 2   | D01               | 112.183.291 | 100-200MB | `985f5b7884700373`     | PBDEMS2 | sim              |
| 3   | D02               | 148.653.731 | 100-200MB | `1742c5fc8d8e1164`     | PBDEMS2 | sim              |
| 4   | D03               | 150.930.362 | 100-200MB | `f87fa5dfad11c1de`     | PBDEMS2 | sim              |
| 5   | D04               | 186.610.897 | 100-200MB | `484af2ec82039e92`     | PBDEMS2 | sim              |
| 6   | D05               | 191.474.143 | 100-200MB | `9deab19a5ee2447b`     | PBDEMS2 | sim              |
| 7   | D06               | 193.187.789 | 100-200MB | `1e8906229a77cc0d`     | PBDEMS2 | sim              |
| 8   | D07               | 196.689.788 | 100-200MB | `a462e5c0f7457588`     | PBDEMS2 | sim              |
| 9   | D08               | 219.451.195 | 200-300MB | `08a6007d0c408185`     | PBDEMS2 | sim              |
| 10  | D09               | 228.769.033 | 200-300MB | `0b3bf61ada7350eb`     | PBDEMS2 | sim              |
| 11  | D10               | 247.531.474 | 200-300MB | `a999bc74df7dbd4d`     | PBDEMS2 | sim              |
| 12  | D11               | 247.789.569 | 200-300MB | `b5918fe119db47ef`     | PBDEMS2 | sim              |
| 13  | D12               | 252.660.837 | 200-300MB | `907801d8fff8dfa9`     | PBDEMS2 | sim              |
| 14  | D13               | 266.523.128 | 200-300MB | `a52b3f2c5d50448e`     | PBDEMS2 | sim              |
| 15  | D14               | 276.606.828 | 200-300MB | `3f9e38135376ff03`     | PBDEMS2 | sim              |
| 16  | D15               | 288.035.042 | 200-300MB | `fc94e117a5820aa2`     | PBDEMS2 | sim              |
| 17  | D16               | 303.915.490 | 300-400MB | `c62881ee16fd68b5`     | PBDEMS2 | sim              |
| 18  | D17               | 305.670.695 | 300-400MB | `ec9d4c92a1f83039`     | PBDEMS2 | sim              |
| 19  | D18               | 311.024.457 | 300-400MB | `1c2710967417153a`     | PBDEMS2 | sim              |
| 20  | D19               | 313.360.551 | 300-400MB | `ecd5f96564950e9d`     | PBDEMS2 | sim              |
| 21  | D20               | 362.213.168 | 300-400MB | `8425f49ce38fda7b`     | PBDEMS2 | sim              |
| 22  | D21               | 365.232.958 | 300-400MB | `64f8ed88432e2589`     | PBDEMS2 | sim              |
| 23  | D22               | 371.027.764 | 300-400MB | `02355a6e974f6b56`     | PBDEMS2 | sim              |
| 24  | D23               | 382.007.151 | 300-400MB | `1d98f8b6d937ddbd`     | PBDEMS2 | sim              |
| 25  | D24               | 383.118.256 | 300-400MB | `8edc35380a45207a`     | PBDEMS2 | sim              |
| 26  | D25               | 390.819.015 | 300-400MB | `1ef9baebd969f6ff`     | PBDEMS2 | sim              |
| 27  | D26               | 415.821.339 | >400MB    | `5aa76d2e988137b6`     | PBDEMS2 | sim              |
| 28  | D27               | 473.748.061 | >400MB    | `0caa7c9744deec10`     | PBDEMS2 | sim              |

Faixas: não há demo abaixo de 100 MB na pasta Downloads. A faixa até 100 MB tem só a demo pública test60.

## 2. Benchmark repetido (motor B final = B1–B6)

Tempos em segundos e memória em MiB. "MB/s" é o tamanho da demo dividido pela mediana do tempo. "SHA distintos" conta as saídas de **todas** as rodadas de A e B daquela demo: 1 significa que todas as saídas são idênticas.

| Demo              | MB    | Motor | n   | Tempo mediana (s) | média  | mín    | máx    | desvio | CPU mediana (s) | Pico RSS mediana (MiB) | Pico RSS máx | MB/s | Sucesso | SHA distintos (A+B, todas as rodadas) |
| ----------------- | ----- | ----- | --- | ----------------- | ------ | ------ | ------ | ------ | --------------- | ---------------------- | ------------ | ---- | ------- | ------------------------------------- |
| public-test60.dem | 60.6  | A     | 5   | 26.94             | 26.96  | 26.28  | 27.53  | 0.56   | 36.1            | 1028                   | 1076         | 2.25 | 5/5     | 1                                     |
| public-test60.dem | 60.6  | B     | 5   | 14.13             | 14.17  | 14.06  | 14.39  | 0.13   | 16.8            | 721                    | 757          | 4.29 | 5/5     | 1                                     |
| D01               | 112.2 | A     | 5   | 39.84             | 40.00  | 39.40  | 40.74  | 0.50   | 61.3            | 1391                   | 1398         | 2.82 | 5/5     | 1                                     |
| D01               | 112.2 | B     | 5   | 13.51             | 13.51  | 13.09  | 13.90  | 0.29   | 18.9            | 994                    | 1014         | 8.30 | 5/5     | 1                                     |
| D05               | 191.5 | A     | 5   | 70.32             | 73.02  | 70.07  | 78.19  | 3.94   | 107.0           | 1995                   | 2039         | 2.72 | 5/5     | 1                                     |
| D05               | 191.5 | B     | 5   | 28.39             | 28.21  | 27.40  | 28.81  | 0.55   | 37.9            | 1635                   | 1647         | 6.74 | 5/5     | 1                                     |
| D11               | 247.8 | A     | 5   | 90.78             | 91.05  | 90.22  | 92.36  | 0.83   | 137.6           | 2549                   | 2700         | 2.73 | 5/5     | 1                                     |
| D11               | 247.8 | B     | 5   | 35.53             | 35.59  | 34.71  | 36.98  | 0.92   | 48.1            | 2085                   | 2125         | 6.97 | 5/5     | 1                                     |
| D17               | 305.7 | A     | 5   | 120.00            | 120.03 | 117.18 | 122.53 | 2.05   | 186.1           | 3208                   | 3267         | 2.55 | 5/5     | 1                                     |
| D17               | 305.7 | B     | 5   | 46.80             | 46.65  | 45.65  | 47.12  | 0.58   | 64.1            | 2509                   | 2555         | 6.53 | 5/5     | 1                                     |
| D23               | 382.0 | A     | 3   | 125.48            | 126.88 | 125.22 | 129.94 | 2.66   | 186.0           | 4069                   | 4074         | 3.04 | 3/3     | 1                                     |
| D23               | 382.0 | B     | 3   | 54.47             | 54.25  | 53.65  | 54.62  | 0.52   | 73.7            | 3079                   | 3107         | 7.01 | 3/3     | 1                                     |
| D26               | 415.8 | A     | 3   | 142.68            | 142.44 | 141.08 | 143.57 | 1.26   | 209.7           | 4492                   | 4592         | 2.91 | 3/3     | 1                                     |
| D26               | 415.8 | B     | 3   | 60.73             | 61.02  | 60.09  | 62.24  | 1.10   | 82.3            | 3466                   | 3483         | 6.85 | 3/3     | 1                                     |
| D27               | 473.7 | A     | 3   | 178.07            | 178.65 | 176.91 | 180.97 | 2.09   | 254.0           | 6025                   | 6086         | 2.66 | 3/3     | 1                                     |
| D27               | 473.7 | B     | 3   | 72.82             | 72.96  | 71.99  | 74.05  | 1.04   | 95.5            | 4620                   | 4640         | 6.51 | 3/3     | 1                                     |

| Demo              | Tempo B vs A | CPU B vs A | Pico RSS (mediana) B vs A | Pico RSS (máx) B vs A |
| ----------------- | ------------ | ---------- | ------------------------- | --------------------- |
| public-test60.dem | -47.6%       | -53.4%     | -29.8%                    | -29.6%                |
| D01               | -66.1%       | -69.2%     | -28.6%                    | -27.5%                |
| D05               | -59.6%       | -64.6%     | -18.1%                    | -19.3%                |
| D11               | -60.9%       | -65.0%     | -18.2%                    | -21.3%                |
| D17               | -61.0%       | -65.6%     | -21.8%                    | -21.8%                |
| D23               | -56.6%       | -60.3%     | -24.3%                    | -23.7%                |
| D26               | -57.4%       | -60.8%     | -22.8%                    | -24.2%                |
| D27               | -59.1%       | -62.4%     | -23.3%                    | -23.8%                |

## 3. Execuções únicas nas outras 20 demos

| Demo | MB    | A tempo (s) | B tempo (s) | Tempo  | A pico (MiB) | B pico (MiB) | Pico   | A CPU (s) | B CPU (s) | Saída idêntica |
| ---- | ----- | ----------- | ----------- | ------ | ------------ | ------------ | ------ | --------- | --------- | -------------- |
| D02  | 148.7 | 64.9        | 25.9        | -60.1% | 1913         | 1375         | -28.1% | 97        | 34        | sim            |
| D03  | 150.9 | 60.5        | 24.6        | -59.3% | 1758         | 1267         | -27.9% | 93        | 34        | sim            |
| D04  | 186.6 | 72.1        | 28.5        | -60.4% | 2119         | 1657         | -21.8% | 108       | 39        | sim            |
| D06  | 193.2 | 77.5        | 33.9        | -56.2% | 2362         | 1904         | -19.4% | 114       | 44        | sim            |
| D07  | 196.7 | 83.4        | 31.3        | -62.4% | 2323         | 1672         | -28.0% | 128       | 43        | sim            |
| D08  | 219.5 | 83.4        | 33.7        | -59.6% | 2318         | 1962         | -15.3% | 123       | 45        | sim            |
| D09  | 228.8 | 94.0        | 35.7        | -62.1% | 2340         | 2031         | -13.2% | 146       | 49        | sim            |
| D10  | 247.5 | 102.1       | 39.1        | -61.7% | 2754         | 2069         | -24.9% | 153       | 52        | sim            |
| D12  | 252.7 | 100.0       | 37.0        | -63.0% | 2662         | 2171         | -18.4% | 151       | 50        | sim            |
| D13  | 266.5 | 111.8       | 48.1        | -56.9% | 3319         | 2460         | -25.9% | 165       | 64        | sim            |
| D14  | 276.6 | 117.8       | 53.2        | -54.8% | 3418         | 2618         | -23.4% | 174       | 70        | sim            |
| D15  | 288.0 | 114.1       | 42.7        | -62.6% | 2985         | 2410         | -19.2% | 171       | 58        | sim            |
| D16  | 303.9 | 117.7       | 45.9        | -61.0% | 3444         | 2558         | -25.7% | 174       | 61        | sim            |
| D18  | 311.0 | 111.4       | 44.7        | -59.9% | 3234         | 2619         | -19.0% | 162       | 60        | sim            |
| D19  | 313.4 | 119.2       | 43.4        | -63.6% | 2965         | 2397         | -19.1% | 181       | 59        | sim            |
| D20  | 362.2 | 138.5       | 53.3        | -61.5% | 3522         | 2741         | -22.2% | 214       | 72        | sim            |
| D21  | 365.2 | 145.1       | 54.2        | -62.7% | 4175         | 3187         | -23.7% | 215       | 73        | sim            |
| D22  | 371.0 | 179.6       | 63.7        | -64.5% | 5420         | 3537         | -34.7% | 263       | 84        | sim            |
| D24  | 383.1 | 147.5       | 58.8        | -60.1% | 4284         | 3192         | -25.5% | 224       | 79        | sim            |
| D25  | 390.8 | 171.8       | 62.7        | -63.5% | 4916         | 3257         | -33.8% | 261       | 85        | sim            |

**Faixas:**

- tempo de −54,8% a −64,5%;
- pico de −13,2% a −34,7%;
- saída idêntica em 20/20.

**Única demo abaixo de 15% de memória numa execução única:** D09 (−13,2%). Ela foi medida de novo com aquecimento + 3 rodadas intercaladas:

| Demo | Motor | n   | Tempo mediana (s) | Pico mediana (MiB) | Pico máx (MiB) | SHA distintos |
| ---- | ----- | --- | ----------------- | ------------------ | -------------- | ------------- |
| D09  | A     | 3   | 91,29             | 2.480              | 2.483          | 1             |
| D09  | B     | 3   | 33,92             | 1.948              | 2.005          | 1             |

Resultado: **−62,8% de tempo e −21,5% de pico**.

- A execução única de A tinha dado 2.340 MiB e a de B 2.031 MiB.
- Uma execução única tem variação da ordem de ±5% no pico. Por isso os números de execução única não devem ser lidos como resultado final de memória.

## 4. Resumo

| Medida                         | Faixa nas 8 demos com rodadas (B final vs A)    |
| ------------------------------ | ----------------------------------------------- |
| Tempo total (mediana)          | −47,6% a −66,1%                                 |
| CPU (user+sys)                 | −53,4% a −69,2%                                 |
| Pico de RSS do filho (mediana) | −18,1% a −29,8%                                 |
| Throughput (MB/s)              | A 2,25–3,04 → B 4,29–8,30                       |
| Taxa de sucesso                | 100% (A e B, todas as rodadas)                  |
| Saídas                         | 1 SHA-256 por demo em todas as rodadas de A e B |

Arquivos brutos (fora do repositório):

- `bench_pre_b6.jsonl` (A, e B com B1–B5);
- `bench_b_final.jsonl` (B final);
- `single_b.jsonl`;
- `bench_repeat_D09.jsonl`;
- `equivalence.jsonl`.

## 5. Rodada final intercalada (após a revisão independente)

A revisão independente apontou dois pontos:

- as rodadas de A (B1–B5) e de B final foram medidas em horários diferentes;
- em cada rodada, A sempre rodava antes de B.

Por isso, com o código final (B1–B6 mais as correções da revisão), foram medidas 3 demos com regras novas:

- aquecimento + 5 rodadas;
- **ordem alternada** a cada rodada (A,B / B,A);
- **horário registrado** em cada execução (`bench_interleaved.jsonl`, fora do repositório).

| Demo              | MB    | Motor | n   | Tempo mediana (s) | média | mín   | máx   | desvio | CPU mediana (s) | Pico RSS mediana (MiB) | Pico RSS máx | MB/s | Sucesso | SHA distintos (A+B, todas as rodadas) |
| ----------------- | ----- | ----- | --- | ----------------- | ----- | ----- | ----- | ------ | --------------- | ---------------------- | ------------ | ---- | ------- | ------------------------------------- |
| public-test60.dem | 60.6  | A     | 5   | 26.05             | 26.16 | 25.50 | 27.02 | 0.55   | 34.9            | 1026                   | 1050         | 2.33 | 5/5     | 1                                     |
| public-test60.dem | 60.6  | B     | 5   | 13.14             | 13.03 | 12.67 | 13.32 | 0.27   | 15.7            | 740                    | 772          | 4.61 | 5/5     | 1                                     |
| D01               | 112.2 | A     | 5   | 38.92             | 38.52 | 37.51 | 39.32 | 0.78   | 59.6            | 1358                   | 1390         | 2.88 | 5/5     | 1                                     |
| D01               | 112.2 | B     | 5   | 13.11             | 13.16 | 12.71 | 13.70 | 0.37   | 18.4            | 1007                   | 1012         | 8.56 | 5/5     | 1                                     |
| D11               | 247.8 | A     | 5   | 88.01             | 87.81 | 85.97 | 89.09 | 1.13   | 132.9           | 2554                   | 2571         | 2.82 | 5/5     | 1                                     |
| D11               | 247.8 | B     | 5   | 33.95             | 34.33 | 33.72 | 35.27 | 0.71   | 46.2            | 2091                   | 2153         | 7.30 | 5/5     | 1                                     |

| Demo              | Tempo B vs A | CPU B vs A | Pico RSS (mediana) B vs A | Pico RSS (máx) B vs A |
| ----------------- | ------------ | ---------- | ------------------------- | --------------------- |
| public-test60.dem | -49.6%       | -55.2%     | -27.9%                    | -26.5%                |
| D01               | -66.3%       | -69.2%     | -25.8%                    | -27.2%                |
| D11               | -61.4%       | -65.2%     | -18.1%                    | -16.3%                |

Resultado: mesmo quadro das seções 2 a 4.

- Tempo −49,6% a −66,3%.
- CPU −55,2% a −69,2%.
- Pico −18,1% a −27,9%.
- Um único SHA-256 de saída por demo em todas as execuções de A e B.
