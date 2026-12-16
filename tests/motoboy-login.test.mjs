// Primeiro acesso do motoboy: código temporário de 6 dígitos (validade
// própria de 30 dias) entra como senha no login, e "Esqueci minha senha"
// não sobrescreve um código ainda válido. Dados fictícios.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jcemp-motoboy-login-'));
process.env.JCEMP_STATE_FILE = path.join(tmp, 'state.json');
process.env.JCEMP_TRACKING_FILE = path.join(tmp, 'tracking.json');
delete process.env.DATABASE_URL;

const DIA = 24 * 60 * 60 * 1000;
const seed = {
  usuarios: [
    { id: 'usr-mot-1', nome: 'Motoboy Teste', email: 'teste@jcemp.local', senha: 'senha-interna-aleatoria', role: 'MOTOBOY', motoboyId: 'mot-1', donoId: 'admin-1', statusAcesso: 'LIBERADO', ativo: true,
      codigoRecuperacao: '123456', codigoRecuperacaoEm: Date.now() - 3 * DIA, codigoRecuperacaoValidadeMs: 30 * DIA },
    { id: 'admin-1', nome: 'Admin Teste', email: 'admin@teste.com', senha: 'senha-admin-123', role: 'ADMIN_LOJA', statusAcesso: 'LIBERADO', ativo: true,
      codigoRecuperacao: '654321', codigoRecuperacaoEm: Date.now() - 3 * DIA },
  ],
  empresas: [], notasFiscais: [], lojas: [], motoboys: [{ id: 'mot-1', nome: 'Motoboy Teste' }], bairros: [], pedidos: [],
};
fs.writeFileSync(process.env.JCEMP_STATE_FILE, JSON.stringify({ data: seed, revision: 1 }));

const { default: handler } = await import('../api/index.js');
async function call(method, url, body) {
  const req = { method, url, headers: {}, on(ev, cb) { if (ev === 'data' && body) cb(JSON.stringify(body)); if (ev === 'end') cb(); } };
  let status = 0, raw = '';
  const res = { setHeader() {}, end(c) { raw = c || ''; }, set statusCode(v) { status = v; }, get statusCode() { return status; } };
  await handler(req, res);
  return { status, json: raw ? JSON.parse(raw) : null };
}
let passed = 0;
function ok(cond, nome) { assert(cond, nome); passed++; console.log('PASS', nome); }

// Código emitido há 3 dias (validade 30 dias) entra como senha.
let r = await call('POST', '/api/auth/login', { email: 'teste@jcemp.local', senha: '123456' });
ok(r.status === 200 && r.json.token && r.json.user.role === 'MOTOBOY', 'motoboy entra com código temporário de 3 dias como senha');
ok(!('codigoRecuperacao' in r.json.user) && !('senha' in r.json.user), 'resposta não expõe senha nem código');

// Código errado não entra.
r = await call('POST', '/api/auth/login', { email: 'teste@jcemp.local', senha: '000000' });
ok(r.status === 401, 'código errado é recusado');

// Admin não entra com código de recuperação (só motoboy), e o dele expirou em 24h.
r = await call('POST', '/api/auth/login', { email: 'admin@teste.com', senha: '654321' });
ok(r.status === 401, 'admin não entra com código de recuperação');

// Esqueci minha senha NÃO apaga o código válido do motoboy.
r = await call('POST', '/api/auth/request-recovery', { email: 'teste@jcemp.local' });
ok(r.status === 200 && r.json.jaTemCodigo === true, 'recuperação avisa que já existe código válido');
r = await call('POST', '/api/auth/login', { email: 'teste@jcemp.local', senha: '123456' });
ok(r.status === 200, 'código original continua entrando depois do esqueci-senha');

// Motoboy pode definir senha própria com o código; depois código não vale mais.
r = await call('POST', '/api/auth/reset-password', { email: 'teste@jcemp.local', codigo: '123456', novaSenha: 'minha-senha-1' });
ok(r.status === 200, 'motoboy define senha própria com o código');
r = await call('POST', '/api/auth/login', { email: 'teste@jcemp.local', senha: 'minha-senha-1' });
ok(r.status === 200, 'login com a senha própria funciona');
r = await call('POST', '/api/auth/login', { email: 'teste@jcemp.local', senha: '123456' });
ok(r.status === 401, 'código temporário deixa de valer após definir senha');

console.log(`\n${passed} testes passaram`);
