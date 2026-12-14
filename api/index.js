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
const JCEMP_EMAIL = 'jcemp@gmail.com';
const JCEMP_NAME = 'Caranguejada do Maré';
const MAX_LOJAS_POR_LOGIN = 4;
const CODIGO_RECUPERACAO_VALIDADE_MS = 24 * 60 * 60 * 1000;
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// Recuperação da senha master (v1.10): só funciona se o dono criar a
// variável MASTER_RECOVERY_CODE na Vercel (Production) com um código forte
// temporário. Sem a variável (ou curta demais), a recuperação fica
// desligada. Nenhum valor padrão no código; o código nunca é logado nem
// devolvido em resposta. Depois de recuperar, apagar a variável e
// reimplantar desliga a recuperação de novo.
const MASTER_RECOVERY_MIN_LENGTH = 16;
const MASTER_RECOVERY_MAX_ATTEMPTS = 5;
const MASTER_RECOVERY_WINDOW_MS = 15 * 60 * 1000;
const masterRecoveryAttempts = new Map(); // ip -> [timestamps de falhas]
const FILE_FALLBACK = process.env.JCEMP_STATE_FILE || path.join('/tmp', 'jcemp_state.json');
const TRACKING_FILE_FALLBACK = process.env.JCEMP_TRACKING_FILE || path.join('/tmp', 'jcemp_tracking.json');
const TRACKING_TTL_MS = 24 * 60 * 60 * 1000;
const BACKUP_RETENTION_DAYS = 30;
const BACKUP_FILE_FALLBACK = process.env.JCEMP_BACKUP_FILE || path.join('/tmp', 'jcemp_backups.json');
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
    role: user.role || '',
    donoId: user.donoId || null,
    motoboyId: user.motoboyId || null,
    tv: Number(user.tokenVersion) || 0,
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
  const { senha, codigoRecuperacao, codigoRecuperacaoEm, codigoRecuperacaoValidadeMs, tokenVersion, ...rest } = user;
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
    Date.now() - Number(usuario.codigoRecuperacaoEm || 0) < (Number(usuario.codigoRecuperacaoValidadeMs) || CODIGO_RECUPERACAO_VALIDADE_MS)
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
  // Sessões emitidas antes de uma troca/recuperação de senha (tokenVersion
  // menor que a atual) deixam de valer.
  if ((Number(payload.tv) || 0) !== (Number(user.tokenVersion) || 0)) {
    return { error: 'Sessão encerrada. Entre novamente.' };
  }
  if (!isMasterUser(user) && getStatusAcesso(user) !== 'LIBERADO') {
    return { error: 'Acesso desativado pelo login master.' };
  }
  return { user, isMaster: isMasterUser(user) };
}


// ---------------------------------------------------------------------------
// Rastreamento estilo Uber (v1.9): tabela própria leve. A posição do
// motoboy e a consulta pública do cliente leem/gravam SÓ esta tabela —
// nunca baixam o documento inteiro do estado (lição do Neon/TurismoOS).
// O token do cliente é derivado por HMAC do pedido+despacho e no banco
// fica apenas o hash SHA-256 dele.
// ---------------------------------------------------------------------------
let trackingTableReady = null;
let memoryTracking = null;

function resolveTrackingTable() {
  return resolveNeonTable().replace('_state_', '_tracking_');
}

function trackingTokenFor(pedido) {
  const secrets = getAuthSecrets();
  const secret = secrets[0] || 'jcemp-dev-sem-auth-secret';
  return crypto.createHmac('sha256', secret)
    .update(`jcemp-rastreio-v1:${pedido.id}:${pedido.despachadoEm || ''}`)
    .digest('hex').slice(0, 48);
}

function hashTrackingToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function readTrackingFallback() {
  if (memoryTracking) return memoryTracking;
  try {
    if (fs.existsSync(TRACKING_FILE_FALLBACK)) {
      memoryTracking = JSON.parse(fs.readFileSync(TRACKING_FILE_FALLBACK, 'utf-8')) || {};
    }
  } catch { memoryTracking = {}; }
  if (!memoryTracking || typeof memoryTracking !== 'object') memoryTracking = {};
  return memoryTracking;
}

function writeTrackingFallback() {
  try { fs.writeFileSync(TRACKING_FILE_FALLBACK, JSON.stringify(memoryTracking || {})); } catch {}
}

async function ensureTrackingTable(sql) {
  if (!trackingTableReady) {
    const table = resolveTrackingTable();
    trackingTableReady = sql.query(
      `CREATE TABLE IF NOT EXISTS ${table} (
         token_hash text PRIMARY KEY,
         pedido_id text NOT NULL,
         dono_id text,
         motoboy_id text,
         status text NOT NULL DEFAULT 'DESPACHADO',
         lat double precision,
         lng double precision,
         precisao double precision,
         posicao_em timestamptz,
         payload jsonb NOT NULL DEFAULT '{}'::jsonb,
         atualizado_em timestamptz NOT NULL DEFAULT now(),
         expira_em timestamptz NOT NULL DEFAULT (now() + interval '24 hours')
       )`
    ).catch((err) => { trackingTableReady = null; throw err; });
  }
  return trackingTableReady;
}

async function trackingUpsert(row) {
  const sql = getNeonSql();
  if (!sql) {
    const all = readTrackingFallback();
    all[row.token_hash] = { ...(all[row.token_hash] || {}), ...row };
    writeTrackingFallback();
    return all[row.token_hash];
  }
  await ensureTrackingTable(sql);
  const table = resolveTrackingTable();
  const rows = await sql.query(
    `INSERT INTO ${table} (token_hash, pedido_id, dono_id, motoboy_id, status, lat, lng, precisao, posicao_em, payload, atualizado_em, expira_em)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb, now(), $11)
     ON CONFLICT (token_hash) DO UPDATE SET
       pedido_id = EXCLUDED.pedido_id, dono_id = EXCLUDED.dono_id,
       motoboy_id = EXCLUDED.motoboy_id, status = EXCLUDED.status,
       lat = COALESCE(EXCLUDED.lat, ${table}.lat),
       lng = COALESCE(EXCLUDED.lng, ${table}.lng),
       precisao = COALESCE(EXCLUDED.precisao, ${table}.precisao),
       posicao_em = COALESCE(EXCLUDED.posicao_em, ${table}.posicao_em),
       payload = ${table}.payload || EXCLUDED.payload,
       atualizado_em = now(), expira_em = EXCLUDED.expira_em
     RETURNING *`,
    [row.token_hash, row.pedido_id, row.dono_id || null, row.motoboy_id || null,
     row.status || 'DESPACHADO', row.lat ?? null, row.lng ?? null, row.precisao ?? null,
     row.posicao_em || null, JSON.stringify(row.payload || {}),
     row.expira_em || new Date(Date.now() + TRACKING_TTL_MS).toISOString()]
  );
  return Array.isArray(rows) ? rows[0] : null;
}

async function trackingByHash(hash) {
  const sql = getNeonSql();
  if (!sql) return readTrackingFallback()[hash] || null;
  await ensureTrackingTable(sql);
  const rows = await sql.query(
    `SELECT * FROM ${resolveTrackingTable()} WHERE token_hash = $1`, [hash]);
  return (Array.isArray(rows) && rows[0]) || null;
}

async function trackingByPedido(pedidoId) {
  const sql = getNeonSql();
  if (!sql) {
    return Object.values(readTrackingFallback()).find(r => r.pedido_id === pedidoId) || null;
  }
  await ensureTrackingTable(sql);
  const rows = await sql.query(
    `SELECT * FROM ${resolveTrackingTable()} WHERE pedido_id = $1 ORDER BY atualizado_em DESC LIMIT 1`,
    [pedidoId]);
  return (Array.isArray(rows) && rows[0]) || null;
}

function trackingPublicView(row) {
  const payload = typeof row.payload === 'string' ? JSON.parse(row.payload) : (row.payload || {});
  const posicaoEm = row.posicao_em ? new Date(row.posicao_em).toISOString() : null;
  return {
    numeroPedido: payload.numeroPedido || '',
    codigoPedido: payload.codigoPedido || '',
    lojaNome: payload.lojaNome || '',
    bairroNome: payload.bairroNome || '',
    enderecoEntrega: payload.enderecoEntrega || '',
    motoboyNome: payload.motoboyNome || '',
    motoboyTelefone: payload.motoboyTelefone || '',
    despachadoEm: payload.despachadoEm || null,
    status: row.status,
    lat: row.lat != null ? Number(row.lat) : null,
    lng: row.lng != null ? Number(row.lng) : null,
    precisao: row.precisao != null ? Number(row.precisao) : null,
    posicaoEm,
    posicaoIdadeSeg: posicaoEm ? Math.max(0, Math.round((Date.now() - new Date(posicaoEm).getTime()) / 1000)) : null,
    destinoLat: payload.destinoLat ?? null,
    destinoLng: payload.destinoLng ?? null,
    entregueEm: payload.entregueEm || null,
    confirmadoPor: payload.confirmadoPor || null,
    atualizadoEm: row.atualizado_em ? new Date(row.atualizado_em).toISOString() : null,
  };
}

function donoDoUsuario(user) {
  if (!user) return null;
  if (user.role === 'GESTOR' || user.role === 'MOTOBOY') return user.donoId || user.id;
  return user.id;
}

function registrarHistoricoRastreio(pedido, status, por) {
  if (!pedido.rastreio || typeof pedido.rastreio !== 'object') pedido.rastreio = {};
  pedido.rastreio.status = status;
  if (!Array.isArray(pedido.rastreio.historico)) pedido.rastreio.historico = [];
  pedido.rastreio.historico.push({ status, em: new Date().toISOString(), por: por || '' });
}

// Atualiza pedido no documento (status canônico p/ relatórios e NF) e a
// linha leve de rastreamento. Idempotente para ENTREGUE.
async function aplicarStatusEntrega(pedido, novoStatus, por, confirmadoPor) {
  const jaEntregue = pedido.status === 'ENTREGUE';
  if (novoStatus === 'ENTREGUE') {
    if (!jaEntregue) {
      pedido.status = 'ENTREGUE';
      pedido.motivoCancelamento = '';
      registrarHistoricoRastreio(pedido, 'ENTREGUE', por);
      pedido.rastreio.entregueEm = new Date().toISOString();
      pedido.rastreio.confirmadoPor = confirmadoPor || por || '';
      pedido.rastreio.confirmadoPorNome = por || '';
    }
  } else if (novoStatus === 'CANCELADO') {
    pedido.status = 'CANCELADO';
    registrarHistoricoRastreio(pedido, 'CANCELADO', por);
  } else if (novoStatus === 'PROBLEMA') {
    registrarHistoricoRastreio(pedido, 'PROBLEMA', por);
  } else if (novoStatus === 'EM_ROTA') {
    if (!jaEntregue && pedido.status !== 'CANCELADO') pedido.status = 'EM_ROTA';
    registrarHistoricoRastreio(pedido, 'EM_ROTA', por);
  }
  const db = await ensureDatabaseLoaded();
  queuePersist(db);
  await flushDatabaseWrites();
  const token = trackingTokenFor(pedido);
  await trackingUpsert({
    token_hash: hashTrackingToken(token),
    pedido_id: pedido.id,
    dono_id: pedido.donoId || null,
    motoboy_id: pedido.motoboyId || null,
    status: novoStatus,
    payload: {
      entregueEm: pedido.rastreio?.entregueEm || null,
      confirmadoPor: pedido.rastreio?.confirmadoPor || null,
    },
  });
  return { jaEntregue };
}

async function handleTrackingDispatch(req, res, body) {
  const auth = await requireAuth(req);
  if (auth.error) return sendJson(res, 401, { error: auth.error });
  if (auth.isMaster || auth.user.role === 'MOTOBOY') {
    return sendJson(res, 403, { error: 'Despacho é do admin da loja ou do gestor.' });
  }
  const db = await ensureDatabaseLoaded();
  const pedido = db.pedidos.find(p => p.id === String(body?.pedidoId || ''));
  if (!pedido) return sendJson(res, 404, { error: 'Pedido não encontrado.' });
  if ((pedido.donoId || pedido.criadoPorId) !== donoDoUsuario(auth.user)) {
    return sendJson(res, 403, { error: 'Pedido de outra loja.' });
  }
  if (pedido.status === 'ENTREGUE' || pedido.status === 'CANCELADO') {
    return sendJson(res, 400, { error: 'Pedido já finalizado.' });
  }
  const motoboy = db.motoboys.find(m => m.id === pedido.motoboyId);
  const loja = db.lojas.find(l => l.id === pedido.lojaId);
  const bairro = db.bairros.find(b => b.id === pedido.bairroId);
  const token = trackingTokenFor(pedido);
  await trackingUpsert({
    token_hash: hashTrackingToken(token),
    pedido_id: pedido.id,
    dono_id: pedido.donoId || null,
    motoboy_id: pedido.motoboyId || null,
    status: pedido.rastreio?.status === 'EM_ROTA' ? 'EM_ROTA' : 'DESPACHADO',
    payload: {
      numeroPedido: pedido.numeroPedido || '',
      codigoPedido: pedido.codigoPedido || '',
      lojaNome: loja?.nome || '',
      bairroNome: bairro?.nome || '',
      enderecoEntrega: pedido.enderecoEntrega || '',
      motoboyNome: motoboy?.nome || '',
      motoboyTelefone: motoboy?.telefone || '',
      despachadoEm: pedido.despachadoEm || null,
      destinoLat: pedido.destinoLat ?? null,
      destinoLng: pedido.destinoLng ?? null,
    },
  });
  sendJson(res, 200, { ok: true, token });
}

async function handleTrackingPublic(req, res, token) {
  if (!/^[a-f0-9]{48}$/.test(token || '')) {
    return sendJson(res, 404, { error: 'Link de rastreamento inválido.' });
  }
  const row = await trackingByHash(hashTrackingToken(token));
  if (!row) return sendJson(res, 404, { error: 'Rastreamento não encontrado ou encerrado.' });
  if (row.expira_em && new Date(row.expira_em).getTime() < Date.now() && row.status !== 'ENTREGUE') {
    return sendJson(res, 410, { error: 'Link de rastreamento expirado.' });
  }
  sendJson(res, 200, { ok: true, rastreio: trackingPublicView(row) });
}

async function handleTrackingConfirm(req, res, body) {
  const token = String(body?.token || '');
  if (!/^[a-f0-9]{48}$/.test(token)) return sendJson(res, 404, { error: 'Link inválido.' });
  const row = await trackingByHash(hashTrackingToken(token));
  if (!row) return sendJson(res, 404, { error: 'Rastreamento não encontrado.' });
  const db = await ensureDatabaseLoaded();
  const pedido = db.pedidos.find(p => p.id === row.pedido_id);
  if (!pedido) return sendJson(res, 404, { error: 'Pedido não encontrado.' });
  if (pedido.status === 'CANCELADO') return sendJson(res, 400, { error: 'Pedido cancelado.' });
  const { jaEntregue } = await aplicarStatusEntrega(pedido, 'ENTREGUE', 'cliente', 'cliente');
  sendJson(res, 200, { ok: true, jaConfirmado: jaEntregue, status: 'ENTREGUE' });
}

// Posição GPS: só assinatura do token + linha leve (sem baixar o estado).
async function handleTrackingPosition(req, res, body) {
  const payload = verifyToken(bearerToken(req));
  if (!payload || payload.role !== 'MOTOBOY' || !payload.motoboyId) {
    return sendJson(res, 401, { error: 'Acesso do motoboy necessário.' });
  }
  const lat = Number(body?.lat), lng = Number(body?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return sendJson(res, 400, { error: 'Posição inválida.' });
  }
  const row = await trackingByPedido(String(body?.pedidoId || ''));
  if (!row) return sendJson(res, 404, { error: 'Pedido sem rastreamento ativo. Peça o despacho ao gestor.' });
  if (row.motoboy_id !== payload.motoboyId) {
    return sendJson(res, 403, { error: 'Este pedido é de outro motoboy.' });
  }
  if (row.status === 'ENTREGUE' || row.status === 'CANCELADO') {
    return sendJson(res, 400, { error: 'Entrega finalizada; rastreamento encerrado.' });
  }
  await trackingUpsert({
    token_hash: row.token_hash, pedido_id: row.pedido_id,
    dono_id: row.dono_id, motoboy_id: row.motoboy_id,
    status: row.status === 'DESPACHADO' ? 'EM_ROTA' : row.status,
    lat, lng, precisao: Number(body?.precisao) || null,
    posicao_em: new Date().toISOString(), payload: {},
  });
  sendJson(res, 200, { ok: true });
}

async function handleTrackingStatus(req, res, body) {
  const auth = await requireAuth(req);
  if (auth.error) return sendJson(res, 401, { error: auth.error });
  if (auth.isMaster) return sendJson(res, 403, { error: 'Master não opera despacho.' });
  const novoStatus = String(body?.status || '');
  if (!['EM_ROTA', 'PROBLEMA', 'ENTREGUE', 'CANCELADO'].includes(novoStatus)) {
    return sendJson(res, 400, { error: 'Status inválido.' });
  }
  const db = await ensureDatabaseLoaded();
  const pedido = db.pedidos.find(p => p.id === String(body?.pedidoId || ''));
  if (!pedido) return sendJson(res, 404, { error: 'Pedido não encontrado.' });
  if (auth.user.role === 'MOTOBOY') {
    if (pedido.motoboyId !== auth.user.motoboyId) {
      return sendJson(res, 403, { error: 'Este pedido é de outro motoboy.' });
    }
    if (novoStatus === 'CANCELADO') return sendJson(res, 403, { error: 'Cancelamento é do gestor.' });
  } else if ((pedido.donoId || pedido.criadoPorId) !== donoDoUsuario(auth.user)) {
    return sendJson(res, 403, { error: 'Pedido de outra loja.' });
  }
  if (body?.motivo) pedido.rastreio = { ...(pedido.rastreio || {}), problemaMotivo: String(body.motivo).slice(0, 300) };
  const por = auth.user.role === 'MOTOBOY' ? 'motoboy' : (auth.user.role === 'GESTOR' ? 'gestor' : 'admin');
  const { jaEntregue } = await aplicarStatusEntrega(
    pedido, novoStatus, `${por}:${auth.user.nome || auth.user.id}`,
    novoStatus === 'ENTREGUE' ? por : null);
  sendJson(res, 200, { ok: true, jaConfirmado: jaEntregue, status: pedido.status });
}


// ---------------------------------------------------------------------------
// Backup diário (padrão TurismoOS): snapshot datado do documento inteiro em
// tabela própria no Neon, retenção de 30 dias, cron 03:00 America/Recife
// (06:00 UTC no vercel.json). Rota do cron protegida por CRON_SECRET /
// BACKUP_SECRET (Bearer, comparação em tempo constante). Status e teste de
// restauração só para o master; restauração NUNCA grava em produção, só em
// tabela de teste fora de produção. Snapshot completo fica só no banco
// (contém senhas em texto puro, como o estado atual — hash é melhoria futura).
// ---------------------------------------------------------------------------
let backupTableReady = null;
let lastBackupError = null;

function resolveBackupTable() {
  if (process.env.VERCEL_ENV === 'production') return 'jcemp_backups_v1';
  if (process.env.VERCEL_ENV === 'preview') return 'jcemp_backups_preview_v1';
  return 'jcemp_backups_dev_v1';
}
function resolveRestoreTestTable() {
  if (process.env.VERCEL_ENV === 'production') return 'jcemp_state_restore_test_v2';
  if (process.env.VERCEL_ENV === 'preview') return 'jcemp_state_preview_restore_test_v2';
  return 'jcemp_state_dev_restore_test_v2';
}
function backupSecret() {
  const v = (process.env.CRON_SECRET || process.env.BACKUP_SECRET || '').trim();
  return v.length >= 16 ? v : null;
}
function backupCounts(db) {
  return {
    usuarios: db.usuarios.length, empresas: db.empresas.length,
    lojas: db.lojas.length, motoboys: db.motoboys.length,
    bairros: db.bairros.length, pedidos: db.pedidos.length,
    notasFiscais: db.notasFiscais.length,
  };
}
function readBackupFallback() {
  try {
    if (fs.existsSync(BACKUP_FILE_FALLBACK)) {
      const parsed = JSON.parse(fs.readFileSync(BACKUP_FILE_FALLBACK, 'utf-8'));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}
function writeBackupFallback(list) {
  try { fs.writeFileSync(BACKUP_FILE_FALLBACK, JSON.stringify(list)); } catch {}
}
async function ensureBackupTable(sql) {
  if (!backupTableReady) {
    const table = resolveBackupTable();
    backupTableReady = sql.query(
      `CREATE TABLE IF NOT EXISTS ${table} (
         id bigserial PRIMARY KEY,
         created_at timestamptz NOT NULL DEFAULT now(),
         revision bigint NOT NULL DEFAULT 0,
         data jsonb NOT NULL,
         counts jsonb NOT NULL DEFAULT '{}'::jsonb,
         size_bytes bigint NOT NULL DEFAULT 0,
         hash text NOT NULL DEFAULT ''
       )`
    ).catch((err) => { backupTableReady = null; throw err; });
  }
  return backupTableReady;
}
async function runBackup() {
  const db = await ensureDatabaseLoaded();
  await flushDatabaseWrites();
  const serialized = JSON.stringify(db);
  const hash = crypto.createHash('sha256').update(serialized).digest('hex');
  const counts = backupCounts(db);
  const revision = currentRevision();
  const sizeBytes = Buffer.byteLength(serialized, 'utf-8');
  const sql = getNeonSql();
  let id; let createdAt; let removidos = 0;
  if (!sql) {
    const list = readBackupFallback();
    id = (list.reduce((m, b) => Math.max(m, Number(b.id) || 0), 0) || 0) + 1;
    createdAt = new Date().toISOString();
    list.push({ id, createdAt, revision, data: db, counts, sizeBytes, hash });
    const limite = Date.now() - BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    const kept = list.filter((b) => new Date(b.createdAt).getTime() >= limite);
    removidos = list.length - kept.length;
    writeBackupFallback(kept);
  } else {
    await ensureBackupTable(sql);
    const table = resolveBackupTable();
    const rows = await sql.query(
      `INSERT INTO ${table} (revision, data, counts, size_bytes, hash)
       VALUES ($1, $2::jsonb, $3::jsonb, $4, $5) RETURNING id, created_at`,
      [revision, serialized, JSON.stringify(counts), sizeBytes, hash]);
    const row = Array.isArray(rows) ? rows[0] : {};
    id = Number(row.id); createdAt = row.created_at;
    const del = await sql.query(
      `DELETE FROM ${table} WHERE created_at < now() - interval '${BACKUP_RETENTION_DAYS} days' RETURNING id`);
    removidos = Array.isArray(del) ? del.length : 0;
  }
  lastBackupError = null;
  return { id, createdAt, revision, counts, sizeBytes, hash, removidos, tabela: sql ? resolveBackupTable() : 'arquivo' };
}
async function latestBackupMeta() {
  const sql = getNeonSql();
  if (!sql) {
    const list = readBackupFallback();
    const b = list[list.length - 1];
    return b ? { id: b.id, createdAt: b.createdAt, revision: b.revision, counts: b.counts, sizeBytes: b.sizeBytes } : null;
  }
  await ensureBackupTable(sql);
  const rows = await sql.query(
    `SELECT id, created_at, revision, counts, size_bytes FROM ${resolveBackupTable()} ORDER BY id DESC LIMIT 1`);
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row) return null;
  return { id: Number(row.id), createdAt: row.created_at, revision: Number(row.revision),
    counts: typeof row.counts === 'string' ? JSON.parse(row.counts) : row.counts,
    sizeBytes: Number(row.size_bytes) };
}
async function getBackupById(id) {
  const sql = getNeonSql();
  if (!sql) return readBackupFallback().find((b) => Number(b.id) === Number(id)) || null;
  await ensureBackupTable(sql);
  const rows = await sql.query(
    `SELECT id, created_at, revision, data, counts, size_bytes, hash FROM ${resolveBackupTable()} WHERE id = $1`, [id]);
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row) return null;
  return { id: Number(row.id), createdAt: row.created_at, revision: Number(row.revision),
    data: typeof row.data === 'string' ? JSON.parse(row.data) : row.data,
    counts: typeof row.counts === 'string' ? JSON.parse(row.counts) : row.counts,
    sizeBytes: Number(row.size_bytes), hash: row.hash };
}
async function backupStatusInfo() {
  let ultimoBackup = null;
  try { ultimoBackup = await latestBackupMeta(); } catch (err) { lastBackupError = err.message; }
  return { configurado: backupSecret() !== null, tabela: resolveBackupTable(),
    retencaoDias: BACKUP_RETENTION_DAYS, ultimoBackup, ultimoErro: lastBackupError };
}
async function handleBackupRun(req, res) {
  const secret = backupSecret();
  if (!secret) return sendJson(res, 503, { error: 'Backup não configurado: crie CRON_SECRET na Vercel.' });
  const token = bearerToken(req) || '';
  if (!timingSafeStringEqual(token, secret)) return sendJson(res, 401, { error: 'Não autorizado.' });
  try {
    const result = await runBackup();
    return sendJson(res, 200, { ok: true, backup: result });
  } catch (err) {
    lastBackupError = err instanceof Error ? err.message : String(err);
    return sendJson(res, 500, { error: 'Falha no backup: ' + lastBackupError });
  }
}
async function handleBackupStatus(req, res) {
  const auth = await requireAuth(req);
  if (auth.error) return sendJson(res, 401, { error: auth.error });
  if (!auth.isMaster) return sendJson(res, 403, { error: 'Só o master.' });
  return sendJson(res, 200, { ok: true, backup: await backupStatusInfo() });
}
async function handleBackupRestore(req, res, body) {
  const auth = await requireAuth(req);
  if (auth.error) return sendJson(res, 401, { error: auth.error });
  if (!auth.isMaster) return sendJson(res, 403, { error: 'Só o master.' });
  const target = String(body?.target || 'restore-test');
  if (target !== 'restore-test') {
    return sendJson(res, 403, { error: 'Restauração pela API só para restore-test (fora de produção).' });
  }
  const meta = await latestBackupMeta();
  const backupId = Number(body?.backupId) || (meta && meta.id);
  if (!backupId) return sendJson(res, 404, { error: 'Nenhum backup encontrado.' });
  const backup = await getBackupById(backupId);
  if (!backup) return sendJson(res, 404, { error: 'Backup não encontrado.' });
  const serialized = JSON.stringify(backup.data);
  const hash = crypto.createHash('sha256').update(serialized).digest('hex');
  const hashConfere = hash === backup.hash;
  const sql = getNeonSql();
  let destino;
  if (!sql) {
    destino = BACKUP_FILE_FALLBACK.replace(/\.json$/, '-restore-test.json');
    fs.writeFileSync(destino, JSON.stringify({ data: backup.data, revision: backup.revision }));
  } else {
    destino = resolveRestoreTestTable();
    await sql.query(`CREATE TABLE IF NOT EXISTS ${destino} (
      id integer PRIMARY KEY CHECK (id = 1), data jsonb NOT NULL,
      revision bigint NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now())`);
    await sql.query(`INSERT INTO ${destino} (id, data, revision, updated_at)
      VALUES (1, $1::jsonb, $2, now())
      ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, revision = EXCLUDED.revision, updated_at = now()`,
      [serialized, backup.revision || 1]);
  }
  return sendJson(res, 200, { ok: true, backupId, destino, counts: backupCounts(normalizeDatabaseShape(backup.data)), hashConfere });
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------
async function handleHealth(req, res) {
  await ensureDatabaseLoaded();
  sendJson(res, 200, {
    status: 'ok',
    ...getDatabaseBackendInfo(),
    recuperacaoMasterAtiva: masterRecoveryCode() !== null,
    backup: await backupStatusInfo(),
  });
}

// Código de recuperação configurado pelo dono na Vercel, ou null quando a
// recuperação está desligada (variável ausente ou curta demais).
function masterRecoveryCode() {
  const code = process.env.MASTER_RECOVERY_CODE?.trim();
  return code && code.length >= MASTER_RECOVERY_MIN_LENGTH ? code : null;
}

function masterRecoveryClientIp(req) {
  const forwarded = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || req.socket?.remoteAddress || 'desconhecido';
}

function masterRecoveryRateLimited(ip) {
  const agora = Date.now();
  const recentes = (masterRecoveryAttempts.get(ip) || [])
    .filter((t) => agora - t < MASTER_RECOVERY_WINDOW_MS);
  masterRecoveryAttempts.set(ip, recentes);
  return recentes.length >= MASTER_RECOVERY_MAX_ATTEMPTS;
}

function masterRecoveryRegisterFailure(ip) {
  const recentes = masterRecoveryAttempts.get(ip) || [];
  recentes.push(Date.now());
  masterRecoveryAttempts.set(ip, recentes);
}

// Comparação em tempo constante via hash (não vaza tamanho nem prefixo).
function timingSafeStringEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// Restaura/cria a conta master do dono com a nova senha. Só é chamada após
// o código de recuperação ser validado. Normaliza registro existente com o
// e-mail master mas papel/status/senha incorretos, remove duplicatas desse
// e-mail, rebaixa qualquer outro MASTER (master é só o Rogerio) e invalida
// sessões anteriores via tokenVersion. Não toca nos demais usuários.
function restoreMasterAccount(db, novaSenha) {
  if (!Array.isArray(db.usuarios)) db.usuarios = [];
  const candidatos = db.usuarios.filter((u) => emailNormalizado(u.email) === MASTER_EMAIL);
  let master = candidatos[0] || null;
  const restaurado = !master || !isMasterUser(master) || !master.senha
    || getStatusAcesso(master) !== 'LIBERADO' || master.ativo === false;
  if (candidatos.length > 1) {
    const duplicados = new Set(candidatos.slice(1));
    db.usuarios = db.usuarios.filter((u) => !duplicados.has(u));
  }
  db.usuarios.forEach((u) => {
    if (u !== master && u.role === 'MASTER') u.role = 'ADMIN_LOJA';
  });
  if (!master) {
    master = { id: 'usr-master-' + Date.now(), criadoEm: new Date().toISOString() };
    db.usuarios.unshift(master);
  }
  master.nome = MASTER_NAME;
  master.email = MASTER_EMAIL;
  master.senha = novaSenha;
  master.role = 'MASTER';
  master.ativo = true;
  master.statusAcesso = 'LIBERADO';
  delete master.codigoRecuperacao;
  delete master.codigoRecuperacaoEm;
  // Invalida sessões master emitidas antes da recuperação.
  master.tokenVersion = (Number(master.tokenVersion) || 0) + 1;
  db.adminSetupV2 = true;
  db.masterEmailV1 = true;
  db.masterSeparateV1 = true;
  db.masterOnlyRogerioV1 = true;
  return { master, restaurado };
}

async function handleMasterRecovery(req, res, body) {
  const expected = masterRecoveryCode();
  if (!expected) {
    return sendJson(res, 403, {
      error: 'Recuperação da senha master desligada. Crie a variável MASTER_RECOVERY_CODE na Vercel e reimplante para ativar.',
      code: 'RECUPERACAO_DESLIGADA',
    });
  }
  const ip = masterRecoveryClientIp(req);
  if (masterRecoveryRateLimited(ip)) {
    return sendJson(res, 429, {
      error: 'Muitas tentativas. Aguarde 15 minutos e tente de novo.',
      code: 'MUITAS_TENTATIVAS',
    });
  }
  const codigo = String(body?.codigo || '');
  const novaSenha = String(body?.novaSenha || '');
  if (!timingSafeStringEqual(codigo, expected)) {
    masterRecoveryRegisterFailure(ip);
    return sendJson(res, 401, { error: 'Código de recuperação incorreto.' });
  }
  if (novaSenha.length < 8) {
    return sendJson(res, 400, { error: 'A nova senha master precisa ter pelo menos 8 caracteres.' });
  }
  const db = await ensureDatabaseLoaded();
  // Código válido também restaura o acesso quando o registro master sumiu
  // ou ficou incorreto no estado compartilhado (papel/status/senha). Sem
  // código válido — ou com a recuperação desligada — nada é criado/alterado:
  // as recusas acima acontecem antes de qualquer escrita.
  const { master, restaurado } = restoreMasterAccount(db, novaSenha);
  if (!Array.isArray(db.auditoriaMaster)) db.auditoriaMaster = [];
  db.auditoriaMaster.push({
    acao: 'RECUPERACAO_SENHA_MASTER',
    em: new Date().toISOString(),
    origem: 'MASTER_RECOVERY_CODE',
    acessoRestaurado: restaurado,
  });
  if (db.auditoriaMaster.length > 50) db.auditoriaMaster = db.auditoriaMaster.slice(-50);
  queuePersist(db);
  await flushDatabaseWrites();
  masterRecoveryAttempts.delete(ip);
  sendJson(res, 200, {
    ok: true,
    message: 'Senha master redefinida. Entre com a nova senha e apague a variável MASTER_RECOVERY_CODE na Vercel, reimplantando em seguida.',
  });
}


// ---------------------------------------------------------------------------
// Proteção de usuários na sincronização + restauração do admin JC.
// O master é só o Rogerio Herculano; jcemp@gmail.com é cliente Admin da
// Loja, nunca master. Um POST /state de um aparelho com estado antigo/local
// não pode apagar usuários que já existem no servidor: usuários ausentes no
// documento enviado são preservados, salvo exclusão explícita registrada em
// usuariosExcluidos (tombstone gravado pelo Painel Master ao excluir acesso).
// ---------------------------------------------------------------------------
const SEED_DEMO_IDS = {
  empresas: new Set(['emp-1', 'emp-2']),
  lojas: new Set(['loj-1', 'loj-2', 'loj-3']),
  motoboys: new Set(['mot-1', 'mot-2', 'mot-3']),
  bairros: new Set(['bai-1', 'bai-2', 'bai-3', 'bai-4', 'bai-5']),
  pedidos: new Set(['ped-1', 'ped-2', 'ped-3', 'ped-4', 'ped-5']),
};

function normalizeUserRoles(db) {
  if (!Array.isArray(db.usuarios)) db.usuarios = [];
  let masterVisto = false;
  db.usuarios.forEach((u) => {
    const email = emailNormalizado(u.email);
    if (email === MASTER_EMAIL) {
      u.email = MASTER_EMAIL;
      u.nome = MASTER_NAME;
      u.role = 'MASTER';
      masterVisto = true;
    } else if (email === JCEMP_EMAIL) {
      // JC é cliente Admin da Loja — nunca master.
      u.email = JCEMP_EMAIL;
      u.role = 'ADMIN_LOJA';
      u.tipo = 'LOJA';
    } else if (u.role === 'MASTER' || u.role === 'ADMIN') {
      u.role = 'ADMIN_LOJA';
      if (!u.tipo) u.tipo = 'LOJA';
    }
  });
  return masterVisto;
}

function mergeUsuariosPreservando(incoming, current) {
  const excluidos = new Set(Array.isArray(incoming.usuariosExcluidos) ? incoming.usuariosExcluidos : []);
  const enviados = Array.isArray(incoming.usuarios) ? incoming.usuarios : [];
  const ids = new Set(enviados.map((u) => u.id));
  const emails = new Set(enviados.map((u) => emailNormalizado(u.email)).filter(Boolean));
  const preservados = (current.usuarios || []).filter((u) =>
    !ids.has(u.id) && !emails.has(emailNormalizado(u.email)) && !excluidos.has(u.id));
  incoming.usuarios = [...enviados, ...preservados];
  normalizeUserRoles(incoming);
  return incoming;
}

function removerSeedDemoSemDono(db) {
  let removidos = 0;
  for (const [colecao, ids] of Object.entries(SEED_DEMO_IDS)) {
    if (!Array.isArray(db[colecao])) continue;
    const antes = db[colecao].length;
    db[colecao] = db[colecao].filter((r) => !(ids.has(r.id) && !r.donoId && !r.criadoPorId));
    removidos += antes - db[colecao].length;
  }
  return removidos;
}

// Restaura jcemp@gmail.com como Admin da Loja (cliente), vinculado aos
// registros reais órfãos existentes; sem loja real, cria empresa+loja
// Caranguejada do Maré. Gera código de recuperação para o cliente definir
// a própria senha (o código aparece só no Painel Master). Preserva
// pedidos/lojas/faturamento reais; remove apenas o seed de demonstração
// sem dono que mascarava o painel (3 lojas / R$ 53,00 fictícios).
function restoreJcempAdmin(db) {
  normalizeDatabaseShape(db);
  const seedRemovidos = removerSeedDemoSemDono(db);
  let admin = db.usuarios.find((u) => emailNormalizado(u.email) === JCEMP_EMAIL) || null;
  const criado = !admin;
  if (!admin) {
    admin = { id: 'usr-jcemp-' + Date.now(), criadoEm: new Date().toISOString() };
    db.usuarios.push(admin);
  }
  admin.nome = JCEMP_NAME;
  admin.email = JCEMP_EMAIL;
  admin.role = 'ADMIN_LOJA';
  admin.tipo = 'LOJA';
  admin.ativo = true;
  admin.statusAcesso = 'LIBERADO';
  if (!admin.senha) admin.senha = crypto.randomBytes(24).toString('hex');
  admin.tokenVersion = (Number(admin.tokenVersion) || 0) + 1;
  gerarCodigoRecuperacao(admin);

  const idsUsuarios = new Set(db.usuarios.map((u) => u.id));
  let vinculados = 0;
  for (const colecao of ['empresas', 'lojas', 'motoboys', 'bairros', 'pedidos', 'notasFiscais']) {
    db[colecao].forEach((r) => {
      const dono = r.donoId || r.criadoPorId;
      if (!dono || !idsUsuarios.has(dono)) {
        r.donoId = admin.id;
        if (colecao === 'lojas' && !r.criadoPorId) r.criadoPorId = admin.id;
        vinculados++;
      }
    });
  }
  let lojasAdmin = db.lojas.filter((l) => l.donoId === admin.id || l.criadoPorId === admin.id);
  if (lojasAdmin.length === 0) {
    const agora = Date.now();
    const empresa = { id: 'emp-jcemp-' + agora, nome: JCEMP_NAME, cnpj: '', fiscal: novoFiscalVazio(), proximoNumeroNF: 1, donoId: admin.id };
    db.empresas.push(empresa);
    db.lojas.push({ id: 'loj-jcemp-' + agora, nome: JCEMP_NAME, empresaId: empresa.id, telefone: '', criadoPorId: admin.id, donoId: admin.id });
    lojasAdmin = db.lojas.filter((l) => l.donoId === admin.id);
  }
  normalizeUserRoles(db);
  if (!Array.isArray(db.auditoriaMaster)) db.auditoriaMaster = [];
  db.auditoriaMaster.push({
    acao: 'RESTAURACAO_ADMIN_JCEMP',
    em: new Date().toISOString(),
    origem: 'PAINEL_MASTER',
    adminCriado: criado,
    lojasVinculadas: lojasAdmin.length,
    registrosVinculados: vinculados,
    seedDemoRemovidos: seedRemovidos,
  });
  if (db.auditoriaMaster.length > 50) db.auditoriaMaster = db.auditoriaMaster.slice(-50);
  return { admin, criado, lojas: lojasAdmin.length, vinculados, seedRemovidos };
}

async function handleRestoreJcempAdmin(req, res) {
  const auth = await requireAuth(req);
  if (auth.error) return sendJson(res, 401, { error: auth.error });
  if (!auth.isMaster) {
    return sendJson(res, 403, { error: 'Só o Acesso Master (Rogerio Herculano) restaura o admin da loja.' });
  }
  const db = await ensureDatabaseLoaded();
  const resultado = restoreJcempAdmin(db);
  queuePersist(db);
  await flushDatabaseWrites();
  sendJson(res, 200, {
    ok: true,
    admin: publicUser(resultado.admin),
    lojasVinculadas: resultado.lojas,
    message: 'Admin jcemp@gmail.com restaurado como Admin da Loja. O código de recuperação aparece no Painel Master para o cliente definir a senha.',
  });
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
    return sendJson(res, 403, { error: 'Seu acesso foi desativado pelo login master. Entre em contato para reativar.', code: 'BLOQUEADO' });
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
    return sendJson(res, 400, { error: 'Para a senha master, use "Esqueci a senha master" dentro do Acesso Master.' });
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
  delete usuario.codigoRecuperacaoValidadeMs;
  queuePersist(db);
  await flushDatabaseWrites();
  sendJson(res, 200, { ok: true, message: 'Senha redefinida com sucesso! Entre com a sua nova senha.' });
}


// TEMPORÁRIO (remover após uso): criação em massa de acessos dos motoboys migrados.
const TEMP_MOTOBOY_SECRET_HASH = '119316cf6e9a9dbd97b0931bac55b9d3f82cd28e0f5e68e9f6ae55b12b28cd93';
async function handleTempMotoboyAccess(req, res, body) {
  const auth = String(req.headers?.authorization || '');
  const provided = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const hash = crypto.createHash('sha256').update(provided).digest('hex');
  if (!provided || !crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(TEMP_MOTOBOY_SECRET_HASH))) {
    return sendJson(res, 403, { error: 'Não autorizado.' });
  }
  const db = await ensureDatabaseLoaded();
  const admin = db.usuarios.find(u => emailNormalizado(u.email) === JCEMP_EMAIL && u.role === 'ADMIN_LOJA');
  if (!admin) return sendJson(res, 500, { error: 'Admin JC ausente.' });
  const migrados = db.motoboys.filter(m => String(m.id).startsWith('mot-jc2-'));
  const validadeMs = 30 * 24 * 60 * 60 * 1000;
  const gerar = (usuario) => {
    usuario.codigoRecuperacao = String(crypto.randomInt(100000, 1000000));
    usuario.codigoRecuperacaoEm = Date.now();
    usuario.codigoRecuperacaoValidadeMs = validadeMs;
    return usuario.codigoRecuperacao;
  };
  if (body?.action === 'reissue') {
    const usuario = db.usuarios.find(u => u.role === 'MOTOBOY' && u.motoboyId === body.motoboyId);
    if (!usuario) return sendJson(res, 404, { error: 'Acesso não encontrado.' });
    usuario.senha = crypto.randomBytes(24).toString('hex');
    const codigo = gerar(usuario);
    queuePersist(db); await flushDatabaseWrites();
    return sendJson(res, 200, { ok: true, acesso: { nome: usuario.nome, email: usuario.email, motoboyId: usuario.motoboyId, codigo } });
  }
  let criados = 0, jaExistiam = 0;
  const acessos = [];
  for (const m of migrados) {
    const existente = db.usuarios.find(u => u.role === 'MOTOBOY' && u.motoboyId === m.id);
    if (existente) { jaExistiam++; continue; }
    const sufixo = String(m.id).replace('mot-jc2-', '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    let email = `motoboy.${sufixo}@jcemp.local`;
    if (db.usuarios.some(u => emailNormalizado(u.email) === email)) email = `motoboy.${sufixo}.${crypto.randomBytes(3).toString('hex')}@jcemp.local`;
    const usuario = {
      id: 'usr-' + m.id, nome: m.nome || 'Motoboy', email,
      senha: crypto.randomBytes(24).toString('hex'),
      role: 'MOTOBOY', tipo: 'MOTOBOY', motoboyId: m.id,
      donoId: admin.id, ativo: true, statusAcesso: 'LIBERADO',
      criadoEm: new Date().toISOString(), origem: 'jc2-acesso-temporario',
    };
    const codigo = gerar(usuario);
    db.usuarios.push(usuario); criados++;
    acessos.push({ nome: usuario.nome, telefone: m.telefone || '', email, motoboyId: m.id, codigo });
  }
  if (criados) { queuePersist(db); await flushDatabaseWrites(); }
  const counts = { usuarios: db.usuarios.length, empresas: db.empresas.length, lojas: db.lojas.length, motoboys: db.motoboys.length, bairros: db.bairros.length, pedidos: db.pedidos.length };
  return sendJson(res, 200, { ok: true, migrados: migrados.length, criados, jaExistiam, acessos, counts,
    masterUnico: db.usuarios.filter(u => u.role === 'MASTER').map(u => u.email),
    jcRole: admin.role, revision: currentRevision() });
}

async function handleGetState(req, res) {
  const auth = await requireAuth(req);
  if (auth.error) return sendJson(res, 401, { error: auth.error });
  const db = await ensureDatabaseLoaded();
  if (auth.user.role === 'MOTOBOY') {
    // Motoboy só recebe os pedidos dele e o mínimo para operar.
    const dono = donoDoUsuario(auth.user);
    const filtrado = {
      usuarios: [publicUser(auth.user)],
      empresas: [], notasFiscais: [],
      lojas: db.lojas.filter(l => (l.donoId || l.criadoPorId) === dono),
      motoboys: db.motoboys.filter(m => m.id === auth.user.motoboyId),
      bairros: db.bairros.filter(b => (b.donoId || b.criadoPorId) === dono),
      pedidos: db.pedidos.filter(p => p.motoboyId === auth.user.motoboyId),
    };
    return sendJson(res, 200, { data: filtrado, revision: currentRevision() });
  }
  sendJson(res, 200, { data: db, revision: currentRevision() });
}

async function handlePostState(req, res, body) {
  const auth = await requireAuth(req);
  if (auth.error) return sendJson(res, 401, { error: auth.error });
  if (auth.user.role === 'MOTOBOY') {
    return sendJson(res, 403, { error: 'Motoboy atualiza pedidos pelas rotas de rastreamento.' });
  }
  const data = body?.data;
  if (!data || typeof data !== 'object') {
    return sendJson(res, 400, { error: 'Corpo inválido: esperado { data }.' });
  }
  const db = await ensureDatabaseLoaded();
  const clientRevision = Number(body?.revision);
  if (Number.isFinite(clientRevision) && clientRevision !== currentRevision()) {
    return sendJson(res, 409, {
      error: 'revision_desatualizada',
      message: 'O estado no servidor é mais recente. Sincronize antes de gravar.',
      data: db,
      revision: currentRevision(),
    });
  }
  memoryDb = mergeUsuariosPreservando(normalizeDatabaseShape(data), db);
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
    if ((req.method === 'GET' || req.method === 'POST') && pathname === '/backup/run') return handleBackupRun(req, res);
    if (req.method === 'GET' && pathname === '/backup/status') return handleBackupStatus(req, res);
    if (req.method === 'POST' && pathname === '/backup/restore') return handleBackupRestore(req, res, body);
    if (req.method === 'POST' && pathname === '/auth/setup-master') return handleSetupMaster(req, res, body);
    if (req.method === 'POST' && pathname === '/auth/login') return handleLogin(req, res, body);
    if (req.method === 'POST' && pathname === '/auth/master-login') return handleMasterLogin(req, res, body);
    if (req.method === 'POST' && pathname === '/auth/master-recovery') return handleMasterRecovery(req, res, body);
    if (req.method === 'POST' && pathname === '/auth/restore-jcemp-admin') return handleRestoreJcempAdmin(req, res);
    if (req.method === 'POST' && pathname === '/auth/register') return handleRegister(req, res, body);
    if (req.method === 'POST' && pathname === '/auth/request-recovery') return handleRequestRecovery(req, res, body);
    if (req.method === 'POST' && pathname === '/auth/reset-password') return handleResetPassword(req, res, body);
    if (req.method === 'POST' && pathname === '/tracking/dispatch') return handleTrackingDispatch(req, res, body);
    if (req.method === 'POST' && pathname === '/tracking/confirm') return handleTrackingConfirm(req, res, body);
    if (req.method === 'POST' && pathname === '/tracking/position') return handleTrackingPosition(req, res, body);
    if (req.method === 'POST' && pathname === '/tracking/status') return handleTrackingStatus(req, res, body);
    if (req.method === 'GET' && pathname.startsWith('/tracking/')) return handleTrackingPublic(req, res, pathname.slice('/tracking/'.length));
    if (req.method === 'POST' && pathname === '/temp/motoboy-access') return handleTempMotoboyAccess(req, res, body);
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
