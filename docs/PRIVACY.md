# Privacy

## What is stored

Name, path, size, timestamps, owner, author, sensitivity label, broad permissions, classification, a checksum if requested, plus history, administration log and user accounts with a hashed password (scrypt).
File names, authors and owners can be personal data. Protect the data folder like the most confidential files recorded in it. It is not additionally encrypted.

For reviewed files, the protection need, suggested level, reason, data types, notes, model and token count are added. Despite instructions to the contrary, the reason given by the AI may mention details from the document.

File contents are not stored. For Office files, FileClassAI only reads properties and labels during a scan. If the checksum is switched on, the file is read to calculate it.

## What leaves the computer

By default, nothing. There are no usage statistics and no update checks.
Only if Azure AI Search is set up and an administrator starts the synchronization do name, path, file type, classification, author, risk score and modification time go to that service.

## AI review

When an administrator starts a review, the **file name and the extracted text** go to the approved address, up to the configured number of characters. Path, owner and the author property are not included.

- The approval applies to exactly one address and is recorded with name and time. A new address needs a new approval.
- Masking replaces IBANs, email addresses, card numbers and recognizable credentials. Names, postal addresses, health information and trade secrets in free text remain readable. Masking can also miss something.
- By default, files classified as "Strictly confidential" only go to an AI on your own computer. This only helps if the classification is already correct. Unclassified files are sent.
- "Your own computer" means the address localhost. FileClassAI cannot tell whether a program running there passes the data on.

How long the provider keeps data and whether it uses the data further is governed by its terms. Some models require retention: Claude Opus 5.6 requires 30 days at the provider (as of December 2026). Please read the current terms before use.

For personal data, clarify at least the legal basis, a data processing agreement, transfers to third countries, involvement of employee representatives and a possible data protection impact assessment beforehand. These notes are not legal advice.

## Reports

Reports contain full paths and names. Please check them before passing them on.

## Retention

Nothing is deleted automatically. The history shows 90 days but is stored for longer. Remove the data folder to delete everything.
