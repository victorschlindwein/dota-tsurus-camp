import { Suspense } from "react";
import { FeatureErrorBoundary } from "@/components/ui/error-boundary";
import {
  LoginGate,
  LoginGateSkeleton,
} from "@/features/auth/components/login-gate";

export const dynamic = "force-dynamic";

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <div className="mx-auto max-w-md py-8 sm:py-12">
      <FeatureErrorBoundary title="Erro ao carregar tela de login">
        <Suspense fallback={<LoginGateSkeleton />}>
          {searchParams.then((sp) => (
            <LoginGate
              rawRedirect={
                typeof sp.redirect === "string"
                  ? sp.redirect
                  : typeof sp.next === "string"
                    ? sp.next
                    : undefined
              }
            />
          ))}
        </Suspense>
      </FeatureErrorBoundary>
    </div>
  );
}
