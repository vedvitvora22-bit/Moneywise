# Security Policy

## Supported Versions

Security fixes are intended for the latest version on the `main` branch and the currently deployed production version of MoneyWise.

| Version | Supported |
| --- | --- |
| Latest `main` branch | Yes |
| Current production deployment | Yes |
| Older commits and releases | No |

MoneyWise is maintained as a small project. There is no guarantee that older versions will receive security updates.

## Reporting a Vulnerability

Please report suspected security vulnerabilities privately.

**Preferred method:** use GitHub's **Report a vulnerability** option in the repository's **Security** tab. This creates a private vulnerability report that is not visible as a public issue.

Please do not report security vulnerabilities through public GitHub issues, discussions, pull requests, or other public channels. Public disclosure before a fix is available could put users at risk.

If the private reporting option is unavailable, contact the repository maintainer privately through GitHub and ask for a secure way to share the report. Do not include exploit details in a public message.

### What to include

When possible, provide:

- A clear description of the suspected vulnerability and its potential impact.
- The affected page, feature, file, or component.
- The steps needed to reproduce the issue, using only accounts and data you own or have permission to test.
- The relevant browser, operating system, and app version or commit.
- Supporting screenshots, logs, or a minimal proof of concept, with personal information and secrets removed.

Please do not access, modify, or disclose another person's data; disrupt the production service; or perform destructive testing. Use a local copy or an isolated test environment whenever possible.

## What to Expect

The maintainer will review reports as availability permits and may ask for additional information to verify the issue.

Please allow time for investigation and remediation. No fixed acknowledgement or resolution timeline is guaranteed.

If a report is confirmed, the maintainer will work to assess its severity, prepare an appropriate fix, and determine when public disclosure is safe. Please coordinate disclosure with the maintainer and avoid publishing details until a fix or mitigation is available.

## Scope

This policy covers security issues in the MoneyWise application code and its repository, including:

- Financial record handling and browser-based data storage.
- Transaction, savings-goal, and activity-history functionality.
- Backup export and import.
- Application configuration and security-related headers maintained in this repository.

Issues solely within third-party services or platforms are outside the direct scope of this project. They should be reported to the relevant provider.

## Security Disclaimer

MoneyWise is provided as-is. This policy describes how to report potential vulnerabilities; it is not a guarantee that the application is free of security defects or that every report will result in a change.
