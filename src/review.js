import api, { route } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import { randomUUID, createHash } from 'crypto';

// A proposal is an untrusted instruction until the matching user reviews it in Meridian.
const hash = s => createHash('sha256').update(s).digest('hex');
const userPrefix = accountId => `proposal:${hash(accountId)}:`;
const claimKey = id => `claim:${id}`;
const text = (x, label, max=2000) => { if(typeof x !== 'string' || !x.trim() || x.length>max) throw new Error(`${label} must be non-empty text (max ${max}).`); return x.trim(); };
const assertUser = id => { if(typeof id!=='string' || !id.trim()) throw new Error('Authenticated user identity is required.'); return id; };
const parseChanges = input => { if(typeof input !== 'string' || input.length>10000) throw new Error('Changes must be a JSON object under 10000 characters.'); let obj; try{obj=JSON.parse(input)}catch{throw new Error('Changes must be valid JSON.')} if(!obj||typeof obj!=='object'||Array.isArray(obj))throw new Error('Changes must be a JSON object.');return obj; };
const only = (obj, fields) => { const keys=Object.keys(obj); if(!keys.length || keys.some(k=>!fields.includes(k))) throw new Error(`Allowed fields: ${fields.join(', ')}.`); };
const checked = async (res, label) => { if(!res.ok) throw new Error(`${label} could not be accessed (HTTP ${res.status}). Check permissions and installation.`); return res.json(); };
const dateValid = v => typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0,10)===v;
const pageId = url => { let u;try{u=new URL(url)}catch{throw new Error('Invalid Confluence URL.')} if(u.protocol!=='https:'||!u.hostname.endsWith('.atlassian.net'))throw new Error('Use an Atlassian Cloud page URL.'); const m=(u.pathname+u.search).match(/\/pages\/(\d+)(?:\/|$)|[?&]pageId=(\d+)/);if(!m)throw new Error('Page URL must have a numeric page ID.'); return m[1]||m[2]; };
const ensureSameSite = (url, page) => { const base=page?._links?.base; if(!base) throw new Error('Cannot verify that the Confluence URL belongs to this site; update is disabled.'); let expected, actual; try { expected=new URL(base).hostname; actual=new URL(url).hostname; } catch { throw new Error('Cannot verify the Confluence page host.'); } if(expected!==actual)throw new Error('Confluence URL must belong to the current site.'); };
const escapeHtml = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const issueRead = async key => checked(await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=summary,status,assignee,duedate,updated`,{headers:{Accept:'application/json'}}),'Jira issue');
const pageRead = async id => checked(await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${id}?body-format=storage`,{headers:{Accept:'application/json'}}),'Confluence page');
const ensurePromise = async (find, id) => { const p=await find(text(id,'Promise ID',80)); if(!p)throw new Error('Promise not found.');return p; };
const owner = req => assertUser(req?.context?.accountId);
const actionUser = payload => assertUser(payload?.context?.accountId);

export function makeReview({findPromise, validatePromise, prefix}) {
  async function stage(payload) {
    const accountId=actionUser(payload); // Forge-supplied action context, never an AI-provided input
    const operation=text(payload.operation,'Operation',40);
    const changes=parseChanges(payload.changes || '{}');
    let promise=null, target='', version='', validated=changes;
    if(operation==='promise_create') {
      only(changes,['customer','title','owner','dueDate','status','description','jiraIssueKey','confluenceUrl']);
      validated=validatePromise(changes);target=validated.customer;
    } else {
      promise=await ensurePromise(findPromise,payload.promiseId);
      target=promise.id;version=promise.updatedAt||promise.createdAt||'';
      if(operation==='promise_update') {
        if(promise.isDemo)throw new Error('Demo records are protected.');
        only(changes,['customer','title','owner','dueDate','status','description','jiraIssueKey','confluenceUrl']);
        validatePromise({...promise,...changes});
      } else if(operation==='promise_delete') {
        if(promise.isDemo)throw new Error('Demo records are protected.');
        if(Object.keys(changes).length)throw new Error('Delete accepts an empty changes object.');
      } else if(operation==='jira_update') {
        only(changes,['summary','description','dueDate','assigneeAccountId','status']);
        if(Object.keys(changes).length!==1)throw new Error('Propose one Jira field per request.');
        if(!promise.jiraIssueKey)throw new Error('No Jira issue is linked to this promise.');
        if(changes.summary!==undefined) text(changes.summary,'Summary',240);
        if(changes.description!==undefined) text(changes.description,'Description',4000);
        if(changes.dueDate!==undefined && !dateValid(changes.dueDate))throw new Error('Jira due date must be a valid YYYY-MM-DD date.');
        if(changes.assigneeAccountId!==undefined)text(changes.assigneeAccountId,'Assignee account ID',150);
        if(changes.status!==undefined)text(changes.status,'Status',100);
        const issue=await issueRead(promise.jiraIssueKey);target=issue.key;version=issue.fields?.updated||'';
        if(!version)throw new Error('Jira did not return an update timestamp; cannot safely stage this change.');
      } else if(operation==='confluence_append') {
        only(changes,['text']); text(changes.text,'Text to append',4000);
        if(!promise.confluenceUrl)throw new Error('No Confluence page is linked to this promise.');
        target=pageId(promise.confluenceUrl);const page=await pageRead(target);ensureSameSite(promise.confluenceUrl,page);version=String(page.version?.number||'');
        if(!version || page.status!=='current' || !page.body?.storage || typeof page.body.storage.value!=='string')throw new Error('Cannot safely prepare this page; published page, version and storage body are required.');
      } else throw new Error('Unsupported operation. Jira and Confluence deletion are not supported.');
    }
    const id=randomUUID();const now=Date.now();
    const proposal={id,accountId,operation,promiseId:promise?.id||'',target,changes:validated,version,createdAt:new Date(now).toISOString(),expiresAt:new Date(now+30*60000).toISOString()};
    await kvs.set(`${userPrefix(accountId)}${id}`,proposal,{ttl:{unit:'HOURS',value:1}});
    return {status:'awaiting_review',proposalId:id,message:'No change has been applied. Open Meridian > Rovo change requests, refresh, review and confirm this request within 30 minutes.'};
  }
  async function list(req) {
    const accountId=owner(req); let cursor;const proposals=[];
    do{let q=kvs.query().where('key',WhereConditions.beginsWith(userPrefix(accountId))).limit(20);if(cursor)q=q.cursor(cursor);const page=await q.getMany();for(const item of page.results||[]){const p=item.value;if(p && p.accountId===accountId && Date.parse(p.expiresAt)>Date.now() && !(await kvs.get(claimKey(p.id)))){const {accountId:_,...safe}=p;proposals.push(safe);}}cursor=page.nextCursor;}while(cursor);
    return proposals.sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  }
  async function reject(req) {
    const accountId=owner(req), id=text(req?.payload?.id,'Proposal ID',80); const p=await kvs.get(`${userPrefix(accountId)}${id}`);
    if(!p||p.accountId!==accountId)throw new Error('Request not found.');await kvs.delete(`${userPrefix(accountId)}${id}`);return {success:true};
  }
  async function approve(req) {
    const accountId=owner(req), id=text(req?.payload?.id,'Proposal ID',80);const key=`${userPrefix(accountId)}${id}`;const p=await kvs.get(key);
    if(!p||p.accountId!==accountId||Date.parse(p.expiresAt)<=Date.now())throw new Error('Request expired or not found.');
    // Atomic create-once lock; never cleared after failures: uncertain outcomes require a fresh proposal.
    try{await kvs.set(claimKey(id),{claimedAt:new Date().toISOString()},{keyPolicy:'FAIL_IF_EXISTS',ttl:{unit:'DAYS',value:1}})}catch{throw new Error('Request was already processed or could not be claimed. Create a new request.');}
    try {
      const now=new Date().toISOString();
      if(p.operation==='promise_create') {
        const fields=validatePromise(p.changes);const record={id:`MRD-${randomUUID().slice(0,8).toUpperCase()}`,...fields,evidence:[],evidenceIds:[],lastAssessment:null,lastInspectedEvidence:null,isDemo:false,createdAt:now,updatedAt:now};await kvs.set(`${prefix}${record.id}`,record);return {message:`Created promise ${record.id}.`};
      }
      const current=await ensurePromise(findPromise,p.promiseId);
      if(p.operation==='promise_update'||p.operation==='promise_delete') {
        if(current.isDemo)throw new Error('Demo records are protected.');
        if((current.updatedAt||current.createdAt||'')!==p.version)throw new Error('Promise changed since proposal; request a new review.');
        if(p.operation==='promise_delete'){await kvs.delete(`${prefix}${current.id}`);return {message:`Deleted promise ${current.id}.`};}
        const fields=validatePromise({...current,...p.changes});await kvs.set(`${prefix}${current.id}`,{...current,...fields,updatedAt:now});return {message:`Updated promise ${current.id}.`};
      }
      if(p.operation==='jira_update') {
        if(current.jiraIssueKey!==p.target)throw new Error('Linked Jira issue changed; request a new review.');
        const issue=await issueRead(p.target);if(issue.fields?.updated!==p.version)throw new Error('Jira issue changed since proposal; request a new review.');
        const [field,value]=Object.entries(p.changes)[0];let response;
        if(field==='status') {
          const data=await checked(await api.asUser().requestJira(route`/rest/api/3/issue/${p.target}/transitions`,{headers:{Accept:'application/json'}}),'Jira transitions');
          const matches=(data.transitions||[]).filter(t=>t.name.toLowerCase()===value.toLowerCase());if(matches.length!==1)throw new Error('Requested status is not a unique available transition.');
          response=await api.asUser().requestJira(route`/rest/api/3/issue/${p.target}/transitions`,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({transition:{id:matches[0].id}})});
        } else {
          const fields=field==='dueDate'?{duedate:value}:field==='assigneeAccountId'?{assignee:{accountId:value}}:field==='description'?{description:{type:'doc',version:1,content:value.split('\n').map(line=>({type:'paragraph',content:line?[{type:'text',text:line}]:[]}))}}:{summary:value};
          response=await api.asUser().requestJira(route`/rest/api/3/issue/${p.target}`,{method:'PUT',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({fields})});
        }
        if(!response.ok)throw new Error(`Jira update failed (HTTP ${response.status}). Check permissions, workflow and editable fields.`);return {message:`Updated Jira issue ${p.target}.`};
      }
      if(p.operation==='confluence_append') {
        if(pageId(current.confluenceUrl)!==p.target)throw new Error('Linked Confluence page changed; request a new review.');
        const page=await pageRead(p.target);ensureSameSite(current.confluenceUrl,page);if(String(page.version?.number)!==p.version||page.status!=='current'||typeof page.body?.storage?.value!=='string')throw new Error('Page changed or is unavailable; request a new review.');
        const addition=p.changes.text.split(/\n/).map(line=>`<p>${escapeHtml(line)||'<br />'}</p>`).join('');
        const body={id:p.target,status:'current',title:page.title,body:{representation:'storage',value:page.body.storage.value+addition},version:{number:page.version.number+1,message:'Meridian approved addition'}};
        const res=await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${p.target}`,{method:'PUT',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(body)});
        if(!res.ok)throw new Error(`Confluence update failed (HTTP ${res.status}); check permissions or page version.`);return {message:`Updated Confluence page ${p.target}.`};
      }
      throw new Error('Unsupported request.');
    } finally { await kvs.delete(key); }
  }
  return {stage,list,reject,approve};
}
