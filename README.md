# Foco Semanal (time-tracker)

Protótipo funcional de time tracker semanal — HTML, CSS e JavaScript (módulos ES), persistência em `localStorage`.

## Rodar

Requer servidor HTTP estático (módulos ES):

```bash
cd time-tracker
python3 -m http.server 8766
```

Abra `http://127.0.0.1:8766/`.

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

- Dados: `foco-semanal:v1`
- Tema (espelho rápido): `time-tracker-theme`
- Semana: domingo 00:00 em `America/Sao_Paulo`

## Limitações

- Relógio do dispositivo (ou simulado em `?dev=1`)
- `localStorage` por navegador e origem; exporte JSON com frequência
- Sem sincronização entre abas garantida (evento `storage` atualiza leitura)