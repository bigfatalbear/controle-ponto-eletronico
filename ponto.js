// Cálculo de ponto — POINT SECURITY
// Regra: almoço 11:30–13:30 descontado só da parte que cai dentro do período trabalhado.
// Se a pessoa bate saída/entrada no almoço, não há desconto dobrado.
(function (root) {
  'use strict';
  var ALMOCO_INICIO = 11 * 60 + 30; // 11:30
  var ALMOCO_FIM = 13 * 60 + 30;    // 13:30

  function minutos(hora) { // "HH:MM" -> minutos do dia
    var p = String(hora).split(':');
    return (+p[0]) * 60 + (+p[1] || 0);
  }
  function formatar(min) {
    min = Math.max(0, Math.round(min));
    var h = Math.floor(min / 60), m = min % 60;
    return h + 'h' + (m ? String(m).padStart(2, '0') : '00');
  }
  // batidas: ["07:00","17:00", ...] do mesmo dia, em qualquer ordem.
  // Pares entrada->saída. Batida ímpar no fim = dia em aberto (não soma o trecho aberto).
  function calcularDia(batidas) {
    var t = (batidas || []).map(minutos).sort(function (a, b) { return a - b; });
    var bruto = 0, desconto = 0, trechos = [];
    for (var i = 0; i + 1 < t.length; i += 2) {
      var ini = t[i], fim = t[i + 1];
      if (fim <= ini) continue;
      var sobre = Math.max(0, Math.min(fim, ALMOCO_FIM) - Math.max(ini, ALMOCO_INICIO));
      bruto += fim - ini; desconto += sobre;
      trechos.push({ entrada: ini, saida: fim, descontoAlmoco: sobre, liquido: fim - ini - sobre });
    }
    return {
      batidas: t.length,
      brutoMin: bruto,
      descontoAlmocoMin: desconto,
      liquidoMin: bruto - desconto,
      emAberto: t.length % 2 === 1,
      trechos: trechos
    };
  }
  function diasDoMes(ano, mes) { // mes 1-12 -> ["2026-12-01", ...]
    var out = [], ultimo = new Date(ano, mes, 0).getDate();
    for (var d = 1; d <= ultimo; d++) {
      out.push(ano + '-' + String(mes).padStart(2, '0') + '-' + String(d).padStart(2, '0'));
    }
    return out;
  }
  function diaSemana(dataISO) { // 0 dom .. 6 sáb, sem fuso
    var p = dataISO.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]).getDay();
  }
  // registros: { "2026-12-01": ["07:00","17:00"], ... }
  // opcoes: { ano, mes, hoje:"2026-12-26", sabadoTrabalha:false, justificadas:{"2026-12-25":true} }
  // Falta = dia útil esperado (seg–sex, +sáb se marcado), até hoje, sem nenhuma batida e sem justificativa.
  function calcularMes(registros, opcoes) {
    registros = registros || {}; opcoes = opcoes || {};
    var dias = diasDoMes(opcoes.ano, opcoes.mes).map(function (data) {
      var batidas = registros[data] || [];
      var calc = calcularDia(batidas);
      var ds = diaSemana(data);
      var esperado = ds >= 1 && ds <= 5 || (opcoes.sabadoTrabalha && ds === 6);
      var justificada = !!(opcoes.justificadas && opcoes.justificadas[data]);
      var falta = esperado && batidas.length === 0 && !justificada &&
        (!opcoes.hoje || data <= opcoes.hoje);
      return {
        data: data, diaSemana: ds, batidas: batidas.slice().sort(),
        liquidoMin: calc.liquidoMin, descontoAlmocoMin: calc.descontoAlmocoMin,
        emAberto: calc.emAberto, esperado: esperado, justificada: justificada, falta: falta
      };
    });
    var totalMin = dias.reduce(function (s, d) { return s + d.liquidoMin; }, 0);
    var faltas = dias.filter(function (d) { return d.falta; });
    return {
      dias: dias,
      totalMin: totalMin,
      totalFormatado: formatar(totalMin),
      diasTrabalhados: dias.filter(function (d) { return d.batidas.length > 0; }).length,
      faltas: faltas.length,
      datasFaltas: faltas.map(function (d) { return d.data; }),
      justificadas: dias.filter(function (d) { return d.justificada; }).length
    };
  }
  var api = { ALMOCO_INICIO: ALMOCO_INICIO, ALMOCO_FIM: ALMOCO_FIM, minutos: minutos,
    formatar: formatar, calcularDia: calcularDia, calcularMes: calcularMes, diasDoMes: diasDoMes };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Ponto = api;
})(typeof window !== 'undefined' ? window : globalThis);
