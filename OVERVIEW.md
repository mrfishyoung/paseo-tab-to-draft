# Tab to Draft

Tab to Draft suggests a next message after a successful turn in a main conversation. It uses the current conversation's provider and model. On desktop and web, the suggestion appears in an empty message box. Each press of Tab inserts the suggestion at the cursor while the box is focused, and the composer button also inserts it. On mobile, tap the suggestion below the reply. You can edit the resulting draft and send it yourself.

Requires Paseo 0.17.4 or later and an available provider on the daemon host. Codex, Pi, and providers based on them use their configured CLI and environment. Other providers, including Antigravity and custom ACP providers, use a background Paseo session in a temporary directory. The session is archived after the request. The provider must be able to return a short text reply without requiring approval.

Each prediction sends up to eight recent user and assistant messages, capped at 700 characters each, to the current provider and uses that account's quota. Attachment contents, tool output and reasoning are excluded. The suggestion is stored in the original conversation so connected clients can show it. A failed prediction leaves Tab available for normal focus navigation. The Tab shortcut depends on the desktop/web composer layout. If that layout changes, the composer button can still insert the suggestion.
