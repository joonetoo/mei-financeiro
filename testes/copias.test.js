// Cópias de conflito (auditoria C18, 2026-12-06): só contas, nada grava.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quandoDaCopia, motivoDaCopia, diferencaDaCopia, janelaDoCofre, dataBrDaCopia } from '../src/copias.js';

const K = 'jnf-financeiro-v1';
const clone = (o) => JSON.parse(JSON.stringify(o));
const estado = () => ({
  clients: [{ id: 'wide', nome: 'Wide' }], business: { nomeFantasia: 'X' }, metas: { '2031-03': 9000 }, notas: {}, fechamentos: {}, orcamentos: [],
  videos: { wide: { '2031-03': [
    { id: 'v_a', headline: 'semana 01', subcliente: 'Fulana', data: '2031-03-02', valor: 50 },
    { id: 'v_b', headline: 'semana 02', subcliente: 'Fulana', data: '2031-03-09', valor: 50 },
  ] } },
});

test('a data sai do nome da cópia; nome fora do formato ou de outra chave = null', () => {
  assert.deepEqual(quandoDaCopia(`${K}-conflito-2026-12-04-205912-k3x9`, K), { dia: '2026-12-04', hora: '20:59' });
  assert.equal(dataBrDaCopia(quandoDaCopia(`${K}-conflito-2026-12-04-205912-k3x9`, K)), '04/12/2026 às 20:59');
  assert.equal(quandoDaCopia(`${K}-backup-3`, K), null);
  assert.equal(quandoDaCopia(`outra-conflito-2026-12-04-205912-k3x9`, K), null);
  assert.equal(quandoDaCopia(`${K}-conflito-ontem`, K), null);
  assert.equal(quandoDaCopia(null, K), null);
});

test('o motivo vem da linha do cofre que registrou a cópia (só a dela)', () => {
  const id = `${K}-conflito-2026-12-04-205912-k3x9`;
  const cofre = [
    { resumo: 'salvou 2 vídeos', aparelho: 'Mac' },
    { resumo: `outro-aparelho: cópia guardada em ${K}-conflito-2026-12-04-205900-zzzz`, aparelho: 'Mac' },
    { resumo: `outro-aparelho: cópia guardada em ${id}`, aparelho: 'Celular' },
  ];
  const m = motivoDaCopia(id, cofre);
  assert.equal(m.motivo, 'outro-aparelho'); assert.equal(m.aparelho, 'Celular');
  assert.match(m.texto, /outro aparelho/);
  assert.equal(motivoDaCopia(id, []), null);
  assert.equal(motivoDaCopia(id, null), null);
  assert.match(motivoDaCopia(id, [{ resumo: `algo-novo: cópia guardada em ${id}` }]).texto, /segurança/);
});

test('cópia igual à versão atual: nada de diferente', () => {
  const d = diferencaDaCopia(estado(), estado());
  assert.equal(d.igual, true); assert.deepEqual(d.soNaCopia, []); assert.deepEqual(d.outras, []);
});

test('o que só a cópia tem, o que mudou e o que só a versão atual tem', () => {
  const copia = estado(), atual = estado();
  copia.videos.wide['2031-03'].push({ id: 'v_c', headline: 'semana 03', subcliente: 'Beltrana', data: '2031-03-16', valor: 50 });
  atual.videos.wide['2031-03'][1].valor = '55,00';                     // mudou o valor
  atual.videos.wide['2031-04'] = [{ id: 'v_d', headline: 'semana 04', subcliente: 'Fulana', data: '2031-04-01', valor: 50 }];
  atual.metas['2031-04'] = 9500;
  const antesC = clone(copia), antesA = clone(atual);
  const d = diferencaDaCopia(copia, atual);
  assert.deepEqual(d.soNaCopia.map((v) => v.id), ['v_c']);
  assert.equal(d.soNaCopia[0].cliente, 'wide'); assert.equal(d.soNaCopia[0].ym, '2031-03');
  assert.deepEqual(d.mudados.map((m) => m.id), ['v_b']);
  assert.equal(d.soAgora, 1);
  assert.deepEqual(d.outras, ['metas']);
  assert.equal(d.igual, false);
  assert.deepEqual(copia, antesC); assert.deepEqual(atual, antesA);   // só lê
});

test('valor "50" e 50 e "50,00" são o mesmo; vídeo movido de mês não conta como sumido', () => {
  const copia = estado(), atual = estado();
  atual.videos.wide['2031-03'][0].valor = '50,00';
  const [v] = atual.videos.wide['2031-03'].splice(1, 1);
  atual.videos.wide['2031-04'] = [v];
  const d = diferencaDaCopia(copia, atual);
  assert.deepEqual(d.soNaCopia, []); assert.deepEqual(d.mudados, []); assert.equal(d.soAgora, 0);
});

test('cópia torta (sem vídeos, campos estranhos) não quebra', () => {
  const d = diferencaDaCopia({ videos: { wide: { '2031-03': [null, { headline: 'sem id' }] } } }, estado());
  assert.equal(d.soNaCopia.length, 0); assert.equal(d.soAgora, 2);
  assert.doesNotThrow(() => diferencaDaCopia(null, null));
});

test('janela do cofre: 10 minutos para cada lado da hora da cópia', () => {
  assert.deepEqual(janelaDoCofre('2026-12-04T20:59:12.000Z'), { desde: '2026-12-04T20:49:12.000Z', ate: '2026-12-04T21:09:12.000Z' });
  assert.equal(janelaDoCofre('torto'), null);
});
test('valor com ponto de milhar ou "R$" não vira mudança falsa', () => {
  const copia = estado(), atual = estado();
  copia.videos.wide['2031-03'][0].valor = '1.500,00'; atual.videos.wide['2031-03'][0].valor = 1500;
  copia.videos.wide['2031-03'][1].valor = 'R$ 50'; 
  assert.deepEqual(diferencaDaCopia(copia, atual).mudados, []);
});
