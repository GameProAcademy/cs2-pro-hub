/**
 * VGL Admin 1.0 — command palette (Ctrl/⌘ + K).
 *
 * Only navigation and the existing entry points of existing actions: it never runs a mutation
 * by itself. "Create user" opens the same dialog the users page already has; "search users"
 * lands on the real, server-filtered list.
 */
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Search, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n";

import { ADMIN_NAV } from "./adminNav";
import { EnvBadge } from "./AdminKit";

export function useCommandPaletteHotkey(setOpen: (fn: (open: boolean) => boolean) => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);
}

export function AdminCommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");

  function go(fn: () => void) {
    onOpenChange(false);
    setQuery("");
    fn();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="overflow-hidden p-0 sm:max-w-xl" data-admin-palette>
        <DialogTitle className="sr-only">{t("adminx.palette.title")}</DialogTitle>
        <DialogDescription className="sr-only">{t("adminx.palette.hint")}</DialogDescription>
        <Command className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.16em] [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group]]:px-2 [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-2.5">
          <CommandInput
            placeholder={t("adminx.palette.placeholder")}
            value={query}
            onValueChange={setQuery}
            data-admin-palette-input
          />
          <CommandList>
            <CommandEmpty>{t("adminx.palette.empty")}</CommandEmpty>
            <CommandGroup heading={t("adminx.palette.actions")}>
              {query.trim() ? (
                <CommandItem
                  value={`search-users ${query}`}
                  onSelect={() =>
                    go(() => void navigate({ to: "/admin/users", search: { q: query.trim() } }))
                  }
                >
                  <Search className="mr-2 size-4 text-context" aria-hidden />
                  {`${t("adminx.palette.searchUsers")}: “${query.trim()}”`}
                </CommandItem>
              ) : null}
              <CommandItem
                value="create user criar usuário novo jogador"
                onSelect={() =>
                  go(() => void navigate({ to: "/admin/users", search: { create: 1 } }))
                }
              >
                <UserPlus className="mr-2 size-4 text-primary" aria-hidden />
                {t("admin.action.createUser")}
              </CommandItem>
              <CommandItem
                value="voltar produto back to app dashboard"
                onSelect={() => go(() => void navigate({ to: "/dashboard" }))}
              >
                <ArrowLeft className="mr-2 size-4 text-muted-foreground" aria-hidden />
                {t("admin.nav.backToApp")}
              </CommandItem>
            </CommandGroup>
            {ADMIN_NAV.map((group) => (
              <div key={group.id}>
                <CommandSeparator />
                <CommandGroup heading={t(group.labelKey)}>
                  {group.items.map((item) => (
                    <CommandItem
                      key={item.id}
                      value={`${t(item.labelKey)} ${t(group.labelKey)} ${item.keywords ?? ""}`}
                      onSelect={() =>
                        go(() =>
                          item.to === "/admin/users"
                            ? void navigate({ to: "/admin/users", search: item.search ?? {} })
                            : void navigate({ to: item.to }),
                        )
                      }
                    >
                      <item.icon className="mr-2 size-4 text-muted-foreground" aria-hidden />
                      <span className="flex-1">{t(item.labelKey)}</span>
                      {item.env !== "prod" ? <EnvBadge env={item.env} /> : null}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </div>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
