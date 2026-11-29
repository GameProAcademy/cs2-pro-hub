# VGL 6.0 — Design system do Arsenal

- **Superfície:** `HudPanel` (surface-panel + vgl-grid, `aria-labelledby="arsenal-{id}"`), mesma linguagem HUD da VGL 5.x.
- **Arte de arma:** `WeaponArt` usa máscara CSS dos SVGs locais `public/cs2/weapons/*.svg` (sem assets externos, sem marca de terceiros); fallback para `GameIcon` da categoria.
- **Nomes:** `useWeaponName` — `m4a1`→M4A4, `m4a1_silencer`→M4A1-S, `hkp2000`→P2000, `usp_silencer`→USP-S; faca e zeus localizados.
- **Cores:** primária (verde) para o jogador; `text-side-ct` para o oponente no duelo; lado T/CT pelos tokens existentes.
- **Destaques:** 8 cards `data-arsenal-highlight`, arte em 25% de opacidade (45% no hover), valor em mono.
- **Ausência:** `NOT_AVAILABLE_MARK` (—) com nota de cobertura; nunca zero.
- **Responsivo:** grids 1 → 2 → 4/5 colunas; filtros em linha com quebra; sem overflow horizontal em 375 px.
- **Acessibilidade:** headings ligados por `aria-labelledby`, selects com label, expansores `aria-expanded`, contraste dos tokens existentes.
