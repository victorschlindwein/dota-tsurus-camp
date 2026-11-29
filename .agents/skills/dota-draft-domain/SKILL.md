---
name: dota-draft-domain
description: Regras de negócio do sistema de campeonatos locais de Dota 2, gestão dinâmica de jogadores/times, chaveamento híbrido, controle administrativo total e motor de draft ao vivo com visualização pública.
---

# Domínio: Campeonato & Draft ao Vivo de Dota 2

## 1. Entidades Principais
- **Campeonato (`Tournament`):** Possui nome, status (`DRAFT_PENDING`, `DRAFT_ACTIVE`, `GROUP_STAGE`, `PLAYOFFS`, `FINISHED`), estrutura (`ROUND_ROBIN_TO_ASYMMETRIC_DOUBLE_ELIM`), configurações do draft (tempo por escolha em segundos) e formato padrão das séries (`groupBestOf = 1`, `playoffBestOf = 3`, `grandFinalBestOf = 3`).
- **Jogador (`Player`):** Nickname, MMR/Rank ou Tier estimado (**opcional**), posição preferencial lista de posições aptas (roles: array não-vazio com 1 a 5 opções entre Pos 1 e Pos 5, sem restrição máxima além das 5 posições do jogo) e status no campeonato (`AVAILABLE`, `DRAFTED`).
- **Time (`Team`):** Nome, tag, capitão (ocupa o 1º slot e inicia com status `DRAFTED`), lista de jogadores (máx. 5 no total, contando o capitão) e pontuação na fase de grupos (`wins`, `losses`, `totalKills`, `seed`).
- **Partida (`Match`):** Etapa (`GROUP_STAGE`, `UPPER_BRACKET`, `LOWER_BRACKET`, `GRAND_FINAL`), rodada, `bestOf`, `teamA`, `teamB`, placar, `killsTeamA`, `killsTeamB`, `isWalkover` e vencedor.

## 2. Regras do Motor de Draft ao Vivo
- **Escala Dinâmica de Times:** O torneio suporta qualquer quantidade $N \ge 4$ de times inscritos. Cada time inicia com o capitão alocado (slot 1), restando **4 rodadas de escolha** para completar os 5 integrantes (totalizando $4 \times N$ picks no draft).
- **Ordem de Escolha:** Padrão **Snake Draft** dinâmico para $N$ times (Rodada 1: `1..N`; Rodada 2: `N..1`; Rodada 3: `1..N`; Rodada 4: `N..1`).
- **Tempo Limite por Turno:** Cada capitão tem um tempo configurado (ex.: 60s) controlado de forma autoritativa pelo servidor via timestamp (`expiresAt`).
- **Timeout (Estouro de Tempo):** Se o tempo zerar sem escolha manual, o servidor executa automaticamente um ***auto-pick* aleatório** entre todos os jogadores com status `AVAILABLE` e avança imediatamente para o próximo capitão.
- **Segurança de Turno:** Apenas o capitão da vez (autenticado por token/link único de capitão) pode enviar a requisição de `pick`.

## 3. Tela Pública ao Vivo ("Planilha Pública")
- Qualquer espectador ou participante pode abrir a URL pública do draft sem precisar de login.
- A visualização exibe uma matriz/tabela dinâmica onde cada coluna representa um dos $N$ **Times** (com seu capitão fixado no topo) e as linhas mostram as 4 rodadas de escolha preenchidas em tempo real.
- Deve exibir destaque visual claro para:
  1. O **time que está escolhendo agora** + cronômetro regressivo sincronizado.
  2. A **última escolha realizada** (highlight temporário para quem está assistindo acompanhar o que acabou de cair).
  3. Lista lateral/inferior de **jogadores ainda disponíveis (`AVAILABLE`)** com filtros por posição (Pos 1–Pos 5 e opção Flex / Todas), exibindo todos os jogadores aptos na posição filtrada.

## 4. Regras de Fase de Grupos e Playoffs (Formato Híbrido)
- **Fase 1 — Pontos Corridos (`SINGLE_ROUND_ROBIN`):**
  - Todos os $N$ times se enfrentam em turno único em séries **Md1** (`groupBestOf = 1`, configurável).
  - **Critérios de Desempate (em ordem de prioridade):**
    1. **Pontuação / Vitórias** acumuladas.
    2. **Confronto Direto (*Head-to-Head*):** Se empatados em pontos, vence quem ganhou o duelo direto entre eles (para empates triplos+, aplicar mini-tabela entre os empatados ou seguir para o próximo critério).
    3. **Somatório de Kills (`totalKills`):** Soma total de abates em todas as partidas da fase de grupos. Em partidas com `isWalkover: true`, `killsTeamA` e `killsTeamB` permanecem `0`.
    4. **Desempate Manual (Admin):** Persistindo empate absoluto após `totalKills`, o sistema exibe um alerta para o Admin definir manualmente a ordem dos seeds antes de gerar os playoffs.
- **Fase 2 — Playoffs Dinâmicos (`ASYMMETRIC_DOUBLE_ELIMINATION`):**
  - Todas as séries dos Playoffs (`UPPER_BRACKET`, `LOWER_BRACKET` e `GRAND_FINAL`) são disputadas em **Md3** (`bestOf = 3`, configurável), sem *bracket reset* na Grand Final.
  - **Distribuição Dinâmica ($N \ge 4$ times):**
    - `Seed 1` a `Seed 4` iniciam sempre na **Upper Bracket** (`Seed 1 vs Seed 4` e `Seed 2 vs Seed 3`).
    - Os demais times (`Seed 5` até `Seed N`) iniciam na **Lower Bracket** (eliminação imediata em caso de derrota), aplicando *byes* automáticos aos melhores seeds da Lower quando necessário para fechar a árvore, e cruzando os perdedores da Upper Bracket para evitar reencontros imediatos.

## 5. Governança e Controle Total do Administrador ("God Mode")
- O Administrador possui controle irrestrito sobre todo o ciclo de vida do torneio, times, jogadores e partidas:
  - Pode **iniciar qualquer partida a qualquer momento**, independentemente da ordem sequencial de outras chaves paralelas, desde que ambos os oponentes (`teamA` e `teamB`) já estejam definidos.
  - Pode pausar/retomar o draft, forçar ou desfazer um *pick*, editar placares, ajustar `kills`, marcar `isWalkover`, forçar o vencedor de uma partida ou reverter o status de uma rodada.