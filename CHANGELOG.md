# Changelog

## 1.4.1

- No functional changes. Published so that the n8n verification review runs against the fixes from 1.4.0

## 1.4.0

### Removed
- **Breaking:** the Login operation no longer returns `authToken`, in all node versions. A session token in the node output ends up in execution data and in every following node. Login still returns `success`, `message` and `serverVersion`. Workflows that passed the token to an HTTP Request node need their own authentication in that node

### Fixed
- The codex file names node version 2.0

## 1.3.1

### Fixed
- The credential test reported "Couldn't connect with these settings" although the login worked. Workflows were not affected

## 1.3.0

### Changed
- The node logs in through the credential. n8n keeps the session token and renews it when the session has expired. The **Authentication Method** and **Auth Token** fields were removed from all operations; existing workflows keep working without changes
- Download filenames for newly added nodes: `image.jpg`, `image_preview.jpg`, `image_thumbnail.jpg`. Nodes in existing workflows keep the previous names
- Operation descriptions rewritten, placeholders start with "e.g."
- Debug output goes to the n8n log, tagged `[DEBUG]`
- Shorter README

### Removed
- Fair-use notice, license key field and license status in log output. The node is plain MIT
- Username in log output

### Fixed
- The credential **Test** button now uses the same login as the node
- File and field names with quotes or line breaks no longer break uploads
- ZIP filenames with special characters such as `#` no longer drop the query

### Compatibility
- Tested with n8n 2.49 and 3.4 and WoodWing Assets Server 6.122
- Published through GitHub Actions with npm provenance

## 1.2.1

- Documentation update

## 1.2.0

- Initial public release with nine operations: Asset History, Create, Create or Update, Download, Download as ZIP, Search, Update, Create Folder and Login
