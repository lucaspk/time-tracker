# Focus (time-tracker)

Time tracker semanal em HTML, CSS e JavaScript (módulos ES). O uso normal entra com Google e sincroniza no Firebase. O `localStorage` continua como cache local.

## Rodar

Requer servidor HTTP estático (módulos ES):

```bash
cd time-tracker
python3 -m http.server 8766
```

Abra `http://localhost:8766/`. O login com Google precisa desse host; `127.0.0.1` é outro domínio para o Firebase.

## PWA

O app é instalável. No iPhone, use o Safari: Compartilhar → Adicionar à Tela de Início. No Android ou no Chrome, use Instalar app.

O service worker guarda a interface para abrir sem rede. Login e sincronização continuam precisando de conexão. Os ícones estão em `icons/`.

## Modo simulação

Adicione `?dev=1` na URL. Usa a chave `foco-semanal:dev:v1` e painel lateral para relógio injetável e cenários de teste, sem alterar os dados normais.

## Estrutura

- `index.html` — cronômetros, histórico, configurações
- `css/` — layout e tema
- `js/app.js` — interface
- `js/weeks.js`, `js/reconcile.js`, `js/timer.js` — regras de domínio e tempo
- `js/storage.js` — persistência, exportação e importação
- `prototype.md` — especificação do protótipo

## Persistência

- Cache local: `foco-semanal:v1`
- Metadados de sincronização: `foco-semanal:cloud:v1`
- Remoto: Firestore, documento `user_states/{uid}`
- Tema (espelho rápido): `time-tracker-theme`
- Semana: domingo 00:00 em `America/Sao_Paulo`

O login aceita só a conta Google autorizada. As regras em `firestore.rules` precisam estar publicadas no console.

Para o login funcionar em `http://localhost:8766`, autorize `localhost` temporariamente. No GitHub Pages, o domínio necessário é `lucaspk.github.io`.

## Comportamento atual

- Semana de domingo a sábado, em `America/Sao_Paulo`, com aviso de quando reinicia.
- O destaque mostra o total da semana da atividade selecionada. Segundos só aparecem com o cronômetro correndo; o restante usa `4h 20m`.
- Meta semanal opcional na criação e no menu da atividade, com barra e quanto falta.
- “Parei há…” encerra a sessão aberta no passado.
- Histórico sem o total quando a semana não tem registros.
- Visual de listas agrupadas do iOS, para Chrome no iPhone.

A especificação do protótipo está em `prototype.md`. A do produto futuro está em `especificacao.md`.

## Limitações

- Relógio do dispositivo (ou simulado em `?dev=1`)
- Sem sincronização offline: a interface abre pelo cache do PWA e pelo `localStorage`, e o envio ao Firebase espera a rede
- `?dev=1` continua isolado e não fala com o Firebase