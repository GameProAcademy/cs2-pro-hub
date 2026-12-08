/**
 * The ONE sign-out used by every area (app, admin, setup): drop cached data, end the session
 * through Supabase Auth (`signOutEverywhere`) and go to the login. Never a second auth path.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";

import { signOutEverywhere } from "@/lib/auth";

export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useCallback(async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await signOutEverywhere();
    await navigate({ to: "/login", replace: true });
  }, [queryClient, navigate]);
}
