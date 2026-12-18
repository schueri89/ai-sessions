'use strict';

const vscode = require('vscode');

// vscode://schueri.ai-sessions/new-chat?prompt=<url-encoded>
// Startet einen neuen Copilot-Chat und trägt den Prompt nur ein (kein automatisches Absenden).
// Der eingebaute Link vscode://GitHub.Copilot-Chat/chat?prompt=… schreibt immer in den gerade
// offenen Chat; einen Parameter für einen neuen Chat gibt es dort nicht. Genutzt vom
// cf-devtools-Button „In VS Code analysieren“.
function registerChatUriHandler(logDebug) {
  return vscode.window.registerUriHandler({
    async handleUri(uri) {
      if (uri.path !== '/new-chat') {
        throw new Error(`AI Sessions: unbekannter Link-Pfad "${uri.path}"`);
      }
      // uri.query ist bereits dekodiert; URLSearchParams würde ein zweites Mal dekodieren und den
      // Prompt an jedem "&" (z. B. aus einer Request-URL) abschneiden bzw. "+" zu Leerzeichen machen.
      const prefix = 'prompt=';
      const prompt = uri.query.startsWith(prefix) ? uri.query.slice(prefix.length) : '';
      if (!prompt) {
        throw new Error('AI Sessions: Link ohne Parameter "prompt"');
      }
      logDebug(`[URI] Neuer Copilot-Chat mit Prompt (${prompt.length} Zeichen)`);
      await vscode.commands.executeCommand('workbench.action.chat.open');
      await vscode.commands.executeCommand('workbench.action.chat.newChat');
      await vscode.commands.executeCommand('workbench.action.chat.open', {
        mode: 'agent',
        query: prompt,
        isPartialQuery: true
      });
    }
  });
}

module.exports = { registerChatUriHandler };
