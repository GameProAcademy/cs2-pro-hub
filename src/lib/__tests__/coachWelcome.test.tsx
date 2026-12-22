/** Empty Coach chat: the side-menu robot and "Personalizar Meu Treinador", both dialog triggers. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CoachWelcome } from "@/components/coach/identity/CoachWelcome";
import { COACH_IDENTITY_KEY } from "@/components/coach/identity/MyCoachDialog";
import { I18nProvider } from "@/i18n";

function render(available: boolean) {
  const client = new QueryClient();
  client.setQueryData(COACH_IDENTITY_KEY, { available, identity: null });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <CoachWelcome title="Title" description="Description" />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe("CoachWelcome", () => {
  it("shows the lime robot and the customize button, both opening a dialog", () => {
    const html = render(true);
    expect(html).toContain("lucide-bot");
    expect(html).toContain("text-primary");
    expect(html).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*data-coach-welcome-icon/);
    expect(html).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*data-coach-welcome-customize/);
  });

  it("offers nothing clickable while the feature is unavailable", () => {
    const html = render(false);
    expect(html).toContain("lucide-bot");
    expect(html).not.toContain("<button");
  });
});
