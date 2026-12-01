"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { logoutAction } from "@/features/auth/auth-actions";
import { logoutAdminAction } from "@/features/tournament/tournament-actions";
import { Button } from "@/components/ui/button";

export function LogoutButtonClient({
  size = "sm",
  variant = "outline",
}: {
  size?: "sm" | "md" | "lg";
  variant?: "outline" | "ghost" | "secondary";
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      loading={isPending}
      onClick={() => {
        startTransition(async () => {
          await Promise.all([logoutAction(), logoutAdminAction()]);
          router.push("/login");
          router.refresh();
        });
      }}
    >
      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Sair</span>
    </Button>
  );
}
