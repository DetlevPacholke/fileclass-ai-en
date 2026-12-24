# Reporting vulnerabilities

Please do **not** open a public issue. On GitHub, use the **Security** tab and then **Report a vulnerability**.
The report is then only visible to the maintainers.

Helpful details are the version, operating system, steps to reproduce and a sample file **you created yourself**. Do not send real documents or file lists.

## What counts as a vulnerability

- Access without signing in or beyond your own role
- Access to the service by another website
- Scanning or listing outside the folders approved with `FILECLASS_ROOTS`
- Code execution or a crash of the service caused by a crafted file
- Transfer of file contents without approval, to an address other than the approved one, or despite the block for "Strictly confidential"
- Disclosure of the API key

Known limits are listed in [docs/TECHNICAL.md](docs/TECHNICAL.md).

## Supported versions

Only the latest version receives fixes. The project is maintained without a guaranteed response time.
