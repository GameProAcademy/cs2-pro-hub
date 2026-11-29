/**
 * VGL 5.2 (12): share the public profile. Plain share links (WhatsApp, Telegram, X, Facebook,
 * Reddit), copy link, and the device's own share sheet where it exists. Only the page URL and a
 * short text are sent; nothing private is in the URL. The URL is built after mount (window).
 */
import { Check, Link2, Share2 } from "lucide-react";
import { useEffect, useState } from "react";

import { useI18n } from "@/i18n";
import { fill } from "@/lib/format";
import { cn } from "@/lib/utils";

type Net = "whatsapp" | "telegram" | "x" | "facebook" | "reddit";

const LABEL: Record<Net, string> = {
  whatsapp: "WhatsApp",
  telegram: "Telegram",
  x: "X",
  facebook: "Facebook",
  reddit: "Reddit",
};

const STYLE: Record<Net, string> = {
  whatsapp: "hover:border-[#25d366]/60 hover:text-[#25d366]",
  telegram: "hover:border-[#2aabee]/60 hover:text-[#2aabee]",
  x: "hover:border-foreground/60",
  facebook: "hover:border-[#1877f2]/60 hover:text-[#1877f2]",
  reddit: "hover:border-[#ff4500]/60 hover:text-[#ff4500]",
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

export function ShareBar({ publicId, name }: { publicId: string; name: string }) {
  const { t } = useI18n();
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [native, setNative] = useState(false);
  useEffect(() => {
    setUrl(`${window.location.origin}/p/${publicId}`);
    setNative(typeof navigator !== "undefined" && typeof navigator.share === "function");
  }, [publicId]);
  const text = fill(t("vgl52.share.text"), { name });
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
        {(Object.keys(LABEL) as Net[]).map((net) => (
          <a
            key={net}
            href={url ? shareUrl(net, url, text) : undefined}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={!url}
            className={cn(btn, STYLE[net], !url && "pointer-events-none opacity-50")}
            data-share={net}
          >
            {LABEL[net]}
          </a>
        ))}
        <button
          type="button"
          className={cn(btn, "hover:border-primary/60 hover:text-primary")}
          disabled={!url}
          onClick={() => {
            if (!url) return;
            void navigator.clipboard?.writeText(url).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            });
          }}
          data-share="copy"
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
            onClick={() => void navigator.share({ title: "CS2 PRO", text, url }).catch(() => {})}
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
