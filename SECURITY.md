# Security policy

## Supported versions

| Version | Supported |
| ------- | --------- |
| 0.1.x   | Yes       |

Pre-release versions (`-alpha`, `-beta`, `-rc`) are for testing and receive fixes only through the next pre-release.

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub: on the repository page, open **Security**, then **Report a vulnerability**. Include the affected version or commit, steps to reproduce, and the impact you expect.

You will receive an acknowledgement within three working days and a plan within ten. Please do not disclose the issue publicly until a fix is released.

## Scope

In scope: the OSphere server and web app in this repository, including SQL injection, bypasses of the SQL guard or read-only settings, cross-site scripting, path traversal, and denial of service through crafted requests.

Out of scope: the public ClickHouse playground and GH Archive themselves, and findings that require a compromised host.

## How OSphere protects itself

The layers are described in [docs/architecture.md](docs/architecture.md#security-layers): input validation, typed query parameters, the SQL guard, read-only database access, rate limits, and a strict Content Security Policy. Each has tests.
