export function canContinueAfterSessionClose(status: number, body: unknown): boolean {
  if (status >= 200 && status < 300) return true;
  if (status !== 404 || !body || typeof body !== 'object') return false;

  const code = (body as Record<string, unknown>).code;
  return code === 'SESSION_NOT_FOUND' || code === 'SESSION_NOT_ACTIVE';
}
