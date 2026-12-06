// Histórico de lançamentos: de onde sai a hora, quem lançou, o que parece repetido. Dados inventados, no formato dos de
// verdade (os casos de 05/12/2026 com os nomes trocados).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { horaDoId, marcasDoCofre, entradasDoHistorico, repetidos, parDe, marcarNaoRepetido, chaveDoPar, filtrar, porDia, contarOrigens, mesesDoHistorico } from '../src/historico.js';
import { lancarDoStudio, desfazerDoStudio } from '../src/studio.js';
import { mergeState } from '../src/sync.js';

const idDe = (iso, r = 'abcde') => `v_${Date.parse(iso).toString(36)}_${r}`;
const AGORA = Date.parse('2031-03-20T12:00:00Z');

test('a hora do lançamento à mão sai do id; id sem hora fica sem', () => {
  assert.equal(horaDoId(idDe('2031-03-01T13:02:00Z'), AGORA), Date.parse('2031-03-01T13:02:00Z'));
  for(const x of ['v1', 'v_falso_01', 'v_st_joao-08', 'v_zzzzzzzzz_aa', null]) assert.equal(horaDoId(x, AGORA), null, String(x));
});

test('cofre: lança, desfaz e a primeira aparição de um vídeo à mão (só pelo resumo)', () => {
  const m = marcasDoCofre([
    { quando: '2031-03-05T21:04:00Z', aparelho: 'computador', resumo: 'videos/wad/2031-03/#v_st_joao-08 · lancadosStudio/joao-08/cliente · lancadosStudio/joao-08/ym · lancadosStudio/joao-08/id (+4)' },
    { quando: '2031-03-05T21:33:00Z', aparelho: 'celular', resumo: 'videos/wad/2031-03/#v_st_joao-08 · lancadosStudio/joao-08/desfeito' },
    { quando: '2031-03-01T13:02:10Z', aparelho: 'celular', resumo: 'videos/wad/2031-03/#v_x' },
    { quando: '2031-03-02T10:00:00Z', aparelho: 'computador', resumo: 'videos/wad/2031-03/#v_x' },
    { quando: 'lixo', resumo: 'lancadosStudio/outro/id' },
  ]);
  assert.deepEqual(m.studio['joao-08'], { lancou: { t: Date.parse('2031-03-05T21:04:00Z'), aparelho: 'computador' }, desfez: { t: Date.parse('2031-03-05T21:33:00Z'), aparelho: 'celular' } });
  assert.equal(m.manual.v_x.aparelho, 'celular');
  assert.equal(m.studio.outro, undefined);
});

const clientes = [{ id: 'wad', nome: 'W', valorPadrao: 40, tipo: 'fixo', diaFechamento: 0 }, { id: 'wide', nome: 'V', valorPadrao: 50, tipo: 'fixo', diaFechamento: 0 }, { id: 'fabio', nome: 'F', valorPadrao: 70, tipo: 'fixo', diaFechamento: 0 }];
function estado(){
  return {
    clients: clientes, clientOrder: clientes.map((c) => c.id), fechamentos: {},
    videos: {
      wad: { '2031-03': [
        { id: idDe('2031-03-01T13:02:00Z', 'a1'), headline: 'Vídeo 8', subcliente: 'joao souza', data: '2031-03-01', valor: 40 },
        { id: idDe('2031-03-01T13:03:00Z', 'a2'), headline: 'Vídeo 16', subcliente: 'joao souza', data: '2031-03-01', valor: 40 },
        { id: idDe('2031-03-03T10:00:00Z', 'a3'), headline: 'Tv clinica', subcliente: 'Prata rocha - rodrigo', data: '2031-03-03', valor: 40 },
      ], '2031-02': [{ id: 'v_antigo', headline: 'Vídeo 8', subcliente: 'joao souza', data: '2031-02-10', valor: 40 }] },
      wide: { '2031-03': [
        { id: idDe('2031-03-02T09:00:00Z', 'b1'), headline: 'semana 02', subcliente: "Clínica Dall'Antonia", data: '2031-03-02', valor: 50 },
        { id: idDe('2031-03-02T09:05:00Z', 'b2'), headline: 'Semana 02', subcliente: "Clínica Dall'Antonia", data: '2031-03-02', valor: 50 },
        { id: idDe('2031-03-03T09:00:00Z', 'b3'), headline: 'Semana 01 v01', subcliente: 'OM Spa', data: '2031-03-03', valor: 50 },
        { id: idDe('2031-03-03T09:01:00Z', 'b4'), headline: 'Semana 01 v02', subcliente: 'OM Spa', data: '2031-03-03', valor: 50 },
        { id: idDe('2031-03-03T09:02:00Z', 'b5'), headline: 'Semana 03', subcliente: 'OM Spa', data: '2031-03-03', valor: 50 },
      ] },
      fabio: { '2031-03': [
        { id: idDe('2031-03-03T11:00:00Z', 'c1'), headline: '03 03', subcliente: 'Aline', data: '2031-03-03', valor: 70 },
        { id: idDe('2031-03-03T11:01:00Z', 'c2'), headline: '03 03', subcliente: 'Aline', data: '2031-03-03', valor: 70 },
      ] },
    },
  };
}
const pedido = (x) => ({ cliente: 'wad', data: '2031-03-05', longo: false, ...x });

test('origens: à mão, Studio, Studio forçado e desfeito (com a hora do livro ou do cofre)', () => {
  const st = estado();
  lancarDoStudio(st, pedido({ chave: 'joao-08', headline: 'Vídeo 08', subcliente: 'João Souza', titulo: 'WAD · João Souza · Vídeo 08 (alterações)' }), { atual: '2031-03', agora: '2031-03-05T21:04:00.000Z' });
  lancarDoStudio(st, pedido({ chave: 'om-jan-s03', cliente: 'wide', headline: 'jan S03', subcliente: 'OM Medical Spa', criado: '2031-03-04T05:00:00Z' }), { atual: '2031-03', forcar: true, agora: '2031-03-05T10:00:00.000Z' });
  lancarDoStudio(st, pedido({ chave: 'rodrigo', headline: 'Vídeo telão', subcliente: 'Rodrigo Prata Rocha' }), { atual: '2031-03', forcar: true, agora: '2031-03-05T17:19:00.000Z' });
  desfazerDoStudio(st, 'rodrigo', '2031-03-05T21:33:00.000Z');
  // um lançamento antigo do Studio, sem hora no livro: a hora vem do cofre
  st.lancadosStudio.velho = { cliente: 'wad', ym: '2031-03', id: 'v_st_velho', headline: 'vídeo 9', subcliente: 'Isa', valor: 40, data: '2031-03-04' };
  st.videos.wad['2031-03'].push({ id: 'v_st_velho', headline: 'vídeo 9', subcliente: 'Isa', data: '2031-03-04', valor: 40 });
  const cofre = [{ quando: '2031-03-04T22:19:31Z', aparelho: 'computador', resumo: 'videos/wad/2031-03/#v_st_velho · lancadosStudio/velho/cliente' }];
  const es = entradasDoHistorico(st, { cofre, agora: AGORA });
  const por = Object.fromEntries(es.map((e) => [e.key, e]));
  assert.equal(por.v_st_joao_08, undefined);
  assert.equal(por['v_st_joao-08'].origem, 'studio');
  assert.equal(por['v_st_joao-08'].quando, Date.parse('2031-03-05T21:04:00Z'));
  assert.equal(por['v_st_joao-08'].veioDe, 'WAD · João Souza · Vídeo 08 (alterações)');
  assert.equal(por['v_st_om-jan-s03'].origem, 'forcado');
  assert.equal(por.d_rodrigo.origem, 'desfeito');
  assert.equal(por.d_rodrigo.desfeitoEm, Date.parse('2031-03-05T21:33:00Z'));
  assert.equal(por['v_st_velho'].quando, Date.parse('2031-03-04T22:19:31Z'));
  assert.equal(por['v_st_velho'].horaDe, 'cofre');
  assert.equal(por.v_antigo.quando, null); // id sem hora: só o dia
  assert.equal(es[0].key, 'v_st_joao-08'); // do mais novo para o mais antigo (o desfeito fica na hora em que entrou)
  assert.deepEqual(contarOrigens(es), { tudo: es.length, manual: 11, studio: 2, forcado: 1, desfeito: 1 });
});

test('repetidos: os casos de verdade', () => {
  const st = estado();
  lancarDoStudio(st, pedido({ chave: 'joao-08', headline: 'Vídeo 08', subcliente: 'João Souza' }), { atual: '2031-03', forcar: true });
  lancarDoStudio(st, pedido({ chave: 'rodrigo', headline: 'Vídeo telão', subcliente: 'Rodrigo Prata Rocha' }), { atual: '2031-03', forcar: true });
  lancarDoStudio(st, pedido({ chave: 'om-jan-s03', cliente: 'wide', headline: 'jan S03', subcliente: 'OM Medical Spa' }), { atual: '2031-03', forcar: true });
  const es = entradasDoHistorico(st, { agora: AGORA });
  const r = repetidos(es);
  const id = (h, sub) => es.find((e) => e.headline === h && (!sub || e.subcliente === sub)).key;
  assert.equal(r['v_st_joao-08'].tipo, 'repetido'); // Vídeo 08 do Studio × Vídeo 8 à mão, mesmo mês
  assert.equal(r[id('Vídeo 8', 'joao souza')].tipo, 'repetido');
  assert.equal(r.v_antigo, undefined); // o Vídeo 8 de fevereiro é de outra aba
  assert.equal(r.v_st_rodrigo.tipo, 'conferir'); // "Vídeo telão" × "Tv clinica": nomes que não dá para comparar
  assert.equal(r['v_st_om-jan-s03'].tipo, 'conferir'); // "jan S03" × "Semana 03": pode ser dez e jan
  assert.equal(r[id('semana 02')].tipo, 'repetido'); // dois "Semana 02" à mão no mesmo dia
  assert.equal(r[id('Semana 01 v01')], undefined); // versões diferentes
  assert.equal(r[id('03 03', 'Aline')], undefined); // nome que é só data (Fábio): dois vídeos no mesmo dia
  assert.equal(r[id('Vídeo 16')], undefined);
});

test('dois à mão em dias diferentes são lotes diferentes (WAD numera cada lote do 01)', () => {
  const a = { key: 'a', id: 'a', cliente: 'wad', ym: '2031-03', headline: 'Vídeo 04', subcliente: 'Natalia Souza', origem: 'manual', data: '2031-03-05' };
  const b = { ...a, key: 'b', id: 'b', subcliente: 'natalia', data: '2031-03-16' };
  assert.equal(parDe(a, b), null);
  assert.equal(parDe(a, { ...b, data: '2031-03-05' }), 'repetido');
  assert.equal(parDe(a, { ...b, origem: 'studio' }), 'repetido'); // do Studio × à mão: vale em qualquer dia
});

test('o vídeo do Studio sabe quando nasceu: lançamento à mão de antes é de outro lote', () => {
  const a = { key: 'a', id: 'a', cliente: 'wide', ym: '2031-03', headline: 'jan S03', subcliente: 'OM Medical Spa', origem: 'studio', criado: '2031-03-04T05:00:00Z' };
  const b = { key: 'b', id: 'b', cliente: 'wide', ym: '2031-03', headline: 'Semana 03', subcliente: 'OM Spa', origem: 'manual', data: '2031-03-03' };
  assert.equal(parDe(a, b), null);
  assert.equal(parDe(a, { ...b, data: '2031-03-04' }), 'conferir');
  assert.equal(parDe({ ...a, criado: null }, b), 'conferir');
  // número de um lado só: vídeos diferentes
  const c = { key: 'c', id: 'c', cliente: 'wad', ym: '2031-03', headline: 'vídeo 9', subcliente: 'Café Brisa', origem: 'studio' };
  assert.equal(parDe(c, { ...c, key: 'd', id: 'd', headline: 'Tutorial produto', origem: 'manual', data: '2031-03-02' }), null);
});

test('"não é repetido": só acrescenta uma marca do par, e a marca tira o aviso', () => {
  const st = estado();
  const es = entradasDoHistorico(st, { agora: AGORA });
  const [x, y] = es.filter((e) => /semana 02/i.test(e.headline));
  const antes = JSON.stringify(st.videos);
  marcarNaoRepetido(st, x.id, y.id);
  assert.equal(JSON.stringify(st.videos), antes);
  assert.deepEqual(st.naoRepetidos, { [chaveDoPar(x.id, y.id)]: true });
  assert.equal(repetidos(es, st.naoRepetidos)[x.key], undefined);
  // dois aparelhos marcando pares diferentes (ou o mesmo): a junção soma, sem conflito
  const b = estado(), l = estado(), r = estado();
  marcarNaoRepetido(l, 'a', 'b'); marcarNaoRepetido(r, 'c', 'd'); marcarNaoRepetido(r, 'b', 'a');
  const { merged, conflitos } = mergeState(b, l, r);
  assert.equal(conflitos.length, 0);
  assert.deepEqual(Object.keys(merged.naoRepetidos).sort(), ['a|b', 'c|d']);
});

test('dois aparelhos lançam o mesmo vídeo em horas diferentes: a junção guarda as duas horas, sem conflito', () => {
  const b = estado(), l = estado(), r = estado();
  lancarDoStudio(l, pedido({ chave: 'x', headline: 'Vídeo 30', subcliente: 'Zé' }), { atual: '2031-03', agora: '2031-03-05T10:00:00.000Z' });
  lancarDoStudio(r, pedido({ chave: 'x', headline: 'Vídeo 30', subcliente: 'Zé' }), { atual: '2031-03', agora: '2031-03-05T10:00:02.000Z' });
  const { merged, conflitos } = mergeState(b, l, r);
  assert.equal(conflitos.length, 0);
  assert.equal(merged.lancadosStudio.x.lancadoEm.length, 2);
  assert.equal(entradasDoHistorico(merged, { agora: AGORA }).find((e) => e.key === 'v_st_x').quando, Date.parse('2031-03-05T10:00:00Z'));
  // linha antiga do livro, sem os campos novos, continua valendo
  const v = estado(); v.lancadosStudio = { y: { cliente: 'wad', ym: '2031-03', id: 'v_st_y', headline: 'h', subcliente: 's', valor: 40, data: '2031-03-01' } };
  v.videos.wad['2031-03'].push({ id: 'v_st_y', headline: 'h', subcliente: 's', data: '2031-03-01', valor: 40 });
  assert.equal(entradasDoHistorico(v, { agora: AGORA }).find((e) => e.key === 'v_st_y').origem, 'studio');
});

test('filtro, busca, dias e meses', () => {
  const st = estado();
  const es = entradasDoHistorico(st, { agora: AGORA });
  assert.equal(filtrar(es, { cliente: 'fabio' }).length, 2);
  assert.equal(filtrar(es, { busca: 'dall antonia' }).length, 2);
  assert.equal(filtrar(es, { mes: '2031-02' }).length, 1);
  assert.deepEqual(mesesDoHistorico(es), ['2031-03', '2031-02']);
  const d = porDia(filtrar(es, { mes: '2031-03' }));
  assert.equal(d[0].dia, '2031-03-03');
  assert.equal(d.reduce((s, g) => s + g.quantos, 0), 10);
});

test('valor guardado como texto ("55,00") aparece como 55 no Histórico, não R$ 0,00 (auditoria C06)', () => {
  const st = { videos: { c1: { '2031-03': [{ id: 'm1', headline: 'x', subcliente: 'Y', data: '2031-03-01', valor: '55,00' }] } }, lancadosStudio: {} };
  assert.equal(entradasDoHistorico(st)[0].valor, 55);
});

// ---- auditoria C18 (2026-12-06): o aviso de repetido fora da tela Histórico
import { paresDoMes, alertaDeRepetidos } from '../src/historico.js';
test('alertaDeRepetidos: conta os pares do mês atual e do anterior; diz em que mês abrir', () => {
  const e = (key, ym, data, headline, sub = 'Fulana') => ({ key, id: key, cliente: 'wide', ym, headline, subcliente: sub, valor: 50, data, origem: 'manual', quando: null });
  const todas = [
    e('a', '2031-03', '2031-03-02', 'semana 01'), e('b', '2031-03', '2031-03-02', 'semana 01'),   // repetido em março
    e('c', '2031-01', '2031-01-05', 'semana 02'), e('d', '2031-01', '2031-01-05', 'semana 02'),   // repetido em janeiro (fora)
  ];
  const rep = repetidos(todas);
  assert.equal(paresDoMes(todas, rep, '2031-03').repetido, 1);
  assert.deepEqual(alertaDeRepetidos(todas, {}, '2031-04'), { repetido: 1, conferir: 0, mes: '2031-03' });
  assert.deepEqual(alertaDeRepetidos(todas, {}, '2031-03'), { repetido: 1, conferir: 0, mes: '2031-03' });
  assert.deepEqual(alertaDeRepetidos(todas, {}, '2031-06'), { repetido: 0, conferir: 0, mes: null });
  // janeiro: o "anterior" de janeiro é dezembro do ano antes
  assert.deepEqual(alertaDeRepetidos(todas, {}, '2031-02').mes, '2031-01');
  // "não é repetido" tira do aviso
  const naoRep = { [chaveDoPar('a', 'b')]: true };
  assert.deepEqual(alertaDeRepetidos(todas, naoRep, '2031-03'), { repetido: 0, conferir: 0, mes: null });
});
test('alertaDeRepetidos: par com um vídeo em cada mês (virada do mês) conta uma vez só', () => {
  const e = (key, data, origem, extra = {}) => ({ key, id: key, cliente: 'wide', ym: '2031-03', headline: 'semana 01', subcliente: 'Fulana', valor: 50, data, origem, quando: Date.parse(`${data}T12:00:00`), ...extra });
  const todas = [e('a', '2031-02-27', 'manual'), e('b', '2031-03-02', 'studio')];
  const r = alertaDeRepetidos(todas, {}, '2031-03');
  assert.equal(r.repetido + r.conferir, 1);
});
