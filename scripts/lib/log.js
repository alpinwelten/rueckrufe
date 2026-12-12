// log.js — fremder Text im Action-Log: einzeilig und gekürzt, damit eine präparierte
// Seite keine Workflow-Kommandos (::error:: …) an den Zeilenanfang setzen kann.
export const einzeilig = (s) => String(s).replace(/[\r\n%]+/g, ' ').slice(0, 300);
