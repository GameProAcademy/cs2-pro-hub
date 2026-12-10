/**
 * MATCH IMPORTER 1.3.0 — wires the direct-import bridge (`lib/importer/directBridge.ts`) into the
 * authenticated app shell: real server functions and upload pipeline, plus the confirmation the
 * player gives on the page when a request waited for a sign-in. Mounted on every page; the bridge
 * itself is module-level, so imports survive navigation.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useT } from "@/i18n";
import { fill } from "@/lib/format";
import {
  linkGcDemoUpload,
  markGcAcquisitionFailed,
  reportGcMatches,
} from "@/lib/gcImport.functions";
import { startDirectBridge } from "@/lib/importer/directBridge";
import type { DirectDeps, DirectImportRequest } from "@/lib/importer/directImport";
import { pollJob, submitDemo } from "@/lib/pipeline/client";
import type { Companion } from "@/lib/steam/autoimport/companion";
import { decompressReplay } from "@/lib/steam/autoimport/decompress";
import {
  linkSteamDemoUpload,
  markSteamAcquisitionFailed,
  reportSteamGcpdMatches,
} from "@/lib/steamAutoImport.functions";

const LABEL = { steam: "Steam", gamersclub: "Gamers Club", faceit: "FACEIT" } as const;

function deps(companion: Companion): DirectDeps {
  return {
    companion,
    steam: {
      report: (data) => reportSteamGcpdMatches({ data }),
      link: (data) => linkSteamDemoUpload({ data }),
      fail: (data) => markSteamAcquisitionFailed({ data }),
      decompress: decompressReplay,
    },
    gc: {
      report: (data) => reportGcMatches({ data }),
      link: (data) => linkGcDemoUpload({ data }),
      fail: (data) => markGcAcquisitionFailed({ data }),
    },
    bunzip: decompressReplay,
    submit: async (file, onProgress, signal) => {
      const r = await submitDemo(file, {
        signal,
        onProgress: (p) => {
          if (p.state === "uploading") onProgress(p.percent);
        },
      });
      return { jobId: r.jobId, duplicate: r.duplicate };
    },
    pollJob,
  };
}

/* confirmation store (one pending question at a time; requests run one after another) */
let confirmReq: DirectImportRequest | null = null;
let confirmResolve: ((ok: boolean) => void) | null = null;
const listeners = new Set<() => void>();
const setConfirm = (req: DirectImportRequest | null) => {
  confirmReq = req;
  listeners.forEach((l) => l());
};
const askConfirm = (req: DirectImportRequest) =>
  new Promise<boolean>((resolve) => {
    confirmResolve = resolve;
    setConfirm(req);
  });

export function DirectImportBridge() {
  const t = useT();
  const queryClient = useQueryClient();
  const confirm = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => confirmReq,
    () => null,
  );

  useEffect(() => {
    startDirectBridge({
      deps,
      confirm: askConfirm,
      settled: () => {
        void queryClient.invalidateQueries({ queryKey: ["pipeline"] });
        void queryClient.invalidateQueries({ queryKey: ["gc-import"] });
      },
    });
  }, [queryClient]);

  const answer = (ok: boolean) => {
    confirmResolve?.(ok);
    confirmResolve = null;
    setConfirm(null);
  };
  return (
    <AlertDialog open={confirm !== null} onOpenChange={(open) => (!open ? answer(false) : null)}>
      <AlertDialogContent data-direct-import-confirm>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("mi13.confirm.title")}</AlertDialogTitle>
          <AlertDialogDescription>
            {confirm
              ? fill(t("mi13.confirm.body"), {
                  n: String(confirm.keys.length),
                  platform: LABEL[confirm.platform],
                })
              : null}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => answer(false)}>
            {t("mi13.confirm.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction onClick={() => answer(true)} data-direct-import-go>
            {t("mi13.confirm.import")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
