// Axios errors carry the full request (URL, headers, body), which includes tokens and secrets.
// Log this summary instead of the error object.
export const describeError = (error: unknown): string => {
  const err = error as { response?: { status?: number; data?: unknown }; message?: string; code?: string } | null | undefined;
  const parts: string[] = [];
  if (err?.response?.status) parts.push(`HTTP ${err.response.status}`);
  else if (err?.code) parts.push(err.code);

  const data = err?.response?.data;
  if (typeof data === 'string' && data) parts.push(data);
  else if (data && typeof data === 'object') {
    try {
      parts.push(JSON.stringify(data));
    } catch {
      parts.push('[unserializable response]');
    }
  } else parts.push(err?.message || String(error));

  return parts.join(' ').replace(/bot\d+:[\w-]+/g, 'bot[REDACTED]').slice(0, 500);
};
