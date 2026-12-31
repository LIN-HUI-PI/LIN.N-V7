/**
 * NELUUN V9.5 isolated Cloudflare Worker build. No production deployment.
 * Two Workers are built from this repository, sharing ONE test D1 database:
 *
 * ADULT Worker `neluun-v95-auth-test`
 *   Build command:  node scripts/prepare_v95_worker.mjs
 *   Deploy command: npx wrangler deploy --config wrangler.v95.generated.jsonc
 * CHILD Worker `neluun-v95-kids-test`
 *   Build command:  node scripts/prepare_v95_worker.mjs kids
 *   Deploy command: npx wrangler deploy --config wrangler.v95.kids.generated.jsonc
 *
 * Build variables (not secrets):
 *   NELUUN_V95_TEST_D1_ID        ID of the dedicated test D1 only (both Workers)
 *   NELUUN_V95_PARENT_STEP_UP    "true" turns on adult step-up + family routes (adult Worker)
 * The vars written below REPLACE dashboard variables on every deploy, so the switch must be
 * set as a build variable here, not only in the Worker's Settings page.
 * PRODUCTION (separate Workers, separate D1, only from Git branch `production`):
 * ADULT Worker `neluun-adult`
 *   Build command:  node scripts/prepare_v95_worker.mjs prod-adult
 *   Deploy command: npx wrangler deploy --config wrangler.prod.adult.generated.jsonc
 * CHILD Worker `neluun-kids`
 *   Build command:  node scripts/prepare_v95_worker.mjs prod-kids
 *   Deploy command: npx wrangler deploy --config wrangler.prod.kids.generated.jsonc
 *   Build variable: NELUUN_PROD_D1_ID (the production D1 only). Test builds refuse branch `production`
 *   and production builds refuse any other branch.
 * Never put keys or real D1 IDs into git.
 */
import {mkdtempSync,cpSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

// Targets: adult | kids | site (TEST Workers, branch neluun-v9-5-safety, TEST D1)
//          prod-adult | prod-kids (PRODUCTION Workers, branch production, PRODUCTION D1)
const raw=(process.argv[2]||'adult').toLowerCase();
const PROD=raw.startsWith('prod-');
const target=PROD?raw.slice(5):raw;
if(!['adult','kids','site'].includes(target)||(PROD&&target==='site'))
  throw Error('Unknown build target. Use no argument, "kids", "site", "prod-adult" or "prod-kids".');
const KIDS=target==='kids';
const SITE=target==='site';
const TEST_WORKER=PROD?(KIDS?'neluun-kids':'neluun-adult'):SITE?'neluun-site':KIDS?'neluun-v95-kids-test':'neluun-v95-auth-test';
const stepUp=process.env.NELUUN_V95_PARENT_STEP_UP==='true'?'true':'false';
const TEST_DB=PROD?'neluun-prod':'neluun-v95-auth-isolated-test';
const BRANCH=PROD?'production':'neluun-v9-5-safety';
const D1_VAR=PROD?'NELUUN_PROD_D1_ID':'NELUUN_V95_TEST_D1_ID';
const OUT_ADULT=PROD?'wrangler.prod.adult.generated.jsonc':'wrangler.v95.generated.jsonc';
const OUT_KIDS=PROD?'wrangler.prod.kids.generated.jsonc':'wrangler.v95.kids.generated.jsonc';
if(SITE){
  // Public signpost + policy pages. Static only: no code, no database, no secrets.
  const dist='v95-site';
  for(const f of ['site-public/index.html','site-public/privacy.html','site-public/terms.html','site-public/support.html','site-public/site.css'])
    if(!existsSync(f))throw Error('Incomplete public site source: '+f+'. Nothing deployed.');
  if(process.env.WORKERS_CI && process.env.WORKERS_CI_BRANCH!==BRANCH)
    throw Error('Unsafe Git branch for staging deploy. Nothing deployed.');
  rmSync(dist,{recursive:true,force:true});
  cpSync('site-public',dist,{recursive:true,force:true});
  const config={name:TEST_WORKER,compatibility_date:'2026-10-23',assets:{directory:'./'+dist}};
  writeFileSync('wrangler.v95.site.generated.jsonc',JSON.stringify(config,null,2)+'\n');
  console.log('Prepared public SITE assets and config (static only). No deployment performed.');
  process.exit(0);
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id=(process.env[D1_VAR]||'').trim();
if(!uuid.test(id))throw Error('Missing dedicated D1 ID build variable '+D1_VAR+'. Nothing deployed.');
// A production build must never be pointed at the test database, or the other way round.
const otherVar=PROD?'NELUUN_V95_TEST_D1_ID':'NELUUN_PROD_D1_ID';
if((process.env[otherVar]||'').trim().toLowerCase()===id.toLowerCase())
  throw Error('Production and test builds must use different D1 databases. Nothing deployed.');
if(process.env.WORKERS_CI && process.env.WORKERS_CI_BRANCH!==BRANCH)
 throw Error('Unsafe Git branch for staging deploy. Nothing deployed.');
if(KIDS){
  const dist='v95-kids';
  for(const f of ['kids-public/index.html','kids-public/learn.html','kids-public/course.html','src/v95_kids_api.js','src/v95_course.js','src/v95_family_shared.js'])
    if(!existsSync(f))throw Error('Incomplete child site source: '+f+'. Nothing deployed.');
  const learn=readFileSync('kids-public/learn.html','utf8');
  if(!learn.includes('/api/kids/me')||!learn.includes('kidBar'))
    throw Error('Child learning page is missing its session guard. Nothing deployed.');
  rmSync(dist,{recursive:true,force:true});
  cpSync('kids-public',dist,{recursive:true,force:true});
  const config={
    name:TEST_WORKER,
    main:'./src/v95_kids_api.js',
    compatibility_date:'2026-10-23',
    // Worker runs first for EVERY request so /learn is only served to a live child session.
    assets:{directory:'./'+dist,binding:'ASSETS',run_worker_first:true},
    d1_databases:[{binding:'DB',database_name:TEST_DB,database_id:id,migrations_dir:'migrations'}],
    vars:{AI_ENABLED:'false'}
  };
  // Optional, TEST only: the LUÉN Studio curriculum D1 (read by src/v95_course.js). Production never binds it.
  const studio=(process.env.LUEN_STUDIO_D1_ID||'').trim();
  if(!PROD&&studio){
    if(!uuid.test(studio)||studio.toLowerCase()===id.toLowerCase())throw Error('Invalid LUEN_STUDIO_D1_ID. Nothing deployed.');
    config.d1_databases.push({binding:'LUEN_CONTENT',database_name:'luen-curriculum-test',database_id:studio});
  }
  writeFileSync(OUT_KIDS,JSON.stringify(config,null,2)+'\n');
  console.log('Prepared isolated V9.5 CHILD Worker assets and config. No deployment performed.');
  process.exit(0);
}
const source='public/index.html',patch='.github/workflows/apply_neluun_v95.py';
if(!existsSync(source)||!existsSync(patch)||!existsSync('public/v95_parent_client.js')||!existsSync('public/family.html'))
 throw Error('Incomplete V9.5 source. Nothing deployed.');
const dist='v95-preview';
const temp=mkdtempSync(join(tmpdir(),'neluun-v95-build-'));
try{
  cpSync('public',dist,{recursive:true,force:true});
  execFileSync('python3',[patch,source,'--output',join(dist,'index.html')],{stdio:'pipe'});
  const markup=readFileSync(join(dist,'index.html'),'utf8');
  const checks=['V9.5 · FAMILY SAFETY PREVIEW','NELUUN_V95_GUARD','v95CheckCode','v95_parent_client.js','v95RequireServer'];
  if(!checks.every(check=>markup.includes(check)))throw Error('V9.5 PIN/OTP security gate incomplete');
  const legacy=readFileSync(source,'utf8');
  if(!legacy.includes('V9.4 · SAFE CONNECTION'))throw Error('Expected unchanged V9.4 baseline');
  const swPath=join(dist,'sw.js');
  if(existsSync(swPath)){
    let sw=readFileSync(swPath,'utf8');
    // Separate test cache, and avoid old V9.4 install caching stale pages.
    sw=sw.replaceAll('neluun-v9-4-safe-backup-20261030','neluun-v9-5-family-safety-preview-20261101');
    writeFileSync(swPath,sw);
  }
  // Inline HTML JS syntax check; the external client is checked separately by npm test.
  const embedded=markup.split('<script>').pop().split('</script>')[0];
  const jsCheck=join(temp,'inline.js');
  writeFileSync(jsCheck,embedded);
  execFileSync(process.execPath,['--check',jsCheck],{stdio:'pipe'});
  const config={
    name:TEST_WORKER,
    main:'./src/v95_parent_api.js',
    compatibility_date:'2026-10-23',
    assets:{directory:'./v95-preview',binding:'ASSETS',run_worker_first:['/api/*']},
    d1_databases:[{binding:'DB',database_name:TEST_DB,database_id:id,migrations_dir:'migrations'}],
    vars:{AI_ENABLED:'false',PARENT_STEP_UP_ENABLED:stepUp,GLOBAL_AI_DAILY_LIMIT:'0',GLOBAL_AI_MONTHLY_LIMIT:'0'}
  };
  writeFileSync(OUT_ADULT,JSON.stringify(config,null,2)+'\n');
  console.log('Prepared isolated V9.5 ADULT Worker assets and config (PARENT_STEP_UP_ENABLED='+stepUp+'). No deployment performed.');
}catch(e){
  try{rmSync(OUT_ADULT,{force:true})}catch{}
  throw e;
}finally{rmSync(temp,{recursive:true,force:true})}
