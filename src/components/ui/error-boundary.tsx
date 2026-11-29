"use client";

import { unstable_catchError, type ErrorInfo } from "next/error";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "./button";

interface FeatureErrorBoundaryProps {
  title?: string;
}

function FeatureErrorFallback(
  props: FeatureErrorBoundaryProps,
  errorInfo: ErrorInfo,
) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-rose-500/40 bg-rose-950/20 p-6 text-slate-100"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 shrink-0 text-rose-400 mt-0.5" />
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-rose-200">
              {props.title ?? "Erro ao carregar seção"}
            </h3>
            <p className="text-xs text-rose-200/80">
              {errorInfo.error.message ||
                "Falha inesperada ao renderizar este módulo."}
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => errorInfo.unstable_retry()}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Tentar novamente
        </Button>
      </div>
    </div>
  );
}

export const FeatureErrorBoundary = unstable_catchError(FeatureErrorFallback);
