# Plano — Emissão de NF no JC Emp Gestor (jcemp_1.2)

**Data:** 11/12/2026 · **Status:** implementado em 11/12/2026 (v1.5) — ver seção 9.
**Objetivo do Rogerio:** cada loja (admin da loja) emite a NF do mês em exercício,
somando os totais de corridas; a permissão de emitir NF passa pelo Painel Master
(o Rogerio libera).

---

## 1. O que já existe no código e pode ser reaproveitado

Analisado `index.html` (~3.290 linhas, clone em `~/workspace/jcemp-1.2/`).

| Recurso | Estado atual |
|---|---|
| Pedido/corrida | `pedidos[]`: `numeroPedido`, `codigoPedido`, `lojaId`, `bairroId`, `valorTaxa`, `motoboyId`, `status` (EM_ROTA / ENTREGUE / CANCELADO), `despachadoEm` (ISO), `donoId` |
| Cálculo de totais | Já existe o padrão: filtrar por período + `status !== 'CANCELADO'` e somar `valorTaxa` (dashboard, relatório, Painel Master). Relatório já tem preset mensal (dia 1 até hoje) e exportação em PDF via jsPDF |
| Valor ao motoboy | `motoboy.valorCorrida` (fixo por corrida) ou, se nulo, `valorTaxa` do pedido — regra já usada no relatório por motoboy |
| Empresa/loja | `empresas[]`: só `nome` + `cnpj`. `lojas[]`: `nome`, `empresaId`, `telefone`, `donoId` |
| Usuário/admin da loja | `usuarios[]`: `nome`, `email`, `senha`, `role: ADMIN_LOJA`, `statusAcesso` (PENDENTE / LIBERADO / BLOQUEADO), até 4 lojas por login (`MAX_LOJAS_POR_LOGIN`) |
| Painel Master | Só Rogerio (master, `rogerionegocios682@gmail.com`): lista clientes, Ativar/Desativar, faturamento por cliente (soma de `valorTaxa` não cancelado), redefinir senha |
| **NF / fiscal** | **Não existe nada**: nenhum campo de nota, imposto, série, certificado ou integração |

## 2. Como calcular os totais por loja/mês (regra proposta)

Base: `pedidos` da loja, com `despachadoEm` dentro do mês de competência
(ex.: 01/12/2026 00:00 → 31/12/2026 23:59) e `status !== 'CANCELADO'`.
Cancelar não soma; EM_ROTA conta? **Definir com o Rogerio** — recomendado:
só **ENTREGUE** entra na NF (corrida de fato prestada); EM_ROTA fica de fora
e aparece como "pendente" no resumo.

Por loja + mês:
- **Quantidade de corridas** = nº de pedidos válidos
- **Total das taxas (base da NF)** = Σ `valorTaxa`
- **Total a pagar aos motoboys** = Σ por pedido: `motoboy.valorCorrida` se
  definido, senão `valorTaxa` (mesma regra do relatório atual)
- **Ticket médio** = total ÷ quantidade
- **Comissão/retenção do JC Emp** (se houver): **a definir** — hoje não existe
  nenhum percentual no sistema. Sem isso, a NF soma só as taxas.
- Detalhe por pedido na NF (anexo): nº, código, data, motoboy, bairro, taxa.

Atenção: hoje `valorTaxa` é a taxa do bairro no momento do despacho
(copiada para o pedido), então mudar a taxa do bairro depois não altera
corridas antigas — bom para a NF. Mas não há trava contra editar/excluir
pedido depois de emitido: **a NF emitida deve congelar o período**
(registrar snapshot dos totais + lista de pedidos; edições posteriores não
alteram a NF já emitida).

## 3. Modelo da NF (campos)

Nova coleção `notasFiscais[]` no banco local:

| Campo | Origem |
|---|---|
| `id`, `numero` (sequencial por emitente), `serie` | gerado pelo sistema |
| `competencia` (ex.: 2026-12), `dataEmissao` | mês em exercício + data de emissão |
| `lojaId`, `adminLojaId` (dono) | cadastro da loja |
| `emitente`: razão social, CNPJ, endereço, telefone, e-mail | **FALTA** — hoje empresa só tem nome + CNPJ (e no autocadastro o CNPJ fica vazio) |
| `tomador`: quem recebe a NF (a empresa/loja cliente? o motoboy? a plataforma?) | **A DEFINIR — pergunta 1** |
| `itens`: 1 item consolidado ("Serviços de entrega — dez/2026 — N corridas") + anexo com o detalhamento por corrida | calculado |
| `quantidadeCorridas`, `totalTaxas`, `totalMotoboys`, `ticketMedio` | calculado (seção 2) |
| `status`: RASCUNHO → AGUARDANDO_MASTER → AUTORIZADA → EMITIDA → CANCELADA | fluxo (seção 4) |
| `autorizadoPor` (master), `autorizadoEm`, `motivoRecusa` | master |
| `pdf` / snapshot dos dados | gerado na emissão (jsPDF, como os relatórios atuais) |

## 4. Fluxo proposto (solicitar → master aprova → emite)

1. **Admin da loja** abre "Notas Fiscais", escolhe loja + mês em exercício →
   o sistema mostra o resumo calculado (corridas, totais) e ele toca
   **"Solicitar emissão"**. Status: AGUARDANDO_MASTER.
2. **Master (Painel Master)** vê solicitações pendentes (nova aba/seção
   "Notas Fiscais" com contador), confere loja, mês, totais e o detalhamento,
   e **Autoriza** ou **Recusa com motivo**.
3. Com autorização, o admin da loja toca **"Emitir NF"** → número/serie
   atribuídos, PDF gerado e baixado, status EMITIDA e período congelado
   (não permite segunda NF para a mesma loja + mês; cancelamento só pelo
   master, com motivo, e fica registrado).
4. Master acompanha todas as NFs emitidas (por loja, mês, total) no Painel
   Master — igual ao faturamento por cliente que já existe.

### O que o master autoriza — modelo recomendado
- **Por loja + por mês** (cada solicitação é uma NF de uma loja em um mês).
- Sem limite de valor por padrão; se o Rogerio quiser, dá para por
  **teto mensal por loja** ou **limite de NFs por mês** — a definir.
- Autorização expira? Recomendado: vale para aquela competência; se o mês
  virar sem emitir, precisa solicitar de novo.

## 5. O que falta de dados (cadastro)

Hoje **não dá para emitir NF completa** porque falta:
- **Emitente:** endereço completo da empresa/loja (logradouro, número,
  bairro, cidade/UF, CEP), inscrição municipal/estadual — hoje só há nome,
  CNPJ (muitas vezes vazio) e telefone da loja.
- **Tomador:** quem é o tomador da NF? (a loja que contratou as entregas?
  o cliente final? o próprio JC Emp?) — sem isso não dá para montar o
  documento.
- **Dados fiscais do emitente:** regime tributário (Simples Nacional? MEI?),
  alíquota de ISS, CNAE do serviço, município do prestador — necessários
  para qualquer NF de serviço.
- **Numeração/série:** definir série inicial e próximo número por emitente
  (não pode repetir nem pular sem controle).

Ação: incluir esses campos no cadastro da empresa/loja (e obrigar o
preenchimento antes da primeira solicitação de NF).

## 6. Pergunta decisiva — NF fiscal real ou documento interno?

> **Sem certificado digital (e-CNPJ A1/A3) e sem integração com a prefeitura/
> SEFAZ, NÃO existe NF-e/NFS-e fiscal válida.** O que o sistema consegue
> gerar sozinho é um **recibo/relatório de prestação de serviços em PDF**
> (com número, totais e detalhamento) — útil para controle interno e para o
> cliente comprovar o mês, mas **sem validade fiscal**.

Opções:
- **A — Recibo interno (rápido, sem custo):** PDF com layout de NF, número
  sequencial interno, totais e anexo de corridas. Deixar claro no documento
  que não é NF-e/NFS-e fiscal.
- **B — NFS-e fiscal real (complexo):** exige certificado digital do emitente,
  cadastro na prefeitura de cada município, integração com o provedor da
  prefeitura (cada cidade tem um sistema diferente) e contador. Custo e prazo
  bem maiores; não dá para fazer só no front-end local.

**Perguntar ao Rogerio qual das duas ele quer.** Recomendação: começar pela
opção A (recibo/NF interna com autorização do master) e, se ele quiser a
fiscal depois, tratar como projeto separado com contador.

## 7. Outras perguntas para o Rogerio

1. NF é recibo interno (opção A) ou NFS-e fiscal com certificado (opção B)?
2. Quem é o **tomador** da NF — a loja/empresa que contratou, o motoboy, ou outro?
3. Quem é o **emitente** — cada loja emite sua NF, ou o JC Emp emite uma NF
   única cobrando as lojas? (muda todo o modelo)
4. Entram só corridas **ENTREGUE** ou também EM_ROTA? Canceladas nunca entram.
5. Existe **comissão/retenção do JC Emp** sobre as taxas? Qual % ou valor?
6. A NF é **por loja** ou **por empresa** (várias lojas juntas)?
7. Numeração: qual série e número inicial?
8. O master autoriza **por loja+mês** (recomendado) ou quer liberar geral por
   cliente (ex.: "loja X pode emitir sempre")?
9. Precisa de **ISS/alíquota** no documento? Qual regime tributário das lojas?
10. Endereço/CNPJ das lojas: ele (ou as lojas) preenche no cadastro antes de emitir?

## 8. Limitação conhecida (não muda com a NF)

Tudo continua em `localStorage` (só no navegador de cada aparelho) até a
migração para banco compartilhado. Consequência direta para a NF: uma
solicitação feita no celular da loja **não aparece** no Painel Master do
Rogerio em outro aparelho, e a autorização dada num aparelho não vale no
outro. Se a NF for para valer entre aparelhos, a migração para banco
compartilhado (plano já preparado) precisa vir junto — ou antes.

## 9. Implementado em 11/12/2026 (v1.5)

- Cadastro fiscal do MEI por empresa (Cadastros → Empresas → Dados Fiscais
  do MEI): CNPJ, inscrição municipal, CNAE, endereço completo, regime
  SIMEI fixo, telefone/e-mail e registro informativo do certificado
  e-CNPJ A1 (nome, validade, CNPJ vinculado — sem upload de .pfx e sem
  campo de senha). Mínimo obrigatório (CNPJ, inscrição municipal, CNAE,
  endereço, cidade/UF) exigido antes da primeira solicitação.
- Tela "Notas Fiscais" (admin da loja): loja + mês, resumo só com corridas
  ENTREGUE (qtd, soma de valorTaxa, soma do repasse ao motoboy pela regra
  existente, ticket médio, detalhe por pedido) e "Solicitar emissão" →
  AGUARDANDO_MASTER. Uma só NF por loja+mês (RECUSADA/CANCELADA liberam
  nova solicitação).
- Painel Master: seção "Notas Fiscais" com contador de pendentes (KPI +
  selo no menu), Autorizar / Recusar com motivo, Cancelar com motivo.
- Emissão: "Emitir NF" (só com autorização) atribui número sequencial por
  emitente + série "1" (controle `proximoNumeroNF` na empresa) e gera PDF
  via jsPDF com emitente MEI, tomador = loja contratante, item consolidado
  + anexo por corrida, totais e o aviso de registro interno.
- Snapshot congelado na solicitação: totais + lista de pedidos + dados do
  emitente/tomador; edições posteriores de pedidos não alteram NF emitida.
- Fluxo: RASCUNHO → AGUARDANDO_MASTER → AUTORIZADA (ou RECUSADA) →
  EMITIDA → CANCELADA (só master, com motivo).
- Migração em `localStorage` só adiciona `notasFiscais[]` vazia e campos
  fiscais vazios; nenhum dado existente é apagado. Limitação do mesmo
  navegador/aparelho avisada nas telas e no PDF.
- Pendente: transmissão fiscal à prefeitura com certificado real,
  integração com a prefeitura e banco compartilhado.
