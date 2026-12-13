// log.js — fremder Text im Action-Log: einzeilig und gekürzt, damit eine präparierte
// Seite keine Workflow-Kommandos (::error:: … oder ##[error] …) auslösen kann.
export const einzeilig = (s) => String(s).replace(/[\r\n%]+/g, ' ').replace(/::+/g, ':').replace(/##+\[/g, '[').slice(0, 300);
