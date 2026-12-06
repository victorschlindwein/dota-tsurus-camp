/**
 * Dados de demonstração da jornada de prints (spec 10, §1.5).
 *
 * Tudo aqui é fictício: times com tema regional, nicknames estilo Dota e contas
 * com nomes de exibição derivados dos nicknames. Nenhum nome de pessoa real.
 */
import type { PlayerRole } from "../../src/types/domain";

export const DEMO_TOURNAMENT_NAME = "Tsurus Cup Demo";
export const DRAFT_PICK_SECONDS = 180;

export interface DemoTeam {
  name: string;
  tag: string;
  draftOrder: number;
  captainNick: string;
}

/** Ordem do draft = força na fase de grupos (1 = mais forte). */
export const DEMO_TEAMS: readonly DemoTeam[] = [
  { name: "Tsurus Vale", tag: "TSV", draftOrder: 1, captainNick: "KrakenSC" },
  { name: "Maré Itajaí", tag: "MRI", draftOrder: 2, captainNick: "MareAlta" },
  { name: "Gaspar Golems", tag: "GGL", draftOrder: 3, captainNick: "Rochedo" },
  {
    name: "Lobos de Blumenau",
    tag: "LBN",
    draftOrder: 4,
    captainNick: "LoboGuara",
  },
  {
    name: "Fênix Guabiruba",
    tag: "FNX",
    draftOrder: 5,
    captainNick: "FenixRubra",
  },
  {
    name: "Titãs do Botuverá",
    tag: "TTB",
    draftOrder: 6,
    captainNick: "TitaFirme",
  },
];

export interface DemoPlayer {
  nickname: string;
  roles: PlayerRole[];
  mmr: number | null;
  rankLabel: string | null;
}

export const DEMO_CAPTAINS: readonly DemoPlayer[] = [
  {
    nickname: "KrakenSC",
    roles: ["POS_1", "POS_2"],
    mmr: 6480,
    rankLabel: "Immortal",
  },
  { nickname: "MareAlta", roles: ["POS_2"], mmr: 5810, rankLabel: "Divine V" },
  {
    nickname: "Rochedo",
    roles: ["POS_3", "POS_4"],
    mmr: 5240,
    rankLabel: "Divine II",
  },
  {
    nickname: "LoboGuara",
    roles: ["POS_4", "POS_5"],
    mmr: 4720,
    rankLabel: "Ancient IV",
  },
  {
    nickname: "FenixRubra",
    roles: ["POS_1", "POS_2", "POS_3", "POS_4", "POS_5"],
    mmr: 4310,
    rankLabel: "Ancient II",
  },
  { nickname: "TitaFirme", roles: ["POS_3"], mmr: 3950, rankLabel: "Legend V" },
];

/**
 * Pool na ordem EXATA do draft oficial: o índice + 1 é o número do pick.
 * Roteiro snake (N=6): #1–6 times 1..6; #7–12 times 6..1; #13–18 1..6; #19–24 6..1.
 */
export const DEMO_POOL_IN_DRAFT_ORDER: readonly DemoPlayer[] = [
  {
    nickname: "BlinkCerto",
    roles: ["POS_2", "POS_3"],
    mmr: 6120,
    rankLabel: "Immortal",
  },
  { nickname: "MidOuNada", roles: ["POS_2"], mmr: 5930, rankLabel: "Divine V" },
  {
    nickname: "SupportRaiz",
    roles: ["POS_5"],
    mmr: 5480,
    rankLabel: "Divine III",
  },
  {
    nickname: "GankSurpresa",
    roles: ["POS_4"],
    mmr: 5320,
    rankLabel: "Divine II",
  },
  {
    nickname: "SmokeNaRiver",
    roles: ["POS_4", "POS_5"],
    mmr: 5100,
    rankLabel: "Divine I",
  },
  {
    nickname: "DivineRapier",
    roles: ["POS_1"],
    mmr: 4980,
    rankLabel: "Ancient V",
  },
  {
    nickname: "CarryDaVila",
    roles: ["POS_1", "POS_3"],
    mmr: 4870,
    rankLabel: "Ancient V",
  },
  {
    nickname: "WardEterno",
    roles: ["POS_5"],
    mmr: 4760,
    rankLabel: "Ancient IV",
  },
  {
    nickname: "TPdoFundo",
    roles: ["POS_3"],
    mmr: 4650,
    rankLabel: "Ancient IV",
  },
  {
    nickname: "RoshPit",
    roles: ["POS_1", "POS_2"],
    mmr: 4530,
    rankLabel: "Ancient III",
  },
  {
    nickname: "FarmLento",
    roles: ["POS_1"],
    mmr: 4410,
    rankLabel: "Ancient III",
  },
  {
    nickname: "StackDeCamp",
    roles: ["POS_4", "POS_5"],
    mmr: 4290,
    rankLabel: "Ancient II",
  },
  {
    nickname: "ArmletToggle",
    roles: ["POS_3"],
    mmr: 4180,
    rankLabel: "Ancient I",
  },
  {
    nickname: "BKBnaHora",
    roles: ["POS_2", "POS_3"],
    mmr: 4050,
    rankLabel: "Legend V",
  },
  {
    nickname: "CourierPerdido",
    roles: ["POS_5"],
    mmr: null,
    rankLabel: "Legend IV",
  },
  {
    nickname: "RunaDupla",
    roles: ["POS_2"],
    mmr: 3820,
    rankLabel: "Legend IV",
  },
  {
    nickname: "ObserverWard",
    roles: ["POS_4"],
    mmr: 3700,
    rankLabel: "Legend III",
  },
  {
    nickname: "SentryDust",
    roles: ["POS_4", "POS_5"],
    mmr: 3590,
    rankLabel: "Legend III",
  },
  {
    nickname: "LinkenSphere",
    roles: ["POS_1", "POS_2", "POS_3"],
    mmr: 3460,
    rankLabel: "Legend II",
  },
  {
    nickname: "AghanimSC",
    roles: ["POS_3", "POS_4"],
    mmr: 3340,
    rankLabel: "Legend I",
  },
  {
    nickname: "QuellingBlade",
    roles: ["POS_1"],
    mmr: 3210,
    rankLabel: "Archon V",
  },
  {
    nickname: "MantaStyle",
    roles: ["POS_1", "POS_2"],
    mmr: null,
    rankLabel: null,
  },
  {
    nickname: "EulDoVento",
    roles: ["POS_4"],
    mmr: 2980,
    rankLabel: "Archon III",
  },
  {
    nickname: "GlimmerCape",
    roles: ["POS_5"],
    mmr: 2850,
    rankLabel: "Archon II",
  },
];

export const TOTAL_PICKS = DEMO_POOL_IN_DRAFT_ORDER.length;

/** Pick feito por clique real do capitão `cap_c` (time de draftOrder 3). */
export const CAPTAIN_CLICK_PICK = 10;

/** draftOrder (1-based) do time que escolhe no pick `pickNumber` (1-based). */
export function draftOrderForPick(pickNumber: number): number {
  const n = DEMO_TEAMS.length;
  const round = Math.floor((pickNumber - 1) / n);
  const pos = (pickNumber - 1) % n;
  return round % 2 === 0 ? pos + 1 : n - pos;
}

export type DemoAccountKey =
  "cap_b" | "cap_c" | "m1" | "m2" | "m3" | "m4" | "m5";

export interface DemoAccount {
  key: DemoAccountKey;
  displayName: string;
  role: "CAPTAIN" | "MEMBER";
  /** Capitães: draftOrder do time vinculado. */
  teamDraftOrder?: number;
  /** Integrantes: nickname do jogador vinculado. */
  playerNick?: string;
}

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { key: "cap_b", displayName: "MareAlta", role: "CAPTAIN", teamDraftOrder: 2 },
  { key: "cap_c", displayName: "Rochedo", role: "CAPTAIN", teamDraftOrder: 3 },
  {
    key: "m1",
    displayName: "CarryDaVila",
    role: "MEMBER",
    playerNick: "CarryDaVila",
  },
  {
    key: "m2",
    displayName: "MidOuNada",
    role: "MEMBER",
    playerNick: "MidOuNada",
  },
  {
    key: "m3",
    displayName: "WardEterno",
    role: "MEMBER",
    playerNick: "WardEterno",
  },
  {
    key: "m4",
    displayName: "BlinkCerto",
    role: "MEMBER",
    playerNick: "BlinkCerto",
  },
  { key: "m5", displayName: "RoshPit", role: "MEMBER", playerNick: "RoshPit" },
];

/**
 * Simulações do mock draft, salvas NESTA ordem (estabiliza o desempate por
 * `createdAt`). Cada troca permuta os jogadores de dois slots consecutivos de
 * times diferentes (pares disjuntos), então cada troca custa 2 acertos:
 * 22, 18, 14, 10, 6 e 2 acertos de 24.
 */
export const MOCK_DRAFT_SWAPS: ReadonlyArray<{
  account: DemoAccountKey;
  swaps: number;
}> = [
  { account: "cap_b", swaps: 1 },
  { account: "cap_c", swaps: 3 },
  { account: "m1", swaps: 5 },
  { account: "m2", swaps: 7 },
  { account: "m3", swaps: 9 },
  { account: "m4", swaps: 11 },
];

/** Pares disjuntos de slots (1-based) que sempre pertencem a times diferentes. */
const MOCK_SWAP_PAIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 2],
  [3, 4],
  [5, 6],
  [7, 8],
  [9, 10],
  [11, 12],
  [13, 14],
  [15, 16],
  [17, 18],
  [19, 20],
  [21, 22],
  [23, 24],
];

/** Lista de nicknames por slot (índice 0 = pick #1) após `swaps` trocas. */
export function buildMockDraftNicknames(swaps: number): string[] {
  if (swaps < 0 || swaps > MOCK_SWAP_PAIRS.length) {
    throw new Error(`Quantidade de trocas inválida: ${swaps}`);
  }
  const slots = DEMO_POOL_IN_DRAFT_ORDER.map((p) => p.nickname);
  for (const [a, b] of MOCK_SWAP_PAIRS.slice(0, swaps)) {
    if (draftOrderForPick(a) === draftOrderForPick(b)) {
      throw new Error(`Par de troca ${a}/${b} pertence ao mesmo time.`);
    }
    const tmp = slots[a - 1]!;
    slots[a - 1] = slots[b - 1]!;
    slots[b - 1] = tmp;
  }
  return slots;
}

/** Mensagens do chat do draft (Fase B), em ordem fixa, uma por conta. */
export const CHAT_MESSAGES: ReadonlyArray<{
  account: DemoAccountKey;
  content: string;
}> = [
  { account: "m1", content: "Boa sorte a todos os capitães!" },
  {
    account: "cap_b",
    content: "Já sei quem eu vou pegar na próxima rodada...",
  },
  { account: "m3", content: "Esse snake tá equilibrado demais, gostei" },
  { account: "cap_c", content: "Pick feito, agora é com vocês" },
  { account: "m4", content: "Alguém aposta na Fênix pra zebra?" },
  { account: "m2", content: "Que draft, hein? A rodada 2 tá pegando fogo" },
];

// ---------------------------------------------------------------------------
// Fase de grupos (Md1) e bolão
// ---------------------------------------------------------------------------

/** Zebras da fase de grupos: [vencedor, perdedor]. */
const GROUP_UPSETS: ReadonlyArray<readonly [string, string]> = [["FNX", "MRI"]];

function strength(tag: string): number {
  const team = DEMO_TEAMS.find((t) => t.tag === tag);
  if (!team) throw new Error(`Tag desconhecida: ${tag}`);
  return team.draftOrder;
}

function pairKey(tagA: string, tagB: string): string {
  return [tagA, tagB].sort((a, b) => strength(a) - strength(b)).join("-");
}

/** Pares canônicos (mais forte primeiro), em ordem estável. */
export const GROUP_PAIRS: ReadonlyArray<readonly [string, string]> = (() => {
  const pairs: Array<readonly [string, string]> = [];
  for (let i = 0; i < DEMO_TEAMS.length; i += 1) {
    for (let j = i + 1; j < DEMO_TEAMS.length; j += 1) {
      pairs.push([DEMO_TEAMS[i]!.tag, DEMO_TEAMS[j]!.tag]);
    }
  }
  return pairs;
})();

export interface SeriesResult {
  winnerTag: string;
  loserTag: string;
  winnerScore: number;
  loserScore: number;
  winnerKills: number;
  loserKills: number;
}

/**
 * Resultado fixo de um jogo de grupo (Md1). O mais forte vence, exceto nas
 * zebras. Kills variam por par para que o `totalKills` nunca empate.
 */
export function groupResult(tagA: string, tagB: string): SeriesResult {
  const key = pairKey(tagA, tagB);
  const index = GROUP_PAIRS.findIndex(([a, b]) => `${a}-${b}` === key);
  if (index < 0) throw new Error(`Par de grupo desconhecido: ${key}`);
  const [strong, weak] = GROUP_PAIRS[index]!;
  const upset = GROUP_UPSETS.some(([w, l]) => w === weak && l === strong);
  const winnerTag = upset ? weak : strong;
  const loserTag = upset ? strong : weak;
  return {
    winnerTag,
    loserTag,
    winnerScore: 1,
    loserScore: 0,
    winnerKills: 31 + ((index * 7) % 13),
    loserKills: 14 + ((index * 5) % 11),
  };
}

/**
 * Matriz fixa de votos do bolão: quantos dos 7 votantes apostam no azarão em
 * cada par de `GROUP_PAIRS` (mesma ordem). Gera porcentagens variadas (nada de
 * 100% / 0% em todos os jogos) e pontuações diferentes no ranking.
 */
const UNDERDOG_VOTES: readonly number[] = [
  1, 3, 2, 0, 1, 2, 4, 3, 1, 2, 1, 3, 2, 1, 2,
];

export const PREDICTION_VOTERS: readonly DemoAccountKey[] = [
  "cap_b",
  "cap_c",
  "m1",
  "m2",
  "m3",
  "m4",
  "m5",
];

export function predictedWinnerTag(
  tagA: string,
  tagB: string,
  voterIndex: number,
): string {
  const key = pairKey(tagA, tagB);
  const index = GROUP_PAIRS.findIndex(([a, b]) => `${a}-${b}` === key);
  const [strong, weak] = GROUP_PAIRS[index]!;
  const underdogVotes = UNDERDOG_VOTES[index] ?? 0;
  // Rotaciona quem aposta no azarão para variar os votantes de jogo a jogo.
  const backsUnderdog =
    (voterIndex + index * 3) % PREDICTION_VOTERS.length < underdogVotes;
  return backsUnderdog ? weak : strong;
}

// ---------------------------------------------------------------------------
// Playoffs (Md3)
// ---------------------------------------------------------------------------

/** Zebras dos playoffs: [vencedor, perdedor]. */
const PLAYOFF_UPSETS: ReadonlyArray<readonly [string, string]> = [
  ["GGL", "MRI"],
];

/**
 * Resultado fixo de uma série de playoffs (Md3). Vence o melhor seed, exceto nas
 * zebras. `seriesIndex` (ordem de lançamento) alterna 2–0 e 2–1.
 */
export function playoffResult(
  tagA: string,
  tagB: string,
  seedOf: (tag: string) => number,
  seriesIndex: number,
): SeriesResult {
  const upsetA = PLAYOFF_UPSETS.some(([w, l]) => w === tagA && l === tagB);
  const upsetB = PLAYOFF_UPSETS.some(([w, l]) => w === tagB && l === tagA);
  const aWins = upsetA || (!upsetB && seedOf(tagA) < seedOf(tagB));
  const twoOne = seriesIndex % 2 === 1;
  return {
    winnerTag: aWins ? tagA : tagB,
    loserTag: aWins ? tagB : tagA,
    winnerScore: 2,
    loserScore: twoOne ? 1 : 0,
    winnerKills: (twoOne ? 78 : 55) + ((seriesIndex * 7) % 11),
    loserKills: (twoOne ? 61 : 29) + ((seriesIndex * 5) % 9),
  };
}
