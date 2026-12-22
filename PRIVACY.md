# MERIDIAN Privacy Policy

MERIDIAN is an Atlassian Forge application that helps teams record customer commitments and review related Jira and Confluence context. This policy describes the information MERIDIAN processes and stores based on the current project design. It applies to MERIDIAN, not to Atlassian products generally.

**Contact:** aryan.malhotra.ug25@nsut.ac.in

## Information MERIDIAN processes

Depending on how your organization uses the app, MERIDIAN may process:

- **Promise records** entered by users, such as customer names, commitments, owners, due dates, statuses, descriptions, Jira issue keys, and Confluence page URLs.
- **Jira and Confluence information** retrieved during evidence inspection, such as an issue's summary, status, assignee, due date and last update, or a page's title and an excerpt of its content.
- **Rovo change requests**, including the requesting user's Atlassian account ID, the target of a proposed change, and the proposed values.
- **Technical information and errors** generated when the app runs, which may be available through Atlassian's Forge logs or administration tools.

The information in a promise or linked source may include personal data if users enter or link it. Please avoid entering secrets, passwords, API tokens, or unnecessary sensitive information.

## How information is used

MERIDIAN uses this information to display and manage promises, retrieve linked context, calculate rule-based risk signals, show recommendations, and support the review of changes proposed through its Rovo assistant.

The Rovo assistant may process the information supplied in the user's conversation and in responses returned by the app's actions. Use of Rovo and Atlassian's underlying services is also governed by your organization's Atlassian settings and applicable Atlassian terms and privacy information.

## Storage and retention

MERIDIAN runs on Atlassian Forge and uses **Forge Key-Value Store (KVS)** for promise records. Promise fields are shared app data and can be visible to users who can access the app; they should not be assumed to have the same restrictions as the linked Jira issue or Confluence page.

In the current design, Jira and Confluence details returned by a new evidence inspection and its risk assessment are displayed for the current browser session rather than saved as a new shared evidence history. They are cleared from the app's session state when the page is refreshed or reloaded. Users may need to inspect again to obtain updated results.

Earlier versions of MERIDIAN may have stored inspection snapshots or source excerpts in Forge KVS. The current app can filter those legacy fields from responses, but filtering does not automatically delete previously stored data. Contact the app operator if you need to discuss legacy data removal.

Rovo change requests are designed to expire after **30 minutes**, with their stored proposal records assigned a one-hour time-to-live. A record used to prevent a request from being processed twice may be retained for up to one day. Actual removal is subject to the behavior of the underlying Forge storage service.

Promise records remain in app storage until deleted or otherwise removed according to the app's and Atlassian's storage and uninstall processes. The app operator should review the applicable Forge retention and deletion behavior before making commitments about data removal after uninstall.

## Access and sharing

MERIDIAN requests access to Atlassian products through the scopes approved during installation. Jira and Confluence requests are intended to run using the current user's context where implemented, subject to the user's permissions and the app's granted scopes. Access to a source may be denied even if its URL or issue key has been recorded in a promise.

A user can ask the Rovo assistant to propose supported changes. In the current prototype, agent-proposed changes require review and confirmation in MERIDIAN before the app applies them. The Rovo review queue does not change the access rules of Jira, Confluence, or other tools. MERIDIAN does not provide Rovo actions to delete Jira issues or Confluence pages.

MERIDIAN uses Atlassian Forge and Atlassian products to provide its functionality. The app operator should review Atlassian's applicable documentation and agreements for details of Atlassian's processing, subprocessors, data residency, and retention. MERIDIAN does not currently require users to provide an external AI provider API key.

## Your choices and requests

Depending on your organization's permissions and applicable law, you may be able to view, edit, or delete promise records through MERIDIAN. Contact the app operator at the email address above to request access to, correction of, or deletion of information stored by the app. The operator may need to coordinate with the administrator of the Atlassian site to handle a request.

Deleting a MERIDIAN promise does not itself delete a linked Jira issue or Confluence page. Requests concerning information held in those products may need to be handled separately by your organization or site administrator.

## Security and limitations

MERIDIAN is a hackathon prototype and has not been independently security-audited. Organizations should review the requested scopes, app permissions, data practices, and deployment before using it with real or sensitive customer information. No system can be guaranteed completely secure.

## Changes to this policy

This policy may be updated as MERIDIAN changes. The current version will be published at this location. If the app's data practices change materially, the operator should update this policy before or when the changes take effect.
