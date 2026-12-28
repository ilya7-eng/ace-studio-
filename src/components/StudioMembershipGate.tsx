import { useAuthActions } from "@convex-dev/auth/react";
import { useAction, useConvexAuth } from "convex/react";
import { type ReactNode, useEffect, useState } from "react";
import { api } from "../../convex/_generated/api";

export function StudioMembershipGate({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const recheck = useAction(api.viktorMembership.recheck);
  const { signOut } = useAuthActions();
  const [state, setState] = useState<
    "checking" | "allowed" | "denied" | "error"
  >("checking");
  useEffect(() => {
    if (!isAuthenticated) {
      setState("checking");
      return;
    }
    let active = true;
    recheck({})
      .then(result => {
        if (!active) return;
        setState(
          result.status === "allowed"
            ? "allowed"
            : result.status === "denied"
              ? "denied"
              : "error",
        );
      })
      .catch(() => {
        if (active) setState("error");
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated, recheck]);
  if (!isAuthenticated && !isLoading) return <>{children}</>;
  if (state === "allowed") return <>{children}</>;
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">Ace Studio</h1>
      <p role="status">
        {state === "checking"
          ? "Checking workspace access..."
          : state === "denied"
            ? "This Viktor account is not a member of this workspace."
            : "Workspace access could not be verified. Reload to try again."}
      </p>
      {state !== "checking" && (
        <button
          type="button"
          className="underline"
          onClick={() => void signOut()}
        >
          Use another Viktor account
        </button>
      )}
    </main>
  );
}
