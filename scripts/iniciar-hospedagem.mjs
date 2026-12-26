// Render start command. An empty persistent disk starts a maintenance server
// so the owner can import the database via SSH before starting Next.js.
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync, realpathSync } from "node:fs";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { migrateBrands } from "./migrar-marcas.mjs";
import { migrateManagement } from "./migrar-gestao.mjs";

const port = Number(process.env.PORT || 10000);
function maintenance(reason) {
  console.log("Amora: modo de manutenção. " + reason);
  const server=createServer((req,res)=>{
    const ok=req.url === "/api/health";
    res.writeHead(ok?200:503,{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow"});
    res.end(ok?"ok":"Amora Concept — em preparação.");
  });
  server.listen(port,"0.0.0.0");
  process.on("SIGTERM",()=>server.close(()=>process.exit(0)));
  process.on("SIGINT",()=>server.close(()=>process.exit(0)));
}
function validate() {
  const e=process.env;
  if(e.AMORA_HOSTED!=="true" || e.AMORA_DATA_DIR!=="/var/data" ||
     e.DATABASE_URL!=="file:/var/data/dev.db" || e.NODE_ENV!=="production") return "Configuração da hospedagem incompleta.";
  if(e.MERCADO_PAGO_TEST_ENABLED==="true") return "Desative pagamentos de teste no servidor.";
  if(!e.AUTH_SECRET || e.AUTH_SECRET.length<32 || e.AUTH_SECRET.startsWith("troque-por")) return "Configure um segredo de sessão novo.";
  if(!existsSync("/var/data") || realpathSync("/var/data")!=="/var/data") return "Disco persistente não disponível.";
  // Linux mount table: don't write into an ephemeral folder accidentally.
  const mounts=readFileSync("/proc/self/mountinfo","utf8").split("\n");
  if(!mounts.some(line=>line.split(" ")[4]==="/var/data")) return "Disco persistente ainda não montado.";
  if(!existsSync("/var/data/dev.db") || !statSync("/var/data/dev.db").isFile()) return "Aguardando importação privada do banco.";
  let db;
  try {
    db=new DatabaseSync("/var/data/dev.db",{readOnly:true});
    const row=db.prepare("PRAGMA quick_check").get();
    if(!row || Object.values(row)[0]!=="ok") return "Banco requer conferência.";
    const names = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t=>t.name));
    for(const name of ["User","Product","ProductVariant","Order","OrderItem","ProductImage","Address"]) if(!names.has(name)) return "Banco não corresponde à loja.";
    for(const col of ["stockReserved","mpPreferenceId","paymentStatus"]) if(!db.prepare('PRAGMA table_info("Order")').all().some(v=>v.name===col)) return "Banco requer migração antes da hospedagem.";
  } catch { return "Não foi possível abrir o banco com segurança."; }
  finally { db?.close(); }
  return null;
}
try {
  const reason=validate();
  if(reason) maintenance(reason);
  else {
    let migrated;
    try {
      const legacy = migrateBrands("/var/data/dev.db", "/var/data/.amora-backups-marcas");
      migrateManagement("/var/data/dev.db", "/var/data/backups-amora");
      migrated = legacy;
      if (migrated.changed) console.log("Amora: migracao de marcas concluida. Backup privado preservado.");
    } catch (err) {
      console.error("Amora: falha na migracao de marcas.", err instanceof Error ? err.message : "Erro inesperado.");
      maintenance("Banco requer conferência antes de iniciar.");
    }
    if (migrated) {
      const child=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","0.0.0.0","-p",String(port)],{stdio:"inherit"});
      for(const signal of ["SIGTERM","SIGINT"]) process.on(signal,()=>child.kill(signal));
      child.on("exit",(code,signal)=>process.exit(code ?? (signal?1:0)));
      child.on("error",()=>process.exit(1));
    }
  }
} catch { maintenance("Conferir configuração e montagem do disco."); }
