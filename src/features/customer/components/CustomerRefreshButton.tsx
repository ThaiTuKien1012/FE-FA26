export function CustomerRefreshButton({ loading, onRefresh }: { loading: boolean; onRefresh: () => void }) {
  return <button type="button" className="customer-text-button" disabled={loading} onClick={onRefresh}
    aria-label="Refresh products and recommendations" aria-busy={loading}>
    {loading ? 'Refreshing…' : 'Refresh'}
  </button>;
}
