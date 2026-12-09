# Tsurus Brusque — Dota 2 Camp & Draft

Plataforma web para organizar campeonatos de **Dota 2** da comunidade **Tsurus Brusque**, cobrindo desde o cadastro de jogadores e times até o **Snake Draft ao vivo**, a **Fase de Grupos** e os **Playoffs**, com acompanhamento público em tempo real e controle administrativo completo.

> 📖 **Vai usar o sistema (e não desenvolver)?** Leia o **[Guia de Uso](docs/guia/guia-de-uso.md)**: um manual com prints de tela explicando o que administradores, capitães, jogadores e visitantes podem fazer, passo a passo.

---

## Para que serve?

Em campeonatos locais ou internos de comunidade, é comum depender de planilhas manuais para sortear times, controlar o tempo de escolha dos capitães, calcular desempates e atualizar chaves de playoffs.

O **dota-tsurus-camp** centraliza todo o ciclo do campeonato em uma única aplicação web:

- **Espectadores** acompanham o draft, a tabela de classificação e o chaveamento ao vivo sem precisar de login.
- **Integrantes (`MEMBER`)** consultam seu status no campeonato, seu time após o draft, colegas de roster e próximos confrontos em um portal dedicado.
- **Capitães (`CAPTAIN`)** realizam escolhas de jogadores em tempo real na Sala do Capitão durante o turno do seu time.
- **Organizadores (`ADMIN`)** gerenciam usuários, times, jogadores, regras do torneio, intervenções de draft e resultados das partidas.

---

## O que ele faz

### 1. Planilha Pública e Snake Draft ao Vivo (`/t/[slug]/draft`)

- Transmissão em tempo real via **Server-Sent Events (SSE)** (`GET /api/tournaments/[slug]/events`) coordenada com **Upstash Redis** e resync via PostgreSQL.
- **Snake Draft** em 4 rodadas para `N >= 4` times (total de `4 × N` picks, completando rosters de 5 jogadores somando o capitão).
- Cronômetro autoritativo sincronizado com o servidor e **auto-pick automático** no estouro do tempo via **Upstash QStash** (`POST /api/internal/draft/timeout` com verificação de assinatura).
- Visualização ao vivo dos rosters, histórico de picks e pool de jogadores disponíveis com múltiplas posições (`POS_1` a `POS_5`), MMR e rank opcional.

### 2. Fase de Grupos e Playoffs (`/t/[slug]/bracket`)

- **Fase de Grupos:** _Single Round Robin_ gerado automaticamente pelo algoritmo de Berger para qualquer `N >= 4` times (suportando séries configuráveis em `Md1`, `Md2` ou `Md3`), com cálculo de classificação e critérios de desempate.
- **Playoffs:** chaveamento em _Asymmetric Double Elimination_ (Upper Bracket, Lower Bracket e Grand Final) gerado dinamicamente para `N >= 4` times, com séries configuráveis (`Md1`, `Md3`, `Md5`) e propagação automática de vencedores e perdedores.

### 3. Portal Autenticado e Sala do Capitão (`/login`, `/portal`, `/t/[slug]/captain`)

- Autenticação individual por usuário e senha (`scrypt` + sessões revogáveis via cookie `httpOnly`).
- **Portal do Integrante (`/portal`):** exibe o perfil do usuário logado, campeonatos ativos, status no pool (`AVAILABLE` / `DRAFTED`), elenco do time, histórico de picks e próximos jogos.
- **Sala do Capitão (`/t/[slug]/captain`):** interface dedicada para o capitão autenticado filtrar o pool por posição/busca e executar a escolha no turno do seu time.

### 4. Controle Administrativo ("God Mode") (`/admin`, `/admin/t/[slug]`, `/admin/users`)

- **Gestão de Campeonatos (`/admin` e `/admin/t/[slug]`):** criação de campeonatos, cadastro de times, capitães e pool de jogadores (com 1 a 5 posições `POS_1..POS_5`).
- **Controle Total do Draft:** iniciar, pausar, retomar, forçar pick, substituir jogador de um pick ou reverter o último pick.
- **Controle Total de Partidas e Fases:** lançar placares, kills e W.O., forçar vencedor, reverter partidas finalizadas (com cascata controlada no chaveamento), resolver empates manuais e avançar/reverter fases.
- **Gestão de Usuários (`/admin/users`):** criar contas, definir papéis (`ADMIN`, `CAPTAIN`, `MEMBER`), ativar/desativar acessos, resetar senhas (revogando sessões anteriores) e vincular usuários a jogadores ou capitães de times.

### 5. Agendamento e Sala Automática no Dota 2 (Spec 09)

- **Agenda por jogo:** cada série (`Md1`/`Md2`/`Md3`/`Md5`) é agendada jogo a jogo, no horário de Brasília; o Jogo 1 tem data e hora e os seguintes acontecem "logo após o jogo anterior" ou em data/horário específico.
- **Bot de sala** (serviço Go separado em `bot/`; por enquanto só a prova de conceito da Fase 0, ver [`bot/README.md`](bot/README.md)): cria a lobby privada em Captains Mode antes de cada jogo, convida os 10 jogadores pela Steam cadastrada, confere os lados, inicia a partida com o `!pdg` dos dois capitães, aplica W.O. automático por jogo após a tolerância e envia vencedor, kills e duração ao site (`POST /api/internal/bot/game-sync`).
- **Painel do admin:** indicador online/offline do bot, status ao vivo de cada jogo e ações de recuperação (criar/cancelar/recriar sala, reenviar convites, forçar início, informar match id, lançar resultado ou W.O. por jogo, desfazer W.O.).
- Detalhes em [`docs/specs/09-bot-lobby-dota2.md`](docs/specs/09-bot-lobby-dota2.md).

---

## Perfis de Acesso (RBAC)

| Perfil                  | Rotas Principais                                             | Permissões                                                                      |
| :---------------------- | :----------------------------------------------------------- | :------------------------------------------------------------------------------ |
| **Público (sem login)** | `/`, `/t/[slug]`, `/t/[slug]/draft`, `/t/[slug]/bracket`     | Visualização em tempo real do draft, classificação e chaveamento.               |
| **`MEMBER`**            | `/login`, `/portal` + rotas públicas                         | Acesso ao Portal do Integrante com status, time, colegas e partidas.            |
| **`CAPTAIN`**           | `/portal`, `/t/[slug]/captain` + rotas públicas              | Tudo do `MEMBER` + execução de picks exclusivamente no turno do time vinculado. |
| **`ADMIN`**             | `/admin`, `/admin/t/[slug]`, `/admin/users` + todas as rotas | Controle completo de usuários, campeonatos, draft e resultados.                 |

---

## Arquitetura e Stack

- **Framework:** Next.js 16 (App Router), React 19, TypeScript estrito
- **Estilização:** Tailwind CSS v4
- **Banco de Dados:** Neon Postgres (`@neondatabase/serverless`) + Drizzle ORM (`drizzle-kit` para migrations)
- **Tempo Real e Timeout Stateless:** Upstash Redis (coordenação SSE entre instâncias) + Upstash QStash (agendamento assinado de timeout de turno)
- **Validação e Testes:** Zod, testes unitários com `node --test` e testes E2E com Playwright

---

## Como Usar (Ambiente Local)

### Pré-requisitos

- **Node.js** 20+ e **npm**
- Um banco **PostgreSQL / Neon Postgres** acessível via `DATABASE_URL`
- _(Opcional em desenvolvimento local)_ **Upstash Redis** e **Upstash QStash** caso queira testar sincronização multi-instância e callbacks reais de auto-pick por timeout

### 1. Instalar dependências

```bash
npm install
```

### 2. Configurar variáveis de ambiente

Crie um arquivo `.env.local` na raiz do projeto (este arquivo é ignorado pelo Git) com as variáveis necessárias:

```env
# Banco de dados (obrigatório)
DATABASE_URL="postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require"

# Seed inicial do administrador (recomendado)
SEED_ADMIN_USERNAME="admin"
SEED_ADMIN_PASSWORD="sua-senha-forte-aqui"

# Opcional em dev local / obrigatório em produção na Vercel
NEXT_PUBLIC_APP_URL="http://localhost:3000"
UPSTASH_REDIS_REST_URL=""
UPSTASH_REDIS_REST_TOKEN=""
QSTASH_URL="https://qstash.upstash.io"
QSTASH_TOKEN=""
QSTASH_CURRENT_SIGNING_KEY=""
QSTASH_NEXT_SIGNING_KEY=""
```

> **Atenção:** Nunca versione `.env.local` nem compartilhe strings de conexão, tokens ou chaves reais no repositório.

### 3. Aplicar migrations e popular dados iniciais

```bash
# Aplicar migrations no banco Postgres
npm run db:migrate

# Popular campeonato de exemplo, times, pool e contas iniciais (idempotente)
npm run db:seed
```

O script `db:seed` aceita parâmetros opcionais para personalizar o cenário de exemplo:

```bash
node --env-file-if-exists=.env.local src/server/db/seed.ts --teams=6 --slug=tsurus-cup-01
# Use --reset para recriar o campeonato com o slug informado
```

### 4. Iniciar o servidor de desenvolvimento

```bash
npm run dev
```

Acesse [http://localhost:3000](http://localhost:3000) no navegador.

---

## Fluxo Típico de um Campeonato

1. **Login como Admin (`/login`):** acesse `/admin/users` para criar contas ou use as contas geradas no seed.
2. **Preparação (`/admin` → `/admin/t/[slug]`):** crie um campeonato, configure o tempo por pick e o formato das séries (`Md1`/`Md2`/`Md3`/`Md5`), cadastre ao menos 4 times com seus capitães e adicione jogadores ao pool (`4 × N` ou mais jogadores para o draft).
3. **Draft ao Vivo (`/t/[slug]/draft` e `/t/[slug]/captain`):** o admin inicia o draft; os capitães entram na Sala do Capitão para realizar as escolhas em ordem Snake enquanto o público acompanha na planilha ao vivo.
4. **Fase de Grupos (`/t/[slug]/bracket`):** após o término do draft, o campeonato entra em _Round Robin_; o admin registra os placares e resolve eventuais empates absolutos.
5. **Playoffs (`/t/[slug]/bracket`):** o admin avança para os playoffs, gerando automaticamente as chaves de _Asymmetric Double Elimination_, e registra os resultados até a definição do campeão.

---

## Scripts Disponíveis

| Comando                | Descrição                                                                                                          |
| :--------------------- | :----------------------------------------------------------------------------------------------------------------- |
| `npm run dev`          | Inicia o servidor Next.js em modo de desenvolvimento                                                               |
| `npm run build`        | Gera o build de produção e valida rotas/tipos                                                                      |
| `npm run start`        | Inicia o servidor em modo de produção                                                                              |
| `npm run lint`         | Executa o ESLint em todo o projeto                                                                                 |
| `npm run typecheck`    | Verifica a tipagem TypeScript (`tsc --noEmit`)                                                                     |
| `npm run format`       | Formata os arquivos com Prettier                                                                                   |
| `npm run format:check` | Verifica a formatação com Prettier                                                                                 |
| `npm run test`         | Executa os testes unitários (`node --test`)                                                                        |
| `npm run test:e2e`     | Executa a suíte end-to-end com Playwright                                                                          |
| `npm run db:generate`  | Gera novas migrations SQL via Drizzle Kit                                                                          |
| `npm run db:migrate`   | Aplica migrations pendentes no Postgres                                                                            |
| `npm run db:push`      | Sincroniza o schema diretamente no banco (ambientes locais/efêmeros)                                               |
| `npm run db:seed`      | Executa o seed idempotente no banco configurado                                                                    |
| `npm run docs:screens` | (Opcional) Regenera todos os prints do Guia de Uso (`docs/guia/img/`) com um campeonato de demonstração temporário |

> Os prints do Guia de Uso são atualizados pontualmente, só quando uma tela muda de forma relevante. O `npm run docs:screens` é opcional e não faz parte do release; ele requer `.env.local` com o banco de develop e as credenciais de admin e cria e apaga sozinho os dados de demonstração.

---

## Deploy na Vercel

1. Conecte o repositório na **Vercel** e configure as variáveis de ambiente (`DATABASE_URL`, `NEXT_PUBLIC_APP_URL` com a URL pública do deploy, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `QSTASH_URL`, `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY` e `QSTASH_NEXT_SIGNING_KEY`).
2. Execute `npm run db:migrate` contra o banco Neon Postgres de produção antes de publicar (e opcionalmente `npm run db:seed` com `SEED_ADMIN_USERNAME` e `SEED_ADMIN_PASSWORD` definidos).
3. Após o deploy, valide a conectividade com o banco em `GET /api/health`.
