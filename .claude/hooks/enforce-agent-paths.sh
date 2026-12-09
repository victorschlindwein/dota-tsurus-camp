#!/usr/bin/env bash
# PreToolUse hook (Edit|Write|NotebookEdit) declarado no frontmatter de cada subagente.
# Uso: enforce-agent-paths.sh <nome-do-agente>
# Bloqueia (exit 2) edições em arquivos do projeto fora das fronteiras do agente.
# Arquivos fora do repositório (ex.: diretórios temporários) não são restringidos.
set -euo pipefail

agent="${1:?agente não informado}"
input="$(cat)"
file="$(jq -r '.tool_input.file_path // .tool_input.notebook_path // empty' <<<"$input")"
[[ -z "$file" ]] && exit 0

root="${CLAUDE_PROJECT_DIR:-$(pwd)}"
root="${root%/}"
[[ "$file" != /* ]] && file="$root/$file"
file="$(realpath -m -- "$file")"

# Fora do projeto: não é responsabilidade deste hook.
[[ "$file" != "$root"/* ]] && exit 0
rel="${file#"$root"/}"

deny() {
  echo "Bloqueado: o subagente '$agent' não pode editar '$rel'. $1 Se a mudança for necessária, reporte ao Orquestrador para delegar ao agente responsável." >&2
  exit 2
}

case "$agent" in
  architect)
    case "$rel" in
      docs/specs/*.md) exit 0 ;;
    esac
    deny "Permitido apenas: docs/specs/**/*.md."
    ;;

  backend-engineer)
    case "$rel" in
      src/features/*/components/* | src/features/*/hooks/*) deny "UI de features pertence ao frontend-engineer." ;;
      src/app/api/* | src/server/* | src/actions/* | src/lib/* | src/types/*) exit 0 ;;
      src/features/*/*) exit 0 ;;
      src/instrumentation.ts | drizzle/* | drizzle.config.ts) exit 0 ;;
      e2e/* | playwright*.config.ts) exit 0 ;;
      bot/*) exit 0 ;;
    esac
    deny "Permitido: src/app/api, src/server, src/actions, src/lib, src/types, src/features/* (exceto components/ e hooks/), src/instrumentation.ts, drizzle/, drizzle.config.ts, e2e/, playwright*.config.ts e bot/ (serviço Go do bot de sala)."
    ;;

  frontend-engineer)
    case "$rel" in
      src/app/api/*) deny "Endpoints pertencem ao backend-engineer." ;;
      src/app/*/page.tsx | src/app/page.tsx | src/app/*/layout.tsx | src/app/layout.tsx) exit 0 ;;
      src/app/*/loading.tsx | src/app/loading.tsx | src/app/*/error.tsx | src/app/error.tsx) exit 0 ;;
      src/app/*/not-found.tsx | src/app/not-found.tsx | src/app/*/template.tsx | src/app/template.tsx) exit 0 ;;
      src/components/* | src/hooks/* | src/features/*/components/* | src/features/*/hooks/*) exit 0 ;;
      src/*.css | postcss.config.mjs | tailwind.config.*) exit 0 ;;
    esac
    deny "Permitido: páginas/layouts/loading/error/not-found/template em src/app (exceto api), src/components, src/hooks, src/features/*/components, src/features/*/hooks e arquivos CSS/Tailwind."
    ;;

  docs-writer)
    case "$rel" in
      docs/guia/* | README.md) exit 0 ;;
    esac
    deny "Permitido apenas: docs/guia/** e README.md."
    ;;

  qa-reviewer)
    deny "O qa-reviewer apenas audita e reporta APROVADO/REPROVADO; não edita arquivos do projeto."
    ;;

  *)
    echo "enforce-agent-paths: agente desconhecido '$agent'." >&2
    exit 2
    ;;
esac
