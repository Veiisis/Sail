// Runs only at build time. Bundle short content-addressed markers instead of
// retaining all 42 translation catalogs in Rollup. Expand each module after
// minification, before embedding the assets. No client loader or new requests.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
const original = fs.readFileSync('vite.config.ts','utf8')
const config = 'vite.skin.config.ts'
const bank = '.skin-catalogs'
if (fs.existsSync(bank) || fs.existsSync(config)) throw Error('Use a clean staging tree')
let src = original
for (const name of ['app','extra','admin']) {
  const pattern = name + ': JSON.stringify(' + name + '),'
  if (src.split(pattern).length !== 2) throw Error('Silo catalog build has changed')
  src = src.replace(pattern, name + ': skinPack(JSON.stringify(' + name + ')),')
}
src = [
  'import { createHash as skinHash } from "node:crypto";',
  'import { writeFileSync as skinWrite } from "node:fs";',
  'function skinPack(data:string) {',
  ' const id="SILOTEXT_"+skinHash("sha256").update(data).digest("hex");',
  ' skinWrite(".skin-catalogs/"+id,data);',
  ' return " ".repeat(10001)+JSON.stringify(id);',
  '}',src
].join('\n')
fs.mkdirSync(bank)
fs.writeFileSync(config,src)
const out = process.env.SKIN_DIST || 'dist'
const result=spawnSync(process.execPath,['--max-old-space-size=1552','node_modules/vite/bin/vite.js','build','--config',config,'--outDir',out],{
  stdio:'inherit',env:{...process.env,SILO_SKIP_PRECOMPRESS:'1',RAYON_NUM_THREADS:'1',GOMAXPROCS:'1',GOMEMLIMIT:'165MiB'}
})
if (result.status !== 0) throw Error("Vite build failed: "+result.signal+" status "+result.status)
const seen=new Set()
function expand(id) {
  const data=fs.readFileSync(path.join(bank,id),'utf8')
  if ('SILOTEXT_'+createHash('sha256').update(data).digest('hex')!==id) throw Error('Bad catalog')
  seen.add(id)
  return 'JSON.parse('+JSON.stringify(data).replaceAll('<','\\u003c').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029')+')'
}
for(const f of fs.readdirSync(out,{recursive:true})) {
  if (!f.endsWith('.js')) continue
  const file=path.join(out,f)
  let code=fs.readFileSync(file,'utf8')
  if(!code.includes('SILOTEXT_')) continue
  code=code.replace(/JSON\.parse\((?:'"(SILOTEXT_[a-f0-9]{64})"'|"\\"(SILOTEXT_[a-f0-9]{64})\\"")\)/g,(_,a,b)=>expand(a||b))
  if(code.includes('SILOTEXT_')) throw Error('Unrecognized catalog syntax in '+file)
  fs.writeFileSync(file,code)
}
const expected = fs.readdirSync('src/locales').filter(f=>f.endsWith('.json') && !/-X.\.json$/.test(f)).length*3
if(seen.size<3 || seen.size!==expected) throw Error('Incomplete catalogs '+seen.size)
console.log('Verified '+seen.size+' bundled catalog modules')
