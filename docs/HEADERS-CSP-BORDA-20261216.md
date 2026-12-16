# Headers de segurança e CSP — pacote borda (M2, auditoria 16/12/2026)

## Por que isto é documento, e não código

O espelho parcial **não tem** `next.config.*`, `middleware`/`proxy` nem
`vercel.json` — são justamente as peças onde headers moram, e elas não
foram auditáveis. Inventar um `next.config` aqui criaria uma configuração
"oficial" divergente da real (o oficial pode já ter headers, rewrites ou
opções que um arquivo novo sobrescreveria ao ser copiado). Por isso este
pacote entrega a especificação pronta para aplicar **no arquivo oficial
existente**, e um teste condicional
(`tests/security/headers-csp.test.ts`): se um `next.config.*` aparecer no
repositório, o teste exige os headers abaixo nele; enquanto não houver,
o teste exige este documento completo.

## Headers a declarar (todas as rotas)

| Header | Valor inicial |
| --- | --- |
| `Content-Security-Policy-Report-Only` | política abaixo (report-only primeiro) |
| `X-Frame-Options` | `DENY` (reforço do `frame-ancestors 'none'`) |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `no-referrer` (rotas com token de portal/convite/onboarding nunca vazam o token via `Referer`; aplicar global é mais simples e seguro) |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` (só depois de confirmar HTTPS em todos os subdomínios usados) |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` (ajustar se alguma tela usar) |
| `Cross-Origin-Opener-Policy` | `same-origin` |

E no `next.config` oficial: `poweredByHeader: false` e source maps de
produção desligados (`productionBrowserSourceMaps: false`, que já é o
padrão — declarar para não regredir).

## CSP inicial (report-only)

Começar **report-only**, coletar violações por alguns dias em homologação
e produção, ajustar as origens reais (Supabase, Google Drive/Fonts, o que
a tela de fato carrega) e só então trocar para
`Content-Security-Policy` (enforcing). Nunca estrear enforcing direto:
uma origem esquecida quebra tela em produção.

```text
default-src 'self';
script-src 'self';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob: https:;
font-src 'self' data:;
connect-src 'self' https://*.supabase.co wss://*.supabase.co;
frame-ancestors 'none';
base-uri 'self';
form-action 'self';
object-src 'none';
upgrade-insecure-requests
```

Notas de ajuste esperadas ao coletar os reports:

- `script-src`: o Next pode exigir `'unsafe-inline'`/nonce conforme a
  versão e o uso de scripts inline; preferir nonce do framework a abrir
  `'unsafe-inline'` permanente. O JWT vive em memória JS, então
  `script-src` é a contenção principal contra XSS — não afrouxar sem
  registrar o porquê.
- `style-src 'unsafe-inline'`: editores (Tiptap) e estilos inline do
  React costumam exigir; manter até haver alternativa.
- `connect-src`: incluir só as origens reais chamadas do navegador
  (Supabase REST/realtime, eventual API do Drive). Nada de `*`.
- `img-src https:` é o ponto mais aberto; estreitar para os domínios de
  avatar/Drive quando os reports mostrarem quais são.
- Report endpoint: apontar `report-uri`/`report-to` para uma rota
  própria que só registra (sem dado pessoal) ou serviço de coleta, se
  houver; sem endpoint, os reports só aparecem no console do navegador.

## Rotas com token na URL

Portal do indicador, convite e onboarding carregam token na URL:
`Referrer-Policy: no-referrer` (acima) + limpar o token da URL após
validar (`history.replaceState`) para ele não ficar no histórico nem ser
copiado por engano. A limpeza é mudança de tela e entra junto quando as
páginas oficiais dessas rotas estiverem no espelho.

## Como aplicar quando o config oficial estiver disponível

1. Abrir o `next.config.*` oficial (ou `vercel.json`/`middleware`, onde
   os headers já viverem — um lugar só, não três).
2. Adicionar os headers acima via `headers()` com `source: '/(.*)'`,
   mantendo o que já existir.
3. Deploy em homologação, navegar pelas telas principais e ler os
   reports de CSP no console; ajustar origens.
4. Produção em report-only por alguns dias; sem violação legítima,
   trocar para enforcing.
5. O teste condicional passa a cobrar os headers no config — se alguém
   remover, a suíte acusa.
