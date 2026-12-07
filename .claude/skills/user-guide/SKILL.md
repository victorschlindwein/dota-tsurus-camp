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

### Quando atualizar prints (sob demanda)

- Os prints enriquecem o guia, mas o **texto** é a fonte da verdade. Não há regeneração em massa, nem no release.
- Recapture **individualmente** só os prints das telas que a entrega mudou de forma relevante, ou crie um print para uma tela nova importante. Mudanças pequenas (um rótulo, uma cor) podem ficar com o print anterior.
- O script `npm run docs:screens` (Spec 10) é **opcional** e não recebe manutenção: rode só a pedido explícito do usuário. Se quebrar, reporte em vez de consertar.

### Convenções

- **Local:** `docs/guia/img/`. **Nome:** `NN-descricao-kebab.png` (NN = dois dígitos, sequencial; ao inserir no meio, use o próximo número livre — não renumere arquivos existentes à toa).
- **Referência no Markdown:** caminho relativo `img/NN-descricao.png`, com texto alternativo descritivo em português.
- **Captura:** viewport **1400×900**, `deviceScaleFactor: 1`, PNG, tela inteira visível (sem `fullPage`, salvo quando essencial). Aguarde ~1,5–2 s após o carregamento (páginas com tempo real nunca chegam a `networkidle`).
- **Ferramenta:** captura avulsa, via MCP `chrome-devtools` (`take_screenshot` com a página redimensionada para 1400×900) ou um script Playwright temporário (fora do repositório ou removido ao final) com o Chrome em `/usr/bin/google-chrome`. Mantenha o nome do arquivo ao substituir um print existente. Não é preciso incluir prints novos no manifesto do `docs:screens`.
- **Credenciais:** logins de teste devem ler a senha de variáveis de ambiente (`.env.local`, ex.: `SEED_ADMIN_PASSWORD`). **Nunca** digite senhas em chamadas de ferramenta MCP nem as escreva em arquivos versionados.
- **Dados:** use o campeonato de exemplo do seed ou um campeonato temporário criado e **apagado** pelo próprio script. Não altere dados reais de campeonatos.
- Verifique o console durante a captura: print com erro visível na tela **não** entra no guia.
- Todo print referenciado deve existir e todo arquivo em `docs/guia/img/` deve estar referenciado (sem órfãos).

## 5. Checklist de Atualização

- [ ] Li a spec da entrega e a seção **"Impacto no Guia de Uso"**.
- [ ] Atualizei as seções afetadas (perfil, admin, glossário, checklist, FAQ, sumário).
- [ ] Rótulos e regras conferidos no código/aplicação.
- [ ] Prints das telas que mudaram de forma relevante recapturados (ou deixados de propósito, com motivo no relatório); sem órfãos nem links quebrados.
- [ ] `npx prettier --check docs/guia/guia-de-uso.md README.md` sem erros.
- [ ] O link para o guia continua no topo do `README.md`.
