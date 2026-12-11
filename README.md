# JC Emp Gestor

Gestão de motoboys e entregas para lojas: despacho de pedidos, cadastro de
lojas, motoboys, bairros e taxas, com Painel Master e emissão de NFS-e.

## O que faz

- **Despacho** — pedidos com status Em Rota / Entregue / Cancelado, sem duplicar pedido
- **Cadastros** — lojas (até 4 por login), motoboys, empresas, bairros e taxas
- **Gestores** — cada admin cadastra gestores que operam o sistema (despacho,
  motoboys, lojas, bairros e taxas); o gestor não vê dashboard, relatórios,
  empresas nem Painel Master
- **Painel Master** — ativa e desativa logins de admin de loja, vê clientes
  cadastrados e relatórios de faturamento
- **Notas Fiscais** — NFS-e de serviço por loja e mês, somando só as corridas
  entregues; a loja solicita e o master autoriza ou recusa no Painel Master
- **Recuperação de senha** — "Esqueci minha senha" na tela de login, com
  código liberado pelo master; troca de senha para o usuário logado

## Como acessar

Site no ar: https://rogerionegocios682-pixel.github.io/jcemp_1.2/

- **Primeiro acesso:** crie o acesso de administrador na tela inicial.
- **Login de loja:** cada loja tem seu próprio acesso; novos cadastros nascem
  pendentes e só entram depois de liberados pelo master.
- **Acesso Master:** botão próprio na tela de login, só para o administrador
  do sistema.

## Tecnologias

- HTML / JavaScript / Tailwind CSS
- Banco compartilhado Neon (Postgres) + API serverless na Vercel
- GitHub Pages (front) — dados sincronizados entre aparelhos

## Status

Em uso — v1.7 (dezembro/2026). Banco compartilhado, NFS-e e perfil Gestor
já em produção.
