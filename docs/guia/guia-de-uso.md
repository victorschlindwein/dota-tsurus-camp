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
- 🛡️ **Controle total para a organização**: o administrador pode pausar, corrigir, desfazer e ajustar qualquer etapa.

Quem não tem login também pode acompanhar a planilha do draft, a classificação e o chaveamento.

![Página inicial](img/01-inicio.png)

---

## 2. Quem usa o sistema

O sistema tem **quatro perfis**. Cada um enxerga e faz coisas diferentes:

| Perfil                      | Quem é                           | Precisa de login? | Em resumo                                                                                             |
| :-------------------------- | :------------------------------- | :---------------: | :---------------------------------------------------------------------------------------------------- |
| 👀 **Visitante**            | Qualquer pessoa com o link       |        Não        | Assiste ao draft, à tabela e ao chaveamento ao vivo.                                                  |
| 🎮 **Jogador** (Integrante) | Quem está inscrito no campeonato |        Sim        | Tem um portal com seu time e seus jogos, vincula a Steam, palpita, simula o draft e conversa no chat. |
| 👑 **Capitão**              | Líder de um time                 |        Sim        | Tudo o que o jogador faz, **mais** escolher os jogadores do seu time durante o draft.                 |
| 🛡️ **Administrador**        | Organização do campeonato        |        Sim        | Cria campeonatos, cadastra times, jogadores e contas, conduz o draft e lança os resultados.           |

> Cada pessoa tem **um usuário e uma senha individuais**, criados pelo administrador. Não existe cadastro aberto: isso garante que só participantes de verdade entrem.

---

## 3. Palavras que você vai ver por aqui

| Termo                  | O que significa                                                                                                                                                |
| :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Campeonato**         | Um torneio, com seus times, jogadores, draft e partidas.                                                                                                       |
| **Pool**               | A lista de jogadores inscritos que ainda **não** foram escolhidos por nenhum time.                                                                             |
| **Posições (P1 a P5)** | As funções do Dota 2: P1 (Hard Carry), P2 (Mid), P3 (Offlane), P4 (Suporte 4) e P5 (Hard Suporte). Cada jogador informa em quais posições joga.                |
| **Snake Draft**        | O formato de escolha. Na 1ª rodada, os capitães escolhem na ordem 1, 2, 3…; na 2ª, a ordem se inverte (…3, 2, 1), e assim por diante. Isso equilibra os times. |
| **Pick**               | Cada escolha feita por um capitão.                                                                                                                             |
| **Fase de Grupos**     | Todos os times se enfrentam uma vez (pontos corridos).                                                                                                         |
| **Playoffs**           | Fase eliminatória com **chave superior** (Upper), **chave inferior** (Lower) e **Grande Final**.                                                               |
| **Md1 / Md3 / Md5**    | "Melhor de 1/3/5": quantos mapas uma série pode ter.                                                                                                           |
| **W.O.**               | Vitória sem jogo, quando um time não comparece. Nesse caso as kills ficam zeradas.                                                                             |
| **Seed**               | A posição de cada time ao sair da fase de grupos. Ela define onde o time começa nos playoffs.                                                                  |
| **Bolão**              | Os palpites de quem vai vencer cada partida.                                                                                                                   |
| **Mock Draft**         | Simulação: você tenta adivinhar como o draft oficial vai terminar.                                                                                             |

---

## 4. Como funciona um campeonato, do início ao fim

```
 1. PREPARAÇÃO      2. DRAFT AO VIVO     3. FASE DE GRUPOS     4. PLAYOFFS          5. CAMPEÃO
 ───────────────    ─────────────────    ─────────────────     ─────────────────    ──────────
 Admin cria o       Capitães escolhem    Todos contra todos.   Upper, Lower e       Definido na
 campeonato,        os jogadores em      Admin lança os        Grande Final.        Grande Final.
 times, jogadores   tempo real. O        placares. A tabela    O chaveamento
 e contas.          público assiste.     se atualiza sozinha.  avança sozinho.
```

1. **Preparação:** o administrador cria o campeonato e cadastra os times com seus capitães, os jogadores do pool e as contas de acesso. São necessários **pelo menos 4 times**.
2. **Draft ao vivo:** o administrador dá a largada. Cada time termina com **5 jogadores**: o capitão e mais 4 escolhidos em 4 rodadas de Snake Draft. Cada capitão tem um tempo para escolher. Se o tempo acabar, o sistema escolhe um jogador disponível **aleatoriamente** e passa a vez.
3. **Fase de grupos:** quando o draft termina, o sistema gera sozinho todos os confrontos. A classificação usa, nesta ordem: **pontos → confronto direto → total de kills**. Se mesmo assim houver empate, o administrador define a ordem.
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

![Classificação da fase de grupos, com a coluna Desempate e a marca Upper ou Lower de cada time](img/04-grupos-playoffs.png)

Quando os playoffs começam, o chaveamento aparece logo abaixo, dividido em **Upper Bracket** e **Lower Bracket**. Cada série mostra o placar, as kills, a situação (**Finalizada**, **Pronta** ou **Pendente**) e o bolão daquela partida. O vencedor avança sozinho para a próxima fase.

![Chaveamento dos playoffs, com as semifinais da chave superior finalizadas e a final da chave superior pronta](img/22-playoffs-chaveamento.png)

Quando a Grande Final termina, o campeão ganha um destaque no topo da aba, e o selo do campeonato passa a mostrar **"Finalizado"**.

![Destaque do campeão do torneio no topo da aba Grupos & Playoffs](img/23-campeao.png)

### Bolão & Ranking

Mostra as partidas abertas para palpite, a porcentagem de votos em cada time e o **ranking de quem mais acertou**. O ranking traz, para cada participante, os acertos, o total de palpites, o aproveitamento e o horário do último acerto. No empate em acertos, fica na frente quem chegou ao seu total de acertos primeiro. O visitante vê tudo, mas só quem tem login pode palpitar.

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
- **Próximos confrontos** e **resultados recentes** do seu time.

![Portal do jogador já escolhido no draft, com o time atual e o aviso de Steam pendente](img/07-portal-jogador.png)

### Vincular sua conta Steam

No topo do portal fica o quadro **"Integração Steam & Medalha Dota 2"**:

1. Cole o link do seu perfil Steam (ex.: `steamcommunity.com/id/seunick`), o seu SteamID64 ou o seu ID de amigo (AccountID).
2. Clique em **"Vincular Steam"**.
3. Pronto: seu **avatar**, seu **nome na Steam** e sua **medalha do Dota 2** passam a aparecer no sistema.

Para atualizar os dados depois (por exemplo, quando você subir de medalha), use **"Atualizar / Vincular Steam"**. O administrador também pode fazer esse vínculo por você.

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

O capitão faz **tudo o que o jogador faz** e, além disso, tem a **Sala do Capitão**, a tela onde ele escolhe os jogadores do time.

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

**⚙️ Configurações & Fases**: ajuste nome, tempo por pick e formatos. É aqui também que se faz a **transição entre fases** e o **desempate manual** (veja 8.6).

![Painel do campeonato — configurações](img/12-admin-painel-campeonato.png)

**👥 Elenco & Times**

- **Cadastrar time:** nome, tag (sigla de 2 a 8 letras), ordem no draft e capitão.
- **Cadastrar jogador no pool:** nickname, MMR e medalha (opcionais), Steam (opcional) e as posições em que ele joga.
- **Ordem do draft:** defina quem escolhe primeiro. O botão **"Numerar 1..N"** (com 6 times, **"Numerar 1..6"**) ajuda a organizar, e **"Salvar Ordem do Draft"** grava a ordem.

![Elenco e times](img/15-admin-elenco-times.png)

**🎛️ Controle do Draft**: veja a seção 8.5.

**🏆 Partidas & Playoffs**: veja a seção 8.6.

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

Não é preciso esperar cada jogador fazer o vínculo sozinho. Se o jogador tiver uma conta de acesso, o vínculo feito pelo admin aparece também no portal dele. Esse cadastro também prepara o terreno para os **convites automáticos de lobby** previstos para as próximas versões.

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

Na aba **Partidas & Playoffs**, para cada partida:

- **Marcar Ao Vivo / Tirar Ao Vivo**: sinaliza para todos que o jogo começou. Isso também **fecha o bolão** daquela partida.
- **Salvar Placar**: informe o placar da série e as **kills** de cada time. As kills servem de desempate.
- **Vitória por W.O.**: registra a vitória sem jogo, com as kills zeradas.
- **Reverter**: desfaz um resultado lançado por engano. Nos playoffs, o chaveamento se ajusta sozinho.
- **Forçar Vencedor**: define o vencedor da partida com um clique na sigla do time, sem digitar placar.

![Partidas da fase de grupos já finalizadas, com placar, kills e os botões Salvar Placar e Reverter](img/17-admin-partidas-playoffs.png)

**Passagem para os playoffs** (aba _Configurações & Fases_):

1. Confira o progresso da fase de grupos (por exemplo, **"15 / 15 partidas finalizadas"**) e a lista de seeds, que já mostra quem começa na chave **Upper** e quem começa na **Lower**.
2. Se o sistema avisar **"Empate absoluto"** (times iguais em pontos, confronto direto e kills), use **Subir seed / Descer seed** para definir a ordem e clique em **"Salvar Ordem de Seeds"**.
3. Clique em **"Avançar para Playoffs"**. O chaveamento é montado automaticamente.
4. Precisa voltar atrás? **"Reverter para Grupos"** desfaz a passagem.

![Fase de grupos concluída, com a lista de seeds e o botão Avançar para Playoffs](img/21-admin-avancar-playoffs.png)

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

**Durante os jogos**

- [ ] Marcar cada partida como **Ao Vivo** quando começar, o que fecha os palpites.
- [ ] Lançar placar e kills ao final de cada série.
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
Sim, até a partida ser marcada como "Ao Vivo".

**Por que preciso vincular a Steam?**
Para que seu avatar, seu nome e sua medalha do Dota 2 apareçam no campeonato. Isso ajuda os capitães a conhecerem os jogadores do pool e prepara os futuros convites automáticos para o lobby.
