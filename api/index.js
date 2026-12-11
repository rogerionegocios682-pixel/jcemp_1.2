// JC Emp Gestor — API de banco compartilhado (Neon).
//
// Mesmo desenho do TurismoOS: o estado inteiro é um único documento JSONB
// numa tabela de uma linha (id = 1). Produção usa jcemp_state_v2, preview
// usa jcemp_state_preview_v2 e execução local usa jcemp_state_dev_v2 —
// nunca toca em turismo_os_state_v2.
//
// Sem DATABASE_URL, o fallback é um arquivo em /tmp (efêmero no serverless;
// só serve para testes locais). O front (GitHub Pages) chama esta API por
// https://jcemp.vercel.app/api com CORS liberado para a origem do site.
//
// Senhas continuam em texto puro, como o front faz hoje — próxima melhoria:
// hash scrypt no servidor (como o TurismoOS, PR #7). Com o banco
// compartilhado, quem tiver a DATABASE_URL lê todas as senhas.
import { neon } from '@neondatabase/serverless';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------------------
// Constantes (espelham o front — index.html)
// ---------------------------------------------------------------------------
const MASTER_EMAIL = 'rogerionegocios682@gmail.com';
const MASTER_NAME = 'Rogerio Herculano';
const MAX_LOJAS_POR_LOGIN = 4;
const CODIGO_RECUPERACAO_VALIDADE_MS = 24 * 60 * 60 * 1000;
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const FILE_FALLBACK = path.join('/tmp', 'jcemp_state.json');
const ALLOWED_ORIGINS = [
  'https://rogerionegocios682-pixel.github.io',
];

// ---------------------------------------------------------------------------
// Seed inicial — espelha o DEFAULT_DB do index.html (sem usuários; o master
// é criado pelo fluxo de setup, POST /api/auth/setup-master).
// ---------------------------------------------------------------------------
function isoDaysAgo(daysAgo, hour = 12, minute = 30) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

function novoFiscalVazio() {
  return {
    inscricaoMunicipal: '', cnae: '', regime: 'SIMEI',
    logradouro: '', numero: '', complemento: '', bairro: '',
    cidade: '', uf: '', cep: '', telefone: '', email: '',
    certificadoNome: '', certificadoValidade: '', certificadoCnpj: '',
  };
}

function getSeedDatabase() {
  return {
    usuarios: [],
    empresas: [
      { id: 'emp-1', nome: 'Grupo Sabor Nordestino Ltda', cnpj: '12.345.678/0001-90', proximoNumeroNF: 1, fiscal: novoFiscalVazio() },
      { id: 'emp-2', nome: 'Rede Farma & Saúde S.A.', cnpj: '98.765.432/0001-10', proximoNumeroNF: 1, fiscal: novoFiscalVazio() },
    ],
    notasFiscais: [],
    lojas: [
      { id: 'loj-1', nome: 'Burger Prime - Boa Viagem', empresaId: 'emp-1', telefone: '(81) 3325-1010' },
      { id: 'loj-2', nome: 'Pizzaria Forno Nobre - Piedade', empresaId: 'emp-1', telefone: '(81) 3468-2020' },
      { id: 'loj-3', nome: 'Drogaria Vida - Candeias', empresaId: 'emp-2', telefone: '(81) 3361-3030' },
    ],
    motoboys: [
      { id: 'mot-1', nome: 'Rafael Souza', telefone: '(81) 99123-4567', placa: 'PEX-4A12', valorCorrida: null, ativo: true },
      { id: 'mot-2', nome: 'Diego Nascimento', telefone: '(81) 99876-5432', placa: 'QYZ-8B90', valorCorrida: 9.00, ativo: true },
      { id: 'mot-3', nome: 'Lucas Ferreira', telefone: '(81) 98765-1122', placa: 'RKL-2C55', valorCorrida: null, ativo: true },
    ],
    bairros: [
      { id: 'bai-1', nome: 'Piedade', taxa: 8.00 },
      { id: 'bai-2', nome: 'Candeias', taxa: 10.00 },
      { id: 'bai-3', nome: 'Boa Viagem', taxa: 12.00 },
      { id: 'bai-4', nome: 'Barra de Jangada', taxa: 14.00 },
      { id: 'bai-5', nome: 'Prazeres', taxa: 9.00 },
    ],
    pedidos: [
      { id: 'ped-1', numeroPedido: '1001', codigoPedido: 'COD-9101', clienteNome: 'Mariana Alves', clienteTelefone: '(81) 99211-3344', lojaId: 'loj-1', bairroId: 'bai-3', valorTaxa: 12.00, motoboyId: 'mot-1', status: 'ENTREGUE', despachadoEm: isoDaysAgo(0, 11, 20) },
      { id: 'ped-2', numeroPedido: '1002', codigoPedido: 'COD-9102', clienteNome: 'Roberto Silva', clienteTelefone: '(81) 99455-6677', lojaId: 'loj-2', bairroId: 'bai-1', valorTaxa: 8.00, motoboyId: 'mot-2', status: 'EM_ROTA', motivoCancelamento: '', despachadoEm: isoDaysAgo(0, 14, 45) },
      { id: 'ped-3', numeroPedido: '1003', codigoPedido: 'COD-9103', clienteNome: 'Camila Torres', clienteTelefone: '(81) 98822-9900', lojaId: 'loj-3', bairroId: 'bai-2', valorTaxa: 10.00, motoboyId: 'mot-1', status: 'ENTREGUE', despachadoEm: isoDaysAgo(1, 19, 10) },
      { id: 'ped-4', numeroPedido: '1004', codigoPedido: 'COD-9104', clienteNome: 'André Costa', clienteTelefone: '(81) 99633-1212', lojaId: 'loj-1', bairroId: 'bai-4', valorTaxa: 14.00, motoboyId: 'mot-3', status: 'ENTREGUE', despachadoEm: isoDaysAgo(2, 20, 5) },
      { id: 'ped-5', numeroPedido: '1005', codigoPedido: 'COD-9105', clienteNome: 'Patrícia Gomes', clienteTelefone: '(81) 99100-5544', lojaId: 'loj-2', bairroId: 'bai-5', valorTaxa: 9.00, motoboyId: 'mot-2', status: 'ENTREGUE', despachadoEm: isoDaysAgo(3, 18, 40) },
    ],
    adminSetupV2: false,
    masterEmailV1: false,
    masterSeparateV1: true,
    masterOnlyRogerioV1: true,
    multiUsuariosV1: false,
  };
}

// ---------------------------------------------------------------------------
// Persistência Neon/Postgres (mesmo padrão do TurismoOS)
// ---------------------------------------------------------------------------
let neonSqlClient = null;
let neonTableReady = null;
let neonRevision = 0;
let localRevision = 0;
let persistChain = Promise.resolve();
let lastPersistError = null;
let memoryDb = null;

// Revisão atual: no Neon é a coluna revision da tabela; no fallback de
// arquivo é um contador local (sem ele, o controle de revisão do POST
// /api/state não funcionaria fora do Neon).
function currentRevision() {
  return isNeonConfigured() ? neonRevision : localRevision;
}

function getNeonConnectionString() {
  const candidates = [
    process.env.DATABASE_URL,
    process.env.POSTGRES_URL,
    process.env.NEON_DATABASE_URL,
    process.env.POSTGRES_PRISMA_URL,
  ];
  for (const candidate of candidates) {
    const value = candidate?.trim();
    if (value) return value;
  }
  return null;
}

function isNeonConfigured() {
  return getNeonConnectionString() !== null;
}

function resolveNeonTable() {
  const custom = process.env.JCEMP_DB_TABLE?.trim();
  if (custom && /^[a-z_][a-z0-9_]*$/.test(custom)) return custom;
  if (process.env.VERCEL_ENV === 'production') return 'jcemp_state_v2';
  if (process.env.VERCEL_ENV === 'preview') return 'jcemp_state_preview_v2';
  return 'jcemp_state_dev_v2';
}

function getDatabaseBackendInfo() {
  if (!isNeonConfigured()) return { backend: 'arquivo', revisao: currentRevision() };
  return {
    backend: 'neon',
    tabela: resolveNeonTable(),
    revisao: currentRevision(),
    ...(lastPersistError ? { erroPersistencia: lastPersistError } : {}),
  };
}

function getNeonSql() {
  const connectionString = getNeonConnectionString();
  if (!connectionString) return null;
  if (!neonSqlClient) neonSqlClient = neon(connectionString);
  return neonSqlClient;
}

function normalizeDatabaseShape(raw) {
  const db = raw && typeof raw === 'object' ? raw : {};
  for (const k of ['usuarios', 'empresas', 'lojas', 'motoboys', 'bairros', 'pedidos', 'notasFiscais']) {
    if (!Array.isArray(db[k])) db[k] = [];
  }
  return db;
}

function readFileFallback() {
  try {
    if (fs.existsSync(FILE_FALLBACK)) {
      const parsed = JSON.parse(fs.readFileSync(FILE_FALLBACK, 'utf-8'));
      // Formato atual: { data, revision }. Formato antigo (só o documento):
      // aceito por compatibilidade, com revisão 1.
      if (parsed && typeof parsed === 'object' && parsed.data && typeof parsed.data === 'object') {
        localRevision = Number(parsed.revision) || 1;
        return normalizeDatabaseShape(parsed.data);
      }
      localRevision = 1;
      return normalizeDatabaseShape(parsed);
    }
  } catch (err) {
    console.error('[JCEMP] Erro ao ler fallback de arquivo:', err);
  }
  return null;
}

function writeFileFallback(snapshot) {
  try {
    localRevision += 1;
    fs.writeFileSync(FILE_FALLBACK, JSON.stringify({ data: snapshot, revision: localRevision }));
  } catch (err) {
    console.error('[JCEMP] Erro ao gravar fallback de arquivo:', err);
  }
}

async function ensureNeonTable(sql, table) {
  if (!neonTableReady) {
    neonTableReady = (async () => {
      await sql.query(
        `CREATE TABLE IF NOT EXISTS ${table} (
           id integer PRIMARY KEY CHECK (id = 1),
           data jsonb NOT NULL,
           revision bigint NOT NULL DEFAULT 1,
           updated_at timestamptz NOT NULL DEFAULT now()
         )`
      );
      await sql.query(
        `ALTER TABLE ${table}
           ADD COLUMN IF NOT EXISTS data jsonb,
           ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 1,
           ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now()`
      );
      const seed = getSeedDatabase();
      await sql.query(
        `INSERT INTO ${table} (id, data, revision) VALUES (1, $1::jsonb, 1)
         ON CONFLICT (id) DO NOTHING`,
        [JSON.stringify(seed)]
      );
    })().catch((err) => {
      neonTableReady = null;
      throw err;
    });
  }
  return neonTableReady;
}

// Carrega (ou recarrega) o estado. Chamado no início de cada requisição
// para instâncias serverless enxergarem a última versão gravada.
async function ensureDatabaseLoaded() {
  const sql = getNeonSql();
  if (!sql) {
    if (!memoryDb) {
      memoryDb = readFileFallback() || getSeedDatabase();
      if (localRevision === 0) {
        localRevision = 1;
        writeFileFallback(memoryDb);
        // writeFileFallback incrementa; a seed nasce na revisão 1.
        localRevision = 1;
      }
    }
    return memoryDb;
  }
  const table = resolveNeonTable();
  await ensureNeonTable(sql, table);
  await persistChain;
  const rows = await sql.query(`SELECT data, revision FROM ${table} WHERE id = 1`);
  const row = Array.isArray(rows) ? rows[0] : undefined;
  if (row?.data) {
    const rawState = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
    memoryDb = normalizeDatabaseShape(rawState);
    neonRevision = Number(row.revision) || neonRevision;
    return memoryDb;
  }
  memoryDb = getSeedDatabase();
  return memoryDb;
}

function queuePersist(snapshot) {
  const sql = getNeonSql();
  const serialized = JSON.stringify(snapshot);
  persistChain = persistChain
    .then(async () => {
      if (!sql) {
        writeFileFallback(snapshot);
        lastPersistError = null;
        return;
      }
      const table = resolveNeonTable();
      await ensureNeonTable(sql, table);
      const rows = await sql.query(
        `INSERT INTO ${table} (id, data, revision, updated_at)
         VALUES (1, $1::jsonb, 1, now())
         ON CONFLICT (id) DO UPDATE
           SET data = EXCLUDED.data,
               revision = ${table}.revision + 1,
               updated_at = now()
         RETURNING revision`,
        [serialized]
      );
      const row = Array.isArray(rows) ? rows[0] : undefined;
      if (row?.revision) neonRevision = Number(row.revision);
      lastPersistError = null;
    })
    .catch((err) => {
      lastPersistError = err instanceof Error ? err.message : String(err);
      console.error('[JCEMP] Erro ao persistir:', err);
    });
}

async function flushDatabaseWrites() {
  await persistChain;
  if (lastPersistError) {
    throw new Error(`Falha ao persistir dados: ${lastPersistError}`);
  }
}

// ---------------------------------------------------------------------------
// Autenticação por token HMAC (segredo estável entre instâncias serverless —
// lição do TurismoOS, PR #11: nunca efêmero em /tmp).
// ---------------------------------------------------------------------------
function deriveAuthSecret(material, rotulo) {
  return crypto
    .createHmac('sha256', 'jcemp-auth-secret-v1')
    .update(`jcemp-auth-secret-v1:${rotulo}:${material}`)
    .digest('hex');
}

function getAuthSecrets() {
  const candidatos = [];
  const adicionar = (valor) => {
    const limpo = valor?.trim();
    if (limpo && !candidatos.includes(limpo)) candidatos.push(limpo);
  };
  const envSecret = process.env.AUTH_SECRET?.trim();
  if (envSecret && envSecret.length >= 32) adicionar(envSecret);
  const dbMaterial = getNeonConnectionString();
  if (dbMaterial) adicionar(deriveAuthSecret(dbMaterial, 'neon'));
  if (envSecret) adicionar(envSecret);
  return candidatos;
}

function signToken(user) {
  const secrets = getAuthSecrets();
  const secret = secrets[0] || 'jcemp-dev-sem-auth-secret';
  const payload = {
    uid: user.id,
    m: isMasterUser(user) ? 1 : 0,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payloadB64).digest('hex');
  return `${payloadB64}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const [payloadB64, sig] = token.split('.');
  if (!payloadB64 || !sig) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
  } catch {
    return null;
  }
  if (!payload?.uid || !payload?.exp || Date.now() > Number(payload.exp)) return null;
  const secrets = getAuthSecrets();
  if (secrets.length === 0) secrets.push('jcemp-dev-sem-auth-secret');
  const ok = secrets.some((secret) => {
    const expected = crypto.createHmac('sha256', secret).update(payloadB64).digest('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
    } catch {
      return false;
    }
  });
  if (!ok) return null;
  return payload;
}

// ---------------------------------------------------------------------------
// Regras de domínio (espelham o front)
// ---------------------------------------------------------------------------
function emailNormalizado(email) {
  return String(email || '').trim().toLowerCase();
}

function isMasterUser(user) {
  return !!user && emailNormalizado(user.email) === MASTER_EMAIL && user.role === 'MASTER';
}

function masterAccount(db) {
  return db.usuarios.find((u) => isMasterUser(u) && u.senha) || null;
}

function getStatusAcesso(user) {
  if (['PENDENTE', 'LIBERADO', 'BLOQUEADO'].includes(user.statusAcesso)) return user.statusAcesso;
  return user.ativo === false ? 'BLOQUEADO' : 'LIBERADO';
}

function publicUser(user) {
  const { senha, codigoRecuperacao, codigoRecuperacaoEm, ...rest } = user;
  return rest;
}

function gerarCodigoRecuperacao(usuario) {
  const codigo = String(Math.floor(100000 + Math.random() * 900000));
  usuario.codigoRecuperacao = codigo;
  usuario.codigoRecuperacaoEm = Date.now();
  return codigo;
}

function codigoRecuperacaoValido(usuario) {
  return !!(
    usuario &&
    usuario.codigoRecuperacao &&
    Date.now() - Number(usuario.codigoRecuperacaoEm || 0) < CODIGO_RECUPERACAO_VALIDADE_MS
  );
}

// ---------------------------------------------------------------------------
// HTTP: CORS, corpo JSON, roteamento
// ---------------------------------------------------------------------------
function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  return false;
}

function applyCors(req, res) {
  const origin = req.headers?.origin;
  res.setHeader('Vary', 'Origin');
  if (isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
}

function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 5 * 1024 * 1024) reject(new Error('Corpo muito grande'));
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

function bearerToken(req) {
  const header = req.headers?.authorization || '';
  const match = /^Bearer\s+(.+)$/.exec(header);
  return match ? match[1].trim() : null;
}

async function requireAuth(req) {
  const payload = verifyToken(bearerToken(req));
  if (!payload) return { error: 'Token inválido ou expirado.' };
  const db = await ensureDatabaseLoaded();
  const user = db.usuarios.find((u) => u.id === payload.uid);
  if (!user) return { error: 'Usuário não encontrado.' };
  if (!isMasterUser(user) && getStatusAcesso(user) !== 'LIBERADO') {
    return { error: 'Acesso desativado pelo login master.' };
  }
  return { user, isMaster: isMasterUser(user) };
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------
async function handleHealth(req, res) {
  await ensureDatabaseLoaded();
  sendJson(res, 200, { status: 'ok', ...getDatabaseBackendInfo() });
}

async function handleSetupMaster(req, res, body) {
  const senha = String(body?.senha || '');
  if (senha.length < 6) {
    return sendJson(res, 400, { error: 'A senha precisa ter pelo menos 6 caracteres.' });
  }
  const db = await ensureDatabaseLoaded();
  if (masterAccount(db)) {
    return sendJson(res, 409, { error: 'O acesso master já foi definido.' });
  }
  // Espelha o front: remove usuários padrão legados, rebaixa ADMIN/MASTER.
  db.usuarios = db.usuarios.filter(
    (u) => u.id !== 'usr-master' && u.id !== 'usr-jcemp' && emailNormalizado(u.email) !== MASTER_EMAIL
  );
  db.usuarios.forEach((u) => {
    if (u.role === 'ADMIN' || u.role === 'MASTER') u.role = 'ADMIN_LOJA';
  });
  const admin = {
    id: 'usr-master-' + Date.now(),
    nome: MASTER_NAME,
    email: MASTER_EMAIL,
    senha,
    role: 'MASTER',
    ativo: true,
    statusAcesso: 'LIBERADO',
    criadoEm: new Date().toISOString(),
  };
  db.usuarios.unshift(admin);
  db.adminSetupV2 = true;
  db.masterEmailV1 = true;
  db.masterSeparateV1 = true;
  db.masterOnlyRogerioV1 = true;
  queuePersist(db);
  await flushDatabaseWrites();
  sendJson(res, 200, { ok: true, token: signToken(admin), user: publicUser(admin) });
}

async function handleLogin(req, res, body) {
  const email = emailNormalizado(body?.email);
  const senha = String(body?.senha || '');
  if (email === MASTER_EMAIL) {
    return sendJson(res, 400, { error: 'Este é o acesso master. Use o botão "Acesso Master".' });
  }
  const db = await ensureDatabaseLoaded();
  const user = db.usuarios.find(
    (u) => emailNormalizado(u.email) === email && u.role !== 'MASTER' && u.senha === senha
  );
  if (!user) {
    return sendJson(res, 401, { error: 'E-mail/código ou senha incorretos.' });
  }
  const status = getStatusAcesso(user);
  if (status === 'PENDENTE') {
    return sendJson(res, 403, { error: 'Seu cadastro está pendente de ativação pelo login master. Aguarde a ativação para entrar.', code: 'PENDENTE' });
  }
  if (status !== 'LIBERADO') {
    return sendJson(res, 403, { error: 'Seu acesso de admin da loja foi desativado pelo login master. Entre em contato para reativar.', code: 'BLOQUEADO' });
  }
  sendJson(res, 200, { ok: true, token: signToken(user), user: publicUser(user) });
}

async function handleMasterLogin(req, res, body) {
  const senha = String(body?.senha || '');
  const db = await ensureDatabaseLoaded();
  const master = masterAccount(db);
  if (!master || master.senha !== senha) {
    return sendJson(res, 401, { error: 'Senha master incorreta.' });
  }
  sendJson(res, 200, { ok: true, token: signToken(master), user: publicUser(master) });
}

async function handleRegister(req, res, body) {
  const nomeLoja = String(body?.nomeLoja || body?.nome || '').trim();
  const telefone = String(body?.telefone || '').trim();
  const email = emailNormalizado(body?.email);
  const senha = String(body?.senha || '');
  if (!nomeLoja || !email || !email.includes('@')) {
    return sendJson(res, 400, { error: 'Informe o nome da loja e um e-mail válido.' });
  }
  if (senha.length < 6) {
    return sendJson(res, 400, { error: 'A senha precisa ter pelo menos 6 caracteres.' });
  }
  if (email === MASTER_EMAIL) {
    return sendJson(res, 400, { error: 'Este e-mail é o acesso do administrador master e não pode ser usado para cadastrar loja.' });
  }
  const db = await ensureDatabaseLoaded();
  if (db.usuarios.some((u) => emailNormalizado(u.email) === email)) {
    return sendJson(res, 409, { error: 'Já existe um acesso com este e-mail. Use outro e-mail ou entre com o acesso existente.' });
  }
  const agora = Date.now();
  const user = {
    id: 'usr-loja-' + agora,
    nome: nomeLoja,
    email,
    senha,
    role: 'ADMIN_LOJA',
    tipo: 'LOJA',
    ativo: false,
    statusAcesso: 'PENDENTE',
    criadoEm: new Date(agora).toISOString(),
  };
  const empresa = {
    id: 'emp-' + agora,
    nome: nomeLoja,
    cnpj: '',
    fiscal: novoFiscalVazio(),
    proximoNumeroNF: 1,
    donoId: user.id,
  };
  db.usuarios.push(user);
  db.empresas.push(empresa);
  db.lojas.push({
    id: 'loj-' + agora,
    nome: nomeLoja,
    empresaId: empresa.id,
    telefone,
    criadoPorId: user.id,
    donoId: user.id,
  });
  queuePersist(db);
  await flushDatabaseWrites();
  sendJson(res, 200, { ok: true, message: 'Cadastro recebido! Seu acesso de admin da loja está pendente de ativação pelo login master.' });
}

async function handleRequestRecovery(req, res, body) {
  const email = emailNormalizado(body?.email);
  if (email === MASTER_EMAIL) {
    return sendJson(res, 400, { error: 'A senha master é redefinida pelo botão "Acesso Master" (troca de senha após entrar).' });
  }
  const db = await ensureDatabaseLoaded();
  const usuario = db.usuarios.find((u) => emailNormalizado(u.email) === email && u.role !== 'MASTER');
  if (!usuario) {
    return sendJson(res, 404, { error: 'Não encontramos um acesso com este e-mail. Confira o e-mail ou cadastre a loja.' });
  }
  gerarCodigoRecuperacao(usuario);
  queuePersist(db);
  await flushDatabaseWrites();
  // O código NÃO volta na resposta: ele aparece no Painel Master.
  sendJson(res, 200, { ok: true, message: 'Código de recuperação gerado. Peça o código ao administrador master.' });
}

async function handleResetPassword(req, res, body) {
  const email = emailNormalizado(body?.email);
  const codigo = String(body?.codigo || '').trim();
  const novaSenha = String(body?.novaSenha || '');
  const db = await ensureDatabaseLoaded();
  const usuario = db.usuarios.find((u) => emailNormalizado(u.email) === email && u.role !== 'MASTER');
  if (!usuario || !codigoRecuperacaoValido(usuario) || usuario.codigoRecuperacao !== codigo) {
    return sendJson(res, 400, { error: 'Código inválido ou expirado. Gere um novo código ou peça um novo ao administrador master.' });
  }
  if (novaSenha.length < 6) {
    return sendJson(res, 400, { error: 'A nova senha precisa ter pelo menos 6 caracteres.' });
  }
  usuario.senha = novaSenha;
  usuario.codigoRecuperacao = '';
  usuario.codigoRecuperacaoEm = 0;
  queuePersist(db);
  await flushDatabaseWrites();
  sendJson(res, 200, { ok: true, message: 'Senha redefinida com sucesso! Entre com a sua nova senha.' });
}

async function handleGetState(req, res) {
  const auth = await requireAuth(req);
  if (auth.error) return sendJson(res, 401, { error: auth.error });
  const db = await ensureDatabaseLoaded();
  sendJson(res, 200, { data: db, revision: currentRevision() });
}

async function handlePostState(req, res, body) {
  const auth = await requireAuth(req);
  if (auth.error) return sendJson(res, 401, { error: auth.error });
  const data = body?.data;
  if (!data || typeof data !== 'object') {
    return sendJson(res, 400, { error: 'Corpo inválido: esperado { data }.' });
  }
  const db = await ensureDatabaseLoaded();
  const clientRevision = Number(body?.revision);
  if (Number.isFinite(clientRevision) && clientRevision < currentRevision()) {
    return sendJson(res, 409, {
      error: 'revision_desatualizada',
      message: 'O estado no servidor é mais recente. Sincronize antes de gravar.',
      data: db,
      revision: currentRevision(),
    });
  }
  memoryDb = normalizeDatabaseShape(data);
  queuePersist(memoryDb);
  await flushDatabaseWrites();
  sendJson(res, 200, { ok: true, revision: currentRevision() });
}

// ---------------------------------------------------------------------------
// Entrypoint (função serverless da Vercel — Node ESM, sem build)
// ---------------------------------------------------------------------------
export default async function handler(req, res) {
  applyCors(req, res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }
  try {
    const url = new URL(req.url, 'http://localhost');
    // Rewrite do vercel.json: /api/(.*) -> /api/index?__route=/api/$1
    // (mesmo padrão do TurismoOS). A rota original vem em __route.
    const routeParam = url.searchParams.get('__route');
    let pathname = routeParam
      ? routeParam.replace(/\/$/, '') || '/'
      : url.pathname.replace(/\/$/, '') || '/';
    if (pathname.startsWith('/api')) pathname = pathname.slice(4) || '/';
    const body = req.method === 'POST' ? await readBody(req) : {};

    if (req.method === 'GET' && pathname === '/health') return handleHealth(req, res);
    if (req.method === 'POST' && pathname === '/auth/setup-master') return handleSetupMaster(req, res, body);
    if (req.method === 'POST' && pathname === '/auth/login') return handleLogin(req, res, body);
    if (req.method === 'POST' && pathname === '/auth/master-login') return handleMasterLogin(req, res, body);
    if (req.method === 'POST' && pathname === '/auth/register') return handleRegister(req, res, body);
    if (req.method === 'POST' && pathname === '/auth/request-recovery') return handleRequestRecovery(req, res, body);
    if (req.method === 'POST' && pathname === '/auth/reset-password') return handleResetPassword(req, res, body);
    if (req.method === 'GET' && pathname === '/state') return handleGetState(req, res);
    if (req.method === 'POST' && pathname === '/state') return handlePostState(req, res, body);

    return sendJson(res, 404, { error: 'Rota não encontrada.' });
  } catch (err) {
    console.error('[JCEMP] Erro na requisição:', err);
    if (!res.writableEnded) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'Erro interno.' });
    }
  }
}
