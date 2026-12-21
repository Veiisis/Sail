#!/usr/bin/env node
// Assemble in a temporary index. Never check out files or change the target's real index.
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {fileURLToPath} from "node:url";

const root=fileURLToPath(new URL("../",import.meta.url));
const plan=JSON.parse(readFileSync(join(root,"integration/manifest.json"),"utf8"));
const [target,...args]=process.argv.slice(2);
const hasMatch=args.includes("--with-match");
const output=args.find(a=>a.startsWith("--out="))?.slice(6);
if(!target || args.some(a=>a!=="--with-match" && !a.startsWith("--out="))) {
  throw Error("Usage: node tools/assemble.mjs /path/to/silo-server [--with-match] [--out=filename.patch]");
}
const dir=mkdtempSync(join(tmpdir(),"sail-"));
const env={...process.env,GIT_INDEX_FILE:join(dir,"index")};
const sha=b=>createHash("sha256").update(b).digest("hex");
function git(args,input) {
  return execFileSync("git",["-C",resolve(target),"-c","core.autocrlf=false",...args],{env,input,maxBuffer:32*1024*1024});
}
function str(...args){return git(args).toString().trim()}
const installed=new Set();
function apply(p){
  const folder=join(root,"projects",p.id);
  for(const dep of p.depends) if(!installed.has(dep)) throw Error("Missing dependency: "+dep);
  if(p.patch) git(["apply","--cached","--whitespace=error",join(folder,"integration.patch")]);
  for(const f of p.add){
    if(str("ls-files","--",f)) throw Error("Existing path: "+f);
    const blob=git(["hash-object","-w","--stdin"],readFileSync(join(folder,"src",f))).toString().trim();
    git(["update-index","--add","--cacheinfo","100644",blob,f]);
  }
  installed.add(p.id);
}
try {
  if(str("rev-parse","HEAD")!==plan.upstream || str("rev-parse","--show-prefix")) throw Error("Use the upstream repository root at "+plan.upstream);
  git(["read-tree",plan.upstream]);
  for (const p of plan.projects) if(p.id!=="jellyfin-match") apply(p);
  const tree=str("write-tree");
  const paths=str("diff","--cached","--name-only",plan.upstream).split("\n");
  const lines=paths.map(f=>{
    const digest=sha(git(["show",":"+f]));
    if(digest!==plan.files[f])throw Error("Unexpected file content: "+f);
    return digest+"  "+f+"\n";
  });
  if(tree!==plan.tree || sha(lines.join(""))!==plan.sha256) throw Error("Unexpected source tree: "+tree);
  console.log("Verified",paths.length,"paths and Git tree",tree);
  if(hasMatch) apply(plan.projects.find(p=>p.id==="jellyfin-match"));
  const patch=git(["diff","--cached","--binary","--full-index","--no-renames","--no-ext-diff",plan.upstream]);
  const expected=str("write-tree");
  git(["read-tree",plan.upstream]);
  git(["apply","--cached","--whitespace=error","-"],patch);
  if(str("write-tree")!==expected) throw Error("Patch round trip failed");
  console.log("Round trip OK:",[...installed].join(", "));
  if(output)writeFileSync(output,patch,{flag:"wx"});
} finally {
  rmSync(dir,{recursive:true,force:true});
}
