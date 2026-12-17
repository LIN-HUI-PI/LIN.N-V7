# Safety Valve contract (reserved, not in use)

NELUUN will never let a model call an external tool directly. Any future tool call goes
AI -> NELUUN -> Safety Valve (separate Worker) -> tool. This stage only reserves the interface.

Request NELUUN sends (`POST SAFETY_VALVE_URL`, `Authorization: Bearer SAFETY_VALVE_TOKEN`):
`{ "tool": "<name>", "args": { }, "workspace": "personal" }`

Only an exact `{ "decision": "allow" }` with HTTP 200 permits the call. Everything else is a denial:
missing URL or token (token at least 16 characters, URL must be https), HTTP error, timeout (3 s),
unreadable reply, any other decision. The child workspace is never accepted.

Today: no code path calls it, AI requests carry no tool definitions (a test enforces this), and the
Control Center shows "tool access: off". Both values are Worker Secrets, never in git.
The Safety Valve Worker itself (`noirea-safety-valve`) is not built yet.
