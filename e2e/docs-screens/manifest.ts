/**
 * Lista canônica dos prints do Guia de Uso (spec 10, §3.2 e §4).
 * O arquivo gerado é `<OUT_DIR>/<id>.png`.
 */
export type ScreenPhase = "A" | "B" | "C1" | "C2" | "D" | "E";
export type ScreenProfile =
  "visitor" | "member" | "captainTurn" | "captainWaiting" | "admin";

export interface ScreenSpec {
  id: string;
  phase: ScreenPhase;
  profile: ScreenProfile;
  path: (slug: string) => string;
  /** Texto que indica que a tela está pronta (conexão SSE, título da seção...). */
  ready: string;
  /** Enquadramento: topo da página ou rolar até o texto informado. */
  frame?: "top" | { scrollTo: string };
  /** Ação de UI antes do print (descrição; implementada na jornada). */
  setup?: string;
}

export const SCREENS = [
  {
    id: "01-inicio",
    phase: "A",
    profile: "visitor",
    path: () => "/",
    ready: "Campeonatos Ativos e Recentes",
  },
  {
    id: "02-visao-geral",
    phase: "A",
    profile: "visitor",
    path: (slug) => `/t/${slug}`,
    ready: "Times Participantes (6)",
  },
  {
    id: "03-planilha-draft",
    phase: "B",
    profile: "visitor",
    path: (slug) => `/t/${slug}/draft`,
    ready: "Última Escolha",
    setup: "Pick #10 feito pelo cap_c; print em até 3s após o evento SSE.",
  },
  {
    id: "04-grupos-playoffs",
    phase: "C1",
    profile: "visitor",
    path: (slug) => `/t/${slug}/bracket`,
    ready: "Placar ao Vivo (SSE)",
  },
  {
    id: "05-bolao",
    phase: "C1",
    profile: "visitor",
    path: (slug) => `/t/${slug}/predictions`,
    ready: "Bolão ao Vivo (SSE)",
  },
  {
    id: "06-login",
    phase: "A",
    profile: "visitor",
    path: () => "/login",
    ready: "Entrar",
  },
  {
    id: "07-portal-jogador",
    phase: "C1",
    profile: "member",
    path: () => "/portal",
    ready: "Portal de CarryDaVila",
  },
  {
    id: "08-mock-draft",
    phase: "A",
    profile: "member",
    path: (slug) => `/t/${slug}/mock-draft`,
    ready: "Simulação Salva",
  },
  {
    id: "09-chat-draft",
    phase: "B",
    profile: "member",
    path: (slug) => `/t/${slug}/draft`,
    ready: "Tempo Real Conectado",
    setup: "Abrir o painel 'Chat do Draft' com as 6 mensagens.",
  },
  {
    id: "10-sala-capitao",
    phase: "B",
    profile: "captainTurn",
    path: (slug) => `/t/${slug}/captain`,
    ready: "É A SUA VEZ DE ESCOLHER!",
  },
  {
    id: "11-admin-campeonatos",
    phase: "A",
    profile: "admin",
    path: () => "/admin",
    ready: "Tsurus Cup Demo",
  },
  {
    id: "12-admin-painel-campeonato",
    phase: "A",
    profile: "admin",
    path: (slug) => `/admin/t/${slug}`,
    ready: "Configurações do Campeonato",
    setup: "Aba 'Configurações & Fases'.",
  },
  {
    id: "13-admin-usuarios",
    phase: "A",
    profile: "admin",
    path: () => "/admin/users",
    ready: "Gerenciamento de Usuários",
    setup: "Busca com o prefixo dos usuários demo da execução.",
  },
  {
    id: "14-admin-jogadores",
    phase: "A",
    profile: "admin",
    path: () => "/admin/players",
    ready: "Jogadores Cadastrados (30 de",
    setup: "Filtro de campeonato = Tsurus Cup Demo.",
  },
  {
    id: "15-admin-elenco-times",
    phase: "A",
    profile: "admin",
    path: (slug) => `/admin/t/${slug}`,
    ready: "Times, Capitães & Ordem do Draft (6)",
    setup: "Aba 'Elenco & Times'.",
  },
  {
    id: "16-admin-controle-draft",
    phase: "B",
    profile: "admin",
    path: (slug) => `/admin/t/${slug}`,
    ready: "Desfazer Último Pick (#10)",
    setup: "Aba 'Controle do Draft'.",
  },
  {
    id: "17-admin-partidas-playoffs",
    phase: "C1",
    profile: "admin",
    path: (slug) => `/admin/t/${slug}`,
    ready: "Fase de Grupos (Round Robin) (15)",
    setup: "Aba 'Partidas & Playoffs'.",
  },
  {
    id: "18-sala-capitao-aguardando",
    phase: "B",
    profile: "captainWaiting",
    path: (slug) => `/t/${slug}/captain`,
    ready: "Aguardando escolha de",
  },
  {
    id: "19-bolao-palpite",
    phase: "C1",
    profile: "member",
    path: (slug) => `/t/${slug}/predictions`,
    ready: "Bolão ao Vivo (SSE)",
  },
  {
    id: "20-mock-draft-ranking",
    phase: "C1",
    profile: "visitor",
    path: (slug) => `/t/${slug}/mock-draft`,
    ready: "Ranking de Simulações (Mock Draft)",
    frame: { scrollTo: "Ranking de Simulações (Mock Draft)" },
  },
  {
    id: "21-admin-avancar-playoffs",
    phase: "C2",
    profile: "admin",
    path: (slug) => `/admin/t/${slug}`,
    ready: "Progresso da Fase de Grupos: 15 / 15",
    frame: { scrollTo: "Transição de Fases & Desempate Manual" },
    setup: "Aba 'Configurações & Fases'.",
  },
  {
    id: "22-playoffs-chaveamento",
    phase: "D",
    profile: "visitor",
    path: (slug) => `/t/${slug}/bracket`,
    ready: "Placar ao Vivo (SSE)",
    frame: { scrollTo: "Playoffs — Asymmetric Double Elimination" },
  },
  {
    id: "23-campeao",
    phase: "E",
    profile: "visitor",
    path: (slug) => `/t/${slug}/bracket`,
    ready: "Campeão do Torneio",
  },
] as const satisfies readonly ScreenSpec[];

export type ScreenId = (typeof SCREENS)[number]["id"];

export function screenById(id: ScreenId): ScreenSpec {
  const spec = SCREENS.find((s) => s.id === id);
  if (!spec) throw new Error(`Print desconhecido no manifesto: ${id}`);
  return spec;
}
