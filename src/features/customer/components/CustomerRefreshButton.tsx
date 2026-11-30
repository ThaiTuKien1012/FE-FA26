export function CustomerRefreshButton({ loading, onRefresh }: { loading: boolean; onRefresh: () => void }) {
  return <button type="button" className="customer-text-button" disabled={loading} onClick={onRefresh}
    aria-label="Cập nhật sản phẩm và đề xuất" aria-busy={loading}>
    {loading ? 'Đang cập nhật…' : 'Cập nhật'}
  </button>;
}
