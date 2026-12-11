# Plano — NFS-e fiscal para MEI no JC Emp Gestor (jcemp_1.2)

**Data:** 11/12/2026 · **Status:** plano detalhado — NADA implementado.
**Decisão do Rogerio:** NF fiscal **com certificado**, clientes são **MEIs**,
e é só para **notas fiscais de serviço (NFS-e)** — nada de NF-e de produto.
**Base:** plano anterior em `plano-nf.md` (modelo interno, fluxo e cálculo
por loja/mês). Este documento detalha só a parte **fiscal**.

> **Aviso:** este plano é técnico/operacional, não é orientação contábil.
> Antes de emitir a primeira nota fiscal de verdade, o contador de cada
> cliente precisa validar CNAE, município, inscrição municipal e o modelo
> emitente × tomador. Regras mudam — conferir no portal oficial
> (https://www.gov.br/nfse) e na prefeitura antes de subir para produção.

---

## 1. O que é a NFS-e do MEI, em resumo

- **NFS-e de padrão nacional** é a nota fiscal de serviço eletrônica única
  para todo o Brasil. O MEI prestador de serviço emite **obrigatoriamente**
  pelo **Emissor Nacional** (portal https://www.gov.br/nfse) desde
  **01/09/2023** (Resolução CGSN nº 169/2022).
- A partir de **01/01/2026**, a Lei Complementar nº 214/2025 (reforma
  tributária) obriga os municípios a compartilhar as notas com o
  **Ambiente de Dados Nacional (ADN)**. ME/EPP do Simples Nacional passaram
  a emitir exclusivamente pelo Emissor Nacional desde **01/11/2026**
  (Resolução CGSN nº 191/2026). O MEI já estava nessa regra desde 2023.
- **Quando o MEI é obrigado a emitir:** sempre que o tomador é pessoa
  jurídica (CNPJ). Para pessoa física, só se o cliente pedir.
- **Não é NF-e de produto:** quem vende mercadoria emite NF-e/NFC-e pela
  SEFAZ do estado — fora do escopo deste plano, por decisão do Rogerio.

## 2. O ponto que precisa ser decidido antes de tudo: quem emite para quem?

No JC Emp há três papéis e a NFS-e só tem dois lados (prestador e tomador).
É preciso fechar este modelo com o Rogerio e o contador, porque ele muda
todo o resto:

| Modelo | Prestador (emitente) | Tomador | Quando faz sentido |
|---|---|---|---|
| **A — recomendado** | **Motoboy MEI** (cada motoboy) | **Loja** que contratou as entregas | O motoboy prestou o serviço de entrega; a loja paga e precisa da nota. Uma NFS-e **por motoboy + por loja + por mês**. |
| B | **Loja MEI** | Cliente final / empresa que contratou a loja | Só se a loja vende o serviço de entrega a terceiros. Não é o caso típico do JC Emp. |
| C | **JC Emp** (Rogerio) | Loja | Só se o JC Emp for o prestador do serviço (contrata os motoboys e revende a entrega). Hoje o sistema não modela isso. |

**Recomendação: modelo A.** O total por loja/mês que o JC Emp já calcula
vira o resumo de cada NFS-e, mas a nota em si é **por motoboy**:
`1 motoboy MEI → 1 loja → 1 mês = 1 NFS-e` (ou mais de uma, se o mês for
fracionado). Uma única nota por loja somando vários motoboys **não funciona**
no fiscal, porque cada nota tem um só prestador (um só CNPJ emitente).

**Pergunta pendente nº 1:** confirmar com o Rogerio se os motoboys são
MEIs (modelo A) ou se as lojas MEIs é que vão emitir (e para quem).

## 3. MEI, SIMEI e ISS — o que muda no cálculo

- **DAS fixo, sem imposto por nota.** O MEI optante pelo SIMEI paga um
  valor fixo por mês, independentemente de quantas notas emitir:
  em **2026, R$ 86,05/mês** para quem só presta serviço
  (R$ 81,05 de INSS — 5% do salário mínimo de R$ 1.621 — + **R$ 5,00
  de ISS**). Quem também vende produto paga R$ 87,05.
- **ISS não é percentual na nota do MEI.** O ISS do MEI é o valor fixo
  de R$ 5,00 dentro do DAS; o tomador **não pode reter ISS** do MEI
  (art. 21, § 4º, IV, LC 123/2006). Na NFS-e do MEI não se destaca
  alíquota de ISS como se fosse empresa do Simples comum.
  - Atenção: a tabela nacional da NFS-e traz **5% de ISS para Ipojuca**
    nos serviços comuns — essa é a alíquota do cadastro municipal para
    empresas em geral, **não** a do MEI no SIMEI. Confirmar com o
    contador/prefeitura como fica o campo na nota do MEI de Ipojuca.
- **Limite de faturamento do MEI (receita bruta):**
  - 2026: **R$ 81.000/ano** (R$ 6.750/mês proporcional no ano de abertura)
  - 2027: **R$ 110.000** · a partir de 2028: **R$ 140.000**
    (LC nº 238/2026; Resoluções CGSN nº 190 e nº 195/2026)
  - Excesso de até 20% (até R$ 97.200 em 2026): continua MEI até dezembro,
    vira microempresa em 1º de janeiro do ano seguinte e paga DAS de
    excesso (4,61% sobre o excedente, no caso de serviços).
  - **Consequência prática:** o JC Emp deve somar as NFS-e emitidas no ano
    por motoboy MEI e **alertar ao se aproximar do teto** — passar do
    limite desenquadra o MEI.
- **DASN-SIMEI:** declaração anual até **31 de maio**, com a receita bruta
  do ano anterior (obrigatória mesmo sem faturamento).
- **Reforma tributária (2027 em diante):** as Resoluções CGSN nº 190/2026
  e nº 195/2026 acrescentam valores de CBS/IBS ao DAS a partir de 2027.
  O padrão nacional da NFS-e já traz os campos de IBS/CBS. O sistema
  precisa acompanhar essa transição — não travar alíquota/ISS no código.

## 4. CNAE e códigos do serviço de entrega

- **CNAE de referência: 5320-2/02 — Serviços de entrega rápida.**
  Ocupações MEI ligadas a ele (Anexo XI da Res. CGSN nº 140/2018):
  **Motoboy independente** e **Bikeboy (ciclista mensageiro) independente**.
  (Há fontes citando 5320-2/01 para malote em rota fixa — não é o caso da
  entrega por pedido; confirmar o CNAE exato de cada motoboy com o contador.)
- **Item da LC 116/2003: 26.01** — coleta, remessa ou entrega de
  correspondências, documentos, objetos, bens ou valores
  (código nacional **260101**; 260102 é courier, só se for o caso).
- **NBS de referência: 1.0702.00.00** (entrega comum; 1.0703.00.00 é
  remessa expressa).
- **Pré-requisitos do motoboy (fora do sistema, mas bloqueiam a emissão):**
  CNH com observação EAR (Exerce Atividade Remunerada), curso de motofrete
  quando exigido, moto regularizada conforme o município.

## 5. Certificado digital — o que é obrigatório e o que não é

| Situação | Certificado necessário? |
|---|---|
| MEI emite **à mão no portal** (Emissor Nacional web/app) | **Não.** Entra com conta **gov.br nível Prata ou Ouro** (Bronze não entra), ou usuário/senha do portal. Gratuito. |
| MEI emite **pelo sistema integrado / API** (o caso do JC Emp) | **Sim, obrigatório.** O XML da nota (DPS) precisa ser assinado com certificado **ICP-Brasil A1 ou A3**. Na prática, para API usa-se **e-CNPJ A1** (arquivo .pfx instalado no servidor). A3 em cartão/token não serve para assinar no servidor. |
| **e-CPF do titular** no lugar do e-CNPJ | **Não substitui.** O e-CPF serve para login gov.br e para atuar como procurador; a assinatura da nota como pessoa jurídica exige o **e-CNPJ do CNPJ emitente**. |
| Rogerio/master assinar nota de cliente com o certificado dele | **Não pode.** Cada emitente assina com o **próprio** e-CNPJ A1. Alternativa legal: **procuração eletrônica** ao contador (ou ao Rogerio, se ele for procurador), com certificado do procurador — decisão jurídica/contábil, não técnica. |

- **Custo de referência (dez/2026, varia por certificadora):**
  e-CNPJ A1 MEI, 12 meses, **≈ R$ 139,90/ano por CNPJ**
  (e-CNPJ A1 comum ≈ R$ 149,90). É um custo **por motoboy MEI emitente**,
  não um custo único do sistema. Renovação anual; certificado vencido
  bloqueia a emissão até renovar — o sistema deve alertar antes do vencimento.
- **Segurança (regra dura):** arquivo .pfx e senha do certificado **nunca**
  vão para o repositório GitHub, para o `localStorage` nem para o front-end.
  Assinatura acontece **só no back-end** (servidor), com o certificado
  guardado em cofre seguro (ex.: variável de ambiente/secret do provedor).
  Vazamento de .pfx + senha permite emitir nota em nome do MEI.

## 6. Cadastro municipal e o caso de Ipojuca / Porto de Galinhas

- **Cadastro no Emissor Nacional (por MEI, uma vez):** acessar
  https://www.gov.br/nfse, entrar com gov.br Prata/Ouro, conferir os dados
  do prestador (CNPJ, razão social, endereço, atividade/CNAE) e os dados
  do serviço. Sem esse cadastro conferido, a API rejeita a nota.
- **Inscrição municipal e alvará:** cada MEI precisa de inscrição
  municipal no município onde presta o serviço e alvará válido. O JC Emp
  precisa guardar: **inscrição municipal, município (código IBGE),
  endereço completo, CEP, telefone e e-mail**.
- **Ipojuca (código IBGE 2607208):** o município **aderiu ao Ambiente
  Nacional** da NFS-e, mas as fontes divergem sobre o Emissor Nacional
  estar habilitado para todos os regimes na cidade. O consenso das fontes
  é: **MEI e Simples Nacional emitem pelo Emissor Nacional** em Ipojuca;
  outros regimes usam o sistema da prefeitura. **Confirmar na prefeitura
  de Ipojuca antes da primeira emissão** — e repetir a checagem para cada
  município novo da região (Porto de Galinhas é distrito de Ipojuca;
  Carneiros é Tamandaré; Maragogi é AL — cada um tem sua situação).
- **Regra prática:** o sistema deve ter uma tabela de municípios com a
  situação (Emissor Nacional habilitado? sistema próprio?) e **não deixar
  emitir** para município sem situação confirmada.

## 7. Dados que o JC Emp precisa guardar (por emitente e por tomador)

Hoje o sistema só tem `empresas(nome, cnpj)` e `lojas(nome, empresaId,
telefone, donoId)` — insuficiente para NFS-e. Campos a incluir:

**Emitente (motoboy MEI — e, se for o caso, loja MEI):**
CNPJ, razão social, nome fantasia, inscrição municipal, endereço completo
(logradouro, número, complemento, bairro, cidade/UF, CEP), telefone,
e-mail, CNAE principal (5320-2/02), item LC 116 (26.01), regime tributário
(SIMEI), município de prestação (código IBGE), status do certificado
A1 (válido até / vencido / ausente), conta gov.br (nível), cadastro no
Emissor Nacional conferido (sim/não + data).

**Tomador (loja):** CNPJ/CPF, razão social/nome, inscrição municipal ou
estadual (se houver), endereço completo, e-mail (para envio da nota).
Sem tomador com CNPJ válido, a nota de PJ não sai.

**Por NFS-e:** competência (ex.: 2026-12), data de emissão, descrição do
serviço, quantidade de corridas, valor total, chave de acesso, número da
NFS-e, código de verificação, link/QR de consulta, XML e PDF guardados,
status (ver fluxo), motivo de recusa/cancelamento, quem autorizou e quando.

## 8. Fluxo proposto — com autorização do master

1. **Admin da loja / motoboy** abre "Notas Fiscais", escolhe
   **motoboy + loja + mês em exercício** → o sistema mostra o resumo
   calculado (corridas ENTREGUE do mês, Σ `valorTaxa`, ticket médio,
   total no ano do MEI com alerta de teto) e toca **"Solicitar emissão"**.
   Status: `AGUARDANDO_MASTER`.
2. **Master (Painel Master)** vê as solicitações pendentes (nova seção
   "Notas Fiscais" com contador), confere motoboy, loja, mês, totais e o
   detalhamento por corrida, e **Autoriza** ou **Recusa com motivo**.
   A autorização é **por motoboy + loja + mês**. Sem autorização, o botão
   de emitir não aparece.
3. Com autorização, o emitente (ou o sistema, com o certificado dele)
   toca **"Emitir NFS-e"** → o back-end monta a DPS, assina com o
   **e-CNPJ A1 do emitente**, transmite ao Ambiente Nacional e, se
   autorizado, devolve número, chave de acesso, QR e PDF/XML.
   Status: `EMITIDA`. O período é **congelado** (snapshot de totais +
   lista de pedidos; edições posteriores não alteram a nota).
4. **Sem segunda NFS-e** para o mesmo motoboy + loja + mês (salvo
   cancelamento/substituição com motivo). Cancelamento só pelo master,
   com motivo, e fica registrado.
5. Master acompanha todas as NFS-e (por loja, motoboy, mês, total) e o
   acumulado no ano de cada MEI no Painel Master.

**Limite importante:** a autorização do master no JC Emp é um **portão
interno**. Ela não substitui a autorização fiscal — a nota só existe
depois que o Ambiente Nacional autoriza (chave de acesso emitida). E o
master **não consegue emitir nota de um cliente sem o certificado dele**
(ou procuração) — ver seção 5.

## 9. Arquitetura — pré-requisito: sair do navegador antes da NF fiscal

A NF fiscal **não pode** ser feita no sistema atual (só `localStorage`):

- Solicitação feita no celular da loja **não aparece** no Painel Master
  do Rogerio em outro aparelho; autorização dada num aparelho não vale
  no outro; numeração sequencial e congelamento de período não têm
  controle central.
- Certificado .pfx **não pode** ficar no navegador/front-end.

**Ordem obrigatória:**
1. **Migrar o JC Emp para banco compartilhado** (plano já preparado:
   Vercel + Neon, igual ao TurismoOS) — cadastros, logins, ativações e
   solicitações passam a valer em qualquer aparelho.
2. **Back-end fiscal** (API na Vercel ou serviço separado): recebe a
   solicitação autorizada, monta a DPS, assina com o e-CNPJ A1 do
   emitente (guardado em cofre), transmite à API do Ambiente Nacional,
   grava retorno (chave, número, XML, PDF) e registra auditoria.
3. **Homologação antes de produção:** testar em ambiente de homologação
   da NFS-e Nacional com CNPJ de teste; só depois ligar a produção.
4. **Regras de segurança:** idempotência (não emitir duas vezes o mesmo
   mês), trava de duplicidade, log de quem autorizou/emitido, expiração
   de autorização, alerta de certificado a vencer.

## 10. Estimativa de esforço e custo

Valores indicativos — confirmar com contador e certificadora; não são
orçamento fechado.

| Item | Esforço / custo |
|---|---|
| Migração para banco compartilhado (pré-requisito) | Projeto à parte, já planejado (Vercel + Neon) |
| Cadastro fiscal no sistema (campos de emitente/tomador, município, certificado) + fluxo solicitar → master autoriza → emitir (interno, sem transmitir) | Desenvolvimento médio; testar como cliente antes de subir |
| Integração com a API do Ambiente Nacional (DPS, assinatura A1, envio, retorno, PDF/XML, cancelamento, consulta) | Desenvolvimento maior; exige homologação e contador acompanhando |
| Certificado e-CNPJ A1 por MEI emitente | ≈ R$ 139,90/ano por CNPJ (referência dez/2026) |
| Contador (validação de CNAE, município, inscrição, DASN, procuração se houver) | A combinar com o contador de cada cliente |
| Alternativa: usar um emissor/API fiscal terceirizado em vez de integrar direto ao governo | Mensalidade por volume de notas (varia por fornecedor); reduz o desenvolvimento, mas cria dependência e custo recorrente |
| Manutenção anual | Renovação de certificados, acompanhamento da reforma tributária (IBS/CBS) e das mudanças do padrão nacional |

**Fases sugeridas:** (1) banco compartilhado; (2) cadastro fiscal +
fluxo de autorização no Painel Master, gerando rascunho/PDF interno para
conferência, **sem transmitir**; (3) homologação da transmissão com 1 MEI
piloto (1 motoboy + 1 loja); (4) produção para os demais, um município
por vez.

## 11. Riscos e travas

- Emitir com **tomador ou CNAE errado** → nota inválida e retrabalho.
- **Ultrapassar o teto do MEI** (R$ 81 mil em 2026) sem perceber →
  desenquadramento; o sistema deve alertar e travar acima de um limite
  configurável.
- **Certificado vencido ou ausente** → emissão bloqueada na hora; alertar
  com 30/15/7 dias de antecedência.
- **Município sem Emissor Nacional habilitado** (ex.: checar Ipojuca) →
  não emitir até confirmar o canal correto.
- **Reforma tributária:** campos de IBS/CBS entram no padrão nacional;
  não fixar alíquotas no código — ler da tabela do município/serviço.
- **Duplicidade:** mesma competência emitida duas vezes (falha de rede,
  duplo clique) → idempotência e trava por motoboy+loja+mês.
- **Segurança:** .pfx/senha fora do repositório e do front-end, sempre.

## 12. Decisões pendentes (para o Rogerio + contador)

1. Confirmar o modelo: **motoboy MEI emite para a loja** (modelo A)?
2. Quem é o tomador quando a loja é MEI — a loja emite para quem?
3. Só corridas **ENTREGUE** entram na NFS-e? (recomendado: sim)
4. Existe **comissão/retenção do JC Emp** sobre as taxas? Qual valor?
5. NFS-e **por motoboy+loja+mês** (recomendado) ou outro agrupamento?
6. O master autoriza **por solicitação** ou quer liberação geral por
   cliente/motoboy?
7. Cada MEI já tem **e-CNPJ A1**? Se não, quem providencia e paga?
8. Os MEIs já têm **inscrição municipal e cadastro no Emissor Nacional**
   conferidos? Em quais municípios (Ipojuca, Tamandaré, Maragogi…)?
9. **Procuração eletrônica** ao contador (ou ao Rogerio) — vai existir?
10. Começar por **1 MEI piloto** em homologação antes de abrir para todos?

## Fontes consultadas (11/12/2026)

- Portal Nacional da NFS-e: https://www.gov.br/nfse
- Res. CGSN nº 169/2022 (MEI no Emissor Nacional desde 01/09/2023);
  Res. CGSN nº 191/2026 (Simples Nacional no padrão nacional desde
  01/11/2026); LC nº 214/2025 (ADN a partir de 01/01/2026);
  LC nº 238/2026 e Res. CGSN nº 190/2026 e nº 195/2026 (tetos e DAS 2027–2028)
- Receita Federal — DAS MEI 2026 (serviços: R$ 86,05) e limite R$ 81 mil
- CNAE 5320-2/02 (Motoboy/Bikeboy independente), LC 116/2003 item 26.01
- Situação de Ipojuca no padrão nacional (fontes divergem sobre o Emissor
  Nacional habilitado — confirmar na prefeitura)
