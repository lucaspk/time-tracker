Foco Semanal — Especificação do protótipo funcional
1. Contexto e objetivo
Atualmente, o tempo dedicado a diferentes atividades é contabilizado utilizando o cronômetro do iOS e registrado manualmente em uma planilha semanal.

O objetivo é unificar essas duas ferramentas em uma aplicação simples, permitindo criar, iniciar, pausar e retomar cronômetros, acumular tempo semanalmente e consultar o histórico.

Nesta etapa, desenvolver exclusivamente um protótipo funcional utilizando HTML, CSS, JavaScript e localStorage. O objetivo é validar UI, UX, usabilidade, regras de negócio e conveniência no uso cotidiano antes de investir na implementação definitiva.

O protótipo deverá ser utilizável de verdade, não apenas uma demonstração visual ou um wireframe clicável.

A implementação futura utilizará Next.js, Vercel, Supabase e autenticação por código enviado por e-mail via Resend. Nenhum desses serviços deverá ser integrado nesta etapa.
2. Restrições técnicas
- HTML5, CSS3 e JavaScript puro, preferencialmente com módulos ES.
- Persistência exclusivamente no localStorage.
- Sem frameworks frontend, backend, banco remoto, autenticação real ou serviços externos.
- Sem dependência de build ou instalação de pacotes para executar o protótipo.
- Executável por um servidor HTTP estático local.
- Interface responsiva para smartphones, tablets e computadores.
- Idioma: português do Brasil.
- Fuso horário de referência: America/Sao_Paulo.
- Utilizar a imagem dos wireframes fornecida como referência visual, não como obrigação de reproduzir elementos inconsistentes com esta especificação.
3. Escopo funcional
- Criar, renomear, arquivar e reativar atividades.
- Iniciar, pausar e retomar cronômetros.
- Preservar o tempo acumulado ao fechar ou recarregar a página.
- Identificar automaticamente a semana atual.
- Renovar registros semanalmente sem perder o histórico.
- Consultar histórico por ano, semana e atividade.
- Corrigir manualmente o tempo acumulado atual ou histórico.
- Alternar entre temas claro, escuro e automático.
- Exportar e importar dados em JSON.
- Simular cenários temporais e estados de utilização em um painel de desenvolvimento separado.
4. Conceitos do domínio
Atividade
Entidade permanente identificada por um ID e um nome, como Leitura, Estudos, System Design ou Projetos.
Registro semanal
Representa uma atividade em determinada semana. Existe no máximo um registro por atividade e data de início da semana.
Sessão
Intervalo individual de execução, identificado por timestamps de início e término. Uma sessão aberta possui término nulo.
Ajuste de tempo
Correção manual positiva ou negativa associada a um registro semanal, sem alterar as sessões originais.
Cronômetro
Representação visual do tempo acumulado de uma atividade na semana atual. A atividade permanece; seu registro semanal é renovado.
5. Regras de negócio
5.1. Atividades
- Criar uma atividade exige apenas seu nome.
- Remover espaços excedentes no início e no fim do nome.
- Impedir nomes vazios e duplicados, desconsiderando maiúsculas e minúsculas.
- Gerar IDs estáveis, preferencialmente com crypto.randomUUID().
- Criar o registro da semana atual com tempo zero ao cadastrar uma atividade.
- Renomear uma atividade reflete em todo o histórico, pois os registros referenciam seu ID.
- Arquivar remove a atividade da lista principal, mas preserva seu histórico.
- Arquivar uma atividade em execução encerra sua sessão antes do arquivamento.
- Atividades arquivadas não recebem novos registros semanais.
- Reativar recupera o registro da semana atual, se existente, ou cria um novo.
- Não implementar exclusão definitiva de atividades no fluxo normal.
5.2. Cronômetros
- Exibir o tempo no formato HH:MM:SS, permitindo mais de 24 horas.
- Iniciar cria uma sessão aberta com o timestamp atual.
- Pausar encerra a sessão aberta.
- Retomar cria uma nova sessão sem perder o tempo acumulado.
- Apenas uma atividade pode estar em execução por vez.
- Iniciar outra atividade pausa automaticamente a anterior e inicia a nova, utilizando o mesmo instante como fronteira.
- Selecionar uma atividade não inicia sua contagem.
- Iniciar uma atividade que já está em execução ou pausar uma que já está pausada não altera indevidamente os dados.
- Não oferecer um botão de reset destrutivo. A renovação semanal é automática; correções são feitas pela funcionalidade de ajuste.
5.3. Cálculo e persistência do tempo
Utilizar timestamps como fonte de verdade. Não persistir incrementos de um contador a cada segundo.

Tempo acumulado = soma das durações das sessões encerradas + duração da sessão aberta, se houver + soma dos ajustes.

O setInterval serve exclusivamente para atualizar a representação visual. Ao recarregar a página, retornar à aba ou desbloquear o dispositivo, recalcular o tempo a partir dos timestamps persistidos.

Persistir imediatamente as operações que alteram o estado. Fechar a página não pausa o cronômetro.

O relógio do dispositivo é a referência temporal do protótipo. Alterações manuais nesse relógio podem afetar a precisão; nunca produzir durações negativas.
5.4. Ciclo semanal
- A semana começa no domingo às 00:00:00 e termina no início do domingo seguinte, com limite final exclusivo.
- Utilizar America/Sao_Paulo, independentemente do fuso configurado no dispositivo.
- Identificar cada semana pela data local do domingo inicial (YYYY-MM-DD).
- O ano da semana é o ano civil da sua data de início.
- A semana 01 começa no primeiro domingo do ano. Uma semana iniciada em dezembro e terminada em janeiro pertence ao ano anterior.
- Não utilizar diretamente a numeração ISO 8601.
- Exibir número da semana e intervalo de datas na interface.
- Criar um registro zerado para cada atividade ativa na nova semana, preservando os anteriores.
- Não reinicializar registros existentes nem duplicá-los.
- Se uma sessão atravessar a fronteira semanal, encerrá-la logicamente na fronteira e criar uma nova sessão para a semana seguinte, sem interromper a contagem.
- Se atravessar múltiplas semanas, distribuir o tempo entre todas as semanas correspondentes.
Exemplo: sessão iniciada sábado às 23:50 e pausada domingo às 00:20 registra 10 minutos na semana anterior e 20 minutos na atual.

Não haverá cron job real. Executar uma rotina idempotente de reconciliação temporal ao abrir a aplicação, retornar ao primeiro plano, iniciar ou pausar atividades, consultar o histórico e detectar a virada semanal enquanto a página estiver aberta. Recuperar semanas intermediárias ausentes, considerando os períodos em que cada atividade esteve ativa.
5.5. Correção manual
- Permitir adicionar ou subtrair horas, minutos e segundos de um registro.
- Mostrar o valor atual e o valor resultante antes de confirmar.
- Impedir total negativo.
- Preservar as sessões originais, registrando o ajuste separadamente.
- Permitir correção da semana atual e de semanas anteriores.
- Para simplificar, exigir que a atividade esteja pausada antes de corrigir seu registro atual.
6. Telas e fluxos
6.1. Cronômetros — tela principal
Exibir:
- Semana atual e intervalo de datas.
- Nome da atividade selecionada.
- Cronômetro em destaque.
- Controle principal de iniciar, pausar ou retomar.
- Lista das atividades ativas e seus tempos acumulados na semana.
- Indicação inequívoca da atividade em execução, mesmo quando outra estiver selecionada.
- Ação de criar atividade.
- Acesso contextual a renomeação, correção e arquivamento.
Ao abrir a aplicação, priorizar a atividade em execução; caso não exista, recuperar a última seleção válida. Se não houver atividades, mostrar estado vazio com ação de criação.

A tela de cronômetros opera exclusivamente sobre a semana atual. Consultas a semanas anteriores pertencem ao histórico.
6.2. Criação e edição de atividade
Utilizar modal ou diálogo compacto contendo título, campo de nome, ação principal e cancelamento. Exibir erros de validação junto ao campo. Não solicitar cor, ícone, descrição, meta ou outros atributos obrigatórios.
6.3. Histórico
Exibir:
- Seletor de ano, de 2026 a 2060, inclusive.
- Seletor de semana, com número e intervalo de datas.
- Filtro de atividade, incluindo atividades arquivadas e opção Todas as atividades.
- Tempo total correspondente aos filtros aplicados.
- Lista ou tabela com nome e tempo acumulado de cada atividade.
- Ação contextual para corrigir registros.
- Estado vazio quando não existirem registros.
Selecionar inicialmente a semana atual. Ao alterar o ano, manter a semana selecionada se válida; caso contrário, selecionar uma semana válida e atualizar os resultados. Não criar registros futuros apenas por consultá-los.

Não incluir gráficos, percentuais de participação, rankings ou indicadores de produtividade no MVP.
6.4. Configurações
- Preferência de tema: claro, escuro ou sistema.
- Gerenciamento de atividades ativas e arquivadas.
- Exportação e importação de dados.
- Informações breves sobre o protótipo e a persistência local.
Não implementar conta, login, logout ou tela de OTP funcional. A aplicação deve abrir diretamente na tela de cronômetros. A autenticação não é necessária para validar os fluxos principais.
7. Diretrizes de UI e UX
7.1. Princípios
- Mobile-first, moderno, minimalista e funcional.
- O tempo acumulado é o principal elemento visual.
- Iniciar, pausar e retomar com um único toque quando a atividade estiver selecionada.
- Evitar navegação profunda, confirmações desnecessárias e excesso de elementos.
- Usar feedback claro e imediato para operações.
- Não introduzir gamificação, metas, streaks, notificações motivacionais ou métricas de produtividade.
7.2. Mobile
- Cabeçalho compacto com a semana atual.
- Cronômetro central em destaque e controles de fácil alcance.
- Lista de atividades abaixo do cronômetro.
- Navegação inferior com Cronômetros, Histórico e Configurações.
- Respeitar safe areas do iOS.
- Evitar rolagem horizontal e garantir áreas de toque de pelo menos 44 x 44 px.
7.3. Desktop
- Barra lateral de navegação.
- Cronômetro e lista de atividades lado a lado.
- Histórico em tabela simples.
- Limitar a largura do conteúdo em monitores grandes.
- Preservar os mesmos fluxos e regras da versão mobile.
7.4. Design system
Utilizar variáveis CSS semânticas e componentes consistentes. A paleta inicial segue os wireframes:
Token	Claro	Escuro
Background	#F8F9FB	#111318
Surface	#FFFFFF	#1B1E25
Text primary	#171923	#F4F4F5
Text secondary	#6B7280	#A1A1AA
Border	#E5E7EB	#2D313A
Accent	#6355A5	#A99AF5
Error	#DC2626	#F87171
- Tipografia: Geist, Inter ou fonte de sistema equivalente.
- Números tabulares no cronômetro (font-variant-numeric: tabular-nums).
- Escala de espaçamento baseada em múltiplos de 4 px.
- Iconografia linear consistente, preferencialmente SVG local.
- Bordas discretas, sombras mínimas e uma cor predominante de destaque.
- Animações curtas e funcionais, respeitando prefers-reduced-motion.
- Contraste adequado, navegação por teclado, foco visível e labels acessíveis.
- Não anunciar cada segundo do cronômetro a leitores de tela.
8. Modelo de dados e localStorage
Utilizar uma única chave versionada, por exemplo foco-semanal:v1. Persistir um objeto JSON com entidades normalizadas. Exemplo:
{
  "schemaVersion": 1,
  "activities": [
    {
      "id": "activity-1",
      "name": "Leitura",
      "createdAt": "2026-12-13T13:00:00Z",
      "archivedAt": null
    }
  ],
  "activityStatusEvents": [
    {
      "activityId": "activity-1",
      "status": "active",
      "occurredAt": "2026-12-13T13:00:00Z"
    }
  ],
  "weeklyRecords": [
    {
      "id": "record-1",
      "activityId": "activity-1",
      "weekStart": "2026-12-13"
    }
  ],
  "sessions": [
    {
      "id": "session-1",
      "weeklyRecordId": "record-1",
      "startedAt": "2026-12-17T13:00:00Z",
      "endedAt": "2026-12-17T14:30:00Z"
    }
  ],
  "timeAdjustments": [],
  "preferences": {
    "theme": "system",
    "selectedActivityId": "activity-1"
  }
}
Cada ajuste contém ID, weeklyRecordId, adjustmentSeconds e createdAt. Eventos de status registram criação, arquivamento e reativação, permitindo reconstruir períodos ativos.
- Timestamps em UTC; datas de início de semana no fuso de negócio.
- Não duplicar nomes em registros históricos.
- Não persistir totais derivados desnecessariamente.
- Não simular usuários, tokens ou tabelas de autenticação.
- Validar o estado antes de salvar.
- Tratar falhas de leitura, JSON inválido, indisponibilidade e limite de armazenamento sem apagar dados silenciosamente.
- Não informar que uma operação foi salva quando a persistência falhar.
- O uso normal pressupõe uma única aba realizando alterações. O evento storage pode atualizar outras abas, mas não é necessário garantir concorrência distribuída ou escrita simultânea nesta etapa.
9. Exportação e importação
- Exportar o estado completo em arquivo JSON versionado.
- Permitir importar um arquivo previamente exportado.
- Validar versão, estrutura, referências, datas e invariantes antes de substituir dados.
- Solicitar confirmação antes de substituir os registros existentes.
- Oferecer exportação dos dados atuais antes da substituição.
- Não implementar merge de históricos no protótipo.
- Em caso de arquivo inválido, preservar o estado atual.
A finalidade é proteger os dados do experimento e facilitar uma eventual migração para o Supabase.
10. Painel de simulação
Disponibilizar um painel separado da interface normal, acessível, por exemplo, por ?dev=1.

Permitir testar:
- Primeiro acesso sem atividades.
- Atividades iniciadas, pausadas e arquivadas.
- Histórico com 52 semanas de dados fictícios.
- Lista com 20 atividades.
- Semanas sem registros.
- Sábado às 23:59:50 e avanço até domingo.
- Transição de ano.
- Sessão atravessando múltiplas semanas.
- Ajustes manuais.
Utilizar um relógio injetável para simulação, sem alterar o relógio do dispositivo. Os dados fictícios e o relógio simulado devem ficar isolados dos dados reais em uma chave de armazenamento distinta. Exibir indicação clara do modo de simulação e permitir sair dele sem modificar o histórico real.
11. Organização sugerida
prototype/
  index.html
  css/
    tokens.css
    components.css
    styles.css
  js/
    app.js
    storage.js
    activities.js
    timer.js
    weeks.js
    history.js
    clock.js
    seed.js
  README.md
A estrutura é uma sugestão, não uma exigência de quantidade de arquivos.

Separar manipulação do DOM, regras de negócio, acesso ao armazenamento e relógio. Manter funções de cálculo temporal independentes da interface sempre que possível. Evitar abstrações e padrões arquiteturais que não tenham utilidade concreta nesta etapa.

Na implementação definitiva, os design tokens, fluxos, regras de domínio, fixtures e testes poderão ser reaproveitados. A camada de localStorage será substituída por persistência remota e a interface por componentes React/Next.js.
12. Critérios de aceitação e cenários de teste
Cenário	Resultado esperado
Primeiro acesso	Estado vazio com ação clara de criação
Criar atividade	Aparece com tempo zero
Nome duplicado	Operação rejeitada com feedback
Iniciar, pausar e retomar	Tempo acumulado correto
Alternar atividade em execução	Anterior pausada; nova iniciada
Recarregar durante execução	Contagem recuperada sem perda
Fechar e reabrir a página	Tempo decorrido contabilizado
Retornar após suspensão	Tempo recalculado corretamente
Duplo clique em iniciar ou pausar	Sem sessões ou duração duplicadas
Virada semanal	Novo registro e histórico preservado
Sessão atravessa domingo	Tempo distribuído entre semanas
Reabrir após múltiplas semanas	Reconciliação sem duplicações
Virada de ano	Numeração e intervalos consistentes
Renomear atividade	Nome atualizado no histórico
Arquivar e reativar	Histórico preservado e registro atual recuperado
Filtrar histórico	Registros e total coerentes com filtros
Consultar semana futura	Nenhum registro criado indevidamente
Ajuste negativo excessivo	Operação rejeitada
Exportar e importar	Dados e relações preservados
Importar JSON inválido	Dados atuais preservados
Falha no localStorage	Erro explícito, sem confirmação falsa
Modo de simulação	Nenhuma alteração nos dados reais
Tema escuro	Preferência preservada após recarregar
Mobile e desktop	Fluxos completos, sem overflow horizontal
Invariantes fundamentais: no máximo uma sessão aberta; um registro por atividade e semana; nenhuma duração ou total negativo; nenhuma perda ou duplicação de tempo na renovação semanal; nenhuma referência órfã.

Priorizar testes das funções de cálculo temporal e reconciliação, além de testes manuais dos fluxos de interface. Não introduzir infraestrutura de testes pesada apenas para o protótipo.
13. Fora do escopo
- Next.js, React, Tailwind, Vercel e Supabase nesta etapa.
- Autenticação real, Resend, OTP, contas e sessões de autenticação.
- APIs, backend, RLS, banco remoto e cron job real.
- Sincronização entre dispositivos e garantias de concorrência entre abas.
- PWA instalável, manifest e service worker: opcionais, somente se necessários para testar a experiência standalone no iOS.
- Pomodoro, contagem regressiva, metas, rankings, streaks e gamificação.
- Gráficos avançados, notificações, integrações externas e inteligência artificial.
14. Validação do experimento
Utilizar o protótipo no cotidiano, preferencialmente durante duas ou três semanas, substituindo temporariamente o cronômetro do iOS e a planilha.

Avaliar qualitativamente:
- É mais conveniente que o método atual?
- Iniciar, pausar e retomar exige pouco esforço?
- A interface é legível e confortável no celular?
- Consultar o histórico é simples?
- A contagem é confiável nas situações reais de uso?
- Há elementos desnecessários ou fluxos confusos?
- Quais decisões devem ser alteradas antes da implementação definitiva?
O sucesso não será medido pelo aumento de horas registradas, mas pela redução do atrito operacional.
15. Instruções para implementação
Entregar um protótipo funcional completo, com arquivos HTML, CSS e JS, README com instruções de execução e descrição das limitações. Implementar os fluxos principais com persistência real em localStorage; não substituir funcionalidades por botões decorativos ou dados estáticos.

Priorizar usabilidade e fidelidade comportamental. Não adicionar funcionalidades sem solicitação. Se houver conflito entre o wireframe e esta especificação, priorizar as regras de negócio e a usabilidade. Documentar decisões não especificadas e limitações encontradas.

O protótipo não valida autenticação, segurança, sincronização remota ou disponibilidade de infraestrutura. O localStorage é específico da origem e do navegador e pode ser apagado; exportar dados regularmente durante o experimento.