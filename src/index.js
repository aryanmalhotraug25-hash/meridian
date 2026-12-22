import { makeReview } from "./review";
import { assessRisk } from "./risk";
import Resolver from "@forge/resolver";
import api, { route } from "@forge/api";
import { kvs, WhereConditions } from "@forge/kvs";
import { randomUUID } from "crypto";

const resolver = new Resolver();
const PREFIX = "promise:";
const LIMIT = 20;
const STATUSES = ["Awaiting evidence", "On Track", "At Risk", "Blocked", "Fulfilled"];

const clean = (value, label, required = false, max = 2000) => {
  const text = String(value ?? "").trim();
  if (required && !text) throw new Error(`${label} is required.`);
  if (text.length > max) throw new Error(`${label} is too long (maximum ${max} characters).`);
  return text;
};

function validateDate(value) {
  const date = clean(value, "Due date");
  if (!date) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Due date must use YYYY-MM-DD.");
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error("Please provide a valid calendar date.");
  }
  return date;
}

function validatePromise(input = {}) {
  const status = input.status || "Awaiting evidence";
  if (!STATUSES.includes(status)) throw new Error("Invalid promise status.");
  const jiraIssueKey = clean(input.jiraIssueKey, "Jira issue key", false, 40).toUpperCase();
  if (jiraIssueKey && !/^[A-Z][A-Z0-9_]*-\d+$/.test(jiraIssueKey)) {
    throw new Error("Invalid Jira issue key. Example: PROJ-123.");
  }
  const confluenceUrl = clean(input.confluenceUrl, "Confluence URL", false, 1000);
  if (confluenceUrl) {
    let parsed;
    try { parsed = new URL(confluenceUrl); } catch { throw new Error("Confluence URL is invalid."); }
    if (parsed.protocol !== "https:" || !(parsed.hostname === "atlassian.net" || parsed.hostname.endsWith(".atlassian.net"))) {
      throw new Error("Use a valid Atlassian Confluence page URL.");
    }
  }
  return {
    customer: clean(input.customer, "Customer", true, 120),
    title: clean(input.title, "Commitment", true, 240),
    owner: clean(input.owner, "Owner", false, 120) || "Unassigned",
    dueDate: validateDate(input.dueDate),
    status,
    description: clean(input.description, "Description", false, 2000),
    jiraIssueKey,
    confluenceUrl
  };
}

const makeId = () => `MRD-${randomUUID().slice(0, 8).toUpperCase()}`;
const today = () => new Date().toISOString().slice(0, 10);

// Older releases may have stored user-restricted source content in shared KVS. Never return it.
function safePromise(p) {
  if (!p) return p;
  const { evidence, evidenceIds, lastAssessment, lastInspectedEvidence, ...safe } = p;
  return { ...safe, evidence: [], evidenceIds: [], lastAssessment: null, lastInspectedEvidence: null };
}
async function allPromises() {
  const items = [];
  let cursor;
  do {
    let query = kvs.query().where("key", WhereConditions.beginsWith(PREFIX)).limit(LIMIT);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany();
    for (const row of page.results || []) if (row.value) items.push(safePromise(row.value));
    cursor = page.nextCursor;
  } while (cursor);
  return items.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
}
async function findPromise(id) {
  return safePromise(await kvs.get(`${PREFIX}${clean(id, "Promise ID", true, 80)}`));
}
function extractPageId(url) {
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error("The Confluence URL is invalid."); }
  if (!(parsed.hostname === "atlassian.net" || parsed.hostname.endsWith(".atlassian.net"))) throw new Error("Only Atlassian Cloud Confluence URLs are supported.");
  const patterns = [
    /\/pages\/(\d+)(?:\/|$)/,
    /\/wiki\/spaces\/[^/]+\/pages\/(\d+)(?:\/|$)/,
    /[?&]pageId=(\d+)/
  ];
  for (const pattern of patterns) {
    const match = `${parsed.pathname}${parsed.search}`.match(pattern);
    if (match) return match[1];
  }
  throw new Error("Could not identify a Confluence page ID in this URL. Use a page URL containing /pages/123456.");
}
function stripMarkup(value = "") {
  return String(value).replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/\s+/g, " ").trim();
}
async function fetchJira(issueKey) {
  const fields = "summary,status,assignee,duedate,issuetype,project,priority,updated,created,resolution";
  const response = await api.asUser().requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=${fields}`,
    { headers: { Accept: "application/json" } }
  );
  if (response.status === 404) throw new Error(`Jira issue ${issueKey} was not found or is not visible to you.`);
  if (response.status === 403) throw new Error("Jira denied access. Check your project permissions.");
  if (!response.ok) throw new Error(`Jira returned HTTP ${response.status}.`);
  const issue = await response.json();
  const f = issue.fields || {};
  return {
    key: issue.key, id: issue.id, summary: f.summary || "",
    status: f.status?.name || "Unknown",
    statusCategory: f.status?.statusCategory?.name || "Unknown",
    assignee: f.assignee?.displayName || "Unassigned",
    dueDate: f.duedate || "", issueType: f.issuetype?.name || "Unknown",
    project: f.project?.name || f.project?.key || "",
    priority: f.priority?.name || "Unspecified",
    updated: f.updated || "", created: f.created || "",
    resolution: f.resolution?.name || "",
    browseUrl: "", fetchedAt: new Date().toISOString()
  };
}
async function fetchConfluence(url) {
  const pageId = extractPageId(url);
  const response = await api.asUser().requestConfluence(
    route`/wiki/api/v2/pages/${pageId}?body-format=storage`,
    { headers: { Accept: "application/json" } }
  );
  if (response.status === 404) throw new Error("Confluence page was not found or is not visible to you.");
  if (response.status === 403) throw new Error("Confluence denied access. Check page and space permissions.");
  if (!response.ok) throw new Error(`Confluence returned HTTP ${response.status}.`);
  const page = await response.json();
  const body = page.body?.storage?.value || page.body?.view?.value || "";
  const text = stripMarkup(body);
  return {
    pageId, title: page.title || "Untitled page", status: page.status || "unknown",
    version: page.version?.number || null, url: page._links?.webui || url,
    excerpt: text.slice(0, 1800), characterCount: text.length,
    fetchedAt: new Date().toISOString(),
    contentAvailable: Boolean(text)
  };
}
// -------------------- Promise ledger --------------------
resolver.define("listPromises", async () => allPromises());
resolver.define("getPromise", async ({ payload }) => {
  const record = await findPromise(payload?.id);
  if (!record) throw new Error("Promise not found.");
  return record;
});
resolver.define("createPromise", async ({ payload }) => {
  const fields = validatePromise(payload || {});
  const now = new Date().toISOString();
  const record = {
    id: makeId(), ...fields, evidence: [], evidenceIds: [],
    lastAssessment: null, lastInspectedEvidence: null,
    isDemo: false, createdAt: now, updatedAt: now
  };
  await kvs.set(`${PREFIX}${record.id}`, record);
  return record;
});
resolver.define("updatePromise", async ({ payload }) => {
  const id = clean(payload?.id, "Promise ID", true, 80);
  const existing = await findPromise(id);
  if (!existing) throw new Error("Promise not found.");
  if (existing.isDemo) throw new Error("Demo records are protected. Clear demo data to remove them.");
  const fields = validatePromise({ ...existing, ...payload });
  const updated = { ...existing, ...fields, updatedAt: new Date().toISOString() };
  await kvs.set(`${PREFIX}${id}`, updated);
  return updated;
});
resolver.define("deletePromise", async ({ payload }) => {
  const id = clean(payload?.id, "Promise ID", true, 80);
  const existing = await findPromise(id);
  if (!existing) throw new Error("Promise not found.");
  if (existing.isDemo) throw new Error("Demo records cannot be deleted individually. Use demo cleanup.");
  await kvs.delete(`${PREFIX}${id}`);
  return { success: true, id };
});
resolver.define("getDashboard", async () => {
  const promises = await allPromises();
  const current = today();
  return {
    total: promises.length,
    atRisk: promises.filter(p => p.status === "At Risk").length,
    blocked: promises.filter(p => p.status === "Blocked").length,
    fulfilled: promises.filter(p => p.status === "Fulfilled").length,
    overdue: promises.filter(p => p.dueDate && p.dueDate < current && p.status !== "Fulfilled").length,
    awaitingEvidence: promises.filter(p => p.status === "Awaiting evidence").length
  };
});

// -------------------- Evidence inspection --------------------
resolver.define("inspectPromise", async ({ payload }) => {
  const id = clean(payload?.id, "Promise ID", true, 80);
  const promise = await findPromise(id);
  if (!promise) throw new Error("Promise not found.");
  let jira = null;
  let confluence = null;
  const errors = [];
  if (promise.jiraIssueKey) {
    try { jira = await fetchJira(promise.jiraIssueKey); }
    catch (error) { errors.push(`Jira: ${error.message}`); }
  }
  if (promise.confluenceUrl) {
    try { confluence = await fetchConfluence(promise.confluenceUrl); }
    catch (error) { errors.push(`Confluence: ${error.message}`); }
  }
  if (!jira && !confluence && errors.length) throw new Error(errors.join(" "));
  const assessment = assessRisk(promise, jira, confluence, errors);
  const snapshot = {
    inspectedAt: new Date().toISOString(),
    jira: jira ? {
      key: jira.key, summary: jira.summary, status: jira.status,
      statusCategory: jira.statusCategory, assignee: jira.assignee,
      dueDate: jira.dueDate, updated: jira.updated, browseUrl: jira.browseUrl
    } : null,
    confluence: confluence ? {
      pageId: confluence.pageId, title: confluence.title,
      version: confluence.version, url: confluence.url,
      excerpt: confluence.excerpt, characterCount: confluence.characterCount,
      contentAvailable: confluence.contentAvailable
    } : null,
    errors
  };
  // Restricted source details stay in this browser session only, never shared KVS.
  const updated = { ...promise, lastInspectedEvidence: snapshot, lastAssessment: assessment };
  return { promise: updated, jira, confluence, assessment, errors };
});
resolver.define("getIntegrityReport", async () => {
  const promises = await allPromises();
  const assessments = promises.map(p => {
    const a = p.lastAssessment;
    return {
      id: p.id, customer: p.customer, title: p.title, owner: p.owner,
      dueDate: p.dueDate, status: p.status,
      score: Number.isFinite(a?.score) ? a.score : null,
      band: a?.band || "Not assessed",
      assessedAt: a?.assessedAt || null,
      reasons: a?.reasons || ["Run an evidence inspection to calculate rule-based risk."]
    };
  });
  return {
    generatedAt: new Date().toISOString(),
    total: promises.length,
    assessed: assessments.filter(p => p.score !== null).length,
    highOrCritical: assessments.filter(p => p.score !== null && p.score >= 35).length,
    overdue: promises.filter(p => p.dueDate && p.dueDate < today() && p.status !== "Fulfilled").length,
    items: assessments
  };
});

// -------------------- Teamwork Graph --------------------
// The Teamwork Graph API is an EAP feature. This distributable baseline does not request
// broad EAP scopes or pretend to be connected; enable only after an explicit EAP review.
resolver.define("getTeamworkGraphContext", async () => ({
  available: false,
  message: "Teamwork Graph is not enabled in this baseline. Atlassian's API requires EAP enrollment and additional review.",
  items: []
}));

// -------------------- Judge demo data --------------------
resolver.define("loadDemoData", async () => {
  const existing = await allPromises();
  const demos = existing.filter(p => p.isDemo);
  if (demos.length) return { success: true, message: "Demo data is already loaded.", count: demos.length };
  const examples = [
    {
      customer: "Acme Corporation", title: "Deliver customer analytics dashboard",
      owner: "Sales Team", dueDate: "2027-01-15", status: "At Risk",
      description: "Customer expects analytics dashboards with export and reporting capabilities.",
      jiraIssueKey: "", confluenceUrl: ""
    },
    {
      customer: "Northstar Technologies", title: "Complete CRM data migration",
      owner: "Implementation Team", dueDate: "2027-02-10", status: "On Track",
      description: "Migrate existing customer records into the new CRM environment.",
      jiraIssueKey: "", confluenceUrl: ""
    },
    {
      customer: "Vertex Solutions", title: "Provide API integration",
      owner: "Engineering Team", dueDate: "2026-12-20", status: "Blocked",
      description: "Provide API connectivity between the customer's platform and our product.",
      jiraIssueKey: "", confluenceUrl: ""
    }
  ];
  const now = new Date().toISOString();
  for (const item of examples) {
    const record = { id: makeId(), ...item, evidence: [], evidenceIds: [], lastAssessment: null, lastInspectedEvidence: null, isDemo: true, createdAt: now, updatedAt: now };
    await kvs.set(`${PREFIX}${record.id}`, record);
  }
  return { success: true, message: "Meridian demo data loaded.", count: examples.length };
});
resolver.define("clearDemoData", async () => {
  const promises = await allPromises();
  const demos = promises.filter(p => p.isDemo === true);
  for (const item of demos) await kvs.delete(`${PREFIX}${item.id}`);
  return { success: true, deleted: demos.length, message: "Demo cleanup completed." };
});

const review = makeReview({ findPromise, validatePromise, prefix: PREFIX });
resolver.define("listRovoProposals", review.list);
resolver.define("approveRovoProposal", review.approve);
resolver.define("rejectRovoProposal", review.reject);
// Forge invokes action handlers directly, not as @forge/resolver payloads.
export async function proposeRovoChange(payload) { return review.stage(payload); }
export async function getRovoPromise(payload) {
  if (!payload?.context?.accountId) throw new Error("Authenticated user required.");
  const p = await findPromise(payload?.promiseId);
  if (!p) throw new Error("Promise not found.");
  return p;
}
export const handler = resolver.getDefinitions();
