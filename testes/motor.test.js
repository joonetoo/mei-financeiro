// Motor de salvar do Ritmo (auditoria C31, 06/12/2026): loadState, caixa de saída, flushSave, juntarComNuvem,
// persist e puxarSeMudou só tinham sido testados à mão. Estes testes rodam O CÓDIGO DE VERDADE do src/main.js (o
// teste recorta as funções do arquivo, sem cópia nem mudança), com uma nuvem de mentira na memória, um localStorage
// de mentira e relógios que o teste controla. Nada sai do computador. Se alguém mudar o nome ou a ordem dos trechos
// no main.js, o teste para logo no começo dizendo qual marca não achou.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mergeState, deepEq, juntarCaixa, pareceEstado } from '../src/sync.js';
import { repararLancados } from '../src/studio.js';
import * as P from '../src/puro.js';

const FONTE = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
function trecho(de, ate){
  const i = FONTE.indexOf(de);
  assert.ok(i >= 0, `marca não encontrada no main.js: ${de}`);
  assert.equal(FONTE.indexOf(de, i + 1), -1, `marca repetida no main.js: ${de}`);
  const j = FONTE.indexOf(ate, i);
  assert.ok(j > i, `marca não encontrada no main.js: ${ate}`);
  return FONTE.slice(i, j);
}
const MOTOR = [
  trecho('function defaultState(){', '/* ---------------- storage ---------------- */'),
  trecho('function outboxKey(){', '/* ---- cofre (app_historico)'),
  trecho('async function loadState(){', '// Se o app for pra segundo plano'),
].join('\n');

const CHAVE = 'teste-motor';

// ---------- a nuvem de mentira (mesmo contrato do window.storage do main.js) ----------
function criarNuvem(){
  const linhas = new Map(); // id → { data: json, updated_at }
  let relogio = Date.parse('2026-12-06T10:00:00Z');
  const carimbo = () => new Date(relogio += 1000).toISOString();
  const n = {
    linhas, gravacoes: 0, emVoo: 0, maxEmVoo: 0,
    falharLeitura: 0,        // quantas leituras seguidas falham
    falharGravacao: false,   // a rede cai na gravação
    perderResposta: false,   // grava na nuvem mas a resposta não chega (uma vez)
    falharCopia: false,      // a cópia de segurança (set) falha
    portao: null,            // quando é uma promessa, a gravação espera por ela (gravação lenta)
    pôr(id, obj){ linhas.set(id, { data: JSON.stringify(obj), updated_at: carimbo() }); },
    ler(id){ const l = linhas.get(id); return l ? JSON.parse(l.data) : null; },
    copias(){ return [...linhas.keys()].filter(k => k.startsWith(CHAVE + '-conflito-')); },
    async get(key){
      if(n.falharLeitura > 0){ n.falharLeitura--; return { failed: true }; }
      const l = linhas.get(key);
      return l ? { value: l.data, updatedAt: l.updated_at } : { value: null };
    },
    async getStamp(key){
      if(n.falharLeitura > 0){ n.falharLeitura--; return { failed: true }; }
      const l = linhas.get(key);
      return { updatedAt: l ? l.updated_at : null };
    },
    async setIfUnchanged(key, value, esperado){
      n.emVoo++; n.maxEmVoo = Math.max(n.maxEmVoo, n.emVoo);
      try{
        if(n.portao) await n.portao;
        if(n.falharGravacao) throw new Error('rede caiu');
        const l = linhas.get(key);
        if(!esperado){ if(l) return { conflict: true }; }
        else if(!l || l.updated_at !== esperado) return { conflict: true };
        n.gravacoes++;
        const novo = { data: value, updated_at: carimbo() };
        linhas.set(key, novo);
        if(n.perderResposta){ n.perderResposta = false; throw new Error('prazo estourou (mas gravou)'); }
        return { ok: true, updatedAt: novo.updated_at };
      }finally{ n.emVoo--; }
    },
    async existeComPrefixo(prefixo){ return [...linhas.keys()].some(k => k.startsWith(prefixo)); },
    async set(key, value){
      if(n.falharCopia) throw new Error('não gravou a cópia');
      linhas.set(key, { data: value, updated_at: carimbo() });
    },
  };
  return n;
}

// ---------- localStorage de mentira (o mesmo aparelho é compartilhado entre "abas") ----------
function criarAparelho(){
  const m = new Map();
  return {
    m,
    get length(){ return m.size; },
    key(i){ return [...m.keys()][i] ?? null; },
    getItem(k){ return m.has(k) ? m.get(k) : null; },
    setItem(k, v){ m.set(k, String(v)); },
    removeItem(k){ m.delete(k); },
  };
}

// ---------- uma "aba" do Ritmo rodando o motor de verdade ----------
function abrirAba(nuvem, aparelho, aba = 'aba1'){
  const timers = [];
  let seq = 0;
  const relogios = {
    setTimeout(f){ const id = ++seq; timers.push({ id, f }); return id; },
    clearTimeout(id){ const i = timers.findIndex(t => t.id === id); if(i >= 0) timers.splice(i, 1); },
  };
  const registros = [];
  const ui = { toast: null, conflito: null, copias: null };
  const montar = new Function(
    'deps',
    `const { mergeState, deepEq, juntarCaixa, pareceEstado, repararLancados, P, localISO, window, document, localStorage,
            setTimeout, clearTimeout, console, ui, registros, TAB_ID } = deps;
     const STORAGE_KEY = ${JSON.stringify(CHAVE)};
     const NOTAS_SEED = {"2025": [], "2026": []};
     const REAL_YEAR = '2026', REAL_MONTH = '12';
     function monthKey(year, m){ return year + '-' + m; }
     function ddmm(iso){ const [,m,d] = iso.split('-'); return d + '/' + m; }
     let state = null, saveTimer = null, lastSyncedAt = null, baseJson = null, dirty = false;
     let saveMode = 'saved', appCarregado = false;
     const LS = { outbox: 'jnf-outbox:' + STORAGE_KEY + ':', conflito: 'ritmo-conflito-aviso:' + STORAGE_KEY };
     function lsGet(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }
     function lsSet(k, v){ try{ localStorage.setItem(k, v); return true; }catch(e){ return false; } }
     function lsDel(k){ try{ localStorage.removeItem(k); }catch(e){} }
     function setSaveIndicator(m){ saveMode = m; }
     function historicoDaGravacao(){}
     function registrarHistorico(l){ registros.push(l); }
     function renderPreserveFocus(){}
     async function backupIfNeeded(){}
     ${MOTOR}
     return {
       get state(){ return state; }, set state(v){ state = v; },
       get dirty(){ return dirty; }, get saveMode(){ return saveMode; },
       get baseJson(){ return baseJson; }, get lastSyncedAt(){ return lastSyncedAt; },
       set appCarregado(v){ appCarregado = v; },
       loadState, flushSave, juntarComNuvem, persist, puxarSeMudou, outboxKey,
     };`
  );
  const silencio = { error(){}, warn(){}, log(){} };
  const motor = montar({
    mergeState, deepEq, juntarCaixa, pareceEstado, repararLancados, P, localISO: P.localISO,
    window: { storage: nuvem }, document: { activeElement: null }, localStorage: aparelho,
    setTimeout: relogios.setTimeout, clearTimeout: relogios.clearTimeout, console: silencio, ui, registros, TAB_ID: aba,
  });
  // roda as esperas (debounce de 300 ms, nova tentativa de 5 s) uma por vez, na ordem em que foram marcadas
  async function andar(max = 40){
    for(let i = 0; i < max; i++){
      await new Promise(r => setImmediate(r));
      const t = timers.shift();
      if(!t){ await new Promise(r => setImmediate(r)); if(!timers.length) return; continue; }
      t.f();
    }
    await new Promise(r => setImmediate(r)); // deixa a última espera que rodou terminar
  }
  return { motor, ui, registros, timers, andar };
}

// a promessa vira o erro dela (ou null), já tratada na hora
const erroDe = (p) => p.then(() => null, (e) => e);

// um estado válido com um vídeo e uma meta
function estado({ meta = 8000, videos = [] } = {}){
  return {
    business: { nomeFantasia: 'Joel Filmes', razaoSocial: '', cnpj: '', pix: '', email: '', telefone: '', apelido: '' },
    meiLimiteAnual: 81000,
    clients: [{ id: 'wide', nome: 'WIDE MEDIA', valorPadrao: 50, tipo: 'fixo', diaFechamento: 4, cnpj: '' }],
    clientOrder: ['wide'],
    videos: { wide: { '2026-12': videos } },
    notas: { '2025': [], '2026': [] }, notasYears: ['2025', '2026'],
    metas: { '2026-12': meta }, fechamentos: {}, orcamentos: [], lancadosStudio: {},
  };
}
const video = (id, headline) => ({ id, headline, subcliente: 'Cliente', data: '2026-12-05', valor: 50 });
const caixasNoAparelho = (ap) => [...ap.m.keys()].filter(k => k.startsWith(`jnf-outbox:${CHAVE}:`) && !k.endsWith(':base'));

// ================= abrir =================
test('abrir: leitura que falha 4 vezes não vira "banco vazio" e nada é gravado', async () => {
  const nuvem = createNuvemCom(estado());
  const antes = nuvem.linhas.get(CHAVE).data;
  nuvem.falharLeitura = 4;
  const { motor, andar } = abrirAba(nuvem, criarAparelho());
  const p = erroDe(motor.loadState());
  await andar();
  assert.match(String(await p), /load-failed/);
  assert.equal(nuvem.gravacoes, 0);
  assert.equal(nuvem.linhas.get(CHAVE).data, antes);
  assert.equal(motor.state, null);
});

test('abrir: leitura que falha 2 vezes e depois responde abre normal, sem gravar', async () => {
  const nuvem = createNuvemCom(estado({ meta: 9000 }));
  nuvem.falharLeitura = 2;
  const { motor, andar } = abrirAba(nuvem, criarAparelho());
  const p = motor.loadState();
  await andar();
  await p;
  assert.equal(motor.state.metas['2026-12'], 9000);
  assert.equal(nuvem.gravacoes, 0);
});

test('abrir: linha que sumiu mas tem backup/cópia não começa do zero (erro, nada gravado)', async () => {
  const nuvem = criarNuvem();
  nuvem.pôr(`${CHAVE}-backup-3`, estado());
  const { motor, andar } = abrirAba(nuvem, criarAparelho());
  const p = erroDe(motor.loadState());
  await andar();
  assert.match(String(await p), /load-failed/);
  assert.equal(nuvem.linhas.has(CHAVE), false);
});

test('abrir: linha com formato estranho é falha, nunca é sobrescrita', async () => {
  const nuvem = criarNuvem();
  nuvem.pôr(CHAVE, { qualquer: 'coisa' });
  const antes = nuvem.linhas.get(CHAVE).data;
  const { motor, andar } = abrirAba(nuvem, criarAparelho());
  const p = erroDe(motor.loadState());
  await andar();
  assert.match(String(await p), /load-failed/);
  assert.equal(nuvem.linhas.get(CHAVE).data, antes);
});

test('abrir: primeiro uso de verdade (sem linha e sem rastro) cria o estado inicial', async () => {
  const nuvem = criarNuvem();
  const { motor, andar } = abrirAba(nuvem, criarAparelho());
  const p = motor.loadState();
  await andar();
  await p;
  assert.ok(pareceEstado(nuvem.ler(CHAVE)));
  assert.equal(motor.saveMode, 'saved');
});

// ================= gravar =================
function createNuvemCom(st){ const n = criarNuvem(); n.pôr(CHAVE, st); return n; }
async function abrir(nuvem, aparelho = criarAparelho(), aba){
  const a = abrirAba(nuvem, aparelho, aba);
  const p = a.motor.loadState(); await a.andar(); await p;
  a.motor.appCarregado = true;
  return a;
}

test('gravar: edição sobe, indicador "salvo" e a caixa de saída do aparelho é limpa', async () => {
  const nuvem = createNuvemCom(estado());
  const ap = criarAparelho();
  const { motor, andar } = await abrir(nuvem, ap);
  motor.state.metas['2026-12'] = 9500;
  const p = motor.persist();
  assert.equal(caixasNoAparelho(ap).length, 1, 'a edição fica no aparelho na hora');
  await andar(); await p;
  assert.equal(nuvem.ler(CHAVE).metas['2026-12'], 9500);
  assert.equal(motor.saveMode, 'saved');
  assert.equal(motor.dirty, false);
  assert.equal(caixasNoAparelho(ap).length, 0);
});

test('gravar: rede caiu → "erro ao salvar", a edição fica no aparelho e sobe sozinha quando a rede volta', async () => {
  const nuvem = createNuvemCom(estado());
  const ap = criarAparelho();
  const { motor, andar, timers } = await abrir(nuvem, ap);
  nuvem.falharGravacao = true;
  motor.state.metas['2026-12'] = 7000;
  motor.persist();
  await andar(2);
  assert.equal(motor.saveMode, 'error');
  assert.equal(motor.dirty, true);
  assert.equal(caixasNoAparelho(ap).length, 1);
  assert.equal(nuvem.ler(CHAVE).metas['2026-12'], 8000);
  assert.ok(timers.length >= 1, 'nova tentativa marcada');
  nuvem.falharGravacao = false;
  await andar();
  assert.equal(nuvem.ler(CHAVE).metas['2026-12'], 7000);
  assert.equal(motor.saveMode, 'saved');
  assert.equal(caixasNoAparelho(ap).length, 0);
});

test('gravar: só uma gravação em voo por vez; edição feita no meio sobe depois, sem voltar atrás', async () => {
  const nuvem = createNuvemCom(estado());
  const { motor, andar } = await abrir(nuvem);
  let abrirPortao; nuvem.portao = new Promise(r => { abrirPortao = r; });
  motor.state.metas['2026-12'] = 1;
  motor.persist();
  await andar(2); // a primeira está presa no portão
  motor.state.metas['2026-12'] = 2;
  motor.persist();
  await andar(2);
  motor.state.metas['2026-12'] = 3;
  motor.persist();
  await andar(2);
  abrirPortao(); nuvem.portao = null;
  await andar();
  assert.equal(nuvem.maxEmVoo, 1);
  assert.equal(nuvem.ler(CHAVE).metas['2026-12'], 3);
  assert.equal(motor.dirty, false);
  assert.equal(motor.saveMode, 'saved');
});

test('gravar: outro aparelho mudou outra coisa → junta as duas, nada se perde, sem cópia', async () => {
  const nuvem = createNuvemCom(estado({ videos: [video('v1', 'semana 01')] }));
  const { motor, andar } = await abrir(nuvem);
  // "o celular" lança um vídeo direto na nuvem
  const doCelular = nuvem.ler(CHAVE); doCelular.videos.wide['2026-12'].push(video('v2', 'semana 02')); nuvem.pôr(CHAVE, doCelular);
  // "o Mac" muda a meta, ainda com a versão velha
  motor.state.metas['2026-12'] = 9000;
  const p = motor.persist(); await andar(); await p;
  const final = nuvem.ler(CHAVE);
  assert.equal(final.metas['2026-12'], 9000);
  assert.deepEqual(final.videos.wide['2026-12'].map(v => v.id), ['v1', 'v2']);
  assert.equal(nuvem.copias().length, 0);
  assert.equal(motor.saveMode, 'saved');
});

test('gravar: os dois mudaram o MESMO campo → fica o daqui e o de lá é guardado numa cópia ANTES', async () => {
  const nuvem = createNuvemCom(estado());
  const { motor, andar, ui, registros } = await abrir(nuvem);
  const doCelular = nuvem.ler(CHAVE); doCelular.metas['2026-12'] = 5555; nuvem.pôr(CHAVE, doCelular);
  motor.state.metas['2026-12'] = 9000;
  const p = motor.persist(); await andar(); await p;
  assert.equal(nuvem.ler(CHAVE).metas['2026-12'], 9000);
  const [copia] = nuvem.copias();
  assert.ok(copia, 'cópia de conflito criada');
  assert.equal(nuvem.ler(copia).metas['2026-12'], 5555, 'a cópia guarda a versão do outro aparelho');
  assert.ok(ui.conflito, 'aviso de conflito na tela');
  assert.ok(registros.some(r => r.acao === 'conflito' && r.resumo.includes(copia)));
});

test('gravar: cópia de conflito que não grava → nada muda nem é sobrescrito; tenta de novo depois', async () => {
  const nuvem = createNuvemCom(estado());
  const { motor, andar } = await abrir(nuvem);
  const doCelular = nuvem.ler(CHAVE); doCelular.metas['2026-12'] = 5555; nuvem.pôr(CHAVE, doCelular);
  nuvem.falharCopia = true;
  motor.state.metas['2026-12'] = 9000;
  motor.persist(); await andar(3);
  assert.equal(nuvem.ler(CHAVE).metas['2026-12'], 5555, 'a versão do outro aparelho não foi sobrescrita');
  assert.equal(motor.saveMode, 'error');
  assert.equal(motor.state.metas['2026-12'], 9000, 'a edição daqui continua');
  nuvem.falharCopia = false;
  await andar();
  assert.equal(nuvem.ler(CHAVE).metas['2026-12'], 9000);
  assert.equal(nuvem.ler(nuvem.copias()[0]).metas['2026-12'], 5555);
});

test('gravar: resposta perdida (gravou mas não soube) não vira conflito nem cópia', async () => {
  const nuvem = createNuvemCom(estado());
  const { motor, andar, ui } = await abrir(nuvem);
  nuvem.perderResposta = true;
  motor.state.metas['2026-12'] = 4321;
  motor.persist(); await andar();
  assert.equal(nuvem.ler(CHAVE).metas['2026-12'], 4321);
  assert.equal(nuvem.copias().length, 0);
  assert.equal(ui.conflito, null);
  assert.equal(motor.saveMode, 'saved');
  assert.equal(motor.dirty, false);
});

test('gravar: resposta perdida e nova edição antes de tentar de novo → sem conflito falso, fica a edição mais nova', async () => {
  const nuvem = createNuvemCom(estado());
  const { motor, andar, ui } = await abrir(nuvem);
  nuvem.perderResposta = true;
  motor.state.metas['2026-12'] = 4321;
  motor.persist(); await andar(1);
  assert.equal(motor.saveMode, 'error');
  assert.equal(nuvem.ler(CHAVE).metas['2026-12'], 4321, 'chegou lá, só a resposta se perdeu');
  motor.state.metas['2026-12'] = 5000; // mexeu de novo antes da nova tentativa
  motor.persist(); await andar();
  assert.equal(nuvem.ler(CHAVE).metas['2026-12'], 5000);
  assert.equal(nuvem.copias().length, 0, 'não guardou cópia de "conflito" consigo mesmo');
  assert.equal(ui.conflito, null);
  assert.equal(motor.saveMode, 'saved');
});

test('gravar: primeiro uso aqui e outro aparelho criou a linha antes → guarda o daqui à parte e fica com a da nuvem', async () => {
  const nuvem = criarNuvem();
  const { motor, andar, ui } = abrirAba(nuvem, criarAparelho());
  const p = motor.loadState();
  // enquanto este abre pela primeira vez, o outro aparelho cria a linha
  nuvem.pôr(CHAVE, estado({ meta: 6000, videos: [video('vx', 'do outro')] }));
  await andar(); await p;
  assert.equal(motor.state.videos.wide['2026-12'][0].id, 'vx');
  assert.equal(nuvem.ler(CHAVE).videos.wide['2026-12'][0].id, 'vx', 'a linha do outro aparelho ficou intacta');
  assert.equal(nuvem.copias().length, 1);
  assert.ok(ui.conflito);
});

test('juntarComNuvem: nuvem fora do ar lança erro e não mexe em nada', async () => {
  const nuvem = createNuvemCom(estado());
  const { motor } = await abrir(nuvem);
  motor.state.metas['2026-12'] = 1234;
  const antes = JSON.stringify(motor.state);
  nuvem.falharLeitura = 1;
  await assert.rejects(motor.juntarComNuvem(), /nuvem-indisponivel/);
  assert.equal(JSON.stringify(motor.state), antes);
});

// ================= caixa de saída =================
function deixarCaixa(ap, aba, { t, base, st, baseAt }){
  const k = `jnf-outbox:${CHAVE}:${aba}`;
  ap.setItem(k, JSON.stringify({ t, baseAt, state: JSON.stringify(st) }));
  if(base !== undefined) ap.setItem(k + ':base', base);
  return k;
}

test('caixa de saída: edição que ficou no aparelho sobe ao reabrir, junto com o que o outro aparelho fez', async () => {
  const nuvem = createNuvemCom(estado({ videos: [video('v1', 'semana 01')] }));
  const base = nuvem.linhas.get(CHAVE).data;
  const ap = criarAparelho();
  const local = JSON.parse(base); local.metas['2026-12'] = 9900;
  const caixaEm = Date.parse(nuvem.linhas.get(CHAVE).updated_at) + 500;
  deixarCaixa(ap, 'abaVelha', { t: caixaEm, base, st: local, baseAt: nuvem.linhas.get(CHAVE).updated_at });
  // depois, o celular lançou um vídeo
  const doCelular = nuvem.ler(CHAVE); doCelular.videos.wide['2026-12'].push(video('v2', 'semana 02')); nuvem.pôr(CHAVE, doCelular);
  const { motor, andar } = abrirAba(nuvem, ap, 'abaNova');
  const p = motor.loadState(); await andar(); await p;
  assert.equal(motor.dirty, true, 'tem o que subir');
  await motor.flushSave(); await andar();
  const final = nuvem.ler(CHAVE);
  assert.equal(final.metas['2026-12'], 9900);
  assert.deepEqual(final.videos.wide['2026-12'].map(v => v.id), ['v1', 'v2']);
  assert.equal(caixasNoAparelho(ap).length, 0, 'a caixa velha só sai depois da nuvem confirmar');
});

test('caixa de saída: a caixa velha fica no aparelho até a nuvem confirmar', async () => {
  const nuvem = createNuvemCom(estado());
  const base = nuvem.linhas.get(CHAVE).data;
  const ap = criarAparelho();
  const local = JSON.parse(base); local.metas['2026-12'] = 9900;
  deixarCaixa(ap, 'abaVelha', { t: Date.now(), base, st: local });
  const { motor, andar } = abrirAba(nuvem, ap, 'abaNova');
  nuvem.falharGravacao = true;
  const p = motor.loadState(); await andar(); await p;
  await motor.flushSave(); await andar(2);
  assert.ok(ap.getItem(`jnf-outbox:${CHAVE}:abaVelha`), 'caixa velha ainda no aparelho');
  nuvem.falharGravacao = false;
  await andar();
  assert.equal(nuvem.ler(CHAVE).metas['2026-12'], 9900);
  assert.equal(ap.getItem(`jnf-outbox:${CHAVE}:abaVelha`), null);
});

test('caixa de saída antiga e a nuvem foi gravada bem depois no mesmo campo → vale a nuvem; a do aparelho vai para a cópia', async () => {
  const nuvem = createNuvemCom(estado({ meta: 8000 }));
  const base = nuvem.linhas.get(CHAVE).data;
  const ap = criarAparelho();
  const local = JSON.parse(base); local.metas['2026-12'] = 1111;
  deixarCaixa(ap, 'abaVelha', { t: Date.parse(nuvem.linhas.get(CHAVE).updated_at) - 3600e3, base, st: local });
  const doMac = nuvem.ler(CHAVE); doMac.metas['2026-12'] = 2222; nuvem.pôr(CHAVE, doMac); // refeito no Mac depois
  const { motor, andar, ui } = abrirAba(nuvem, ap, 'abaNova');
  const p = motor.loadState(); await andar(); await p;
  assert.equal(motor.state.metas['2026-12'], 2222);
  const [copia] = nuvem.copias();
  assert.equal(nuvem.ler(copia).metas['2026-12'], 1111, 'a edição antiga do aparelho ficou guardada');
  assert.equal(ui.conflito.tipo, 'caixa-antiga');
});

test('caixa de saída sem base: a versão do aparelho vai para uma cópia e o app fica com a da nuvem', async () => {
  const nuvem = createNuvemCom(estado({ meta: 8000 }));
  const ap = criarAparelho();
  deixarCaixa(ap, 'abaVelha', { t: Date.now(), st: estado({ meta: 1111 }) }); // sem ':base'
  const { motor, andar, ui } = abrirAba(nuvem, ap, 'abaNova');
  const p = motor.loadState(); await andar(); await p;
  assert.equal(motor.state.metas['2026-12'], 8000);
  const [copia] = nuvem.copias();
  assert.equal(nuvem.ler(copia).metas['2026-12'], 1111);
  assert.equal(ui.conflito.tipo, 'caixa-sem-base');
  assert.equal(caixasNoAparelho(ap).length, 0);
  assert.equal(nuvem.gravacoes, 0, 'a linha principal não foi regravada');
});

test('caixa de saída: se a cópia de segurança não grava, o app NÃO abre e a caixa fica intacta', async () => {
  const nuvem = createNuvemCom(estado());
  const ap = criarAparelho();
  const k = deixarCaixa(ap, 'abaVelha', { t: Date.now(), st: estado({ meta: 1111 }) });
  const guardada = ap.getItem(k);
  nuvem.falharCopia = true;
  const { motor, andar } = abrirAba(nuvem, ap, 'abaNova');
  const p = erroDe(motor.loadState()); await andar();
  assert.match(String(await p), /não gravou a cópia/);
  assert.equal(ap.getItem(k), guardada);
  assert.equal(nuvem.gravacoes, 0);
});

test('caixa de saída igual à nuvem ou sem edição: só é limpa, nada sobe', async () => {
  const nuvem = createNuvemCom(estado());
  const base = nuvem.linhas.get(CHAVE).data;
  const ap = criarAparelho();
  deixarCaixa(ap, 'a1', { t: 1, base, st: JSON.parse(base) });
  deixarCaixa(ap, 'a2', { t: 2, base: '', st: JSON.parse(base) });
  const { motor, andar } = abrirAba(nuvem, ap, 'abaNova');
  const p = motor.loadState(); await andar(); await p;
  assert.equal(motor.dirty, false);
  assert.equal(caixasNoAparelho(ap).length, 0);
  assert.equal(nuvem.gravacoes, 0);
  assert.equal(nuvem.copias().length, 0);
});

// ================= puxar =================
test('puxar: sem edição pendente, pega a versão nova do outro aparelho', async () => {
  const nuvem = createNuvemCom(estado());
  const { motor } = await abrir(nuvem);
  const doCelular = nuvem.ler(CHAVE); doCelular.metas['2026-12'] = 7777; nuvem.pôr(CHAVE, doCelular);
  await motor.puxarSeMudou();
  assert.equal(motor.state.metas['2026-12'], 7777);
  assert.equal(nuvem.gravacoes, 0);
});

test('puxar: com edição pendente não troca nada (a gravação é que junta)', async () => {
  const nuvem = createNuvemCom(estado());
  const { motor, andar } = await abrir(nuvem);
  const doCelular = nuvem.ler(CHAVE); doCelular.videos.wide['2026-12'].push(video('v9', 'do celular')); nuvem.pôr(CHAVE, doCelular);
  motor.state.metas['2026-12'] = 4000;
  const p = motor.persist();
  await motor.puxarSeMudou();
  assert.equal(motor.state.metas['2026-12'], 4000, 'a edição daqui não foi trocada pela nuvem');
  await andar(); await p;
  const final = nuvem.ler(CHAVE);
  assert.equal(final.metas['2026-12'], 4000);
  assert.equal(final.videos.wide['2026-12'][0].id, 'v9');
});

test('puxar: antes de o app abrir de vez não faz nada', async () => {
  const nuvem = createNuvemCom(estado());
  const { motor } = await abrir(nuvem);
  motor.appCarregado = false;
  const doCelular = nuvem.ler(CHAVE); doCelular.metas['2026-12'] = 7777; nuvem.pôr(CHAVE, doCelular);
  await motor.puxarSeMudou();
  assert.equal(motor.state.metas['2026-12'], 8000);
});

test('o recorte do main.js tem as peças esperadas (falha se o motor mudar de lugar)', () => {
  for(const f of ['async function flushSave', 'async function juntarComNuvem', 'async function recuperarCaixaDeSaida', 'function persist', 'async function puxarSeMudou'])
    assert.ok(MOTOR.includes(f), f);
  assert.ok(deepEq({ a: 1 }, { a: 1 }));
});
