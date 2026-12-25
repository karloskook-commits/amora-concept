// Private offline export; no external upload and no copying .env.
import "dotenv/config";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, lstatSync, readdirSync, copyFileSync, realpathSync } from "node:fs";
import { join, resolve, relative, isAbsolute } from "node:path";
import { homedir } from "node:os";
import { sqliteDatabasePath } from "../src/lib/sqlite-path";
import { validMediaFilename } from "../src/lib/media-storage";

const requireLocal=createRequire(import.meta.url);
const {DatabaseSync,backup}=requireLocal("node:sqlite") as {
  DatabaseSync:new(path:string, options?:{readOnly?:boolean})=>{prepare(sql:string):{get():Record<string,unknown>;all():Record<string,unknown>[]};close():void};
  backup:(source:unknown,destination:string)=>Promise<number>;
};
const sha=(p:string)=>createHash("sha256").update(readFileSync(p)).digest("hex");
async function main(){
  const root=resolve(process.cwd());
  const dbPath=sqliteDatabasePath();
  if(!existsSync(dbPath) || !lstatSync(dbPath).isFile()) throw new Error("Banco da loja não encontrado.");
  const source=realpathSync(dbPath);
  const parent=homedir();
  const rel=relative(root,parent);
  if(rel==="" || (!rel.startsWith("..") && !isAbsolute(rel))) throw new Error("Home dentro do projeto não é aceita.");
  const stamp=new Date().toISOString().replace(/[:.]/g,"-");
  const output=join(parent,"amora-exportacao-privada-"+stamp);
  mkdirSync(output,{mode:0o700});
  const photos=join(output,"uploads");
  mkdirSync(photos,{mode:0o700});
  const target=join(output,"dev.db");
  const db=new DatabaseSync(source,{readOnly:true});
  try { await backup(db,target); } finally { db.close(); }
  const saved=new DatabaseSync(target,{readOnly:true});
  try {
    if(Object.values(saved.prepare("PRAGMA integrity_check").get())[0]!=="ok") throw new Error("Cópia do banco inválida.");
    const userCount=Number(saved.prepare('SELECT count(*) AS n FROM "User"').get().n);
    const productCount=Number(saved.prepare('SELECT count(*) AS n FROM "Product"').get().n);
    const orderCount=Number(saved.prepare('SELECT count(*) AS n FROM "Order"').get().n);
    const photoDir=join(root,"public","uploads");
    const files:{name:string;sha256:string}[]=[];
    if(existsSync(photoDir)) {
      for(const name of readdirSync(photoDir)) {
        if(!validMediaFilename(name)) continue;
        const original=join(photoDir,name);
        const info=lstatSync(original);
        if(!info.isFile() || info.size>5*1024*1024) throw new Error("Arquivo de foto inválido. Confira a pasta de uploads.");
        copyFileSync(original,join(photos,name));
        files.push({name:"uploads/"+name,sha256:sha(join(photos,name))});
      }
    }
    const names=new Set(files.map(f=>f.name));
    const references=saved.prepare('SELECT DISTINCT url FROM "ProductImage"').all();
    for(const r of references) {
      if(typeof r.url==="string" && r.url.startsWith("/uploads/") && !names.has(r.url.slice(1)))
        throw new Error("Uma foto cadastrada está ausente. Confira os uploads antes de migrar.");
    }
    const manifest={format:1,createdAt:new Date().toISOString(),counts:{users:userCount,products:productCount,orders:orderCount,photos:files.length},files:[{name:"dev.db",sha256:sha(target)},...files]};
    writeFileSync(join(output,"manifest.json"),JSON.stringify(manifest,null,2),{mode:0o600,flag:"wx"});
    console.log("Exportação privada verificada.");
    console.log("Pasta:",output);
    console.log("Contas:",userCount,"Produtos:",productCount,"Pedidos:",orderCount,"Fotos:",files.length);
    console.log("OK: banco original preservado. Não envie esta pasta ao GitHub.");
  } finally { saved.close(); }
}
main().catch(error=>{console.error("Exportação incompleta, não utilize a pasta:",error instanceof Error?error.message:"erro");process.exitCode=1;});
