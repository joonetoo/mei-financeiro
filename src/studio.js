// Lançamento automático pedido pelo Studio de produção (Joel, 04/12/2026): quando ele aprova um vídeo no Studio,
// o vídeo é lançado aqui sozinho, no cliente certo. Este arquivo tem só as CONTAS (sem tela, sem nuvem), para
// poderem ser testadas; quem chama é o main.js, que depois grava pelo caminho de sempre (persist).
//
// Regras:
// - Só ACRESCENTA: um vídeo novo na aba em aberto do cliente, e uma linha no "livro" (state.lancadosStudio) dizendo
//   que aquele vídeo do Studio já foi lançado. Nada do que existe é alterado.
// - O livro é o que impede lançar duas vezes: vale para qualquer aparelho e para alteração depois da entrega.
// - Tudo aqui é DETERMINÍSTICO (o id do vídeo sai da chave do Studio; a linha do livro não leva hora): se dois
//   aparelhos lançarem o mesmo vídeo ao mesmo tempo, a junção vê duas coisas idênticas e fica uma só, sem conflito.
// - O valor é o padrão do cadastro do cliente. Vídeo "longo" (Wide com mais de 2 minutos): padrão + R$ 5.
// - Avulso (2026-12-05): pedido com cliente "avulso" vai para a aba esporádica "Avulsos" (id fixo `avulsos`, criada
//   aqui na primeira vez, só acrescentando) com o valor que o Joel digitou no Studio. O livro guarda o código do avulso.
// - Desfazer tira o vídeo (se ainda estiver como entrou) e marca "desfeito" no livro, para não lançar sozinho de novo.
import { periodoAberto, centavos } from './puro.js';

export const ACRESCIMO_LONGO = 5;
const CHAVE_OK = /^[a-z0-9][a-z0-9-]{0,79}$/;
const DATA_OK = /^\d{4}-\d{2}-\d{2}$/;
const limpo = (t) => String(t ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

export const idDoLancamento = (chave) => `v_st_${chave}`;

// devolve o pedido já limpo, ou null se ele não tem o formato esperado
export function pedidoLimpo(p){
  if(!p || typeof p !== 'object') return null;
  if(typeof p.chave !== 'string' || !CHAVE_OK.test(p.chave)) return null;
  if(typeof p.cliente !== 'string' || !p.cliente) return null;
  if(typeof p.data !== 'string' || !DATA_OK.test(p.data)) return null;
  const headline = limpo(p.headline);
  if(!headline) return null;
  if(p.cliente === 'avulso'){
    const valor = Number(p.valor);
    if(!(Number.isFinite(valor) && valor > 0 && valor < 1e6)) return null;
    if(typeof p.avulso !== 'string' || !/^av-[a-z0-9]{4,12}$/.test(p.avulso)) return null;
    return { chave: p.chave, cliente: 'avulso', data: p.data, headline, subcliente: '', longo: false, valor: centavos(valor), avulso: p.avulso };
  }
  return { chave: p.chave, cliente: p.cliente, data: p.data, headline, subcliente: limpo(p.subcliente), longo: p.longo === true };
}

// onde está (se está) o vídeo que este pedido criou: { ym, idx } ou null
function achar(st, cid, id){
  const meses = (st.videos && st.videos[cid]) || {};
  for(const ym of Object.keys(meses)){
    const idx = (meses[ym] || []).findIndex(r => r && r.id === id);
    if(idx >= 0) return { ym, idx };
  }
  return null;
}

// Lança um vídeo. `atual` = "AAAA-MM" de hoje. `forcar` = o Joel pediu pelo botão (relança o que foi desfeito).
// Devolve { ok:true, feito:true, registro } | { ok:true, repetido:true, registro } | { ok:false, motivo }
export function lancarDoStudio(st, pedido, { atual, forcar = false } = {}){
  const p = pedidoLimpo(pedido);
  if(!p) return { ok: false, motivo: 'pedido fora do formato' };
  if(!st.lancadosStudio || typeof st.lancadosStudio !== 'object') st.lancadosStudio = {};
  const livro = st.lancadosStudio;
  const ja = livro[p.chave];
  if(ja && !(ja.desfeito && forcar)) return { ok: true, repetido: true, registro: ja };
  const c = p.cliente === 'avulso' ? abaDosAvulsos(st) : (st.clients || []).find(x => x.id === p.cliente);
  if(!c) return { ok: false, motivo: 'esse cliente não está no cadastro do Ritmo' };
  const id = idDoLancamento(p.chave);
  const valor = p.cliente === 'avulso' ? p.valor : centavos((Number(c.valorPadrao) || 0) + (p.longo ? ACRESCIMO_LONGO : 0));
  let ym = periodoAberto(st, c.id, atual);
  const onde = achar(st, c.id, id);
  if(onde) ym = onde.ym; // já existe um vídeo com este id (lançado por outro aparelho): só completa o livro
  else {
    if(!st.videos) st.videos = {};
    if(!st.videos[c.id]) st.videos[c.id] = {};
    if(!st.videos[c.id][ym]) st.videos[c.id][ym] = [];
    st.videos[c.id][ym].push({ id, headline: p.headline, subcliente: p.subcliente, data: p.data, valor });
  }
  const registro = { cliente: c.id, ym, id, headline: p.headline, subcliente: p.subcliente, valor, data: p.data, ...(p.avulso ? { avulso: p.avulso } : {}) };
  livro[p.chave] = registro;
  return { ok: true, feito: true, registro };
}

// A aba esporádica dos avulsos: a de id `avulsos` se existe; senão uma esporádica com "avuls" no nome; senão cria
// a `avulsos` (id fixo: dois aparelhos criando ao mesmo tempo produzem a mesma aba e a junção fica com uma só).
export const ABA_AVULSOS = 'avulsos';
export function abaDosAvulsos(st){
  if(!Array.isArray(st.clients)) st.clients = [];
  const ja = st.clients.find(x => x && x.id === ABA_AVULSOS)
    || st.clients.find(x => x && x.tipo === 'esporadico' && /avuls/i.test(String(x.nome || '')));
  if(ja) return ja;
  const c = { id: ABA_AVULSOS, nome: 'Avulsos', valorPadrao: 0, tipo: 'esporadico', diaFechamento: 0 };
  st.clients.push(c);
  if(!Array.isArray(st.clientOrder)) st.clientOrder = [];
  if(!st.clientOrder.includes(ABA_AVULSOS)) st.clientOrder.push(ABA_AVULSOS);
  return c;
}

// Desfaz um lançamento automático. Só tira o vídeo se ele ainda existe; o que o Joel editou depois continua valendo
// como edição dele até aqui (o vídeo sai inteiro, como no "excluir" da tela). O livro guarda que foi desfeito.
export function desfazerDoStudio(st, chave){
  const livro = st.lancadosStudio;
  const reg = livro && livro[chave];
  if(!reg) return { ok: false, motivo: 'esse vídeo não está no livro de lançamentos' };
  if(reg.desfeito) return { ok: true, registro: reg, removido: false };
  const onde = achar(st, reg.cliente, reg.id);
  if(onde) st.videos[reg.cliente][onde.ym].splice(onde.idx, 1);
  livro[chave] = { ...reg, desfeito: true };
  return { ok: true, registro: livro[chave], removido: !!onde };
}

// Conserto depois de uma junção entre aparelhos: se o MESMO vídeo automático (mesmo id) acabou em duas abas do
// cliente (cada aparelho achava que o período em aberto era um), fica só o da aba que o livro registrou.
// Devolve quantas cópias tirou. Nunca mexe em vídeo lançado à mão (os ids deles não começam com "v_st_").
export function repararLancados(st){
  const livro = st && st.lancadosStudio;
  if(!livro || typeof livro !== 'object') return 0;
  let tirados = 0;
  for(const chave of Object.keys(livro)){
    const reg = livro[chave];
    if(!reg || typeof reg !== 'object' || !reg.id || !String(reg.id).startsWith('v_st_')) continue;
    const meses = (st.videos && st.videos[reg.cliente]) || {};
    const onde = Object.keys(meses).filter(ym => (meses[ym] || []).some(r => r && r.id === reg.id));
    if(onde.length < 2) continue;
    const fica = onde.includes(reg.ym) ? reg.ym : onde.sort()[0];
    for(const ym of onde){
      if(ym === fica) continue;
      meses[ym] = meses[ym].filter(r => !(r && r.id === reg.id));
      tirados++;
    }
  }
  return tirados;
}

// (2026-12-05) Um lançamento pedido pelo Studio só pode acontecer quando há CERTEZA de que os dados deste aparelho são
// os da nuvem naquele instante. Em 04/12 um celular com dados guardados de antes (e o app antigo) lançou de novo 5
// vídeos que o computador já tinha lançado: não duplicou nem mudou valor (o id é o mesmo), mas trocou o nome e gerou
// uma cópia de conflito. Conta pura, com teste: devolve true só se
//   · os dados já carregaram; · não há edição daqui ainda indo para a nuvem (dirty/saving);
//   · o carimbo lido da nuvem AGORA existe e é igual ao da versão que este aparelho tem.
// Qualquer dúvida (leitura falhou, carimbo diferente, nunca sincronizou) = false: o Ritmo não lança e o Studio tenta depois.
export function nuvemEmDia({ temEstado, dirty, saving, carimboNuvem, carimboDaqui } = {}){
  if(!temEstado || dirty || saving) return false;
  const n = Date.parse(carimboNuvem), d = Date.parse(carimboDaqui);
  if(!Number.isFinite(n) || !Number.isFinite(d)) return false;
  return n === d;
}
