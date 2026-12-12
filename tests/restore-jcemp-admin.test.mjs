// Restauração do admin JC + proteção de usuários na sincronização.
// Cenário do print: Painel Master com 0 admins, 3 lojas e R$ 53,00 (seed demo).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jcemp-restore-jc-'));
process.env.JCEMP_STATE_FILE = path.join(tmp, 'state.json');
process.env.JCEMP_TRACKING_FILE = path.join(tmp, 'tracking.json');
process.env.AUTH_SECRET = 'segredo-de-teste-com-mais-de-32-caracteres-ok';
delete process.env.DATABASE_URL;
delete process.env.MASTER_RECOVERY_CODE;

const master = { id: 'usr-master-1', nome: 'Rogerio Herculano', email: 'rogerionegocios682@gmail.com', senha: 'senha-master-teste-1', role: 'MASTER', statusAcesso: 'LIBERADO', ativo: true };
const seed = {
  usuarios: [master],
  empresas: [
    { id: 'emp-1', nome: 'Grupo Sabor Nordestino Ltda' },
    { id: 'emp-real', nome: 'Caranguejada do Maré', donoId: 'usr-sumido' },
  ],
  lojas: [
    { id: 'loj-1', nome: 'Burger Prime - Boa Viagem', empresaId: 'emp-1' },
    { id: 'loj-2', nome: 'Pizzaria Forno Nobre - Piedade', empresaId: 'emp-1' },
    { id: 'loj-3', nome: 'Drogaria Vida - Candeias', empresaId: 'emp-2' },
    { id: 'loj-real', nome: 'Caranguejada do Maré', empresaId: 'emp-real', donoId: 'usr-sumido' },
  ],
  motoboys: [{ id: 'mot-1', nome: 'Rafael Souza' }],
  bairros: [{ id: 'bai-1', nome: 'Piedade', taxa: 8 }],
  pedidos: [
    { id: 'ped-1', lojaId: 'loj-1', valorTaxa: 53, status: 'ENTREGUE' },
    { id: 'ped-real', lojaId: 'loj-real', valorTaxa: 15, status: 'ENTREGUE', donoId: 'usr-sumido' },
  ],
  notasFiscais: [],
};
fs.writeFileSync(process.env.JCEMP_STATE_FILE, JSON.stringify({ data: seed, revision: 2 }));

const { default: handler } = await import('../api/index.js');
async function call(method, url, { body, token } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  const req = { method, url, headers, on(ev, cb) { if (ev === 'data' && body) cb(JSON.stringify(body)); if (ev === 'end') cb(); } };
  let status = 0, raw = '';
  const res = { setHeader() {}, end(c) { raw = c || ''; }, set statusCode(v) { status = v; }, get statusCode() { return status; } };
  await handler(req, res);
  return { status, json: raw ? JSON.parse(raw) : null };
}
let passed = 0;
function ok(cond, nome) { assert(cond, nome); passed++; console.log('PASS', nome); }
const estado = () => JSON.parse(fs.readFileSync(process.env.JCEMP_STATE_FILE, 'utf-8'));

// Sem master: recusado.
let r = await call('POST', '/api/auth/restore-jcemp-admin', { body: {} });
ok(r.status === 401, 'sem login master é recusado');

// Master entra e restaura.
r = await call('POST', '/api/auth/master-login', { body: { senha: 'senha-master-teste-1' } });
ok(r.status === 200 && r.json.token, 'master Rogerio entra');
const masterToken = r.json.token;

r = await call('POST', '/api/auth/restore-jcemp-admin', { body: {}, token: masterToken });
ok(r.status === 200 && r.json.ok, 'master restaura admin JC');
ok(r.json.admin.email === 'jcemp@gmail.com' && r.json.admin.role === 'ADMIN_LOJA', 'JC volta como Admin da Loja, nunca master');
ok(!('senha' in r.json.admin) && !('codigoRecuperacao' in r.json.admin), 'resposta sem senha/código');

let gravado = estado();
let db = gravado.data;
const jc = db.usuarios.find((u) => u.email === 'jcemp@gmail.com');
ok(!!jc && jc.statusAcesso === 'LIBERADO' && jc.ativo === true, 'JC liberado no banco');
ok(db.usuarios.filter((u) => u.role === 'MASTER').length === 1
  && db.usuarios.find((u) => u.role === 'MASTER').email === 'rogerionegocios682@gmail.com',
  'master único: Rogerio Herculano');
ok(db.lojas.length === 1 && db.lojas[0].id === 'loj-real' && db.lojas[0].donoId === jc.id,
  'loja real preservada e vinculada; seed demo removido');
ok(db.pedidos.length === 1 && db.pedidos[0].id === 'ped-real' && db.pedidos[0].donoId === jc.id,
  'pedido/faturamento real preservado e vinculado');
ok(!!jc.codigoRecuperacao, 'código de recuperação gerado para o Painel Master');

// Cliente define a senha pelo código e entra como Admin da Loja.
r = await call('POST', '/api/auth/reset-password', {
  body: { email: 'jcemp@gmail.com', codigo: jc.codigoRecuperacao, novaSenha: 'senha-nova-cliente-1' },
});
ok(r.status === 200, 'JC define senha pelo código');
r = await call('POST', '/api/auth/login', { body: { email: 'jcemp@gmail.com', senha: 'senha-nova-cliente-1' } });
ok(r.status === 200 && r.json.user.role === 'ADMIN_LOJA', 'JC entra como Admin da Loja');
const jcToken = r.json.token;

// JC não restaura nem vira master.
r = await call('POST', '/api/auth/restore-jcemp-admin', { body: {}, token: jcToken });
ok(r.status === 403, 'JC não acessa restauração/master');

// Sincronização com estado antigo sem o JC não apaga o JC nem o master,
// e JC enviado como MASTER é rebaixado para Admin da Loja.
r = await call('GET', '/api/state', { token: masterToken });
const revisao = r.json.revision;
const estadoAntigo = JSON.parse(JSON.stringify(r.json.data));
estadoAntigo.usuarios = estadoAntigo.usuarios.filter((u) => u.email !== 'jcemp@gmail.com');
r = await call('POST', '/api/state', { body: { data: estadoAntigo, revision: revisao }, token: masterToken });
ok(r.status === 200, 'sync antigo aceito sem apagar usuários');
db = estado().data;
ok(db.usuarios.some((u) => u.email === 'jcemp@gmail.com' && u.role === 'ADMIN_LOJA'), 'JC preservado na sincronização');
ok(db.usuarios.filter((u) => u.role === 'MASTER').length === 1, 'master continua único após sync');

r = await call('GET', '/api/state', { token: masterToken });
const adulterado = JSON.parse(JSON.stringify(r.json.data));
adulterado.usuarios.find((u) => u.email === 'jcemp@gmail.com').role = 'MASTER';
r = await call('POST', '/api/state', { body: { data: adulterado, revision: r.json.revision }, token: masterToken });
ok(r.status === 200, 'sync adulterado processado');
db = estado().data;
ok(db.usuarios.find((u) => u.email === 'jcemp@gmail.com').role === 'ADMIN_LOJA', 'JC nunca vira master via sync');
ok(db.usuarios.filter((u) => u.role === 'MASTER').length === 1, 'só Rogerio é master');

console.log(`\n${passed} testes passaram.`);
