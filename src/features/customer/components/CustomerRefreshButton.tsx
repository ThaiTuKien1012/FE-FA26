export function CustomerRefreshButton({ loading, onRefresh, english = false }: { loading: boolean; onRefresh: () => void; english?: boolean }) {
  return <button type="button" className="customer-text-button" disabled={loading} onClick={onRefresh}
    aria-label={english ? 'Refresh products and recommendations' : 'Cập nhật sản phẩm và đề xuất'} aria-busy={loading}>
    {loading ? (english ? 'Refreshing…' : 'Đang cập nhật…') : (english ? 'Refresh' : 'Cập nhật')}
  </button>;
}
