const assert = require('node:assert/strict');
const esbuild = require('esbuild');
const fs = require('node:fs');
const vm = require('node:vm');
(async () => {
 const mocks = {
  '@forge/resolver': `export default class Resolver { constructor(){this.defs={}} define(n,f){this.defs[n]=f} getDefinitions(){return this.defs} }`,
  '@forge/kvs': `const db=globalThis.__db; export const kvs={get:async k=>db.get(k),set:async(k,v)=>db.set(k,v),delete:async k=>db.delete(k),query:()=>{let prefix='',start=0,n=20;const q={where:(k,c)=>(prefix=c,q),limit:x=>(n=x,q),cursor:x=>(start=+x,q),getMany:async()=>{const arr=[...db].filter(([k])=>k.startsWith(prefix));return {results:arr.slice(start,start+n).map(([key,value])=>({key,value})),nextCursor:start+n<arr.length?String(start+n):undefined}}};return q}}; export const WhereConditions={beginsWith:x=>x};`,
  '@forge/api': `export const route=(parts,...args)=>parts.reduce((s,p,i)=>s+p+(args[i]??''),''); export default {asUser:()=>({requestJira:async()=>({ok:true,json:async()=>({key:'PROJ-1',id:'1',fields:{summary:'Delivery',status:{name:'In progress',statusCategory:{name:'In Progress'}}}})}),requestConfluence:async()=>({ok:false,status:403})})};`
 };
 const result = await esbuild.build({entryPoints:['src/index.js'],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'mock-forge',setup(build){build.onResolve({filter:/^@forge\//}, args=>({path:args.path,namespace:'mock'}));build.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:mocks[args.path],loader:'js'}))}}]});
 const db=new Map(), module={exports:{}}; vm.runInNewContext(result.outputFiles[0].text,{module,exports:module.exports,require,URL,Date,console,__db:db});
 const h=module.exports.handler, call=(name,payload={})=>h[name]({payload});
 const p=await call('createPromise',{customer:'Acme',title:'Ship',owner:'Team',status:'At Risk',jiraIssueKey:'PROJ-1'});
 assert.equal((await call('listPromises')).length,1);
 const inspected=await call('inspectPromise',{id:p.id}); assert.equal(inspected.jira.key,'PROJ-1');assert.ok(inspected.assessment.score>=18); assert.equal(db.get('promise:'+p.id).lastInspectedEvidence,null);
 const updated=await call('updatePromise',{id:p.id,title:'Ship safely'});assert.equal(updated.title,'Ship safely');
 await assert.rejects(call('createPromise',{customer:'Acme',title:'X',jiraIssueKey:'bad'}),/Invalid Jira/);
 await assert.rejects(call('createPromise',{customer:'Acme',title:'X',confluenceUrl:'https://evil-atlassian.net/wiki/spaces/a/pages/123'}),/valid Atlassian/);
 const demo=await call('loadDemoData');assert.equal(demo.count,3);await call('loadDemoData');assert.equal((await call('listPromises')).length,4);await call('clearDemoData');assert.equal((await call('listPromises')).length,1);
 await call('deletePromise',{id:p.id});assert.equal((await call('listPromises')).length,0);
 console.log('Backend mock smoke tests passed: CRUD, validation, Jira inspection, no shared evidence, demo load/cleanup.');
})().catch(e=>{console.error(e);process.exit(1)});
