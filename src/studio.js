// Lançamento automático pedido pelo Studio de produção (Joel, 04/12/2026): quando ele aprova um vídeo no Studio,
// o vídeo é lançado aqui sozinho, no cliente certo. Este arquivo tem só as CONTAS (sem tela, sem nuvem), para
// poderem ser testadas; quem chama é o main.js, que depois grava pelo caminho de sempre (persist).
//
// Regras:
// - Só ACRESCENTA: um vídeo novo na aba em aberto do cliente, e uma linha no "livro" (state.lancadosStudio) dizendo
//   que aquele vídeo do Studio já foi lançado. Nada do que existe é alterado.
// - O livro é o que impede lançar duas vezes: vale para qualquer aparelho e para alteração depois da entrega.
// - O vídeo é DETERMINÍSTICO (o id sai da chave do Studio): se dois aparelhos lançarem o mesmo vídeo ao mesmo tempo,
//   a junção vê duas coisas idênticas e fica uma só, sem conflito. A hora (Histórico, 2026-12-05) vai numa LISTA
//   (`lancadoEm: [hora]`, `desfeitoEm: [hora]`): a junção soma listas sem conflito; o Histórico usa a mais antiga.
//   Campos do Histórico, todos só acrescentados (linha antiga sem eles continua valendo): `lancadoEm`, `origem`
//   ('auto' ou 'forcado' = o Joel pediu pelo botão), `titulo` (o nome no Studio), `criado`, `desfeitoEm`.
// - O valor é o padrão do cadastro do cliente. Vídeo "longo" (Wide com mais de 2 minutos): padrão + R$ 5.
// - Avulso (2026-12-05): pedido com cliente "avulso" vai para a aba esporádica "Avulsos" (id fixo `avulsos`, criada
//   aqui na primeira vez, só acrescentando) com o valor que o Joel digitou no Studio. O livro guarda o código do avulso.
// - Desfazer tira o vídeo (se ainda estiver como entrou) e marca "desfeito" no livro, para não lançar sozinho de novo.
import { periodoAberto, periodoFechado, centavos, parseBRL } from './puro.js';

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
  const criado = typeof p.criado === 'string' && Date.parse(p.criado) ? p.criado : null;
  const titulo = limpo(p.titulo);
  // (Joel, 2026-12-10) valor fora do padrão anotado na ficha do vídeo ou do cliente final no Studio (ex.: Kelen Marques,
  // WIDE, R$ 30 em vez dos R$ 50 do cadastro). Valor estranho é ignorado (lança no padrão, como antes).
  const proprio = Number(p.valorProprio);
  const valorProprio = Number.isFinite(proprio) && proprio > 0 && proprio < 1e6 ? centavos(proprio) : null;
  return { chave: p.chave, cliente: p.cliente, data: p.data, headline, subcliente: limpo(p.subcliente), longo: p.longo === true, ...(criado ? { criado } : {}), ...(titulo ? { titulo } : {}), ...(valorProprio ? { valorProprio } : {}) };
}

// (2026-12-05) Vídeo que o Joel já lançou À MÃO voltou aprovado (alteração, nova rodada) e o Studio lançou de novo:
// João Cunha "Vídeo 8"/"Vídeo 16" (à mão em 01/12) e Rodrigo "Tv clinica" (à mão em 03/12). Antes de lançar, procura
// no cliente um vídeo lançado à mão (id que não começa com v_st_) do MESMO subcliente, com data do dia em que o vídeo
// nasceu no Studio ou depois, e com o MESMO número quando o pedido tem número ("Vídeo 08", "jan S04"). Achou: não
// lança sozinho (o Joel pode lançar pelo botão). Na dúvida não lança: lançamento a menos aparece na tela com botão;
// lançamento a mais entra no dinheiro sem ninguém ver.
const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const FRACAS = new Set(['dr', 'dra', 'de', 'da', 'do', 'das', 'dos', 'e', 'clinica', 'video', 'videos', 'wad', 'wide', 'fabio']);
const palavras = (t) => new Set(semAcento(t).split(/[^a-z0-9]+/).filter((w) => w && !/^\d+$/.test(w) && !FRACAS.has(w)));
// "joao cunha" = "João Cunha · Vídeo 08"; "Prata rocha - rodrigo" = "Rodrigo Prata Rocha"; "OM Spa" = "OM Medical Spa"
export function mesmoSubcliente(a, b){
  const A = palavras(a), B = palavras(b);
  if(!A.size || !B.size) return false;
  const [menor, maior] = A.size <= B.size ? [A, B] : [B, A];
  for(const w of menor) if(!maior.has(w)) return false;
  return true;
}
// "Vídeo 08" → 8, "Semana 03 v 02" → 3, "jan S04" → 4, "vídeo maior de 2 minutos · jan S04" → 4, "Tv clinica" → null
export function numeroDoVideo(h){
  const r = /(?:^|[^a-z0-9])(?:video|semana|s)\s*0*(\d{1,3})(?![0-9])/.exec(semAcento(h));
  return r ? Number(r[1]) : null;
}
// "vid01", "vid02": dois vídeos da mesma semana (regra de nome do Joel, 2026-12-06). Não é alteração.
export function vidDoVideo(h){
  const r = /(?:^|[^a-z0-9])vid\s?0*(\d{1,2})(?![0-9])/.exec(semAcento(h));
  return r ? Number(r[1]) : null;
}
const diaLocal = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export function jaLancadoAMao(st, cid, p){
  if(!p || !p.criado) return null;
  const desde = diaLocal(p.criado);
  const num = numeroDoVideo(p.headline);
  const meses = (st.videos && st.videos[cid]) || {};
  for(const ym of Object.keys(meses).sort()){
    for(const r of meses[ym] || []){
      if(!r || String(r.id ?? '').startsWith('v_st_')) continue;
      if(typeof r.data !== 'string' || r.data < desde) continue;
      if(!mesmoSubcliente(r.subcliente, p.subcliente)) continue;
      if(num !== null && numeroDoVideo(r.headline) !== num) continue;
      // mesma semana, vídeo diferente ("jan S03 vid01" × "jan S03 vid02"): não é o mesmo. Só um dos dois com vid: na dúvida, é.
      const vp = vidDoVideo(p.headline), vr = vidDoVideo(r.headline);
      if(vp !== null && vr !== null && vp !== vr) continue;
      return { ym, headline: limpo(r.headline), subcliente: limpo(r.subcliente), data: r.data };
    }
  }
  return null;
}
const dataBr = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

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
// `mesmoAssim` = o Joel confirmou de novo depois do aviso "parece já estar no Ritmo, lançado à mão".
export function lancarDoStudio(st, pedido, { atual, forcar = false, mesmoAssim = false, agora = new Date().toISOString() } = {}){
  const p = pedidoLimpo(pedido);
  if(!p) return { ok: false, motivo: 'pedido fora do formato' };
  if(!st.lancadosStudio || typeof st.lancadosStudio !== 'object') st.lancadosStudio = {};
  const livro = st.lancadosStudio;
  const ja = livro[p.chave];
  // (2026-12-06, auditoria C18) o livro diz "lançado" mas o vídeo foi apagado à mão em Lançamentos: sozinho não volta
  // (o Joel apagou de propósito); pelo botão (`forcar`), volta. Antes o botão respondia "já lançado" e nada acontecia.
  const sumiu = !!(ja && !ja.desfeito && ja.id && !achar(st, ja.cliente, ja.id));
  if(ja && !(forcar && (ja.desfeito || sumiu))) return { ok: true, repetido: true, registro: ja };
  const c = p.cliente === 'avulso' ? abaDosAvulsos(st) : (st.clients || []).find(x => x.id === p.cliente);
  if(!c) return { ok: false, motivo: 'esse cliente não está no cadastro do Ritmo' };
  // relançar o que foi apagado à mão também confere: o motivo mais comum de apagar é ter entrado repetido
  if((!forcar || (sumiu && !mesmoAssim)) && p.cliente !== 'avulso'){
    const mao = jaLancadoAMao(st, c.id, p);
    if(mao) return { ok: false, motivo: `parece já estar no Ritmo, lançado à mão em ${dataBr(mao.data)} (“${mao.headline}” · ${mao.subcliente}); se for outro vídeo, use o botão` };
  }
  const id = idDoLancamento(p.chave);
  // valor do cadastro com parseBRL (2026-12-06, auditoria C06): enquanto o campo está em edição ele fica como texto
  // ("55,00") e Number() dava 0. Cliente fixo com valor 0 não lança sozinho (pelo botão, sim).
  // valor próprio (ficha do Studio, 2026-12-10) vale exatamente o que o Joel anotou: sem o acréscimo de vídeo longo
  const valor = p.cliente === 'avulso' ? p.valor : p.valorProprio ? p.valorProprio : centavos(parseBRL(c.valorPadrao) + (p.longo ? ACRESCIMO_LONGO : 0));
  if(!forcar && p.cliente !== 'avulso' && !p.valorProprio && !(parseBRL(c.valorPadrao) > 0)) return { ok: false, motivo: 'o cliente está sem valor padrão no cadastro do Ritmo; confira o valor e use o botão' };
  // a aba: cliente com período fechado segue o período em aberto (Wide, Fábio, WAD); aba esporádica (Avulsos) ou
  // cliente que nunca fechou período vai no mês da aprovação (2026-12-06, auditoria C06: antes todo avulso caía no
  // primeiro mês que teve avulso, porque "o último mês com vídeo" nunca andava)
  const fechou = Object.keys((st.fechamentos && st.fechamentos[c.id]) || {}).some(k => periodoFechado(st, c.id, k));
  let ym = (c.tipo === 'esporadico' || !fechou) ? p.data.slice(0, 7) : periodoAberto(st, c.id, atual);
  const onde = achar(st, c.id, id);
  if(onde) ym = onde.ym; // já existe um vídeo com este id (lançado por outro aparelho): só completa o livro
  else {
    if(!st.videos) st.videos = {};
    if(!st.videos[c.id]) st.videos[c.id] = {};
    if(!st.videos[c.id][ym]) st.videos[c.id][ym] = [];
    st.videos[c.id][ym].push({ id, headline: p.headline, subcliente: p.subcliente, data: p.data, valor });
  }
  const registro = { cliente: c.id, ym, id, headline: p.headline, subcliente: p.subcliente, valor, data: p.data, ...(p.avulso ? { avulso: p.avulso } : {}),
    ...(p.valorProprio ? { valorProprio: true, padrao: centavos(parseBRL(c.valorPadrao)) } : {}),
    lancadoEm: [agora], origem: forcar ? 'forcado' : 'auto', ...(p.titulo ? { titulo: p.titulo } : {}), ...(p.criado ? { criado: p.criado } : {}) };
  livro[p.chave] = registro;
  return { ok: true, feito: true, registro };
}

// O livro como o Studio vê (2026-12-06, auditoria C18): uma CÓPIA, com `sumiu: true` nas linhas lançadas cujo vídeo
// não está mais no Ritmo (apagado à mão). Nunca muda o livro de verdade: `sumiu` é calculado na hora, não é gravado.
export function livroParaStudio(st){
  const livro = st && st.lancadosStudio;
  if(!livro || typeof livro !== 'object') return {};
  const out = {};
  for(const [chave, reg] of Object.entries(livro)){
    if(!reg || typeof reg !== 'object'){ out[chave] = reg; continue; }
    const onde = !reg.desfeito && reg.id ? achar(st, reg.cliente, reg.id) : null;
    const sumiu = !reg.desfeito && !!reg.id && !onde;
    // (2026-12-10) o valor que está no Ritmo AGORA, quando o Joel acertou à mão depois do lançamento (o livro guarda o
    // valor da hora de lançar e nunca muda): o Studio mostra e soma este
    let valorAgora = null;
    if(onde){
      const v = ((st.videos || {})[reg.cliente] || {})[onde.ym]?.[onde.idx];
      const n = v ? parseBRL(v.valor) : NaN;
      if(Number.isFinite(n) && centavos(n) !== centavos(Number(reg.valor))) valorAgora = centavos(n);
    }
    out[chave] = sumiu ? { ...reg, sumiu: true } : valorAgora !== null ? { ...reg, valorAgora } : reg;
  }
  return out;
}

// O RESUMO do livro que vai para a casca (auditoria C24, 2026-12-06). A casca só usa, de cada linha: cliente, aba (ym),
// nome, valor, desfeito, sumiu, o código do avulso e a hora do último lançamento. O resto (subcliente, título do Studio,
// datas, horas antigas) fica só no Ritmo, para o Histórico. A `marca` muda quando o resumo muda: a casca diz qual marca
// já tem (`livroVisto`) e o Ritmo só manda o resumo de novo quando ela é outra. Nada disto grava nada.
export function resumoParaStudio(st){
  const cheio = livroParaStudio(st);
  const livro = {};
  for(const chave of Object.keys(cheio).sort()){
    const r = cheio[chave];
    if(!r || typeof r !== 'object'){ livro[chave] = r; continue; }
    const horas = (Array.isArray(r.lancadoEm) ? r.lancadoEm : []).filter(h => typeof h === 'string').sort();
    livro[chave] = {
      cliente: r.cliente, ym: r.ym, headline: r.headline, valor: r.valor,
      ...(r.desfeito ? { desfeito: true } : {}), ...(r.sumiu ? { sumiu: true } : {}),
      ...(typeof r.avulso === 'string' ? { avulso: r.avulso } : {}),
      ...(horas.length ? { lancadoEm: [horas[horas.length - 1]] } : {}),
      ...(r.valorProprio ? { valorProprio: true, padrao: r.padrao } : {}),
      ...(typeof r.valorAgora === 'number' ? { valorAgora: r.valorAgora } : {}),
    };
  }
  // (2026-12-10) o valor padrão de cada cliente fixo, para o Studio mostrar "fora do padrão (R$ 50)" antes de lançar
  const padroes = {};
  for(const c of (st && Array.isArray(st.clients) ? st.clients : [])){
    if(c && c.tipo !== 'esporadico' && typeof c.id === 'string'){ const n = parseBRL(c.valorPadrao); if(Number.isFinite(n)) padroes[c.id] = centavos(n); }
  }
  return { livro, padroes, marca: marcaDe(JSON.stringify({ livro, padroes })) };
}
// impressão curta de um texto (FNV-1a de 32 bits + tamanho): só para saber se mudou, não é segurança
export function marcaDe(txt){
  let h = 0x811c9dc5;
  for(let i = 0; i < txt.length; i++){ h ^= txt.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return `${(h >>> 0).toString(36)}-${txt.length.toString(36)}`;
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
export function desfazerDoStudio(st, chave, agora = new Date().toISOString()){
  const livro = st.lancadosStudio;
  const reg = livro && livro[chave];
  if(!reg) return { ok: false, motivo: 'esse vídeo não está no livro de lançamentos' };
  if(reg.desfeito) return { ok: true, registro: reg, removido: false };
  const onde = achar(st, reg.cliente, reg.id);
  if(onde) st.videos[reg.cliente][onde.ym].splice(onde.idx, 1);
  livro[chave] = { ...reg, desfeito: true, desfeitoEm: [...(Array.isArray(reg.desfeitoEm) ? reg.desfeitoEm : []), agora] };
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
