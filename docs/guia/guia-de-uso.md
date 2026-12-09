# Guia de Uso — Tsurus Camp

**O campeonato de Dota 2 da Tsurus Brusque, do draft à grande final, em um só lugar.**

Este guia é para quem **usa** o sistema: organizadores, capitães, jogadores e a galera que só quer acompanhar. Não é preciso nenhum conhecimento técnico.

---

## Sumário

1. [O que é o Tsurus Camp](#1-o-que-é-o-tsurus-camp)
2. [Quem usa o sistema](#2-quem-usa-o-sistema)
3. [Palavras que você vai ver por aqui](#3-palavras-que-você-vai-ver-por-aqui)
4. [Como funciona um campeonato, do início ao fim](#4-como-funciona-um-campeonato-do-início-ao-fim)
5. [Visitante: acompanhar sem login](#5-visitante-acompanhar-sem-login)
6. [Jogador: o seu portal no campeonato](#6-jogador-o-seu-portal-no-campeonato)
7. [Capitão: montando o time no draft](#7-capitão-montando-o-time-no-draft)
8. [Administrador: o comando do campeonato](#8-administrador-o-comando-do-campeonato)
9. [Checklist do organizador para o dia do evento](#9-checklist-do-organizador-para-o-dia-do-evento)
10. [Perguntas frequentes](#10-perguntas-frequentes)

---

## 1. O que é o Tsurus Camp

Organizar um campeonato de comunidade costuma dar trabalho: planilha compartilhada para o draft, cronômetro no celular, enquete no grupo para palpites, conta de desempate feita na mão e chaveamento redesenhado a cada resultado.

O **Tsurus Camp** junta tudo isso em um site só:

- 🐍 **Draft ao vivo**: os capitães escolhem seus jogadores em tempo real, com cronômetro, e todo mundo assiste na hora.
- 📊 **Tabela e chaveamento automáticos**: a fase de grupos, os desempates e o chaveamento dos playoffs são calculados pelo sistema.
- 📡 **Tudo em tempo real**: cada escolha, placar e mudança aparece na tela de todos sem precisar atualizar a página.
- 🎯 **Engajamento da comunidade**: bolão de palpites, simulador de draft com ranking e chat ao vivo durante o draft.
- 🎮 **Integração com a Steam**: avatar, nome e medalha do Dota 2 de cada jogador aparecem direto no perfil.
- 🤖 **Sala automática no Dota 2**: no horário de cada jogo, um bot cria a sala, convida os 10 jogadores, confere os lados e inicia a partida quando os capitães confirmam. No fim, o placar e as kills chegam sozinhos no site.
- 🛡️ **Controle total para a organização**: o administrador pode pausar, corrigir, desfazer e ajustar qualquer etapa.

Quem não tem login também pode acompanhar a planilha do draft, a classificação e o chaveamento.

![Página inicial](img/01-inicio.png)

---

## 2. Quem usa o sistema

O sistema tem **quatro perfis**. Cada um enxerga e faz coisas diferentes:

| Perfil                      | Quem é                           | Precisa de login? | Em resumo                                                                                                     |
| :-------------------------- | :------------------------------- | :---------------: | :------------------------------------------------------------------------------------------------------------ |
| 👀 **Visitante**            | Qualquer pessoa com o link       |        Não        | Assiste ao draft, à tabela e ao chaveamento ao vivo.                                                          |
| 🎮 **Jogador** (Integrante) | Quem está inscrito no campeonato |        Sim        | Tem um portal com seu time e seus jogos, vincula a Steam, palpita, simula o draft e conversa no chat.         |
| 👑 **Capitão**              | Líder de um time                 |        Sim        | Tudo o que o jogador faz, **mais** escolher os jogadores no draft e dar o `!pdg` na sala do jogo.             |
| 🛡️ **Administrador**        | Organização do campeonato        |        Sim        | Cria campeonatos, cadastra times, jogadores e contas, conduz o draft, agenda os jogos e cuida dos resultados. |

> Cada pessoa tem **um usuário e uma senha individuais**, criados pelo administrador. Não existe cadastro aberto: isso garante que só participantes de verdade entrem.

---

## 3. Palavras que você vai ver por aqui

| Termo                                      | O que significa                                                                                                                                                                                                           |
| :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Campeonato**                             | Um torneio, com seus times, jogadores, draft e partidas.                                                                                                                                                                  |
| **Pool**                                   | A lista de jogadores inscritos que ainda **não** foram escolhidos por nenhum time.                                                                                                                                        |
| **Posições (P1 a P5)**                     | As funções do Dota 2: P1 (Hard Carry), P2 (Mid), P3 (Offlane), P4 (Suporte 4) e P5 (Hard Suporte). Cada jogador informa em quais posições joga.                                                                           |
| **Snake Draft**                            | O formato de escolha. Na 1ª rodada, os capitães escolhem na ordem 1, 2, 3…; na 2ª, a ordem se inverte (…3, 2, 1), e assim por diante. Isso equilibra os times.                                                            |
| **Pick**                                   | Cada escolha feita por um capitão.                                                                                                                                                                                        |
| **Fase de Grupos**                         | Todos os times se enfrentam uma vez (pontos corridos).                                                                                                                                                                    |
| **Playoffs**                               | Fase eliminatória com **chave superior** (Upper), **chave inferior** (Lower) e **Grande Final**.                                                                                                                          |
| **Md1 / Md2 / Md3 / Md5**                  | "Melhor de 1/2/3/5": quantos jogos uma série pode ter. Na Md2 (só na fase de grupos) sempre se jogam os 2 jogos.                                                                                                          |
| **Série**                                  | Um confronto entre dois times. Uma Md3, por exemplo, é uma série de até 3 jogos.                                                                                                                                          |
| **Jogo da série**                          | Cada partida de Dota 2 dentro de uma série (Jogo 1, Jogo 2…). Cada jogo tem o seu horário e a sua sala.                                                                                                                   |
| **Próximo jogo**                           | O próximo jogo ainda não disputado de uma série, com o horário dele. Aparece em destaque nos cards das partidas e no portal.                                                                                              |
| **"Logo após o jogo anterior"**            | Jogo que começa assim que o jogo anterior da série termina, sem horário fixo. É o padrão do Jogo 2 em diante.                                                                                                             |
| **Horário de Brasília**                    | Todos os horários do site são mostrados no horário de Brasília, seja qual for o fuso do seu aparelho.                                                                                                                     |
| **Sala (lobby)**                           | A partida privada criada dentro do Dota 2 para cada jogo da série, com nome e senha.                                                                                                                                      |
| **Bot da sala**                            | Uma conta do Dota 2 controlada pelo sistema. Ela cria a sala, convida os jogadores, confere os lados e inicia a partida. O bot não joga e não interfere dentro do jogo.                                                   |
| **Captains Mode**                          | O modo de jogo das salas do campeonato: cada capitão escolhe e bane os heróis do time dentro do Dota 2.                                                                                                                   |
| **!pdg**                                   | "Pode ir": comando que cada capitão digita no chat da sala para avisar que o time está pronto. Com os dois `!pdg`, o bot inicia a partida.                                                                                |
| **Match ID**                               | O número da partida no Dota 2. Com ele dá para ver o jogo no OpenDota ou no Dotabuff, e o sistema busca o resultado.                                                                                                      |
| **Tolerância de W.O.**                     | O prazo para os dois times completarem a sala: **10 minutos** depois do horário do jogo (ou depois de a sala ser criada, se ela abrir atrasada). Time incompleto no fim do prazo leva W.O. daquele jogo.                  |
| **W.O.**                                   | Vitória sem jogo, quando um time não completa a sala no prazo. Pode valer para **um jogo** da série (aplicado automaticamente pelo bot) ou para a **série inteira** (lançado pelo administrador). As kills ficam zeradas. |
| **Pronto para Lobby Bot / Steam pendente** | Mostra se a Steam do jogador está cadastrada. Com **"Steam pendente"** em qualquer um dos 10 jogadores, o bot **não cria a sala** do jogo.                                                                                |
| **Seed**                                   | A posição de cada time ao sair da fase de grupos. Ela define onde o time começa nos playoffs.                                                                                                                             |
| **Bolão**                                  | Os palpites de quem vai vencer cada partida.                                                                                                                                                                              |
| **Mock Draft**                             | Simulação: você tenta adivinhar como o draft oficial vai terminar.                                                                                                                                                        |

---

## 4. Como funciona um campeonato, do início ao fim

```
 1. PREPARAÇÃO      2. DRAFT AO VIVO     3. FASE DE GRUPOS     4. PLAYOFFS          5. CAMPEÃO
 ───────────────    ─────────────────    ─────────────────     ─────────────────    ──────────
 Admin cria o       Capitães escolhem    Todos contra todos.   Upper, Lower e       Definido na
 campeonato,        os jogadores em      Admin agenda os       Grande Final.        Grande Final.
 times, jogadores   tempo real. O        jogos; o bot abre     O chaveamento
 e contas.          público assiste.     a sala e traz o       avança sozinho.
                                         placar. A tabela
                                         se atualiza sozinha.
```

1. **Preparação:** o administrador cria o campeonato e cadastra os times com seus capitães, os jogadores do pool e as contas de acesso. São necessários **pelo menos 4 times**.
2. **Draft ao vivo:** o administrador dá a largada. Cada time termina com **5 jogadores**: o capitão e mais 4 escolhidos em 4 rodadas de Snake Draft. Cada capitão tem um tempo para escolher. Se o tempo acabar, o sistema escolhe um jogador disponível **aleatoriamente** e passa a vez.
3. **Fase de grupos:** quando o draft termina, o sistema gera sozinho todos os confrontos. O administrador **agenda** cada partida (data e horário de cada jogo) e pode ligar a **sala automática**: o bot cria a sala no Dota 2 10 minutos antes do jogo, convida os jogadores e, no fim, o resultado chega sozinho no site. A classificação usa, nesta ordem: **pontos → confronto direto → total de kills**. Se mesmo assim houver empate, o administrador define a ordem.
4. **Playoffs:** os **4 melhores** começam na chave superior. Os demais começam na chave inferior, onde perder significa eliminação. Os vencedores avançam sozinhos no chaveamento.
5. **Grande Final:** define o campeão, que ganha destaque no topo da aba **Grupos & Playoffs** (veja a [seção do visitante](#grupos--playoffs)).

---

## 5. Visitante: acompanhar sem login

Qualquer pessoa com o link do site pode acompanhar o campeonato. Na página inicial aparecem os campeonatos ativos. Ao abrir um deles, há cinco abas:

### Visão Geral

Resumo do campeonato: formato, número de times e jogadores, e os times participantes com seus capitães e a ordem de escolha no draft.

![Visão geral do campeonato](img/02-visao-geral.png)

### Planilha de Draft

É a "planilha ao vivo". Cada coluna é um time e cada linha é uma rodada do draft. Durante o draft, ela mostra:

- de quem é a vez e o cronômetro correndo;
- a última escolha feita, em destaque;
- os jogadores ainda disponíveis, com filtros por posição e busca por nome.

O selo **"Tempo Real Conectado"** indica que a tela está recebendo as atualizações ao vivo. Se algo parecer desatualizado, o botão **"Ressincronizar"** recarrega o estado do draft na hora.

No exemplo abaixo, o draft está na 2ª rodada: é a vez da **Maré Itajaí** (pick 11 de 24), o cronômetro está correndo e a última escolha (RoshPit, da Gaspar Golems) aparece em destaque.

![Planilha de draft ao vivo, na 2ª rodada, com a vez da Maré Itajaí e a última escolha em destaque](img/03-planilha-draft.png)

### Grupos & Playoffs

A tabela de classificação da fase de grupos (pontos, jogos, vitórias, derrotas e kills), a lista de partidas e o chaveamento dos playoffs. Tudo é atualizado sozinho a cada resultado. Os botões **"Visão Completa"**, **"Playoffs & Grupos"** e **"Ranking de Palpites"** mudam o que aparece na tela.

Na classificação, a coluna **Desempate** mostra qual critério decidiu a posição de cada time. Os times que vão começar na chave superior aparecem com a marca **Upper**, e os demais com **Lower**.

Cada card de partida mostra também a **agenda da série**, sempre no horário de Brasília:

- o horário do **Jogo 1** e, enquanto a série não termina, o **"Próximo jogo"** em destaque (por exemplo, "Próximo jogo: Jogo 2 — amanhã, 20:00" ou "Jogo 2 — logo após o jogo 1");
- o que está acontecendo agora: **"Sala aberta — Jogo 1"**, **"Em jogo — Jogo 2"**, **"Aguardando resultado"**;
- os jogos decididos por W.O., como **"Jogo 1: W.O. para TSV"**;
- em **"Jogos da série"**, a lista de todos os jogos, com horário, situação e resultado de cada um (vencedor, kills e duração) e o link **"Ver no OpenDota"** depois que o jogo termina. Jogos que não precisaram acontecer (uma Md3 decidida em 2 a 0, por exemplo) aparecem riscados como **"não necessário"**.

Quando o administrador lança o placar da série inteira à mão, o card mostra só o placar final, sem a lista de jogos.

![Classificação da fase de grupos e os primeiros cards de partida, com o horário do Jogo 1 e um jogo decidido por W.O.](img/04-grupos-playoffs.png)

Quando os playoffs começam, o chaveamento aparece logo abaixo, dividido em **Upper Bracket** e **Lower Bracket**. Cada série mostra o placar, as kills, a situação (**Finalizada**, **Pronta** ou **Pendente**), a agenda dos jogos e o bolão daquela partida. O vencedor avança sozinho para a próxima fase.

![Chaveamento dos playoffs: uma semifinal com o Jogo 2 decidido por W.O., outra com o placar lançado à mão e a final da chave superior com o próximo jogo e a lista dos 3 jogos](img/22-playoffs-chaveamento.png)

Quando a Grande Final termina, o campeão ganha um destaque no topo da aba, e o selo do campeonato passa a mostrar **"Finalizado"**.

![Destaque do campeão do torneio no topo da aba Grupos & Playoffs](img/23-campeao.png)

### Bolão & Ranking

Mostra as partidas abertas para palpite (com o horário de cada série), a porcentagem de votos em cada time e o **ranking de quem mais acertou**. Os palpites de uma partida se encerram quando o **Jogo 1 começa** no Dota 2 ou é decidido por W.O. (ou antes, quando o administrador marca a partida como "Ao Vivo"). O ranking traz, para cada participante, os acertos, o total de palpites, o aproveitamento e o horário do último acerto. No empate em acertos, fica na frente quem chegou ao seu total de acertos primeiro. O visitante vê tudo, mas só quem tem login pode palpitar.

![Ranking de acertadores do bolão, com acertos, palpites e aproveitamento de cada participante](img/05-bolao.png)

### Mock Draft

O simulador de draft e o ranking de quem melhor previu o draft oficial. Detalhes na [seção do jogador](#simular-o-draft-mock-draft).

Quando o draft oficial termina, o **Ranking de Simulações** mostra quantos jogadores cada pessoa acertou no time certo (de 24, num campeonato com 6 times) e quando a simulação foi salva.

![Ranking de simulações do Mock Draft, com os acertos de cada participante depois do draft oficial](img/20-mock-draft-ranking.png)

### Chat do Draft

Na planilha do draft, o botão **"Chat do Draft"** (canto inferior direito) abre o chat ao vivo. O visitante consegue **ler** as mensagens. Para escrever, precisa entrar com login.

---

## 6. Jogador: o seu portal no campeonato

### Como entrar

1. Clique em **"Entrar"**, no canto superior direito.
2. Digite o **usuário** e a **senha** que o administrador passou.
3. Você será levado ao **Meu Portal**.

![Tela de login](img/06-login.png)

> Esqueceu a senha? Peça ao administrador: ele pode criar uma nova senha para você na hora.

### Meu Portal

É a sua página no campeonato. Nela você vê:

- **Seu perfil no campeonato:** posições em que joga, MMR/medalha e seu status. **AVAILABLE** significa que você ainda está no pool esperando ser escolhido; **DRAFTED** significa que você já foi escolhido. Enquanto a Steam não estiver vinculada, aparece o aviso **"Steam pendente"**.
- **Seu time atual**, assim que for escolhido, com os colegas de elenco.
- **Picks do time**: em que ordem cada jogador do seu time foi escolhido.
- **Próximos confrontos** e **resultados recentes** do seu time. Em cada próximo confronto aparecem o **próximo jogo** com o horário (ou "logo após o jogo anterior"), a lista dos jogos da série e, quando a partida usa a sala automática, o lembrete do dia do jogo: o nome do bot que vai te convidar, o **lado (Radiant ou Dire)** do seu time e a **tolerância de 10 minutos**.

Se a sua Steam ainda não foi cadastrada, o portal avisa: **"Peça ao admin para cadastrar sua Steam; sem isso o bot não cria a sala"**. Isso vale para o jogo do seu time inteiro, então resolva antes do dia da partida.

![Portal de um jogador com Steam pendente: o próximo jogo da série, o lado do time, a tolerância de 10 minutos e o aviso para cadastrar a Steam](img/07-portal-jogador.png)

### Vincular sua conta Steam

No topo do portal fica o quadro **"Integração Steam & Medalha Dota 2"**:

1. Cole o link do seu perfil Steam (ex.: `steamcommunity.com/id/seunick`), o seu SteamID64 ou o seu ID de amigo (AccountID).
2. Clique em **"Vincular Steam"**.
3. Pronto: seu **avatar**, seu **nome na Steam** e sua **medalha do Dota 2** passam a aparecer no sistema.

Para atualizar os dados depois (por exemplo, quando você subir de medalha), use **"Atualizar / Vincular Steam"**. O administrador também pode fazer esse vínculo por você.

> ⚠️ **A Steam cadastrada é obrigatória para jogar com a sala automática.** É por ela que o bot te convida e reconhece você na sala. Enquanto um dos 10 jogadores da partida estiver com **"Steam pendente"**, o bot não cria a sala.

### Dia do jogo: entrar na sala do bot

Nas partidas com sala automática, você não precisa procurar ninguém nem criar nada:

1. **Fique online no Dota 2** perto do horário do jogo. Cerca de **10 minutos antes**, o bot (o nome dele aparece no seu portal) cria a sala e te manda um **convite**. Aceite.
2. **Entre no lado do seu time** (Radiant ou Dire), que também aparece no portal. Se você cair no lado errado, o bot avisa no chat e, se não trocar em alguns segundos, te tira da vaga. Basta ir para o lado certo.
3. Quando os 10 jogadores estiverem nos lados certos, o bot escreve no chat **"times prontos, aguardando o !pdg de cada capitao"**. A partir daí é com os capitães (veja a [seção do capitão](#dia-do-jogo-o-pdg)).
4. Moeda, escolha de lado e picks acontecem **dentro do jogo**, normalmente, em Captains Mode.
5. Quando a partida termina, o vencedor, as kills e a duração aparecem sozinhos no site. As kills podem levar alguns minutos para chegar.

> ⏱️ **Tolerância de 10 minutos:** o time precisa estar com os **5 jogadores cadastrados na sala, no lado certo**, até 10 minutos depois do horário do jogo. O bot avisa no chat quando faltam 5 minutos. Se só um time estiver completo no fim do prazo, o outro leva **W.O. daquele jogo**. A série continua normalmente nos jogos seguintes.

**O convite não chegou?** Confira se você está online no Dota 2 e com a Steam certa cadastrada no portal. O bot reenvia os convites sozinho de tempos em tempos, e o administrador também pode reenviar. Se mesmo assim não aparecer, peça ao seu **capitão** o nome e a senha da sala (ele vê no portal dele) e entre pela lista de salas do Dota 2.

### Conversar no chat do draft

Na **Planilha de Draft**, abra o **"Chat do Draft"** e comente ao vivo enquanto os capitães escolhem. As mensagens têm até 280 caracteres.

![Chat do draft aberto ao lado da planilha, com mensagens de jogadores e capitães](img/09-chat-draft.png)

### Dar seus palpites (Bolão)

Na aba **Bolão & Ranking**:

1. Escolha uma partida aberta.
2. Vote no time que você acha que vai vencer.
3. Você pode **mudar o voto até a partida começar**. Depois disso, o palpite fica travado.

Quando a partida é marcada como "Ao Vivo", o cartão dela passa a mostrar **"Palpites encerrados"**. Quando a partida termina, o ranking é atualizado sozinho. Em caso de empate em acertos, fica na frente **quem chegou ao seu total de acertos primeiro**. A sua linha no ranking aparece destacada com a marca **"Você"**.

![Ranking do bolão visto por um jogador logado, com a própria linha destacada](img/19-bolao-palpite.png)

### Simular o draft (Mock Draft)

Na aba **Mock Draft**, você brinca de capitão de todos os times:

1. Clique em cada vaga e escolha um jogador do pool. A ordem segue exatamente o Snake Draft oficial.
2. Se quiser agilizar, **"Preencher restantes (MMR)"** completa as vagas vazias com os jogadores de maior MMR.
3. Clique em **"Salvar Simulação"**.

A simulação só pode ser salva **antes de o draft oficial começar**. Quando o draft acaba, o sistema compara a sua simulação com o resultado real. Cada jogador que você colocou no time certo vale um acerto. Quem acertar mais lidera o ranking; no empate, fica na frente quem salvou primeiro. O ranking aparece na própria aba (veja o exemplo na [seção do visitante](#mock-draft)).

![Simulador de draft com as 24 vagas preenchidas e a simulação salva](img/08-mock-draft.png)

---

## 7. Capitão: montando o time no draft

O capitão faz **tudo o que o jogador faz** e, além disso, tem a **Sala do Capitão**, a tela onde ele escolhe os jogadores do time. No dia dos jogos, é ele quem dá a largada de cada partida com o **`!pdg`**.

### Como chegar na Sala do Capitão

1. Entre com seu usuário e senha.
2. Abra o campeonato e clique na aba **"Sala do Capitão"** (ou no botão dourado no topo da página do campeonato).

### Durante o draft

- À esquerda fica **Seu Elenco**: o capitão já ocupa a vaga 1, e as outras 4 vagas são preenchidas a cada rodada.
- À direita fica o **Pool Disponível**, com busca por nome e filtros por posição. É possível filtrar por "qualquer uma" ou "todas" as posições selecionadas.
- Quando chega **a sua vez**, aparece o aviso **"É a sua vez de escolher!"** e o botão **"Draftar"** é liberado em cada jogador. Basta clicar no escolhido.
- Fique de olho no **cronômetro**: se o tempo acabar, o sistema escolhe um jogador disponível **aleatoriamente** para o seu time e passa a vez.
- Só o capitão da vez consegue escolher, então ninguém faz pick no lugar de outro time.

![Sala do capitão na vez dele, com o aviso "É a sua vez de escolher!" e os botões Draftar liberados](img/10-sala-capitao.png)

Quando **não** é a sua vez, os botões **"Draftar"** ficam bloqueados e o topo mostra **"Aguardando escolha de"** com o nome do time da vez, a rodada e o número do pick. Logo depois de você escolher, aparece a confirmação **"Pick confirmado"** com o nome do jogador.

![Sala do capitão fora da vez, aguardando a escolha de outro time e com os botões Draftar bloqueados](img/18-sala-capitao-aguardando.png)

> 💡 **Dica:** antes do draft, use os filtros do pool e o Mock Draft para montar sua estratégia. Na hora, a escolha precisa ser rápida.

### Dia do jogo: o !pdg

Nas partidas com sala automática, o capitão é quem dá a largada de cada jogo:

1. No **Meu Portal**, em **Próximos confrontos**, aparecem o **nome e a senha da sala** assim que o bot a cria (antes disso, o aviso "O nome e a senha da sala aparecem aqui quando o bot criar a sala"). Passe a senha para quem do seu time não recebeu o convite.
2. Confira se os **5 jogadores do seu time** estão na sala, no lado certo. O `!pdg` **não substitui** ter o time completo: com alguém faltando, o bot responde quem falta e não registra o comando.
3. Com o time pronto, digite **`!pdg`** no chat da sala. O bot confirma ("pronto (1/2)").
4. Quando os **dois capitães** derem `!pdg`, o bot faz uma **contagem de 10 segundos** no chat e inicia a partida. Daí em diante, tudo acontece dentro do jogo.

Outros comandos do chat da sala:

| Comando         | Quem pode usar           | O que faz                                                                                                   |
| :-------------- | :----------------------- | :---------------------------------------------------------------------------------------------------------- |
| **`!pdg`**      | Só os dois capitães      | Avisa que o time está pronto. Com os dois, começa a contagem.                                               |
| **`!cancelar`** | Qualquer um dos capitães | Interrompe a contagem ou retira o `!pdg` do seu time. Não fecha a sala.                                     |
| **`!status`**   | Qualquer pessoa na sala  | Mostra quem está faltando, quem está no lado errado, quem já deu `!pdg` e quanto falta para o prazo do W.O. |
| **`!ajuda`**    | Qualquer pessoa na sala  | Lista os comandos.                                                                                          |

![Portal do capitão com a sala aberta: o nome e a senha da sala do Jogo 1, o lado do time e o lembrete do !pdg](img/26-portal-proximo-jogo.png)

---

## 8. Administrador: o comando do campeonato

O administrador tem acesso a tudo. No topo do site aparecem três atalhos exclusivos:

- **Admin**: lista e criação de campeonatos.
- **Jogadores**: todos os jogadores de todos os campeonatos, com o vínculo da Steam.
- **Usuários**: as contas de acesso.

### 8.1 Criar um campeonato

Em **Admin → "Criar Novo Campeonato"**, preencha:

- **Nome** e **endereço** (o "slug", que aparece no link, ex.: `tsurus-cup-02`);
- **Tempo por pick**, em segundos;
- **Formato** da fase de grupos, dos playoffs e da grande final: Md1, Md3 e Md3, respectivamente, por padrão.

Na lista **"Campeonatos Cadastrados"**, o botão **"Gerenciar"** abre o painel completo daquele campeonato.

![Gerenciamento de campeonatos](img/11-admin-campeonatos.png)

### 8.2 Painel do campeonato

O painel tem quatro abas:

**⚙️ Configurações & Fases**: ajuste nome, tempo por pick e formatos. Aqui fica também o quadro **"Sala automática"**, com o padrão das salas do bot para o campeonato inteiro (veja 8.7). É aqui ainda que se faz a **transição entre fases** e o **desempate manual** (veja 8.6).

![Painel do campeonato — configurações e o quadro Sala automática](img/12-admin-painel-campeonato.png)

**👥 Elenco & Times**

- **Cadastrar time:** nome, tag (sigla de 2 a 8 letras), ordem no draft e capitão.
- **Cadastrar jogador no pool:** nickname, MMR e medalha (opcionais), Steam (opcional) e as posições em que ele joga.
- **Ordem do draft:** defina quem escolhe primeiro. O botão **"Numerar 1..N"** (com 6 times, **"Numerar 1..6"**) ajuda a organizar, e **"Salvar Ordem do Draft"** grava a ordem.

![Elenco e times](img/15-admin-elenco-times.png)

**🎛️ Controle do Draft**: veja a seção 8.5.

**🏆 Partidas & Playoffs**: veja as seções 8.6 e 8.7.

### 8.3 Criar contas de acesso (Usuários)

Em **Usuários → "Criar Nova Conta"**:

1. Defina o **login**, o **nome de exibição** e uma **senha inicial** (mínimo de 6 caracteres).
2. Escolha o **papel**: Integrante (jogador), Capitão ou Administrador.
3. _(Opcional)_ Já vincule a conta ao **time**, como capitão, ou ao **jogador** do pool. Assim a pessoa vê o próprio time no portal.
4. _(Opcional)_ Marque **"senha temporária"** para que a pessoa veja um aviso no portal.

Na lista de contas, cada usuário tem os botões:

- **Editar**: altera os dados da conta.
- **Resetar Senha**: cria uma nova senha e desconecta a pessoa de todos os aparelhos.
- **Vínculos**: liga ou desliga a conta de um time ou jogador.
- **Desativar**: bloqueia o acesso sem apagar o histórico.

![Gerenciamento de usuários](img/13-admin-usuarios.png)

### 8.4 Steam dos jogadores

Em **Jogadores**, o administrador vê todos os jogadores, com filtros por campeonato e por situação (**"Pronto para Lobby Bot"** ou **"Steam pendente"**). Para cada jogador é possível:

- **Vincular Steam**: cole o link do perfil ou o ID e clique em "Vincular Steam";
- **Atualizar** os dados (nome, avatar, medalha) ou **desvincular**;
- **Editar dados** do jogador.

Não é preciso esperar cada jogador fazer o vínculo sozinho. Se o jogador tiver uma conta de acesso, o vínculo feito pelo admin aparece também no portal dele.

Esse cadastro é o que permite a **sala automática**: o bot convida e reconhece cada jogador pela Steam. Se qualquer um dos 10 jogadores de uma partida estiver com **"Steam pendente"**, o bot **não cria a sala** daquele jogo. O aviso aparece também na hora de agendar a partida (veja 8.7).

![Jogadores e Steam](img/14-admin-jogadores.png)

### 8.5 Conduzir o draft

Na aba **Controle do Draft**:

| Ação                           | Quando usar                                                                                                                     |
| :----------------------------- | :------------------------------------------------------------------------------------------------------------------------------ |
| **Iniciar Snake Draft**        | Dá a largada. O cronômetro do primeiro capitão começa a contar.                                                                 |
| **Pausar / Retomar Draft**     | Um capitão caiu da call? Pause, resolva e retome.                                                                               |
| **Forçar Pick no Turno Atual** | Faz a escolha no lugar do capitão da vez (por exemplo, a pedido dele).                                                          |
| **Substituir Pick**            | Troca um jogador já escolhido por outro, para corrigir um engano.                                                               |
| **Desfazer Último Pick**       | Volta a última escolha para o pool. O draft fica pausado; retome quando estiver tudo certo.                                     |
| **Aplicar Estado & Timer**     | Ajusta o tempo restante da vez atual ou muda o estado do draft entre **Em andamento** e **Pausado** (que congela o cronômetro). |
| **Desfazer e Reabrir Draft**   | Depois de o draft terminar, reabre a etapa (as partidas de grupo que ainda não começaram são apagadas).                         |

O topo da aba mostra o estado atual do draft (**Aguardando início**, **Em andamento**, **Pausado** ou **Concluído**), de quem é a vez, a rodada e o cronômetro.

![Controle do draft em andamento, com a vez da Maré Itajaí, o cronômetro e as ações do administrador](img/16-admin-controle-draft.png)

Quando o último pick é feito, a **fase de grupos começa automaticamente**, com todos os confrontos gerados.

### 8.6 Lançar resultados e avançar fases

Nas partidas com **sala automática**, você não precisa lançar nada: quando cada jogo termina, o bot traz o **vencedor, as kills e a duração**, o site soma o **placar da série** (inclusive os jogos ganhos por W.O.) e o chaveamento avança sozinho. Quando a série é decidida antes do último jogo, os jogos restantes viram **"Não necessário"**.

O lançamento manual continua disponível para partidas sem bot, para corrigir algo ou quando o resultado não chegar. No topo da aba **Partidas & Playoffs** fica o indicador **"Bot de sala"**, que mostra se o bot está **Online** ou **Offline**, se está livre ou ocupado (e com qual jogo) e o horário do último sinal. Para cada partida:

- **Marcar Ao Vivo / Tirar Ao Vivo**: sinaliza para todos que o jogo começou. Isso também **fecha o bolão** daquela partida. Com a sala automática, isso acontece sozinho quando o Jogo 1 começa.
- **Salvar Placar**: informe o placar da série e as **kills** de cada time. As kills servem de desempate.
- **Vitória por W.O.**: registra a vitória da **série inteira** sem jogo, com as kills zeradas.
- **Reverter**: desfaz um resultado lançado por engano. Nos playoffs, o chaveamento se ajusta sozinho.
- **Forçar Vencedor**: define o vencedor da partida com um clique na sigla do time, sem digitar placar.
- **Agenda e sala automática**: abre a agenda da série e o painel de cada jogo (veja 8.7).

> ⚠️ **Placar da série lançado à mão tem prioridade.** Se você salvar o placar (ou o W.O., ou forçar o vencedor) da série inteira, o bot fecha as salas abertas daquela série e os jogos ainda não disputados são cancelados. A lista de jogos some dos cards e fica só o placar final. Para registrar o resultado de **um jogo só**, use **"Lançar resultado ou W.O."** no painel do jogo (8.7).

![Aba Partidas & Playoffs com o indicador do bot online no topo e as semifinais da chave superior finalizadas](img/17-admin-partidas-playoffs.png)

**Passagem para os playoffs** (aba _Configurações & Fases_):

1. Confira o progresso da fase de grupos (por exemplo, **"15 / 15 partidas finalizadas"**) e a lista de seeds, que já mostra quem começa na chave **Upper** e quem começa na **Lower**.
2. Se o sistema avisar **"Empate absoluto"** (times iguais em pontos, confronto direto e kills), use **Subir seed / Descer seed** para definir a ordem e clique em **"Salvar Ordem de Seeds"**.
3. Clique em **"Avançar para Playoffs"**. O chaveamento é montado automaticamente.
4. Precisa voltar atrás? **"Reverter para Grupos"** desfaz a passagem.

![Fase de grupos concluída, com a lista de seeds e o botão Avançar para Playoffs](img/21-admin-avancar-playoffs.png)

### 8.7 Agendar partidas e sala automática (bot)

Com a sala automática, o organizador não precisa criar sala, juntar os 10 jogadores, conferir lados nem anotar placar. Basta agendar.

**Agendar uma série**

Na aba **Partidas & Playoffs**, abra **"Agenda e sala automática"** no card da partida e preencha o formulário **"Agendar partida"** (todos os horários em horário de Brasília):

1. Ligue **"Usar bot de sala"** se quiser a sala automática. Sem o bot, os horários servem só para exibição.
2. **Jogo 1:** data e hora obrigatórias.
3. **Jogos 2 em diante** (conforme a série seja Md2, Md3 ou Md5): escolha **"Logo após o jogo anterior"** (padrão: a sala do jogo seguinte abre assim que o anterior termina) ou **"Data/horário específico"**. Assim dá para fazer, por exemplo, uma Md3 com um jogo por dia.
4. Clique em **"Salvar agenda"**.

Os horários precisam seguir a ordem dos jogos. Com o bot ligado, o horário precisa de pelo menos 10 minutos de antecedência. Para jogar na hora, agende e use **"Criar sala agora"**.

Ao ligar o bot, o formulário confere a Steam dos 10 jogadores. Se alguém estiver **"Steam pendente"**, aparece o aviso **"O bot não criará a sala enquanto todos não estiverem 'Prontos para Lobby Bot'"**, com os nomes e o atalho **"Cadastrar a Steam em Gerenciar Jogadores"**. Dá para salvar a agenda mesmo assim, mas resolva antes do horário.

![Formulário de agendamento de uma Md3: Jogo 1 com data, Jogo 2 logo após o anterior, Jogo 3 em outro dia e o aviso de um jogador com Steam pendente](img/24-admin-agendar-partida.png)

Depois de salva, a agenda mostra cada jogo com o horário e a situação. **"Editar agenda e bot"** muda a série inteira e **"Reagendar"** muda o horário de um jogo que ainda não começou, mesmo antes de o jogo anterior acontecer. Desligar o bot numa série **não cancela** os jogos: eles continuam com data e hora, só sem sala automática. Se algum jogo estiver com a sala aberta, cancele a sala antes de desligar o bot.

**O que acontece no horário**

- **10 minutos antes** de cada jogo, o bot cria a sala privada (Captains Mode, com senha) e convida os 10 jogadores. Os jogos de uma série sempre acontecem em ordem: o Jogo 2 só abre depois que o Jogo 1 terminar.
- Se o jogo anterior atrasar e o horário marcado do próximo já tiver passado, a sala do próximo abre assim que o anterior termina, e o painel avisa.
- Se chegar a hora de um jogo e o anterior ainda não tiver terminado, o painel avisa para você reagendar.

**Acompanhar a sala ao vivo**

Cada jogo tem o seu painel dentro de **"Agenda e sala automática"**, com:

- a situação do jogo: **Agendado**, **Criando sala**, **Aguardando jogadores**, **Aguardando !pdg**, **Contagem**, **Em jogo**, **Aguardando resultado**, **Finalizado**, **Finalizado por W.O.**, **Cancelado** ou **Erro** (com o motivo em linguagem simples);
- o **nome e a senha** da sala;
- o **"Prazo do W.O."** em contagem regressiva, com o time incompleto em destaque, e o selo **"W.O. automático: ativo"** ou **"bloqueado"** (com o motivo);
- a lista dos 10 jogadores de cada time com o lado da sala: **"Na sala, lado certo"**, **"Convidado"**, **"Lado errado"**, **"Saiu da sala"**, e se o capitão já deu o `!pdg`;
- depois do jogo, o resultado e o **número da partida no Dota** com links para OpenDota e Dotabuff;
- alertas quando você precisa decidir algo, e o **"Histórico do jogo"**, com tudo o que o bot fez.

![Painel ao vivo do Jogo 1: sala aberta com nome e senha, prazo do W.O. correndo, um time completo e o outro com um jogador no lado errado e outro só convidado; no Jogo 2, "Criar sala agora" bloqueado até o Jogo 1 terminar](img/25-admin-sala-ao-vivo.png)

**Ações em cada jogo**

| Ação                         | Quando usar                                                                                                                                                                                                                                                 |
| :--------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Criar sala agora**         | Abrir a sala antes do horário (ou jogar na hora). Só funciona com o bot online e, a partir do Jogo 2, depois que o jogo anterior terminar (antes disso o botão fica bloqueado com o aviso "A sala só pode ser criada depois que o jogo anterior terminar"). |
| **Reenviar convites**        | Algum jogador não recebeu o convite.                                                                                                                                                                                                                        |
| **Forçar início**            | Os times combinaram começar sem esperar todos nos lados certos ou o `!pdg`. Pede confirmação duas vezes, porque não dá para desfazer pelo site.                                                                                                             |
| **Cancelar sala**            | Fechar a sala no Dota. Depois você pode recriar, reagendar ou lançar o resultado.                                                                                                                                                                           |
| **Recriar sala**             | Abrir uma sala nova para um jogo cancelado ou com erro (por exemplo, depois de trocar um jogador do time). Segue a mesma regra: só depois que o jogo anterior terminar.                                                                                     |
| **Informar match id**        | O bot perdeu o jogo de vista (ou a sala foi criada à mão pelos capitães): informe o número da partida no Dota e o sistema busca o resultado.                                                                                                                |
| **Buscar resultado de novo** | O resultado demorou ou falhou: pede ao sistema para buscar os dados da partida outra vez.                                                                                                                                                                   |
| **Lançar resultado ou W.O.** | Registrar à mão o vencedor de **um jogo** (com kills e duração) ou dar **W.O. naquele jogo**. Em jogo já finalizado, o botão vira **"Corrigir resultado"**.                                                                                                 |
| **Desfazer W.O.**            | Um W.O. de jogo foi injusto. Escolha **"Rejogar agora"** (o bot cria uma sala nova na hora, com novo prazo de 10 minutos) ou **"Anular jogo"** (o jogo fica cancelado para você reagendar ou lançar depois).                                                |

Quando uma correção muda o vencedor de uma série dos playoffs, o sistema pede para confirmar as partidas do chaveamento que serão reabertas, como no **Reverter**.

**W.O. automático: quando acontece e quando não**

No fim da tolerância (10 minutos depois do horário do jogo, ou depois da criação da sala se ela abriu atrasada), o bot olha a sala **uma única vez**. Conta como presente o time com os **5 jogadores cadastrados na sala, no lado certo**. O `!pdg` não conta.

| Situação no fim do prazo                                                           | O que acontece                                                                                           |
| :--------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------- |
| Só um time completo                                                                | **W.O. daquele jogo** para o time completo. A sala é fechada e a série continua.                         |
| Nenhum time completo                                                               | A sala é cancelada e o painel avisa. Você decide: reagendar, criar a sala de novo ou lançar o resultado. |
| Os dois times completos, sem `!pdg`                                                | Nada de W.O. O painel avisa que os capitães ainda não deram `!pdg` e a sala continua aberta.             |
| O bot teve instabilidade (queda da Steam ou do Dota 2, reinício, convite recusado) | O W.O. automático fica **bloqueado** naquele jogo. A sala continua aberta e você decide manualmente.     |

Você sempre pode desfazer um W.O. com **"Desfazer W.O."**.

**Configurações da sala** (aba _Configurações & Fases_, quadro **"Sala automática"**)

Valem para todas as partidas do campeonato com o bot ligado: **"Criar a sala quantos minutos antes"** (padrão 10), **"Tolerância para W.O. (minutos)"** (padrão 10), **"Aviso no chat antes do W.O."** (padrão 5 minutos), **região do servidor** (padrão Brasil), **pausas** (padrão ilimitadas), **atraso da transmissão (DotaTV)** (padrão 2 minutos), quem vê a sala na lista do Dota, **"Permitir espectadores"** e **"Sala com senha (capitães veem no portal)"**. Clique em **"Salvar sala automática"**.

> 🛡️ **Rede de segurança:** praticamente toda ação do administrador pode ser desfeita. Isso dá tranquilidade para corrigir erros no meio do evento sem refazer nada na mão.

---

## 9. Checklist do organizador para o dia do evento

**Antes do evento**

- [ ] Campeonato criado, com tempo por pick e formatos definidos.
- [ ] Pelo menos 4 times cadastrados, cada um com capitão e ordem de draft.
- [ ] Pool com jogadores suficientes: **4 × número de times**. Com 6 times, por exemplo, são 24 jogadores além dos capitães.
- [ ] Contas criadas para capitães e jogadores, com os vínculos feitos, e senhas entregues.
- [ ] Steam dos jogadores vinculada (em **Jogadores**, filtro "Steam pendente").
- [ ] Link do campeonato divulgado no grupo, para que a comunidade use o Mock Draft e acompanhe ao vivo.

**No draft**

- [ ] Capitães logados e na **Sala do Capitão**.
- [ ] Planilha de Draft aberta na tela da transmissão ou do telão.
- [ ] **Iniciar Snake Draft**.

**Antes dos jogos**

- [ ] Steam de **todos** os jogadores cadastrada (nenhum "Steam pendente"): sem isso o bot não cria a sala.
- [ ] Partidas agendadas, com **"Usar bot de sala"** ligado, e horários conferidos (Jogo 1 e os seguintes).
- [ ] Quadro **"Sala automática"** revisado (antecedência, tolerância, região).
- [ ] Indicador **"Bot de sala"** aparecendo como **Online** na aba Partidas & Playoffs.
- [ ] Jogadores avisados: ficar online no Dota 2, aceitar o convite, entrar no lado certo e respeitar a tolerância de 10 minutos.

**Durante os jogos**

- [ ] Acompanhar o painel de cada jogo e os alertas (time incompleto, W.O. bloqueado, `!pdg` pendente).
- [ ] Não reiniciar nem atualizar o bot enquanto houver jogo com sala aberta ou em andamento. Entre um jogo e outro não há problema.
- [ ] Em partidas sem bot: marcar como **Ao Vivo** quando começar (o que fecha os palpites) e lançar placar e kills ao final de cada série.
- [ ] Na virada para os playoffs, resolver empates (se houver) e clicar em **Avançar para Playoffs**.

---

## 10. Perguntas frequentes

**Preciso instalar alguma coisa?**
Não. O Tsurus Camp funciona no navegador, no computador ou no celular.

**Quem não tem conta consegue acompanhar?**
Sim. A planilha do draft, a classificação, o chaveamento, o bolão e o chat (só leitura) são abertos para todos.

**Como eu consigo um login?**
Fale com a organização: as contas são criadas pelo administrador.

**O que acontece se o capitão não escolher a tempo?**
O sistema escolhe um jogador disponível aleatoriamente para o time dele e passa a vez. Se for preciso, o administrador pode substituir essa escolha depois.

**Um capitão caiu no meio do draft. E agora?**
O administrador pode **pausar** o draft, esperar o capitão voltar e **retomar**. Ele também pode **forçar o pick** no lugar do capitão.

**Lancei um placar errado. Dá para corrigir?**
Sim. Use **Reverter** na partida e lance de novo. Nos playoffs, as partidas seguintes do chaveamento são ajustadas automaticamente.

**Posso mudar meu palpite no bolão?**
Sim, até o Jogo 1 da partida começar (ou até a partida ser marcada como "Ao Vivo").

**Por que preciso vincular a Steam?**
Para que seu avatar, seu nome e sua medalha do Dota 2 apareçam no campeonato e, principalmente, para o bot te convidar para a sala. Com algum jogador em "Steam pendente", o bot não cria a sala do jogo.

**Não recebi o convite do bot. O que faço?**
Confira se você está online no Dota 2 e se a Steam cadastrada no portal é a sua. O bot reenvia os convites sozinho, e o administrador pode usar "Reenviar convites". Se não der certo, peça ao seu capitão o nome e a senha da sala, que aparecem no portal dele.

**O bot me tirou do time na sala. Por quê?**
Você provavelmente estava no lado errado (Radiant ou Dire). O bot avisa no chat e, se você não trocar em alguns segundos, te move para fora da vaga, mas você continua na sala. Basta entrar no lado do seu time, que aparece no seu portal.

**Os dois capitães deram !pdg e o jogo não começou.**
O bot só inicia com os 10 jogadores na sala, nos lados certos. Digite `!status` no chat para ver quem está faltando ou no lado errado. Se a contagem foi interrompida, deem o `!pdg` de novo.

**Levamos W.O., mas estávamos na sala. E agora?**
Fale com o administrador. Ele pode desfazer o W.O. daquele jogo e escolher entre jogar de novo na hora ou anular o jogo.

**O jogo acabou e o resultado não apareceu no site.**
O vencedor costuma aparecer logo. As kills e a duração podem levar alguns minutos. Se demorar muito, o administrador pode pedir para buscar o resultado de novo, informar o número da partida no Dota ou lançar o resultado à mão.
