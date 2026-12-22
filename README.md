# TenderProof

**[Install TenderProof in Jira](https://developer.atlassian.com/console/install/e1bdeb48-8e1a-4335-91e8-318737562d93?signature=AYABeGZ0S2MoI5yIUXMxjxIaf%2BEAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBgb9Gk5aGrNTNIsLpHU5ixQAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDLDJgUBYaugLBUbuAAIBEIA77wi4DJVTGK%2FU2FdShtMR%2Bvqxni4S8OuttHfUfxJ7AdlQotVp56UhqrDZetcyViFYZfqzyJ3KCZa%2BjGQAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgE777NFbzbbYYzFlZlF9xDRAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMVgkY1VzL1O1mbhU4AgEQgDs%2BOO7jGURifDkh7NjFG001csh%2BxT05B8gzYAl18jBqJOYor9YfPYTtA2s%2BXG0VyYM5z4UC1hdrikySEQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAd5S6ocdzQ940yw9f0zXxSUAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzEYH82RQKaIW%2BzKXcCARCAO3%2BqQkt639CwGj0b1JoSxyZyLdAVyZmZQeTTcGkSaIRwAg9Xv8sLuGfV%2F3CI3pnp14v2GxejNX70prWeAgAAAAAMAAAQAAAAAAAAAAAAAAAAAKMveZplSKoIjhc1RyjNJiT%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJSv%2FU%2B0yvaf7U6QD3VHlSLRM4lP1kxeVJ7Ia6uOKVGtvb%2FVsRzDDEdWcOpqpxoOYNex9yCzvmf0%2BHhTJ%2F3x72pFGk%3D&product=jira)**

Companies lose bids over paperwork: a policy that expires a week too early, a missing certificate, a requirement nobody noticed.

TenderProof is a Jira app that checks each tender requirement against the company's evidence, then compares the time each gap needs with the days left. The result is one of four decisions: **Ready to bid**, **Fix, then bid**, **Clarify first** or **Do not bid**.

Built on Atlassian Forge for Codegeist 2026. To try it, see [JUDGES.md](JUDGES.md).

## How it works

```
Tender text --> suggested requirements --> a person confirms --> fixed rules --> decision
                (rules or Rovo agent)                              ^
                                             company evidence -----+
Decision --> Jira page, Jira work items, Rovo agent, MCP tools
```

- **Code decides, not AI.** `src/engine` is plain TypeScript with no Forge imports. The Rovo agent reads its results and explains them.
- **No invented requirements.** A suggested quote must appear word for word in the tender. The backend rejects it otherwise.
- **People confirm.** Suggestions stay drafts and never count until someone reviews them.
- **Vague wording stays unclear.** "Adequate experience" produces a question for the buyer, not a guess.
- **Finished work isn't evidence.** Closing a Jira work item doesn't change the decision. New evidence does.
- **No duplicate work items.** Each requirement is claimed atomically in Forge storage before Jira is called.

## Atlassian features used

| Feature | Use |
|---|---|
| Jira global page (UI Kit) | The main app |
| Jira REST API, as the current user | Creates work items and reads their live status |
| Forge storage | Tenders, evidence and duplicate protection |
| `rovo:agent` and `action` | Answers questions and suggests missed requirements as drafts |
| `rovo:mcp` | Gives other AI agents two read-only tools: `check-tender` and `list-gaps` |

The app calls no outside service and doesn't record who made a change. See [PRIVACY.md](PRIVACY.md).

## Develop

```
npm install
npm test
forge deploy
forge install
```

The tests cover the decision rules, the backend with stand-ins for Jira and storage, and a click-through of the page.

## Limits

- Text must be pasted. PDF files aren't read.
- Tenders and evidence are visible to everyone who can open the app on the site.
- "Today" is the current day in UTC.
- Requirements are suggested by English keyword rules, so some can be missed. Add them on the Tender text tab.
- A result is only as good as the evidence entered. It isn't legal advice.

## Credits

Created by Deepali Sharma. AI assistance (Claude) was used for planning, code and tests.
