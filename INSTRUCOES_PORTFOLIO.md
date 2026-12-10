# Desenvolvimento — Portfólio de Vendas Prestige

Trabalhar no repositório GitHub `prestigecvisual/prestige-sistema`, branch `main`, publicado no Render.

## Objetivo

Transformar o atual `chaveiros.html` em uma página geral `produtos.html`, que será a primeira etapa do sistema.

O portfólio deve permitir apresentar produtos, materiais e serviços durante visitas comerciais, utilizando fotografias reais.

## Funcionalidades

1. Cadastro de produtos e serviços com nome, descrição, categoria, medidas e preços.
2. Envio de fotografias diretamente do computador ou celular, incluindo câmera e galeria.
3. Possibilidade de várias fotografias por item, com escolha da imagem principal.
4. Edição e exclusão de produtos e fotografias por usuário autorizado.
5. Consulta de preços predefinidos por CEP ou cidade.
6. Tabela de preços regionais individual para cada produto.
7. Exibição apenas do preço de venda correspondente à região, sem apresentar custos operacionais internos.
8. Seleção de produtos e quantidades para encaminhamento ao sistema existente de orçamentos e pedidos.
9. Interface responsiva para computadores e celulares.

## Armazenamento

Implementar armazenamento persistente e centralizado para produtos, preços regionais e fotografias, sem depender de `localStorage` como fonte principal.

Proteger as operações administrativas de cadastro, edição e exclusão.

## Integração

Manter o fluxo:

**Portfólio → Orçamentos/Pedidos → Recebimentos**

Preservar o `pedidos.html`, as rotas de pagamento Mercado Pago e as integrações existentes.

Antes de alterar o código, examinar a estrutura atual do repositório e identificar os arquivos e pontos de integração.

Implementar inicialmente o portfólio em arquivos próprios, sem substituir o `index.js` inteiro nem modificar as regras comerciais e financeiras existentes.

Não publicar alterações em produção antes de validar o funcionamento.
