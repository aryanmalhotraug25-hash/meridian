const assert=require('node:assert/strict'),esbuild=require('esbuild'),vm=require('node:vm');
(async()=>{
const mocks={
 '@forge/kvs':`const db=globalThis.__db; export const kvs={get:async k=>db.get(k),set:async(k,v,opt)=>{if(opt?.keyPolicy==='FAIL_IF_EXISTS'&&db.has(k))throw Error('exists');db.set(k,v)},delete:async k=>db.delete(k),query:()=>{let prefix='';const q={where:(k,c)=>(prefix=c,q),limit:()=>q,cursor:()=>q,getMany:async()=>({results:[...db].filter(([k])=>k.startsWith(prefix)).map(([key,value])=>({key,value}))})};return q}};export const WhereConditions={beginsWith:x=>x};`,
 '@forge/api':`export const route=(parts,...v)=>parts.reduce((a,x,i)=>a+x+(v[i]??''),''); export default {asUser:()=>({requestJira:globalThis.__jira,requestConfluence:globalThis.__conf})};`
};
const b=await esbuild.build({entryPoints:['src/review.js'],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'forge',setup(x){x.onResolve({filter:/^@forge\//},a=>({path:a.path,namespace:'mock'}));x.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
const db=new Map(),calls=[];const response=(data)=>({ok:true,status:200,json:async()=>data});
const jira=async(path,opt={})=>{calls.push(['jira',path,opt]);return response(path.endsWith('/transitions')?{transitions:[{id:'1',name:'Done'}]}:{key:'PROJ-1',fields:{updated:'v1'}})};
const conf=async(path,opt={})=>{calls.push(['confluence',path,opt]);return response({_links:{base:'https://site.atlassian.net/wiki'},status:'current',title:'Page',version:{number:1},body:{storage:{value:'<p>Existing</p>'}}})};
const module={exports:{}};vm.runInNewContext(b.outputFiles[0].text,{module,exports:module.exports,require,URL,Date,console,__db:db,__jira:jira,__conf:conf});
const p={id:'MRD-ABC',customer:'Test',title:'Ship',owner:'Sales',dueDate:'2026-12-20',status:'On Track',jiraIssueKey:'PROJ-1',confluenceUrl:'https://site.atlassian.net/wiki/spaces/S/pages/123/Test',createdAt:'v1',updatedAt:'v1',isDemo:false}; db.set('promise:'+p.id,p);
const r=module.exports.makeReview({findPromise:async id=>db.get('promise:'+id),validatePromise:o=>o,prefix:'promise:'});
const request=(operation,changes,promiseId='MRD-ABC',who='userA')=>({operation,changes:JSON.stringify(changes),promiseId,context:{accountId:who}});
const ctx=(accountId,id)=>({context:{accountId},payload:{id}});
await assert.rejects(r.stage({...request('promise_delete',{}),context:{}}),/identity/);
let proposal=await r.stage(request('jira_update',{summary:'Updated'}));assert.equal(calls.filter(x=>x[2].method).length,0,'staging must not write');
assert.equal((await r.list(ctx('userB'))).length,0);await assert.rejects(r.approve(ctx('userB',proposal.proposalId)),/not found/);
await r.approve(ctx('userA',proposal.proposalId));assert.ok(calls.some(x=>x[0]==='jira'&&x[2].method==='PUT'));await assert.rejects(r.approve(ctx('userA',proposal.proposalId)),/not found|processed/);
await assert.rejects(r.stage(request('jira_delete',{})),/Unsupported/);await assert.rejects(r.stage(request('confluence_delete',{})),/Unsupported/);
proposal=await r.stage(request('confluence_append',{text:'A < B'}));await r.approve(ctx('userA',proposal.proposalId));const write=calls.find(x=>x[0]==='confluence'&&x[2].method==='PUT');assert.ok(write[2].body.includes('A &lt; B'));assert.ok(write[2].body.includes('<p>Existing</p>'));
proposal=await r.stage(request('promise_update',{title:'Changed'}));db.set('promise:'+p.id,{...p,updatedAt:'v2'});await assert.rejects(r.approve(ctx('userA',proposal.proposalId)),/changed since/);
db.set('promise:'+p.id,{...p,isDemo:true});await assert.rejects(r.stage(request('promise_delete',{})),/protected/);
console.log('Rovo mocked tests passed: no writes on proposal, owner isolation, approval, replay denial, unsupported deletions, version checks, escaped Confluence append and protected demos.');
})().catch(e=>{console.error(e);process.exit(1)});
