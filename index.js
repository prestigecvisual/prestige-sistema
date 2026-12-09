const express = require('express');
const mercadopago = require('mercadopago');
const cors = require('cors');
const crypto = require('crypto');
const path = require('path');
const app = express();
const {
    criarUrlAutorizacao,
    trocarCodigoPorTokens,
    gerarState,
    obterAccessTokenDropbox,
    salvarPedidoDropbox
} = require('./dropbox-service');
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

app.post(
    '/api/pedidos/salvar-dropbox',
    express.raw({
        type: 'application/pdf',
        limit: '15mb'
    }),
    async (req, res) => {
        try {
            if (!Buffer.isBuffer(req.body) || !req.body.length) {
                return res.status(400).json({
                    success: false,
                    message: 'PDF não recebido.'
                });
            }

            const nomePedido = String(
                req.query.nome || `pedido-${Date.now()}`
            ).replace(/[\\/:*?"<>|]/g, '_').slice(0, 100);

            const resultado = await salvarPedidoDropbox(
                `${nomePedido}.pdf`,
                req.body
            );

            return res.json({
                success: true,
                message: 'Pedido salvo no Dropbox.',
                caminho: resultado.path_display
            });
        } catch (erro) {
            console.error('Erro ao salvar pedido:', erro.message);

            return res.status(500).json({
                success: false,
                message: 'Não foi possível salvar o pedido.'
            });
        }
    }
);


// ========== CREDENCIAIS DEFINITIVAS PRODUÇÃO ==========
const ACCESS_TOKEN = process.env.MERCADOPAGO_ACCESS_TOKEN;
const PUBLIC_KEY = process.env.MERCADOPAGO_PUBLIC_KEY;

// Configurar Mercado Pago
mercadopago.configure({
    access_token: ACCESS_TOKEN
});

console.log('🚀 Modo PRODUÇÃO ativado!');
console.log('⚠️  Transações REAIS com dinheiro!');

function generateIdempotencyKey() {
    return crypto.randomBytes(16).toString('hex');
}

// ========== FUNÇÕES DE CÁLCULO ==========

// FUNÇÃO PARA CALCULAR DESCONTO DO PIX
function calcularDescontoPix(valorTotal) {
    if (valorTotal <= 250) {
        return { percentual: 0, valor: 0 };
    } else if (valorTotal >= 251 && valorTotal <= 350) {
        const percentual = 1.5;
        return { percentual, valor: valorTotal * (percentual / 100) };
    } else if (valorTotal >= 351 && valorTotal <= 500) {
        const percentual = 2;
        return { percentual, valor: valorTotal * (percentual / 100) };
    } else {
        const percentual = 2.5;
        return { percentual, valor: valorTotal * (percentual / 100) };
    }
}

// FUNÇÃO PARA CALCULAR TAXA DO CARTÃO
function calcularTaxaCartao(valorTotal, metodo, parcelas = 1) {
    let percentual = 0;
    
    if (metodo === 'debito') {
        percentual = 0;
    } else if (metodo === 'credito_avista') {
        percentual = 0;
    } else if (metodo === 'credito_parcelado') {
        percentual = 6 + (parcelas - 1) * 0.5;
    }
    
    return {
        percentual,
        valor: valorTotal * (percentual / 100),
        valorFinal: valorTotal + (valorTotal * (percentual / 100))
    };
}

// CÁLCULO DO DESCONTO NEGOCIADO
function calcularDescontoNegociado(valor, frete, desconto) {
    const produtos = Number(valor);
    const entrega = Number(frete);
    const abatimento = Number(desconto);

    if (
        !Number.isFinite(produtos) ||
        !Number.isFinite(entrega) ||
        !Number.isFinite(abatimento) ||
        produtos <= 0 ||
        entrega < 0 ||
        abatimento < 0
    ) {
        throw new Error('Valores inválidos.');
    }

    const totalOriginal = Math.round(
        (produtos + entrega) * 100
    ) / 100;

    if (abatimento > totalOriginal) {
        throw new Error('Desconto superior ao valor do pedido.');
    }

    const valorFinal = Math.round(
        (totalOriginal - abatimento) * 100
    ) / 100;

    return {
        totalOriginal,
        desconto: abatimento,
        valorFinal
    };
}

// CONSULTAR DESCONTO AUTORIZADO PARA UM PEDIDO
function consultarDescontoAutorizado(pedido, autorizacoes) {
    if (typeof pedido !== 'string' || !pedido.trim()) {
        throw new Error('Número do pedido obrigatório.');
    }

    const autorizacao = autorizacoes.get(pedido);

    if (!autorizacao || autorizacao.status !== 'APROVADO') {
        return 0;
    }

    return autorizacao.valor;
}

// ========== ROTAS DA API ==========

// ROTA PIX COM DESCONTO
app.post('/api/pix', async (req, res) => {
    try {
        let { valor, frete = 0 } = req.body;
        const valorTotal = valor + frete;
        
        const desconto = { percentual: 0, valor: 0 };
        const valorComDesconto = valorTotal;
        
        const payment_data = {
            transaction_amount: Number(valorComDesconto.toFixed(2)),
            description: 'Pedido Prestige Store',
            payment_method_id: 'pix',
            payer: {
                email: 'cliente@prestige.com.br'
            }
        };
        
        const idempotencyKey = generateIdempotencyKey();
        const response = await mercadopago.payment.create(payment_data, { idempotencyKey });
        
        const pixData = response.body.point_of_interaction.transaction_data;
        
        res.json({
            status: 'ok',
            metodo: 'pix',
            valor_original: valorTotal,
            desconto: {
                percentual: desconto.percentual,
                valor: desconto.valor
            },
            valor_final: valorComDesconto,
            qr_code: pixData.qr_code,
            qr_code_base64: pixData.qr_code_base64,
            payment_id: response.body.id
        });
        
    } catch (error) {
        console.error('Erro PIX:', error.message);
        res.status(500).json({ erro: error.message });
    }
});

// ROTA CARTÃO DE DÉBITO
app.post('/api/debito', async (req, res) => {
    try {
        let { valor, frete = 0, token_card } = req.body;
        const valorTotal = valor + frete;
        
        const taxa = calcularTaxaCartao(valorTotal, 'debito');
        
        const payment_data = {
            transaction_amount: Number(taxa.valorFinal.toFixed(2)),
            description: 'Pedido Prestige Store - Débito',
            payment_method_id: 'debit_card',
            payer: {
                email: 'cliente@prestige.com.br'
            },
            token: token_card,
            installments: 1
        };
        
        const idempotencyKey = generateIdempotencyKey();
        const response = await mercadopago.payment.create(payment_data, { idempotencyKey });
        
        res.json({
            status: 'ok',
            metodo: 'debito',
            valor_original: valorTotal,
            taxa: {
                percentual: taxa.percentual,
                valor: taxa.valor
            },
            valor_final: taxa.valorFinal,
            payment_id: response.body.id,
            status_pagamento: response.body.status
        });
        
    } catch (error) {
        console.error('Erro Débito:', error.message);
        res.status(500).json({ erro: error.message });
    }
});

// ROTA CARTÃO DE CRÉDITO
app.post('/api/credito', async (req, res) => {
    try {
        let { valor, frete = 0, token_card, parcelas = 1 } = req.body;
        const valorTotal = valor + frete;
        
        const tipo = parcelas === 1 ? 'credito_avista' : 'credito_parcelado';
        const taxa = calcularTaxaCartao(valorTotal, tipo, parcelas);
        
        const payment_data = {
            transaction_amount: Number(taxa.valorFinal.toFixed(2)),
            description: `Pedido Prestige Store - Crédito ${parcelas}x`,
            payment_method_id: 'credit_card',
            payer: {
                email: 'cliente@prestige.com.br'
            },
            token: token_card,
            installments: parcelas
        };
        
        const idempotencyKey = generateIdempotencyKey();
        const response = await mercadopago.payment.create(payment_data, { idempotencyKey });
        
        res.json({
            status: 'ok',
            metodo: 'credito',
            parcelas,
            valor_original: valorTotal,
            taxa: {
                percentual: taxa.percentual,
                valor: taxa.valor
            },
            valor_final: taxa.valorFinal,
            payment_id: response.body.id,
            status_pagamento: response.body.status
        });
        
    } catch (error) {
        console.error('Erro Crédito:', error.message);
        res.status(500).json({ erro: error.message });
    }
});

// ROTA PARA CALCULAR
app.post('/api/calcular', (req, res) => {
    try {
        let { valor, frete = 0, metodo, parcelas = 1 } = req.body;
        const valorTotal = valor + frete;
        
        let resultado = {
            valor_original: valorTotal,
            frete: frete,
            produtos: valor
        };
        
        if (metodo === 'pix') {
          resultado.desconto = {
            tipo: 'PIX',
            percentual: 0,
            valor: 0
          };

          resultado.valor_final = valorTotal;
      }
        else if (metodo === 'debito') {
            const taxa = calcularTaxaCartao(valorTotal, 'debito');
            resultado.taxa = {
                tipo: 'Débito',
                percentual: taxa.percentual,
                valor: taxa.valor
            };
            resultado.valor_final = taxa.valorFinal;
        }
        else if (metodo === 'credito') {
            const tipo = parcelas === 1 ? 'credito_avista' : 'credito_parcelado';
            const taxa = calcularTaxaCartao(valorTotal, tipo, parcelas);
            resultado.taxa = {
                tipo: parcelas === 1 ? 'Crédito à vista' : `Crédito ${parcelas}x`,
                percentual: taxa.percentual,
                valor: taxa.valor
            };
            resultado.valor_final = taxa.valorFinal;
            resultado.parcelas = parcelas;
        }
        
        res.json(resultado);
        
    } catch (error) {
        console.error('Erro calcular:', error);
        res.status(500).json({ erro: error.message });
    }
});

// ROTA TESTE
app.get('/api/teste', (req, res) => {
    res.json({ 
        status: 'API funcionando em PRODUÇÃO',
        public_key: PUBLIC_KEY,
        modo: 'produção'
    });
});

// ========== AUTORIZAÇÃO DROPBOX ==========


const cryptoDropbox = require('crypto');

function criarStateDropbox() {
    const criadoEm = Date.now().toString();
    const aleatorio = cryptoDropbox.randomBytes(16).toString('hex');
    const dados = `${criadoEm}.${aleatorio}`;

    const assinatura = cryptoDropbox
        .createHmac('sha256', process.env.DROPBOX_ADMIN_KEY)
        .update(dados)
        .digest('hex');

    return `${dados}.${assinatura}`;
}

function validarStateDropbox(state) {
    if (typeof state !== 'string') return false;

    const partes = state.split('.');
    if (partes.length !== 3) return false;

    const [criadoEm, aleatorio, assinatura] = partes;
    const timestamp = Number(criadoEm);

    if (
        !Number.isSafeInteger(timestamp) ||
        timestamp > Date.now() ||
        Date.now() - timestamp > 10 * 60 * 1000 ||
        !/^[a-f0-9]{32}$/.test(aleatorio) ||
        !/^[a-f0-9]{64}$/.test(assinatura)
    ) {
        return false;
    }

    const esperado = cryptoDropbox
        .createHmac('sha256', process.env.DROPBOX_ADMIN_KEY)
        .update(`${criadoEm}.${aleatorio}`)
        .digest();

    const recebido = Buffer.from(assinatura, 'hex');

    return cryptoDropbox.timingSafeEqual(esperado, recebido);
}

// Iniciar autorização — acesso administrativo
app.get('/api/dropbox/autorizar', (req, res) => {
    const chave = req.get('X-Admin-Key');
    const chaveConfigurada = process.env.DROPBOX_ADMIN_KEY;

    if (
        !chaveConfigurada ||
        typeof chave !== 'string' ||
        chave.length !== chaveConfigurada.length ||
        !cryptoDropbox.timingSafeEqual(
            Buffer.from(chave),
            Buffer.from(chaveConfigurada)
        )
    ) {
        return res.status(403).send('Acesso negado.');
    }

    const state = criarStateDropbox();

    res.json({
        url: criarUrlAutorizacao(state)
    });
});

// Receber autorização do Dropbox
app.get('/api/dropbox/callback', async (req, res) => {
    const { code, state, error } = req.query;

    if (error) {
        return res.status(400).send('Autorização recusada.');
    }

    if (
        !validarStateDropbox(state) ||
            typeof code !== 'string'
            ) {
        return res.status(400).send('Autorização inválida ou expirada.');
        }

    try {
        const tokens = await trocarCodigoPorTokens(code);

        if (!tokens.refresh_token) {
            return res.status(400).send(
                'Dropbox não forneceu Refresh Token.'
            );
        }

        // Guarda temporariamente o token na memória do servidor.
// Nunca exibir o token no navegador ou nos logs.
global.dropboxTokenPendente = {
    token: tokens.refresh_token,
    criadoEm: Date.now()
};
        

        // Não registrar o token em logs.
        // Não devolver o token ao navegador.
        // O armazenamento seguro será configurado na próxima etapa.

        res.send(
            'Dropbox autorizado. Falta configurar o armazenamento seguro do token.'
        );

    } catch (erro) {
        console.error('Erro na autorização Dropbox:', erro.message);
        res.status(500).send('Erro na autorização Dropbox.');
    }
});

app.post('/api/dropbox/obter-token', (req, res) => {
    const chave = req.get('X-Admin-Key');
    const chaveConfigurada = process.env.DROPBOX_ADMIN_KEY;

    if (
        !chaveConfigurada ||
        typeof chave !== 'string' ||
        chave.length !== chaveConfigurada.length ||
        !cryptoDropbox.timingSafeEqual(
            Buffer.from(chave),
            Buffer.from(chaveConfigurada)
        )
    ) {
        return res.status(403).json({
            erro: 'Acesso negado.'
        });
    }

    const pendente = global.dropboxTokenPendente;

    if (
        !pendente ||
        Date.now() - pendente.criadoEm > 10 * 60 * 1000
    ) {
        return res.status(404).json({
            erro: 'Token indisponível ou expirado.'
        });
    }

    delete global.dropboxTokenPendente;

    res.json({
        refresh_token: pendente.token
    });
});

// ========== TESTE DE CONEXÃO DROPBOX ==========
app.get('/api/dropbox/testar', async (req, res) => {
    const chave = req.get('X-Admin-Key');
    const configurada = process.env.DROPBOX_ADMIN_KEY;

    if (
        !configurada ||
        typeof chave !== 'string' ||
        !crypto.timingSafeEqual(
            crypto.createHash('sha256').update(chave).digest(),
            crypto.createHash('sha256').update(configurada).digest()
        )
    ) {
        return res.status(403).json({ erro: 'Acesso negado.' });
    }

    try {
        const refresh = process.env.DROPBOX_REFRESH_TOKEN;

console.log('Diagnóstico Dropbox:', {
    existe: Object.prototype.hasOwnProperty.call(
        process.env,
        'DROPBOX_REFRESH_TOKEN'
    ),
    preenchido: Boolean(refresh),
    tamanho: refresh ? refresh.length : 0
});
        const token = await obterAccessTokenDropbox();

        const resposta = await fetch(
            'https://api.dropboxapi.com/2/files/list_folder',
            {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    path: '',
                    recursive: false,
                    limit: 1
                })
            }
        );

        if (!resposta.ok) {
            throw new Error(`Dropbox HTTP ${resposta.status}`);
        }

        res.json({
            success: true,
            mensagem: 'Dropbox conectado com sucesso.'
        });

    } catch (erro) {
        console.error('Erro de conexão Dropbox:', erro.message);

        res.status(502).json({
            success: false,
            erro: erro.message
        });
    }
});


// ========== INICIAR SERVIDOR ==========
const PORT = 3000;
app.listen(PORT, () => {
    console.log('='.repeat(50));
    console.log('🔥 Prestige Store - Backend');
    console.log('='.repeat(50));
    console.log(`📡 Servidor: http://localhost:${PORT}`);
    console.log(`🔑 Modo: PRODUÇÃO (transações REAIS)`);
    console.log(`💳 PIX: Desconto progressivo`);
    console.log(`💳 Débito: 0% taxa`);
    console.log(`💳 Crédito à vista: 0% taxa`);
    console.log(`💳 Crédito parcelado: 6% + 0.5%/parcela`);
    console.log('='.repeat(50));
    console.log('⚠️  CUIDADO: Transações com dinheiro REAL!');
    console.log('='.repeat(50));
});
