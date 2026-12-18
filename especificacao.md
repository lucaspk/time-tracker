# Foco Semanal — Especificação de Produto e Técnica

**Versão:** 1.1  
**Status:** MVP, com decisões do protótipo de dezembro de 2026  
**Tipo:** Progressive Web App (PWA)

O protótipo em HTML descrito em `prototype.md` validou a interface e algumas regras. Esta especificação incorpora essas decisões. O que o protótipo ainda não cobre — autenticação, sincronização e banco remoto — permanece como está.

---

## 1. Contexto e motivação

Atualmente, o controle do tempo dedicado a diferentes atividades é realizado utilizando duas ferramentas independentes:

- Cronômetro do iOS para contabilizar o tempo.
- Planilha para armazenar e consultar o histórico semanal.

Esse processo exige transferências manuais de informações, gerenciamento dos cronômetros e atualização periódica da planilha.

A proposta é consolidar essas funcionalidades em uma única aplicação, acessível por diferentes dispositivos, com persistência automática e sincronização dos dados.

## 2. Objetivo

Desenvolver uma aplicação simples para registrar, acumular, retomar e consultar o tempo dedicado a diferentes atividades ao longo das semanas.

A aplicação deve reduzir o atrito operacional do processo atual, sem introduzir complexidade desnecessária.

O produto será inicialmente um experimento de uso pessoal. Caso não ofereça vantagens práticas sobre o método atual, poderá ser abandonado.

### 2.1. Princípios do produto

- Simplicidade.
- Confiabilidade.
- Baixo atrito operacional.
- Persistência automática.
- Sincronização entre dispositivos.
- Independência do dispositivo utilizado.
- Minimalismo visual.
- Baixo custo de manutenção e infraestrutura.

A aplicação deve funcionar como um instrumento de registro, não como um mecanismo de cobrança por produtividade.

## 3. Escopo do MVP

O MVP deverá contemplar:

- Autenticação por código enviado ao e-mail.
- Criação e gerenciamento de cronômetros.
- Início, pausa e retomada de cronômetros.
- Acúmulo semanal de tempo por atividade.
- Renovação automática dos registros semanais.
- Histórico de atividades.
- Filtros por atividade, semana e ano.
- Correção manual de registros.
- Meta semanal opcional por atividade.
- Encerramento de uma sessão esquecida em um instante passado.
- Sincronização entre dispositivos.
- Instalação como PWA.
- Interface responsiva para mobile e desktop.
- Modos claro e escuro.

## 4. Terminologia

### 4.1. Atividade

Entidade permanente que representa uma finalidade para a qual o usuário deseja contabilizar tempo.

Exemplos:

- Leitura.
- Estudos.
- System Design.
- Matemática.
- Projetos pessoais.
- Exercícios físicos.

Uma atividade possui um identificador único e um nome.

### 4.2. Registro semanal

Registro associado a uma atividade e a uma determinada semana.

Representa o tempo acumulado naquela atividade durante a semana correspondente.

Uma atividade pode possuir vários registros semanais, mas apenas um registro por semana.

### 4.3. Sessão

Intervalo individual durante o qual uma atividade esteve em execução.

Uma sessão possui um horário de início e, quando encerrada, um horário de término.

Uma atividade pode possuir múltiplas sessões durante uma mesma semana.

### 4.4. Cronômetro

Representação visual e funcional do tempo acumulado de uma atividade na semana atual.

O cronômetro é permanente como elemento da interface, mas seu tempo acumulado é renovado semanalmente.

## 5. Autenticação

### 5.1. Estratégia

A autenticação deverá ser passwordless, utilizando códigos temporários enviados por e-mail.

Serão utilizados:

- Supabase Auth para gerenciamento da autenticação.
- Resend para envio dos e-mails via SMTP.

Não haverá necessidade de armazenar senhas ou implementar um sistema próprio de autenticação.

### 5.2. Fluxo de autenticação

1. O usuário acessa a aplicação.
2. Informa seu endereço de e-mail.
3. Solicita um código de autenticação.
4. Recebe um código numérico de seis dígitos.
5. Informa o código na aplicação.
6. O código é validado.
7. Caso a conta exista, realiza-se o sign-in.
8. Caso a conta não exista, realiza-se o sign-up automaticamente.
9. O usuário é direcionado à tela principal.

O fluxo de login e cadastro deverá ser unificado.

### 5.3. Regras de autenticação

- Código numérico de seis dígitos.
- Código válido por 10 minutos.
- Código de uso único.
- Reenvio permitido após 60 segundos.
- Limitação de tentativas de envio e validação.
- Sessão persistente entre acessos.
- Renovação automática da sessão quando aplicável.
- Possibilidade de encerrar a sessão.
- Redirecionamento para autenticação quando a sessão não for mais válida.

Os parâmetros deverão ser configurados utilizando os recursos disponíveis no Supabase Auth.

### 5.4. Interface de autenticação

A tela inicial deverá apresentar apenas:

- Nome ou logotipo da aplicação.
- Breve descrição da finalidade do produto.
- Campo de e-mail.
- Botão para envio do código.

A tela de validação deverá apresentar:

- E-mail informado.
- Campo para o código.
- Opção de corrigir o e-mail.
- Opção de reenviar o código.
- Feedback de carregamento e erros.

Deverá ser possível colar o código completo de uma única vez.

## 6. Gerenciamento de atividades

### 6.1. Criação

O usuário deverá poder criar uma atividade informando seu nome. No mesmo fluxo, poderá informar uma meta semanal opcional, em horas e minutos.

A meta:

- Pertence à atividade e vale em todas as semanas.
- É omitida quando o valor é zero.
- Tem mínimo de 1 minuto e máximo de 168 horas.
- Pode ser alterada ou removida depois, sem renomear a atividade.
- Não é obrigatória e não gera streak, ranking ou notificação.

Ao criar uma atividade:

- Um identificador único deverá ser gerado.
- A atividade deverá ser associada ao usuário autenticado.
- Um registro para a semana atual deverá ser criado.
- O tempo acumulado inicial deverá ser zero.
- A atividade deverá aparecer imediatamente na tela principal.

### 6.2. Edição

O usuário deverá poder renomear uma atividade.

A alteração deverá refletir em todos os registros históricos associados à atividade.

Os registros deverão referenciar o identificador da atividade, e não seu nome.

### 6.3. Arquivamento

O usuário deverá poder arquivar atividades que não deseja mais utilizar.

Uma atividade arquivada:

- Não deverá aparecer na lista de cronômetros ativos.
- Não deverá receber novos registros semanais automaticamente.
- Deverá preservar todos os registros históricos.
- Deverá continuar disponível nos filtros do histórico.
- Poderá ser reativada posteriormente.

Caso a atividade esteja em execução, sua sessão deverá ser encerrada antes do arquivamento.

### 6.4. Reativação

Ao reativar uma atividade:

- Ela deverá voltar à lista de cronômetros ativos.
- Seu registro da semana atual deverá ser recuperado, caso exista.
- Caso não exista, um novo registro semanal deverá ser criado.
- Seu histórico deverá permanecer intacto.

### 6.5. Validação de nomes

- O nome não poderá ser vazio.
- Espaços desnecessários no início e no fim deverão ser removidos.
- Nomes duplicados para um mesmo usuário deverão ser evitados.
- A comparação para identificação de duplicidades deverá desconsiderar diferenças entre maiúsculas e minúsculas.

## 7. Cronômetros

### 7.1. Comportamento geral

Cada atividade ativa deverá possuir um cronômetro associado à semana atual.

Enquanto a atividade estiver em execução, o cronômetro em destaque e a barra de execução apresentam o total da semana no formato:

`HH:MM:SS`

A quantidade de horas não deverá estar limitada a 24.

Totais parados, na lista e no histórico, usam formato compacto, como `4h 20m`. Abaixo de um minuto, exibir os segundos. Zero aparece como `0m`. A correção manual continua pedindo horas, minutos e segundos.

### 7.2. Estados

Uma atividade poderá apresentar os seguintes estados:

| Estado | Descrição |
|---|---|
| Não iniciada | Nenhum tempo registrado na semana. |
| Em execução | Existe uma sessão aberta. |
| Pausada | Existe tempo acumulado, mas nenhuma sessão aberta. |
| Arquivada | Atividade indisponível para novas sessões. |

### 7.3. Iniciar

Ao iniciar um cronômetro:

- Uma sessão deverá ser criada.
- O horário de início deverá ser persistido.
- O cronômetro deverá começar a contabilizar o tempo.
- O estado deverá ser sincronizado entre os dispositivos.

### 7.4. Pausar

Ao pausar um cronômetro:

- A sessão atual deverá ser encerrada.
- O horário de término deverá ser persistido.
- Se o usuário tiver esquecido de pausar, poderá encerrar a sessão aberta em um instante passado. Esse término não pode ser anterior ao início da sessão e não gera um ajuste de tempo.
- A duração deverá ser contabilizada no registro semanal.
- O tempo acumulado deverá permanecer disponível.

### 7.5. Retomar

Ao retomar um cronômetro:

- Uma nova sessão deverá ser criada.
- A contagem deverá continuar a partir do tempo acumulado anteriormente.
- Nenhuma informação das sessões anteriores deverá ser perdida.

### 7.6. Concorrência

Apenas um cronômetro poderá estar em execução simultaneamente por usuário.

Caso o usuário tente iniciar outra atividade enquanto uma atividade estiver em execução:

- A atividade anterior deverá ser pausada.
- A nova atividade deverá ser iniciada.
- A operação deverá ser atômica.

Essa restrição deverá ser garantida pelo backend e pelo banco de dados, não apenas pela interface.

### 7.7. Persistência da contagem

A contagem deverá continuar corretamente quando:

- A aplicação for fechada.
- O navegador for fechado.
- A tela do dispositivo for bloqueada.
- O dispositivo entrar em suspensão.
- O usuário acessar a aplicação por outro dispositivo.
- O dispositivo perder temporariamente a conexão com a internet após iniciar uma sessão.

A contagem não deverá depender da execução contínua de JavaScript em segundo plano.

O tempo exibido deverá ser calculado a partir dos timestamps persistidos.

### 7.8. Cálculo do tempo

O tempo acumulado deverá considerar:

`Tempo exibido = tempo consolidado + duração da sessão aberta`

Quando não houver uma sessão aberta:

`Tempo exibido = tempo consolidado`

O frontend poderá atualizar a representação visual a cada segundo, mas não deverá enviar atualizações ao backend a cada segundo.

### 7.9. Correção manual

O usuário deverá poder corrigir o tempo acumulado de uma atividade.

A correção deverá:

- Permitir adicionar ou subtrair tempo.
- Impedir que o total se torne negativo.
- Ser persistida no banco de dados.
- Ser sincronizada entre dispositivos.
- Preservar as sessões originais.

A correção deverá ser registrada separadamente das sessões, evitando a fabricação ou alteração silenciosa de intervalos de execução.

## 8. Ciclo semanal

### 8.1. Definição de semana

A semana deverá:

- Começar no domingo, às 00:00:00.
- Terminar no sábado, imediatamente antes da meia-noite.
- Utilizar o fuso horário `America/Sao_Paulo`.

O início da semana deverá ser inclusivo e o início da semana seguinte deverá ser exclusivo.

### 8.2. Identificação

A aplicação deverá identificar automaticamente a semana atual.

Cada semana deverá possuir:

- Data de início.
- Data de término.
- Número da semana.
- Ano correspondente.

A data de início da semana deverá ser utilizada como identificador canônico.

O número da semana e o ano deverão ser derivados utilizando uma convenção consistente com semanas iniciadas no domingo.

Não deverá ser utilizada diretamente a numeração ISO 8601, pois ela considera semanas iniciadas na segunda-feira.

### 8.3. Transição de ano

Para evitar ambiguidades, o ano de uma semana será determinado pelo ano civil de sua data de início.

A primeira semana de cada ano será aquela iniciada no primeiro domingo daquele ano.

Uma semana iniciada em dezembro e terminada em janeiro continuará pertencendo ao ano anterior.

A interface deverá exibir o intervalo de datas junto ao número da semana.

### 8.4. Renovação semanal

Todo domingo, às 00:00:00, no horário de Brasília, deverá ocorrer a renovação dos registros semanais.

O processo deverá:

1. Identificar a nova semana.
2. Identificar as atividades ativas.
3. Consolidar os registros da semana anterior.
4. Criar um novo registro semanal para cada atividade ativa.
5. Inicializar os novos registros com tempo zero.
6. Preservar integralmente os registros anteriores.

A atividade em si não deverá ser recriada.

### 8.5. Sessões durante a transição semanal

Caso uma atividade esteja em execução durante a mudança de semana, o tempo deverá ser distribuído corretamente.

Exemplo:

- Início: sábado, às 23:50.
- Término: domingo, às 00:20.

Resultado:

| Semana | Tempo registrado |
|---|---|
| Semana anterior | 00:10:00 |
| Semana atual | 00:20:00 |

A transição não deverá interromper a experiência do usuário.

A sessão poderá ser dividida logicamente na fronteira semanal, preservando a continuidade do cronômetro.

### 8.6. Idempotência

O processo de renovação semanal deverá ser idempotente.

Executar o processo múltiplas vezes para uma mesma semana não deverá:

- Criar registros duplicados.
- Duplicar tempo acumulado.
- Apagar registros existentes.
- Reinicializar registros que já possuem tempo acumulado.

### 8.7. Recuperação de falhas

A aplicação não deverá depender exclusivamente do cron job.

Ao carregar a tela principal ou executar operações sobre cronômetros, o backend deverá verificar se os registros necessários para a semana atual existem.

Caso estejam ausentes, deverão ser criados de forma idempotente.

O cron job será um mecanismo de automação, não a única garantia de consistência.

A correção temporal dos registros não deverá depender do instante exato em que o cron job foi executado.

## 9. Histórico

### 9.1. Consulta

O usuário deverá poder consultar os registros de semanas anteriores.

A tela deverá permitir selecionar:

- Ano.
- Semana.
- Atividade.

### 9.2. Seleção de ano

O seletor deverá disponibilizar os anos de 2026 a 2060, inclusive.

O ano atual deverá ser selecionado automaticamente ao acessar a tela.

### 9.3. Seleção de semana

O seletor deverá apresentar as semanas válidas do ano selecionado.

Cada opção deverá apresentar:

- Número da semana.
- Intervalo de datas correspondente.

Exemplo:

`Semana 05 — 01 a 07 de fevereiro de 2026`

O sistema deverá considerar que diferentes anos podem possuir quantidades distintas de semanas.

### 9.4. Filtro por atividade

O usuário deverá poder:

- Visualizar todas as atividades.
- Selecionar uma atividade específica.
- Consultar atividades arquivadas.

Os filtros deverão utilizar os identificadores das atividades.

### 9.5. Informações exibidas

Para o período selecionado, deverão ser apresentados:

- Tempo total acumulado.
- Nome de cada atividade.
- Tempo acumulado por atividade.
- Intervalo de datas da semana selecionada.

Exemplo:

| Atividade | Tempo acumulado |
|---|---|
| Leitura | 05:30:00 |
| Estudos | 03:15:00 |
| System Design | 02:45:00 |
| Projetos | 01:20:00 |
| **Total** | **12:50:00** |

### 9.6. Edição de registros históricos

O usuário deverá poder corrigir manualmente registros de semanas anteriores.

A edição deverá utilizar o mesmo mecanismo de ajustes manuais aplicado à semana atual.

### 9.7. Estados vazios

Caso não existam registros para o período selecionado, a interface deverá apresentar uma mensagem simples e informativa.

Semanas futuras não deverão gerar registros apenas por serem consultadas.

## 10. Sincronização entre dispositivos

### 10.1. Objetivo

Permitir que o usuário utilize a aplicação em diferentes dispositivos sem perder informações ou precisar transferir dados manualmente.

### 10.2. Dispositivos suportados

- Smartphones.
- Tablets.
- Computadores.
- Navegadores compatíveis com a aplicação.

### 10.3. Comportamento esperado

Exemplo:

1. O usuário inicia o cronômetro de leitura no iPhone.
2. Bloqueia o iPhone.
3. Abre a aplicação no computador.
4. Visualiza o mesmo cronômetro em execução.
5. Pausa o cronômetro no computador.
6. O iPhone recebe o estado atualizado quando estiver conectado.

### 10.4. Estratégia

Utilizar o Supabase como fonte de verdade dos dados.

O Supabase Realtime poderá ser utilizado para propagar alterações relevantes entre dispositivos.

Deverão ser sincronizados eventos como:

- Criação de atividade.
- Renomeação.
- Arquivamento.
- Reativação.
- Início de sessão.
- Pausa de sessão.
- Correção manual.
- Alteração de registro semanal.

Não deverá existir sincronização do cronômetro a cada segundo.

### 10.5. Reconciliação

A aplicação deverá consultar novamente o estado persistido quando:

- For aberta.
- Recuperar a conexão com a internet.
- Retornar ao primeiro plano.
- Recuperar uma conexão Realtime interrompida.

O Realtime deverá ser tratado como mecanismo de propagação de alterações, não como garantia exclusiva de consistência.

### 10.6. Concorrência entre dispositivos

Operações concorrentes deverão ser tratadas pelo backend e pelo banco de dados.

Exemplos:

- Dois dispositivos tentando iniciar atividades diferentes.
- Dois dispositivos tentando pausar a mesma atividade.
- Um dispositivo tentando editar uma atividade arquivada por outro.

As operações deverão evitar estados inconsistentes, sessões duplicadas e perda de tempo registrado.

## 11. Progressive Web App

A aplicação deverá ser instalável como PWA.

### 11.1. Requisitos

- Web App Manifest.
- Service Worker.
- Ícones apropriados.
- Nome da aplicação.
- Modo de exibição standalone.
- Suporte a HTTPS.
- Layout responsivo.
- Compatibilidade com instalação na tela inicial do iOS.

### 11.2. Comportamento offline

O MVP não exigirá suporte completo a operações offline.

A aplicação poderá armazenar em cache os recursos necessários para carregar sua interface.

Uma sessão iniciada antes da perda de conexão deverá continuar contabilizando tempo corretamente.

Operações que dependam de persistência remota, como iniciar, pausar ou editar registros, deverão exigir conexão no MVP.

Caso não exista conexão:

- A interface deverá informar o estado offline.
- A aplicação não deverá indicar falsamente que uma operação foi salva.
- O último estado conhecido poderá ser apresentado com indicação de que pode estar desatualizado.

Após a reconexão, a aplicação deverá recuperar o estado atualizado.

## 12. Estrutura de navegação

A aplicação deverá possuir três áreas principais:

1. Cronômetros.
2. Histórico.
3. Configurações.

### 12.1. Cronômetros

Tela principal e destino padrão após autenticação.

Deverá apresentar:

- Semana atual.
- Intervalo de datas.
- Cronômetro selecionado.
- Nome da atividade selecionada.
- Tempo acumulado.
- Ação de iniciar, pausar ou retomar.
- Lista de atividades ativas.
- Tempo acumulado de cada atividade.
- Indicação da atividade em execução.
- Ação para criar uma nova atividade.

Selecionar uma atividade não deverá iniciar automaticamente seu cronômetro.

### 12.2. Histórico

Deverá apresentar:

- Seletor de ano.
- Seletor de semana.
- Filtro por atividade.
- Intervalo de datas selecionado.
- Tempo total acumulado.
- Lista ou tabela de atividades.
- Tempo acumulado por atividade.
- Acesso à correção manual.

### 12.3. Configurações

Deverá apresentar:

- Gerenciamento de atividades.
- Atividades arquivadas.
- Preferências de aparência.
- Informações da conta.
- Informações sobre a aplicação.
- Ação para encerrar a sessão.

## 13. Wireframes e diretrizes de interface

### 13.1. Conceito visual

A interface deverá ser moderna, minimalista e funcional.

O tempo deverá ser o elemento visual de maior destaque.

A aplicação deverá evitar excesso de componentes, informações, cores, bordas e elementos decorativos.

### 13.2. Mobile

A experiência mobile deverá ser priorizada.

A tela principal deverá possuir:

- Cabeçalho com a semana atual.
- Cronômetro em destaque.
- Controles de execução.
- Lista de atividades.
- Botão para criação de atividade.
- Navegação inferior.

A navegação inferior deverá conter:

- Cronômetros.
- Histórico.
- Configurações.

As ações principais deverão ser acessíveis com uma única mão.

### 13.3. Desktop

A versão desktop deverá aproveitar o espaço horizontal disponível.

A tela principal deverá possuir:

- Barra lateral de navegação.
- Cronômetro em destaque na área central.
- Lista de atividades ao lado do cronômetro.
- Identificação da semana atual.

A tela de histórico deverá utilizar uma tabela simples e legível.

A interface não deverá ocupar toda a largura disponível desnecessariamente em monitores grandes.

### 13.4. Criação de atividade

A criação de uma atividade deverá ocorrer por meio de modal ou componente equivalente.

Deverá apresentar:

- Título.
- Campo para o nome.
- Meta semanal opcional, em horas e minutos.
- Botão de criação.
- Botão de cancelamento.

Não deverão existir outros campos. Cor, ícone e descrição ficam de fora. A renomeação pede apenas o nome.

No celular, o diálogo sobe da base da tela. A correção de tempo mostra o valor atual e o resultante, um controle para somar ou subtrair, e horas, minutos e segundos na mesma fileira.

### 13.5. Design system

#### Cores

Paleta inicial proposta:

| Token | Light mode | Dark mode |
|---|---|---|
| Background | #F2F2F7 | #000000 |
| Surface | #FFFFFF | #1C1C1E |
| Text primary | #000000 | #FFFFFF |
| Text secondary | rgba(60, 60, 67, 0.6) | rgba(235, 235, 245, 0.6) |
| Separator | rgba(60, 60, 67, 0.29) | rgba(84, 84, 88, 0.65) |
| Accent | #6355A5 | #A99AF5 |
| Error | #DC2626 | #F87171 |

Utilizar uma única cor de destaque predominante.

As cores deverão ser definidas por tokens semânticos, evitando valores espalhados pelos componentes.

#### Tipografia

- Fonte do sistema. No iPhone, San Francisco, via `system-ui`.
- Título grande de navegação e barra de abas no padrão do iOS.
- Uso principal no Chrome do iPhone. Campos de formulário com pelo menos 16 px.
- Números do cronômetro com dígitos tabulares.
- Hierarquia tipográfica reduzida.
- Títulos discretos.
- Alto contraste e legibilidade.

#### Espaçamento

Utilizar uma escala consistente baseada em múltiplos de 4 pixels.

Valores preferenciais:

- 4 px.
- 8 px.
- 12 px.
- 16 px.
- 24 px.
- 32 px.
- 48 px.

#### Componentes

- Botões.
- Campos de texto.
- Campo OTP.
- Selects.
- Modais.
- Cards.
- Listas.
- Tabelas.
- Menus contextuais.
- Navegação inferior.
- Barra lateral.
- Feedback de carregamento.
- Mensagens de erro.
- Estados vazios.

#### Iconografia

Utilizar Lucide Icons ou biblioteca equivalente.

Os ícones deverão possuir estilo consistente e finalidade funcional.

### 13.6. Animações

As animações deverão ser discretas e funcionais.

Exemplos:

- Transição entre estados do cronômetro.
- Abertura e fechamento de modais.
- Feedback de interação com botões.
- Entrada e saída de atividades da lista.
- Transição entre telas.

As animações não deverão atrasar interações.

A preferência `prefers-reduced-motion` deverá ser respeitada.

### 13.7. Acessibilidade

- Contraste adequado.
- Navegação por teclado.
- Estados de foco visíveis.
- Labels acessíveis.
- Áreas de toque adequadas.
- Feedback que não dependa exclusivamente de cores.
- Compatibilidade com leitores de tela.
- Respeito às preferências de movimento reduzido.

### 13.8. Elementos que deverão ser evitados

- Gamificação.
- Rankings.
- Streaks.
- Metas obrigatórias. A meta semanal opcional, descrita na criação de atividades, permanece no escopo.
- Pontuações de produtividade.
- Comparações entre usuários.
- Notificações motivacionais.
- Gráficos decorativos.
- Percentuais sem finalidade prática.
- Excesso de cards.
- Gradientes desnecessários.
- Animações puramente ornamentais.

## 14. Arquitetura

### 14.1. Stack tecnológica

| Componente | Tecnologia |
|---|---|
| Frontend | Next.js |
| Linguagem | TypeScript |
| Estilização | Tailwind CSS |
| Backend | Next.js Route Handlers |
| Hospedagem | Vercel |
| Banco de dados | Supabase PostgreSQL |
| Autenticação | Supabase Auth |
| Envio de e-mails | Resend via SMTP |
| Sincronização | Supabase Realtime |
| Segurança | Row Level Security |
| Agendamento | Supabase Cron ou Vercel Cron |
| Instalação | PWA |
| Iconografia | Lucide Icons |

### 14.2. Visão geral

O cliente será responsável pela interface, interações e atualização visual dos cronômetros.

O backend será responsável pela validação e execução das operações de negócio.

O Supabase será responsável por:

- Persistência.
- Autenticação.
- Controle de acesso.
- Restrições de integridade.
- Transações.
- Propagação de alterações.

O Resend será utilizado exclusivamente para envio dos e-mails de autenticação no MVP.

### 14.3. Princípios arquiteturais

- Arquitetura monolítica modular.
- Separação entre apresentação e regras de negócio.
- Banco de dados como fonte de verdade.
- Operações idempotentes quando aplicável.
- Consistência garantida no servidor.
- Uso de transações para operações relacionadas.
- Infraestrutura mínima.
- Baixo custo operacional.
- Ausência de serviços desnecessários.

Não utilizar inicialmente:

- Microsserviços.
- Redis.
- Kafka.
- Filas externas.
- Backend hospedado separadamente.
- Kubernetes.
- Sistemas próprios de autenticação.

## 15. Modelo de dados

### 15.1. Entidades

O modelo deverá contemplar:

- Usuários.
- Atividades.
- Registros semanais.
- Sessões.
- Ajustes de tempo.

### 15.2. Users

Gerenciada pelo Supabase Auth através de `auth.users`.

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | Identificador do usuário. |
| email | TEXT | E-mail de autenticação. |
| created_at | TIMESTAMPTZ | Data de criação. |

Não deverá existir uma tabela própria de usuários sem necessidade concreta.

### 15.3. Activities

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | Identificador da atividade. |
| user_id | UUID | Proprietário da atividade. |
| name | TEXT | Nome da atividade. |
| weekly_goal_seconds | INTEGER NULL | Meta semanal opcional, em segundos. Nulo quando não houver meta. |
| created_at | TIMESTAMPTZ | Data de criação. |
| updated_at | TIMESTAMPTZ | Última atualização. |
| archived_at | TIMESTAMPTZ NULL | Data de arquivamento. |

Restrições:

- Chave primária em `id`.
- Chave estrangeira para `auth.users`.
- Nome obrigatório.
- Unicidade do nome normalizado por usuário.

Uma atividade será considerada ativa quando `archived_at` for nulo.

### 15.4. Weekly Records

Tabela: `weekly_records`

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | Identificador do registro. |
| activity_id | UUID | Atividade associada. |
| week_start | DATE | Data de início da semana. |
| created_at | TIMESTAMPTZ | Data de criação. |
| updated_at | TIMESTAMPTZ | Última atualização. |

Restrições:

- Chave primária em `id`.
- Chave estrangeira para `activities`.
- Unicidade composta por `activity_id` e `week_start`.
- A data de início deverá corresponder a um domingo.

O número da semana e o ano deverão ser derivados de `week_start`.

O tempo acumulado deverá ser calculado a partir das sessões e ajustes associados.

Inicialmente, não será necessário armazenar um campo redundante com o total acumulado. Caso exista necessidade comprovada de otimização, poderá ser introduzido posteriormente.

### 15.5. Sessions

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | Identificador da sessão. |
| weekly_record_id | UUID | Registro semanal associado. |
| user_id | UUID | Proprietário da sessão. |
| started_at | TIMESTAMPTZ | Horário de início. |
| ended_at | TIMESTAMPTZ NULL | Horário de término. |
| created_at | TIMESTAMPTZ | Data de criação. |

Restrições:

- Chave primária em `id`.
- Chave estrangeira para `weekly_records`.
- Chave estrangeira para `auth.users`.
- O proprietário deverá corresponder ao proprietário da atividade.
- O término não poderá ser anterior ao início.
- Apenas uma sessão aberta por usuário.
- Uma sessão encerrada deverá estar contida no intervalo da semana correspondente.

Uma sessão será considerada aberta quando `ended_at` for nulo.

O campo `user_id` representa uma redundância controlada para facilitar a garantia de unicidade de sessões abertas por usuário.

Sua consistência deverá ser garantida pelo banco de dados.

### 15.6. Time Adjustments

Tabela: `time_adjustments`

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | Identificador do ajuste. |
| weekly_record_id | UUID | Registro semanal associado. |
| adjustment_seconds | BIGINT | Quantidade de segundos adicionados ou removidos. |
| created_at | TIMESTAMPTZ | Data do ajuste. |

Restrições:

- Chave primária em `id`.
- Chave estrangeira para `weekly_records`.
- Ajustes poderão ser positivos ou negativos.
- O total resultante não poderá ser negativo.

### 15.7. Relacionamentos

    User
      |
      | 1:N
      v
    Activity
      |
      | 1:N
      v
    Weekly Record
      |
      +---- 1:N ----> Session
      |
      +---- 1:N ----> Time Adjustment

### 15.8. Normalização

Os nomes das atividades deverão ser armazenados exclusivamente na entidade `activities`.

Os registros históricos deverão referenciar o identificador da atividade.

Não deverão existir:

- Cópias desnecessárias dos nomes.
- Tags duplicadas.
- Registros semanais duplicados.
- Tabelas separadas para cada ano.
- Tabelas separadas para cada atividade.

### 15.9. Índices

Deverão ser considerados índices para:

- `activities.user_id`.
- `weekly_records(activity_id, week_start)`.
- `weekly_records.week_start`.
- `sessions.weekly_record_id`.
- `sessions.user_id`.
- `time_adjustments.weekly_record_id`.

Deverá existir um índice único parcial que garanta apenas uma sessão aberta por usuário.

Índices adicionais deverão ser introduzidos conforme necessidade demonstrada.

## 16. Operações de negócio

As operações deverão ser implementadas de maneira centralizada.

Operações que modificam múltiplos registros deverão utilizar transações, preferencialmente através de funções PostgreSQL chamadas pelo backend quando necessário.

### 16.1. Atividades

- Criar atividade.
- Listar atividades.
- Renomear atividade.
- Arquivar atividade.
- Reativar atividade.

### 16.2. Cronômetros

- Consultar estado atual.
- Iniciar sessão.
- Pausar sessão.
- Retomar atividade.
- Alternar atividade em execução.
- Consultar tempo acumulado.
- Corrigir tempo acumulado.

### 16.3. Registros semanais

- Identificar semana atual.
- Criar registros ausentes.
- Processar transição semanal.
- Consolidar sessões que atravessam semanas.
- Consultar registros históricos.
- Filtrar registros por atividade.

### 16.4. Contratos de API

Estrutura inicial proposta:

| Método | Endpoint | Finalidade |
|---|---|---|
| GET | /api/activities | Listar atividades. |
| POST | /api/activities | Criar atividade. |
| PATCH | /api/activities/:id | Renomear atividade ou alterar a meta semanal. |
| POST | /api/activities/:id/archive | Arquivar atividade. |
| POST | /api/activities/:id/restore | Reativar atividade. |
| GET | /api/timers/current | Consultar cronômetros atuais. |
| POST | /api/timers/:id/start | Iniciar ou retomar atividade. |
| POST | /api/timers/:id/pause | Pausar agora ou encerrar a sessão aberta em um instante passado. |
| GET | /api/history | Consultar histórico. |
| POST | /api/records/:id/adjustments | Corrigir tempo acumulado. |

O fluxo de autenticação deverá utilizar os recursos do Supabase Auth.

Os endpoints poderão ser refinados durante a implementação, preservando as regras de negócio estabelecidas.

## 17. Cron job

### 17.1. Agendamento

A renovação semanal deverá ser agendada para domingo, às 00:00, no horário de Brasília.

Caso o agendador utilize UTC, a expressão cron correspondente ao fuso atual será:

`0 3 * * 0`

O tratamento de datas deverá continuar utilizando `America/Sao_Paulo`, evitando dependência permanente de um offset fixo.

### 17.2. Responsabilidades

- Identificar a semana atual.
- Consolidar sessões abertas que atravessaram fronteiras semanais.
- Criar registros semanais ausentes.
- Preservar registros existentes.
- Registrar falhas de execução.

### 17.3. Estratégia de implementação

Poderá ser utilizado:

- Supabase Cron, executando uma função PostgreSQL.
- Vercel Cron, invocando um endpoint protegido.

A preferência inicial será pelo Supabase Cron, pois a operação envolve principalmente manipulação transacional de dados.

A decisão definitiva deverá considerar os recursos e limites disponíveis nos planos utilizados.

### 17.4. Garantias

O processo deverá:

- Ser idempotente.
- Suportar reexecução.
- Suportar execução atrasada.
- Evitar duplicação de sessões.
- Evitar duplicação de registros.
- Preservar tempo acumulado.
- Recuperar semanas não processadas.

Não deverá existir dependência de execução precisamente à meia-noite para garantir a integridade dos dados.

## 18. Segurança

### 18.1. Autenticação

Utilizar Supabase Auth.

Não implementar armazenamento próprio de senhas, códigos OTP ou tokens de autenticação.

### 18.2. Autorização

Todas as operações deverão validar a identidade do usuário autenticado.

Um usuário não poderá acessar, modificar ou excluir dados pertencentes a outro usuário.

### 18.3. Row Level Security

Todas as tabelas com dados de usuários deverão possuir políticas RLS.

As políticas deverão garantir que:

- Usuários consultem apenas suas atividades.
- Usuários modifiquem apenas suas atividades.
- Usuários consultem apenas registros semanais associados às suas atividades.
- Usuários acessem apenas suas sessões e ajustes.

A autorização não deverá depender exclusivamente do frontend.

### 18.4. Operações privilegiadas

Operações administrativas e cron jobs deverão utilizar credenciais apropriadas.

Credenciais privilegiadas não deverão ser expostas ao cliente.

Funções PostgreSQL privilegiadas deverão validar explicitamente permissões, restringir sua execução e utilizar configurações seguras de `search_path`.

### 18.5. Variáveis de ambiente

Exemplos:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`, somente se necessário no servidor.
- `CRON_SECRET`, caso seja utilizado Vercel Cron.

As credenciais SMTP do Resend deverão ser configuradas no Supabase Auth.

Nenhuma credencial secreta deverá ser armazenada no repositório.

### 18.6. Proteção contra abuso

- Rate limiting para autenticação.
- Limitação de tentativas de OTP.
- Validação de entradas.
- Proteção dos endpoints.
- Prevenção de acesso não autorizado.
- Configuração adequada de cookies e sessões.
- HTTPS obrigatório.

## 19. Requisitos não funcionais

### 19.1. Confiabilidade

- Não perder tempo registrado.
- Não duplicar sessões.
- Não duplicar registros semanais.
- Não depender de execução contínua no navegador.
- Recuperar corretamente estados após falhas.

### 19.2. Performance

- Carregamento rápido da tela principal.
- Interações responsivas.
- Atualização visual local do cronômetro.
- Quantidade reduzida de requisições.
- Ausência de polling a cada segundo.
- Consultas adequadamente indexadas.

### 19.3. Usabilidade

- Iniciar ou pausar uma atividade com um único toque quando selecionada.
- Criar uma atividade com poucas interações.
- Consultar o histórico sem navegação complexa.
- Apresentar feedback claro para operações.
- Evitar confirmações desnecessárias.
- Solicitar confirmação em operações potencialmente destrutivas.

### 19.4. Manutenibilidade

- Código organizado por responsabilidade.
- Componentes reutilizáveis.
- TypeScript em modo strict.
- Regras de negócio centralizadas.
- Migrations versionadas.
- Testes automatizados.
- Configurações documentadas.
- Dependências reduzidas.

### 19.5. Custos

A aplicação deverá buscar operar dentro dos planos gratuitos disponíveis para:

- Vercel.
- Supabase.
- Resend.

Não deverão ser introduzidos serviços pagos sem necessidade concreta.

Os limites dos planos deverão ser verificados durante a implementação.

## 20. Estratégia de testes

### 20.1. Testes unitários

Priorizar testes para:

- Cálculo de duração.
- Identificação da semana atual.
- Numeração de semanas.
- Transições de ano.
- Transições de semana.
- Normalização de nomes.
- Validação de ajustes manuais.
- Cálculo de tempo acumulado.

### 20.2. Testes de integração

Priorizar testes para:

- Criação de atividades.
- Criação de registros semanais.
- Início e pausa de sessões.
- Retomada de atividades.
- Alternância entre atividades.
- Restrições de unicidade.
- Transações.
- Políticas RLS.
- Idempotência do cron job.
- Recuperação de registros ausentes.
- Arquivamento e reativação.

### 20.3. Testes de concorrência

Validar cenários como:

- Dois dispositivos iniciando atividades simultaneamente.
- Dois dispositivos pausando a mesma atividade.
- Requisições duplicadas.
- Cron job executando simultaneamente com início ou pausa.
- Cron job executado múltiplas vezes.
- Arquivamento concorrente com início de sessão.
- Ajustes manuais concorrentes.

### 20.4. Testes end-to-end

Validar os principais fluxos:

1. Autenticação.
2. Criação de atividade.
3. Início de cronômetro.
4. Pausa.
5. Retomada.
6. Consulta do histórico.
7. Correção manual.
8. Arquivamento.
9. Reativação.
10. Encerramento da sessão de autenticação.

### 20.5. Casos de borda

| Cenário | Resultado esperado |
|---|---|
| Aplicação fechada durante execução | Tempo preservado. |
| Dispositivo bloqueado | Contagem preservada. |
| Troca de dispositivo | Mesmo estado recuperado. |
| Sessão atravessa domingo | Tempo distribuído corretamente. |
| Sessão atravessa múltiplas semanas | Tempo distribuído em todas as semanas correspondentes. |
| Semana atravessa mudança de ano | Registro associado ao ano correto. |
| Cron job não executado | Registros recuperados posteriormente. |
| Cron job executado duas vezes | Nenhuma duplicação. |
| Duplo clique em iniciar | Nenhuma sessão duplicada. |
| Duplo clique em pausar | Nenhuma contabilização duplicada. |
| Perda de conexão | Nenhuma confirmação falsa de persistência. |
| Renomeação de atividade | Histórico atualizado. |
| Arquivamento | Histórico preservado. |
| Reativação na mesma semana | Registro existente reutilizado. |
| Ajuste resulta em tempo negativo | Operação rejeitada. |
| Acesso a dados de outro usuário | Operação rejeitada. |

### 20.6. Invariantes do sistema

As seguintes propriedades deverão permanecer verdadeiras independentemente da ordem das operações:

- Um usuário possui no máximo uma sessão aberta.
- Uma atividade possui no máximo um registro por semana.
- Nenhuma sessão possui duração negativa.
- Nenhum registro possui tempo acumulado negativo.
- Nenhum usuário acessa registros de outro usuário.
- Uma renovação semanal não elimina tempo registrado.
- Uma atividade arquivada preserva seu histórico.
- Reexecutar a renovação semanal não altera indevidamente os totais.

Essas invariantes poderão ser utilizadas como base para property-based testing.

## 21. Observabilidade

O MVP deverá possuir mecanismos básicos para identificar falhas.

Registrar:

- Falhas em operações de negócio.
- Falhas de autenticação relevantes.
- Falhas de execução do cron job.
- Violações de restrições.
- Erros inesperados de sincronização.

Os logs não deverão conter:

- Códigos OTP.
- Tokens de autenticação.
- Credenciais.
- Informações pessoais desnecessárias.

Não será necessário introduzir uma plataforma externa de observabilidade inicialmente.

## 22. Fora do escopo do MVP

Não implementar inicialmente:

- Pomodoro.
- Contagem regressiva.
- Metas obrigatórias, streaks e cobrança de produtividade. A meta semanal opcional está no escopo.
- Gamificação.
- Rankings.
- Streaks.
- Rede social.
- Compartilhamento de atividades.
- Grupos.
- Notificações push.
- Lembretes.
- Integração com calendários.
- Integração com Apple Health.
- Inteligência artificial.
- Recomendações de produtividade.
- Relatórios analíticos avançados.
- Exportação automática para planilhas.
- Importação do histórico existente.
- Operações completas offline.
- Aplicativos nativos para iOS ou Android.

Novas funcionalidades deverão ser consideradas somente após a validação do MVP.

## 23. Plano de implementação

### Fase 1 — Interface

Construir a interface utilizando Next.js e dados mockados.

Entregáveis:

- Design system.
- Layout responsivo.
- Tela de autenticação.
- Tela de validação OTP.
- Tela de cronômetros.
- Tela de histórico.
- Tela de configurações.
- Modal de criação de atividade.
- Estados vazios.
- Estados de carregamento.
- Modos claro e escuro.

Nesta fase, não integrar serviços externos.

O objetivo é validar a experiência de utilização antes de implementar a infraestrutura.

### Fase 2 — Persistência e autenticação

- Configurar Supabase.
- Criar migrations.
- Implementar modelo de dados.
- Configurar políticas RLS.
- Integrar Supabase Auth.
- Configurar Resend via SMTP.
- Implementar gerenciamento de atividades.

### Fase 3 — Cronômetros

- Implementar sessões.
- Implementar início, pausa e retomada.
- Implementar cálculo de tempo.
- Garantir unicidade de sessões abertas.
- Implementar correções manuais.
- Tratar concorrência entre dispositivos.

### Fase 4 — Histórico e ciclo semanal

- Implementar registros semanais.
- Implementar filtros.
- Implementar histórico.
- Implementar renovação semanal.
- Implementar cron job.
- Implementar recuperação de falhas.
- Tratar sessões que atravessam semanas.

### Fase 5 — Sincronização e PWA

- Integrar Supabase Realtime.
- Implementar reconciliação de estado.
- Implementar Web App Manifest.
- Implementar Service Worker.
- Validar instalação no iOS.
- Validar utilização em desktop e mobile.

### Fase 6 — Validação

- Executar testes automatizados.
- Validar casos de borda.
- Validar segurança.
- Realizar deploy na Vercel.
- Testar em dispositivos reais.
- Corrigir problemas identificados.

## 24. Critérios de aceitação do MVP

O MVP será considerado funcional quando o usuário conseguir:

- Criar uma conta utilizando apenas seu e-mail.
- Autenticar-se utilizando um código.
- Criar diferentes atividades.
- Iniciar, pausar e retomar atividades.
- Fechar a aplicação sem perder a contagem.
- Retomar o controle por outro dispositivo.
- Consultar o tempo acumulado na semana.
- Consultar semanas anteriores.
- Filtrar o histórico por atividade.
- Corrigir registros manualmente.
- Arquivar e reativar atividades.
- Atravessar uma mudança de semana sem perder informações.
- Instalar a aplicação como PWA.
- Utilizar a aplicação em mobile e desktop.

## 25. Validação do experimento

Após algumas semanas de utilização, avaliar qualitativamente:

- A aplicação é mais prática que o cronômetro do iOS combinado com a planilha?
- O esforço manual foi reduzido?
- A sincronização é confiável?
- A contagem é confiável?
- Consultar registros anteriores ficou mais simples?
- Retomar atividades ficou mais simples?
- A aplicação introduziu alguma complexidade desnecessária?
- Existe algum motivo concreto para retornar ao método anterior?

O sucesso do produto não será medido pelo aumento da quantidade de horas registradas.

O objetivo é reduzir o atrito de registrar e consultar informações, não maximizar uma métrica de produtividade.

## 26. Diretrizes para implementação assistida por IA

Ao implementar este projeto:

- Respeitar o escopo do MVP.
- Utilizar os wireframes como referência visual.
- Priorizar simplicidade e usabilidade.
- Não adicionar funcionalidades sem solicitação.
- Não introduzir abstrações prematuras.
- Não adicionar dependências sem justificativa.
- Não alterar regras de negócio silenciosamente.
- Não comprometer a integridade dos dados em favor de conveniência.
- Não implementar autenticação própria.
- Não depender de timers JavaScript para persistência.
- Garantir consistência no backend e no banco de dados.
- Priorizar testes para invariantes e casos de borda.
- Documentar decisões arquiteturais relevantes.
- Apresentar ambiguidades antes de implementar decisões irreversíveis.

Em caso de conflito entre estética e usabilidade, priorizar usabilidade.

Em caso de conflito entre conveniência de implementação e integridade dos dados, priorizar integridade.

Em caso de dúvida sobre adicionar uma funcionalidade, preservar o escopo atual.

## 27. Decisões pendentes de validação técnica

- Verificar os limites atuais dos planos gratuitos da Vercel, Supabase e Resend.
- Confirmar os parâmetros configuráveis do Supabase Auth para OTP.
- Confirmar a estratégia definitiva de agendamento.
- Validar o comportamento da PWA no iOS.
- Refinar os contratos de API durante a implementação.
- Validar as estratégias de concorrência e transações.
- Confirmar o nome definitivo da aplicação.

## 28. Decisões validadas no protótipo

Em dezembro de 2026, o protótipo funcional foi usado como referência de interface no iPhone. As decisões abaixo passam a valer para o produto.

- O número em destaque é o total semanal da atividade selecionada. O controle principal inicia ou pausa essa atividade.
- Segundos aparecem só enquanto o cronômetro corre. O restante da interface usa horas e minutos.
- A meta semanal é opcional, fica na atividade e mostra quanto falta. Não há gamificação.
- O cabeçalho informa quando a semana reinicia.
- Uma sessão esquecida pode ser encerrada no passado, sem transformar isso em ajuste manual.
- Uma semana sem registros não exibe o total zero.
- A linguagem visual segue as listas agrupadas do iOS, porque o uso previsto é o Chrome no iPhone.
- Ficam de fora, até nova validação: cor por atividade, faixa de dias da semana e gráfico comparando semanas. Um ajuste manual não tem dia, então uma faixa diária deixaria de bater com o total.

