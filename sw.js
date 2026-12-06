/* Aposentado em 06/12/2026 (auditoria do Studio, C30): o Ritmo de fora virou um aviso que leva ao Studio.
   Este service worker substitui o antigo, apaga SÓ a cópia do esqueleto desta pasta
   ("ritmo-esqueleto:/mei-financeiro/:…") e se desliga. Não toca em dados: a memória do navegador (caixa de saída do
   Ritmo) fica intacta e o Ritmo de dentro do Studio, no mesmo endereço, recupera o que tiver ficado nela.
   Sem "fetch": tudo passa direto para a rede. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', ev => ev.waitUntil((async () => {
  const prefixo = 'ritmo-esqueleto:' + new URL(self.registration.scope).pathname + ':';
  try{ for(const k of await caches.keys()) if(k.startsWith(prefixo)) await caches.delete(k); }catch(e){}
  try{ await self.registration.unregister(); }catch(e){}
})()));
