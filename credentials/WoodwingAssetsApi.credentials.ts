import type {
	IAuthenticateGeneric,
	ICredentialDataDecryptedObject,
	ICredentialTestRequest,
	ICredentialType,
	IHttpRequestHelper,
	INodeProperties,
	Icon,
} from 'n8n-workflow';

export class WoodwingAssetsApi implements ICredentialType {
	name = 'woodwingAssetsApi';

	displayName = 'WoodWing Assets Server 6 API';

	documentationUrl = 'https://github.com/3f8h-net/n8n-nodes-woodwing-assets-6#credentials';

	icon: Icon = { light: 'file:../icons/theSlash.svg', dark: 'file:../icons/theSlash.svg' };

	properties: INodeProperties[] = [
		{
			// Session token, obtained by preAuthentication and renewed by n8n when it expires
			displayName: 'Session Token',
			name: 'sessionToken',
			type: 'hidden',
			typeOptions: {
				expirable: true,
				password: true,
			},
			default: '',
		},
		{
			displayName: 'Server URL',
			name: 'serverUrl',
			type: 'string',
			default: '',
			placeholder: 'e.g. https://assets.example.com',
			description:
				'The URL of your WoodWing Assets Server 6, without a trailing slash. Need help connecting? <a href="https://3f8h.net" target="_blank">Contact 3f8h.net</a>.',
			required: true,
		},
		{
			displayName: 'Username',
			name: 'username',
			type: 'string',
			default: '',
			description: 'Your Assets 6 Server API username',
			required: true,
		},
		{
			displayName: 'Password',
			name: 'password',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			description: 'Your Assets 6 Server API password',
			required: true,
		},
		{
			displayName: 'Ignore SSL Issues',
			name: 'allowUnauthorizedCerts',
			type: 'boolean',
			default: false,
			description: 'Whether to connect even if SSL certificate validation is not possible. Enable for self-signed certificates or development servers.',
			// Required by the n8n linter because the field name contains "auth"
			typeOptions: { password: true },
		},
	];

	/**
	 * Logs in to the Assets Server and stores the session token in the credential.
	 * n8n calls this when no token is stored yet and again when a request returns 401.
	 */
	async preAuthentication(this: IHttpRequestHelper, credentials: ICredentialDataDecryptedObject) {
		const response = (await this.helpers.httpRequest({
			method: 'POST',
			url: `${String(credentials.serverUrl ?? '').replace(/\/+$/, '')}/services/apilogin`,
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded',
			},
			body: new URLSearchParams({
				username: String(credentials.username ?? ''),
				password: String(credentials.password ?? ''),
			}).toString(),
			json: false,
			skipSslCertificateValidation: credentials.allowUnauthorizedCerts === true,
		})) as string | { loginSuccess?: boolean; loginFaultMessage?: string; authToken?: string };

		const data = typeof response === 'string' ? JSON.parse(response) : response;

		if (!data.loginSuccess || !data.authToken) {
			throw new Error(
				`Could not log in to WoodWing Assets Server: ${data.loginFaultMessage || 'check the server URL, username and password'}`,
			);
		}

		return { sessionToken: data.authToken as string };
	}

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.sessionToken}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.serverUrl}}',
			url: '/services/apilogin',
			method: 'POST',
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded',
			},
			body: {
				username: '={{$credentials.username}}',
				password: '={{$credentials.password}}',
			},
			skipSslCertificateValidation: '={{$credentials.allowUnauthorizedCerts}}',
		},
		rules: [
			{
				type: 'responseSuccessBody',
				properties: {
					key: 'loginSuccess',
					value: false,
					message: 'Login failed: Invalid credentials or server URL',
				},
			},
		],
	};
}
