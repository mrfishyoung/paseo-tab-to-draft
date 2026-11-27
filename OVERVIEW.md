# Tab to Draft

Tab to Draft suggests a next message after a successful turn in a main conversation. It uses that conversation's selected Codex or Pi model. On desktop and web, the suggestion appears in an empty message box. Each press of Tab inserts the suggestion at the cursor while the box is focused, and the composer button also inserts it. On mobile, tap the suggestion below the reply. You can edit the resulting draft and send it yourself.

Requires Paseo 0.17.4 or later and a working Codex or Pi CLI on the daemon host. Custom Paseo providers based on Codex or Pi use their configured CLI command and environment, including existing accounts and endpoints. The desktop interaction was tested on macOS.

Each prediction sends up to eight recent user and assistant messages, capped at 700 characters each, to the selected provider through its local CLI and uses that account's quota. Attachment contents, tool output and reasoning are excluded. The plugin reads the daemon configuration to select the CLI and its environment. It runs in a temporary directory and stores the suggestion in the conversation so connected clients can show it. A failed prediction leaves Tab available for normal focus navigation. The Tab shortcut depends on the desktop/web composer layout. If that layout changes, the composer button can still insert the suggestion.
