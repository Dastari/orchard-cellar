export type PwaUpdateStatus = 'unsupported' | 'current' | 'checking' | 'available' | 'updating' | 'error';

export function pwaUpdateLabel(status: PwaUpdateStatus): string {
  if (status === 'available') return 'Update';
  if (status === 'checking') return 'Checking';
  if (status === 'updating') return 'Updating';
  if (status === 'current') return 'Check update';
  if (status === 'error') return 'Retry update';
  return 'Update unavailable';
}
