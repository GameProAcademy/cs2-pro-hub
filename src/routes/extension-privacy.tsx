/**
 * Public privacy policy of the "CS2 INSIGHTS — Match Importer" browser extension (Chrome Web Store listing
 * links here). Bilingual (pt-BR / en) legal text; it must stay true to extensions/match-importer and to
 * the server functions that receive its data (src/lib/gcImport.functions.ts, steamAutoImport.functions.ts).
 */
import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/extension-privacy")({
  head: () => ({
    meta: [
      { title: "Política de privacidade — CS2 INSIGHTS Match Importer" },
      {
        name: "description",
        content:
          "Como a extensão CS2 INSIGHTS — Match Importer trata os dados das suas partidas de Steam, Gamers Club e FACEIT.",
      },
    ],
  }),
  component: ExtensionPrivacyPage,
});

const UPDATED = "2026-12-18";
const CONTACT = "support@gamepro.network";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-base font-semibold text-foreground">{title}</h3>
      <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}

function ExtensionPrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-10 px-5 py-12">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
          CS2 INSIGHTS
        </p>
        <h1 className="text-2xl font-bold text-foreground">
          CS2 INSIGHTS — Match Importer: Política de privacidade / Privacy policy
        </h1>
        <p className="text-sm text-muted-foreground">
          Atualizada em / Last updated: {UPDATED}. Contato / Contact:{" "}
          <span className="font-medium text-foreground">{CONTACT}</span>
        </p>
      </header>

      <article lang="pt-BR" className="space-y-6">
        <h2 className="text-lg font-bold text-foreground">Português</h2>
        <Section title="O que a extensão faz">
          <p>
            A extensão CS2 INSIGHTS — Match Importer tem uma única finalidade: importar para a sua
            conta no CS2 INSIGHTS (gamepro.network) as demos das suas próprias partidas de
            Counter-Strike 2 na Steam, na Gamers Club e na FACEIT. Ela só age quando você pede a
            importação — no popup da extensão (versão 1.3.0 ou superior) ou em uma página do CS2
            INSIGHTS — e o envio sempre é feito pela sua sessão aberta no CS2 INSIGHTS, depois do
            seu clique. A extensão nunca recebe a sua senha, cookies ou tokens do CS2 INSIGHTS.
          </p>
        </Section>
        <Section title="Quais dados ela acessa">
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Steam: as páginas da sua própria lista de partidas de CS2 (“Dados pessoais do jogo”) e
              o seu perfil público em XML em steamcommunity.com, para obter os links das replays e o
              seu SteamID64; e os arquivos de replay da Valve (replay*.valve.net).
            </li>
            <li>
              Gamers Club: a identificação da sua conta (número de jogador e SteamID64 vinculada), a
              lista das suas partidas recentes, os detalhes de cada partida (data, mapa,
              disponibilidade da demo) e o arquivo da demo (demos.gamersclub.com.br). Os demais
              campos devolvidos pela Gamers Club, como e-mail, são descartados dentro da extensão
              antes de qualquer envio.
            </li>
            <li>
              FACEIT: a extensão não lê nenhuma página nem API da FACEIT. Quando você mesmo baixa
              uma demo pelo botão da FACEIT, ela anota esse download (endereço do arquivo no CDN de
              demos da FACEIT, nome, tamanho, hora e se o download está em andamento, concluído ou
              falhou — permissão downloads) apenas na memória do navegador por até 1 hora (a demo
              pode ser enviada nos primeiros 15 minutos), e baixa de novo esse mesmo arquivo, sem
              cookies, quando você pede o envio no CS2 INSIGHTS. Nenhum outro download é lido.
            </li>
            <li>
              Ao clicar no ícone, a extensão lê apenas o endereço da aba atual para mostrar se você
              está na Steam, na Gamers Club, na FACEIT ou no CS2 INSIGHTS e se aquela é a página de
              partidas (permissão activeTab). Nas abas da Steam e da Gamers Club, ela usa o endereço
              que o navegador já informa para mostrar um aviso no ícone; o conteúdo das páginas não
              é lido e nenhum endereço é guardado ou enviado.
            </li>
            <li>
              Nas páginas do CS2 INSIGHTS, a extensão lê apenas o idioma da página (atributo lang),
              para mostrar seus textos no mesmo idioma que você usa no CS2 INSIGHTS.
            </li>
          </ul>
          <p>
            Esses acessos usam a sessão que você já tem aberta neste navegador. A extensão nunca
            pede, lê, guarda ou envia senhas, cookies, códigos do Steam Guard ou tokens de login.
          </p>
        </Section>
        <Section title="Para onde os dados vão">
          <p>
            Somente para o CS2 INSIGHTS, pela página do CS2 INSIGHTS aberta por você: as demos
            seguem o mesmo envio do upload manual e são analisadas para gerar suas estatísticas,
            histórico, Player DNA e recomendações do coach. A lista de partidas (identificador,
            data, mapa e disponibilidade) e os identificadores de conta são usados para não importar
            duas vezes a mesma partida e para confirmar que a conta da Steam ou da Gamers Club é a
            mesma Steam verificada na sua conta CS2 INSIGHTS; se não for, nada é importado.
          </p>
          <p>
            A extensão não grava nada em disco (as ofertas de download da FACEIT, o idioma, a lista
            de partidas que você pediu para ver no popup e o andamento das importações iniciadas no
            popup ficam só na memória da sessão e somem ao fechar o navegador; as ofertas também
            somem após 1 hora e as importações após 2 horas), não coleta histórico de navegação, não
            usa dados para publicidade, não vende nem transfere dados a terceiros e não os usa para
            nenhuma finalidade além da importação descrita aqui.
          </p>
        </Section>
        <Section title="Armazenamento, exclusão e segurança">
          <p>
            No CS2 INSIGHTS, as demos e os registros de importação ficam associados apenas à sua
            conta, protegidos por regras de acesso por usuário. Você pode pedir a exclusão das suas
            demos e dos registros de importação a qualquer momento pelo contato acima. Toda a
            comunicação com o CS2 INSIGHTS usa HTTPS.
          </p>
        </Section>
      </article>

      <article lang="en" className="space-y-6">
        <h2 className="text-lg font-bold text-foreground">English</h2>
        <Section title="What the extension does">
          <p>
            CS2 INSIGHTS — Match Importer has a single purpose: importing the demos of your own
            Counter- Strike 2 matches on Steam, Gamers Club and FACEIT into your CS2 INSIGHTS
            account (gamepro.network). It only acts when you start an import — in the extension
            popup (version 1.3.0 or later) or on a CS2 INSIGHTS page — and the upload is always made
            by your open, signed-in CS2 INSIGHTS session, after your click. The extension never
            receives your CS2 INSIGHTS password, cookies or tokens.
          </p>
        </Section>
        <Section title="Data it accesses">
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Steam: the pages of your own CS2 match list (“Personal Game Data”) and your public
              profile XML on steamcommunity.com, to obtain replay links and your SteamID64; and
              Valve replay files (replay*.valve.net).
            </li>
            <li>
              Gamers Club: your account identifiers (player number and linked SteamID64), your
              recent match list, each match&apos;s details (date, map, demo availability) and the
              demo file (demos.gamersclub.com.br). Any other field Gamers Club returns, such as
              e-mail, is discarded inside the extension before anything is sent.
            </li>
            <li>
              FACEIT: the extension reads no FACEIT page or API. When you download a demo yourself
              with FACEIT&apos;s button, it notes that download (file address on FACEIT&apos;s demo
              CDN, name, size, time and whether the download is in progress, complete or failed —
              downloads permission) in browser memory only for up to 1 hour (the demo can be sent
              during the first 15 minutes), and fetches that same file again, without cookies, when
              you ask CS2 INSIGHTS to send it. No other download is read.
            </li>
            <li>
              When you click its icon, it reads only the current tab&apos;s address to show whether
              you are on Steam, Gamers Club, FACEIT or CS2 INSIGHTS and whether it is the matches
              page (activeTab permission). On Steam and Gamers Club tabs it uses the address the
              browser already reports to show a hint on its icon; page content is not read and no
              address is stored or sent.
            </li>
            <li>
              On CS2 INSIGHTS pages it reads only the page language (lang attribute), to show its
              texts in the language you use on CS2 INSIGHTS.
            </li>
          </ul>
          <p>
            These requests use the sessions you already have in this browser. The extension never
            asks for, reads, stores or sends passwords, cookies, Steam Guard codes or login tokens.
          </p>
        </Section>
        <Section title="Where the data goes">
          <p>
            Only to CS2 INSIGHTS, through the CS2 INSIGHTS page you opened: demos go through the
            same upload as a manual upload and are analysed to produce your statistics, history,
            Player DNA and coaching. The match list (identifier, date, map, availability) and
            account identifiers are used to avoid importing a match twice and to confirm that the
            Steam or Gamers Club account matches the Steam account verified on your CS2 INSIGHTS
            account; otherwise nothing is imported.
          </p>
          <p>
            The extension writes nothing to disk (FACEIT download offers, the language, the match
            list you asked to see in the popup and the progress of imports started from the popup
            live in session memory only and disappear when the browser closes; offers also after 1
            hour and imports after 2 hours), does not collect browsing history, does not use data
            for advertising, does not sell or transfer data to third parties and does not use it for
            any purpose other than the import described here.
          </p>
        </Section>
        <Section title="Storage, deletion and security">
          <p>
            On CS2 INSIGHTS, demos and import records are tied to your account only, protected by
            per-user access rules. You can request deletion of your demos and import records at any
            time through the contact above. All communication with CS2 INSIGHTS uses HTTPS.
          </p>
        </Section>
      </article>

      <footer className="text-sm">
        <Link to="/" className="underline">
          CS2 INSIGHTS
        </Link>
      </footer>
    </main>
  );
}
