import { GoogleAuth } from 'google-auth-library';

interface LiveAuthSource {
  getClient(): Promise<{
    readonly quotaProjectId?: string | undefined;
    getAccessToken(): Promise<{ readonly token?: string | null | undefined }>;
  }>;
  getProjectId(): Promise<string | null>;
}

const googleAuth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });

export async function resolveLiveCredentials(
  env: NodeJS.ProcessEnv = process.env,
  auth: LiveAuthSource = googleAuth,
): Promise<{ projectId: string; accessToken: string }> {
  const project = env['GOOGLE_CLOUD_PROJECT'];
  const token = env['GOOGLE_CLOUD_ACCESS_TOKEN'];
  if (project && token) return { projectId: project, accessToken: token };
  const client = await auth.getClient();
  const projectId = project || client.quotaProjectId || await auth.getProjectId();
  if (!projectId) throw new Error('Google Cloud project required');
  const accessToken = token || (await client.getAccessToken()).token;
  if (!accessToken) throw new Error('Google Cloud sign-in required');
  return { projectId, accessToken };
}
