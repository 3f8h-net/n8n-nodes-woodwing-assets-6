import type {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IHttpRequestOptions,
	IBinaryData,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

/**
 * Builds multipart/form-data body manually without external dependencies
 * This approach ensures n8n Cloud compatibility
 */
function buildMultipartFormData(
	fileBuffer: Buffer,
	fileName: string,
	mimeType: string,
	additionalFields?: { [key: string]: string },
): { body: Buffer; contentType: string; contentLength: number } {
	const boundary = `----n8nFormBoundary${Date.now()}`;
	// Header values must not contain line breaks or unescaped quotes
	const headerSafe = (value: string) => value.replace(/[\r\n]+/g, ' ').replace(/"/g, '%22');
	// Field values must not contain the boundary line break sequence
	const valueSafe = (value: string) => value.replace(/\r?\n/g, ' ');
	const parts: Buffer[] = [];

	// Add file part with field name "Filedata" (required by WoodWing Assets API)
	const filePreamble =
		`--${boundary}\r\n` +
		`Content-Disposition: form-data; name="Filedata"; filename="${headerSafe(fileName)}"\r\n` +
		`Content-Type: ${headerSafe(mimeType)}\r\n\r\n`;

	parts.push(Buffer.from(filePreamble, 'utf8'));
	parts.push(fileBuffer);
	parts.push(Buffer.from('\r\n', 'utf8'));

	// Add additional text fields (e.g., filename, folderPath)
	if (additionalFields) {
		for (const [fieldName, fieldValue] of Object.entries(additionalFields)) {
			const fieldPart =
				`--${boundary}\r\n` +
				`Content-Disposition: form-data; name="${headerSafe(fieldName)}"\r\n\r\n` +
				`${valueSafe(fieldValue)}\r\n`;
			parts.push(Buffer.from(fieldPart, 'utf8'));
		}
	}

	// Add closing boundary
	const closing = `--${boundary}--\r\n`;
	parts.push(Buffer.from(closing, 'utf8'));

	// Concatenate all parts
	const bodyBuffer = Buffer.concat(parts);

	return {
		body: bodyBuffer,
		contentType: `multipart/form-data; boundary=${boundary}`,
		contentLength: bodyBuffer.length,
	};
}

export class WoodwingAssets6 implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'WoodWing Assets 6',
		name: 'woodwingAssets6',
		icon: { light: 'file:theSlash.svg', dark: 'file:theSlash.svg' },
		group: ['transform'],
		version: [1, 2],
		defaultVersion: 2,
		subtitle: '={{$parameter["resource"] + ": " + $parameter["operation"]}}',
		description: 'Search, upload, update and download assets in WoodWing Assets Server 6',
		defaults: {
			name: 'WoodWing Assets 6',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [
			{
				name: 'woodwingAssetsApi',
				required: true,
			},
		],
		properties: [
			// Resource selector
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Asset',
						value: 'asset',
					},
					{
						name: 'Folder',
						value: 'folder',
					},
					{
						name: 'Authentication',
						value: 'authentication',
					},
				],
				default: 'asset',
			},
			// Operation dropdown for Asset resource
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['asset'],
					},
				},
				options: [
					{
						name: 'Asset History',
						value: 'assetHistory',
						description: 'Retrieve the version and usage history of an asset in WoodWing Assets, filtered by action type',
						action: 'Get asset history',
					},
					{
						name: 'Create',
						value: 'create',
						description: 'Upload a file to a WoodWing Assets folder as a new asset, with optional metadata, or create an empty placeholder asset',
						action: 'Create asset',
					},
					{
						name: 'Create or Update',
						value: 'createOrUpdate',
						description: 'Upload a file to WoodWing Assets and replace the asset that already exists at the same folder path and filename, or create it if missing (upsert)',
						action: 'Create or update asset',
					},
					{
						name: 'Download',
						value: 'download',
						description: 'Download the original file, preview or thumbnail of a WoodWing Assets asset as n8n file data',
						action: 'Download asset files',
					},
					{
						name: 'Download as ZIP',
						value: 'downloadAsZip',
						description: 'Download several WoodWing Assets assets as one ZIP file, selected by asset IDs, search query or folder',
						action: 'Download assets as ZIP',
					},
					{
						name: 'Search',
						value: 'search',
						description: 'Find assets in WoodWing Assets with a search query and return their metadata, with sorting and a result limit',
						action: 'Search assets',
					},
					{
						name: 'Update',
						value: 'update',
						description: 'Change the metadata of a WoodWing Assets asset, replace its file with a new version, or both',
						action: 'Update asset',
					},
				],
				default: 'create',
			},
			// Operation dropdown for Folder resource
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['folder'],
					},
				},
				options: [
					{
						name: 'Create',
						value: 'createFolder',
						description: 'Create one or more folders in WoodWing Assets from a list of folder paths',
						action: 'Create folder',
					},
				],
				default: 'createFolder',
			},
			// Operation dropdown for Authentication resource
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['authentication'],
					},
				},
				options: [
					{
						name: 'Login',
						value: 'login',
						description: 'Log in to WoodWing Assets Server and return the auth token and server version, for example for HTTP Request nodes',
						action: 'Log in to server',
					},
				],
				default: 'login',
			},
			// Global debug parameter for all operations
			{
				displayName: 'Debug to Console',
				name: 'debugToConsole',
				type: 'boolean',
				default: false,
				description: 'Whether to log detailed debug information to the n8n log for troubleshooting. Auth tokens are redacted.',
			},
			// Global binary data pass-through parameter for all operations
			{
				displayName: 'Pass Through Binary Data',
				name: 'passThroughBinaryData',
				type: 'boolean',
				default: false,
				description: 'Whether to pass through binary data from input to output. Enable this when chaining operations that need to preserve files (e.g., Download → Login → Upload).',
			},
			// Asset History operation parameters
			{
				displayName: 'Asset ID',
				name: 'assetId',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['assetHistory'],
					},
				},
				description: 'The WoodWing Assets Server ID of the asset to retrieve history for (e.g., 5LMAQTW9qfhANn7f6JJVpl)',
			},
			{
				displayName: 'Optional Parameters',
				name: 'optionalParameters',
				type: 'collection',
				placeholder: 'Add optional parameter',
				default: {},
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['assetHistory'],
					},
				},
				options: [
					{
						displayName: 'Start',
						name: 'start',
						type: 'number',
						default: 0,
						description: 'Starting offset for pagination (default: 0)',
					},
					{
						displayName: 'Number of Hits',
						name: 'num',
						type: 'number',
						default: undefined,
						description: 'Maximum number of history records to return',
					},
					{
						displayName: 'Detail Level',
						name: 'detailLevel',
						type: 'options',
						options: [
							{
								name: 'Custom (Use Actions Parameter)',
								value: 0,
								description: 'Specify custom actions (will show Actions field below)',
							},
							{
								name: 'Level 1 - Basic Creation Events',
								value: 1,
								description: 'CREATE, CREATE_VARIATION, COPY, COPY_VERSION, CHECKIN',
							},
							{
								name: 'Level 2 - Creation + File Operations',
								value: 2,
								description: 'Level 1 + MOVE, RENAME',
							},
							{
								name: 'Level 3 - Most Events (Exclude Checkout/Metadata/Preview)',
								value: 3,
								description: 'All except: CHECKOUT, UNDO_CHECKOUT, METADATA_UPDATE, PREVIEW, AUTHKEY_UPDATE',
							},
							{
								name: 'Level 4 - All Events (Exclude Preview)',
								value: 4,
								description: 'All except: PREVIEW',
							},
							{
								name: 'Level 5 - All Events',
								value: 5,
								description: 'All history events including PREVIEW',
							},
						],
						default: 0,
						description: 'Predefined level of detail for history records. Choose 0 to use custom Actions parameter.',
					},
					{
						displayName: 'Actions',
						name: 'actions',
						type: 'string',
						default: '',
						displayOptions: {
							show: {
								detailLevel: [0],
							},
						},
						description: 'Comma-delimited list of actions to retrieve (e.g., "CREATE,CHECKIN,METADATA_UPDATE"). Only used when Detail Level is set to Custom. Available actions: CREATE, CREATE_VARIATION, COPY, COPY_VERSION, MOVE, RENAME, REMOVE, CHECKIN, CHECKOUT, UNDO_CHECKOUT, METADATA_UPDATE, DOWNLOAD, PREVIEW, RENDITION, REMOVE_VERSION, AUTHKEY_UPDATE.',
						placeholder: 'e.g. CREATE,CHECKIN,METADATA_UPDATE',
					},
				],
			},
			// Download as ZIP operation parameters
			{
				displayName: 'ZIP Filename',
				name: 'zipFilename',
				type: 'string',
				default: 'assets.zip',
				required: true,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['downloadAsZip'],
					},
				},
				description: 'Name of the ZIP file to download (e.g., "my-assets.zip")',
				placeholder: 'e.g. assets.zip',
			},
			{
				displayName: 'Source Selection',
				name: 'sourceSelection',
				type: 'options',
				options: [
					{
						name: 'Asset IDs',
						value: 'assetIds',
						description: 'Download specific assets by their IDs',
					},
					{
						name: 'Query',
						value: 'query',
						description: 'Download assets matching a search query',
					},
					{
						name: 'Folder Path',
						value: 'folderPath',
						description: 'Download assets from a specific folder',
					},
				],
				default: 'assetIds',
				required: true,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['downloadAsZip'],
					},
				},
				description: 'How to select assets to download (exactly one method must be chosen)',
			},
			{
				displayName: 'Asset IDs',
				name: 'assetIds',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['downloadAsZip'],
						sourceSelection: ['assetIds'],
					},
				},
				description: 'Comma-separated list of asset IDs to download',
				placeholder: 'e.g. EgNUCWzhqBh8DxwRUtkzQ5,FpERTjYia2X81GoYQi7btF',
			},
			{
				displayName: 'Query String',
				name: 'queryString',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['downloadAsZip'],
						sourceSelection: ['query'],
					},
				},
				description: 'Query string to select assets for download',
				placeholder: 'e.g. assetDomain:image',
			},
			{
				displayName: 'Folder Path',
				name: 'folderPath',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['downloadAsZip'],
						sourceSelection: ['folderPath'],
					},
				},
				description: 'Folder path to download assets from',
				placeholder: 'e.g. /Demo Zone/Images',
			},
			{
				displayName: 'Format Selection',
				name: 'formatSelection',
				type: 'options',
				options: [
					{
						name: 'Original Files',
						value: 'original',
						description: 'Download original files',
					},
					{
						name: 'Preview Files',
						value: 'preview',
						description: 'Download preview versions',
					},
					{
						name: 'Download Preset',
						value: 'preset',
						description: 'Use a download preset for format conversion',
					},
					{
						name: 'Custom Preview Format',
						value: 'customFormat',
						description: 'Specify custom preview format',
					},
				],
				default: 'original',
				required: true,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['downloadAsZip'],
					},
				},
				description: 'Format of files to include in ZIP (exactly one format must be chosen)',
			},
			{
				displayName: 'Download Preset ID',
				name: 'downloadPresetId',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['downloadAsZip'],
						formatSelection: ['preset'],
					},
				},
				description: 'ID of the download preset to use for format conversion',
				placeholder: 'e.g. my-preset-ID',
			},
			{
				displayName: 'Preview Format',
				name: 'previewFormat',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['downloadAsZip'],
						formatSelection: ['customFormat'],
					},
				},
				description: 'Custom preview format specification',
				placeholder: 'e.g. custom-format-name',
			},
			{
				displayName: 'Optional Parameters',
				name: 'optionalParameters',
				type: 'collection',
				placeholder: 'Add optional parameter',
				default: {},
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['downloadAsZip'],
					},
				},
				options: [
					{
						displayName: 'Number of Assets',
						name: 'num',
						type: 'number',
						default: 50,
						displayOptions: {
							show: {
								'/sourceSelection': ['query', 'folderPath'],
							},
						},
						description: 'Maximum number of assets to include in ZIP (only applies to Query and Folder Path sources)',
					},
					{
						displayName: 'Compression Level',
						name: 'compress',
						type: 'options',
						options: [
							{ name: '0 - No Compression', value: 0 },
							{ name: '1 - Fastest', value: 1 },
							{ name: '2', value: 2 },
							{ name: '3', value: 3 },
							{ name: '4', value: 4 },
							{ name: '5 - Default', value: 5 },
							{ name: '6', value: 6 },
							{ name: '7', value: 7 },
							{ name: '8', value: 8 },
							{ name: '9 - Best Compression', value: 9 },
						],
						default: 5,
						description: 'ZIP compression level',
					},
					{
						displayName: 'Stream Response',
						name: 'stream',
						type: 'boolean',
						default: true,
						description: 'Whether to stream ZIP directly (faster start) or create temporary file (shows download progress)',
					},
				],
			},
			// Download operation parameters
			{
				displayName: 'Asset ID',
				name: 'assetId',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['download'],
					},
				},
				description: 'The WoodWing Assets Server ID of the asset to download',
				placeholder: 'e.g. BOIogMnkqr88GICcWbtLZs',
			},
			{
				displayName: 'Files to Download',
				name: 'filesToDownload',
				type: 'multiOptions',
				options: [
					{
						name: 'Thumbnail',
						value: 'thumbnail',
					},
					{
						name: 'Preview',
						value: 'preview',
					},
					{
						name: 'Original',
						value: 'original',
					},
				],
				default: ['original'],
				required: true,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['download'],
					},
				},
				description: 'Which file types to download (can select multiple)',
			},
			{
				displayName: 'Search Options',
				name: 'searchOptions',
				type: 'collection',
				placeholder: 'Add search option',
				default: {},
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['download'],
					},
				},
				options: [
					{
						displayName: 'Log Search',
						name: 'logSearch',
						type: 'boolean',
						default: false,
						description: 'Whether to log this search on the server for analytics',
					},
					{
						displayName: 'Metadata to Return',
						name: 'metadataToReturn',
						type: 'string',
						default: '',
						description: 'Comma-separated list of metadata fields to return. Leave empty for minimal fields, use "all" for all fields.',
						placeholder: 'e.g. filename,assetDomain,width,height',
					},
					{
						displayName: 'Return Highlighted Text',
						name: 'returnHighlightedText',
						type: 'boolean',
						default: false,
						description: 'Whether to include text snippets with highlighted search terms',
					},
				],
			},
			{
				displayName: 'Filename Options',
				name: 'filenameOptions',
				type: 'collection',
				placeholder: 'Add filename option',
				default: {},
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['download'],
					},
				},
				options: [
					{
						displayName: 'Original Suffix',
						name: 'originalSuffix',
						type: 'string',
						default: '_original',
						description: 'Suffix to append to original filename',
						placeholder: 'e.g. _original',
						displayOptions: {
							show: {
								'@version': [1],
							},
						},
					},
					{
						displayName: 'Original Suffix',
						name: 'originalSuffix',
						type: 'string',
						default: '',
						description:
							'Suffix to insert before the file extension of the original file. Leave empty to keep the original filename.',
						placeholder: 'e.g. _original',
						displayOptions: {
							show: {
								'@version': [{ _cnd: { gte: 2 } }],
							},
						},
					},
					{
						displayName: 'Preview Suffix',
						name: 'previewSuffix',
						type: 'string',
						default: '_preview',
						description: 'Suffix to append to preview filename',
						placeholder: 'e.g. _preview',
					},
					{
						displayName: 'Thumbnail Suffix',
						name: 'thumbnailSuffix',
						type: 'string',
						default: '_thumbnail',
						description: 'Suffix to append to thumbnail filename',
						placeholder: 'e.g. _thumbnail',
					},
					{
						displayName: 'Use Asset ID as Filename',
						name: 'useAssetIdAsFilename',
						type: 'boolean',
						default: false,
						description: 'Whether to replace the original filename with the asset ID',
					},
				],
			},
			// Create operation parameters
			{
				displayName: 'Create Placeholder',
				name: 'createPlaceholder',
				type: 'boolean',
				default: false,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['create'],
					},
				},
				description: 'Whether to create a placeholder asset without uploading a file. The placeholder will be 0kb in size.',
			},
			{
				displayName: 'Binary Property',
				name: 'binaryPropertyName',
				type: 'string',
				default: 'data',
				required: true,
				placeholder: 'e.g. data',
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['create'],
						createPlaceholder: [false],
					},
				},
				description: 'Name of the binary property that contains the file to upload',
			},
			{
				displayName: 'Folder Path',
				name: 'folderPath',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['create'],
					},
				},
				description: 'Folder path where the asset will be created',
				placeholder: 'e.g. /Demo Zone/MyFolder',
			},
			{
				displayName: 'Filename',
				name: 'filename',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['create'],
					},
				},
				description: 'Filename for the asset including extension',
				placeholder: 'e.g. image.jpg',
			},
			{
				displayName: 'Advanced Options',
				name: 'advancedOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['create'],
					},
				},
				options: [
					{
						displayName: 'Auto Rename',
						name: 'autoRename',
						type: 'boolean',
						default: false,
						description: 'Whether to automatically rename the file if one with the same name already exists. If disabled, an error will be returned when a file with the same name exists.',
					},
					{
						displayName: 'Metadata',
						name: 'metadata',
						type: 'string',
						default: '',
						description: 'A JSON encoded object with properties that match Assets Server metadata field names. This metadata will be set on the asset in Assets Server.',
						placeholder: 'e.g. {"description": "My asset description", "keywords": "sample,test"}',
					},
					{
						displayName: 'Metadata to Return',
						name: 'metadataToReturn',
						type: 'string',
						default: '',
						description: 'Comma-separated list of metadata fields to return. Leave empty for minimal fields, use "all" for all fields.',
						placeholder: 'e.g. name,fileSize,assetDomain',
					},
					{
						displayName: 'Next URL',
						name: 'nextUrl',
						type: 'string',
						default: '',
						description: 'URL to redirect to after successful creation. Use ${ID} as placeholder for the asset ID.',
						placeholder: 'e.g. /mypage.html#${ID}',
					},
				],
			},
			// Update operation parameters
			{
				displayName: 'Asset ID',
				name: 'assetId',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['update'],
					},
				},
				description: 'The WoodWing Assets Server ID of the asset to update',
				placeholder: 'e.g. 5LMAQTW9qfhANn7f6JJVpl',
			},
			{
				displayName: 'Update File',
				name: 'updateFile',
				type: 'boolean',
				default: false,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['update'],
					},
				},
				description: 'Whether to upload a new file to replace the existing asset file',
			},
			{
				displayName: 'Binary Property',
				name: 'binaryPropertyName',
				type: 'string',
				default: 'data',
				required: true,
				placeholder: 'e.g. data',
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['update'],
						updateFile: [true],
					},
				},
				description: 'Name of the binary property that contains the file to upload',
			},
			{
				displayName: 'Advanced Options',
				name: 'advancedOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['update'],
					},
				},
				options: [
					{
						displayName: 'Clear Checkout State',
						name: 'clearCheckoutState',
						type: 'options',
						options: [
							{
								name: 'Not Set (Use Default)',
								value: 'notSet',
							},
							{
								name: 'True',
								value: 'true',
							},
							{
								name: 'False',
								value: 'false',
							},
						],
						default: 'notSet',
						description: 'Whether to clear checkout state when FileData is included. When true, checked-out fields are cleared. Only included in request if explicitly set.',
					},
					{
						displayName: 'Keep Metadata',
						name: 'keepMetadata',
						type: 'boolean',
						default: false,
						description: 'Whether to maintain existing Assets metadata (except technical fields). When false, metadata may be overridden based on server configuration.',
					},
					{
						displayName: 'Metadata',
						name: 'metadata',
						type: 'string',
						default: '',
						description: 'A JSON encoded object with properties that match Assets Server metadata field names. This metadata will be set on the asset in Assets Server.',
						placeholder: 'e.g. {"description": "Updated description", "keywords": "updated,keywords"}',
					},
					{
						displayName: 'Metadata to Return',
						name: 'metadataToReturn',
						type: 'string',
						default: '',
						description: 'Comma-separated list of metadata fields to return. Leave empty for minimal fields, use "all" for all fields.',
						placeholder: 'e.g. name,fileSize,assetDomain',
					},
					{
						displayName: 'Next URL',
						name: 'nextUrl',
						type: 'string',
						default: '',
						description: 'URL to redirect to after successful update. Use ${ID} as placeholder for the asset ID.',
						placeholder: 'e.g. /mypage.html#${ID}',
					},
					{
						displayName: 'Parse Metadata Modifications',
						name: 'parseMetadataModifications',
						type: 'boolean',
						default: true,
						description: 'Whether to parse "+" and "-" characters in metadata values for adding/removing values. Set to false to prevent parsing.',
					},
				],
			},
			// Create or Update operation parameters
			{
				displayName: 'Binary Property',
				name: 'binaryPropertyName',
				type: 'string',
				default: 'data',
				required: true,
				placeholder: 'e.g. data',
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['createOrUpdate'],
					},
				},
				description: 'Name of the binary property that contains the file to upload',
			},
			{
				displayName: 'Folder Path',
				name: 'folderPath',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['createOrUpdate'],
					},
				},
				description: 'Folder path where the asset will be created or updated',
				placeholder: 'e.g. /Demo Zone/MyFolder',
			},
			{
				displayName: 'Filename',
				name: 'filename',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['createOrUpdate'],
					},
				},
				description: 'Filename for the asset including extension',
				placeholder: 'e.g. image.jpg',
			},
			{
				displayName: 'Advanced Options',
				name: 'advancedOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['createOrUpdate'],
					},
				},
				options: [
					{
						displayName: 'Auto Rename',
						name: 'autoRename',
						type: 'boolean',
						default: false,
						description: 'Whether to automatically rename the file if one with the same name already exists during creation. If disabled, an error will be returned when a file with the same name exists. Only applies when creating new assets.',
					},
					{
						displayName: 'Clear Checkout State',
						name: 'clearCheckoutState',
						type: 'options',
						options: [
							{
								name: 'Not Set (Use Default)',
								value: 'notSet',
							},
							{
								name: 'True',
								value: 'true',
							},
							{
								name: 'False',
								value: 'false',
							},
						],
						default: 'notSet',
						description: 'Whether to clear checkout state when updating existing asset with FileData. Only applies when updating existing assets.',
					},
					{
						displayName: 'Keep Metadata on Update',
						name: 'keepMetadataOnUpdate',
						type: 'boolean',
						default: true,
						description: 'Whether to maintain existing Assets metadata when updating an existing asset (except technical fields). Only applies when updating existing assets.',
					},
					{
						displayName: 'Metadata',
						name: 'metadata',
						type: 'string',
						default: '',
						description: 'A JSON encoded object with properties that match Assets Server metadata field names. This metadata will be set on the asset.',
						placeholder: 'e.g. {"description": "My asset description", "keywords": "sample,test"}',
					},
					{
						displayName: 'Metadata to Return',
						name: 'metadataToReturn',
						type: 'string',
						default: '',
						description: 'Comma-separated list of metadata fields to return. Leave empty for minimal fields, use "all" for all fields.',
						placeholder: 'e.g. name,fileSize,assetDomain',
					},
					{
						displayName: 'Next URL',
						name: 'nextUrl',
						type: 'string',
						default: '',
						description: 'URL to redirect to after successful creation/update. Use ${ID} as placeholder for the asset ID.',
						placeholder: 'e.g. /mypage.html#${ID}',
					},
					{
						displayName: 'Parse Metadata Modifications',
						name: 'parseMetadataModifications',
						type: 'boolean',
						default: true,
						description: 'Whether to parse "+" and "-" characters in metadata values for adding/removing values. Only applies when updating existing assets.',
					},
				],
			},
			// Create Folder operation parameters
			{
				displayName: 'Folder Path',
				name: 'folderPath',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: {
						resource: ['folder'],
						operation: ['createFolder'],
					},
				},
				description: 'Full path of the folder to create',
				placeholder: 'e.g. /Demo Zone/My Folder',
			},
			{
				displayName: 'Additional Folders',
				name: 'additionalFolders',
				type: 'string',
				typeOptions: {
					rows: 5,
				},
				default: '',
				displayOptions: {
					show: {
						resource: ['folder'],
						operation: ['createFolder'],
					},
				},
				description: 'Additional folder paths to create, one per line. ⚠️ More than 50 folders may cause URL length issues.',
				placeholder: 'e.g. /Demo Zone/Folder 1\n/Demo Zone/Folder 2\n/Demo Zone/Folder 3',
			},
			// Search operation parameters
			{
				displayName: 'Search Query',
				name: 'searchQuery',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['search'],
					},
				},
				description: 'The search query to find assets',
				placeholder: 'e.g. filename:*.jpg',
			},
			{
				displayName: 'Additional Options',
				name: 'additionalOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['search'],
					},
				},
				options: [
					{
						displayName: 'Number of Hits',
						name: 'num',
						type: 'number',
						default: 50,
						description: 'Maximum number of search results to return',
					},
					{
						displayName: 'Sort',
						name: 'sort',
						type: 'string',
						default: 'assetCreated-desc',
						description: 'Sort order for results',
						placeholder: 'e.g. assetCreated-desc',
					},
				],
			},
			{
				displayName: 'Advanced Options',
				name: 'advancedOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						resource: ['asset'],
						operation: ['search'],
					},
				},
				options: [
					{
						displayName: 'Log Search',
						name: 'logSearch',
						type: 'options',
						options: [
							{
								name: 'No',
								value: 'no',
							},
							{
								name: 'Yes',
								value: 'yes',
							},
						],
						default: 'no',
						description: 'Whether to log this search query on the server',
					},
					{
						displayName: 'Metadata to Return',
						name: 'metadataToReturn',
						type: 'string',
						default: '',
						description: 'Comma-separated list of metadata fields to return',
						placeholder: 'e.g. name,fileSize,assetDomain',
					},
					{
						displayName: 'Return Highlighted Text',
						name: 'returnHighlightedText',
						type: 'options',
						options: [
							{
								name: 'No',
								value: 'no',
							},
							{
								name: 'Yes',
								value: 'yes',
							},
						],
						default: 'no',
						description: 'Whether to return highlighted text snippets in search results',
					},
					{
						displayName: 'Return Thumbnail Hits',
						name: 'returnThumbnailHits',
						type: 'options',
						options: [
							{
								name: 'No',
								value: 'no',
							},
							{
								name: 'Yes',
								value: 'yes',
							},
						],
						default: 'no',
						description: 'Whether to include thumbnail information in results',
					},
					{
						displayName: 'Show Original Storage Path',
						name: 'showOriginalStoragePath',
						type: 'options',
						options: [
							{
								name: 'No',
								value: 'no',
							},
							{
								name: 'Yes',
								value: 'yes',
							},
						],
						default: 'no',
						description: 'Whether to expand and show the original storage path for assets',
					},
				],
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;
		const credentials = await this.getCredentials('woodwingAssetsApi');

		// Extract SSL setting from credentials
		const skipSslCertificateValidation = credentials.allowUnauthorizedCerts === true;

		// The /services endpoints report a missing or expired session with HTTP 200 and
		// "errorcode": 401 in the body, so n8n does not notice that the stored session
		// token is no longer valid.
		const isNotLoggedIn = (response: unknown): boolean => {
			let data = response;
			if (typeof data === 'string' && data.startsWith('{')) {
				try {
					data = JSON.parse(data);
				} catch {
					return false;
				}
			}
			return (
				typeof data === 'object' &&
				data !== null &&
				!Buffer.isBuffer(data) &&
				(data as { errorcode?: unknown }).errorcode === 401
			);
		};

		// Sends a request with the stored credential. If the server answers "not logged
		// in", an endpoint that responds with a real HTTP 401 is called once: that makes
		// n8n log in again and store the new session token. Then the request is repeated.
		const assetsRequest = async (options: IHttpRequestOptions) => {
			const send = async () =>
				await this.helpers.httpRequestWithAuthentication.call(this, 'woodwingAssetsApi', options);
			const response = await send();
			if (!isNotLoggedIn(response)) return response;
			try {
				await this.helpers.httpRequestWithAuthentication.call(this, 'woodwingAssetsApi', {
					method: 'GET',
					url: `${credentials.serverUrl}/api/asset/search?q=${encodeURIComponent('id:none')}&num=0`,
					skipSslCertificateValidation,
				});
			} catch {
				// The repeated request below reports the outcome
			}
			return await send();
		};

		// Logging helper with custom prefix and timestamp
		const logPrefix = '[3f8h.net WoodWing Assets 6]';
		const standardLog = (message: string, itemIndex: number = -1) => {
			const timestamp = new Date().toISOString();
			this.logger.info(`[${timestamp}] ${logPrefix} ${message}`, {
				operation,
				itemIndex,
				nodeType: this.getNode().type,
				nodeName: this.getNode().name,
			});
		};

		// Standard n8n logging: Log operation start
		standardLog(`Starting "${operation}" operation`, -1);

		for (let i = 0; i < items.length; i++) {
			try {
				// Get global debug setting
				const debugEnabled = this.getNodeParameter('debugToConsole', i, false) as boolean;

				// Debug logging helper (per-item, checks debugEnabled), written to the n8n log
				const debugLog = (message: string, ...args: unknown[]) => {
					if (debugEnabled) {
						const timestamp = new Date().toISOString();
						const details = args
							.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg)))
							.join(' ');
						this.logger.info(
							`[${timestamp}] ${logPrefix} [DEBUG] ${message}${details ? ' ' + details : ''}`,
						);
					}
				};

				// Route by resource type
				if (resource === 'authentication') {
					if (operation === 'login') {
						debugLog('===== Login Operation =====');
					debugLog('Server URL:', credentials.serverUrl);

					// Prepare login request using URL-encoded form data
					// WoodWing Assets Server expects 'username' and 'password' as form parameters
					const requestOptions: IHttpRequestOptions = {
						method: 'POST',
						url: `${credentials.serverUrl}/services/apilogin`,
						headers: {
							'Content-Type': 'application/x-www-form-urlencoded',
						},
							body: new URLSearchParams({
								username: String(credentials.username ?? ''),
								password: String(credentials.password ?? ''),
							}).toString(),
						json: false,
						skipSslCertificateValidation,
					};

					// Make the request
					const response = await assetsRequest(requestOptions);

					// Check for generic WoodWing error response format
					if (response.errorname || response.errorcode) {
						const errorMessage = response.message || response.errorname || 'Unknown error';
						throw new NodeOperationError(
							this.getNode(),
							`WoodWing Assets API Error: ${errorMessage} (Error Code: ${response.errorcode || 'N/A'})`,
							{ itemIndex: i }
						);
					}

					// Check if login was successful
					if (!response.loginSuccess) {
						// Analyze the error message from loginFaultMessage
						const errorMessage =
							response.loginFaultMessage ||
							'Login failed without error message';

						// Standard n8n logging: Authentication failure
						this.logger.error(`Authentication failed: ${errorMessage}`, {
							operation: 'login',
							errorMessage,
							executionId: this.getExecutionId(),
						});

						throw new NodeOperationError(
							this.getNode(),
							`Authentication failed: ${errorMessage}`,
							{ itemIndex: i }
						);
					}

					// Store the authToken and serverVersion for successful login
					const authToken = response.authToken;
					const serverVersion = response.serverVersion;

					debugLog('Login successful');
					debugLog('Server Version:', serverVersion);

					// Standard n8n logging: Successful authentication
					standardLog('Successfully authenticated with WoodWing Assets Server', i);

					// Return success response with stored data
					const passThroughBinary = this.getNodeParameter('passThroughBinaryData', i, false) as boolean;
					returnData.push({
						json: {
							success: true,
							message: 'Successfully authenticated with WoodWing Assets Server',
							authToken: authToken,
							serverVersion: serverVersion,
						},
						...(passThroughBinary && items[i].binary && { binary: items[i].binary }),
						pairedItem: { item: i },
					});
				}
			} else if (resource === 'asset') {
				if (operation === 'assetHistory') {
					debugLog('===== Asset History Operation =====');



					// Get required parameters
					const assetId = this.getNodeParameter('assetId', i) as string;

					// Get optional parameters
					const optionalParameters = this.getNodeParameter('optionalParameters', i, {}) as {
						start?: number;
						num?: number;
						detailLevel?: number;
						actions?: string;
					};

					debugLog('Asset ID:', assetId);
					debugLog('Optional Parameters:', JSON.stringify(optionalParameters, null, 2));

					// Build query parameters
					const queryParams: string[] = [`id=${encodeURIComponent(assetId)}`];

					// Add optional parameters only if they are explicitly set
					if (optionalParameters.start !== undefined && optionalParameters.start !== 0) {
						queryParams.push(`start=${optionalParameters.start}`);
					}

					if (optionalParameters.num !== undefined) {
						queryParams.push(`num=${optionalParameters.num}`);
					}

					if (optionalParameters.detailLevel !== undefined) {
						queryParams.push(`detailLevel=${optionalParameters.detailLevel}`);
					}

					// Add actions parameter only if detailLevel is 0 (custom) and actions are provided
					if (optionalParameters.detailLevel === 0 && optionalParameters.actions) {
						queryParams.push(`actions=${encodeURIComponent(optionalParameters.actions)}`);
					}

					// Build the request
					const historyRequest: IHttpRequestOptions = {
						method: 'GET',
						url: `${credentials.serverUrl}/services/asset/history?${queryParams.join('&')}`,
						skipSslCertificateValidation,
					};

					 
					if (debugEnabled) {
						const redactedUrl = historyRequest.url?.replace(
							/Bearer\s+[A-Za-z0-9._-]+/gi,
							'Bearer ***REDACTED***'
						);
						debugLog('Request URL:', redactedUrl);
					}
					 

					// Execute the request
					const historyResponse = await assetsRequest(historyRequest);

					debugLog('Asset History retrieved successfully');
					debugLog('Number of history records:', historyResponse.usageStats?.length || 0);

					// Standard n8n logging: Asset history retrieved successfully
					standardLog('Asset history retrieved successfully', i);

				// Return the history response
				const passThroughBinary = this.getNodeParameter('passThroughBinaryData', i, false) as boolean;
				returnData.push({
					json: historyResponse,
					...(passThroughBinary && items[i].binary && { binary: items[i].binary }),
					pairedItem: { item: i },
				});
				} else if (operation === 'downloadAsZip') {
					debugLog('===== Download as ZIP Operation =====');



					// Get required parameters
					const zipFilename = this.getNodeParameter('zipFilename', i) as string;
					const sourceSelection = this.getNodeParameter('sourceSelection', i) as string;
					const formatSelection = this.getNodeParameter('formatSelection', i) as string;

					// Get optional parameters
					const optionalParameters = this.getNodeParameter('optionalParameters', i, {}) as {
						num?: number;
						compress?: number;
						stream?: boolean;
					};

					debugLog('ZIP Filename:', zipFilename);
					debugLog('Source Selection:', sourceSelection);
					debugLog('Format Selection:', formatSelection);
					debugLog('Optional Parameters:', JSON.stringify(optionalParameters, null, 2));

					// Build query parameters
					const queryParams: string[] = [];

					// Add source parameter (exactly one)
					if (sourceSelection === 'assetIds') {
						const assetIds = this.getNodeParameter('assetIds', i) as string;
						queryParams.push(`assetIds=${encodeURIComponent(assetIds)}`);
					} else if (sourceSelection === 'query') {
						const queryString = this.getNodeParameter('queryString', i) as string;
						queryParams.push(`q=${encodeURIComponent(queryString)}`);
					} else if (sourceSelection === 'folderPath') {
						const folderPath = this.getNodeParameter('folderPath', i) as string;
						queryParams.push(`folderPath=${encodeURIComponent(folderPath)}`);
					}

					// Add format parameter (exactly one)
					if (formatSelection === 'original') {
						queryParams.push('downloadKind=original');
					} else if (formatSelection === 'preview') {
						queryParams.push('downloadKind=preview');
					} else if (formatSelection === 'preset') {
						const presetId = this.getNodeParameter('downloadPresetId', i) as string;
						queryParams.push(`downloadPresetId=${encodeURIComponent(presetId)}`);
					} else if (formatSelection === 'customFormat') {
						const previewFormat = this.getNodeParameter('previewFormat', i) as string;
						queryParams.push(`previewFormat=${encodeURIComponent(previewFormat)}`);
					}

					// Add optional parameters
					if (sourceSelection !== 'assetIds' && optionalParameters.num !== undefined) {
						queryParams.push(`num=${optionalParameters.num}`);
					}

					if (optionalParameters.compress !== undefined) {
						queryParams.push(`compress=${optionalParameters.compress}`);
					}

					if (optionalParameters.stream !== undefined) {
						queryParams.push(`stream=${optionalParameters.stream}`);
					}

					// Build the download request
						const downloadRequest: IHttpRequestOptions = {
							method: 'GET',
							url: `${credentials.serverUrl}/zip/${encodeURIComponent(zipFilename)}?${queryParams.join('&')}`,
							encoding: 'arraybuffer',
							returnFullResponse: true,
							json: false,
							skipSslCertificateValidation,
						};

					 
					if (debugEnabled) {
						const redactedUrl = downloadRequest.url?.replace(
							/Bearer\s+[A-Za-z0-9._-]+/gi,
							'Bearer ***REDACTED***'
						);
						debugLog('Request URL:', redactedUrl);
					}
					 

					// Execute the download request
					const downloadResponse = await assetsRequest(downloadRequest);

					debugLog('ZIP download successful');
					debugLog('Response status:', downloadResponse.statusCode);

					// Prepare binary data from the response
					const binaryData = await this.helpers.prepareBinaryData(
						Buffer.from(downloadResponse.body as ArrayBuffer),
						zipFilename,
						'application/zip'
					);

					debugLog('Binary data prepared, size:', binaryData.fileSize);

					// Standard n8n logging: ZIP download successful
					standardLog('ZIP download successful', i);

					// Return with binary data
					returnData.push({
						json: {
							filename: zipFilename,
							size: binaryData.fileSize,
							mimeType: binaryData.mimeType,
						},
						binary: {
							data: binaryData,
						},
						pairedItem: { item: i },
					});
				} else if (operation === 'download') {
					debugLog('===== Download Operation =====');



					// Get parameters
					const assetId = this.getNodeParameter('assetId', i) as string;
					const filesToDownload = this.getNodeParameter('filesToDownload', i) as string[];

					const searchOptions = this.getNodeParameter('searchOptions', i, {}) as {
						logSearch?: boolean;
						metadataToReturn?: string;
						returnHighlightedText?: boolean;
					};

					const filenameOptions = this.getNodeParameter('filenameOptions', i, {}) as {
						useAssetIdAsFilename?: boolean;
						thumbnailSuffix?: string;
						previewSuffix?: string;
						originalSuffix?: string;
					};

					debugLog('Asset ID:', assetId);
					debugLog('Files to Download:', filesToDownload);
					debugLog('Search Options:', JSON.stringify(searchOptions, null, 2));
					debugLog('Filename Options:', JSON.stringify(filenameOptions, null, 2));

					// Build search query parameters
					const searchQuery = `id:${assetId}`;
					const queryParams: string[] = [`q=${encodeURIComponent(searchQuery)}`, 'num=1'];

					if (searchOptions.metadataToReturn !== undefined) {
						queryParams.push(`metadataToReturn=${encodeURIComponent(searchOptions.metadataToReturn)}`);
					} else {
						queryParams.push('metadataToReturn=');
					}

					if (searchOptions.returnHighlightedText) {
						queryParams.push('returnHighlightedText=true');
					} else {
						queryParams.push('returnHighlightedText=false');
					}

					if (searchOptions.logSearch) {
						queryParams.push('logSearch=true');
					}

					// Execute search to get URLs
					const searchRequest: IHttpRequestOptions = {
						method: 'GET',
						url: `${credentials.serverUrl}/services/search?${queryParams.join('&')}`,
						skipSslCertificateValidation,
					};

					 
					if (debugEnabled) {
						const redactedUrl = searchRequest.url?.replace(
							/Bearer\s+[A-Za-z0-9._-]+/gi,
							'Bearer ***REDACTED***'
						);
						debugLog('Search Request URL:', redactedUrl);
					}
					 

					const searchResponse = await assetsRequest(searchRequest);

					debugLog('Search Response - Total Hits:', searchResponse.totalHits);

					// Check if asset was found
					if (searchResponse.totalHits === 0) {
						throw new NodeOperationError(
							this.getNode(),
							`Asset with ID ${assetId} not found`,
							{ itemIndex: i }
						);
					}

					const asset = searchResponse.hits[0];
					const metadata = asset.metadata || {};

					// Prepare filename components
					// Node version 1 appended suffix and extension to the full filename
					// ("image.jpg_original.jpg"). From version 2 the extension appears once and the
					// original keeps its name: image.jpg, image_preview.jpg, image_thumbnail.jpg.
					const legacyNaming = this.getNode().typeVersion < 2;
					const sourceName = String(
						filenameOptions.useAssetIdAsFilename
							? assetId
							: metadata.filename || metadata.name || assetId,
					);
					const extensionIndex = sourceName.lastIndexOf('.');
					const sourceExtension =
						!filenameOptions.useAssetIdAsFilename && extensionIndex > 0
							? sourceName.substring(extensionIndex)
							: '';
					const baseFilename =
						legacyNaming || !sourceExtension
							? sourceName
							: sourceName.substring(0, extensionIndex);

					const thumbnailSuffix = filenameOptions.thumbnailSuffix || '_thumbnail';
					const previewSuffix = filenameOptions.previewSuffix || '_preview';
					const originalSuffix = legacyNaming
						? filenameOptions.originalSuffix || '_original'
						: (filenameOptions.originalSuffix ?? '');

					// Helper function to extract file extension from URL
					const extractExtension = (url: string): string => {
						const match = url.match(/\.([a-zA-Z0-9]+)(\?|$)/);
						return match ? `.${match[1]}` : '';
					};

					// Helper function to rewrite URL with custom filename
					const rewriteUrlWithFilename = (url: string, filename: string): string => {
						try {
							const urlObj = new URL(url);
							const pathname = urlObj.pathname;

							// Find the /*/ pattern and replace everything after it
							const starSlashIndex = pathname.indexOf('/*/');
							if (starSlashIndex !== -1) {
								// Replace the filename after /*/
								urlObj.pathname = pathname.substring(0, starSlashIndex + 3) + filename;
							} else {
								// If no /*/ pattern exists, append it
								urlObj.pathname = `${pathname}/*/${filename}`;
							}

							return urlObj.toString();
						} catch {
							// If URL parsing fails, return original URL
							return url;
						}
					};

					// Download selected file types
					const binaryData: { [key: string]: IBinaryData } = {};

					for (const fileType of filesToDownload) {
						let downloadUrl: string | undefined;
						let suffix: string;
						let filename: string = '';  // Initialize to avoid TS error

						if (fileType === 'thumbnail' && asset.thumbnailUrl) {
							downloadUrl = asset.thumbnailUrl;
							suffix = thumbnailSuffix;
							const ext = extractExtension(downloadUrl as string) || '.jpg';
							filename = `${baseFilename}${suffix}${ext}`;
							downloadUrl = rewriteUrlWithFilename(downloadUrl as string, filename);

						} else if (fileType === 'preview' && asset.previewUrl) {
							downloadUrl = asset.previewUrl;
							suffix = previewSuffix;
							const ext = extractExtension(downloadUrl as string) || '.jpg';
							filename = `${baseFilename}${suffix}${ext}`;
							downloadUrl = rewriteUrlWithFilename(downloadUrl as string, filename);

						} else if (fileType === 'original' && asset.originalUrl) {
							downloadUrl = asset.originalUrl;
							suffix = originalSuffix;
							const ext = legacyNaming
								? extractExtension(downloadUrl as string) || ''
								: sourceExtension || extractExtension(downloadUrl as string) || '';
							filename = `${baseFilename}${suffix}${ext}`;
							downloadUrl = rewriteUrlWithFilename(downloadUrl as string, filename);
						}

						if (downloadUrl) {
							debugLog(`Downloading ${fileType}:`, downloadUrl);

							// Download file
								const downloadRequest: IHttpRequestOptions = {
									method: 'GET',
									url: downloadUrl,
									encoding: 'arraybuffer',
									returnFullResponse: true,
									json: false,
									skipSslCertificateValidation,
								};

							const downloadResponse = await assetsRequest(downloadRequest);

							// Prepare binary data
							const binary = await this.helpers.prepareBinaryData(
								Buffer.from(downloadResponse.body as ArrayBuffer),
								filename
							);

							binaryData[fileType] = binary;

							debugLog(`Downloaded ${fileType} - Size:`, binary.fileSize);
						}
					}

					// Standard n8n logging: Download successful
					standardLog('Asset file(s) downloaded successfully', i);

					// Return with binary data for each downloaded file
					returnData.push({
						json: {
							assetId: assetId,
							downloadedFiles: Object.keys(binaryData),
							metadata: metadata,
						},
						binary: binaryData,
						pairedItem: { item: i },
					});
				} else if (operation === 'create') {
					debugLog('===== Create Asset Operation =====');



					// Get create parameters
					const createPlaceholder = this.getNodeParameter('createPlaceholder', i) as boolean;
					const folderPath = this.getNodeParameter('folderPath', i) as string;
					const filename = this.getNodeParameter('filename', i) as string;
					const advancedOptions = this.getNodeParameter('advancedOptions', i, {}) as {
						metadataToReturn?: string;
						autoRename?: boolean;
						nextUrl?: string;
						metadata?: string;
					};

					// Construct full asset path from folder and filename
					const assetPath = `${folderPath}/${filename}`.replace(/\/+/g, '/');

					debugLog('Create Placeholder:', createPlaceholder);
					debugLog('Folder Path:', folderPath);
					debugLog('Filename:', filename);
					debugLog('Asset Path (constructed):', assetPath);
					debugLog('Advanced Options:', advancedOptions);

					// Build query parameters
					const queryParams: string[] = [];

					// Always include metadataToReturn
					const metadataValue = advancedOptions.metadataToReturn || '';
					queryParams.push(`metadataToReturn=${encodeURIComponent(metadataValue)}`);

					// Only include metadata if provided (JSON-encoded object)
					if (advancedOptions.metadata) {
						queryParams.push(`metadata=${encodeURIComponent(advancedOptions.metadata)}`);
					}

					// Note: assetPath is sent as form data, not URL parameter (see cURL example)

					// Only include autoRename if true
					if (advancedOptions.autoRename === true) {
						queryParams.push(`autoRename=true`);
					}

					// Only include nextUrl if provided
					if (advancedOptions.nextUrl) {
						queryParams.push(`nextUrl=${encodeURIComponent(advancedOptions.nextUrl)}`);
					}

					// Add filename and folderPath as URL query parameters (Case 2 from WoodWing docs)
					queryParams.push(`filename=${encodeURIComponent(filename)}`);
					queryParams.push(`folderPath=${encodeURIComponent(folderPath)}`);

					// Prepare the request
					const createRequest: IHttpRequestOptions = {
						method: 'POST',
						url: `${credentials.serverUrl}/services/create?${queryParams.join('&')}`,
						// Explicitly disable JSON encoding for multipart/form-data
						json: false,
						skipSslCertificateValidation,
					};

					// Declare variables for binary data (used later in formData)
					let binaryData: IBinaryData | undefined;
					let binaryDataBuffer: Buffer | undefined;

					// Handle file upload or placeholder
					if (!createPlaceholder) {
						// Get binary property name - ensure it's a string
						let binaryPropertyName = this.getNodeParameter('binaryPropertyName', i, 'data') as string;

						debugLog('Binary Property Name (raw):', binaryPropertyName);
						debugLog('Binary Property Name type:', typeof binaryPropertyName);

						// Handle case where parameter might not be a string (empty object or other types)
						if (typeof binaryPropertyName !== 'string' || binaryPropertyName === '') {
							// Get available binary keys from the item
							const availableBinaryKeys = items[i].binary ? Object.keys(items[i].binary!) : [];

							debugLog('Binary property name was invalid, available binary keys:', availableBinaryKeys);

							if (availableBinaryKeys.length > 0) {
								// Use the first available binary property
								binaryPropertyName = availableBinaryKeys[0];
								debugLog('Using first available binary property:', binaryPropertyName);
							} else {
								throw new NodeOperationError(
									this.getNode(),
									`No binary data found in input. Ensure the previous node outputs binary data (e.g., HTTP Request with "Response Format" set to "File", or Read Binary File node).`,
									{ itemIndex: i }
								);
							}
						}

						debugLog('Binary Property Name (final):', binaryPropertyName);
						debugLog('Item structure:', {
							hasJson: items[i].json !== undefined,
							hasBinary: items[i].binary !== undefined,
							jsonKeys: items[i].json ? Object.keys(items[i].json) : [],
							binaryKeys: items[i].binary ? Object.keys(items[i].binary!) : [],
						});

						// Use n8n's assertBinaryData helper which properly checks and retrieves binary data
						try {
							binaryData = this.helpers.assertBinaryData(i, binaryPropertyName);
							binaryDataBuffer = await this.helpers.getBinaryDataBuffer(i, binaryPropertyName);

							debugLog('Successfully retrieved binary data');
							debugLog('Binary data mimeType:', binaryData.mimeType);
							debugLog('Binary data fileName:', binaryData.fileName);
							debugLog('Binary buffer length:', binaryDataBuffer.length);
						} catch (error) {
							debugLog('Error retrieving binary data:', error);
							debugLog('Error message:', error instanceof Error ? error.message : String(error));
							throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
						}

					}

					debugLog('Create Placeholder?:', createPlaceholder);
					debugLog('Request URL:', createRequest.url);
					debugLog('Query Parameters:', queryParams);

					// Build multipart/form-data manually for n8n Cloud compatibility
						if (!createPlaceholder && binaryDataBuffer && binaryData) {
							const multipartData = buildMultipartFormData(
								binaryDataBuffer,
								filename,
								binaryData.mimeType || 'application/octet-stream',
							{
								filename: filename,
								folderPath: folderPath,
							},
						);

						debugLog('Using manual multipart encoding');
						debugLog('File buffer length:', binaryDataBuffer.length);
						debugLog('Content-Type:', multipartData.contentType);
						debugLog('Content-Length:', multipartData.contentLength);

						// Set multipart headers
						if (!createRequest.headers) {
							createRequest.headers = {};
						}
						createRequest.headers['Content-Type'] = multipartData.contentType;
						createRequest.headers['Content-Length'] = multipartData.contentLength;

							// Set body to multipart buffer
							createRequest.body = multipartData.body;
						} else if (createPlaceholder) {
							// Send an explicit empty file part so Assets Server creates a 0kb placeholder
							const multipartData = buildMultipartFormData(
								Buffer.alloc(0),
								filename || 'placeholder',
								'application/octet-stream',
								{
									filename: filename,
									folderPath: folderPath,
								},
							);

							if (!createRequest.headers) {
								createRequest.headers = {};
							}
							createRequest.headers['Content-Type'] = multipartData.contentType;
							createRequest.headers['Content-Length'] = multipartData.contentLength;
							createRequest.body = multipartData.body;
						}

					debugLog('Final request configuration:', JSON.stringify({
						method: createRequest.method,
						url: createRequest.url,
						headersKeys: createRequest.headers ? Object.keys(createRequest.headers) : [],
						json: createRequest.json,
						hasBody: createRequest.body !== undefined,
					}, null, 2));

					// Execute the create request with multipart/form-data
					const createResponse = await assetsRequest(createRequest);

					// Check for errors
					if (createResponse.errorname || createResponse.errorcode) {
						const errorMessage = createResponse.message || createResponse.errorname || 'Unknown error';
						throw new NodeOperationError(
							this.getNode(),
							`Create asset failed: ${errorMessage} (Error Code: ${createResponse.errorcode || 'N/A'})`,
							{ itemIndex: i }
						);
					}

					// Standard n8n logging: Asset created successfully
					standardLog('Asset created successfully', i);

				// Return create results
				const passThroughBinary = this.getNodeParameter('passThroughBinaryData', i, false) as boolean;
				returnData.push({
					json: createResponse,
					...(passThroughBinary && items[i].binary && { binary: items[i].binary }),
					pairedItem: { item: i },
				});

				} else if (operation === 'update') {
					debugLog('===== Update Asset Operation =====');



					// Get update parameters
					const assetId = this.getNodeParameter('assetId', i) as string;
					const updateFile = this.getNodeParameter('updateFile', i) as boolean;
					const advancedOptions = this.getNodeParameter('advancedOptions', i, {}) as {
						metadataToReturn?: string;
						clearCheckoutState?: string;
						keepMetadata?: boolean;
						metadata?: string;
						nextUrl?: string;
						parseMetadataModifications?: boolean;
					};

					debugLog('Asset ID:', assetId);
					debugLog('Update File:', updateFile);
					debugLog('Advanced Options:', advancedOptions);

					// Build query parameters
					const queryParams: string[] = [`id=${encodeURIComponent(assetId)}`];

					// Always include metadataToReturn
					const metadataValue = advancedOptions.metadataToReturn || '';
					queryParams.push(`metadataToReturn=${encodeURIComponent(metadataValue)}`);

					// Only include metadata if provided (JSON-encoded object)
					if (advancedOptions.metadata) {
						queryParams.push(`metadata=${encodeURIComponent(advancedOptions.metadata)}`);
					}

					// Only include clearCheckoutState if explicitly set (not 'notSet')
					if (advancedOptions.clearCheckoutState && advancedOptions.clearCheckoutState !== 'notSet') {
						queryParams.push(`clearCheckoutState=${advancedOptions.clearCheckoutState}`);
					}

					// Only include keepMetadata if true
					if (advancedOptions.keepMetadata === true) {
						queryParams.push(`keepMetadata=true`);
					}

					// Only include parseMetadataModifications if false (default is true)
					if (advancedOptions.parseMetadataModifications === false) {
						queryParams.push(`parseMetadataModifications=false`);
					}

					// Only include nextUrl if provided
					if (advancedOptions.nextUrl) {
						queryParams.push(`nextUrl=${encodeURIComponent(advancedOptions.nextUrl)}`);
					}

					// Prepare the request
					const updateRequest: IHttpRequestOptions = {
						method: 'POST',
						url: `${credentials.serverUrl}/services/update?${queryParams.join('&')}`,
						// Explicitly disable JSON encoding for multipart/form-data
						json: false,
						skipSslCertificateValidation,
					};

					// Declare variables for binary data (used later in formData)
					let binaryData: IBinaryData | undefined;
					let binaryDataBuffer: Buffer | undefined;

					// Handle file upload if requested
					if (updateFile) {
						// Get binary property name - ensure it's a string
						let binaryPropertyName = this.getNodeParameter('binaryPropertyName', i, 'data') as string;

						debugLog('Binary Property Name (raw):', binaryPropertyName);
						debugLog('Binary Property Name type:', typeof binaryPropertyName);

						// Handle case where parameter might not be a string (empty object or other types)
						if (typeof binaryPropertyName !== 'string' || binaryPropertyName === '') {
							// Get available binary keys from the item
							const availableBinaryKeys = items[i].binary ? Object.keys(items[i].binary!) : [];

							debugLog('Binary property name was invalid, available binary keys:', availableBinaryKeys);

							if (availableBinaryKeys.length > 0) {
								// Use the first available binary property
								binaryPropertyName = availableBinaryKeys[0];
								debugLog('Using first available binary property:', binaryPropertyName);
							} else {
								throw new NodeOperationError(
									this.getNode(),
									`No binary data found in input. Ensure the previous node outputs binary data (e.g., HTTP Request with "Response Format" set to "File", or Read Binary File node).`,
									{ itemIndex: i }
								);
							}
						}

						debugLog('Binary Property Name (final):', binaryPropertyName);
						debugLog('Item structure:', {
							hasJson: items[i].json !== undefined,
							hasBinary: items[i].binary !== undefined,
							jsonKeys: items[i].json ? Object.keys(items[i].json) : [],
							binaryKeys: items[i].binary ? Object.keys(items[i].binary!) : [],
						});

						// Use n8n's assertBinaryData helper which properly checks and retrieves binary data
						try {
							binaryData = this.helpers.assertBinaryData(i, binaryPropertyName);
							binaryDataBuffer = await this.helpers.getBinaryDataBuffer(i, binaryPropertyName);

							debugLog('Successfully retrieved binary data');
							debugLog('Binary data mimeType:', binaryData.mimeType);
							debugLog('Binary data fileName:', binaryData.fileName);
							debugLog('Binary buffer length:', binaryDataBuffer.length);
						} catch (error) {
							debugLog('Error retrieving binary data:', error);
							debugLog('Error message:', error instanceof Error ? error.message : String(error));
							throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
						}
					}

					debugLog('Update File?:', updateFile);
					debugLog('Request URL:', updateRequest.url);
					debugLog('Query Parameters:', queryParams);

					// Build multipart/form-data manually for n8n Cloud compatibility
					if (updateFile && binaryDataBuffer && binaryData) {
						const multipartData = buildMultipartFormData(
							binaryDataBuffer,
							binaryData.fileName || 'file',
							binaryData.mimeType || 'application/octet-stream',
						);

						debugLog('Using manual multipart encoding');
						debugLog('File buffer length:', binaryDataBuffer.length);
						debugLog('Content-Type:', multipartData.contentType);
						debugLog('Content-Length:', multipartData.contentLength);

						// Set multipart headers
						if (!updateRequest.headers) {
							updateRequest.headers = {};
						}
						updateRequest.headers['Content-Type'] = multipartData.contentType;
						updateRequest.headers['Content-Length'] = multipartData.contentLength;

						// Set body to multipart buffer
						updateRequest.body = multipartData.body;
					}

					debugLog('Final request configuration:', JSON.stringify({
						method: updateRequest.method,
						url: updateRequest.url,
						headersKeys: updateRequest.headers ? Object.keys(updateRequest.headers) : [],
						json: updateRequest.json,
						hasBody: updateRequest.body !== undefined,
					}, null, 2));

					// Execute the update request
					const updateResponse = await assetsRequest(updateRequest);

					// Check for errors
					if (updateResponse.errorname || updateResponse.errorcode) {
						const errorMessage = updateResponse.message || updateResponse.errorname || 'Unknown error';
						throw new NodeOperationError(
							this.getNode(),
							`Update asset failed: ${errorMessage} (Error Code: ${updateResponse.errorcode || 'N/A'})`,
							{ itemIndex: i }
						);
					}

					// Standard n8n logging: Asset updated successfully
					standardLog('Asset updated successfully', i);

				// Return update results
				const passThroughBinary = this.getNodeParameter('passThroughBinaryData', i, false) as boolean;
				returnData.push({
					json: updateResponse,
					...(passThroughBinary && items[i].binary && { binary: items[i].binary }),
					pairedItem: { item: i },
				});

				} else if (operation === 'createOrUpdate') {
					debugLog('===== Create or Update Asset Operation =====');



					// Get parameters
					const folderPath = this.getNodeParameter('folderPath', i) as string;
					const filename = this.getNodeParameter('filename', i) as string;
					const advancedOptions = this.getNodeParameter('advancedOptions', i, {}) as {
						metadataToReturn?: string;
						autoRename?: boolean;
						nextUrl?: string;
						metadata?: string;
						keepMetadataOnUpdate?: boolean;
						clearCheckoutState?: string;
						parseMetadataModifications?: boolean;
					};

					// Construct asset path for search
					const assetPath = `${folderPath}/${filename}`.replace(/\/+/g, '/');
					const searchQuery = `assetPath:"${assetPath}"`;

					debugLog('Asset Path:', assetPath);
					debugLog('Search Query:', searchQuery);

					// Search for existing asset with minimal response
					const searchRequest: IHttpRequestOptions = {
						method: 'GET',
						url: `${credentials.serverUrl}/services/search?q=${encodeURIComponent(searchQuery)}&num=1&metadataToReturn=&returnHighlightedText=false&returnThumbnailHits=false`,
						skipSslCertificateValidation,
					};

					debugLog('Search Request URL:', searchRequest.url);

					const searchResponse = await assetsRequest(searchRequest);

					// Check for search errors
					if (searchResponse.errorname || searchResponse.errorcode) {
						const errorMessage = searchResponse.message || searchResponse.errorname || 'Unknown error';
						throw new NodeOperationError(
							this.getNode(),
							`Search failed: ${errorMessage} (Error Code: ${searchResponse.errorcode || 'N/A'})`,
							{ itemIndex: i }
						);
					}

					const assetExists = searchResponse.totalHits > 0;
					// eslint-disable-next-line @typescript-eslint/no-explicit-any
					let finalResponse: any;

					if (!assetExists) {
						debugLog('Asset not found - will CREATE');

						// ASSET DOESN'T EXIST - CREATE
						// Build query parameters for create
						const queryParams: string[] = [];

						// Always include metadataToReturn
						const metadataValue = advancedOptions.metadataToReturn || '';
						queryParams.push(`metadataToReturn=${encodeURIComponent(metadataValue)}`);

						// Only include metadata if provided
						if (advancedOptions.metadata) {
							queryParams.push(`metadata=${encodeURIComponent(advancedOptions.metadata)}`);
						}

						// Only include autoRename if true
						if (advancedOptions.autoRename === true) {
							queryParams.push(`autoRename=true`);
						}

						// Only include nextUrl if provided
						if (advancedOptions.nextUrl) {
							queryParams.push(`nextUrl=${encodeURIComponent(advancedOptions.nextUrl)}`);
						}

						// Add filename and folderPath as URL query parameters
						queryParams.push(`filename=${encodeURIComponent(filename)}`);
						queryParams.push(`folderPath=${encodeURIComponent(folderPath)}`);

						// Prepare the create request
						const createRequest: IHttpRequestOptions = {
							method: 'POST',
							url: `${credentials.serverUrl}/services/create?${queryParams.join('&')}`,
							json: false,
							skipSslCertificateValidation,
						};

						// Handle file upload
						let binaryPropertyName = this.getNodeParameter('binaryPropertyName', i, 'data') as string;

						if (typeof binaryPropertyName !== 'string' || binaryPropertyName === '') {
							const availableBinaryKeys = items[i].binary ? Object.keys(items[i].binary!) : [];
							if (availableBinaryKeys.length > 0) {
								binaryPropertyName = availableBinaryKeys[0];
							} else {
								throw new NodeOperationError(
									this.getNode(),
									`No binary data found in input. Ensure the previous node outputs binary data.`,
									{ itemIndex: i }
								);
							}
						}

						const binaryData = this.helpers.assertBinaryData(i, binaryPropertyName);
						const binaryDataBuffer = await this.helpers.getBinaryDataBuffer(i, binaryPropertyName);

						// Build multipart/form-data manually for n8n Cloud compatibility
						if (binaryDataBuffer && binaryData) {
							const multipartData = buildMultipartFormData(
								binaryDataBuffer,
								filename,
								binaryData.mimeType || 'application/octet-stream',
								{
									filename: filename,
									folderPath: folderPath,
								},
							);

							if (!createRequest.headers) {
								createRequest.headers = {};
							}
							createRequest.headers['Content-Type'] = multipartData.contentType;
							createRequest.headers['Content-Length'] = multipartData.contentLength;
							createRequest.body = multipartData.body;
						}

						// Execute the create request
						finalResponse = await assetsRequest(createRequest);

						// Check for errors
						if (finalResponse.errorname || finalResponse.errorcode) {
							const errorMessage = finalResponse.message || finalResponse.errorname || 'Unknown error';
							throw new NodeOperationError(
								this.getNode(),
								`Create asset failed: ${errorMessage} (Error Code: ${finalResponse.errorcode || 'N/A'})`,
								{ itemIndex: i }
							);
						}

					} else {
						// ASSET EXISTS - UPDATE
						const assetId = searchResponse.hits[0].id;

						debugLog('Asset found - will UPDATE');
						debugLog('Asset ID:', assetId);

						// Build query parameters for update
						const queryParams: string[] = [`id=${encodeURIComponent(assetId)}`];

						// Always include metadataToReturn
						const metadataValue = advancedOptions.metadataToReturn || '';
						queryParams.push(`metadataToReturn=${encodeURIComponent(metadataValue)}`);

						// Only include metadata if provided
						if (advancedOptions.metadata) {
							queryParams.push(`metadata=${encodeURIComponent(advancedOptions.metadata)}`);
						}

						// Only include clearCheckoutState if explicitly set
						if (advancedOptions.clearCheckoutState && advancedOptions.clearCheckoutState !== 'notSet') {
							queryParams.push(`clearCheckoutState=${advancedOptions.clearCheckoutState}`);
						}

						// Keep metadata on update - default is true for createOrUpdate
						if (advancedOptions.keepMetadataOnUpdate !== false) {
							queryParams.push(`keepMetadata=true`);
						}

						// Only include parseMetadataModifications if false
						if (advancedOptions.parseMetadataModifications === false) {
							queryParams.push(`parseMetadataModifications=false`);
						}

						// Only include nextUrl if provided
						if (advancedOptions.nextUrl) {
							queryParams.push(`nextUrl=${encodeURIComponent(advancedOptions.nextUrl)}`);
						}

						// Prepare the update request
						const updateRequest: IHttpRequestOptions = {
							method: 'POST',
							url: `${credentials.serverUrl}/services/update?${queryParams.join('&')}`,
							json: false,
							skipSslCertificateValidation,
						};

						// Handle file upload
						let binaryPropertyName = this.getNodeParameter('binaryPropertyName', i, 'data') as string;

						if (typeof binaryPropertyName !== 'string' || binaryPropertyName === '') {
							const availableBinaryKeys = items[i].binary ? Object.keys(items[i].binary!) : [];
							if (availableBinaryKeys.length > 0) {
								binaryPropertyName = availableBinaryKeys[0];
							} else {
								throw new NodeOperationError(
									this.getNode(),
									`No binary data found in input. Ensure the previous node outputs binary data.`,
									{ itemIndex: i }
								);
							}
						}

						const binaryData = this.helpers.assertBinaryData(i, binaryPropertyName);
						const binaryDataBuffer = await this.helpers.getBinaryDataBuffer(i, binaryPropertyName);

						// Build multipart/form-data manually for n8n Cloud compatibility
						if (binaryDataBuffer && binaryData) {
							const multipartData = buildMultipartFormData(
								binaryDataBuffer,
								binaryData.fileName || 'file',
								binaryData.mimeType || 'application/octet-stream',
							);

							if (!updateRequest.headers) {
								updateRequest.headers = {};
							}
							updateRequest.headers['Content-Type'] = multipartData.contentType;
							updateRequest.headers['Content-Length'] = multipartData.contentLength;
							updateRequest.body = multipartData.body;
						}

						// Execute the update request
						finalResponse = await assetsRequest(updateRequest);

						// Check for errors
						if (finalResponse.errorname || finalResponse.errorcode) {
							const errorMessage = finalResponse.message || finalResponse.errorname || 'Unknown error';
							throw new NodeOperationError(
								this.getNode(),
								`Update asset failed: ${errorMessage} (Error Code: ${finalResponse.errorcode || 'N/A'})`,
								{ itemIndex: i }
							);
						}
					}

					// Standard n8n logging: Asset created or updated successfully
					standardLog('Asset created or updated successfully', i);

				// Return final results (either from create or update)
					const passThroughBinary = this.getNodeParameter('passThroughBinaryData', i, false) as boolean;
					returnData.push({
						json: finalResponse,
						...(passThroughBinary && items[i].binary && { binary: items[i].binary }),
						pairedItem: { item: i },
					});

				} else if (operation === 'search') {

				// Get search parameters
				const searchQuery = this.getNodeParameter('searchQuery', i) as string;
				const additionalOptions = this.getNodeParameter('additionalOptions', i, {}) as {
					num?: number;
					sort?: string;
				};
				const advancedOptions = this.getNodeParameter('advancedOptions', i, {}) as {
					metadataToReturn?: string;
					returnHighlightedText?: string;
					returnThumbnailHits?: string;
					logSearch?: string;
					showOriginalStoragePath?: string;
				};
				debugLog('===== Search Operation Debug =====');
				debugLog('Search Query:', searchQuery);
				debugLog('Additional Options:', additionalOptions);
				debugLog('Advanced Options:', {
					...advancedOptions,
					debugToConsole: undefined, // Don't log debug flag itself
				});

				// Build query parameters
				const queryParams: string[] = [
					`q=${encodeURIComponent(searchQuery)}`,
					`format=json`,
				];

				// Add optional parameters (only if specified)
				if (additionalOptions.num) {
					queryParams.push(`num=${additionalOptions.num}`);
				}
				if (additionalOptions.sort) {
					queryParams.push(`sort=${encodeURIComponent(additionalOptions.sort)}`);
				}

				// Add advanced options
				// Always include metadataToReturn (empty value if not specified)
				const metadataValue = advancedOptions.metadataToReturn || '';
				queryParams.push(`metadataToReturn=${encodeURIComponent(metadataValue)}`);

				// Always include returnHighlightedText (default to false)
				queryParams.push(`returnHighlightedText=${advancedOptions.returnHighlightedText === 'yes' ? 'true' : 'false'}`);

				// Only include if set to yes
				if (advancedOptions.returnThumbnailHits === 'yes') {
					queryParams.push(`returnThumbnailHits=true`);
				}
				if (advancedOptions.logSearch === 'yes') {
					queryParams.push(`logSearch=true`);
				}

				// Add expand parameter if requested
				 
				if (debugEnabled) {
					debugLog('showOriginalStoragePath value:', `"${advancedOptions.showOriginalStoragePath}"`);
					debugLog('Comparison (=== "yes"):', advancedOptions.showOriginalStoragePath === 'yes');
				}

				if (advancedOptions.showOriginalStoragePath === 'yes') {
					queryParams.push('expand=originalStoragePath');
					if (debugEnabled) {
						debugLog('Added expand=originalStoragePath to query');
					}
				} else if (debugEnabled) {
					debugLog('NOT adding expand parameter (value was not "yes")');
				}
				 

				// Make search request
				const searchRequest: IHttpRequestOptions = {
					method: 'GET',
					url: `${credentials.serverUrl}/services/search?${queryParams.join('&')}`,
					skipSslCertificateValidation,
				};

				debugLog('Final Query Params:', queryParams);
				debugLog('Request URL:', searchRequest.url);

				const searchResponse = await assetsRequest(searchRequest);

				// Check for errors
				if (searchResponse.errorname || searchResponse.errorcode) {
					const errorMessage = searchResponse.message || searchResponse.errorname || 'Unknown error';
					throw new NodeOperationError(
						this.getNode(),
						`Search failed: ${errorMessage} (Error Code: ${searchResponse.errorcode || 'N/A'})`,
						{ itemIndex: i }
					);
				}

				// Standard n8n logging: Search completed successfully
				standardLog('Search completed successfully', i);

			// Return search results
			const passThroughBinary = this.getNodeParameter('passThroughBinaryData', i, false) as boolean;
			returnData.push({
				json: searchResponse,
				...(passThroughBinary && items[i].binary && { binary: items[i].binary }),
				pairedItem: { item: i },
			});
				}
			} else if (resource === 'folder') {
				if (operation === 'createFolder') {
					debugLog('===== Create Folder Operation =====');



					// Get folder path parameters
					const folderPath = this.getNodeParameter('folderPath', i) as string;
					const additionalFolders = this.getNodeParameter('additionalFolders', i, '') as string;

					// Build array of folder paths
					const paths: string[] = [folderPath];

					// Parse additional folders (one per line)
					if (additionalFolders) {
						const additionalPaths = additionalFolders
							.split('\n')
							.map(path => path.trim())
							.filter(path => path.length > 0);
						paths.push(...additionalPaths);
					}

					debugLog('Folder Paths:', paths);
					debugLog('Number of Folders:', paths.length);

					// Build URL with path parameters
					const queryParams = paths.map(path => `path=${encodeURIComponent(path)}`).join('&');

					// Make create folder request
					const createFolderRequest: IHttpRequestOptions = {
						method: 'POST',
						url: `${credentials.serverUrl}/services/createFolder?${queryParams}`,
						skipSslCertificateValidation,
					};

					debugLog('Request URL:', createFolderRequest.url);

					const createFolderResponse = await assetsRequest(createFolderRequest);

					// Check for errors
					if (createFolderResponse.errorname || createFolderResponse.errorcode) {
						const errorMessage = createFolderResponse.message || createFolderResponse.errorname || 'Unknown error';
						throw new NodeOperationError(
							this.getNode(),
							`Create folder failed: ${errorMessage} (Error Code: ${createFolderResponse.errorcode || 'N/A'})`,
							{ itemIndex: i }
						);
					}

					// Standard n8n logging: Folder created successfully
					standardLog('Folder created successfully', i);

					// Return create folder results
					const passThroughBinary = this.getNodeParameter('passThroughBinaryData', i, false) as boolean;
					returnData.push({
						json: createFolderResponse,
						...(passThroughBinary && items[i].binary && { binary: items[i].binary }),
						pairedItem: { item: i },
					});

				}
			}
			} catch (error) {
				// Extract meaningful error message from various WoodWing error formats
				let errorMessage = error.message;
				let errorDetails = null;

				// Check if the error response contains WoodWing-specific error structures
				if (error.response?.data) {
					const data = error.response.data;

					// Generic WoodWing error format (errorname, message, errorcode)
					if (data.errorname || data.errorcode) {
						errorMessage = data.message || data.errorname || error.message;
						errorDetails = {
							errorname: data.errorname,
							errorcode: data.errorcode,
						};
					}
					// Login-specific error format (loginFaultMessage)
					else if (data.loginFaultMessage) {
						errorMessage = data.loginFaultMessage;
						errorDetails = {
							loginFaultMessage: data.loginFaultMessage,
						};
					}
					// Fallback to any message field
					else if (data.message) {
						errorMessage = data.message;
					}
				}

				// Standard n8n logging: Log error
				this.logger.error(`Operation "${operation}" failed: ${errorMessage}`, {
					operation,
					itemIndex: i,
					errorMessage,
					errorDetails,
					httpCode: error.httpCode,
					executionId: this.getExecutionId(),
				});

				if (this.continueOnFail()) {
					// Standard n8n logging: Continuing after error
					this.logger.warn(`Continuing after error on item ${i + 1}`, {
						operation,
						itemIndex: i,
						errorMessage,
						executionId: this.getExecutionId(),
					});

					returnData.push({
						json: {
							success: false,
							error: errorMessage,
							errorDetails: errorDetails,
							originalError: error.message,
							httpCode: error.httpCode,
						},
						pairedItem: { item: i },
					});
					continue;
				}

				// Throw error with WoodWing-specific message
				throw new NodeOperationError(
					this.getNode(),
					`WoodWing Assets Error: ${errorMessage}`,
					{ itemIndex: i }
				);
			}
		}

		return [returnData];
	}
}
