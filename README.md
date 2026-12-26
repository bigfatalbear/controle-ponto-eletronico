# Controle de Ponto Eletrônico — POINT SECURITY

PWA simples de controle de ponto (funciona offline, dados no aparelho).

## O que faz
- Cadastro de funcionários e registro de batidas (manual ou "bater agora").
- **Horas dia a dia** e **total geral do mês**.
- **Desconto de almoço 11:30–13:30** automático: desconta só a parte do almoço que cai dentro do período trabalhado. Se bater saída/entrada no almoço, não desconta dobrado.
- **Faltas**: dia útil (seg–sex; sábado opcional) até hoje, sem batida e sem justificativa. Botão "justificar" por dia.
- Dia com batida ímpar aparece "em aberto" e o trecho aberto não soma.

## Arquivos
- `index.html` — tela
- `ponto.js` — cálculo (puro, testável)
- `ponto.test.js` — testes: `node ponto.test.js`

Desenvolvido pela POINT SECURITY (Fabio).
