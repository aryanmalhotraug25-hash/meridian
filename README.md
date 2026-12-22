# MERIDIAN

### Promise Integrity Engine for business teams

**Evidence first. Commitments second.**

MERIDIAN is an Atlassian Forge app that helps Sales teams track customer commitments alongside delivery context from Jira and Confluence. It brings promises, deadlines, linked work, and supporting documentation into a single ledger so teams can identify warning signals and decide what to investigate.

> **Project status:** Hackathon prototype. Review permissions, test on a disposable site, and validate the deployed version before using it with real customer data.

## The problem

Customer-facing commitments are often made in one conversation, tracked in another tool, and delivered by another team. When Sales cannot easily connect a promise to delivery work and agreed acceptance criteria, it becomes harder to spot risks early.

A linked Jira issue or Confluence page is useful context—but it is not, by itself, proof that a customer received or accepted what was promised.

## What MERIDIAN does

- **Promise Ledger:** Create, edit, search, and filter customer commitments.
- **Evidence inspection:** Retrieve accessible information from linked Jira issues and Confluence pages.
- **Explainable risk triage:** Surface configured signals such as approaching deadlines, blockers, missing references, unassigned Jira work, and date mismatches.
- **Recommendations:** Show the factors behind an assessment and suggest next steps.
- **Portfolio overview:** View delivery horizons and session assessment coverage.
- **Rovo-assisted changes:** Ask the Meridian Promise Assistant to propose supported changes, then review and confirm them in MERIDIAN.
- **Demo mode:** Load and clear clearly labelled sample promises.

### How to interpret a score

Scores are **rule-based triage indicators**, not AI predictions, probabilities, or proof of delivery. They reflect the signals currently implemented and the data available at inspection time. A low score does not guarantee that a promise is safe or fulfilled.

Promise records are stored in Forge KVS. In this prototype, fetched source details and assessments are held in the current browser session and are cleared when the page is refreshed. Run inspection again to refresh the result.

## Built with

- [Atlassian Forge](https://developer.atlassian.com/platform/forge/)
- Jira global page and Forge Custom UI
- React
- Forge resolver functions and Forge Key-Value Store
- Jira and Confluence APIs
- Forge Rovo agent and actions

## Architecture

```text
Jira global page
      │
      └── React Custom UI
             │
             ├── Forge resolvers ── Forge KVS: promise records
             │         │
             │         ├── Jira: linked issue context
             │         └── Confluence: linked page context
             │
             └── Rovo review queue
                       ▲
              Meridian Promise Assistant
              proposes supported changes
```

Jira and Confluence calls use the current user's context where implemented. Access depends on app installation, scopes, consent, and the user's product permissions.

## Getting started

### Prerequisites

- Node.js compatible with the project's Forge runtime and dependencies
- npm
- An Atlassian Cloud site with Jira and Confluence available
- The [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/), installed and authenticated
- Permission to deploy and install the app on a **test site**
- Rovo enabled and available to your user if testing the agent

> **App ID:** A Forge app ID belongs to its registered app. If you are setting up your own copy, use your own Forge app registration and manifest configuration. Do not deploy someone else's app ID as your own. See the [Forge getting-started guide](https://developer.atlassian.com/platform/forge/getting-started/).

### Install and build

From the project root—the directory containing `manifest.yml`:

```bash
npm install
cd static/hello-world
npm install --legacy-peer-deps
npm run build
cd ../..
```

The frontend may require `--legacy-peer-deps` because the newer Forge Bridge and `react-scripts` have conflicting TypeScript peer dependency ranges. Use the project's committed lockfiles and follow any more specific setup notes included with your version.

### Validate and deploy

```bash
forge lint
forge deploy --environment development
```

Install or upgrade the development app on your test site using the Forge CLI. Jira and Confluence installation, administrator approval, or user consent may be required depending on the app's declared scopes and your site's configuration. Follow the CLI prompts and verify that the installation targets the same environment as the deployment.

**Rovo write scopes:** The Rovo prototype may request Jira and Confluence write permissions. Review the manifest and permissions before granting consent. Test with disposable issues and pages first.

## Using MERIDIAN

1. Open **MERIDIAN** from the Jira app navigation.
2. Select **Record Promise** and enter the customer commitment, owner, and optional due date.
3. Add a Jira issue key and/or a Confluence page URL from the same Atlassian site.
4. Select the promise and run **Evidence Inspection**.
5. Review the source coverage, score breakdown, and suggested actions.
6. Use the portfolio overview to see delivery timing and assessments from the current session.

### Using the Rovo assistant

Open the Meridian Promise Assistant from the Rovo interface—or use the direct button if present in your deployed version—and ask it to propose a supported change. Then return to **Rovo change requests**, refresh the list, and review the target and requested values before confirming.

The prototype supports selected Meridian and Jira changes and plain-text additions to linked Confluence pages. It does **not** provide agent actions to delete Jira issues or Confluence pages. Agent-proposed Meridian deletion requires confirmation.

**Review carefully:** the prototype's review panel shows requested values, not a complete before-and-after comparison. Existing direct MERIDIAN edit and delete controls have their own behavior and are not made approval-only by the Rovo queue.

## Demo data

Use **Judge Demo Mode** to load labelled sample records and clear them afterwards. Demo records are protected from ordinary individual edits and deletions. Test cleanup on a disposable installation and confirm that non-demo records remain intact.

## Limitations and security notes

- This is a prototype and has not been independently security-audited.
- Promise fields are shared app data. Do not enter sensitive customer information without an appropriate access-control and privacy review.
- Source inspection depends on the current user's access and product installation. Missing or inaccessible sources should not be treated as proof of delivery.
- Session assessments and source details are not a persistent evidence history.
- Older versions may have stored source excerpts in KVS; filtering them from the UI does not necessarily delete previously stored data.
- Rovo-generated proposals can be incorrect. Review the target and every requested value before approving a write.
- Test the agent with multiple users to verify proposal isolation and permissions on the deployed site.
- Teamwork Graph is not enabled in the current baseline.

## Project structure

```text
manifest.yml                         Forge modules, resources, and scopes
src/index.js                         Forge resolvers and Rovo action handlers
src/risk.js                          Rule-based assessment logic
src/review.js                        Rovo proposal and review logic
static/hello-world/
├── public/index.html
├── src/App.js                       React interface
├── src/App.css                      Styling
├── src/index.js                     React entry point
└── src/risk.js                      Local-preview assessment logic
tests/                               Mocked tests, where included
```

The exact files available can vary by project revision. Build output and `node_modules` are generated and should not be committed.

## What's next

- Add clearer before-and-after comparisons for proposed changes.
- Test installation, consent, and permissions on fresh judge-like sites.
- Improve accessibility and error handling through real-user testing.
- Explore persistent evidence history with appropriate source-level access controls.
- Expand cross-team context without treating linked work as automatic proof of customer acceptance.

## Hackathon

Built for **Atlassian Codegeist 2026**, in the **Apps for Business Teams** category.
