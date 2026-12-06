import type { BrowserContext, Page } from "@playwright/test";

/**
 * Tolerância a quedas do renderer do Chrome headless.
 *
 * Em containers com pouca memória livre o Chrome derruba abas ("Target/Page
 * crashed") sem relação com a aplicação: isso foi reproduzido abrindo apenas
 * páginas do campeonato seed em 6 contextos simultâneos. Cada passo da jornada
 * é escrito de forma idempotente e, se a aba cair, ela é reaberta no mesmo
 * contexto (mesma sessão) e o passo é repetido.
 */
export const MAX_CRASH_RETRIES = 6;
const SETTLE_BEFORE_REOPEN_MS = 2_000;

export function isRendererCrash(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /(Target|Page) crashed/i.test(message);
}

export class Tab {
  page!: Page;
  /** Marcado pelo evento `crash` da página atual. */
  crashed = false;
  /** Restaura o estado de UI que não está na URL (ex.: aba do painel admin). */
  onRestore?: (page: Page) => Promise<void>;

  constructor(
    readonly context: BrowserContext,
    readonly label: string,
  ) {}

  async open(): Promise<this> {
    await this.attach(await this.context.newPage());
    return this;
  }

  private async attach(page: Page): Promise<void> {
    this.page = page;
    this.crashed = false;
    page.on("crash", () => {
      if (this.page === page) this.crashed = true;
    });
  }

  async reopen(): Promise<void> {
    let url = "about:blank";
    try {
      url = this.page.url();
    } catch {
      // página já descartada
    }
    await this.page.close().catch(() => undefined);
    await this.attach(await this.context.newPage());
    if (url && url !== "about:blank") {
      await this.page.goto(url);
      if (this.onRestore) await this.onRestore(this.page);
    }
  }

  /**
   * Estaciona a aba em about:blank para liberar memória. Se o renderer cair
   * aqui, tudo bem: a aba fica marcada e é reaberta no próximo uso resiliente.
   */
  async park(): Promise<void> {
    await this.page.goto("about:blank").catch((e: unknown) => {
      if (!isRendererCrash(e)) throw e;
      this.crashed = true;
    });
  }

  async close(): Promise<void> {
    await this.page.close().catch(() => undefined);
  }
}

/**
 * Executa `fn`; se uma das abas cair, reabre as abas informadas e repete com
 * `attempt` > 0, para que o passo confira o que já foi feito antes de agir.
 */
export async function resilient<T>(
  label: string,
  tabs: Tab[],
  fn: (attempt: number) => Promise<T>,
  log: (message: string) => void,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (error) {
      if (!isRendererCrash(error) || attempt >= MAX_CRASH_RETRIES) throw error;
      // Reabre só as abas que caíram (menos processos novos de uma vez).
      const crashed = tabs.filter((t) => t.crashed);
      const toReopen = crashed.length > 0 ? crashed : tabs;
      log(
        `AVISO: o renderer do Chrome caiu em "${label}"; reabrindo ${toReopen
          .map((t) => t.label)
          .join(", ")} e repetindo (${attempt + 1}/${MAX_CRASH_RETRIES}).`,
      );
      await new Promise((r) => setTimeout(r, SETTLE_BEFORE_REOPEN_MS));
      for (const tab of toReopen) {
        // Se a própria reabertura cair, a próxima tentativa trata de novo.
        await tab.reopen().catch((e: unknown) => {
          if (!isRendererCrash(e)) throw e;
        });
      }
    }
  }
}
