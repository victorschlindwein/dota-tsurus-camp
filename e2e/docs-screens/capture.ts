import fs from "node:fs";
import path from "node:path";
import { expect, type BrowserContext, type Page } from "@playwright/test";
import { trackPageErrors, type PageErrorTracker } from "../helpers";
import { SCREENS, screenById, type ScreenId } from "./manifest";

export const STAGING_DIR = path.resolve("test-results/docs-screens/out");
export const DEFAULT_OUT_DIR = path.resolve("docs/guia/img");

export function resolveOutDir(): string {
  const custom = process.env.DOCS_SCREENS_OUT_DIR?.trim();
  return custom ? path.resolve(custom) : DEFAULT_OUT_DIR;
}

/**
 * Observa erros de TODAS as páginas de todos os contextos da jornada
 * (`console.error`, `pageerror` e respostas HTTP 5xx).
 */
export class ErrorWatch {
  private readonly trackers: Array<{
    label: string;
    tracker: PageErrorTracker;
  }> = [];

  attach(context: BrowserContext, label: string): void {
    for (const page of context.pages()) this.track(page, label);
    context.on("page", (page) => this.track(page, label));
  }

  private track(page: Page, label: string): void {
    // Quedas do renderer são tratadas (e logadas) por `resilient()`.
    this.trackers.push({ label, tracker: trackPageErrors(page) });
  }

  /** Falha com o id do print (ou etapa) se qualquer página registrou erro. */
  assertClean(where: string): void {
    const problems: string[] = [];
    for (const { label, tracker } of this.trackers) {
      for (const e of tracker.consoleErrors) {
        problems.push(`[${label}] console.error: ${e}`);
      }
      for (const e of tracker.pageErrors) {
        problems.push(`[${label}] pageerror: ${e}`);
      }
      for (const e of tracker.serverErrors) {
        problems.push(`[${label}] HTTP ${e}`);
      }
    }
    expect(problems, `Erros de página detectados em "${where}"`).toEqual([]);
  }
}

export interface CaptureOptions {
  /** Espera antes do print (padrão 1500 ms; SSE nunca chega a networkidle). */
  settleMs?: number;
  /** Guarda de estado executada imediatamente antes do screenshot. */
  guard?: () => Promise<void>;
}

/**
 * Captura determinística de um print do manifesto (spec 10, §1.6):
 * prontidão → fontes → enquadramento → espera → checagem de erros → screenshot.
 * O PNG vai para a área de staging; a publicação é atômica no fim da jornada.
 */
export async function capture(
  page: Page,
  id: ScreenId,
  watch: ErrorWatch,
  options: CaptureOptions = {},
): Promise<void> {
  const spec = screenById(id);

  await expect(
    page.getByText(spec.ready).first(),
    `[${id}] marcador de prontidão "${spec.ready}" não apareceu`,
  ).toBeVisible();

  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  const frame = spec.frame ?? "top";
  if (frame === "top") {
    await page.evaluate(() => window.scrollTo(0, 0));
  } else {
    const target = page.getByText(frame.scrollTo, { exact: false }).first();
    await target.scrollIntoViewIfNeeded();
    // Deixa o alvo no topo do viewport, abaixo do cabeçalho fixo (56px).
    await target.evaluate((el) => {
      const top = el.getBoundingClientRect().top + window.scrollY - 80;
      window.scrollTo(0, Math.max(0, top));
    });
  }

  await page.waitForTimeout(options.settleMs ?? 1500);

  if (options.guard) await options.guard();
  watch.assertClean(id);

  fs.mkdirSync(STAGING_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(STAGING_DIR, `${id}.png`),
    type: "png",
    fullPage: false,
    animations: "disabled",
    caret: "hide",
  });
}

function readPngSize(file: string): { width: number; height: number } {
  const buf = fs.readFileSync(file);
  // Cabeçalho PNG: largura e altura (big-endian) nos bytes 16..23 do IHDR.
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/**
 * Publicação atômica (spec 10, §1.6): só copia para o destino quando TODOS os
 * ids do manifesto estão no staging com 1400×900. Retorna os arquivos gravados.
 */
export function publishScreens(): { outDir: string; files: string[] } {
  const missing: string[] = [];
  for (const { id } of SCREENS) {
    const file = path.join(STAGING_DIR, `${id}.png`);
    if (!fs.existsSync(file)) {
      missing.push(id);
      continue;
    }
    const { width, height } = readPngSize(file);
    if (width !== 1400 || height !== 900) {
      throw new Error(
        `[docs-screens] ${id}.png tem ${width}×${height}; esperado 1400×900.`,
      );
    }
  }
  if (missing.length > 0) {
    throw new Error(
      `[docs-screens] Prints faltando no staging: ${missing.join(", ")}`,
    );
  }

  const outDir = resolveOutDir();
  fs.mkdirSync(outDir, { recursive: true });
  const files: string[] = [];
  for (const { id } of SCREENS) {
    const name = `${id}.png`;
    fs.copyFileSync(path.join(STAGING_DIR, name), path.join(outDir, name));
    files.push(name);
  }
  return { outDir, files };
}

/** Aviso (não erro): PNGs no guia que não estão no manifesto. */
export function listOrphanGuideImages(): string[] {
  if (!fs.existsSync(DEFAULT_OUT_DIR)) return [];
  const known = new Set<string>(SCREENS.map((s) => `${s.id}.png`));
  return fs
    .readdirSync(DEFAULT_OUT_DIR)
    .filter((f) => f.toLowerCase().endsWith(".png") && !known.has(f));
}
