---
name: user-guide
description: Padrões para escrever e manter o Guia de Uso (docs/guia/guia-de-uso.md) — manual não-técnico e comercial do Tsurus Camp para administradores, capitães, jogadores e visitantes — incluindo tom de voz, estrutura de seções, glossário, captura e nomenclatura de prints de tela. Use sempre que uma entrega alterar algo que o usuário final vê ou faz.
---

# Skill: Guia de Uso do Tsurus Camp

O **Guia de Uso** (`docs/guia/guia-de-uso.md`) é o manual para quem **usa** o sistema, não para quem o desenvolve. Ele é usado em apresentações para administradores do grupo e precisa estar **sempre em sincronia** com o que está em produção.

## 1. Público e Tom de Voz

- **Leitor:** organizadores, capitães, jogadores e espectadores da comunidade. Zero conhecimento técnico.
- **Tom:** comercial, acolhedor e direto — destaque o **benefício** antes da mecânica ("Não precisa esperar cada jogador…").
- **Português do Brasil**, frases curtas, voz ativa, segunda pessoa ("você").
- **Proibido no corpo do guia:** nomes de rotas de API, código, enums (`DRAFT_ACTIVE`, `POS_1`), siglas técnicas (SSE, RBAC, DTO), nomes de tabelas, variáveis de ambiente. Rotas de página só quando ajudam a navegação (ex.: "Jogadores", no topo do site) — prefira o **nome do botão/menu exatamente como aparece na tela**, em **negrito** e entre aspas quando for um botão.
- Termos de Dota/campeonato (Snake Draft, Md3, W.O., seed) podem ser usados, desde que estejam no **glossário** (seção 3 do guia).

## 2. Estrutura Obrigatória (não reordene sem motivo)

1. O que é o Tsurus Camp (proposta de valor + destaques com emoji)
2. Quem usa o sistema (tabela de perfis)
3. Glossário
4. Jornada do campeonato (etapas)
5. Visitante
6. Jogador
7. Capitão
8. Administrador (subseções numeradas 8.x por área)
9. Checklist do organizador
10. Perguntas frequentes

Regras de encaixe de conteúdo novo:
- Funcionalidade nova → entra na seção do **perfil de menor privilégio que consegue usá-la**; perfis superiores herdam ("O capitão faz tudo o que o jogador faz…"). Se o admin tem uma ação extra sobre ela, documente-a também em 8.x.
- Ação administrativa → tabela "Ação | Quando usar" quando houver 3+ ações relacionadas.
- Termo novo → adicionar ao **Glossário**.
- Mudança de fluxo do dia do evento → atualizar o **Checklist**.
- Dúvida recorrente ou limitação conhecida → **Perguntas frequentes**.
- Funcionalidade removida → remover do guia **e** apagar o print correspondente.
- Atualize o **Sumário** se criar/renomear seções.

## 3. Fidelidade

- **Nunca documente comportamento que você não confirmou** no código (`src/`), na spec (`docs/specs/`) ou na aplicação rodando. Regras de negócio (prazos, travas, desempates, limites) devem bater com o código.
- Use os **rótulos reais** da interface (copie o texto do botão do componente ou do snapshot).
- Funcionalidades futuras só aparecem como "previsto para as próximas versões", sem prometer datas.

## 4. Prints de Tela

### Quando atualizar prints (fluxo em duas velocidades)

- **Entregas do dia a dia (PR → `develop`):** atualize **apenas o texto** do guia. **Não** rode o script de prints nem capture telas. Se a entrega muda ou cria telas, liste os prints afetados na seção "Impacto no Guia de Uso" da spec (ou no relatório da entrega) — eles serão regenerados no release. É aceitável que, entre releases, um print mostre a versão anterior de uma tela.
- **Release (PR `develop` → `main`) ou pedido explícito do usuário:** rode `npm run docs:screens` (fonte oficial e única dos prints), confira visualmente o resultado e ajuste o texto ao redor dos prints que mudaram. Prints novos referenciados no texto durante o dia a dia passam a existir aqui.

### Convenções

- **Local:** `docs/guia/img/`. **Nome:** `NN-descricao-kebab.png` (NN = dois dígitos, sequencial; ao inserir no meio, use o próximo número livre — não renumere arquivos existentes à toa).
- **Referência no Markdown:** caminho relativo `img/NN-descricao.png`, com texto alternativo descritivo em português.
- **Captura:** viewport **1400×900**, `deviceScaleFactor: 1`, PNG, tela inteira visível (sem `fullPage`, salvo quando essencial). Aguarde ~1,5–2 s após o carregamento (páginas com tempo real nunca chegam a `networkidle`).
- **Ferramenta:** `npm run docs:screens` (ver `docs/specs/10-captura-prints-guia-de-uso.md`). Só na ausência dele, use um script Playwright temporário (fora do repositório ou removido ao final) com o Chrome em `/usr/bin/google-chrome`.
- **Novo print:** se uma tela nova precisa de print, ele deve entrar no manifesto do script (`e2e/docs-screens/`) — peça ao Orquestrador para delegar ao `backend-engineer`. Não capture prints avulsos fora do script.
- **Credenciais:** logins de teste devem ler a senha de variáveis de ambiente (`.env.local`, ex.: `SEED_ADMIN_PASSWORD`). **Nunca** digite senhas em chamadas de ferramenta MCP nem as escreva em arquivos versionados.
- **Dados:** use o campeonato de exemplo do seed ou um campeonato temporário criado e **apagado** pelo próprio script. Não altere dados reais de campeonatos.
- Verifique o console durante a captura: print com erro visível na tela **não** entra no guia.
- **No release**, todo print referenciado deve existir e todo arquivo em `docs/guia/img/` deve estar referenciado (sem órfãos).

## 5. Checklist de Atualização

- [ ] Li a spec da entrega e a seção **"Impacto no Guia de Uso"**.
- [ ] Atualizei as seções afetadas (perfil, admin, glossário, checklist, FAQ, sumário).
- [ ] Rótulos e regras conferidos no código/aplicação.
- [ ] Prints afetados listados para o próximo release (dia a dia) **ou** `npm run docs:screens` executado e prints conferidos (release).
- [ ] `npx prettier --check docs/guia/guia-de-uso.md README.md` sem erros.
- [ ] O link para o guia continua no topo do `README.md`.
