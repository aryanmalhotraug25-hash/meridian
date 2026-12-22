// Transparent triage rules, not a prediction. Dates use UTC calendar days.
export function assessRisk(promise, jira = null, confluence = null, errors = [], now = new Date()) {
  const factors = [];
  const add = (label, points, explanation, recommendation) => factors.push({ label, points, explanation, recommendation });
  const day = 86400000;
  const utcDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const dueTime = promise.dueDate ? Date.parse(`${promise.dueDate}T00:00:00Z`) : NaN;
  const days = Number.isFinite(dueTime) ? Math.round((dueTime - utcDay) / day) : null;
  const fulfilled = promise.status === 'Fulfilled';
  const category = (jira?.statusCategory || '').toLowerCase();
  const done = category === 'done';
  if (!promise.jiraIssueKey) add('No Jira issue linked', 18, 'There is no delivery issue to inspect.', 'Link the Jira issue that owns delivery.');
  if (!promise.confluenceUrl) add('No supporting page linked', 8, 'No specification or acceptance document is linked.', 'Link the agreed scope or acceptance criteria in Confluence.');
  if (errors.length) add('Source inspection incomplete', 15, 'At least one linked source could not be retrieved.', 'Resolve the access or source error and run inspection again.');
  if (!promise.dueDate) add('No promise due date', 8, 'Timing cannot be assessed without a date.', 'Agree and record a customer delivery date.');
  else if (!fulfilled && days < 0) add('Promise overdue', 30, `The commitment is ${Math.abs(days)} day(s) past its due date.`, 'Agree a recovery plan and communicate a revised date to the customer.');
  else if (!fulfilled && days <= 2) add('Due very soon', 20, days === 0 ? 'The commitment is due today.' : `The commitment is due in ${days} day(s).`, 'Confirm delivery readiness and customer acceptance with the delivery owner now.');
  else if (!fulfilled && days <= 7) add('Due within a week', 12, `The commitment is due in ${days} day(s).`, 'Review the delivery forecast and remaining work with the owner.');
  else if (!fulfilled && days <= 14) add('Due within two weeks', 5, `The commitment is due in ${days} day(s).`, 'Check milestones and dependencies before the due date.');
  if (promise.status === 'Blocked') add('Promise marked blocked', 25, 'The promise owner has flagged a blocker.', 'Identify the blocker, accountable owner, and escalation path.');
  else if (promise.status === 'At Risk') add('Promise marked at risk', 15, 'The promise owner has flagged delivery risk.', 'Ask the owner for a recovery plan and next update.');
  if (jira) {
    if (['blocked', 'impediment'].some(s => (jira.status || '').toLowerCase().includes(s))) add('Jira issue appears blocked', 20, `The issue status is ${jira.status}.`, 'Investigate the Jira blocker and escalate it to the delivery owner.');
    if (!done && !fulfilled && days !== null && days >= 0 && days <= 7 && ['to do', 'new'].includes(category)) add('Delivery not started near deadline', 15, 'The linked issue is in the To Do category and the promise is due within seven days.', 'Confirm whether work has started and agree a realistic delivery forecast.');
    if (!jira.assignee || jira.assignee === 'Unassigned') add('Jira issue unassigned', 8, 'The linked delivery issue has no assignee.', 'Assign a delivery owner in Jira and confirm accountability.');
    if (!done && !fulfilled && promise.dueDate && jira.dueDate && jira.dueDate > promise.dueDate) add('Delivery date mismatch', 18, 'The Jira due date is later than the customer promise date.', 'Align the customer commitment and Jira delivery forecast.');
    if (jira.updated) {
      const updated = Date.parse(jira.updated);
      if (Number.isFinite(updated) && now.getTime() - updated > 30 * day && !done) add('Jira issue may be stale', 10, 'The issue has not been updated for more than 30 days.', 'Ask the assignee to update the issue and delivery forecast.');
    }
  }
  if (confluence && !confluence.contentAvailable) add('Page has no readable content', 8, 'The linked page returned no readable text.', 'Check page access and add the agreed acceptance criteria.');
  const rawScore = factors.reduce((sum, f) => sum + f.points, 0);
  const score = Math.min(100, rawScore);
  const band = score >= 60 ? 'Critical' : score >= 35 ? 'High' : score >= 15 ? 'Moderate' : 'Low';
  const coverage = errors.length ? 'Partial: at least one source failed' : (!promise.jiraIssueKey && !promise.confluenceUrl) ? 'No sources linked' : (!promise.jiraIssueKey || !promise.confluenceUrl) ? 'One source linked' : 'Both sources retrieved';
  return {
    score, rawScore, band, factors, daysUntilDue: days, coverage,
    reasons: factors.length ? factors.map(f => f.explanation) : ['No configured warning signals were detected. This is not proof of delivery or customer acceptance.'],
    recommendations: factors.map(f => f.recommendation),
    assessedAt: now.toISOString(),
    disclaimer: 'Rule-based triage, not a probability or proof of customer acceptance. The score can change as dates and source data change; inspect again to refresh.'
  };
}
