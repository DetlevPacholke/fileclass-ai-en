# FileClassAI

FileClassAI takes stock of existing files, classifies them by fixed rules and additionally lets **an AI of your choice** read the contents.
The AI assesses how much protection each file needs. Its suggestion is always shown separately, marked in violet, next to the classification and never changes it on its own.

This is the English edition. The German edition is a separate project with the same features.

![Overview with a separate section for the AI assessment](docs/images/overview.jpg)

![Details of a file with the AI assessment](docs/images/assessment.jpg)

*All files in the pictures are made up. The AI answers come from a simulated test service and say nothing about the quality of any particular model.*

## What it does

Everything FileClass does:

- scan local folders, network shares and synchronized cloud folders
- classify by sensitivity label and by terms you can edit, English and German terms included
- find overly broad Windows permissions, calculate a risk score, keep a history
- sign-in with the roles reader, reviewer and administrator

Plus the AI assessment:

- **Protection need** normal, high or very high, based on the German BSI IT-Grundschutz, with a suggested confidentiality level, a reason, data types and the confidence of the statement
- **Your own AI** with your own API key: Anthropic or any service with an OpenAI-compatible interface, including local ones such as Ollama or LM Studio
- **File types:** DOCX, XLSX, PPTX, PDF with a text layer, text, CSV and source code files
- **Reports** in HTML, PDF and CSV with a separate AI section and a list of differences
- **Adopting** a suggestion is up to reviewers or administrators and is recorded in the history

## Getting started

You need [Node.js](https://nodejs.org) version 22.13 or later.

On Windows, double-click `start.bat`. Otherwise:

```powershell
npm ci --ignore-scripts
npm run build
npm start
```

Then open <http://127.0.0.1:8793> and create the first administrator with the setup code shown in the console.

To try it out, this command creates a set of made-up files:

```powershell
npm run sample -- C:\SampleFiles
```

## Setting up the AI

1. Scan a source, then open **AI review**.
2. Choose a template, enter the model and store the API key. An AI on your own computer usually needs no key.
3. Check the privacy settings and approve the transfer for exactly this address.
4. Save and click **Test saved connection**. This only sends a made-up canteen menu.
5. Click **Start review**. The page shows the number of files, the target and the model beforehand.

The default is `claude-opus-5-6`. There are cheaper models for large sets of files, for example `claude-sonnet-5-6` or `claude-haiku-5-5`. Test the quality with your own examples first.
The provider charges you directly. "Files per run" and "Characters per file" limit the cost.

## Privacy

- No content leaves the computer without explicit approval.
- By default, files classified as "Strictly confidential" are not sent to external providers.
- IBANs, email addresses, card numbers and recognizable credentials are replaced beforehand. **Names, postal addresses and free text stay in the text.** This is not anonymization.
- On Windows the key is stored encrypted, never displayed, and only sent to the address it was entered for.

For personal data, clarify the legal basis and a data processing agreement first. More in [docs/PRIVACY.md](docs/PRIVACY.md).

## Limits

- The assessment can be wrong. It does not replace a formal assessment of protection needs.
- Scanned documents without a text layer and images are not read. There is no text recognition.
- Long documents are shortened before the transfer. The result then carries a note.
- A document can contain instructions to the AI. FileClassAI separates and reports them, but cannot rule out that they have an influence.
- Windows permissions can only be evaluated on Windows.

Technical details are in [docs/TECHNICAL.md](docs/TECHNICAL.md).

## License

Apache License 2.0, Copyright 2026 Detlev Pacholke. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
This project was created with the help of AI tools. It is not affiliated with the AI providers mentioned.
