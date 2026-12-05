---
audience: languages
kind: feature
---

The conformance kit's `session …` checks start the package's workers once more and initialize them as the host's language-server session does, with the host's features and a locale. The new check `session initialize` fails a package that names other features to the session than to the kit's own client.
