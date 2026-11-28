# VGL 5.1 — Aplicativo instalável (PWA) (Frente 1)

PR #452. Sem dependências novas.

## Auditoria (antes)

Não havia manifest, service worker, biblioteca PWA nem fluxo de instalação. O build é TanStack Start + Nitro: `public/` vai para a raiz e os bundles com hash ficam em `/assets/*`.

## Implementação

- **Manifest** `public/manifest.webmanifest`:
  - nome "CS2 PRO AI Coach", nome curto "CS2 PRO";
  - `display: standalone` (com `window-controls-overlay` no desktop), `start_url /dashboard?source=pwa`, `scope /`;
  - cores `#0d1117`.
- **Ícones** gerados do logo atual (`src/assets/gamepro-symbol.png`, 445 px, sem ampliação): 192, 512, maskable 512 e apple-touch 180.
- **`<head>`:** `manifest`, `theme-color` e metadados iOS.
- **Service worker** `public/sw.js`:
  - só GET da própria origem;
  - navegação network-first e **nunca guardada**, com página offline estática;
  - cache apenas de `/assets/*` (hash), `/cs2`, `/radars` e `/pwa`, sem query string;
  - Supabase, server functions, auth, AI Coach e POST nunca passam pelo cache;
  - `skipWaiting` + `clients.claim` e limpeza das versões antigas;
  - registrado só em produção e em HTTPS.
- **Detecção** (`lib/pwa/install.ts`): Windows, macOS, Android, iPhone, iPad (inclusive o modo desktop do iPadOS) × Chromium/Edge/Opera/Samsung, Safari e Firefox. Modos de instalação: `prompt`, `ios-share`, `mac-safari`, `chromium`, `android-menu` e `unsupported`.
- **Convite:**
  - cartão pequeno, sem bloquear nada;
  - texto diferente para computador e celular;
  - fechar grava a hora em `localStorage`, e o convite volta só depois de **48 h**;
  - não aparece se o app está instalado ou rodando como app;
  - a decisão é tomada uma vez por carregamento de página, então trocar de rota não reabre o convite.
- **Instalação programática:** `beforeinstallprompt` é capturado cedo. O `prompt()` só roda dentro de um clique, e `accepted`, `dismissed`, erro e `appinstalled` são tratados. Sem a API, o botão abre as instruções do próprio navegador; não há botão "nativo" falso.
- **Menu lateral:** "Instalar aplicativo" discreto (desktop e menu mobile), que some quando a instalação é detectada.

## Resultados por navegador e plataforma

A seção "Validação em produção" do `VGL51_FINAL_REPORT.md` registra o que foi medido no app publicado. Os navegadores sem dispositivo disponível nesta sessão estão marcados como pendentes:

| Plataforma                                                    | Estado                                                                                    |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Chromium desktop (navegador integrado do app Claude, Windows) | validado em produção (ver relatório final)                                                |
| Android Chrome (emulação de UA mobile)                        | detecção e instruções validadas; prompt nativo depende do aparelho real                   |
| Safari iOS / iPadOS                                           | **pendente: precisa de aparelho real.** Detecção e instruções cobertas por teste unitário |
| Safari macOS                                                  | **pendente: precisa de Mac real.** Coberto por teste unitário                             |
| Edge desktop                                                  | **pendente: precisa do Edge real.** Mesmo caminho Chromium                                |
| Firefox desktop                                               | coberto por teste unitário (modo `unsupported`, que sugere Chrome/Edge)                   |
