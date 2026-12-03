# CS2 assets (Visual Game Language 2.0)

Owner decision (2026-11-26, "PROMPT MESTRE — VGL 2.0"): for this development phase, use authentic CS2
artwork even where the licence is not open, keeping the source of every file and making it
replaceable. Registry: `src/lib/cs2/assets.ts`. Files: `public/cs2/` (972 KB). No runtime URL.

| Group                 | Files                                            | Source                                         | Licence / note                                            |
| --------------------- | ------------------------------------------------ | ---------------------------------------------- | --------------------------------------------------------- |
| Map emblems           | `public/cs2/maps/emblem/<map>.webp` (10, 160 px) | `MurkyYT/cs2-map-icons` `images/<map>.png`     | Repo has no licence; images are Valve's property (README) |
| Map art               | `public/cs2/maps/art/<map>.webp` (10, 960×540)   | same repo, `images/thumbs/<map>_1_png.png`     | idem                                                      |
| Weapon icons          | `public/cs2/weapons/*.svg` (48)                  | `lexogrine/cs2-react-hud` `src/assets/weapons` | MIT code; icons are CS2 HUD artwork                       |
| HUD icons, CT/T logos | `public/cs2/hud/*` (18)                          | `lexogrine/cs2-react-hud` `src/assets/images`  | idem                                                      |
| Operators (Raio-X)    | `public/cs2/agents/operators-v2{,-sm}.webp` (2)  | owner's reference image (2026-12-02), cut out  | see "Operadores do Raio-X" below                          |

Rules:

- An asset decorates a value already on screen (a real map, weapon or event) and is `aria-hidden`.
- Ambiguous parser names (`m4a1`, `hkp2000`) get no weapon art.
- Unknown names fall back to the CS2 PRO pictograms (`GameIcon`, `MapTile`).
- **Replacing:** change the path in the registry; screens do not reference files directly.
- **Before a commercial launch:** review these licences or replace the files.
- Radar overviews for the heatmap keep their own registry (`src/lib/spatial/radarAssets.ts`).

## Alterações locais

- 2026-11-27: `weapons/flashbang.svg` recebeu `xmlns="http://www.w3.org/2000/svg"` (o original não declarava o
  namespace e não funcionava como máscara CSS). O desenho não mudou. A licença das imagens continua pendente,
  como registrado acima; o código MIT do repositório de origem não libera os direitos da arte da Valve.

## Operadores do Raio-X (2026-12-02)

- **Arquivos:** `public/cs2/agents/operators-v2.webp` (1010×672, 131 KB) e `operators-v2-sm.webp` (505×336, 47 KB), registrados em `AGENT_ART` (`src/lib/cs2/assets.ts`). Usados só no card CT vs TR do Meu Raio-X (`SidesFaceoff`), `aria-hidden`.
- **Origem:** a imagem de referência que o dono anexou ao pedido ("Painel_de_Estat_sticas_CT_e_TR.png", 1585×992). Os dois operadores foram recortados da faixa central (rembg/isnet, local), sem o cenário e sem os painéis; a marca "VS" que vinha pintada entre eles foi removida (inpainting). A versão grande é a pequena ampliada 2× (Lanczos + nitidez leve). As pontas dos dois fuzis (bordas esquerda e direita do arquivo, onde a fonte foi cortada junto aos painéis) têm um degradê de transparência embutido, para não aparecer um corte reto quando a cena é mais larga que os operadores (`md`–`lg`). Nenhum arquivo do jogo foi usado.
- **Orientação:** CT à esquerda virado para a esquerda, TR à direita virado para a direita, de costas um para o outro. O arquivo nunca é espelhado (teste em `vgl6Finishing.test.tsx`).
- **Cenário:** não faz parte do arquivo. É a arte de mapa já registrada (`maps/art/de_inferno.webp`) em escala de cinza, com luz azul (CT) e âmbar (TR) aplicada por CSS. Pode ser trocado sem mexer nos operadores.
- **Direitos:** a imagem foi fornecida pelo dono; a autoria e os direitos de uso comercial dela não foram verificados aqui. Antes de um lançamento comercial, confirmar a licença da imagem de origem ou substituir os dois arquivos (mesmo nome, mesma orientação).
- **Limite de qualidade:** a fonte tem os operadores em ~505 px de largura; em telas de alta densidade a versão 2× é ampliação, não detalhe novo.
