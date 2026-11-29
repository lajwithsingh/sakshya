const REQUEST_TIMEOUT_MS = 15_000;
const METADATA_TOKEN_URL =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

export async function getGoogleAccessToken(fetchImpl: typeof fetch = fetch): Promise<string> {
  const configuredToken = process.env['GOOGLE_CLOUD_ACCESS_TOKEN'];
  if (configuredToken) return configuredToken;

  const response = await fetchImpl(METADATA_TOKEN_URL, {
    headers: { 'Metadata-Flavor': 'Google' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error('Google Cloud authentication unavailable');
  const body: unknown = await response.json();
  if (body === null || typeof body !== 'object') throw new Error('Invalid Google token response');
  const accessToken = (body as Record<string, unknown>)['access_token'];
  if (typeof accessToken !== 'string' || accessToken.length === 0) {
    throw new Error('Missing Google access token');
  }
  return accessToken;
}
