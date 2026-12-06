// Histórico de lançamentos (Joel, 05/12/2026: mockup aprovado). Tudo o que entrou no Ritmo, do mais novo para o mais
// antigo, com quem lançou (à mão, Studio, Studio pelo botão "Lançar mesmo assim", desfeito) e os que parecem repetidos.
// Só CONTAS aqui (sem tela, sem nuvem), com testes. Nada aqui muda os dados, a não ser `marcarNaoRepetido`, que só
// ACRESCENTA uma marca em `state.naoRepetidos` (objeto de `true`: dois aparelhos marcando juntos não dão conflito).
//
// De onde sai a hora de cada lançamento (lido nos dados, nada inventado):
//   - à mão: o id do vídeo criado pelo botão leva a hora (`v_<hora em base 36>_xxxxx`)
//   - Studio: `lancadoEm` no livro (daqui pra frente); antes disso, a linha do cofre (app_historico) daquela gravação
//   - sem nenhuma das duas: fica só o dia do vídeo, sem hora
import { mesmoSubcliente, numeroDoVideo } from './studio.js';
import { parseBRL } from './puro.js';

export const ORIGENS = ['manual', 'studio', 'forcado', 'desfeito'];
const p2 = (n) => String(n).padStart(2, '0');
export const diaLocal = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const MES = /\b(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\s*s\s?\d/;
const mesDoNome = (h) => MES.exec(semAcento(h))?.[1] ?? null;
// "Semana 01 v02", "dez S01 V2" → 2 (versão entregue à parte); sem versão → 0
const versaoDoNome = (h) => Number(/(?:^|[^a-z0-9])v\s?0*(\d{1,2})(?![0-9])/.exec(semAcento(h).replace(/\b(?:video|semana|s)\s*\d+/g, ''))?.[1] ?? 0);
// o nome é só uma data ("03 12" da Fábio): não diz qual vídeo é
const soData = (h) => /^\d{1,2}[ ./-]\d{1,2}$/.test(semAcento(h));

// "v_mx54i2a3_a4687" → a hora em que o botão criou a linha (ms), ou null se o id não tem hora
const DESDE = Date.UTC(2020, 0, 1);
export function horaDoId(id, agora = Date.now()){
  const m = /^v_([0-9a-z]{7,9})_[0-9a-z]+$/.exec(String(id ?? ''));
  if(!m) return null;
  const t = parseInt(m[1], 36);
  return Number.isFinite(t) && t >= DESDE && t <= agora + 86400000 ? t : null;
}
const menor = (lista) => {
  const ts = (Array.isArray(lista) ? lista : []).map((x) => Date.parse(x)).filter(Number.isFinite);
  return ts.length ? Math.min(...ts) : null;
};

// Linhas do cofre ({ quando, aparelho, resumo }) → o que dá para saber sem abrir o conteúdo:
//   studio[slug] = { lancou: {t, aparelho}, desfez: {t, aparelho} }, manual[id] = { t, aparelho } (primeira vez vista)
export function marcasDoCofre(linhas){
  const studio = {}, manual = {};
  const ordem = (Array.isArray(linhas) ? linhas : []).filter((l) => l && Date.parse(l.quando)).sort((a, b) => Date.parse(a.quando) - Date.parse(b.quando));
  for(const l of ordem){
    const t = Date.parse(l.quando), aparelho = typeof l.aparelho === 'string' ? l.aparelho : null;
    for(const pedaco of String(l.resumo ?? '').replace(/\s*\(\+\d+\)\s*$/, '').split(' · ')){
      let m = /^lancadosStudio\/([a-z0-9-]+)\/([a-zA-Z]+)$/.exec(pedaco.trim());
      if(m){
        const s = (studio[m[1]] ??= {});
        if(m[2] === 'desfeito') s.desfez = { t, aparelho }; // a última vez que o "desfeito" mexeu
        else if(!s.lancou) s.lancou = { t, aparelho };
        continue;
      }
      m = /^videos\/[^/]+\/\d{4}-\d{2}\/#(.+)$/.exec(pedaco.trim());
      if(m && !manual[m[1]]) manual[m[1]] = { t, aparelho };
    }
  }
  return { studio, manual };
}

// Todas as entradas do histórico: os vídeos que estão no Ritmo + os lançamentos do Studio desfeitos.
// `nomeDoCliente(id)` e `cofre` (linhas lidas) são opcionais.
export function entradasDoHistorico(st, { cofre = null, agora = Date.now() } = {}){
  const livro = (st && st.lancadosStudio && typeof st.lancadosStudio === 'object') ? st.lancadosStudio : {};
  const porId = {};
  for(const [slug, reg] of Object.entries(livro)) if(reg && typeof reg === 'object' && reg.id) porId[reg.id] = { slug, reg };
  const marcas = cofre ? marcasDoCofre(cofre) : { studio: {}, manual: {} };
  const out = [];
  const videos = (st && st.videos) || {};
  for(const cid of Object.keys(videos)){
    for(const ym of Object.keys(videos[cid] || {})){
      for(const v of videos[cid][ym] || []){
        if(!v || !v.id) continue;
        const base = { key: String(v.id), id: String(v.id), cliente: cid, ym, headline: String(v.headline ?? ''), subcliente: String(v.subcliente ?? ''),
          valor: parseBRL(v.valor), data: typeof v.data === 'string' ? v.data : '' };
        const doStudio = String(v.id).startsWith('v_st_') ? porId[v.id] : null;
        if(doStudio){
          const { slug, reg } = doStudio;
          const mc = marcas.studio[slug]?.lancou;
          const t = menor(reg.lancadoEm) ?? mc?.t ?? null;
          out.push({ ...base, origem: reg.origem === 'forcado' ? 'forcado' : 'studio', slug, quando: t, criado: typeof reg.criado === 'string' ? reg.criado : null, horaDe: menor(reg.lancadoEm) ? 'livro' : mc ? 'cofre' : null,
            aparelho: mc && t === mc.t ? mc.aparelho : null, veioDe: reg.titulo ? String(reg.titulo) : null });
          continue;
        }
        const tId = horaDoId(v.id, agora), mc = marcas.manual[v.id];
        // o aparelho só vale se a linha do cofre é da criação (mesma hora do id, com folga de 2 min)
        const aparelho = mc && tId && Math.abs(mc.t - tId) < 120000 ? mc.aparelho : null;
        out.push({ ...base, origem: 'manual', quando: tId, horaDe: tId ? 'id' : null, aparelho });
      }
    }
  }
  // desfeitos: a linha do livro diz "desfeito" (ou o vídeo sumiu à mão de Lançamentos)
  const existe = new Set(out.map((e) => e.id));
  for(const [slug, reg] of Object.entries(livro)){
    if(!reg || typeof reg !== 'object' || !reg.id || existe.has(reg.id)) continue;
    const mc = marcas.studio[slug];
    const t = menor(reg.lancadoEm) ?? mc?.lancou?.t ?? null;
    out.push({ key: `d_${slug}`, id: String(reg.id), cliente: String(reg.cliente ?? ''), ym: String(reg.ym ?? ''), headline: String(reg.headline ?? ''),
      subcliente: String(reg.subcliente ?? ''), valor: parseBRL(reg.valor), data: typeof reg.data === 'string' ? reg.data : '',
      origem: 'desfeito', slug, quando: t, horaDe: menor(reg.lancadoEm) ? 'livro' : mc?.lancou ? 'cofre' : null, aparelho: null,
      veioDe: reg.titulo ? String(reg.titulo) : null, foiForcado: reg.origem === 'forcado',
      desfeitoEm: menor(reg.desfeitoEm) ?? mc?.desfez?.t ?? null, comoSaiu: reg.desfeito ? 'botao' : 'mao' });
  }
  return out.sort(ordenar);
}
// do mais novo para o mais antigo: pela hora; sem hora, pelo dia do vídeo (no fim do dia dele)
export const momento = (e) => e.quando ?? (e.data ? Date.parse(`${e.data}T23:59:59`) : 0);
function ordenar(a, b){ return momento(b) - momento(a) || String(b.key).localeCompare(String(a.key)); }
export const diaDaEntrada = (e) => (e.quando ? diaLocal(e.quando) : e.data || '');
export const mesDaEntrada = (e) => diaDaEntrada(e).slice(0, 7);

// ---------------------------------------------------------------- repetidos
// Dois vídeos que estão no Ritmo (não desfeitos), no MESMO cliente, na MESMA aba do mês e do mesmo cliente final:
//   "repetido": mesmo número ("Vídeo 08" × "Vídeo 8"; "jan S03" × "jan S03") ou, sem número, o mesmo nome
//   "conferir": um do Studio e um à mão com nomes que não dá para comparar (sem número em um deles: "Vídeo telão" ×
//               "Tv clinica"), ou mesmo número mas só um diz o mês do lote ("jan S03" × "Semana 03": pode ser dez e jan)
// O Joel pode marcar o par como "não é repetido" (fica em state.naoRepetidos[par] = true).
export const chaveDoPar = (a, b) => [String(a), String(b)].sort().join('|');
export function parDe(a, b){
  if(a.cliente !== b.cliente || a.ym !== b.ym || !mesmoSubcliente(a.subcliente, b.subcliente)) return null;
  const na = numeroDoVideo(a.headline), nb = numeroDoVideo(b.headline);
  const ma = mesDoNome(a.headline), mb = mesDoNome(b.headline);
  // o do Studio sabe quando o vídeo nasceu: lançamento à mão de antes disso é outro vídeo (outro lote)
  for(const [x, y] of [[a, b], [b, a]]){
    if(x.criado && y.origem === 'manual' && y.data && Date.parse(x.criado) && y.data < diaLocal(Date.parse(x.criado))) return null;
  }
  // dois à mão em dias diferentes: são lotes diferentes (WAD numera cada lote do 01: "Vídeo 04" de 05/11 e de 16/11).
  // Lançar duas vezes à mão acontece no mesmo dia (dois "Semana 02" da Dall'Antonia em 02/12).
  if(a.origem === 'manual' && b.origem === 'manual' && a.data !== b.data) return null;
  if(versaoDoNome(a.headline) !== versaoDoNome(b.headline)) return null; // "Semana 01" × "Semana 01 v02": entregas diferentes
  if(na !== null && nb !== null){
    if(na !== nb) return null;
    if(ma && mb && ma !== mb) return null; // "dez S03" × "jan S03": lotes diferentes
    if(!!ma !== !!mb) return 'conferir';
    return 'repetido';
  }
  if(na === null && nb === null && semAcento(a.headline) === semAcento(b.headline) && semAcento(a.headline) && !soData(a.headline)) return 'repetido';
  // do Studio × à mão, os dois sem número ("Vídeo telão" × "Tv clinica"): não dá para comparar, vale conferir.
  // Com número de um lado só ("vídeo 9" × "Tutorial produto"), são vídeos diferentes.
  const umDoStudio = (x) => x.origem === 'studio' || x.origem === 'forcado';
  if(na === null && nb === null && umDoStudio(a) !== umDoStudio(b)) return 'conferir';
  return null;
}
// key → { tipo: 'repetido'|'conferir', com: [{ key, tipo }] } (repetido vence conferir)
export function repetidos(entradas, naoRepetidos = {}){
  const vivas = (entradas || []).filter((e) => e.origem !== 'desfeito');
  const grupos = {};
  for(const e of vivas) (grupos[`${e.cliente}|${e.ym}`] ??= []).push(e);
  const out = {};
  const anotar = (x, y, tipo) => {
    const o = (out[x.key] ??= { tipo, com: [] });
    if(tipo === 'repetido') o.tipo = 'repetido';
    o.com.push({ key: y.key, tipo });
  };
  for(const lista of Object.values(grupos)){
    for(let i = 0; i < lista.length; i++){
      for(let j = i + 1; j < lista.length; j++){
        const a = lista[i], b = lista[j];
        if(naoRepetidos && naoRepetidos[chaveDoPar(a.id, b.id)]) continue;
        const tipo = parDe(a, b);
        if(!tipo) continue;
        anotar(a, b, tipo); anotar(b, a, tipo);
      }
    }
  }
  return out;
}
// Os pares de um mês (pelo dia em que entraram), cada par uma vez, guardando o mais novo dos dois.
// { pares: Map(k → { tipo, novo }), repetido: n, conferir: n }
export function paresDoMes(entradas, rep, ym){
  const todas = entradas || [];
  const porKey = Object.fromEntries(todas.map((e) => [e.key, e]));
  const pares = new Map();
  for(const e of todas){
    if(mesDaEntrada(e) !== ym) continue;
    const r = rep && rep[e.key]; if(!r) continue;
    for(const c of r.com){
      const o = porKey[c.key]; if(!o) continue;
      const k = [e.key, o.key].sort().join('|');
      if(pares.has(k)) continue;
      pares.set(k, { tipo: c.tipo, novo: momento(e) >= momento(o) ? e : o });
    }
  }
  const repetido = [...pares.values()].filter((p) => p.tipo === 'repetido').length;
  return { pares, repetido, conferir: pares.size - repetido };
}
// (auditoria C18, 2026-12-06) O aviso fora da tela Histórico: os pares do mês atual e do anterior.
// { repetido, conferir, mes } — `mes` = o mais novo dos dois que tem algum par (para a tela abrir nele), ou null.
// Roda a cada desenho da tela: só olha os grupos (cliente + aba) que têm alguma entrada desses dois meses (um par
// só existe dentro do mesmo grupo), então o resultado é o mesmo de contar tudo, com uma fração da conta.
export function alertaDeRepetidos(entradas, naoRepetidos, atual){
  const [y, m] = String(atual).split('-').map(Number);
  const anterior = m === 1 ? `${y - 1}-12` : `${y}-${p2(m - 1)}`;
  const grupos = new Set();
  for(const e of entradas || []){ const md = mesDaEntrada(e); if(md === atual || md === anterior) grupos.add(`${e.cliente}|${e.ym}`); }
  const doGrupo = (entradas || []).filter((e) => grupos.has(`${e.cliente}|${e.ym}`));
  const rep = repetidos(doGrupo, naoRepetidos || {});
  // o mesmo par pode aparecer nos dois meses (um vídeo em cada): conta uma vez só
  const todos = new Map();
  let mes = null;
  for(const ym of [atual, anterior]){
    const p = paresDoMes(doGrupo, rep, ym);
    for(const [k, v] of p.pares) if(!todos.has(k)) todos.set(k, v);
    if(!mes && p.pares.size) mes = ym;
  }
  const repetido = [...todos.values()].filter((p) => p.tipo === 'repetido').length;
  return { repetido, conferir: todos.size - repetido, mes };
}
// marca o par como "não é repetido" (só acrescenta)
export function marcarNaoRepetido(st, idA, idB){
  if(!st.naoRepetidos || typeof st.naoRepetidos !== 'object' || Array.isArray(st.naoRepetidos)) st.naoRepetidos = {};
  st.naoRepetidos[chaveDoPar(idA, idB)] = true;
}

// ---------------------------------------------------------------- filtro, dias, contas
export function filtrar(entradas, { origem = 'tudo', cliente = 'todos', busca = '', mes = null } = {}){
  // a busca ignora acento e pontuação ("dall antonia" acha "Dall'Antonia")
  const limpa = (t) => semAcento(t).replace(/[^a-z0-9]+/g, ' ').trim();
  const q = limpa(busca);
  return (entradas || []).filter((e) => (!mes || mesDaEntrada(e) === mes)
    && (origem === 'tudo' || e.origem === origem)
    && (cliente === 'todos' || e.cliente === cliente)
    && (!q || limpa(`${e.headline} ${e.subcliente} ${e.veioDe ?? ''}`).includes(q)));
}
export function contarOrigens(entradas){
  const c = { tudo: 0, manual: 0, studio: 0, forcado: 0, desfeito: 0 };
  for(const e of entradas || []){ c.tudo++; if(c[e.origem] !== undefined) c[e.origem]++; }
  return c;
}
// [{ dia, entradas, total (sem desfeitos), quantos, desfeitos }]
export function porDia(entradas){
  const out = [];
  for(const e of entradas || []){
    const dia = diaDaEntrada(e);
    let g = out[out.length - 1];
    if(!g || g.dia !== dia){ g = { dia, entradas: [], total: 0, quantos: 0, desfeitos: 0 }; out.push(g); }
    g.entradas.push(e);
    if(e.origem === 'desfeito') g.desfeitos++;
    else { g.quantos++; g.total += e.valor; }
  }
  return out;
}
// os meses que têm alguma entrada, do mais novo para o mais antigo
export function mesesDoHistorico(entradas){
  return [...new Set((entradas || []).map(mesDaEntrada).filter(Boolean))].sort().reverse();
}
