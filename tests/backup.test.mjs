import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import assert from 'node:assert';
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'jcemp-backup-'));
process.env.JCEMP_STATE_FILE=path.join(tmp,'state.json');
process.env.JCEMP_BACKUP_FILE=path.join(tmp,'backups.json');
process.env.AUTH_SECRET='segredo-teste-backup-1234567890abcdef';
process.env.CRON_SECRET='cron-segredo-teste-1234567890';
delete process.env.DATABASE_URL; delete process.env.VERCEL_ENV;
const seed={usuarios:[
 {id:'m1',nome:'Rogerio Herculano',email:'rogerionegocios682@gmail.com',senha:'x',role:'MASTER',statusAcesso:'LIBERADO',ativo:true},
 {id:'a1',nome:'Admin',email:'jcemp@gmail.com',senha:'y',role:'ADMIN_LOJA',statusAcesso:'LIBERADO',ativo:true}],
 empresas:[{id:'e1'}],lojas:[{id:'l1'}],motoboys:[{id:'mot1'}],bairros:[{id:'b1'}],
 pedidos:[{id:'p1',status:'ENTREGUE'}],notasFiscais:[]};
// backup antigo p/ retenção
fs.writeFileSync(process.env.JCEMP_BACKUP_FILE,JSON.stringify([{id:1,createdAt:new Date(Date.now()-40*864e5).toISOString(),revision:1,data:seed,counts:{},sizeBytes:1,hash:'velho'}]));
fs.writeFileSync(process.env.JCEMP_STATE_FILE,JSON.stringify({data:seed,revision:7}));
const {default:handler}=await import('../api/index.js');
async function call(method,url,{body,token}={}){const req={method,url,headers:token?{authorization:'Bearer '+token}:{},on(ev,cb){if(ev==='data'&&body)cb(JSON.stringify(body));if(ev==='end')cb();}};
 let status=0,raw='';const res={setHeader(){},end(c){raw=c||'';},set statusCode(v){status=v;},get statusCode(){return status;}};
 await handler(req,res);return{status,json:raw?JSON.parse(raw):null};}
let passed=0;function ok(c,n){assert(c,n);passed++;console.log('PASS',n);}
ok((await call('GET','/api/backup/run')).status===401,'sem segredo 401');
ok((await call('GET','/api/backup/run',{token:'errado'})).status===401,'segredo errado 401');
const run=await call('GET','/api/backup/run',{token:process.env.CRON_SECRET});
ok(run.status===200&&run.json.backup.counts.pedidos===1,'backup criado com contagens');
ok(run.json.backup.removidos===1,'retenção 30d removeu antigo');
ok(run.json.backup.hash.length===64,'hash sha256');
const health=await call('GET','/api/health');
ok(health.json.backup.configurado===true&&health.json.backup.ultimoBackup.id===run.json.backup.id,'health mostra backup');
ok((await call('GET','/api/backup/status')).status===401,'status sem login 401');
const login=await call('POST','/api/auth/login',{body:{email:'jcemp@gmail.com',senha:'y'}});
ok((await call('GET','/api/backup/status',{token:login.json.token})).status===403,'status só master');
const master=await call('POST','/api/auth/master-login',{body:{senha:'x'}});
const st=await call('GET','/api/backup/status',{token:master.json.token});
ok(st.status===200&&st.json.backup.retencaoDias===30,'status master ok');
ok((await call('POST','/api/backup/restore',{token:master.json.token,body:{target:'production'}})).status===403,'restore produção bloqueado');
const rest=await call('POST','/api/backup/restore',{token:master.json.token,body:{backupId:run.json.backup.id,target:'restore-test'}});
ok(rest.status===200&&rest.json.hashConfere===true&&rest.json.counts.motoboys===1,'restore-test fora produção hash confere');
const estado=JSON.parse(fs.readFileSync(process.env.JCEMP_STATE_FILE,'utf8'));
ok(estado.data.pedidos.length===1,'estado original intacto');
console.log(`\n${passed} testes OK`);
