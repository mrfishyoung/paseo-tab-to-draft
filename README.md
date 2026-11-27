# Tab to Draft for Paseo

Use the model already selected in a Codex or Pi conversation to suggest your next message. In the desktop or web message box, press Tab to insert the suggestion as a draft. Press Tab again to insert it again at the cursor. The composer button is also available when a suggestion is ready.

![A follow-up suggestion and the Tab shortcut in the Paseo composer](assets/composer.png)

See [the English overview](OVERVIEW.md) or [中文概览](OVERVIEW.zh-CN.md) for requirements and data handling. The project was tested on Paseo 0.17.4 on macOS with Codex and a custom Pi provider.

To typecheck a local checkout, use Node.js and npm:

```sh
npm ci --ignore-scripts
npm run typecheck
```

The repository includes a [third-party notice](THIRD_PARTY_NOTICES.md) for the composer integration pattern.
