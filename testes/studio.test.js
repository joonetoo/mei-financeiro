// Lançamento automático pedido pelo Studio de produção: só acrescenta, nunca duplica, e junta sem conflito
// quando dois aparelhos lançam o mesmo vídeo. Dados inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lancarDoStudio, desfazerDoStudio, repararLancados, pedidoLimpo, idDoLancamento, jaLancadoAMao, mesmoSubcliente, numeroDoVideo } from '../src/studio.js';
import { mergeState } from '../src/sync.js';

const base = () => ({
  business: { nomeFantasia: 'Teste' },
  clients: [
    { id: 'alfa', nome: 'ALFA LTDA', valorPadrao: 50, tipo: 'fixo', diaFechamento: 4, cnpj: '' },
    { id: 'beta', nome: 'BETA LTDA', valorPadrao: 70, tipo: 'fixo', diaFechamento: 0, cnpj: '' },
  ],
  clientOrder: ['alfa', 'beta'],
  videos: { alfa: { '2031-02': [{ id: 'v1', headline: 'semana 01', subcliente: 'Fulana', data: '2031-02-10', valor: 50 }], '2031-03': [{ id: 'v2', headline: 'semana 02', subcliente: 'Fulana', data: '2031-03-02', valor: 50 }] } },
  fechamentos: { alfa: { '2031-02': { data: '2031-03-04', valor: 50, notaId: 'n1' } } },
  notas: { '2031': [] }, notasYears: ['2031'], metas: {}, orcamentos: [],
});
const pedido = (extra = {}) => ({ chave: 'fulana-mar-s03', cliente: 'alfa', headline: 'semana 03', subcliente: 'Fulana', data: '2031-03-15', longo: false, ...extra });
const clone = (o) => JSON.parse(JSON.stringify(o));

test('lança na aba em aberto do cliente, com o valor do cadastro, e anota no livro', () => {
  const st = base();
  const r = lancarDoStudio(st, pedido(), { atual: '2031-03', agora: '2031-03-15T13:00:00.000Z' });
  assert.equal(r.ok, true); assert.equal(r.feito, true);
  assert.deepEqual(st.videos.alfa['2031-03'].at(-1), { id: 'v_st_fulana-mar-s03', headline: 'semana 03', subcliente: 'Fulana', data: '2031-03-15', valor: 50 });
  assert.deepEqual(st.lancadosStudio['fulana-mar-s03'], { cliente: 'alfa', ym: '2031-03', id: 'v_st_fulana-mar-s03', headline: 'semana 03', subcliente: 'Fulana', valor: 50, data: '2031-03-15', lancadoEm: ['2031-03-15T13:00:00.000Z'], origem: 'auto' });
});

test('só acrescenta: tudo o que já existia continua idêntico', () => {
  const st = base(), antes = clone(st);
  lancarDoStudio(st, pedido(), { atual: '2031-03' });
  assert.deepEqual(st.videos.alfa['2031-02'], antes.videos.alfa['2031-02']);
  assert.deepEqual(st.videos.alfa['2031-03'].slice(0, 1), antes.videos.alfa['2031-03']);
  assert.deepEqual(st.clients, antes.clients); assert.deepEqual(st.fechamentos, antes.fechamentos);
  assert.deepEqual(st.notas, antes.notas); assert.deepEqual(st.business, antes.business);
});

test('o mesmo vídeo nunca entra duas vezes (nem depois de alteração, nem pedindo de novo)', () => {
  const st = base();
  lancarDoStudio(st, pedido(), { atual: '2031-03' });
  const r = lancarDoStudio(st, pedido({ headline: 'semana 03 v02' }), { atual: '2031-04' });
  assert.equal(r.repetido, true);
  assert.equal(st.videos.alfa['2031-03'].filter((x) => x.id === 'v_st_fulana-mar-s03').length, 1);
  assert.equal(st.videos.alfa['2031-04'], undefined);
});

test('vídeo longo: valor do cadastro + 5', () => {
  const st = base();
  lancarDoStudio(st, pedido({ longo: true, headline: 'vídeo maior de 2 minutos · semana 03' }), { atual: '2031-03' });
  assert.equal(st.videos.alfa['2031-03'].at(-1).valor, 55);
});

test('cliente sem vídeo nem fechamento: entra no mês atual; cliente fora do cadastro e pedido torto: não lança nada', () => {
  const st = base(), antes = clone(st);
  assert.equal(lancarDoStudio(st, pedido({ cliente: 'gama' }), { atual: '2031-03' }).ok, false);
  assert.equal(lancarDoStudio(st, pedido({ chave: '../x' }), { atual: '2031-03' }).ok, false);
  assert.equal(lancarDoStudio(st, pedido({ data: '15/03' }), { atual: '2031-03' }).ok, false);
  assert.equal(lancarDoStudio(st, pedido({ headline: '   ' }), { atual: '2031-03' }).ok, false);
  assert.equal(lancarDoStudio(st, null, { atual: '2031-03' }).ok, false);
  assert.deepEqual(st.videos, antes.videos);
  const r = lancarDoStudio(st, pedido({ cliente: 'beta', chave: 'ciclana-1' }), { atual: '2031-03' });
  assert.equal(r.registro.ym, '2031-03'); assert.equal(st.videos.beta['2031-03'][0].valor, 70);
});

test('pedido: texto limpo (sem quebra de linha, no máximo 120 letras)', () => {
  const p = pedidoLimpo(pedido({ headline: ' semana\n03 ', subcliente: 'x'.repeat(300) }));
  assert.equal(p.headline, 'semana 03'); assert.equal(p.subcliente.length, 120);
  assert.equal(idDoLancamento('abc-1'), 'v_st_abc-1');
});

test('desfazer tira o vídeo e marca no livro; sozinho não volta, pelo botão volta', () => {
  const st = base();
  lancarDoStudio(st, pedido(), { atual: '2031-03' });
  const d = desfazerDoStudio(st, 'fulana-mar-s03');
  assert.equal(d.removido, true);
  assert.equal(st.videos.alfa['2031-03'].some((x) => x.id === 'v_st_fulana-mar-s03'), false);
  assert.equal(st.lancadosStudio['fulana-mar-s03'].desfeito, true);
  assert.equal(lancarDoStudio(st, pedido(), { atual: '2031-03' }).repetido, true);            // sozinho: não relança
  assert.equal(st.videos.alfa['2031-03'].some((x) => x.id === 'v_st_fulana-mar-s03'), false);
  assert.equal(lancarDoStudio(st, pedido(), { atual: '2031-03', forcar: true }).feito, true);  // pelo botão: relança
  assert.equal(st.lancadosStudio['fulana-mar-s03'].desfeito, undefined);
  assert.equal(desfazerDoStudio(st, 'nao-existe').ok, false);
});

test('desfazer não toca em vídeo lançado à mão', () => {
  const st = base(); lancarDoStudio(st, pedido(), { atual: '2031-03' });
  desfazerDoStudio(st, 'fulana-mar-s03');
  assert.deepEqual(st.videos.alfa['2031-03'].map((x) => x.id), ['v2']);
  assert.deepEqual(st.videos.alfa['2031-02'].map((x) => x.id), ['v1']);
});

test('dois aparelhos lançam o MESMO vídeo ao mesmo tempo: a junção fica com um só, sem conflito', () => {
  const b = base(), l = base(), r = base();
  lancarDoStudio(l, pedido(), { atual: '2031-03' });
  lancarDoStudio(r, pedido(), { atual: '2031-03' });
  const { merged, conflitos } = mergeState(b, l, r);
  assert.equal(conflitos.length, 0);
  assert.equal(merged.videos.alfa['2031-03'].filter((x) => x.id === 'v_st_fulana-mar-s03').length, 1);
  assert.equal(Object.keys(merged.lancadosStudio).length, 1);
});

test('um aparelho lança um vídeo e o outro lança outro: os dois ficam, e um lançamento à mão no meio não se perde', () => {
  const b = base(), l = base(), r = base();
  lancarDoStudio(l, pedido(), { atual: '2031-03' });
  lancarDoStudio(r, pedido({ chave: 'beltrana-mar-s01', headline: 'semana 01', subcliente: 'Beltrana' }), { atual: '2031-03' });
  r.videos.alfa['2031-03'].push({ id: 'vMao', headline: 'à mão', subcliente: 'Fulana', data: '2031-03-16', valor: 50 });
  const { merged, conflitos } = mergeState(b, l, r);
  assert.equal(conflitos.length, 0);
  assert.deepEqual(merged.videos.alfa['2031-03'].map((x) => x.id).sort(), ['v2', 'vMao', 'v_st_beltrana-mar-s01', 'v_st_fulana-mar-s03'].sort());
  assert.equal(Object.keys(merged.lancadosStudio).length, 2);
});

test('conserto: o mesmo vídeo automático em duas abas (aparelho com período velho) fica só na aba do livro', () => {
  const st = base();
  lancarDoStudio(st, pedido(), { atual: '2031-03' });
  st.videos.alfa['2031-02'].push({ ...st.videos.alfa['2031-03'].at(-1) }); // a cópia que veio do outro aparelho
  assert.equal(repararLancados(st), 1);
  assert.deepEqual(st.videos.alfa['2031-02'].map((x) => x.id), ['v1']);
  assert.equal(st.videos.alfa['2031-03'].filter((x) => x.id === 'v_st_fulana-mar-s03').length, 1);
  assert.equal(repararLancados(st), 0);
  assert.equal(repararLancados(base()), 0); // sem livro: não faz nada
});

// ---- (2026-12-05) só lança com a certeza de que os dados daqui são os da nuvem agora ----
import { nuvemEmDia } from '../src/studio.js';
test('nuvemEmDia: só é true com dados carregados, sem edição pendente e carimbo igual ao da nuvem', () => {
  const ok = { temEstado: true, dirty: false, saving: false, carimboNuvem: '2026-12-04T23:59:17.625+00:00', carimboDaqui: '2026-12-04T23:59:17.625Z' };
  assert.equal(nuvemEmDia(ok), true);
  assert.equal(nuvemEmDia({ ...ok, temEstado: false }), false);
  assert.equal(nuvemEmDia({ ...ok, dirty: true }), false);
  assert.equal(nuvemEmDia({ ...ok, saving: true }), false);
});
test('nuvemEmDia: qualquer dúvida é "não" (leitura falhou, carimbo diferente, nunca sincronizou)', () => {
  const base = { temEstado: true, dirty: false, saving: false };
  assert.equal(nuvemEmDia({ ...base, carimboNuvem: null, carimboDaqui: '2026-12-04T23:59:17.625Z' }), false); // a leitura da nuvem falhou
  assert.equal(nuvemEmDia({ ...base, carimboNuvem: '2026-12-04T23:59:17.625Z', carimboDaqui: null }), false); // este aparelho nunca sincronizou
  assert.equal(nuvemEmDia({ ...base, carimboNuvem: '2026-12-04T23:59:17.625Z', carimboDaqui: '2026-12-04T18:49:15.000Z' }), false); // o caso do celular em 04/12
  assert.equal(nuvemEmDia({ ...base, carimboNuvem: 'lixo', carimboDaqui: 'lixo' }), false);
  assert.equal(nuvemEmDia(), false);
});

// ---- avulsos (2026-12-05) ----
const avulso = (extra = {}) => ({ chave: 'avulso-rafaela-reels', cliente: 'avulso', headline: 'Rafaela · 3 cortes do lançamento', data: '2031-03-15', valor: 150, avulso: 'av-k3x9ab', ...extra });

test('avulso: cria a aba esporádica "Avulsos" na primeira vez e lança com o valor digitado', () => {
  const st = base(), antes = clone(st);
  const r = lancarDoStudio(st, avulso(), { atual: '2031-03' });
  assert.equal(r.ok, true); assert.equal(r.feito, true);
  assert.deepEqual(st.clients.at(-1), { id: 'avulsos', nome: 'Avulsos', valorPadrao: 0, tipo: 'esporadico', diaFechamento: 0 });
  assert.deepEqual(st.clientOrder, ['alfa', 'beta', 'avulsos']);
  assert.deepEqual(st.videos.avulsos['2031-03'], [{ id: 'v_st_avulso-rafaela-reels', headline: 'Rafaela · 3 cortes do lançamento', subcliente: '', data: '2031-03-15', valor: 150 }]);
  assert.equal(st.lancadosStudio['avulso-rafaela-reels'].avulso, 'av-k3x9ab');
  assert.deepEqual(st.clients.slice(0, 2), antes.clients); assert.deepEqual(st.videos.alfa, antes.videos.alfa);
});

test('avulso: usa a aba que já existe (não cria outra) e não lança duas vezes', () => {
  const st = base();
  lancarDoStudio(st, avulso(), { atual: '2031-03' });
  lancarDoStudio(st, avulso({ chave: 'avulso-outro', avulso: 'av-zz11yy', valor: 80 }), { atual: '2031-03' });
  const r = lancarDoStudio(st, avulso(), { atual: '2031-03' });
  assert.equal(r.repetido, true);
  assert.equal(st.clients.filter((c) => c.id === 'avulsos').length, 1);
  assert.equal(st.videos.avulsos['2031-03'].length, 2);
});

test('avulso: aproveita uma aba esporádica que o Joel criou com "avulsos" no nome', () => {
  const st = base();
  st.clients.push({ id: 'c_meus', nome: 'Clientes avulsos', valorPadrao: 0, tipo: 'esporadico', diaFechamento: 0 }); st.clientOrder.push('c_meus');
  lancarDoStudio(st, avulso(), { atual: '2031-03' });
  assert.equal(st.clients.length, 3);
  assert.equal(st.videos.c_meus['2031-03'].length, 1);
});

test('avulso sem valor, com valor estranho ou sem código: recusa sem mexer em nada', () => {
  for (const extra of [{ valor: 0 }, { valor: 'x' }, { valor: null }, { avulso: undefined }, { avulso: 'qualquer' }]) {
    const st = base(), antes = clone(st);
    const r = lancarDoStudio(st, avulso(extra), { atual: '2031-03' });
    assert.equal(r.ok, false);
    assert.deepEqual({ ...st, lancadosStudio: undefined }, { ...antes, lancadosStudio: undefined });
  }
});

test('avulso: dois aparelhos criando a aba e lançando juntos viram uma aba só na junção', () => {
  const b = base();
  const um = clone(b), dois = clone(b);
  lancarDoStudio(um, avulso(), { atual: '2031-03' });
  lancarDoStudio(dois, avulso(), { atual: '2031-03' });
  const { merged: st, conflitos } = mergeState(b, um, dois);
  assert.equal(conflitos.length, 0);
  assert.equal(st.clients.filter((c) => c.id === 'avulsos').length, 1);
  assert.equal(st.videos.avulsos['2031-03'].length, 1);
});

test('desfazer um avulso tira o lançamento e deixa a aba', () => {
  const st = base();
  lancarDoStudio(st, avulso(), { atual: '2031-03' });
  const r = desfazerDoStudio(st, 'avulso-rafaela-reels');
  assert.equal(r.ok, true);
  assert.equal(st.videos.avulsos['2031-03'].length, 0);
  assert.ok(st.clients.some((c) => c.id === 'avulsos'));
});

// (2026-12-05) Os três lançamentos errados de 05/12: vídeos lançados à mão antes do lançamento automático, que voltaram
// aprovados depois de uma alteração. Dados no formato dos de verdade (nomes trocados).
const comAMao = () => {
  const st = base();
  st.videos.alfa['2031-03'].push(
    { id: 'v_m_8', headline: 'Vídeo 8', subcliente: 'joao souza', data: '2031-03-01', valor: 50 },
    { id: 'v_m_16', headline: 'Vídeo 16', subcliente: 'joao souza', data: '2031-03-01', valor: 50 },
    { id: 'v_m_tv', headline: 'Tv clinica', subcliente: 'Prata rocha - rodrigo', data: '2031-03-03', valor: 50 },
    { id: 'v_m_s4', headline: 'semana 04', subcliente: 'OM Spa', data: '2031-03-03', valor: 50 },
  );
  return st;
};
const aMao = (extra) => pedido({ data: '2031-03-05', ...extra });

test('vídeo já lançado à mão não entra de novo sozinho; pelo botão (forcar) entra', () => {
  const casos = [
    aMao({ chave: 'joao-08', headline: 'Vídeo 08', subcliente: 'João Souza', criado: '2031-02-27T22:18:06Z' }),
    aMao({ chave: 'joao-16', headline: 'alterações do Blight', subcliente: 'João Souza · Vídeo 16', criado: '2031-02-27T22:18:06Z' }), // pedido de um app antigo
    aMao({ chave: 'rodrigo-telao', headline: 'Vídeo telão', subcliente: 'Rodrigo Prata Rocha', criado: '2031-03-03T14:21:35Z' }),
  ];
  for(const p of casos){
    const st = comAMao(), antes = clone(st);
    const r = lancarDoStudio(st, p, { atual: '2031-03' });
    assert.equal(r.ok, false, p.chave); assert.match(r.motivo, /à mão em 0[13]\/03/);
    assert.deepEqual(st.videos, antes.videos); // nada entrou
    assert.equal(st.lancadosStudio[p.chave], undefined); // e o livro não marca: o botão continua podendo lançar
    assert.equal(lancarDoStudio(st, p, { atual: '2031-03', forcar: true }).feito, true);
  }
});

test('vídeo novo do mesmo cliente continua lançando sozinho', () => {
  // outro número; lançamento à mão de antes de o vídeo nascer no Studio (o S04 de outro mês); sem `criado` (app antigo)
  for(const p of [
    aMao({ chave: 'joao-02', headline: 'Vídeo 02', subcliente: 'João Souza', criado: '2031-02-27T22:18:06Z' }),
    aMao({ chave: 'om-jan-s04', headline: 'jan S04', subcliente: 'OM Medical Spa', criado: '2031-03-04T05:09:31Z' }),
    aMao({ chave: 'om-jan-s02', headline: 'jan S02', subcliente: 'OM Medical Spa', criado: '2031-03-01T00:00:00Z' }),
    aMao({ chave: 'joao-08-velho', headline: 'Vídeo 08', subcliente: 'João Souza' }),
  ]) assert.equal(lancarDoStudio(comAMao(), p, { atual: '2031-03' }).feito, true, p.chave);
  // o próprio lançamento automático anterior (v_st_) não conta como "à mão"
  const st = comAMao();
  lancarDoStudio(st, aMao({ chave: 'x1', headline: 'Vídeo 30', subcliente: 'Zeca', criado: '2031-03-01T00:00:00Z' }), { atual: '2031-03' });
  assert.equal(jaLancadoAMao(st, 'alfa', { headline: 'Vídeo 30', subcliente: 'Zeca', criado: '2031-03-01T00:00:00Z' }), null);
});

test('mesmo subcliente e número do vídeo', () => {
  assert.equal(mesmoSubcliente('joao cunha', 'João Cunha · Vídeo 08'), true);
  assert.equal(mesmoSubcliente('Prata rocha - rodrigo', 'Rodrigo Prata Rocha'), true);
  assert.equal(mesmoSubcliente('OM Spa', 'OM Medical Spa'), true);
  assert.equal(mesmoSubcliente('Letícia Dracxler', 'Leticia pessoal'), false);
  assert.equal(mesmoSubcliente('', 'x'), false);
  assert.deepEqual(['Vídeo 08', 'Semana 03 v 02', 'jan S04', 'vídeo maior de 2 minutos · jan S04', 'Tv clinica', '18 vídeos - cortes', '03 12'].map(numeroDoVideo), [8, 3, 4, 4, null, null, null]);
  assert.equal(pedidoLimpo(pedido({ criado: 'lixo' })).criado, undefined);
});

// ---- auditoria 06/12/2026 (C06) ----
test('valor do cadastro ainda em texto com vírgula ("55,00") lança 55, não 0', () => {
  const st = base(); st.clients[0].valorPadrao = '55,00';
  lancarDoStudio(st, pedido(), { atual: '2031-03' });
  assert.equal(st.videos.alfa['2031-03'].at(-1).valor, 55);
  const st2 = base(); st2.clients[0].valorPadrao = '1.500';
  lancarDoStudio(st2, pedido({ longo: true }), { atual: '2031-03' });
  assert.equal(st2.videos.alfa['2031-03'].at(-1).valor, 1505);
});

test('cliente fixo sem valor no cadastro não lança sozinho (nada muda); pelo botão lança', () => {
  for (const v of [0, '', '0,00', undefined]) {
    const st = base(), antes = clone(st); st.clients[0].valorPadrao = v; antes.clients[0].valorPadrao = v;
    const r = lancarDoStudio(st, pedido(), { atual: '2031-03' });
    assert.equal(r.ok, false); assert.match(r.motivo, /sem valor padrão/);
    assert.deepEqual(st.videos, antes.videos); assert.equal(st.lancadosStudio?.['fulana-mar-s03'], undefined);
  }
  const st = base(); st.clients[0].valorPadrao = 0;
  assert.equal(lancarDoStudio(st, pedido(), { atual: '2031-03', forcar: true }).ok, true);
});

test('avulsos de meses diferentes caem cada um na aba do mês da aprovação', () => {
  const st = base();
  lancarDoStudio(st, avulso({ data: '2031-03-15' }), { atual: '2031-03' });
  lancarDoStudio(st, avulso({ chave: 'avulso-jan', avulso: 'av-jan111', data: '2032-01-08' }), { atual: '2032-01' });
  lancarDoStudio(st, avulso({ chave: 'avulso-mar', avulso: 'av-mar111', data: '2032-03-02' }), { atual: '2032-03' });
  assert.deepEqual(Object.keys(st.videos.avulsos).sort(), ['2031-03', '2032-01', '2032-03']);
  assert.equal(st.lancadosStudio['avulso-jan'].ym, '2032-01');
});

test('cliente fixo que nunca fechou período: mês da aprovação (antes ficava preso no primeiro mês com vídeo)', () => {
  const st = base();
  st.videos.beta = { '2031-01': [{ id: 'm1', headline: 'x', subcliente: 'Y', data: '2031-01-10', valor: 70 }] };
  const r = lancarDoStudio(st, pedido({ cliente: 'beta', chave: 'beta-mar', data: '2031-03-20' }), { atual: '2031-03' });
  assert.equal(r.registro.ym, '2031-03');
  // e o cliente com fechamento continua no período em aberto (o mês seguinte ao último fechado)
  const r2 = lancarDoStudio(st, pedido({ chave: 'alfa-abr', data: '2031-04-02' }), { atual: '2031-04' });
  assert.equal(r2.registro.ym, '2031-03');
});

test('dois vídeos na mesma semana (vid01, vid02): o vid02 lança mesmo com o vid01 lançado à mão; sem vid de um lado, na dúvida não lança', () => {
  const st = comAMao();
  st.videos.alfa['2031-03'].push({ id: 'v_m_s3a', headline: 'jan S03 vid01', subcliente: 'OM Spa', data: '2031-03-04', valor: 50 });
  const p = aMao({ chave: 'om-jan-s03-vid02', headline: 'jan S03 vid02', subcliente: 'OM Medical Spa', criado: '2031-03-04T05:00:00Z' });
  assert.equal(lancarDoStudio(st, p, { atual: '2031-03' }).feito, true);
  const p1 = aMao({ chave: 'om-jan-s03-vid01', headline: 'jan S03 vid01', subcliente: 'OM Medical Spa', criado: '2031-03-04T05:00:00Z' });
  assert.equal(lancarDoStudio(st, p1, { atual: '2031-03' }).ok, false); // o mesmo vid01: já está
  const st2 = comAMao();
  st2.videos.alfa['2031-03'].push({ id: 'v_m_s3', headline: 'jan S03', subcliente: 'OM Spa', data: '2031-03-04', valor: 50 });
  assert.equal(lancarDoStudio(st2, p, { atual: '2031-03' }).ok, false); // à mão sem vid: pode ser este
});

// ---- auditoria C18 (2026-12-06): vídeo do Studio apagado à mão em Lançamentos
import { livroParaStudio } from '../src/studio.js';
const apagarAMao = (st, id) => { for(const ym of Object.keys(st.videos.alfa)) st.videos.alfa[ym] = st.videos.alfa[ym].filter((x) => x.id !== id); };

test('apagado à mão: o Studio vê "sumiu" (sem mudar o livro de verdade); o que está no Ritmo não leva a marca', () => {
  const st = base();
  lancarDoStudio(st, pedido(), { atual: '2031-03' });
  lancarDoStudio(st, pedido({ chave: 'fulana-mar-s04', headline: 'semana 04' }), { atual: '2031-03' });
  apagarAMao(st, 'v_st_fulana-mar-s03');
  const antes = clone(st.lancadosStudio);
  const l = livroParaStudio(st);
  assert.equal(l['fulana-mar-s03'].sumiu, true);
  assert.equal(l['fulana-mar-s04'].sumiu, undefined);
  assert.deepEqual(st.lancadosStudio, antes);                       // só a cópia leva a marca
  assert.equal(st.lancadosStudio['fulana-mar-s03'].sumiu, undefined);
  desfazerDoStudio(st, 'fulana-mar-s04');
  assert.equal(livroParaStudio(st)['fulana-mar-s04'].sumiu, undefined); // desfeito não é "sumiu"
  assert.deepEqual(livroParaStudio({}), {});
});

test('apagado à mão: sozinho não volta; pelo botão (forcar) volta, uma vez só', () => {
  const st = base();
  lancarDoStudio(st, pedido(), { atual: '2031-03', agora: '2031-03-15T13:00:00.000Z' });
  apagarAMao(st, 'v_st_fulana-mar-s03');
  assert.equal(lancarDoStudio(st, pedido(), { atual: '2031-03' }).repetido, true);
  assert.equal(st.videos.alfa['2031-03'].some((x) => x.id === 'v_st_fulana-mar-s03'), false);
  const r = lancarDoStudio(st, pedido(), { atual: '2031-03', forcar: true, agora: '2031-03-16T10:00:00.000Z' });
  assert.equal(r.feito, true);
  assert.equal(st.videos.alfa['2031-03'].filter((x) => x.id === 'v_st_fulana-mar-s03').length, 1);
  assert.equal(st.lancadosStudio['fulana-mar-s03'].origem, 'forcado');
  assert.deepEqual(st.lancadosStudio['fulana-mar-s03'].lancadoEm, ['2031-03-16T10:00:00.000Z']);
  // está de volta: o botão de novo não duplica
  assert.equal(lancarDoStudio(st, pedido(), { atual: '2031-03', forcar: true }).repetido, true);
  assert.equal(st.videos.alfa['2031-03'].filter((x) => x.id === 'v_st_fulana-mar-s03').length, 1);
  assert.equal(livroParaStudio(st)['fulana-mar-s03'].sumiu, undefined);
});

test('lançado e ainda no Ritmo: o botão (forcar) não lança de novo', () => {
  const st = base();
  lancarDoStudio(st, pedido(), { atual: '2031-03' });
  const antes = clone(st);
  assert.equal(lancarDoStudio(st, pedido(), { atual: '2031-03', forcar: true }).repetido, true);
  assert.deepEqual(st, antes);
});

test('relançar o apagado à mão confere "já lançado à mão" (o motivo comum de apagar); "mesmo assim" lança', () => {
  const st = base();
  // à mão no dia 15, depois o Studio lançou o mesmo (nasceu no dia 14), e o Joel apagou o do Studio
  st.videos.alfa['2031-03'].push({ id: 'v_mao', headline: 'semana 03', subcliente: 'Fulana', data: '2031-03-15', valor: 50 });
  lancarDoStudio(st, pedido({ criado: '2031-03-14T12:00:00' }), { atual: '2031-03', forcar: true });
  apagarAMao(st, 'v_st_fulana-mar-s03');
  const r = lancarDoStudio(st, pedido({ criado: '2031-03-14T12:00:00' }), { atual: '2031-03', forcar: true });
  assert.equal(r.ok, false); assert.match(r.motivo, /à mão/);
  assert.equal(st.videos.alfa['2031-03'].some((x) => x.id === 'v_st_fulana-mar-s03'), false);
  const r2 = lancarDoStudio(st, pedido({ criado: '2031-03-14T12:00:00' }), { atual: '2031-03', forcar: true, mesmoAssim: true });
  assert.equal(r2.feito, true);
});

// ---- auditoria C24 (2026-12-06): a casca recebe só o resumo do livro, e só quando ele muda
import { resumoParaStudio, marcaDe } from '../src/studio.js';

test('resumo do livro: só o que a casca usa, com a marca mudando quando muda e o livro de verdade intacto', () => {
  const st = base();
  lancarDoStudio(st, pedido({ titulo: 'WIDE · Fulana (mar S03)' }), { atual: '2031-03', agora: '2031-03-15T13:00:00.000Z' });
  lancarDoStudio(st, pedido({ chave: 'fulana-mar-s04', headline: 'semana 04' }), { atual: '2031-03', agora: '2031-03-16T13:00:00.000Z' });
  const antes = clone(st);
  const a = resumoParaStudio(st);
  assert.deepEqual(st, antes); // nada muda nos dados
  assert.deepEqual(Object.keys(a.livro).sort(), ['fulana-mar-s03', 'fulana-mar-s04']);
  const r = a.livro['fulana-mar-s03'];
  assert.deepEqual(r, { cliente: 'alfa', ym: '2031-03', headline: 'semana 03', valor: st.lancadosStudio['fulana-mar-s03'].valor, lancadoEm: ['2031-03-15T13:00:00.000Z'] });
  assert.equal(resumoParaStudio(clone(st)).marca, a.marca); // mesma coisa → mesma marca
  // desfazer muda a marca e leva "desfeito"
  desfazerDoStudio(st, 'fulana-mar-s04');
  const b = resumoParaStudio(st);
  assert.notEqual(b.marca, a.marca);
  assert.equal(b.livro['fulana-mar-s04'].desfeito, true);
  // apagado à mão: "sumiu" entra no resumo e muda a marca
  for(const ym of Object.keys(st.videos.alfa)) st.videos.alfa[ym] = st.videos.alfa[ym].filter((x) => x.id !== 'v_st_fulana-mar-s03');
  const c = resumoParaStudio(st);
  assert.equal(c.livro['fulana-mar-s03'].sumiu, true);
  assert.notEqual(c.marca, b.marca);
  assert.deepEqual(resumoParaStudio({}).livro, {});
});

test('resumo do livro: código do avulso e a hora do ÚLTIMO lançamento (para fechar o avulso sozinho)', () => {
  const st = base();
  st.lancadosStudio = { x: { cliente: 'avulsos', ym: '2031-03', id: 'v1', headline: 'h', valor: 10, avulso: 'av-1', lancadoEm: ['2031-03-02T00:00:00Z', '2031-03-09T00:00:00Z', '2031-03-05T00:00:00Z'] } };
  st.videos.avulsos = { '2031-03': [{ id: 'v1', headline: 'h', valor: 10, data: '2031-03-02' }] };
  const { livro } = resumoParaStudio(st);
  assert.deepEqual(livro.x, { cliente: 'avulsos', ym: '2031-03', headline: 'h', valor: 10, avulso: 'av-1', lancadoEm: ['2031-03-09T00:00:00Z'] });
});

test('marca: curta, estável e diferente para textos diferentes', () => {
  assert.equal(marcaDe('abc'), marcaDe('abc'));
  assert.notEqual(marcaDe('abc'), marcaDe('abd'));
  assert.notEqual(marcaDe(''), marcaDe(' '));
});

// ---- valor fora do padrão (Joel, 2026-12-10: Kelen Marques da WIDE é R$ 30, não os R$ 50 do cadastro) ----
test('valor próprio: lança pelo valor anotado, sem acréscimo de longo, e o livro guarda o padrão', () => {
  const st = base();
  const r = lancarDoStudio(st, pedido({ valorProprio: 30, longo: true }), { atual: '2031-03', agora: '2031-03-15T13:00:00.000Z' });
  assert.equal(r.ok, true);
  assert.equal(st.videos.alfa['2031-03'].at(-1).valor, 30);
  assert.equal(st.lancadosStudio['fulana-mar-s03'].valor, 30);
  assert.equal(st.lancadosStudio['fulana-mar-s03'].valorProprio, true);
  assert.equal(st.lancadosStudio['fulana-mar-s03'].padrao, 50);
});
test('valor próprio estranho é ignorado: lança no padrão, como antes', () => {
  for (const v of [0, -5, 'trinta', 1e7, null]) {
    const st = base();
    lancarDoStudio(st, pedido({ valorProprio: v }), { atual: '2031-03' });
    assert.equal(st.videos.alfa['2031-03'].at(-1).valor, 50);
    assert.equal(st.lancadosStudio['fulana-mar-s03'].valorProprio, undefined);
  }
});
test('sem valor próprio nada muda no registro (mesmo formato de antes)', () => {
  const st = base();
  lancarDoStudio(st, pedido(), { atual: '2031-03', agora: '2031-03-15T13:00:00.000Z' });
  assert.equal('valorProprio' in st.lancadosStudio['fulana-mar-s03'], false);
  assert.equal('padrao' in st.lancadosStudio['fulana-mar-s03'], false);
});
test('resumo: manda os padrões, o valor de agora (acertado à mão) e a marca muda quando eles mudam', () => {
  const st = base();
  lancarDoStudio(st, pedido(), { atual: '2031-03', agora: '2031-03-15T13:00:00.000Z' });
  const a = resumoParaStudio(st);
  assert.deepEqual(a.padroes, { alfa: 50, beta: 70 });
  assert.equal('valorAgora' in a.livro['fulana-mar-s03'], false);
  st.videos.alfa['2031-03'].at(-1).valor = '30,00'; // o Joel acertou no Ritmo
  const b = resumoParaStudio(st);
  assert.equal(b.livro['fulana-mar-s03'].valorAgora, 30);
  assert.equal(b.livro['fulana-mar-s03'].valor, 50); // o livro em si não muda
  assert.equal(st.lancadosStudio['fulana-mar-s03'].valorAgora, undefined); // nada gravado
  assert.notEqual(a.marca, b.marca);
  st.clients[0].valorPadrao = 55;
  assert.notEqual(resumoParaStudio(st).marca, b.marca);
});
