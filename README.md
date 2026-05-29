# animus-subject-packagist-versions

Packagist package version subject backend for Animus.

## Install

```bash
animus plugin install launchapp-dev/animus-subject-packagist-versions --signature-policy strict
```

## Configuration

Required environment:

- `PACKAGIST_PACKAGE`

Optional environment:

- `PACKAGIST_API_URL` defaults to `https://packagist.org`.
- `PACKAGIST_VERSION` filters a specific Composer package version locally.
- `PACKAGIST_TYPE` filters Composer package type locally.
- `PACKAGIST_QUERY` applies a local text query to list calls.

## Subject Kind

This plugin serves `packagist.version` subjects. Subject ids are shaped as:

```text
packagist.version:monolog/monolog:3.7.0
```

The plugin lists and reads Packagist package versions. Abandoned state,
replacement package, Composer type, source/dist metadata, dependency
constraints, licenses, authors, maintainers, keywords, download stats, and
GitHub counters are preserved in `custom`.
