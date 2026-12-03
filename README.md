# @3f8h/n8n-nodes-woodwing-assets-6

An [n8n](https://n8n.io/) community node for [WoodWing Assets Server 6](https://www.woodwing.com/). Search, upload, update and download assets from your DAM in n8n workflows.

Developed and maintained by [3f8h.net / electronic publishing](https://3f8h.net).

## Operations

**Asset**

| Operation | What it does |
| --- | --- |
| Asset History | Retrieve the version and usage history of an asset, filtered by action type |
| Create | Upload a file to a folder as a new asset, with optional metadata, or create an empty placeholder asset |
| Create or Update | Upload a file and replace the asset that already exists at the same folder path and filename, or create it if missing |
| Download | Download the original file, preview or thumbnail of an asset as n8n file data |
| Download as ZIP | Download several assets as one ZIP file, selected by asset IDs, search query or folder |
| Search | Find assets with a search query and return their metadata, with sorting and a result limit |
| Update | Change the metadata of an asset, replace its file with a new version, or both |

**Folder**

| Operation | What it does |
| --- | --- |
| Create | Create one or more folders from a list of folder paths |

**Authentication**

| Operation | What it does |
| --- | --- |
| Login | Check the connection and return the server version. The session token is not returned |

Field-level help is available in the node itself: every parameter has a description in the n8n editor. The underlying API is documented in the [WoodWing Assets REST API reference](https://helpcenter.woodwing.com/hc/en-us/sections/360008455892-APIs-REST).

## Installation

- **n8n Cloud and self-hosted with verified nodes enabled:** search for **WoodWing Assets 6** in the nodes panel (available after verification by n8n).
- **Self-hosted, manual:** go to **Settings > Community Nodes** and install `@3f8h/n8n-nodes-woodwing-assets-6`.

See the [n8n community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) for details.

## Credentials

Create a **WoodWing Assets Server 6 API** credential:

| Field | Value |
| --- | --- |
| Server URL | The URL of your Assets Server without a trailing slash, e.g. `https://assets.example.com` |
| Username | An Assets Server user that is allowed to use the API |
| Password | The password of that user |
| Ignore SSL Issues | Enable for self-signed certificates or development servers |

The node logs in with these credentials on its own, keeps the session token inside the credential and renews it when the session has expired. A separate login step is not needed. Use the **Test** button in the credential dialog to check the login.

Need help connecting n8n to your Assets Server? [Contact 3f8h.net](https://3f8h.net).

## Compatibility

- **WoodWing Assets Server:** 6.x (tested with 6.122)
- **n8n:** 2.x and 3.x, from one package (tested with 2.49 and 3.4)
- **Node.js:** 20 or higher
- **Runtime dependencies:** none, the node only uses n8n built-in helpers

## Usage

### Files in and out

- **Create**, **Update** and **Create or Update** read the file from the input item. **Binary Property** names the field that holds it, `data` by default.
- **Download** returns each selected variant in its own field: `original`, `preview` and `thumbnail`.
- **Download as ZIP** returns the ZIP file in the field `data`.
- Enable **Pass Through Binary Data** to keep the incoming file on the output item, for example between two uploads.

### Download filenames

For an asset named `image.jpg` the downloaded files are named:

| Variant | Filename |
| --- | --- |
| Original | `image.jpg` |
| Preview | `image_preview.jpg` |
| Thumbnail | `image_thumbnail.jpg` |

The suffixes can be changed under **Filename Options**, where you can also use the asset ID instead of the filename.

### Searching

**Search** takes an Assets query such as `assetDomain:image`, `filename:*.jpg` or `ancestorPaths:"/Demo Zone/Images"`. Use **Metadata to Return** to choose the fields in the result; leave it empty for the minimal set or enter `all`.

To process every hit, split the `hits` array with a **Split Out** node and pass `{{ $json.id }}` to **Download** or **Update**.

### Metadata

**Metadata** fields take a JSON object whose keys are Assets metadata field names:

```json
{ "description": "Spring campaign", "tags": "print,2026" }
```

### Example workflows

Upload files from a folder and keep them in sync:

```
Read/Write Files from Disk → WoodWing Assets 6 (Create or Update)
```

Download the previews of all images that match a query:

```
WoodWing Assets 6 (Search) → Split Out → WoodWing Assets 6 (Download: Preview)
```

Export a folder as one ZIP file:

```
WoodWing Assets 6 (Download as ZIP: Folder Path) → Read/Write Files from Disk
```

### Logging

Every operation writes a start and a result line to the n8n log, prefixed with `[3f8h.net WoodWing Assets 6]`. Enable **Debug to Console** on a node to add request details, tagged `[DEBUG]`. Usernames and passwords are never logged, auth tokens only in shortened form.

## Upgrading to 1.4.0

- The Login operation no longer returns `authToken`. Node output is stored in execution data and passed to every following node, so a live session token does not belong there. Login still returns `success`, `message` and `serverVersion`.
- Workflows that passed `authToken` from Login to an HTTP Request node need their own authentication in that node. All operations of this node keep working without changes.

## Upgrading from 1.2.x

- The **Authentication Method** and **Auth Token** fields are gone. Existing workflows keep working without changes: nodes that were set to **Use Token From Previous Login** now authenticate through the credential, and a preceding Login node is no longer required.
- The fair-use notice and the license key field were removed. The node is plain MIT.
- Download filenames changed for newly added nodes (see above). Nodes in existing workflows keep the previous names such as `image.jpg_original.jpg`.

## Support

- **Node bugs and feature requests:** [support@3f8h.net](mailto:support@3f8h.net)
- **Integration projects, consulting and custom workflows:** [3f8h.net / electronic publishing](https://3f8h.net)
- **Questions about the Assets Server API:** [WoodWing Help Center](https://helpcenter.woodwing.com/)
- **n8n questions:** [community.n8n.io](https://community.n8n.io/)

When reporting a problem, include the package version, n8n version, operation and sanitized error details. Never include passwords or auth tokens.

## About

WoodWing Assets is a digital asset management system by [WoodWing Software](https://www.woodwing.com/). This node supports version 6 of Assets Server. It is an independent community project and is not affiliated with or endorsed by WoodWing.

## License

[MIT](LICENSE.md)
