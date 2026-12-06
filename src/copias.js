// Cópias de conflito (auditoria C18, 2026-12-06). Quando dois aparelhos mudam a mesma coisa, o Ritmo junta tudo e
// guarda a versão que não ficou inteira numa linha à parte (`<chave>-conflito-AAAA-MM-DD-hhmmss-xxxx`). Até aqui só
// dava para ver essas linhas direto no banco. Este arquivo tem só CONTAS (sem tela, sem nuvem), com testes: a tela
// de Configurações LISTA as cópias e mostra o que cada uma tem de diferente da versão atual. Nada aqui grava nada.


// "jnf-financeiro-v1-conflito-2026-12-04-205912-k3x9" → { dia: '2026-12-04', hora: '20:59' } (ou null se fora do formato)
export function quandoDaCopia(id, chave){
  const s = String(id ?? '');
  const pre = `${chave}-conflito-`;
  if(!s.startsWith(pre)) return null;
  const m = /^(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})(\d{2})-[a-z0-9]+$/.exec(s.slice(pre.length));
  return m ? { dia: m[1], hora: `${m[2]}:${m[3]}` } : null;
}

// o motivo, em português do dia a dia (o código sai do registro do cofre "motivo: cópia guardada em <id>")
export const MOTIVOS = {
  'outro-aparelho': 'Versão do outro aparelho, guardada quando os dois mudaram o mesmo item',
  'sem-base': 'Versão deste aparelho, guardada quando não deu para juntar com segurança',
  'caixa-sem-base': 'Alteração antiga deste aparelho que não tinha subido',
  'caixa-antiga': 'Alteração antiga deste aparelho que não tinha subido',
  'recuperado': 'Versão deste aparelho antes de juntar com a da nuvem',
  'antes-restaurar': 'Tudo como estava antes de restaurar um backup',
};
// procura nas linhas do cofre a que registrou esta cópia: { motivo (código), texto, aparelho } ou null
export function motivoDaCopia(id, linhasDoCofre){
  for(const l of linhasDoCofre || []){
    const r = String((l && l.resumo) ?? '');
    const i = r.indexOf(': cópia guardada em ');
    if(i < 0 || r.slice(i + ': cópia guardada em '.length).trim() !== id) continue;
    const motivo = r.slice(0, i).trim();
    return { motivo, texto: MOTIVOS[motivo] || 'Cópia guardada por segurança', aparelho: l.aparelho ? String(l.aparelho) : null };
  }
  return null;
}

// Todos os vídeos de um estado: id → { cliente, ym, headline, subcliente, valor, data }
function videosDe(st){
  const out = new Map();
  const v = (st && st.videos && typeof st.videos === 'object') ? st.videos : {};
  for(const cid of Object.keys(v)){
    const meses = v[cid] && typeof v[cid] === 'object' ? v[cid] : {};
    for(const ym of Object.keys(meses)){
      for(const r of Array.isArray(meses[ym]) ? meses[ym] : []){
        if(!r || r.id === undefined || r.id === null) continue;
        out.set(String(r.id), { cliente: cid, ym, headline: String(r.headline ?? ''), subcliente: String(r.subcliente ?? ''), valor: r.valor, data: String(r.data ?? '') });
      }
    }
  }
  return out;
}
import { parseBRL } from './puro.js';
const mesmoValor = (a, b) => parseBRL(a) === parseBRL(b);
// partes do estado comparadas só por "mudou ou não", com o nome que aparece na tela
export const PARTES = [
  ['clients', 'cadastro dos clientes'], ['fechamentos', 'fechamentos'], ['notas', 'notas emitidas'], ['metas', 'metas'],
  ['orcamentos', 'orçamentos'], ['business', 'dados da empresa'], ['meiLimiteAnual', 'limite do MEI'],
];
const igualJSON = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// O que a cópia tem de diferente da versão atual.
// { soNaCopia: [vídeo], mudados: [{ id, copia, atual }], soAgora: n, outras: ['metas', …], igual: bool }
// `soNaCopia` é o que importa: está na cópia e não está mais nos dados (pode ter sido apagado de propósito depois).
export function diferencaDaCopia(copia, atual){
  const vc = videosDe(copia), va = videosDe(atual);
  const soNaCopia = [], mudados = [];
  for(const [id, c] of vc){
    const a = va.get(id);
    if(!a){ soNaCopia.push({ id, ...c }); continue; }
    if(c.headline !== a.headline || c.subcliente !== a.subcliente || c.data !== a.data || !mesmoValor(c.valor, a.valor)) mudados.push({ id, copia: c, atual: a });
  }
  let soAgora = 0;
  for(const id of va.keys()) if(!vc.has(id)) soAgora++;
  const outras = PARTES.filter(([k]) => !igualJSON(copia && copia[k], atual && atual[k])).map(([, nome]) => nome);
  const ordem = (x, y) => (x.data < y.data ? 1 : x.data > y.data ? -1 : 0);
  soNaCopia.sort(ordem); mudados.sort((x, y) => ordem(x.copia, y.copia));
  return { soNaCopia, mudados, soAgora, outras, igual: !soNaCopia.length && !mudados.length && !soAgora && !outras.length };
}

// janela de busca no cofre em volta da hora da cópia (a linha do cofre é gravada logo depois da cópia)
export function janelaDoCofre(updatedAt, folgaMin = 10){
  const t = Date.parse(updatedAt);
  if(!Number.isFinite(t)) return null;
  return { desde: new Date(t - folgaMin * 60000).toISOString(), ate: new Date(t + folgaMin * 60000).toISOString() };
}
export const dataBrDaCopia = (q) => (q ? `${q.dia.slice(8, 10)}/${q.dia.slice(5, 7)}/${q.dia.slice(0, 4)} às ${q.hora}` : '');
