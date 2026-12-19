/**
 * VGL 5.2 (12): share the public profile. Plain share links (WhatsApp, Telegram, X, Facebook,
 * Reddit), copy link, and the device's own share sheet where it exists. Only the page URL and a
 * short text are sent; nothing private is in the URL. The URL is built after mount (window).
 */
import { Check, Link2, Share2 } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";

import { useI18n } from "@/i18n";
import { fill } from "@/lib/format";
import { SHARE_ICONS } from "@/lib/shareIcons";
import { cn } from "@/lib/utils";

type Net = keyof typeof SHARE_ICONS;
const NETS: Net[] = ["whatsapp", "telegram", "x", "facebook", "reddit"];

const LABEL: Record<Net, string> = {
  whatsapp: "WhatsApp",
  telegram: "Telegram",
  x: "X",
  facebook: "Facebook",
  reddit: "Reddit",
};

export function shareUrl(net: Net, url: string, text: string): string {
  const u = encodeURIComponent(url);
  const tx = encodeURIComponent(text);
  switch (net) {
    case "whatsapp":
      return `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;
    case "telegram":
      return `https://t.me/share/url?url=${u}&text=${tx}`;
    case "x":
      return `https://twitter.com/intent/tweet?url=${u}&text=${tx}`;
    case "facebook":
      return `https://www.facebook.com/sharer/sharer.php?u=${u}`;
    case "reddit":
      return `https://www.reddit.com/submit?url=${u}&title=${tx}`;
  }
}

/** Copy with the Clipboard API, or a hidden textarea where that API is missing (old/insecure). */
export async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = value;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * `path` defaults to the player page (`/p/<publicId>`); the public team profile passes `/t/<slug>`
 * and its own share text. Only the public page address is ever shared.
 */
export function ShareBar({
  publicId,
  name,
  path,
  text: textOverride,
}: {
  publicId?: string;
  name: string;
  path?: string;
  text?: string;
}) {
  const { t } = useI18n();
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [native, setNative] = useState(false);
  const target = path ?? (publicId ? `/p/${publicId}` : null);
  useEffect(() => {
    setUrl(target ? `${window.location.origin}${target}` : null);
    setNative(typeof navigator !== "undefined" && typeof navigator.share === "function");
  }, [target]);
  const text = textOverride ?? fill(t("vgl52.share.text"), { name });
  const btn =
    "inline-flex min-h-10 items-center gap-2 rounded-md border border-border bg-background/60 px-3 text-sm font-medium text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <section
      aria-label={t("vgl52.share.title")}
      className="surface-panel flex flex-col gap-3 rounded-xl border border-border p-4 sm:flex-row sm:items-center sm:justify-between"
      data-public-share
    >
      <p className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em] text-primary">
        <Share2 className="size-4" aria-hidden />
        {t("vgl52.share.title")}
      </p>
      <div className="flex flex-wrap gap-2">
        {/* VGL 5.3 (1): brand icons in each network's own color; lift + glow on hover. */}
        {NETS.map((net) => (
          <a
            key={net}
            href={url ? shareUrl(net, url, text) : undefined}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={fill(t("vgl53.share.on"), { net: LABEL[net] })}
            title={LABEL[net]}
            aria-disabled={!url}
            style={{ "--brand": SHARE_ICONS[net].color } as CSSProperties}
            className={cn(
              "group inline-flex size-10 items-center justify-center rounded-full border border-border bg-background/60 transition-all duration-200",
              "hover:-translate-y-0.5 hover:scale-110 hover:border-[var(--brand)] hover:bg-[color-mix(in_oklab,var(--brand)_18%,transparent)] hover:shadow-[0_0_18px_-4px_var(--brand)]",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              !url && "pointer-events-none opacity-50",
            )}
            data-share={net}
          >
            <svg viewBox="0 0 24 24" aria-hidden className="size-5" fill="var(--brand)">
              <path d={SHARE_ICONS[net].path} />
            </svg>
          </a>
        ))}
        <button
          type="button"
          className={cn(btn, "hover:border-primary/60 hover:text-primary")}
          disabled={!url}
          onClick={() => {
            if (!url) return;
            void copyText(url).then((ok) => {
              if (!ok) return;
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            });
          }}
          data-share="copy"
          aria-live="polite"
        >
          {copied ? (
            <Check className="size-4" aria-hidden />
          ) : (
            <Link2 className="size-4" aria-hidden />
          )}
          {copied ? t("vgl52.share.copied") : t("vgl52.share.copy")}
        </button>
        {native && url ? (
          <button
            type="button"
            className={cn(btn, "hover:border-primary/60 hover:text-primary")}
            onClick={() =>
              void navigator.share({ title: "CS2 INSIGHTS", text, url }).catch(() => {})
            }
            data-share="native"
          >
            <Share2 className="size-4" aria-hidden />
            {t("vgl52.share.more")}
          </button>
        ) : null}
      </div>
    </section>
  );
}
