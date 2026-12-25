# Focus (time-tracker)

Cronômetro semanal em HTML, CSS e módulos JavaScript. Hospedagem estática no **GitHub Pages**, login Google no **Firebase Authentication** e documentos individuais no **Firestore**. Sem servidor próprio, build obrigatório, cron job ou Cloud Functions.

## Rodar

```bash
python3 -m http.server 8766 --bind 127.0.0.1
```

Para usar o login, abra `http://localhost:8766/` e autorize `localhost` no Firebase Authentication. No GitHub Pages, o domínio autorizado é `lucaspk.github.io`. Os caminhos dos módulos, manifest e service worker são relativos ao projeto, inclusive em `/time-tracker/`.

## Publicar as regras do Firestore

1. No Firebase Console, abra o projeto `focus-4e16c`.
2. Entre em **Firestore Database → Rules**.
3. Substitua o conteúdo pelo arquivo completo [`firestore.rules`](firestore.rules).
4. Clique em **Publish** e publique a versão atual dos arquivos no GitHub Pages.

As regras permitem somente o UID autenticado com o e-mail Google autorizado e verificado. Validam os campos de cada entidade e recusam o antigo payload em `user_states`. Não é preciso criar coleções manualmente nem configurar índices compostos para as consultas atuais.

## Persistência v2

Cada linha abaixo é uma subcoleção de `users/{uid}`. Nenhum documento contém arrays de todo o histórico.

| Coleção | Documento |
| --- | --- |
| `activities/{id}` | Nome, chave normalizada, ícone, meta padrão e arquivamento |
| `activityStatusEvents/{id}` | Histórico de ativação/arquivamento |
| `goalChanges/{id}` | Alteração de meta, instante e sequência |
| `weeklyRecords/{YYYY-MM-DD_activityId}` | Atividade, semana, meta de referência e total de sessões encerradas + ajustes |
| `sessions/{id}` | Registro semanal, início e fim; fim nulo enquanto está em execução |
| `timeAdjustments/{id}` | Correção manual de um registro semanal |
| `settings/main` | Preferências de interface |

O total visível acrescenta ao resumo apenas a duração da sessão aberta, calculada pelos timestamps. Não há gravação por segundo. As regras limitam os campos e tamanhos; o cliente também rejeita documentos acima de **32 KiB**, bem abaixo de 1 MiB.

O IndexedDB `focus-data-v2` guarda entidades individuais e a fila de envio. Cada alteração local e sua entrada na fila são gravadas na mesma transação. Envios são sequenciais, em lotes de até 100 documentos, com valores absolutos e IDs estáveis: uma tentativa repetida não soma o tempo novamente. A fila só é removida depois da confirmação do Firestore. Alterações feitas durante um envio permanecem pendentes.

O histórico lê resumos em janelas de oito semanas; sessões encerradas ficam fora do carregamento normal. Metadados das atividades e mudanças de meta/estado são carregados separadamente. Consultas maiores usam cursores de 200 documentos. Sem conexão, é possível navegar pelas janelas já carregadas; uma janela desconhecida pede conexão em vez de apresentar um histórico vazio como definitivo.

A v2 começa em uma base nova. Os caches e o documento remoto da v1 não são importados nem apagados automaticamente. Backups antigos são recusados explicitamente. Os dados atuais de desenvolvimento foram considerados descartáveis.

## Metas, nomes e semanas

- Domingo 00:00 em `America/Sao_Paulo`; o ano é o do domingo inicial, sem numeração ISO.
- Alterar/remover meta modifica a atividade e a referência da semana atual. Semanas anteriores mantêm suas metas; semanas futuras usam o novo padrão.
- Eventos de mudança de meta permitem reconstruir a referência de uma semana ainda não carregada. Alterações no mesmo milissegundo têm sequência explícita.
- IDs de atividade são permanentes. `nameKey` normaliza caixa, acentos e espaços. Atividades ativas não podem repetir essa chave; o filtro dos gráficos reúne atividades arquivadas/recriadas com a mesma chave.
- Renomear e trocar ícone reflete no histórico. Arquivar preserva registros e encerra a sessão aberta.
- Só uma atividade executa por vez. Sessões atravessando domingo são divididas sem reset destrutivo, inclusive quando o app volta ao primeiro plano.
- Correções guardam ajustes separados e impedem total negativo.

## Backup e restauração

A exportação com internet busca **todo o histórico** do Firestore com paginação, aguarda os envios locais e valida os totais contra sessões e ajustes. Offline, só exporta se uma cópia completa já foi carregada neste aparelho. Uma exportação nunca se limita silenciosamente à janela da tela.

A restauração aceita JSON v2 completo, verifica referências e totais, oferece exportação dos dados anteriores e substitui o banco local em uma transação. No uso normal exige internet para conhecer os documentos remotos que precisam ser removidos. A substituição remota usa a mesma fila retomável de lotes; se a conexão cair, o app mantém os envios restantes pendentes até concluir. Não há garantia de substituição atômica de todo um backup grande no servidor.

## PWA e iPhone

O service worker serve os arquivos estáticos diretamente do cache versionado; a instalação de uma nova versão atualiza o conjunto completo. Ao alterar esses arquivos, incremente a versão do cache em `sw.js`. O primeiro login precisa de internet; com uma sessão anterior, a reabertura mostra os dados locais sem esperar pelo Firebase ou pela rede. A sessão é verificada e os dados são sincronizados em segundo plano; uma sessão ausente ou uma conta não autorizada volta para o login. O cronômetro usa horários persistidos e não depende de execução contínua em segundo plano. O cabeçalho mostra gravação local, pendências/erros e confirmação de sincronização.

Use **Compartilhar → Adicionar à Tela de Início** no Safari. Dados ainda não sincronizados dependem do armazenamento deste aparelho; limpar os dados do site antes do envio pode removê-los. Firebase Auth, o IndexedDB do app e o cache da PWA são responsabilidades distintas.

O login Google usa `signInWithPopup` em todos os dispositivos, iniciado diretamente pelo botão de login. O redirecionamento entre GitHub Pages e `firebaseapp.com` pode perder o resultado em navegadores que bloqueiam armazenamento de terceiros; por isso não é usado como alternativa automática. Se a janela for bloqueada, permita pop-ups para o site. Não há restrição de uma única sessão autenticada; a sincronização foi projetada para uso em um dispositivo, sem resolução de edições simultâneas entre aparelhos.

## Simulação e testes

`?dev=1` usa o banco separado `focus-data-dev-v2`, sem envios ao Firestore, com cenários e relógio injetável. Ícones podem ser escolhidos ao criar ou em **⋯ → Editar atividade**.

```bash
npm ci
npm test
npm run test:rules
```

Os testes de domínio e IndexedDB rodam em Node. O teste de regras usa o Firebase CLI e Java com os emuladores locais de Firestore/Auth no projeto fictício `demo-focus`, sem acessar produção.

## Código

- `js/app.js`: interface, inicialização, navegação e eventos do ciclo da página.
- `js/model.js`: formato v2, normalização, metas históricas e validação.
- `js/timer.js`, `js/reconcile.js`, `js/weeks.js`: cronômetro e calendário.
- `js/storage.js`: entidades IndexedDB, carregamento por janela, fila e backups.
- `js/sync.js`: envio serial com confirmação por lote.
- `js/cloud.js`: autenticação, consultas e adaptação para o SDK web do Firebase.
- `js/vendor/firebase/`: SDK local, incluído no cache da PWA.
- `prototype.md` e `especificacao.md`: referências anteriores; decisões atuais desta versão estão neste README.
