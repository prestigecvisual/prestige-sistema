
const crypto = require('crypto');

const REDIRECT_URI =
  'https://prestige-sistema.onrender.com/api/dropbox/callback';

const APP_KEY = process.env.DROPBOX_APP_KEY;
const APP_SECRET = process.env.DROPBOX_APP_SECRET;

function criarUrlAutorizacao(state) {
  if (!APP_KEY) {
    throw new Error('DROPBOX_APP_KEY não configurada.');
  }

  const params = new URLSearchParams({
    client_id: APP_KEY,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    token_access_type: 'offline',
    state
  });

  return `https://www.dropbox.com/oauth2/authorize?${params}`;
}

async function trocarCodigoPorTokens(code) {
  if (!APP_KEY || !APP_SECRET) {
    throw new Error('Credenciais do Dropbox não configuradas.');
  }

  const auth = Buffer.from(
    `${APP_KEY}:${APP_SECRET}`
  ).toString('base64');

  const resposta = await fetch(
    'https://api.dropboxapi.com/oauth2/token',
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        code,
        grant_type: 'authorization_code',
        redirect_uri: REDIRECT_URI
      })
    }
  );

  const dados = await resposta.json();

  if (!resposta.ok) {
    throw new Error(
      `Falha na autorização Dropbox: ${resposta.status}`
    );
  }

  return dados;
}

function gerarState() {
  return crypto.randomBytes(32).toString('hex');
}


async function obterAccessTokenDropbox() {
    const refreshToken = process.env.DROPBOX_REFRESH_TOKEN;

    if (!APP_KEY || !APP_SECRET || !refreshToken) {
    const ausentes = [];

    if (!APP_KEY) ausentes.push('DROPBOX_APP_KEY');
    if (!APP_SECRET) ausentes.push('DROPBOX_APP_SECRET');
    if (!refreshToken) ausentes.push('DROPBOX_REFRESH_TOKEN');

    throw new Error(
        `Variáveis Dropbox indisponíveis: ${ausentes.join(', ')}`
    );
}

    const auth = Buffer.from(
        `${APP_KEY}:${APP_SECRET}`
    ).toString('base64');

    const resposta = await fetch(
        'https://api.dropboxapi.com/oauth2/token',
        {
            method: 'POST',
            headers: {
                Authorization: `Basic ${auth}`,
                'Content-Type': 'application/x-www-form-urlencoded'
            },
            body: new URLSearchParams({
                grant_type: 'refresh_token',
                refresh_token: refreshToken
            })
        }
    );

    if (!resposta.ok) {
        throw new Error(
            `Falha ao renovar acesso ao Dropbox: HTTP ${resposta.status}`
        );
    }

    const dados = await resposta.json();

    if (!dados.access_token) {
        throw new Error('Dropbox não retornou Access Token.');
    }

    return dados.access_token;
}


async function salvarPedidoDropbox(nomeArquivo, conteudoPdf) {
    const accessToken = await obterAccessTokenDropbox();

    const nomeSeguro = nomeArquivo.replace(/[\\/:*?"<>|]/g, "_");
    const caminho = `/Prestige/Pedidos/${nomeSeguro}`;

    const resposta = await fetch(
        "https://content.dropboxapi.com/2/files/upload",
        {
            method: "POST",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Dropbox-API-Arg": JSON.stringify({
                    path: caminho,
                    mode: "add",
                    autorename: true,
                    mute: false
                }),
                "Content-Type": "application/octet-stream"
            },
            body: conteudoPdf
        }
    );

    const resultado = await resposta.json();

    if (!resposta.ok) {
        throw new Error(
            `Erro ao salvar no Dropbox: ${JSON.stringify(resultado)}`
        );
    }

    return resultado;
}



module.exports = {
    criarUrlAutorizacao,
    trocarCodigoPorTokens,
    gerarState,
    obterAccessTokenDropbox,
    salvarPedidoDropbox
};
