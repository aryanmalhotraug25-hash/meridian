import React, { useCallback, useEffect, useMemo, useState } from "react";
import "./App.css";
import { assessRisk } from "./risk";

const IS_LOCAL = ["localhost", "127.0.0.1"].includes(window.location.hostname);
const STORAGE_KEY = "meridian_local_promises_v2";
const STATUSES = ["Awaiting evidence", "On Track", "At Risk", "Blocked", "Fulfilled"];
const EMPTY = { customer:"", title:"", owner:"", dueDate:"", status:"Awaiting evidence", description:"", jiraIssueKey:"", confluenceUrl:"" };
const DEMOS = [
  { id:"LOCAL-DEMO-1", customer:"Acme Corporation", title:"Deliver customer analytics dashboard", owner:"Sales Team", dueDate:"2027-01-15", status:"At Risk", description:"Customer expects analytics dashboards with export and reporting capabilities.", jiraIssueKey:"", confluenceUrl:"", isDemo:true },
  { id:"LOCAL-DEMO-2", customer:"Northstar Technologies", title:"Complete CRM data migration", owner:"Implementation Team", dueDate:"2027-02-10", status:"On Track", description:"Migrate existing customer records into the new CRM environment.", jiraIssueKey:"", confluenceUrl:"", isDemo:true },
  { id:"LOCAL-DEMO-3", customer:"Vertex Solutions", title:"Provide API integration", owner:"Engineering Team", dueDate:"2026-12-20", status:"Blocked", description:"Provide API connectivity between the customer's platform and our product.", jiraIssueKey:"", confluenceUrl:"", isDemo:true }
].map(p => ({...p, evidence:[], evidenceIds:[], lastAssessment:null, createdAt:new Date().toISOString(), updatedAt:new Date().toISOString()}));

const readLocal = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) { const value = JSON.parse(raw); if (Array.isArray(value)) return value; }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(DEMOS));
    return DEMOS;
  } catch { return DEMOS; }
};
const writeLocal = value => localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
const daysLeft = date => {
  if (!date) return null;
  const now = new Date();
  const a = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const b = Date.parse(`${date}T00:00:00Z`);
  return Number.isNaN(b) ? null : Math.round((b-a)/86400000);
};
const dateLabel = value => value ? new Date(`${value}T00:00:00`).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"}) : "Not set";
const dateTime = value => value ? new Date(value).toLocaleString("en-IN") : "Not available";
const errText = e => e?.message || String(e || "Something went wrong.");
const statusClass = s => ({ "On Track":"on-track","At Risk":"at-risk","Blocked":"blocked","Fulfilled":"fulfilled" }[s] || "awaiting");

function localRisk(p) {
  return assessRisk(p, null, null, p.jiraIssueKey || p.confluenceUrl ? ['Local preview cannot retrieve sources'] : []);
}
async function invokeApp(name,payload={}) {
  if (IS_LOCAL) {
    let records = readLocal();
    switch(name) {
      case "listPromises": return records;
      case "getPromise": return records.find(p=>p.id===payload.id)||null;
      case "createPromise": {
        const p={...payload,id:`LOCAL-${Date.now()}`,isDemo:false,evidence:[],evidenceIds:[],lastAssessment:null,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
        writeLocal([p,...records]); return p;
      }
      case "updatePromise": {
        const next=records.map(p=>p.id===payload.id?{...p,...payload,lastAssessment:null,lastInspectedEvidence:null,updatedAt:new Date().toISOString()}:p);
        writeLocal(next); return next.find(p=>p.id===payload.id);
      }
      case "deletePromise": {
        const p=records.find(x=>x.id===payload.id);
        if(p?.isDemo) throw new Error("Demo records are protected. Use Clear Demo Data.");
        writeLocal(records.filter(x=>x.id!==payload.id)); return {success:true};
      }
      case "loadDemoData": {
        const ids=new Set(records.filter(p=>p.isDemo).map(p=>p.id));
        const add=DEMOS.filter(p=>!ids.has(p.id));
        writeLocal([...add,...records]); return {success:true,count:add.length};
      }
      case "clearDemoData": writeLocal(records.filter(p=>!p.isDemo)); return {success:true};
      case "getDashboard": return {promises:records};
      case "getIntegrityReport": {
        const items=records.map(p=>({id:p.id,customer:p.customer,title:p.title,owner:p.owner,dueDate:p.dueDate,status:p.status,...(p.lastAssessment||localRisk(p))}));
        return {total:items.length,assessed:items.filter(p=>p.assessedAt).length,highOrCritical:items.filter(p=>p.score>=35).length,overdue:items.filter(p=>p.dueDate&&p.dueDate<new Date().toISOString().slice(0,10)&&p.status!=="Fulfilled").length,items};
      }
      case "inspectPromise": {
        const p=records.find(x=>x.id===payload.id); if(!p) throw new Error("Promise not found.");
        const assessment=localRisk(p);
        const updated={...p,lastAssessment:assessment,lastInspectedEvidence:{inspectedAt:new Date().toISOString(),jira:null,confluence:null,errors:["Live source inspection is only available in the installed Atlassian app."]}};
        writeLocal(records.map(x=>x.id===p.id?updated:x));
        return {promise:updated,assessment,errors:["Local preview does not call Jira or Confluence."]};
      }
      case "getTeamworkGraphContext": return {available:false,message:"Teamwork Graph is available only inside the installed Atlassian workspace.",items:[]};
      default: throw new Error(`"${name}" is not supported in local preview.`);
    }
  }
  const {invoke}=await import("@forge/bridge");
  return invoke(name,payload);
}

function Risk({assessment}) {
  if (!assessment) return <span className="risk-pill neutral">Not assessed</span>;
  return <span className={`risk-pill ${assessment.score>=60?"critical":assessment.score>=35?"high":assessment.score>=15?"moderate":"low"}`}>{assessment.band} · {assessment.score}/100</span>;
}

function RovoReviews({onApplied,selected}) {
  const [items,setItems]=useState([]), [error,setError]=useState(""), [busy,setBusy]=useState(false), [message,setMessage]=useState("");
  async function openAgent(){
    setError("");setMessage("");setBusy(true);
    try {
      const {rovo}=await import("@forge/bridge");
      if (!rovo || typeof rovo.open !== "function") throw new Error("This Forge Bridge version does not support opening Rovo.");
      const prompt=selected?.id ? `I want to review Meridian promise ${selected.id}. Ask me what change I would like to propose.` : "Help me review a Meridian promise. Ask me for its promise ID and what change I would like to propose.";
      await rovo.open({type:"forge",agentName:"Meridian Promise Assistant",agentKey:"meridian-agent",prompt});
    } catch(e) {setError(`Could not open the Meridian agent: ${errText(e)}. You can also use Ask Rovo and select Meridian Promise Assistant.`);}
    finally {setBusy(false);}
  }
  async function refresh(){setBusy(true);setError("");try{const result=await invokeApp("listRovoProposals");setItems(Array.isArray(result)?result:[]);}catch(e){setError(errText(e));}finally{setBusy(false);}}
  async function decide(p,approve){
    const verb=approve?"Apply":"Reject";
    if(!window.confirm(`${verb} this ${p.operation} request for ${p.target || "a new promise"}?\n\n${JSON.stringify(p.changes,null,2)}${p.operation==="promise_delete"?"\n\nThis permanently deletes the Meridian record.":""}`))return;
    setBusy(true);setError("");setMessage("");
    try{const result=await invokeApp(approve?"approveRovoProposal":"rejectRovoProposal",{id:p.id});setMessage(result?.message || "Request rejected.");await refresh();if(approve)await onApplied();}
    catch(e){await refresh();setError(errText(e));}finally{setBusy(false);}
  }
  if(IS_LOCAL)return <section className="rovo-panel"><div><h2>Rovo change requests</h2><p>Review is available only in the installed Jira app.</p></div></section>;
  return <section className="rovo-panel"><div className="rovo-head"><div><div className="eyebrow">HUMAN REVIEW REQUIRED</div><h2>Rovo change requests</h2><p>Ask the Meridian assistant to propose a change. Nothing is applied without your confirmation here.</p></div><div className="rovo-head-actions"><button className="primary-button" disabled={busy} onClick={openAgent}>✦ Open Meridian assistant</button><button className="secondary-button" disabled={busy} onClick={refresh}>Refresh requests</button></div></div>
    <p className="rovo-note">Requests are visible only to the user who proposed them. They expire after 30 minutes. Jira and Confluence deletion is not supported.</p>
    {error&&<div className="form-error" role="alert">{error}</div>}{message&&<p role="status">{message}</p>}
    {!items.length?<div className="rovo-empty">No requests loaded. Select Refresh requests after asking the agent.</div>:items.map(p=><article className="proposal" key={p.id}><div className="proposal-heading"><strong>{p.operation.replaceAll('_',' ')}</strong><span>Target: {p.target || "New promise"} {p.promiseId ? ` · ${p.promiseId}` : ""}</span></div><div className="proposal-changes">{Object.entries(p.changes).length?Object.entries(p.changes).map(([k,v])=><div key={k}><span>{k}</span><strong>{String(v)}</strong></div>):<div><span>Action</span><strong>Permanently delete this Meridian promise</strong></div>}</div><small>Expires {dateTime(p.expiresAt)}. Confirm only if the target and every value are correct. A Confluence append may affect drafts.</small><div className="proposal-actions"><button className="secondary-button" disabled={busy} onClick={()=>decide(p,false)}>Reject</button><button className={p.operation==='promise_delete'?"delete-button":"primary-button"} disabled={busy} onClick={()=>decide(p,true)}>{p.operation==='promise_delete'?"Confirm deletion":"Confirm change"}</button></div></article>)}
  </section>;
}

function PortfolioCharts({records}) {
  const unfulfilled = records.filter(p=>p.status!=="Fulfilled");
  const groups = [
    {label:"Overdue",value:unfulfilled.filter(p=>daysLeft(p.dueDate)!==null&&daysLeft(p.dueDate)<0).length,color:"#d37a74"},
    {label:"Due in 0–7 days",value:unfulfilled.filter(p=>{const d=daysLeft(p.dueDate);return d!==null&&d>=0&&d<=7;}).length,color:"#d6a65e"},
    {label:"Due later",value:unfulfilled.filter(p=>{const d=daysLeft(p.dueDate);return d!==null&&d>7;}).length,color:"#7f9db4"},
    {label:"No due date",value:unfulfilled.filter(p=>daysLeft(p.dueDate)===null).length,color:"#9da8b5"}
  ];
  const bands=["Critical","High","Moderate","Low"];
  const assessed=records.filter(p=>p.lastAssessment);
  const unassessed=records.length-assessed.length;
  return <section className="analytics" aria-label="Portfolio analysis"><div className="analytics-title"><div><div className="eyebrow">A CLEARER PICTURE</div><h2>Portfolio overview</h2><p>A quick look at timing and assessed risk.</p></div><span className="analytics-note">Live from your ledger</span></div><div className="chart-grid">
    <article className="chart-card"><div className="chart-heading"><div><h3>Delivery horizon</h3><p>Open promises grouped by due date</p></div><strong>{unfulfilled.length}<small> open</small></strong></div><div className="stacked-bar" role="img" aria-label={groups.map(g=>`${g.label}: ${g.value}`).join(", ")}>{groups.map(g=><span key={g.label} style={{width:`${unfulfilled.length?g.value/unfulfilled.length*100:0}%`,background:g.color}}/>)}</div><div className="chart-legend">{groups.map(g=><div key={g.label}><span><i style={{background:g.color}}/>{g.label}</span><b>{g.value}</b></div>)}</div><small className="chart-foot">Based on promise dates; fulfilled promises excluded.</small></article>
    <article className="chart-card"><div className="chart-heading"><div><h3>Assessment coverage</h3><p>Risk scores from this browser session</p></div><strong>{assessed.length}<small> / {records.length} assessed</small></strong></div><div className="risk-bars">{bands.map((band,i)=>{const count=assessed.filter(p=>p.lastAssessment.band===band).length;return <div className="bar-row" key={band}><span>{band}</span><div><i style={{width:`${records.length?count/records.length*100:0}%`,background:["#c96770","#d9956e","#d6a65e","#71a990"][i]}}/></div><b>{count}</b></div>})}</div><small className="chart-foot">{unassessed} not assessed · scores reset when you refresh.</small></article>
  </div></section>;
}

export default function App() {
  const [records,setRecords]=useState([]);
  const [selectedId,setSelectedId]=useState(null);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState("");
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [search,setSearch]=useState("");
  const [filter,setFilter]=useState("All");
  const [modal,setModal]=useState(false);
  const [editing,setEditing]=useState(false);
  const [form,setForm]=useState(EMPTY);
  const [formError,setFormError]=useState("");
  const [report,setReport]=useState(null);
  const [graph,setGraph]=useState(null);

  const load = useCallback(async (preserve=true) => {
    setLoading(true); setError("");
    try {
      const result=await invokeApp("listPromises");
      const list=Array.isArray(result)?result:[];
      setRecords(list);
      setSelectedId(current=>preserve&&current&&list.some(p=>p.id===current)?current:(list[0]?.id||null));
    } catch(e) { setError(errText(e)); }
    finally { setLoading(false); }
  },[]);
  useEffect(()=>{load(false);},[load]);

  const selected=useMemo(()=>records.find(p=>p.id===selectedId)||null,[records,selectedId]);
  const metrics=useMemo(()=>({
    total:records.length,
    awaiting:records.filter(p=>p.status==="Awaiting evidence").length,
    risk:records.filter(p=>p.status==="At Risk").length,
    blocked:records.filter(p=>p.status==="Blocked").length,
    fulfilled:records.filter(p=>p.status==="Fulfilled").length,
    overdue:records.filter(p=>p.dueDate&&p.dueDate<new Date().toISOString().slice(0,10)&&p.status!=="Fulfilled").length
  }),[records]);
  const visible=useMemo(()=>records.filter(p=>{
    const q=search.trim().toLowerCase();
    const match=!q||[p.customer,p.title,p.owner,p.jiraIssueKey,p.status,p.id].some(v=>String(v||"").toLowerCase().includes(q));
    const f=filter==="All"||(filter==="Awaiting evidence"&&p.status==="Awaiting evidence")||(filter==="High risk"&&["At Risk","Blocked"].includes(p.status))||(filter==="Fulfilled"&&p.status==="Fulfilled");
    return match&&f;
  }),[records,search,filter]);


  const openNew=()=>{setEditing(false);setForm(EMPTY);setFormError("");setModal(true);};
  const openEdit=()=>{if(!selected)return;setEditing(true);setForm({...EMPTY,...selected});setFormError("");setModal(true);};
  const closeModal=()=>{if(busy==="save")return;setModal(false);};
  const change=(key,value)=>setForm(current=>({...current,[key]:value}));

  async function savePromise(e) {
    e.preventDefault(); setFormError("");
    if(!form.customer.trim()||!form.title.trim()||!form.owner.trim()){setFormError("Customer, commitment, and owner are required.");return;}
    if(form.dueDate&&!/^\d{4}-\d{2}-\d{2}$/.test(form.dueDate)){setFormError("Enter a valid delivery date.");return;}
    if(form.jiraIssueKey.trim()&&!/^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(form.jiraIssueKey.trim())){setFormError("Use a Jira key such as PROJ-123.");return;}
    if(form.confluenceUrl.trim()){try{const u=new URL(form.confluenceUrl);if(u.protocol!=="https:"||!(u.hostname==="atlassian.net"||u.hostname.endsWith(".atlassian.net")))throw 0;}catch{setFormError("Enter a valid Atlassian Confluence URL.");return;}}
    setBusy("save");
    try {
      const payload={...EMPTY,...form,customer:form.customer.trim(),title:form.title.trim(),owner:form.owner.trim(),jiraIssueKey:form.jiraIssueKey.trim().toUpperCase(),confluenceUrl:form.confluenceUrl.trim()};
      const result=editing?await invokeApp("updatePromise",{...payload,id:selected.id}):await invokeApp("createPromise",payload);
      setModal(false); await load(false); if(result?.id)setSelectedId(result.id);
      setNotice(editing?"Promise updated.":"Promise recorded successfully.");
    } catch(e2){setFormError(errText(e2));}
    finally{setBusy("");}
  }
  async function removePromise() {
    if(!selected||selected.isDemo)return;
    if(!window.confirm(`Delete "${selected.title}" for ${selected.customer}?`))return;
    setBusy("delete");
    try{await invokeApp("deletePromise",{id:selected.id});setSelectedId(null);await load(false);setNotice("Promise deleted.");}
    catch(e){setError(errText(e));}finally{setBusy("");}
  }
  async function inspect() {
    if(!selected)return;
    setBusy("inspect");setError("");setNotice("");
    try {
      const result=await invokeApp("inspectPromise",{id:selected.id});
      setRecords(old=>old.map(p=>p.id===selected.id?(result.promise||p):p));
      if(result.errors?.length){setError("Inspection incomplete: " + result.errors.join(" "));}
      else setNotice("Inspection complete for this session. Source details and assessments are not saved; review before acting.");
    } catch(e){setError(errText(e));}
    finally{setBusy("");}
  }
  async function loadDemo() {
    setBusy("demo");
    try{const r=await invokeApp("loadDemoData");await load(false);setNotice(r?.message || (r?.count===0?"Demo data is already loaded.":"Demo data loaded."));}
    catch(e){setError(errText(e));}finally{setBusy("");}
  }
  async function clearDemo() {
    if(!window.confirm("Remove all Meridian demo records? Your live promises will remain."))return;
    setBusy("demo");
    try{await invokeApp("clearDemoData");setSelectedId(null);await load(false);setNotice("Demo records cleared.");}
    catch(e){setError(errText(e));}finally{setBusy("");}
  }
  async function refreshReport() {
    setBusy("report");
    try{const items=records.map(p=>({id:p.id,customer:p.customer,title:p.title,owner:p.owner,dueDate:p.dueDate,status:p.status,score:p.lastAssessment?.score ?? null,band:p.lastAssessment?.band || "Not assessed",reasons:p.lastAssessment?.reasons || []}));setReport({total:items.length,assessed:items.filter(p=>p.score!==null).length,highOrCritical:items.filter(p=>p.score!==null&&p.score>=35).length,overdue:items.filter(p=>p.dueDate&&p.dueDate<new Date().toISOString().slice(0,10)&&p.status!=="Fulfilled").length,items});}
    catch(e){setError(errText(e));}finally{setBusy("");}
  }
  async function loadGraph() {
    setBusy("graph");
    try{const r=await invokeApp("getTeamworkGraphContext");setGraph(r);}
    catch(e){setGraph({available:false,message:errText(e),items:[]});}
    finally{setBusy("");}
  }

  const assessment=selected?.lastAssessment;
  const days=selected?daysLeft(selected.dueDate):null;
  const lastSnapshot=selected?.lastInspectedEvidence;

  return <main className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-mark">M</div><div><div className="brand-name">MERIDIAN</div><div className="brand-subtitle">PROMISE INTEGRITY ENGINE</div></div></div>
      <div className="topbar-right"><span className="environment-label">{IS_LOCAL?"LOCAL PREVIEW":"ATLASSIAN WORKSPACE"}</span><button className="refresh-button" onClick={()=>load(true)} disabled={loading}>↻ Refresh</button><button className="primary-button" onClick={openNew}>＋ Record Promise</button></div>
    </header>

    <section className="page-intro">
      <div><div className="eyebrow">SALES COMMITMENT INTELLIGENCE</div><h1>Promise Ledger</h1><p>Connect what Sales promised with what delivery systems can actually show.</p></div>
      <div className="intro-tagline">Evidence first.<br/>Commitments second.</div>
    </section>

    {error&&<div className="app-alert error-alert" role="alert"><span>{error}</span><button onClick={()=>setError("")} aria-label="Dismiss">×</button></div>}
    {notice&&<div className="app-alert success-alert" role="status"><span>{notice}</span><button onClick={()=>setNotice("")} aria-label="Dismiss">×</button></div>}

    <section className="metrics">
      {[["TOTAL PROMISES",metrics.total,"Recorded commitments","indigo"],["AWAITING EVIDENCE",metrics.awaiting,"Sales-marked status","indigo"],["AT RISK",metrics.risk,"Requires attention","amber"],["BLOCKED",metrics.blocked,"Delivery obstacles","red"],["OVERDUE",metrics.overdue,"Past due, not fulfilled","red"],["FULFILLED",metrics.fulfilled,"Sales-recorded outcome","teal"]].map(([label,value,note,tone])=><article className="metric-card" key={label}><div className="metric-label">{label}</div><div className={`metric-value ${tone}`}>{value}</div><div className="metric-footnote">{note}</div></article>)}
    </section>

    <PortfolioCharts records={records} />

    <RovoReviews onApplied={()=>load(true)} selected={selected} />

    <section className="workspace">
      <section className="ledger-panel">
        <div className="panel-heading"><div><h2>Commitment Register</h2><p>Customer promises across your sales pipeline</p></div><span className="record-count">{visible.length} RECORDS</span></div>
        <div className="ledger-toolbar"><div className="search-box"><span className="search-icon">⌕</span><input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search customer, promise, owner or Jira key..." aria-label="Search promises"/></div><div className="filter-row">{["All","Awaiting evidence","High risk","Fulfilled"].map(f=><button key={f} className={`filter-button ${filter===f?"active":""}`} onClick={()=>setFilter(f)}>{f}</button>)}</div></div>
        <div className="promise-list">
          {loading?<div className="empty-state"><div className="loading-spinner"/><p>Loading promise records...</p></div>:visible.length===0?<div className="empty-state"><div className="empty-icon">◇</div><h3>No promises found</h3><p>Change the search or record a new commitment.</p><button className="primary-button" onClick={openNew}>＋ Record Promise</button></div>:visible.map(p=>{const left=daysLeft(p.dueDate);return <button key={p.id} className={`promise-row ${selectedId===p.id?"selected":""}`} onClick={()=>setSelectedId(p.id)}><div className="promise-row-main"><div className="promise-customer">{p.customer} {p.isDemo&&<span className="demo-label">DEMO</span>}</div><div className="promise-title">{p.title}</div><div className="promise-meta"><span>{p.owner||"Unassigned"}</span>{p.jiraIssueKey&&<span className="jira-key">{p.jiraIssueKey}</span>}</div></div><div className="promise-row-side"><span className={`status ${statusClass(p.status)}`}>{p.status}</span><span className="promise-due-date">{dateLabel(p.dueDate)}</span>{left!==null&&<span className="days-remaining">{left<0?`${Math.abs(left)}d overdue`:left===0?"Due today":`${left}d left`}</span>}</div></button>;})}
        </div>
        <div className="demo-controls"><div className="demo-description"><strong>Judge Demo Mode</strong><span>Sample records are labelled and safely removable.</span></div><div className="demo-actions"><button className="secondary-button" onClick={loadDemo} disabled={busy==="demo"}>{busy==="demo"?"Working...":"Load Demo Data"}</button><button className="text-button" onClick={clearDemo} disabled={busy==="demo"}>Clear Demo Data</button></div></div>
      </section>

      <section className="detail-panel">
        {!selected?<div className="detail-empty"><div className="empty-icon">◇</div><h3>Select a promise</h3><p>Inspect the commitment, linked sources, and risk signals.</p></div>:<>
          <div className="detail-header"><div><div className="eyebrow">PROMISE DETAILS</div><h2>{selected.customer}</h2></div><span className={`status ${statusClass(selected.status)}`}>{selected.status}</span></div>
          <div className="detail-commitment"><div className="detail-label">CUSTOMER COMMITMENT</div><h3>{selected.title}</h3>{selected.description&&<p>{selected.description}</p>}</div>
          <div className="detail-facts"><div className="detail-fact"><span>OWNER</span><strong>{selected.owner||"Unassigned"}</strong></div><div className="detail-fact"><span>DUE DATE</span><strong>{dateLabel(selected.dueDate)}</strong></div><div className="detail-fact"><span>RECORD ID</span><strong>{selected.id}</strong></div><div className="detail-fact"><span>RECORD TYPE</span><strong>{selected.isDemo?"Demo record":"Live record"}</strong></div></div>
          <div className="detail-actions"><button className="secondary-button" onClick={openEdit} disabled={selected.isDemo}>Edit Promise</button><button className="delete-button" onClick={removePromise} disabled={selected.isDemo||busy==="delete"}>Delete Promise</button>{selected.isDemo&&<span className="protected-label">Demo protected</span>}</div>

          <div className="detail-section">
            <div className="section-heading"><div><h3>Promise Integrity Engine</h3><p>Rule-based triage from promise fields and inspected source signals.</p></div><Risk assessment={assessment}/></div>
            <button className="primary-button inspect-button" onClick={inspect} disabled={busy==="inspect"}>{busy==="inspect"?"Inspecting sources...":"Run Evidence Inspection"}</button>
            {assessment?<div className="assessment-card">
              <div className="score-line"><div><span className="score-kicker">TRIAGE SCORE</span><strong>{assessment.score}<small> / 100</small></strong></div><span className={`risk-pill ${assessment.score>=60?"critical":assessment.score>=35?"high":assessment.score>=15?"moderate":"low"}`}>{assessment.band} priority</span></div>
              <div className="score-track"><div style={{width:`${assessment.score}%`}}/></div>
              <p className="score-meaning">{assessment.band === "Critical" ? "Multiple or severe warning signals need prompt review." : assessment.band === "High" ? "Important warning signals need attention." : assessment.band === "Moderate" ? "Some warning signals need a closer look." : "Few configured warning signals were found—not a guarantee of delivery."}</p>
              <div className="coverage-note"><strong>Source coverage</strong><span>{assessment.coverage || "Current session"}</span></div>
              <h4>How the score was calculated</h4>
              {assessment.factors?.length ? <div className="factor-list">{assessment.factors.map((f,i)=><div className="factor-row" key={i}><div><strong>{f.label}</strong><span>{f.explanation}</span></div><b>+{f.points}</b></div>)}</div> : <p className="score-meaning">No configured warning points were triggered.</p>}
              <div className="formula">{assessment.rawScore ?? assessment.score} points {assessment.rawScore > 100 ? "capped at 100" : "total"} = <strong>{assessment.score}/100</strong></div>
              <h4>What to do next</h4>{assessment.recommendations?.length ? <ol className="recommendations">{assessment.recommendations.map((r,i)=><li key={i}>{r}</li>)}</ol> : <p className="score-meaning">{selected.status === "Fulfilled" ? "This promise is marked fulfilled. Review the delivery record and customer acceptance when needed; the status alone is not proof of acceptance." : "Continue monitoring delivery and confirm customer acceptance before marking this promise fulfilled."}</p>}
              <p className="disclaimer">{assessment.disclaimer} Dates use UTC calendar days. Assessed {dateTime(assessment.assessedAt)}.</p>
            </div>:<div className="integration-empty"><div><strong>No assessment yet</strong><p>Run an inspection to retrieve accessible Jira and Confluence data and calculate explainable risk signals.</p></div></div>}
          </div>

          <div className="detail-section jira-connection"><div className="section-heading"><div><h3>Jira Delivery Evidence</h3><p>{selected.jiraIssueKey?`Linked issue: ${selected.jiraIssueKey}`:"No Jira issue linked"}</p></div><span className="integration-label">JIRA</span></div>
            {lastSnapshot?.jira?<div className="source-card"><strong>{lastSnapshot.jira.key} · {lastSnapshot.jira.summary}</strong><span>Status: {lastSnapshot.jira.status} · Assignee: {lastSnapshot.jira.assignee}</span><span>Jira due date: {dateLabel(lastSnapshot.jira.dueDate)}</span>{lastSnapshot.jira.browseUrl&&<a href={lastSnapshot.jira.browseUrl} target="_blank" rel="noreferrer">Open Jira issue ↗</a>}</div>:<div className="integration-empty"><div><strong>{selected.jiraIssueKey||"No linked issue"}</strong><p>{selected.jiraIssueKey?"Run Evidence Inspection to fetch the live Jira issue.":"Link a Jira issue by editing this promise."}</p></div></div>}
            
          </div>

          <div className="detail-section"><div className="section-heading"><div><h3>Confluence Reference</h3><p>Read the linked page body where permissions allow.</p></div><span className="integration-label">CONFLUENCE</span></div>
            {lastSnapshot?.confluence?<div className="source-card"><strong>{lastSnapshot.confluence.title}</strong><span>{lastSnapshot.confluence.characterCount} readable characters · page {lastSnapshot.confluence.pageId}</span><p>{lastSnapshot.confluence.excerpt}</p>{selected.confluenceUrl&&<a href={selected.confluenceUrl} target="_blank" rel="noreferrer">Open Confluence page ↗</a>}</div>:<div className="integration-empty"><div><strong>{selected.confluenceUrl?(lastSnapshot?.errors?.length?"Page could not be inspected":"Page linked, not yet inspected"):"No Confluence page linked"}</strong><p>{selected.confluenceUrl?"Run Evidence Inspection to retrieve accessible page content.":"Edit this promise to attach an approved specification or decision page."}</p></div></div>}
            
          </div>
          <div className="integrity-note"><div className="integrity-note-icon">◇</div><div><strong>Evidence is not acceptance</strong><p>A Jira issue marked Done or a Confluence page containing scope does not prove that the customer accepted delivery. Meridian never auto-marks a promise Fulfilled.</p></div></div>
        </>}
      </section>
    </section>

    <section className="intelligence-grid">
      <article className="intelligence-card"><div className="section-heading"><div><h3>Portfolio Integrity Report</h3><p>Show assessments from this browser session.</p></div><button className="secondary-button" onClick={refreshReport} disabled={busy==="report"}>{busy==="report"?"Loading...":"Generate Report"}</button></div>
        {report&&<><div className="report-stats"><div><strong>{report.total}</strong><span>Total</span></div><div><strong>{report.assessed}</strong><span>Assessed</span></div><div><strong>{report.highOrCritical}</strong><span>High / critical</span></div><div><strong>{report.overdue}</strong><span>Overdue</span></div></div><div className="report-list">{report.items?.map(item=><button key={item.id} onClick={()=>setSelectedId(item.id)}><span><strong>{item.customer}</strong><small>{item.title}</small></span><Risk assessment={item.score===null?null:{score:item.score,band:item.band}}/></button>)}</div></>}
      </article>
      <article className="intelligence-card"><div className="section-heading"><div><h3>Teamwork Graph Context</h3><p>Optional integration; not enabled in this baseline.</p></div><button className="secondary-button" onClick={loadGraph} disabled={busy==="graph"}>{busy==="graph"?"Querying...":"Query Graph"}</button></div>
        {graph&&<div className="graph-result"><strong>{graph.available?"Connected response":"Unavailable / permission-limited"}</strong><p>{graph.message}</p>{graph.items?.map((item,i)=><div className="graph-item" key={item.id||i}><span>{item.type}</span><strong>{item.title}</strong></div>)}{graph.errors?.length>0&&<small>{graph.errors.map(e=>e.message||e).join(" · ")}</small>}</div>}
      </article>
    </section>

    {modal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)closeModal();}}><section className="promise-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-header"><div><div className="eyebrow">{editing?"UPDATE COMMITMENT":"NEW CUSTOMER COMMITMENT"}</div><h2 id="modal-title">{editing?"Edit Promise":"Record a Promise"}</h2><p>Capture exactly what Sales has committed to deliver.</p></div><button className="modal-close" onClick={closeModal} disabled={busy==="save"} aria-label="Close">×</button></div>
      <form className="promise-form" onSubmit={savePromise}><div className="form-grid">
        <label className="form-field"><span>Customer name *</span><input value={form.customer} onChange={e=>change("customer",e.target.value)} required maxLength={120} placeholder="Acme Corporation"/></label>
        <label className="form-field"><span>Commitment owner *</span><input value={form.owner} onChange={e=>change("owner",e.target.value)} required maxLength={120} placeholder="Enterprise Sales"/></label>
        <label className="form-field full-width"><span>Exact customer commitment *</span><input value={form.title} onChange={e=>change("title",e.target.value)} required maxLength={240} placeholder="What exactly was promised?"/></label>
        <label className="form-field"><span>Expected delivery date</span><input type="date" value={form.dueDate||""} onChange={e=>change("dueDate",e.target.value)}/></label>
        <label className="form-field"><span>Sales-tracked status</span><select value={form.status} onChange={e=>change("status",e.target.value)}>{STATUSES.map(s=><option key={s}>{s}</option>)}</select></label>
        <label className="form-field full-width"><span>Commitment context</span><textarea rows={3} value={form.description} onChange={e=>change("description",e.target.value)} maxLength={2000} placeholder="Scope, conditions, acceptance criteria, customer expectations..."/></label>
        <label className="form-field"><span>Linked Jira issue key</span><input value={form.jiraIssueKey} onChange={e=>change("jiraIssueKey",e.target.value)} maxLength={40} placeholder="PROJ-123"/><small>Issue must be visible to the current user.</small></label>
        <label className="form-field"><span>Confluence page URL</span><input type="url" value={form.confluenceUrl} onChange={e=>change("confluenceUrl",e.target.value)} maxLength={1000} placeholder="https://site.atlassian.net/wiki/..."/><small>Atlassian Cloud page URL with a page ID.</small></label>
      </div>{formError&&<div className="form-error" role="alert">{formError}</div>}<div className="modal-footer"><span className="required-note">* Required fields</span><div className="modal-footer-actions"><button type="button" className="secondary-button" onClick={closeModal} disabled={busy==="save"}>Cancel</button><button className="primary-button" type="submit" disabled={busy==="save"}>{busy==="save"?"Saving...":editing?"Save Changes":"Save Promise"}</button></div></div></form>
    </section></div>}

    <footer className="app-footer"><span>MERIDIAN · PROMISE INTEGRITY ENGINE</span><span>Evidence first. Commitments second.</span></footer>
  </main>;
}
