const assert = require('assert');
const P = require('./ponto.js');

// Dia cheio 07:00–17:00, almoço 11:30–13:30 (2h) => 8h líquidas
let d = P.calcularDia(['07:00', '17:00']);
assert.strictEqual(d.liquidoMin, 480); assert.strictEqual(d.descontoAlmocoMin, 120);

// Batendo saída/entrada no almoço: sem desconto dobrado => 4h30 + 3h30 = 8h
d = P.calcularDia(['07:00', '11:30', '13:30', '17:00']);
assert.strictEqual(d.liquidoMin, 480); assert.strictEqual(d.descontoAlmocoMin, 0);

// Só manhã, antes do almoço: 07:00–11:30 = 4h30, sem desconto
d = P.calcularDia(['11:30', '07:00']);
assert.strictEqual(d.liquidoMin, 270); assert.strictEqual(d.descontoAlmocoMin, 0);

// Saiu no meio do almoço: 07:00–12:30, desconto 1h => 4h30
d = P.calcularDia(['07:00', '12:30']);
assert.strictEqual(d.liquidoMin, 270); assert.strictEqual(d.descontoAlmocoMin, 60);

// Dia em aberto (1 batida): não soma trecho aberto
d = P.calcularDia(['07:00']);
assert.strictEqual(d.liquidoMin, 0); assert.strictEqual(d.emAberto, true);

// Mês: dez/2026, hoje 26/12. Trabalhados 1,2,3 (8h cada); justificada 25/12 (sexta).
const reg = { '2026-12-01': ['07:00', '17:00'], '2026-12-02': ['07:00', '17:00'], '2026-12-03': ['07:00', '12:30'] };
const m = P.calcularMes(reg, { ano: 2026, mes: 12, hoje: '2026-12-26', justificadas: { '2026-12-25': true } });
assert.strictEqual(m.totalMin, 480 + 480 + 270);
assert.strictEqual(m.totalFormatado, '20h30');
assert.strictEqual(m.diasTrabalhados, 3);
// dias úteis seg–sex de 1 a 26/12/2026: 1-4,7-11,14-18,21-25 = 19; menos 3 trabalhados, menos 1 justificada = 15 faltas
assert.strictEqual(m.faltas, 15);
assert.ok(!m.datasFaltas.includes('2026-12-25'));
assert.ok(!m.datasFaltas.includes('2026-12-26')); // sábado não é esperado
assert.ok(m.datasFaltas.includes('2026-12-04'));  // sexta sem batida

// Sábado trabalhando conta falta
const m2 = P.calcularMes({}, { ano: 2026, mes: 12, hoje: '2026-12-05', sabadoTrabalha: true });
assert.strictEqual(m2.faltas, 5); // 1,2,3,4,5 (sáb)

console.log('OK — todos os testes passaram');
